"""Engine tests with deterministic time, delivery failures and explicit HA doubles."""
import asyncio
from copy import deepcopy
from datetime import datetime
import importlib.util
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

# The permission constants the action handler reads lazily, as the real Home Assistant provides them, and the
# time helpers. The shared set is additive, so another module cannot remove them (DR-11).
from ha_fixtures import install_defaults  # noqa: E402

install_defaults()

package = types.ModuleType("dcpkg_notify")
package.__path__ = [str(Path(__file__).resolve().parents[1] / "custom_components/deepal_companion")]
sys.modules["dcpkg_notify"] = package
mod = importlib.import_module("dcpkg_notify.notifications")


def rule(**changes):
    return {"id": "battery", "name": "Low battery", "enabled": True, "devices": ["mobile_app_phone"], "condition": "true", "title": "Battery {battery}", "message": "Check {battery}", "variables": {"battery": "20"}, "delay": 30, "repeat": 60, "max_sends": 2, "cooldown": 1800, "severity": "info", "quiet": {"enabled": False, "from": "22:00", "to": "07:00", "mode": "silent"}, "buttons": ["dismiss", "open"], "url": "/deepal-companion", "data": {}, **changes}


def json_state(engine):
    import json
    return json.dumps([engine.state, engine.history], sort_keys=True)


class NotificationCase(unittest.IsolatedAsyncioTestCase):
    """The engine with its doubles. It holds no test, so a class that needs the same setup does not repeat the tests of another one."""
    async def asyncSetUp(self):
        self.store, self.calls = {}, []
        async def db(method, vehicle, key, value=None):
            if method == "get":
                return deepcopy(self.store.get(key, value))
            self.store[key] = deepcopy(value)
        async def call(domain, service, data, **kw):
            tag=data.get("data",{}).get("tag")
            if isinstance(tag,str) and len(tag.encode("utf-8"))>64:
                raise ValueError("APNs collapse ID exceeds 64 bytes")
            self.calls.append((domain, service, data))
            if service == "mobile_app_broken":
                raise RuntimeError("offline service")
        async def get_user(user_id):
            return self.users.get(user_id)
        self.users = {"user": types.SimpleNamespace(
            id="user", is_admin=True, system_generated=False,
            permissions=types.SimpleNamespace(check_entity=lambda entity, rule: True))}
        self.runtime = types.SimpleNamespace(vehicle="car", config={"prefix": "s05"}, hub=types.SimpleNamespace(db=db),
                                            hass=types.SimpleNamespace(services=types.SimpleNamespace(async_call=call),
                                                                       auth=types.SimpleNamespace(async_get_user=get_user)))
        self.engine = mod.NotificationEngine(self.runtime)
        # Legacy service tests run without Home Assistant's entity registry.
        self.engine.recipients = lambda: []
        async def render(text, variables):
            if text == "invalid":
                raise ValueError("Invalid template")
            return text
        self.engine.render = render
        self.clock = patch.object(mod.time, "time", return_value=10000)
        self.time = self.clock.start()
        dt = types.ModuleType("homeassistant.util.dt")
        dt.now = lambda: datetime(2026, 11, 6, 23, 0)
        util = types.ModuleType("homeassistant.util")
        util.dt = dt
        self.modules = patch.dict(sys.modules, {"homeassistant.util": util, "homeassistant.util.dt": dt})
        self.modules.start()
        self.addCleanup(self.clock.stop)
        self.addCleanup(self.modules.stop)

    def tap(self, action, user="user"):
        """A mobile_app_notification_action event as the Companion apps send it: with the tapping user's context."""
        return types.SimpleNamespace(data={"action": action}, context=types.SimpleNamespace(user_id=user))

    async def enable(self, **changes):
        await self.engine.save({"enabled": True, "rules": [rule(**changes)]})


class Notifications(NotificationCase):
    async def test_combined_live_activity(self):
        await self.engine.record(rule(id="live_open"), "live_started", trigger={"items": ["Trunk"]})
        ident = self.engine.history[0]["id"]
        self.time.return_value = 10100
        await self.engine.record(rule(id="live_open"), "live_ended", trigger={"reason": "Condition cleared"})
        page = self.engine.history_page()
        self.assertEqual(page["total"], 1)
        row = page["rows"][0]
        self.assertEqual(row["id"], ident)
        self.assertEqual((row["start_time"], row["end_time"]), (10000, 10100))
        self.assertEqual(row["trigger"]["items"], ["Trunk"])
        self.assertEqual(row["end_trigger"]["reason"], "Condition cleared")
        self.engine.combine_live_history()
        self.assertEqual(len(self.engine.history), 1)
        self.engine.history = [{"id": "e" * 32, "time": 10200, "rule_id": "live_open", "status": "live_ended"}, {"id": "s" * 32, "time": 10100, "rule_id": "live_open", "status": "live_started"}]
        self.assertEqual(self.engine.history_page()["total"], 1)
        self.assertEqual(self.engine.history[0]["start_time"], 10100)

    async def test_disabled_default_and_preview_have_no_side_effects(self):
        await self.engine.tick()
        result = await self.engine.preview(rule())
        self.assertEqual(result["title"], "Battery 20")
        self.assertFalse(self.calls)
        self.assertFalse(self.engine.history)

    async def test_a_range_follows_the_unit_of_the_odometer(self):
        """The car counts miles: a range whose own sensor says km is converted, one that says miles is not. Without an odometer each keeps its own."""
        ranges = {"range": "{{ states('sensor.s05_remaining_range') | float(none) }}", "fuel_range": "{{ states('sensor.s05_fuel_range') | float(none) }}"}
        units = {"sensor.s05_total_odometer": "mi", "sensor.s05_remaining_range": "km", "sensor.s05_fuel_range": "mi"}
        self.runtime.hass.states = types.SimpleNamespace(get=lambda entity: types.SimpleNamespace(state="100", attributes={"unit_of_measurement": units[entity]}) if entity in units else None)
        self.runtime.entities = {"odo": "sensor.s05_total_odometer"}
        saved = rule(preset="fuel_low", message="{range} km, {fuel_range} km", variables=ranges,
                     condition="{{ states('sensor.s05_fuel_range') | float(100000) > 0 and states('sensor.s05_fuel_range') | float(100000) < 50 }}")
        asked = []
        async def render(text, _context=None):
            asked.append(text)
            return "100.0" if text in ranges.values() else "false" if "float(100000)" in text else text
        self.engine.render = render
        async def message():
            asked.clear()
            return (await self.engine.preview(saved))["message"], next(t for t in asked if "float(100000)" in t)
        text, condition = await message()
        self.assertEqual(text, "62 mi, 100.0 mi")
        self.assertIn("< 31 }}", condition, "50 km is 31 mi for a sensor that reports miles")
        self.assertIn("> 0 and", condition)
        units["sensor.s05_total_odometer"] = "km"
        self.assertEqual((await message())[0], "100.0 km, 161 km")
        units["sensor.s05_fuel_range"] = "km"
        text, condition = await message()
        self.assertEqual((text, condition), ("100.0 km, 100.0 km", saved["condition"]), "a km car is untouched")
        del units["sensor.s05_total_odometer"]
        self.assertEqual((await message())[0], "100.0 km, 100.0 km")

    async def test_a_range_is_named_in_the_unit_its_sensor_reports(self):
        units = {"sensor.s05_remaining_range": "mi", "sensor.s05_fuel_range": "km"}
        self.runtime.hass.states = types.SimpleNamespace(get=lambda entity: types.SimpleNamespace(state="100", attributes={"unit_of_measurement": units[entity]}) if entity in units else None)
        names = {"range": "{{ states('sensor.s05_remaining_range') | float(none) }}", "fuel_range": "{{ states('sensor.s05_fuel_range') | float(none) }}"}
        saved = rule(title="{range} km", message="Range {range} km, petrol {fuel_range} km, 5 km away, {range} kmh", variables=names)
        async def shown():
            result = await self.engine.preview(saved)
            for name, template in names.items():
                result = {k: v.replace(template, name) if isinstance(v, str) else v for k, v in result.items()}
            return result["title"], result["message"]
        self.assertEqual(await shown(), ("range mi", "Range range mi, petrol fuel_range km, 5 km away, range kmh"))
        units.update({"sensor.s05_remaining_range": "km"})
        self.assertEqual((await shown())[0], "range km")
        units.clear()  # the sensor is gone: the text stays as written
        self.assertEqual((await shown())[0], "range km")
        self.assertIn("{range} km", saved["message"], "the saved text is not changed")

    async def test_delay_repeat_limit_and_dismiss(self):
        await self.enable()
        await self.engine.tick()
        self.assertFalse(self.calls)
        self.time.return_value += 30
        await self.engine.tick()
        self.assertEqual(len(self.calls), 1)
        token = self.engine.state["battery"]["token"]
        await self.engine.action(self.tap(token))
        self.time.return_value += 100
        await self.engine.tick()
        self.assertEqual(len(self.calls), 1)
        self.assertTrue(self.store["local_notification_state"]["battery"]["dismissed"])

    async def test_repeat_cap(self):
        await self.enable(delay=0)
        for increment in (0, 60, 60):
            self.time.return_value += increment
            await self.engine.tick()
        self.assertEqual(len(self.calls), 2)

    async def test_resolution_and_cooldown(self):
        await self.enable(delay=0)
        await self.engine.tick()
        self.engine.config["rules"][0]["condition"] = "false"
        await self.engine.tick()
        self.engine.config["rules"][0]["condition"] = "true"
        await self.engine.tick()
        self.assertEqual(len(self.calls), 2)
        self.assertEqual(self.calls[1][2]["message"], "clear_notification")
        self.time.return_value += 1801
        await self.engine.tick()
        self.assertEqual(len(self.calls), 3)

    async def test_quiet_skip_suppresses_attempt_and_silent_overrides_sound(self):
        q = {"enabled": True, "from": "22:00", "to": "07:00", "mode": "skip"}
        await self.enable(delay=0, quiet=q)
        await self.engine.tick()
        self.assertFalse(self.calls)
        self.engine.config["rules"][0]["quiet"]["mode"] = "silent"
        self.engine.config["rules"][0]["data"] = {"push": {"sound": "loud"}}
        self.time.return_value += 60
        await self.engine.tick()
        self.assertEqual(self.calls[0][2]["data"]["push"]["sound"], "none")

    async def test_quiet_skip_holds_alert_until_quiet_hours_end(self):
        q = {"enabled": True, "from": "22:00", "to": "07:00", "mode": "skip"}
        await self.enable(delay=0, max_sends=1, quiet=q)
        await self.engine.tick()
        self.time.return_value += 60
        await self.engine.tick()
        self.assertFalse(self.calls)
        self.assertEqual(self.engine.state["battery"].get("count", 0), 0)
        self.assertEqual([h["status"] for h in self.engine.history].count("quiet_hours"), 1)
        sys.modules["homeassistant.util.dt"].now = lambda: datetime(2026, 11, 7, 10, 0)
        self.time.return_value += 60
        await self.engine.tick()
        self.assertEqual(len(self.calls), 1)
        self.assertNotIn("held", self.engine.state["battery"])

    async def test_quiet_skip_does_not_hold_critical_alerts(self):
        q = {"enabled": True, "from": "22:00", "to": "07:00", "mode": "skip"}
        await self.enable(delay=0, severity="critical", quiet=q)
        await self.engine.tick()
        self.assertEqual(len(self.calls), 1)

    async def test_disabling_or_removing_alert_clears_its_notification(self):
        await self.enable(delay=0)
        await self.engine.tick()
        self.assertEqual(len(self.calls), 1)
        await self.engine.save({"enabled": True, "rules": [rule(delay=0, enabled=False)]})
        self.assertEqual(self.calls[-1][2]["message"], "clear_notification")
        self.assertEqual(len(self.calls), 2)
        await self.engine.tick()
        self.assertEqual(len(self.calls), 2)
        # An alert that never sent has nothing to clear.
        await self.engine.save({"enabled": True, "rules": []})
        self.assertEqual(len(self.calls), 2)

    async def test_master_switch_off_and_removal_clear_sent_notifications(self):
        await self.enable(delay=0)
        await self.engine.tick()
        await self.engine.save({"enabled": False, "rules": [rule(delay=0)]})
        self.assertEqual(self.calls[-1][2]["message"], "clear_notification")
        self.assertEqual(len(self.calls), 2)
        self.engine.state = {}
        await self.engine.save({"enabled": True, "rules": [rule(delay=0)]})
        self.time.return_value += 3600
        await self.engine.tick()
        self.assertEqual(len(self.calls), 3)
        await self.engine.save({"enabled": True, "rules": []})
        self.assertEqual(self.calls[-1][2]["message"], "clear_notification")
        self.assertEqual(len(self.calls), 4)

    async def test_a_phone_removed_from_a_running_alert_is_cleared_there(self):
        await self.enable(delay=0, devices=["mobile_app_phone"])
        await self.engine.tick()
        self.assertEqual(len(self.calls), 1)
        await self.engine.save({"enabled": True, "rules": [rule(delay=0, devices=["mobile_app_new"])]}, expected=self.engine.config)
        self.assertEqual(self.calls[-1][1], "mobile_app_phone", "the phone that no longer receives the alert is cleared")
        self.assertEqual(self.calls[-1][2]["message"], "clear_notification")
        self.assertEqual(self.calls[-1][2]["data"]["tag"], mod.notification_tag("car", "battery"))

    async def test_explain_accepts_a_saved_older_phone_name(self):
        self.engine.recipients = lambda: [{"svc": "notify.phone", "name": "Phone", "tracker": "", "legacy_service": "mobile_app_phone"}]
        await self.enable(delay=0)
        self.assertNotEqual((await self.engine.explain("battery"))["verdict"], "no_recipient")

    async def test_clear_on_resolve_false_keeps_notification_when_disabled(self):
        await self.enable(delay=0, clear_on_resolve=False)
        await self.engine.tick()
        await self.engine.save({"enabled": True, "rules": [rule(delay=0, clear_on_resolve=False, enabled=False)]})
        self.assertEqual(len(self.calls), 1)

    async def test_failed_device_does_not_block_other_devices(self):
        await self.enable(delay=0, devices=["mobile_app_broken", "mobile_app_phone"])
        await self.engine.tick()
        deliveries = self.engine.history[0]["deliveries"]
        self.assertEqual([d["status"] for d in deliveries], ["error", "accepted"])

    async def test_away_filter_is_per_device_and_test_bypasses_it(self):
        await self.enable(delay=0, devices=["mobile_app_home", "mobile_app_away"], recipient_conditions={"mobile_app_home":"false", "mobile_app_away":"true"})
        await self.engine.tick()
        self.assertEqual([call[1] for call in self.calls], ["mobile_app_away"])
        await self.engine.test(self.engine.config["rules"][0])
        self.assertEqual(len(self.calls), 3)

    async def test_all_recipients_filtered_waits_without_using_the_send(self):
        allowed = {"value": "false"}
        original = self.engine.render
        async def render(text, variables):
            return allowed["value"] if text == "AWAY" else await original(text, variables)
        self.engine.render = render
        await self.enable(delay=0, devices=["mobile_app_phone"], recipient_conditions={"mobile_app_phone": "AWAY"})
        await self.engine.tick()
        await self.engine.tick()
        self.assertEqual(self.calls, [])
        self.assertEqual([row["status"] for row in self.engine.history], ["waiting_recipient"], "one entry, not one per check")
        allowed["value"] = "true"
        await self.engine.tick()
        self.assertEqual([call[1] for call in self.calls], ["mobile_app_phone"], "sent as soon as the recipient qualifies")

    async def test_recipient_condition_receives_rule_variables_and_repeat_index(self):
        seen = []
        original = self.engine.render
        async def render(text, variables):
            if text == "RC":
                seen.append(dict(variables))
                return "true"
            return await original(text, variables)
        self.engine.render = render
        await self.enable(delay=0, devices=["mobile_app_phone"], variables={"level": "42"}, recipient_conditions={"mobile_app_phone": "RC"})
        await self.engine.tick()
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(seen[0]["level"], "42")
        self.assertEqual(seen[0]["repeat"], {"index": 1})

    async def test_card_style_preferences_survive_save(self):
        value={"enabled":False,"rules":[],"ui":{"quiet":{"on":True},"events":{"unlocked":{"actions":["lock"],"icon":"mdi:lock"}}}}
        await self.engine.save(value)
        self.assertEqual(self.store["local_notifications"]["ui"],value["ui"])

    async def test_test_send_does_not_arm_or_change_rules(self):
        await self.engine.test(mod.validate({"enabled": False, "rules": [rule()]})["rules"][0])
        self.assertEqual(self.calls[0][2]["title"], "[Test] Battery 20")
        self.assertEqual(self.calls[0][2]["data"]["push"]["interruption-level"], "time-sensitive")
        self.assertEqual(self.calls[0][2]["data"]["push"]["sound"], "default")
        self.assertEqual(self.calls[0][2]["data"]["actions"], [{"action": "URI", "title": "Open dashboard", "uri": "/deepal-companion"}])
        self.assertFalse(self.engine.state)
        self.assertFalse(self.engine.config["enabled"])

    async def test_repeated_tests_have_unique_tags(self):
        configured=mod.validate({"enabled":False,"rules":[rule(buttons=[])]})["rules"][0]
        await self.engine.test(configured)
        await self.engine.test(configured)
        self.assertNotEqual(self.calls[0][2]["data"]["tag"],self.calls[1][2]["data"]["tag"])
        self.assertNotIn("actions",self.calls[0][2]["data"])
        self.assertEqual(configured["severity"],"info")

    async def test_real_vehicle_test_tags_fit_apns_and_remain_unique(self):
        self.runtime.vehicle="5214c85f49260c7791e8769793082660"
        configured=mod.validate({"enabled":False,"rules":[rule(id="charge_done")]})["rules"][0]
        for _ in range(2):
            result=await self.engine.test(configured)
            self.assertEqual(result["deliveries"][0]["status"],"accepted")
        tags=[call[2]["data"]["tag"] for call in self.calls]
        self.assertEqual(len(set(tags)),2)
        self.assertTrue(all(len(tag.encode("utf-8"))<=64 for tag in tags))

    async def test_long_rule_uses_same_bounded_tag_for_send_and_clear(self):
        self.runtime.vehicle="a"*32
        await self.enable(id="long_custom_alert_"+"x"*62,delay=0)
        await self.engine.tick()
        tag=self.calls[0][2]["data"]["tag"]
        self.assertLessEqual(len(tag.encode("utf-8")),64)
        self.engine.config["rules"][0]["condition"]="false"
        await self.engine.tick()
        self.assertEqual(self.calls[1][2]["message"],"clear_notification")
        self.assertEqual(self.calls[1][2]["data"]["tag"],tag)

    def test_tag_identity_is_stable_and_preserves_existing_short_tags(self):
        self.assertEqual(mod.notification_tag("car","battery"),"deepal_companion_car_battery")
        self.assertEqual(mod.notification_tag("a"*32,"x"*80),mod.notification_tag("a"*32,"x"*80))
        self.assertNotEqual(mod.notification_tag("a"*32,"x"*80),mod.notification_tag("b"*32,"x"*80))
        self.assertNotEqual(mod.notification_tag("a"*32,"x"*80),mod.notification_tag("a"*32,"y"*80))
        self.assertLessEqual(len(mod.notification_tag("\u03b1"*32,"x"*80).encode("utf-8")),64)

    def install_mobile_registry(self, old_disabled=True):
        """Two same-name registrations; no real HA transport or push credentials."""
        self.push_calls = []
        async def push(**payload):
            self.push_calls.append(payload)
        entries = {key: types.SimpleNamespace(domain="mobile_app", title="Same phone", data={"device_name":"Same phone", "webhook_id":"test_registration_"+key}) for key in ("old","current")}
        entities = {"notify.current_phone":types.SimpleNamespace(domain="notify", entity_id="notify.current_phone", platform="mobile_app", disabled_by=None, config_entry_id="current", device_id="current", name=None),
                    "notify.retired_phone":types.SimpleNamespace(domain="notify", entity_id="notify.retired_phone", platform="mobile_app", disabled_by="user" if old_disabled else None, config_entry_id="old", device_id="old", name=None),
                    "notify.non_mobile":types.SimpleNamespace(domain="notify", entity_id="notify.non_mobile", platform="other", disabled_by=None)}
        registry=types.SimpleNamespace(entities=entities, async_get=entities.get)
        helpers=types.ModuleType("homeassistant.helpers")
        helpers.entity_registry=types.SimpleNamespace(async_get=lambda hass:registry)
        helpers.device_registry=types.SimpleNamespace(async_get=lambda hass:types.SimpleNamespace(async_get=lambda key:types.SimpleNamespace(name_by_user="My "+key+" phone",name="Phone")))
        constants=types.ModuleType("homeassistant.components.mobile_app.const");constants.DOMAIN="mobile_app";constants.DATA_NOTIFY="notify"
        util=sys.modules["homeassistant.util"];util.slugify=lambda text:text.lower().replace(" ","_")
        patches=patch.dict(sys.modules,{"homeassistant.helpers":helpers,"homeassistant.components.mobile_app.const":constants});patches.start();self.addCleanup(patches.stop)
        self.runtime.hass.config_entries=types.SimpleNamespace(async_get_entry=entries.get)
        self.runtime.hass.data={"mobile_app":{"notify":types.SimpleNamespace(async_send_message=push)}}
        self.engine.recipients=lambda:mod.NotificationEngine.recipients(self.engine)
        return entities

    async def test_entity_routes_to_exact_current_registration_and_keeps_rich_data(self):
        self.install_mobile_registry(old_disabled=False)
        await self.engine.test(mod.validate({"enabled":False,"rules":[rule(devices=["notify.current_phone"])]})["rules"][0])
        self.assertFalse(self.calls)
        sent=self.push_calls[0]
        self.assertEqual(sent["target"],["test_registration_current"])
        self.assertEqual(sent["data"]["push"]["sound"],"default")
        self.assertEqual(sent["data"]["actions"][0]["action"],"URI")
        self.assertEqual(self.engine.history[0]["deliveries"][0]["device"],"notify.current_phone")

    async def test_discovery_uses_mobile_app_entities_and_skips_disabled(self):
        self.install_mobile_registry()
        rows=self.engine.recipients()
        self.assertEqual([row["svc"] for row in rows],["notify.current_phone"])
        self.assertEqual(rows[0]["name"],"My current phone")
        self.assertNotIn("webhook_id",str(rows))
        await self.engine.send_to_recipient("mobile_app_same_phone",{"message":"test"})
        self.assertEqual(self.push_calls[0]["target"],["test_registration_current"])

    async def test_a_phone_is_found_by_its_registration(self):
        self.install_mobile_registry()
        self.assertEqual(self.engine.phone_names("test_registration_current"), ["notify.current_phone", "mobile_app_same_phone"])
        self.assertEqual(self.engine.phone_names("test_registration_old"), [], "switched off")
        self.assertEqual(self.engine.phone_names("unknown"), [])

    async def test_ambiguous_legacy_phone_never_sends_to_arbitrary_registration(self):
        self.install_mobile_registry(old_disabled=False)
        with self.assertRaisesRegex(ValueError,"Multiple Mobile App"):
            await self.engine.send_to_recipient("mobile_app_same_phone",{"message":"test"})
        self.assertFalse(self.calls);self.assertFalse(self.push_calls)

    async def test_missing_disabled_and_non_mobile_entity_fail_closed(self):
        self.install_mobile_registry()
        for recipient in ("notify.retired_phone","notify.missing","notify.non_mobile"):
            with self.subTest(recipient=recipient),self.assertRaises(ValueError):
                await self.engine.send_to_recipient(recipient,{"message":"test"})
        self.assertFalse(self.push_calls)

    async def test_important_sound_and_critical_sound_are_explicit(self):
        for severity in ("important","critical"):
            configured=mod.validate({"enabled":False,"rules":[rule(severity=severity)]})["rules"][0]
            await self.engine.test(configured)
        self.assertEqual(self.calls[0][2]["data"]["push"]["sound"],"default")
        self.assertEqual(self.calls[1][2]["data"]["push"]["sound"]["critical"],1)

    async def test_edit_does_not_rearm_and_conflict_is_rejected(self):
        await self.enable(delay=0)
        await self.engine.tick()
        await self.engine.save({"enabled": True, "rules": [rule(delay=0, title="New")]})
        await self.engine.tick()
        self.assertEqual(len(self.calls), 1)
        # A save made from an outdated copy that changes nothing keeps the newer settings.
        stale = {"enabled": False, "rules": []}
        self.assertTrue(await self.engine.save(stale, stale))
        self.assertTrue(self.engine.config["enabled"])
        self.assertEqual(self.engine.config["rules"][0]["title"], "New")

    async def test_concurrent_saves_merge_different_changes(self):
        await self.enable(delay=0)
        opened = deepcopy(self.engine.config)
        # Another tab changes the message and adds a second alert.
        other = deepcopy(opened)
        other["rules"][0]["message"] = "Other tab"
        other["rules"].append(rule(id="second", name="Second", enabled=False, devices=[]))
        self.assertFalse(await self.engine.save(other, opened))
        # This tab, still on the old copy, changes quiet hours and the master switch.
        mine = deepcopy(opened)
        mine["rules"][0]["quiet"] = mine["rules"][0]["quiet"] | {"enabled": True, "from": "23:00"}
        mine["enabled"] = False
        self.assertTrue(await self.engine.save(mine, opened))
        merged = self.engine.config
        self.assertFalse(merged["enabled"])
        self.assertEqual([r["id"] for r in merged["rules"]], ["battery", "second"])
        self.assertEqual(merged["rules"][0]["message"], "Other tab")
        self.assertEqual(merged["rules"][0]["quiet"]["from"], "23:00")

    async def test_concurrent_saves_of_the_same_field_conflict(self):
        await self.enable(delay=0)
        opened = deepcopy(self.engine.config)
        other = deepcopy(opened)
        other["rules"][0]["title"] = "One"
        await self.engine.save(other, opened)
        mine = deepcopy(opened)
        mine["rules"][0]["title"] = "Two"
        with self.assertRaises(ValueError):
            await self.engine.save(mine, opened)
        self.assertEqual(self.engine.config["rules"][0]["title"], "One")

    async def test_concurrent_removal_and_edit_of_different_alerts(self):
        await self.engine.save({"enabled": True, "rules": [rule(delay=0), rule(id="second", name="Second", delay=0)]})
        opened = deepcopy(self.engine.config)
        other = deepcopy(opened)
        other["rules"] = [r for r in other["rules"] if r["id"] != "second"]
        await self.engine.save(other, opened)
        mine = deepcopy(opened)
        mine["rules"][0]["message"] = "Edited"
        await self.engine.save(mine, opened)
        self.assertEqual([r["id"] for r in self.engine.config["rules"]], ["battery"])
        self.assertEqual(self.engine.config["rules"][0]["message"], "Edited")

    async def test_invalid_template_does_not_replace_saved_settings(self):
        with self.assertRaises(ValueError):
            await self.enable(condition="invalid")
        self.assertFalse(self.engine.config["enabled"])

    async def test_a_saved_change_is_never_reported_as_failed_by_what_follows_it(self):
        await self.enable(delay=0)
        await self.engine.tick()

        async def broken(*_args, **_kwargs):
            raise RuntimeError("phone offline")
        self.engine.clear_rule = self.engine.persist = broken
        self.engine.live = self.engine.live_status = types.SimpleNamespace(tick=broken)
        with self.assertLogs(mod._LOGGER, "WARNING"):
            self.assertFalse(await self.engine.save({"enabled": False, "rules": [rule()]}))
        self.assertFalse(self.engine.config["enabled"])
        self.assertFalse(self.store["local_notifications"]["enabled"])

    async def test_error_is_bounded_and_deduplicated(self):
        await self.enable()
        self.engine.config["rules"][0]["condition"] = "invalid"
        for _ in range(3):
            await self.engine.tick()
        self.assertEqual(len(self.engine.history), 1)
        self.assertEqual(self.engine.history[0]["status"], "error")

    async def test_a_sensor_not_loaded_yet_is_not_a_delivery_error(self):
        await self.enable()
        async def render(text, variables):
            if "last_changed" in text:
                raise ValueError("Notification template: 'None' has no attribute 'last_changed'")
            return text
        self.engine.render = render
        self.engine.config["rules"][0]["condition"] = "states.sensor.s05_total_odometer.last_changed"
        await self.engine.tick()
        self.assertEqual(self.engine.history, [], "not an error in Recent activity")
        self.assertEqual(self.calls, [])

    CHARGE = "states.sensor.s05_charge_ac_current.last_changed"

    def charge_alert(self, entities):
        """Alert reads one car sensor: true while self.done and the sensor is loaded. A restart is a new engine on the same data."""
        self.entities, self.done = entities, False
        self.runtime.hass.states = types.SimpleNamespace(get=lambda entity: self.entities.get(entity))
        async def render(text, variables):
            if text == self.CHARGE:
                return "true" if self.done and "sensor.s05_charge_ac_current" in self.entities else "false"
            return text
        self.engine.render = render

    def restart(self):
        engine = mod.NotificationEngine(self.runtime)
        engine.recipients = lambda: []
        engine.render = self.engine.render
        engine.config, engine.state = deepcopy(self.engine.config), deepcopy(self.engine.state)
        engine.arm_baseline()
        self.engine = engine

    async def test_restart_with_condition_already_true_does_not_send(self):
        self.charge_alert({"sensor.s05_charge_ac_current": types.SimpleNamespace(state="0")})
        await self.enable(condition=self.CHARGE, delay=0)
        await self.engine.tick()
        self.restart()
        self.done = True
        await self.engine.tick()
        self.time.return_value += 60
        await self.engine.tick()
        self.assertEqual(self.calls, [], "a restart does not make an old true condition a new event")

    async def test_false_then_true_after_restart_sends(self):
        self.charge_alert({"sensor.s05_charge_ac_current": types.SimpleNamespace(state="0")})
        await self.enable(condition=self.CHARGE, delay=0)
        await self.engine.tick()
        self.restart()
        self.done = True
        await self.engine.tick()
        self.assertEqual(self.calls, [])
        self.done = False
        await self.engine.tick()
        self.done = True
        await self.engine.tick()
        self.assertEqual(len(self.calls), 1, "a later false to true change still sends")

    async def test_sensor_loaded_late_after_restart_does_not_send(self):
        self.charge_alert({})
        self.done = True
        await self.enable(condition=self.CHARGE, delay=0)
        self.restart()
        await self.engine.tick()
        self.assertEqual(self.calls, [], "sensor not loaded yet: nothing is known")
        self.entities["sensor.s05_charge_ac_current"] = types.SimpleNamespace(state="0")
        await self.engine.tick()
        self.assertEqual(self.calls, [], "sensor loads and the condition is already true: baseline, no send")
        self.done = False
        await self.engine.tick()
        self.done = True
        await self.engine.tick()
        self.assertEqual(len(self.calls), 1)

    async def test_lock_button_requires_current_token_enabled_rule_and_explicit_opt_in(self):
        await self.enable(delay=0, buttons=["lock"])
        await self.engine.tick()
        token = self.engine.state["battery"]["token"].replace("_DISMISS_", "_LOCK_")
        await self.engine.action(self.tap("DEEPAL_COMPANION_LOCK_wrong"))
        self.assertEqual(len(self.calls), 1)
        await self.engine.action(self.tap(token))
        self.assertEqual(self.calls[1][:2], ("lock", "lock"))
        await self.engine.action(self.tap(token))
        self.assertEqual(len(self.calls), 2)

    async def test_action_without_a_user_context_never_runs(self):
        await self.enable(delay=0, buttons=["lock"])
        await self.engine.tick()
        token = self.engine.state["battery"]["token"].replace("_DISMISS_", "_LOCK_")
        for event in (types.SimpleNamespace(data={"action": token}),
                      types.SimpleNamespace(data={"action": token}, context=types.SimpleNamespace(user_id=None))):
            await self.engine.action(event)
        self.assertEqual(len(self.calls), 1, "only the alert itself was delivered")
        self.assertFalse(self.engine.state["battery"].get("dismissed"))

    async def test_unknown_or_system_user_is_refused(self):
        await self.enable(delay=0, buttons=["lock"])
        await self.engine.tick()
        token = self.engine.state["battery"]["token"].replace("_DISMISS_", "_LOCK_")
        self.users["robot"] = types.SimpleNamespace(id="robot", is_admin=True, system_generated=True,
                                                    permissions=types.SimpleNamespace(check_entity=lambda entity, rule: True))
        for user in ("ghost", "robot"):
            await self.engine.action(self.tap(token, user))
        self.assertEqual(len(self.calls), 1)
        self.assertFalse(self.engine.state["battery"].get("dismissed"))

    async def test_lock_needs_control_permission_while_dismiss_needs_read_permission(self):
        await self.enable(delay=0, buttons=["dismiss", "lock"])
        await self.engine.tick()
        state = self.engine.state["battery"]
        self.users["limited"] = types.SimpleNamespace(
            id="limited", is_admin=False, system_generated=False,
            permissions=types.SimpleNamespace(check_entity=lambda entity, rule: rule == "read"))
        await self.engine.action(self.tap(state["token"].replace("_DISMISS_", "_LOCK_"), "limited"))
        self.assertEqual(len(self.calls), 1, "no control permission: the lock command is not sent")
        self.assertFalse(state.get("dismissed"))
        await self.engine.action(self.tap(state["token"], "limited"))
        self.assertTrue(state.get("dismissed"), "a user who may read the vehicle may dismiss its alert")

    async def test_two_simultaneous_taps_run_the_command_once(self):
        await self.enable(delay=0, buttons=["lock"])
        await self.engine.tick()
        event = self.tap(self.engine.state["battery"]["token"].replace("_DISMISS_", "_LOCK_"))
        await asyncio.gather(self.engine.action(event), self.engine.action(event))
        self.assertEqual(len(self.calls), 2, "the alert plus exactly one lock command")
        self.assertTrue(self.engine.state["battery"].get("dismissed"))

    async def test_a_failed_lock_is_not_recorded_as_done_and_can_be_retried(self):
        await self.enable(delay=0, buttons=["lock"])
        await self.engine.tick()
        async def fail(*args, **kwargs):
            raise RuntimeError("offline")
        self.engine.hass.services.async_call = fail
        token = self.engine.state["battery"]["token"].replace("_DISMISS_", "_LOCK_")
        await self.engine.action(self.tap(token))
        self.assertFalse(self.engine.state["battery"].get("dismissed"), "a failure must not consume the alert")
        self.assertIn("error", {row.get("status") for row in self.engine.history})

    async def test_the_tapping_users_context_reaches_the_service_call(self):
        await self.enable(delay=0, buttons=["lock"])
        await self.engine.tick()
        seen = []
        async def call(domain, service, data, **kw):
            seen.append(kw.get("context"))
            self.calls.append((domain, service, data))
        self.engine.hass.services.async_call = call
        event = self.tap(self.engine.state["battery"]["token"].replace("_DISMISS_", "_LOCK_"))
        await self.engine.action(event)
        self.assertIs(seen[-1], event.context)

    async def test_a_tap_waiting_while_alerts_are_switched_off_or_unloaded_runs_nothing(self):
        await self.enable(delay=0, buttons=["lock"])
        await self.engine.tick()
        event = self.tap(self.engine.state["battery"]["token"].replace("_DISMISS_", "_LOCK_"))
        for change in (lambda: self.engine.config.update(enabled=False), lambda: setattr(self.engine, "stopped", True)):
            await self.engine.lock.acquire()
            tap = asyncio.create_task(self.engine.action(event))
            for _ in range(5):
                await asyncio.sleep(0)
            change()
            self.engine.lock.release()
            await tap
            self.assertEqual(len(self.calls), 1, "only the alert itself was delivered")
            self.engine.config["enabled"], self.engine.stopped = True, False

    async def test_stopped_engine_sends_nothing(self):
        await self.enable(delay=0)
        await self.engine.stop()
        await self.engine.tick()
        self.assertFalse(self.calls)

    async def test_activity_pages_use_stable_cursors_and_do_not_preload_all(self):
        for i in range(13):
            await self.engine.record(rule(), "test", message=str(i))
        first = self.engine.history_page()
        self.assertEqual(len(first["rows"]), 5)
        self.assertEqual(first["total"], 13)
        await self.engine.record(rule(), "test", message="Arrived after first page")
        second = self.engine.history_page(before=first["next_before"])
        self.assertEqual(len(second["rows"]), 5)
        self.assertFalse({r["id"] for r in first["rows"]} & {r["id"] for r in second["rows"]})
        self.assertEqual(second["rows"][0]["message"], "7")

    async def test_deleting_activity_preserves_alert_latches_and_configuration(self):
        await self.enable(delay=0)
        await self.engine.tick()
        config, state = deepcopy(self.engine.config), deepcopy(self.engine.state)
        ident = self.engine.history[0]["id"]
        await self.engine.delete_history(ident)
        self.assertFalse(self.engine.history)
        self.assertEqual(self.engine.config, config)
        self.assertEqual(self.engine.state, state)
        self.assertEqual(self.store["local_notification_history"], [])
        await self.engine.record(rule(), "test")
        await self.engine.delete_history()
        self.assertEqual(self.engine.state, state)
        self.assertEqual(self.engine.config, config)

    def test_activity_paging_rejects_invalid_limits_and_cursors(self):
        for limit in (True, 0, 21, 1.5):
            with self.assertRaises(ValueError):
                self.engine.history_page(limit)
        with self.assertRaises(ValueError):
            self.engine.history_page(before="not-an-id")
        with self.assertRaisesRegex(ValueError, "Refresh"):
            self.engine.history_page(before="a" * 32)

    def test_validation_rejects_unsafe_or_unbounded_inputs(self):
        for change in ({"delay": float("nan")}, {"max_sends": 0}, {"max_sends": 1.5}, {"devices": ["persistent_notification"]}, {"buttons": ["unlock"]}, {"data": {"tag": "shared"}}, {"quiet": {"enabled": True, "from": "99:00", "to": "07:00", "mode": "skip"}}, {"variables": {"states": "bad"}}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                mod.validate({"enabled": False, "rules": [rule(**change)]})

    def test_quiet_hours_cross_midnight(self):
        q = rule()["quiet"] | {"enabled": True}
        self.assertTrue(mod.quiet_now(q, "23:00"))
        self.assertTrue(mod.quiet_now(q, "06:59"))
        self.assertFalse(mod.quiet_now(q, "07:00"))

    async def test_explain_reports_each_blocker_without_changing_anything_or_sending(self):
        async def verdict(**changes):
            await self.enable(**changes)
            return await self.engine.explain("battery")
        before = None
        result = await verdict()
        self.assertEqual((result["verdict"], result["steps"][-1]["id"]), ("waiting", "delay"))   # delay 30 s, never ticked
        self.assertEqual(result["retry_in"], 30)
        await self.engine.tick()
        self.time.return_value += 31
        result = await self.engine.explain("battery")
        self.assertEqual(result["verdict"], "would_send")
        before = json_state(self.engine)
        for _ in range(3):
            await self.engine.explain("battery")
        self.assertEqual(json_state(self.engine), before)
        self.assertFalse(self.calls)
        self.assertEqual((await verdict(condition="false"))["verdict"], "inactive")
        self.engine.recipients = lambda: [{"svc": "notify.someone_else"}]
        self.assertEqual((await verdict(delay=0))["verdict"], "no_recipient")   # chosen device is not available
        self.engine.recipients = lambda: []
        self.assertEqual((await verdict(quiet={"enabled": True, "from": "22:00", "to": "07:00", "mode": "skip"}, delay=0))["steps"][-1]["id"], "quiet")
        self.assertEqual((await verdict(enabled=False))["verdict"], "blocked")
        await self.engine.save({"enabled": False, "rules": [rule()]})
        self.assertEqual((await self.engine.explain("battery"))["steps"][0]["id"], "master")
        with self.assertRaises(ValueError):
            await self.engine.explain("missing")

    async def test_explain_covers_dismiss_limit_repeat_and_cooldown(self):
        await self.enable(delay=0, repeat=0, max_sends=1, cooldown=1800)
        await self.engine.tick()                                   # sends once
        result = await self.engine.explain("battery")
        self.assertEqual(result["verdict"], "blocked")
        self.assertEqual(result["steps"][-1]["id"], "limit")
        token = self.engine.state["battery"]["token"]
        await self.engine.action(self.tap(token))
        self.assertEqual(self.engine.explain.__name__, "explain")
        self.assertEqual((await self.engine.explain("battery"))["steps"][-1]["id"], "dismissed")
        await self.enable(delay=0, repeat=600, max_sends=3, cooldown=1800)
        self.engine.state["battery"] = {"since": 1, "count": 1, "last": self.time.return_value - 10}
        result = await self.engine.explain("battery")
        self.assertEqual((result["verdict"], result["steps"][-1]["id"]), ("waiting", "repeat"))
        self.engine.state["battery"] = {"since": 1, "count": 0, "last": self.time.return_value - 10}
        self.assertEqual((await self.engine.explain("battery"))["steps"][-1]["id"], "cooldown")


    def limiter(self, target=80, delivers=True, holds=False, stopping=False):
        self.runtime.charger_limit = types.SimpleNamespace(target=lambda: target, delivers=lambda: delivers, holds=lambda: holds, stopping=lambda: stopping or holds)

    async def test_alert_context_reports_the_charger_limit(self):
        self.assertEqual(self.engine.limit_vars(), {"charge_target_pct": 0, "limit_stopped": False, "limit_stopping": False}, "no limiter: nothing is held back")
        self.runtime.config["charge_target"] = 75
        self.assertEqual(self.engine.limit_vars()["charge_target_pct"], 75)
        self.limiter(target=97)  # a stored legacy target keeps its enforcement
        self.assertEqual(self.engine.limit_vars()["charge_target_pct"], 97)
        self.limiter(target=60, holds=True)
        self.assertEqual(self.engine.limit_vars(), {"charge_target_pct": 60, "limit_stopped": True, "limit_stopping": True})
        self.limiter(target=60, holds=True, delivers=False)
        self.assertEqual(self.engine.limit_vars(), {"charge_target_pct": 60, "limit_stopped": False, "limit_stopping": False}, "a limit that cannot tell the phones leaves the alerts alone")
        self.limiter(target=0, stopping=True)
        self.assertEqual((await self.engine.context(rule()))["limit_stopping"], True)

    async def test_complete_interrupted_and_idle_stay_quiet_while_the_limit_holds_the_charger(self):
        for preset in ("charge_done", "charge_interrupted", "plugged_idle"):
            self.assertTrue((await self.engine.preview(rule(preset=preset)))["active"], preset)
            self.limiter(holds=True)
            self.assertFalse((await self.engine.preview(rule(preset=preset)))["active"], preset)
            self.limiter(holds=True, delivers=False)
            self.assertTrue((await self.engine.preview(rule(preset=preset)))["active"], preset + " (the limit cannot deliver)")
            self.limiter(holds=False)
            self.assertTrue((await self.engine.preview(rule(preset=preset)))["active"], preset + " (limit not engaged)")
        self.limiter(holds=True)
        self.assertTrue((await self.engine.preview(rule(preset="charge_started")))["active"], "other alerts are untouched")
        self.assertTrue((await self.engine.preview(rule()))["active"], "a rule without a preset is untouched")

    async def test_reached_target_gives_way_to_the_limit_message(self):
        self.limiter(target=80, stopping=True)
        self.assertFalse((await self.engine.preview(rule(preset="charge_target")))["active"])
        self.limiter(target=80, stopping=False)
        self.assertTrue((await self.engine.preview(rule(preset="charge_target")))["active"], "dry run, off or paused: it fires as before")
        self.limiter(target=80, stopping=True, delivers=False)
        self.assertTrue((await self.engine.preview(rule(preset="charge_target")))["active"], "no phone for the limit: this alert is the only message")

    async def test_a_saved_reached_target_rule_follows_the_target_without_saving_again(self):
        old = "{{ ((is_state('binary_sensor.s05_charging', 'on') or states('sensor.s05_ac') | float(0) >= 0.5) and states('sensor.s05_battery_level') | float(0) >= 80) }}"
        seen = []
        async def render(text, variables):
            if "float(0)" in text:
                seen.append(text)
            return "true"
        self.engine.render = render
        self.limiter(target=65)
        await self.engine.preview(rule(preset="charge_target", condition=old))
        self.assertIn("float(0) >= 65) }}", seen[-1])
        self.assertIn(">= 0.5)", seen[-1], "the 0.5 A current check is not the number")
        self.limiter(target=72)
        await self.engine.preview(rule(preset="charge_target", condition=old))
        self.assertIn("float(0) >= 72) }}", seen[-1], "the target changed: the alert follows it")
        for target in (0, 100):
            self.limiter(target=target)
            await self.engine.preview(rule(preset="charge_target", condition=old))
            self.assertIn("float(0) >= 80) }}", seen[-1], "Off or 100 %: the alert's own number")
        new = "{{ states('b') | float(0) >= (charge_target_pct if true else 80) }}"
        self.limiter(target=65)
        await self.engine.preview(rule(preset="charge_target", condition=new))
        self.assertEqual(seen[-1], new, "a rule that already follows the target is left alone")
        await self.engine.preview(rule(preset="charge_done", condition=old))
        self.assertIn("float(0) >= 80) }}", seen[-1], "other alerts keep their number")

    async def test_the_limit_uses_the_quiet_hours_of_the_first_alert_that_has_them(self):
        quiet = {"enabled": True, "from": "22:00", "to": "07:00", "mode": "skip"}
        self.engine.config = {"enabled": True, "rules": [rule(id="a"), rule(id="b", quiet=quiet)]}
        self.assertTrue(self.engine.limit_quiet(), "23:00 is inside 22:00-07:00, even for the hold mode (the message is not held)")
        self.engine.config = {"enabled": True, "rules": [rule(id="a"), rule(id="b", quiet={**quiet, "from": "01:00", "to": "05:00"})]}
        self.assertFalse(self.engine.limit_quiet())
        self.engine.config = {"enabled": True, "rules": [rule(id="b", quiet=quiet, enabled=False)]}
        self.assertFalse(self.engine.limit_quiet(), "a switched-off alert does not set quiet hours")
        self.engine.config = {"enabled": True, "rules": []}
        self.assertFalse(self.engine.limit_quiet())

    def test_the_silent_look_is_one_shared_helper(self):
        data = mod.apply_silent({"tag": "x"})
        self.assertEqual((data["push"], data["channel"], data["tag"]), ({"interruption-level": "passive", "sound": "none"}, "Deepal Companion Silent", "x"))


    async def test_a_delivered_alert_is_not_sent_again(self):
        await self.enable(delay=0, max_sends=1)
        self.time.return_value += 30
        await self.engine.tick()
        self.time.return_value += 600
        await self.engine.tick()
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.engine.state["battery"]["delivered"], ["mobile_app_phone"])
        self.assertNotIn("retry", self.engine.state["battery"])

    async def test_an_unavailable_engine_does_not_use_up_the_reminder(self):
        await self.enable(delay=0, max_sends=1, devices=["mobile_app_broken"])
        self.time.return_value += 30
        await self.engine.tick()
        state = self.engine.state["battery"]
        self.assertEqual(self.calls[-1][1], "mobile_app_broken")
        self.assertEqual(state.get("count", 0), 0, "nothing reached the phone, so the alert is not spent")
        self.assertEqual(state["retry"]["attempts"], 1, "the failed delivery is owed, not successful")
        for _ in range(len(mod.RETRY_WAITS)):
            self.time.return_value += 600
            await self.engine.tick()
        self.assertNotIn("retry", state)
        self.assertEqual(len(self.calls), 1 + len(mod.RETRY_WAITS), "the retries are bounded")
        self.assertEqual([row["status"] for row in self.engine.history if row.get("rule_id") == "battery"].count("error"), 2,
                         "the first failure and the end of the bounded retries are reported")
        # The phone answers again: the reminder is still eligible after the cooldown, it was never marked as notified.
        self.engine.config["rules"][0]["devices"] = ["mobile_app_phone"]
        self.time.return_value += 1801
        await self.engine.tick()
        self.assertEqual(self.calls[-1][1], "mobile_app_phone")
        self.assertEqual(self.engine.state["battery"]["count"], 1)

    async def test_a_partial_delivery_is_completed_only_for_the_recipient_that_failed(self):
        await self.enable(delay=0, devices=["mobile_app_broken", "mobile_app_phone"])
        self.time.return_value += 30
        await self.engine.tick()
        attempted = lambda: [call[1] for call in self.calls]  # noqa: E731 - also records the attempt that failed
        self.assertEqual(sorted(attempted()), ["mobile_app_broken", "mobile_app_phone"])
        self.assertEqual(self.engine.state["battery"]["delivered"], ["mobile_app_phone"], "only the phone that has it")
        self.time.return_value += 60
        await self.engine.tick()
        self.assertEqual(attempted().count("mobile_app_phone"), 1, "the phone that already has it is not notified again")
        self.assertEqual(attempted().count("mobile_app_broken"), 2, "the phone that did not get it is retried")
        self.assertEqual(self.engine.state["battery"]["retry"]["attempts"], 2, "it stays owed until it is delivered")

    async def test_a_pending_partial_delivery_survives_a_restart(self):
        await self.enable(delay=0, devices=["mobile_app_broken", "mobile_app_phone"])
        self.time.return_value += 30
        await self.engine.tick()
        self.assertEqual(len(self.calls), 2)
        # A restart loads the persisted state (start() observes a pending duration again and arms the baseline).
        later = mod.NotificationEngine(self.runtime)
        later.recipients = lambda: []

        async def render(text, variables):
            return text

        later.render = render
        later.config = deepcopy(self.engine.config)
        later.state = deepcopy(self.store["local_notification_state"])
        for row in later.state.values():
            row["since"] = None
        later.baseline = {"battery"}
        self.time.return_value += 60
        await later.tick()
        attempted = [call[1] for call in self.calls]
        self.assertEqual(attempted.count("mobile_app_broken"), 2, "the owed recipient is retried after the restart")
        self.assertEqual(attempted.count("mobile_app_phone"), 1, "the phone that already has it is not notified again")
        self.assertEqual(later.state["battery"]["delivered"], ["mobile_app_phone"], "the successful recipient survived the restart")

    async def test_a_recipient_skipped_by_its_own_condition_is_not_retried(self):
        await self.enable(delay=0, max_sends=1, devices=["mobile_app_home", "mobile_app_away"],
                          recipient_conditions={"mobile_app_home": "false", "mobile_app_away": "true"})
        self.time.return_value += 30
        await self.engine.tick()
        self.time.return_value += 600
        await self.engine.tick()
        self.assertEqual([call[1] for call in self.calls], ["mobile_app_away"], "an intentional skip is permanent")

class EntityGuardMigration(unittest.TestCase):
    def test_saved_age_checks_get_the_missing_sensor_guard_once(self):
        unsafe = "(is_state('sensor.p', 'on') and (now() - states.sensor.p.last_changed).total_seconds() >= 900 and (now() - states.sensor.o.last_changed).total_seconds() >= 900)"
        config = {"enabled": True, "rules": [rule(condition=unsafe), rule(id="other", condition="is_state('sensor.p', 'on')")]}
        self.assertTrue(mod.migrate_entity_guard(config))
        fixed = config["rules"][0]["condition"]
        self.assertIn("states.sensor.p is not none and (now() - states.sensor.p.last_changed)", fixed)
        self.assertIn("states.sensor.o is not none and (now() - states.sensor.o.last_changed)", fixed)
        self.assertEqual(config["rules"][1]["condition"], "is_state('sensor.p', 'on')")
        before = deepcopy(config)
        self.assertFalse(mod.migrate_entity_guard(config), "nothing to do again")
        self.assertEqual(config, before)

    def test_parked_migration_writes_the_guarded_form(self):
        old = "(is_state('sensor.s05_power_status', 'off') and (now() - states.sensor.s05_power_status.last_changed).total_seconds() >= 900)"
        config = {"enabled": True, "rules": [rule(preset="unlocked", condition=old)]}
        self.assertTrue(mod.migrate_parked(config, {"prefix": "s05"}, lambda entity: True))
        self.assertIn("states.sensor.s05_power_status is not none and (now() - states.sensor.s05_power_status.last_changed)", config["rules"][0]["condition"])
        self.assertFalse(mod.migrate_entity_guard(config), "already guarded")


class SavedDelayIsKept(unittest.TestCase):
    def test_startup_migration_does_not_change_the_saved_wait_before_showing(self):
        for value in (0, 60, 120, 300):
            config = {"live_open": {"start_delay": value}, "rules": []}
            self.assertFalse(mod.migrate_parked(config, {"prefix": "s05"}, lambda entity: False))
            self.assertEqual(config["live_open"]["start_delay"], value)


class ClimateAlertMigration(unittest.TestCase):
    """"Climate left on" became a part of "Comfort functions left on"."""
    LOOP = ("{%- set ns = namespace(l=[]) -%}\n{%- for e, nm, t in [[\"number.s05_seat\", \"Driver seat heating\", \"num\"]] -%}\n"
            "{%- if (t == 'bin' and is_state(e, 'on')) or (t == 'num' and states(e) | float(0) > 0) -%}\n{%- set ns.l = ns.l + [nm] -%}\n{%- endif -%}\n{%- endfor -%}\n")
    CONDITION = LOOP + "{{ (ns.l | count > 0 and is_state('lock.s05_doors', 'locked')) }}"

    def config(self, comfort=True, climate=True):
        return {"enabled": True, "ui": {"events": {"comfort": {"on": comfort, "delay": 10}, "climate": {"on": climate}}},
                "rules": [rule(id="climate", preset="climate", enabled=climate, condition="{{ is_state('binary_sensor.s05_climate_on', 'on') }}"),
                          rule(id="comfort", preset="comfort", enabled=comfort, delay=600, title="My text", devices=[] if not comfort else ["mobile_app_mine"], condition=self.CONDITION,
                               preset_options={"delay": 10}, variables={"items": self.LOOP + "{{ ns.l | join(', ') }}"}, checks=[{"label": "On", "test": self.CONDITION, "show": "", "help": ""}])]}

    def migrate(self, config, has=lambda entity: True, name="Climate"):
        return mod.migrate_climate_alert(config, {"prefix": "s05"}, has, None, name)

    def render(self, text, minutes=None, seat="0", lock="locked"):
        from datetime import timedelta, timezone
        from jinja2.sandbox import SandboxedEnvironment
        now = datetime(2026, 12, 25, 12, tzinfo=timezone.utc)
        values = {"number.s05_seat": seat, "lock.s05_doors": lock, "binary_sensor.s05_climate_on": "off" if minutes is None else "on"}

        class States:
            def __call__(self, entity):
                return values.get(entity, "unknown")
            binary_sensor = types.SimpleNamespace(s05_climate_on=types.SimpleNamespace(last_changed=now - timedelta(minutes=minutes or 0)))
        return SandboxedEnvironment().from_string(text).render(states=States(), is_state=lambda e, v: values.get(e) == v, now=lambda: now).strip()

    def test_the_saved_comfort_alert_also_watches_the_climate(self):
        config = self.config()
        self.assertTrue(self.migrate(config, name="Κλιματισμός"))
        self.assertEqual([r["id"] for r in config["rules"]], ["comfort"])
        self.assertNotIn("climate", config["ui"]["events"])
        saved = config["rules"][0]
        self.assertEqual((saved["title"], saved["delay"], saved["devices"]), ("My text", 600, ["mobile_app_mine"]), "the user's choices stay")
        for text in (saved["condition"], saved["checks"][0]["test"]):
            self.assertEqual(self.render(text, 9), "False", "a remote start: with the 10 minutes of the alert nothing is sent before 20")
            self.assertEqual(self.render(text, 10), "True", "left on: true from minute 10, so it is sent at minute 20")
            self.assertEqual(self.render(text, 60, lock="unlocked"), "False", "unlocked has its own alert")
            self.assertEqual(self.render(text), "False")
            self.assertEqual(self.render(text, seat="2"), "True", "seat heating as before")
        self.assertEqual(self.render(saved["variables"]["items"], 60, "2"), "Κλιματισμός, Driver seat heating")
        mod.validate(config)
        before = deepcopy(config)
        self.assertFalse(self.migrate(config), "nothing to do again")
        self.assertEqual(config, before)

    def test_nobody_loses_a_warning(self):
        config = self.config(comfort=False)
        self.assertTrue(self.migrate(config))
        self.assertTrue(config["rules"][0]["enabled"])
        self.assertTrue(config["ui"]["events"]["comfort"]["on"])
        self.assertEqual(config["rules"][0]["devices"], ["mobile_app_phone"], "the phones of the climate alert")
        config = self.config(comfort=False, climate=False)
        self.assertTrue(self.migrate(config))
        self.assertFalse(config["rules"][0]["enabled"], "both off stays off")
        config = self.config()
        del config["rules"][1]
        before = deepcopy(config)
        self.assertFalse(self.migrate(config), "an active alert without a comfort alert beside it stays")
        self.assertEqual(config, before)
        config = self.config()
        self.assertFalse(self.migrate(config, lambda entity: False), "the car is not loaded yet: wait for the next start")
        self.assertEqual(len(config["rules"]), 2)


class ChargeDoneMigration(unittest.TestCase):
    plug = "binary_sensor.s05_charger_plugged"

    def old_condition(self):
        return ("{{ (states('sensor.s05_ac_charge_current') | float(99) < 0.5) and "
                "(states('sensor.s05_battery_level') | float(0) >= 100 or (states('sensor.s05_battery_level') | float(0) >= 80 "
                f"and not is_state('{self.plug}', 'off'))) }}")

    def test_a_saved_complete_alert_waits_for_the_cable_to_be_removed(self):
        config = {"enabled": True, "rules": [rule(preset="charge_done", condition=self.old_condition()),
                                              rule(id="other", condition=self.old_condition())]}
        self.assertTrue(mod.migrate_charge_done(config, {"prefix": "s05"}, lambda entity: True))
        fixed = config["rules"][0]["condition"]
        self.assertIn(f"is_state('{self.plug}', 'off')", fixed)
        self.assertNotIn("not is_state", fixed)
        self.assertEqual(config["rules"][1]["condition"], self.old_condition(), "only the complete alert is corrected")
        before = deepcopy(config)
        self.assertFalse(mod.migrate_charge_done(config, {"prefix": "s05"}, lambda entity: True), "nothing to do again")
        self.assertEqual(config, before)

    def test_rules_are_left_alone_without_a_plug_sensor(self):
        config = {"enabled": True, "rules": [rule(preset="charge_done", condition=self.old_condition())]}
        self.assertFalse(mod.migrate_charge_done(config, {"prefix": "s05"}, lambda entity: False))
        self.assertEqual(config["rules"][0]["condition"], self.old_condition())

    def test_a_renamed_plug_sensor_is_corrected_too(self):
        """Both entity ids are accepted: the rule may name the expected id while the car now uses a mapped/renamed one."""
        config = {"enabled": True, "rules": [rule(preset="charge_done", condition=self.old_condition())]}
        renamed = "binary_sensor.my_cable"

        def resolve(logical):
            return "" if logical != "binary_sensor.charger_plugged" else renamed
        self.assertTrue(mod.migrate_charge_done(config, {"prefix": "s05"}, lambda entity: True, resolve))
        fixed = config["rules"][0]["condition"]
        self.assertIn(f"is_state('{self.plug}', 'off')", fixed, "the id the rule itself names is kept")
        self.assertNotIn("not is_state", fixed)

    def test_a_rule_that_names_the_mapped_sensor_is_corrected(self):
        renamed = "binary_sensor.my_cable"
        condition = ("{{ (states('sensor.s05_ac_charge_current') | float(99) < 0.5) and "
                     "(states('sensor.s05_battery_level') | float(0) >= 80 and "
                     f"not is_state('{renamed}', 'off')) }}")
        config = {"enabled": True, "rules": [rule(preset="charge_done", condition=condition)]}
        self.assertTrue(mod.migrate_charge_done(config, {"prefix": "s05"}, lambda entity: True,
                                                lambda logical: renamed if logical == "binary_sensor.charger_plugged" else ""))
        self.assertIn(f"is_state('{renamed}', 'off')", config["rules"][0]["condition"])
        self.assertNotIn("not is_state", config["rules"][0]["condition"])

    def test_a_rule_written_with_the_current_test_is_left_alone(self):
        kept = f"{{{{ states('sensor.s05_battery_level') | float(0) >= 80 and is_state('{self.plug}', 'off') }}}}"
        config = {"enabled": True, "rules": [rule(preset="charge_done", condition=kept)]}
        self.assertFalse(mod.migrate_charge_done(config, {"prefix": "s05"}, lambda entity: True))
        self.assertEqual(config["rules"][0]["condition"], kept)

class RenamedEntity(NotificationCase):
    """A renamed car entity: saved alert conditions follow the new id (exact ids only)."""

    def cond(self, entity):
        return f"{{{{ is_state('{entity}', 'off') and states.{entity}.last_changed is not none }}}}"

    async def test_a_rename_rewrites_only_exact_ids_and_is_saved(self):
        self.engine.config = {"enabled": True, "rules": [rule(id="a", condition=self.cond("binary_sensor.cable")),
                                                         rule(id="b", condition=self.cond("binary_sensor.cable_2"))]}
        self.assertTrue(await self.engine.rename_entity("binary_sensor.cable", "binary_sensor.my_cable"))
        rules = self.store["local_notifications"]["rules"]
        self.assertEqual(rules[0]["condition"], self.cond("binary_sensor.my_cable"))
        self.assertEqual(rules[1]["condition"], self.cond("binary_sensor.cable_2"), "no substring damage")

    async def test_a_rename_is_idempotent_and_unrelated_renames_change_nothing(self):
        self.engine.config = {"enabled": True, "rules": [rule(condition=self.cond("binary_sensor.cable"))]}
        self.assertTrue(await self.engine.rename_entity("binary_sensor.cable", "binary_sensor.my_cable"))
        before = deepcopy(self.store)
        self.assertFalse(await self.engine.rename_entity("binary_sensor.cable", "binary_sensor.my_cable"))
        self.assertFalse(await self.engine.rename_entity("sensor.other", "sensor.other_new"))
        self.assertEqual(self.store, before)

    def test_a_rename_while_home_assistant_was_off_is_corrected_at_start(self):
        old, new = "binary_sensor.s05_charger_plugged", "binary_sensor.my_cable"
        config = {"enabled": True, "rules": [rule(condition=self.cond(old)), rule(id="x", condition=self.cond("sensor.s05_battery_level"))]}
        known = lambda entity: entity != old  # noqa: E731
        resolve = lambda logical: new if logical == "binary_sensor.charger_plugged" else "sensor.s05_battery_level"  # noqa: E731
        self.assertTrue(mod.migrate_renamed(config, {"prefix": "s05"}, known, resolve))
        self.assertEqual(config["rules"][0]["condition"], self.cond(new))
        self.assertEqual(config["rules"][1]["condition"], self.cond("sensor.s05_battery_level"))
        self.assertFalse(mod.migrate_renamed(config, {"prefix": "s05"}, known, resolve), "nothing left to do")

    def full_rule(self, entity, **extra):
        return rule(condition=self.cond(entity), variables={"items": f"{{{{ states('{entity}') }}}}", "minutes": 5,
                                                            "other": "{{ states('binary_sensor.cable_2') }}"},
                    checks=[{"label": "x", "test": f"{{{{ is_state('{entity}', 'on') }}}}", "show": f"{{{{ states('{entity}') }}}}"}],
                    builder={"entity": entity, "state": "on"}, **extra)

    def assert_all(self, r, entity):
        self.assertEqual(r["condition"], self.cond(entity))
        self.assertEqual(r["variables"]["items"], f"{{{{ states('{entity}') }}}}")
        self.assertEqual(r["variables"]["minutes"], 5, "non-text variables stay")
        self.assertEqual(r["variables"]["other"], "{{ states('binary_sensor.cable_2') }}", "no substring damage")
        self.assertEqual(r["checks"][0]["test"], f"{{{{ is_state('{entity}', 'on') }}}}")
        self.assertEqual(r["checks"][0]["show"], f"{{{{ states('{entity}') }}}}")
        self.assertEqual(r["builder"]["entity"], entity)

    async def test_a_rename_follows_variables_checks_and_builder(self):
        self.engine.config = {"enabled": True, "rules": [self.full_rule("binary_sensor.cable")]}
        self.assertTrue(await self.engine.rename_entity("binary_sensor.cable", "binary_sensor.my_cable"))
        self.assert_all(self.store["local_notifications"]["rules"][0], "binary_sensor.my_cable")
        before = deepcopy(self.store)
        self.assertFalse(await self.engine.rename_entity("binary_sensor.cable", "binary_sensor.my_cable"))
        self.assertEqual(self.store, before, "nothing saved when nothing changed")

    def test_a_rename_while_off_follows_variables_checks_and_builder(self):
        old, new = "binary_sensor.s05_charger_plugged", "binary_sensor.my_cable"
        config = {"enabled": True, "rules": [self.full_rule(old)]}
        known = lambda entity: entity != old  # noqa: E731
        resolve = lambda logical: new if logical == "binary_sensor.charger_plugged" else ""  # noqa: E731
        self.assertTrue(mod.migrate_renamed(config, {"prefix": "s05"}, known, resolve))
        self.assert_all(config["rules"][0], new)
        self.assertFalse(mod.migrate_renamed(config, {"prefix": "s05"}, known, resolve), "nothing left to do")

    def test_a_builder_only_rename_while_off_is_found(self):
        old, new = "binary_sensor.s05_charger_plugged", "binary_sensor.my_cable"
        config = {"enabled": True, "rules": [rule(condition="{{ true }}", builder={"entity": old})]}
        self.assertTrue(mod.migrate_renamed(config, {"prefix": "s05"}, lambda e: e != old, lambda logical: new))
        self.assertEqual(config["rules"][0]["builder"]["entity"], new)


AC, DC, BAT, PLUG, CLOUD, WARN = ("sensor.s05_charge_ac_current", "sensor.s05_charge_dc_current", "sensor.s05_battery_level",
                                  "binary_sensor.s05_charge_plugged", "binary_sensor.s05_cloud_connection", "binary_sensor.s05_warning_airbag")
# The stored "Charging complete" condition reads these four sensors; the replay evaluates the same logic in Python, with
# Home Assistant's semantics: last_changed moves on every state change, including unknown/unavailable -> value.
CHARGE_DONE = ("{{ CHARGE_DONE states('" + AC + "') states('" + DC + "') states('" + BAT + "') states('" + PLUG + "') }}")
OFFLINE = "{{ OFFLINE states('" + CLOUD + "') }}"
CRITICAL = "{{ CRITICAL states('" + WARN + "') }}"


def athens(text):
    from zoneinfo import ZoneInfo
    return datetime.fromisoformat(text).replace(tzinfo=ZoneInfo("Europe/Athens")).timestamp()


class AvailabilityRecovery(unittest.IsolatedAsyncioTestCase):
    """F-01: a sensor update, an integration reload or a value restored after unknown/unavailable is not a new event."""

    async def asyncSetUp(self):
        await Notifications.asyncSetUp(self)
        self.sensors, self.sent_at = {}, []
        self.runtime.hass.states = types.SimpleNamespace(get=self.sensors.get)
        self.engine.render = self.render
        self.cleared = []
        async def clear_rule(rule):
            self.cleared.append(rule["id"])
        self.engine.clear_rule = clear_rule

    def now(self):
        return self.time.return_value

    def set(self, entity, value, at=None, unit=""):
        """One state change as Home Assistant writes it: last_changed moves only when the state text changes."""
        at = self.now() if at is None else at
        old = self.sensors.get(entity)
        if old is not None and old.state == value:
            return
        new = types.SimpleNamespace(state=value, last_changed=at, attributes={"unit_of_measurement": unit} if unit else {})
        if value is None:
            self.sensors.pop(entity, None)
            new = None
        else:
            self.sensors[entity] = new
        self.engine.note_state(entity, old, new, at)

    def number(self, entity, default):
        state = self.sensors.get(entity)
        try:
            return float(state.state)
        except (AttributeError, TypeError, ValueError):
            return default

    def age(self, entity):
        state = self.sensors.get(entity)
        return float("inf") if state is None else self.now() - state.last_changed

    async def render(self, text, variables):
        if "CHARGE_DONE" in text:  # the stored charge_done condition (thresholds 100 %, or 80 % with the cable out)
            plug = self.sensors.get(PLUG)
            plug_state = plug.state if plug else "unknown"
            plug_off = plug_state == "off" or (plug_state in ("unknown", "unavailable") and plug is not None and self.age(PLUG) < 1800)
            battery = self.number(BAT, 0)
            done = (self.number(AC, 99) < 0.5 and self.number(DC, 99) < 0.5
                    and (battery >= 100 or (battery >= 80 and plug_off))
                    and (self.age(AC) < 1800 or (plug_off and self.age(PLUG) < 1800)))
            return "true" if done else "false"
        if "OFFLINE" in text:
            cloud = self.sensors.get(CLOUD)
            return "true" if cloud is None or cloud.state in ("off", "unavailable") else "false"
        if "CRITICAL" in text:
            warn = self.sensors.get(WARN)
            return "true" if warn is not None and warn.state in ("on", "problem", "alarm") else "false"
        return text

    async def charge_done(self):
        # the preset as saved: 2 minutes delay, one send, no repeat, 30 minutes cooldown
        await self.engine.save({"enabled": True, "rules": [rule(id="charge_done", condition=CHARGE_DONE, delay=120, repeat=0, max_sends=1, cooldown=1800, variables={})]})
        self.engine.watch_entities()

    async def play(self, start, end, events=()):
        """Tick every 15 s from start to end (like the engine), applying each (time, entity, value) when it is due."""
        pending, t = sorted(events, key=lambda e: e[0]), start
        while t <= end:
            while pending and pending[0][0] <= t:
                at, entity, value = pending.pop(0)
                self.time.return_value = at
                self.set(entity, value, at)
            self.time.return_value = t
            before = len(self.sends())
            await self.engine.tick()
            self.sent_at.extend([t] * (len(self.sends()) - before))
            t += 15

    def sends(self):
        return [call for call in self.calls if call[1].startswith("mobile_app")]

    def outage(self, start, back, values):
        """Every car sensor unavailable from start, back at `back` with the given values (an Alternative reload)."""
        return [(start, entity, "unavailable") for entity in values] + [(back, entity, value) for entity, value in values.items()]

    async def test_replay_15_to_17_december_sends_one_per_completed_charge(self):
        """The recorded 15-17 Dec sequence: three completed charges, two reloads (16 Dec 15:52, 17 Dec 18:17)."""
        await self.charge_done()
        async def segment(start, end, events):
            await self.play(athens(start), athens(end), events)
        # 15 Dec: charging at 9.7 A, ends 15:04:53, 100 % and cable out 15:05:11 (recorder)
        await segment("2026-12-15T15:00:00", "2026-12-15T15:20:00", [
            (athens("2026-12-15T15:00:00"), AC, "9.7"), (athens("2026-12-15T15:00:00"), DC, "0.0"),
            (athens("2026-12-15T15:00:00"), BAT, "99"), (athens("2026-12-15T15:00:00"), PLUG, "on"),
            (athens("2026-12-15T15:04:53"), AC, "0.0"), (athens("2026-12-15T15:05:11"), BAT, "100"), (athens("2026-12-15T15:05:11"), PLUG, "off")])
        self.assertEqual(len(self.sends()), 1, "15 Dec: one completion")
        # 16 Dec: ends 13:56:02 (0.0 A), 100 % and cable out 13:56:18; reload 15:52:15-15:52:17, values unchanged
        await segment("2026-12-16T13:50:00", "2026-12-16T14:40:00", [
            (athens("2026-12-16T13:50:00"), AC, "6.0"), (athens("2026-12-16T13:50:00"), BAT, "99"), (athens("2026-12-16T13:50:00"), PLUG, "on"),
            (athens("2026-12-16T13:56:02"), AC, "0.0"), (athens("2026-12-16T13:56:18"), BAT, "100"), (athens("2026-12-16T13:56:18"), PLUG, "off")])
        self.assertEqual(len(self.sends()), 2, "16 Dec: one completion")
        await segment("2026-12-16T15:45:00", "2026-12-16T16:30:00", self.outage(
            athens("2026-12-16T15:52:15"), athens("2026-12-16T15:52:17"), {AC: "0.0", DC: "0.0", BAT: "100", PLUG: "off"}))
        self.assertEqual(len(self.sends()), 2, "16 Dec 15:52 reload: no second 'Charging complete' (was sent at 15:54:19)")
        # 17 Dec: data frozen at 0.0 A from 09:38:53, cable in; 100 % and cable out 17:02:51; SOC falls to 94 by 17:28
        await segment("2026-12-17T09:30:00", "2026-12-17T09:45:00", [
            (athens("2026-12-17T09:30:00"), AC, "6.2"), (athens("2026-12-17T09:30:00"), BAT, "79"), (athens("2026-12-17T09:30:00"), PLUG, "on"),
            (athens("2026-12-17T09:38:53"), AC, "0.0")])
        await segment("2026-12-17T17:00:00", "2026-12-17T17:40:00", [
            (athens("2026-12-17T17:02:51"), BAT, "100"), (athens("2026-12-17T17:02:51"), PLUG, "off"),
            (athens("2026-12-17T17:07:28"), BAT, "99"), (athens("2026-12-17T17:11:15"), BAT, "98"), (athens("2026-12-17T17:13:22"), BAT, "97"),
            (athens("2026-12-17T17:17:09"), BAT, "96"), (athens("2026-12-17T17:18:00"), BAT, "95"), (athens("2026-12-17T17:28:05"), BAT, "94")])
        self.assertEqual(len(self.sends()), 3, "17 Dec: one completion (the gap charge)")
        reload = self.outage(athens("2026-12-17T18:17:13"), athens("2026-12-17T18:17:15"), {AC: "0.0", DC: "0.0", BAT: "94", PLUG: "off"})
        reload += self.outage(athens("2026-12-17T18:17:46"), athens("2026-12-17T18:17:48"), {AC: "0.0", DC: "0.0", BAT: "94", PLUG: "off"})
        reload += [(athens("2026-12-17T18:18:53.19"), BAT, "unknown"), (athens("2026-12-17T18:18:53.42"), BAT, "94"),
                   (athens("2026-12-17T18:18:53.44"), BAT, "unknown"), (athens("2026-12-17T18:18:53.78"), BAT, "94")]
        await segment("2026-12-17T18:10:00", "2026-12-17T18:55:00", reload)
        self.assertEqual(len(self.sends()), 3, "17 Dec 18:17 reload: no 'Charging complete at 94 %' (was sent at 18:20:02)")
        expected = [athens("2026-12-15T15:07:11"), athens("2026-12-16T13:58:18"), athens("2026-12-17T17:04:51")]
        self.assertEqual(len(self.sent_at), 3)
        for got, want in zip(self.sent_at, expected):
            self.assertLessEqual(abs(got - want), 15, "sent at the first tick after the 2 minute delay")

    async def test_a_completion_while_the_sensors_were_unavailable_still_sends(self):
        await self.charge_done()
        t = athens("2026-12-20T10:00:00")
        await self.play(t, t + 120, [(t, AC, "6.0"), (t, DC, "0.0"), (t, BAT, "95"), (t, PLUG, "on")])
        # unavailable while charging, back after the charge ended: the values differ, so this is a real change
        await self.play(t + 135, t + 900, self.outage(t + 140, t + 600, {AC: "0.0", DC: "0.0", BAT: "100", PLUG: "off"}))
        self.assertEqual(len(self.sends()), 1, "a charge that ended during an outage is still reported")

    async def test_a_new_charge_after_a_reload_is_reported(self):
        await self.charge_done()
        t = athens("2026-12-20T10:00:00")
        await self.play(t, t + 600, [(t, AC, "0.0"), (t, DC, "0.0"), (t, BAT, "100"), (t, PLUG, "off")])
        await self.play(t + 3600, t + 3700, self.outage(t + 3610, t + 3612, {AC: "0.0", DC: "0.0", BAT: "100", PLUG: "off"}))
        first = len(self.sends())
        # the next real charge: plugged, charging, finished
        await self.play(t + 7200, t + 9000, [(t + 7200, PLUG, "on"), (t + 7200, BAT, "90"), (t + 7210, AC, "6.0"),
                                            (t + 8500, AC, "0.0"), (t + 8500, BAT, "100"), (t + 8520, PLUG, "off")])
        self.assertEqual(len(self.sends()), first + 1, "a genuine later completion sends")

    async def test_a_sent_alert_is_neither_cleared_nor_resent_while_its_sensors_are_unavailable(self):
        await self.engine.save({"enabled": True, "rules": [rule(id="critical", condition=CRITICAL, delay=0, repeat=0, max_sends=1, variables={}, severity="critical")]})
        self.engine.watch_entities()
        t = 50000
        await self.play(t, t + 60, [(t, WARN, "on")])
        self.assertEqual(len(self.sends()), 1)
        await self.play(t + 75, t + 300, self.outage(t + 80, t + 200, {WARN: "on"}))
        self.assertEqual((len(self.sends()), self.cleared), (1, []), "an unavailable sensor does not resolve or repeat the alert")
        await self.play(t + 315, t + 400, [(t + 320, WARN, "off")])
        self.assertEqual(self.cleared, ["critical"], "a real return to normal still resolves it")

    async def test_a_warning_that_appears_after_an_outage_is_sent(self):
        await self.engine.save({"enabled": True, "rules": [rule(id="critical", condition=CRITICAL, delay=0, repeat=0, max_sends=1, variables={}, severity="critical")]})
        self.engine.watch_entities()
        t = 50000
        await self.play(t, t + 60, [(t, WARN, "off")])
        await self.play(t + 75, t + 300, self.outage(t + 80, t + 200, {WARN: "on"}))
        self.assertEqual(len(self.sends()), 1, "off before, on after: a genuine new alarm, not a restored value")

    async def test_the_offline_alert_still_fires_on_unavailable(self):
        await self.engine.save({"enabled": True, "rules": [rule(id="offline", condition=OFFLINE, delay=60, repeat=0, max_sends=1, variables={})]})
        self.engine.watch_entities()
        t = 50000
        await self.play(t, t + 60, [(t, CLOUD, "on")])
        await self.play(t + 75, t + 300, [(t + 80, CLOUD, "unavailable")])
        self.assertEqual(len(self.sends()), 1, "availability alerts keep working")

    async def test_restored_value_does_not_count_but_a_changed_unit_does(self):
        self.engine._watched = {BAT}
        self.engine.note_state(BAT, types.SimpleNamespace(state="94", attributes={"unit_of_measurement": "%"}), types.SimpleNamespace(state="unavailable", attributes={}), 10)
        self.engine.note_state(BAT, types.SimpleNamespace(state="unavailable", attributes={}), types.SimpleNamespace(state="94", attributes={"unit_of_measurement": "%"}), 12)
        self.assertEqual((self.engine._recovered.get(BAT), self.engine._changed.get(BAT)), (12, None))
        self.engine.note_state(BAT, types.SimpleNamespace(state="94", attributes={"unit_of_measurement": "%"}), None, 20)
        self.engine.note_state(BAT, None, types.SimpleNamespace(state="94", attributes={"unit_of_measurement": "kWh"}), 22)
        self.assertEqual(self.engine._changed.get(BAT), 22, "a removed entity back with another unit is a change")
        self.engine.note_state("sensor.unrelated", None, types.SimpleNamespace(state="1", attributes={}), 30)
        self.assertNotIn("sensor.unrelated", self.engine._changed, "only the sensors the alerts read are tracked")

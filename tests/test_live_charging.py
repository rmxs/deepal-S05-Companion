"""Live charging delivery, restart persistence and real-source timing contracts."""
import asyncio
from copy import deepcopy
from datetime import datetime, timezone
import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import sys
import types
for _name in ("homeassistant", "homeassistant.util"):
    sys.modules.setdefault(_name, types.ModuleType(_name))
_dt = sys.modules.setdefault("homeassistant.util.dt", types.ModuleType("homeassistant.util.dt"))
_dt.as_local = getattr(_dt, "as_local", lambda value: value)
sys.modules["homeassistant.util"].dt = _dt
package = types.ModuleType("dcpkg_charge")
package.__path__ = [str(Path(__file__).resolve().parents[1] / "custom_components/deepal_companion")]
sys.modules["dcpkg_charge"] = package
live = importlib.import_module("dcpkg_charge.live_charging")


def ensure_local_time():
    """Another test module may have replaced the Home Assistant time stub; keep as_local available."""
    util = sys.modules.setdefault("homeassistant.util", types.ModuleType("homeassistant.util"))
    stub = getattr(util, "dt", None) or sys.modules.setdefault("homeassistant.util.dt", types.ModuleType("homeassistant.util.dt"))
    if not hasattr(stub, "as_local"):
        stub.as_local = lambda value: value
    util.dt = sys.modules["homeassistant.util.dt"] = stub


class LiveCharging(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        ensure_local_time()
        self.now = 100000
        self.calls, self.history, self.store, self.states = [], [], {}, {}
        self.fail = False
        async def db(method, vehicle, key, value=None):
            if method == "get":
                return deepcopy(self.store.get(key, value))
            self.store[key] = deepcopy(value)
        async def send(device, payload):
            if self.fail:
                raise ValueError("Phone unavailable")
            self.assertLessEqual(len(payload["data"]["tag"].encode()), 64)
            self.calls.append((device, payload))
            return device
        async def record(rule, status, **details):
            self.history.append((rule, status, details))
        async def persist():
            self.store['saved_activity'] = deepcopy(self.history)
        config = {"enabled": True, "rules": [], "live_charging": {**live.DEFAULT, "min_interval": 120, "enabled": True, "devices": ["notify.current_phone"]}}
        self.owner = SimpleNamespace(config=config, lock=asyncio.Lock(), db=db, send_to_recipient=send, record=record, persist=persist,
                                     runtime=SimpleNamespace(vehicle="a" * 80, entities={"batt": "battery", "ac": "ac", "dc": "dc", "charging": "charging", "plug": "plug"}, config={"prefix": "s05", "name": "My car", "lvl_green": "#11aa22"}), hass=SimpleNamespace(states=self.states))
        self.owner.runtime.known_entity = lambda entity: entity in self.states
        self.owner.runtime.resolve_entity = lambda logical: logical.replace(".", ".s05_", 1)  # English id, as the real resolver falls back to
        self.activity = live.LiveCharging(self.owner)
        self.support = patch.object(live, "supported", return_value=True)
        self.supported = self.support.start()
        self.clock = patch.object(live.time, "time", side_effect=lambda: self.now)
        self.clock.start()
        self.addCleanup(self.support.stop)
        self.addCleanup(self.clock.stop)
        self.readings()

    def state(self, name, value, age=0, **attributes):
        self.states[name] = SimpleNamespace(state=str(value), last_reported=datetime.fromtimestamp(self.now-age, timezone.utc), attributes=attributes)

    def readings(self, battery=60, charging=True):
        self.state("battery", battery)
        self.state("ac", 16 if charging else 0)
        self.state("dc", 0)
        self.state("charging", "on" if charging else "off")
        self.state("plug", "on")

    async def test_start_real_payload_and_no_unchanged_tick_pushes(self):
        await self.activity.tick()
        self.assertEqual(len(self.calls), 1)
        data = self.calls[0][1]["data"]
        self.assertTrue(data["live_update"])
        self.assertEqual(data["progress"], 60)
        self.assertEqual(data["color"], "#11aa22")
        self.assertNotIn("AC", self.calls[0][1]["message"])
        self.assertNotIn(" A", self.calls[0][1]["message"])
        self.assertRegex(self.calls[0][1]["message"], r"^Updated \d{2}:\d{2}$")
        self.assertFalse(data["chronometer"])
        self.assertEqual(data["notification_icon"], "mdi:lightning-bolt-circle")
        self.assertEqual(live.validate_live({"icon": "mdi:flash"})["icon"], "mdi:flash")
        self.assertEqual(self.activity.payload(self.activity.snapshot(self.now, self.activity.options()), {**self.activity.options(), "icon": "mdi:flash"}, "t")["data"]["notification_icon"], "mdi:flash")
        self.now += 600
        await self.activity.tick()
        self.assertEqual(len(self.calls), 1, "No push when sensor readings have not been reported again")

    async def test_throttle_and_battery_step_updates_reuse_tag(self):
        await self.activity.tick()
        tag = self.calls[0][1]["data"]["tag"]
        self.now += 30
        self.readings(65)
        await self.activity.tick()
        self.assertEqual(len(self.calls), 1)
        self.now += 90
        await self.activity.tick()
        self.assertEqual(len(self.calls), 2)
        self.assertEqual(self.calls[-1][1]["data"]["tag"], tag)
        self.now += 120
        self.readings(66)
        await self.activity.tick()
        self.assertEqual(len(self.calls), 2)
        self.now += 180
        self.readings(66)
        await self.activity.tick()
        self.assertEqual(len(self.calls), 3, "Fresh readings refresh the reported time at most every five minutes")

    async def test_timer_uses_sensor_timestamp_not_test_send_time(self):
        self.state("sensor.s05_remaining_charge_time_h_mm", "01:20", age=300)
        await self.activity.tick()
        data = self.calls[0][1]["data"]
        # Hours and minutes as text (no seconds); the end comes from the sensor timestamp, not the send time.
        self.assertFalse(data["chronometer"])
        self.assertNotIn("when", data)
        self.assertEqual(data["text_color"], "#FFFFFF")
        self.assertTrue(self.calls[0][1]["message"].startswith("Est. 1h 15m remaining"))
        self.assertNotRegex(self.calls[0][1]["message"], r"\d:\d\d:\d\d")
        self.now += 120
        self.readings(65)
        await self.activity.tick()
        self.assertTrue(self.calls[-1][1]["message"].startswith("Est. 1h 13m remaining"))

    async def test_the_time_left_runs_to_the_charging_target_like_the_card(self):
        self.state("sensor.s05_remaining_charge_time_h_mm", "01:20", age=0)
        level = self.activity.snapshot(self.now, self.activity.options())["battery"]
        target = level + 10
        self.owner.runtime.config = {**self.owner.runtime.config, "charge_target": target}
        snap = self.activity.snapshot(self.now, self.activity.options())
        self.assertEqual((snap["goal"], snap["end"]), (target, round(self.now + 4800 * 10 / (100 - level))))
        message = self.activity.payload(snap, self.activity.options(), "tag", now=self.now)["message"]
        self.assertRegex(message, rf"^Est\. .+ to {target}% · ")
        for reached in (0, 100, level, level - 5):
            self.owner.runtime.config["charge_target"] = reached
            snap = self.activity.snapshot(self.now, self.activity.options())
            self.assertEqual((snap["goal"], snap["end"]), (100, self.now + 4800), "no target ahead: to full")

    async def test_no_invented_timer_for_expired_or_invalid_duration(self):
        for value in ("00:01", "invalid", "00:99"):
            self.state("sensor.s05_remaining_charge_time_h_mm", value, age=300)
            snap = self.activity.snapshot(self.now, self.activity.options())
            self.assertIsNone(snap["end"])

    async def test_explicit_stop_clears_after_grace_and_new_session_has_new_tag(self):
        await self.activity.tick()
        old_tag = self.calls[0][1]["data"]["tag"]
        self.now += 300
        self.readings(charging=False)
        await self.activity.tick()
        self.assertEqual(len(self.calls), 1)
        self.now += 30
        await self.activity.tick()
        self.assertEqual(self.calls[-1][1], {"message": "clear_notification", "data": {"tag": old_tag}})
        self.assertEqual([(row[0]["id"], row[1]) for row in self.history], [("live_charging", "live_started"), ("live_charging", "live_ended")])
        self.now += 300
        self.readings()
        await self.activity.tick()
        self.assertNotEqual(self.calls[-1][1]["data"]["tag"], old_tag)

    async def test_unknown_or_stale_readings_end_activity_only_after_the_age_limit(self):
        await self.activity.tick()
        self.state("battery", "unavailable")
        self.now += 300
        await self.activity.tick()
        self.now += 1700
        await self.activity.tick()
        self.assertEqual(len(self.calls), 1)
        self.assertTrue(self.activity.state["active"], "a short outage does not end it")
        self.now += 200
        await self.activity.tick()
        self.assertEqual(self.calls[-1][1]["message"], "clear_notification", "a car that stays unreachable does not leave it on the phone")
        self.assertEqual(self.history[-1][1], "live_ended")

    async def test_global_disable_clears_and_keeps_test_targets(self):
        await self.activity.test(self.activity.options())
        await self.activity.tick()
        self.owner.config["enabled"] = False
        self.now += 120
        await self.activity.tick()
        self.assertEqual(self.calls[-1][1]["message"], "clear_notification")
        self.assertEqual(self.activity.state["test_devices"], ["notify.current_phone"])

    async def test_removed_recipient_is_cleared(self):
        await self.activity.tick()
        self.owner.config["live_charging"]["devices"] = ["notify.replacement"]
        self.now += 120
        await self.activity.tick()
        self.assertEqual(self.calls[-2][0], "notify.current_phone")
        self.assertEqual(self.calls[-2][1]["message"], "clear_notification")
        self.assertEqual(self.calls[-1][0], "notify.replacement")

    async def test_restart_does_not_restart_same_activity(self):
        await self.activity.tick()
        restored = live.LiveCharging(self.owner)
        await restored.start()
        await restored.tick()
        self.assertEqual(len(self.calls), 1)

    async def test_tests_are_isolated_stable_and_end_all_previous_test_devices(self):
        await self.activity.tick()
        real_tag = self.calls[-1][1]["data"]["tag"]
        await self.activity.test(self.activity.options())
        test_tag = self.calls[-1][1]["data"]["tag"]
        self.assertNotEqual(real_tag, test_tag)
        await self.activity.test(self.activity.options())
        self.assertEqual(self.calls[-1][1]["data"]["tag"], test_tag)
        options = {**self.activity.options(), "devices": ["notify.new_phone"]}
        await self.activity.test(options)
        ended = await self.activity.test(options, stop=True)
        self.assertEqual(len(ended["deliveries"]), 2)
        self.assertTrue(self.activity.state["active"], "Ending a test must not end the real charging activity")
        self.assertNotIn("test_devices", self.activity.state)

    async def test_parked_test_reports_real_status_and_no_fake_countdown(self):
        self.readings(charging=False)
        await self.activity.test(self.activity.options())
        self.assertIn("Not charging", self.calls[-1][1]["title"])
        self.assertFalse(self.calls[-1][1]["data"]["chronometer"])

    async def test_delivery_failure_retries_throttled_and_is_not_accepted(self):
        self.fail = True
        await self.activity.tick()
        self.assertEqual(len(self.store['saved_activity']), 1, 'Live delivery failures must survive a restart even without a regular alert firing')
        self.assertFalse(self.activity.state["active"])
        self.assertEqual(len(self.history), 1)
        self.now += 15
        self.fail = False
        await self.activity.tick()
        self.assertFalse(self.calls)
        self.now += 105
        await self.activity.tick()
        self.assertEqual(len(self.calls), 1)

    async def test_unsupported_core_never_sends_and_test_explains_requirement(self):
        self.supported.return_value = False
        await self.activity.tick()
        self.assertFalse(self.calls)
        with self.assertRaisesRegex(ValueError, "2026.7"):
            await self.activity.test(self.activity.options())

    async def test_ending_sends_only_the_documented_clear_and_repeats_it(self):
        await self.activity.tick()
        old_tag = self.calls[0][1]["data"]["tag"]
        self.now += 300
        self.readings(charging=False)
        await self.activity.tick()
        self.now += 30
        await self.activity.tick()
        self.assertEqual([call[1]["message"] for call in self.calls[1:]], ["clear_notification"],
                         "a message other than clear_notification is not a command: iOS would show it as a notification")
        self.assertEqual(self.calls[1][1], {"message": "clear_notification", "data": {"tag": old_tag}})
        self.assertNotIn("live_activity", self.calls[1][1]["data"])
        self.now += 31
        await self.activity.tick()
        self.assertEqual(len(self.calls), 3, "the clear is repeated once after 30 s")
        self.now += 31
        await self.activity.tick()
        self.assertEqual(len(self.calls), 4, "and once more after 60 s")

    def late_phone(self, *tags, names=("notify.current_phone", "mobile_app_phone"), until=None):
        """The internal list of Home Assistant: the phone reported these live notifications."""
        self.tokens = {"hook": {tag: {"token": "secret", "expires_at": until or self.now + 3600} for tag in tags}}
        self.owner.hass.data = {"mobile_app": {"live_activity_tokens": self.tokens}}
        self.owner.phone_names = lambda webhook: list(names) if webhook == "hook" else []

    async def ended(self):
        """One charge that ended, with its three clears; returns its tag."""
        await self.activity.tick()
        tag = self.calls[0][1]["data"]["tag"]
        self.now += 300
        self.readings(charging=False)
        for wait in (0, 30, 31, 31):
            self.now += wait
            await self.activity.tick()
        self.assertEqual(len(self.calls), 4)
        self.calls.clear()
        return tag

    async def test_a_notification_the_iphone_reports_late_is_cleared(self):
        tag = await self.ended()
        self.now += 300
        await self.activity.tick()
        self.assertEqual(self.calls, [], "nothing reported: no more clears")
        self.late_phone(tag)
        await self.activity.tick()
        self.assertEqual(self.calls, [("notify.current_phone", {"message": "clear_notification", "data": {"tag": tag}})])
        self.now += 15
        await self.activity.tick()
        self.assertEqual(len(self.calls), 1, "not again within 30 seconds")
        self.tokens["hook"].clear()  # Home Assistant drops it when the phone took the clear
        self.now += 60
        await self.activity.tick()
        self.assertEqual(len(self.calls), 1)

    async def test_late_clears_stop_after_a_limit(self):
        self.late_phone(await self.ended(), until=self.now + 90000)
        for _ in range(live.LATE_TRIES + 5):
            self.now += 31
            await self.activity.tick()
        self.assertEqual(len(self.calls), live.LATE_TRIES)

    async def test_a_late_clear_works_after_a_restart(self):
        tag = await self.ended()
        self.late_phone(tag)
        self.activity = live.LiveCharging(self.owner)
        await self.activity.start()
        await self.activity.tick()
        self.assertEqual([call[1]["data"]["tag"] for call in self.calls], [tag])

    async def test_a_showing_charge_another_car_and_a_test_are_never_cleared_late(self):
        await self.activity.tick()
        tag = self.calls[0][1]["data"]["tag"]
        self.late_phone(tag, "dc_charge_" + "0" * 20 + "_" + "1" * 16, self.activity.tag(test=True), "another_app")
        self.now += 60
        await self.activity.tick()
        self.assertEqual(len(self.calls), 1)
        self.activity = live.LiveCharging(self.owner)  # a restart during the charge
        await self.activity.start()
        await self.activity.tick()
        self.assertNotIn("clear_notification", [call[1]["message"] for call in self.calls])

    async def test_a_phone_removed_from_the_list_is_cleared_late_during_the_charge(self):
        await self.activity.tick()
        tag = self.calls[0][1]["data"]["tag"]
        self.owner.config["live_charging"]["devices"] = ["notify.other"]
        self.activity.state["active"] = {"notify.other": {"sent": self.now, "signature": [], "end": None, "updated": self.now}}
        self.late_phone(tag)
        self.calls.clear()
        await self.activity.tick()
        self.assertIn(("notify.current_phone", {"message": "clear_notification", "data": {"tag": tag}}), self.calls)

    async def test_an_older_saved_phone_name_counts_as_the_same_phone(self):
        self.owner.config["live_charging"]["devices"] = ["mobile_app_phone"]
        await self.activity.tick()
        self.late_phone(self.calls[0][1]["data"]["tag"])
        self.now += 60
        await self.activity.tick()
        self.assertEqual(len(self.calls), 1, "it is showing under the older name")

    async def test_an_unknown_or_expired_list_does_nothing(self):
        tag = await self.ended()
        self.late_phone(tag, until=self.now - 1)
        await self.activity.tick()
        for data in (None, {}, {"mobile_app": None}, {"mobile_app": {"live_activity_tokens": [1]}},
                     {"mobile_app": {"live_activity_tokens": {"hook": None}}}, {"mobile_app": {"live_activity_tokens": {"hook": {tag: "x", 5: {}}}}}):
            self.owner.hass.data = data
            await self.activity.tick()
        self.assertEqual(self.calls, [])
        self.late_phone(tag, names=())
        await self.activity.tick()
        self.assertEqual(self.calls, [], "a phone that is unknown or switched off")

    async def test_ending_a_test_sends_only_the_clear(self):
        await self.activity.test(self.activity.options())
        sent = len(self.calls)
        await self.activity.test(self.activity.options(), stop=True)
        self.assertEqual([call[1]["message"] for call in self.calls[sent:]], ["clear_notification"])

    def test_default_interval_is_five_minutes(self):
        self.assertEqual(live.validate_live({})["min_interval"], 300)

    def test_settings_validation(self):
        for change in ({"min_interval": 0}, {"min_interval": True}, {"battery_step": 50}, {"enabled": "yes"}, {"devices": ["notify.bad-name"]}, {"extra": 1}, {"devices": []}, {"icon": "hass:flash"}, {"icon": 5}):
            with self.assertRaises(ValueError):
                live.validate_live({**self.activity.options(), **change})

    def test_saved_mapping_is_used_only_while_known(self):
        self.owner.runtime.resolve_entity = lambda logical: "sensor.car_remaining" if logical == "sensor.remaining" else logical
        self.owner.runtime.config["entities"] = {"sensor.remaining": "sensor.old_remaining"}
        self.state("sensor.car_remaining", 42)
        # 1. saved id that Home Assistant no longer knows: the resolver result is used
        self.assertIs(self.activity.get("remaining", "sensor.remaining"), self.states["sensor.car_remaining"])
        # 2. saved id that still exists: used unchanged
        self.state("sensor.old_remaining", 7)
        self.assertIs(self.activity.get("remaining", "sensor.remaining"), self.states["sensor.old_remaining"])

    async def test_restored_battery_is_not_fresh_evidence(self):
        self.state("battery", 70, restored=True)
        await self.activity.tick()
        self.assertFalse(self.calls)

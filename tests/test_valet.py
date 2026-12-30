"""Valet guard: rules, storage, messages and summary. Time, car states and notifications are mocked."""
import asyncio
from copy import deepcopy
from datetime import datetime, timezone
import importlib
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest

from ha_fixtures import install_defaults, stub

install_defaults()


def _mark_callback(fn):
    fn._hass_cb = True
    return fn


stub("homeassistant.core", callback=_mark_callback)

LATER, INTERVALS = [], []
SAVED = {}


def _is_callback(action):
    from functools import partial
    if isinstance(action, partial):
        return _is_callback(action.func)
    return bool(getattr(action, "_hass_cb", False))


def fake_later(hass, delay, action):
    if not _is_callback(action):
        raise AssertionError("async_call_later needs a function decorated with @callback")
    item = {"delay": delay, "action": action, "cancelled": False}
    LATER.append(item)
    return lambda: item.update(cancelled=True)


def fake_interval(hass, cb, interval):
    item = {"cb": cb, "interval": interval, "cancelled": False}
    INTERVALS.append(item)
    return lambda: item.update(cancelled=True)


class FakeStore:
    def __init__(self, hass, version, key):
        self.key = key

    async def async_load(self):
        return deepcopy(SAVED.get(self.key))

    async def async_save(self, data):
        SAVED[self.key] = deepcopy(data)

    def async_delay_save(self, producer, delay):
        SAVED[self.key] = deepcopy(producer())


class FakeRegistry:
    def __init__(self, entries):
        self.entities = {e.entity_id: e for e in entries}

    def async_get(self, entity_id):
        return self.entities.get(entity_id)


stub("homeassistant.helpers.event", async_call_later=fake_later, async_track_time_interval=fake_interval,
     async_track_state_change_event=lambda hass, ids, cb: (lambda: None))
stub("homeassistant.helpers.storage", Store=FakeStore)
stub("homeassistant.helpers.entity_registry", async_get=lambda hass: hass.registry)

package = ModuleType("dcvalet")
package.__path__ = [str(Path(__file__).resolve().parents[1] / "custom_components" / "deepal_companion")]
sys.modules.setdefault("dcvalet", package)
valet = importlib.import_module("dcvalet.valet")
car_log = importlib.import_module("dcvalet.car_log")
notifications = importlib.import_module("dcvalet.notifications")

T0 = datetime(2026, 12, 29, 20, 10, tzinfo=timezone.utc).timestamp()


def st(value, attrs=None, changed=None):
    return SimpleNamespace(state=value, attributes=attrs or {},
                           last_changed=SimpleNamespace(timestamp=lambda: T0 if changed is None else changed))


def entry(entity_id, unique_id, domain="binary_sensor"):
    return SimpleNamespace(entity_id=entity_id, unique_id=unique_id, domain=domain, platform="deepal", device_id="dev")


class FakeHass:
    def __init__(self):
        self.data = {}
        self.states = SimpleNamespace(get=lambda entity: self.data.get(entity))
        self.config = SimpleNamespace(language="el", time_zone="UTC", time_format="24")
        self.locale = {"time_format": "24"}
        self.registry = FakeRegistry([])


class FakeHub:
    def __init__(self):
        self.changed_calls = []

    def changed(self, vehicle):
        self.changed_calls.append(vehicle)

    async def db(self, *args, **kwargs):
        return []


class FakeEngine:
    def __init__(self, vehicle, devices=("mobile_app_a", "mobile_app_b"), enabled=True, fail=()):
        self.vehicle = vehicle
        self.devices = list(devices)
        self.fail = set(fail)
        self.calls = []
        self.history = []
        self.persisted = 0
        self.hold = None
        self.active = 0
        self.overlap = False
        self.config = {"enabled": enabled, "rules": [{"enabled": True, "devices": list(devices)}] if devices else []}

    async def deliver(self, rule, preview, token, silent=False, only=None, announce=True):
        self.active += 1
        if self.active > 1:
            self.overlap = True
        try:
            targets = list(only) if only is not None else list(rule["devices"])
            tag = notifications.notification_tag(self.vehicle, rule["id"])
            self.calls.append({"rule": deepcopy(rule), "title": preview.get("title"), "message": preview.get("message"),
                               "silent": silent, "only": only, "announce": announce, "tag": tag, "targets": targets})
            if self.hold is not None:
                await self.hold.wait()
            await asyncio.sleep(0)
            out = []
            for device in targets:
                out.append({"service": device, "status": "error" if device in self.fail else "accepted"})
            if announce:
                self.history.insert(0, {"rule_id": rule["id"], "title": preview.get("title"),
                                        "message": preview.get("message"), "tag": tag})
            return out
        finally:
            self.active -= 1

    async def persist(self):
        self.persisted += 1


def make_states(vehicle, *, lock="off", pow_value="off", batt="80", odo="1000", odo_unit="km",
                charging="off", door_fl="off", win_fl="off", trunk="off", hood="off", odo_changed=None):
    ent = {
        "lock": ("binary_sensor.%s_doors_lock_state" % vehicle, "binary_sensor", "deepal_%s_doors_locked" % vehicle),
        "trunk": ("binary_sensor.%s_trunk" % vehicle, "binary_sensor", "deepal_%s_trunk" % vehicle),
        "hood": ("binary_sensor.%s_hood" % vehicle, "binary_sensor", "deepal_%s_hood" % vehicle),
        "last_updated": ("sensor.%s_last_updated" % vehicle, "sensor", "deepal_%s_last_updated" % vehicle),
    }
    names = {"door_fl": "front_left", "door_fr": "front_right", "door_rl": "rear_left", "door_rr": "rear_right"}
    for role, key in names.items():
        ent[role] = ("binary_sensor.%s_%s" % (vehicle, role), "binary_sensor", "deepal_%s_door_%s" % (vehicle, key))
        ent["win_" + role[5:]] = ("binary_sensor.%s_win_%s" % (vehicle, role[5:]), "binary_sensor",
                                  "deepal_%s_window_%s_open" % (vehicle, key))
    mapped = {
        "batt": "sensor.%s_battery_level" % vehicle, "pow": "sensor.%s_power_status" % vehicle,
        "odo": "sensor.%s_total_odometer" % vehicle, "charging": "binary_sensor.%s_charging" % vehicle,
        "cloud": "binary_sensor.%s_cloud_connection" % vehicle, "plug": "binary_sensor.%s_charger_plugged" % vehicle,
    }
    values = {
        "lock": lock, "trunk": trunk, "hood": hood, "door_fl": door_fl, "door_fr": "off", "door_rl": "off", "door_rr": "off",
        "win_fl": win_fl, "win_fr": "off", "win_rl": "off", "win_rr": "off",
        "batt": batt, "pow": pow_value, "odo": odo, "charging": charging, "cloud": "on", "plug": "off",
    }
    attrs = {"odo": {"unit_of_measurement": odo_unit}, "batt": {"unit_of_measurement": "%"}}
    data = {}
    for role, value in values.items():
        entity = mapped.get(role) or ent[role][0]
        changed = (odo_changed if role == "odo" and odo_changed is not None else T0)
        data[entity] = st(value, attrs.get(role, {}), changed)
    data[mapped["odo"]] = st(odo, attrs["odo"], T0 if odo_changed is None else odo_changed)
    data[ent["last_updated"][0]] = st("2026-12-29T20:09:00+00:00")
    return ent, mapped, data


async def make_env(vehicle="s05", *, missing=(), lock="off", pow_value="off", batt="80", odo="1000",
                   odo_unit="km", charging="off", door_fl="off", win_fl="off", trunk="off", hood="off",
                   odo_changed=None, engine=True, devices=("mobile_app_a", "mobile_app_b"), enabled=True, fail=(),
                   saved=None, hass=None, start_log=True, start_valet=True):
    if hass is None:
        hass = FakeHass()
    ent, mapped, data = make_states(vehicle, lock=lock, pow_value=pow_value, batt=batt, odo=odo, odo_unit=odo_unit,
                                    charging=charging, door_fl=door_fl, win_fl=win_fl, trunk=trunk, hood=hood,
                                    odo_changed=odo_changed)
    hass.data.update(data)
    entries = []
    skip = set(missing)
    for role, (entity_id, domain, unique_id) in ent.items():
        if role in skip:
            continue
        entries.append(entry(entity_id, unique_id, domain))
    hass.registry = FakeRegistry(entries)
    runtime_entities = {}
    for role, entity_id in mapped.items():
        if role in skip or (role == "batt" and "battery" in skip) or role in ("pow",) and "power" in skip:
            continue
        runtime_entities[role] = entity_id
    eng = FakeEngine(vehicle, devices=devices, enabled=enabled, fail=fail) if engine else None
    runtime = SimpleNamespace(hass=hass, vehicle=vehicle, name=vehicle.upper(), _device_id="dev", entities=runtime_entities,
                              notifications=eng, preconditioning=SimpleNamespace(history=[]), hub=FakeHub(),
                              car_log=None, valet=None)
    env = SimpleNamespace(now=T0, hass=hass, runtime=runtime, engine=eng)
    env.clock = lambda: env.now
    log = None
    if start_log:
        log = car_log.CarLog(runtime)
        runtime.car_log = log
        if saved and ("deepal_companion_car_log_" + vehicle) in saved:
            SAVED["deepal_companion_car_log_" + vehicle] = deepcopy(saved["deepal_companion_car_log_" + vehicle])
        await log.start()
    env.log = log
    manager = None
    if start_valet:
        manager = valet.Valet(runtime, clock=env.clock)
        runtime.valet = manager
        if saved and ("deepal_companion_valet_" + vehicle) in saved:
            SAVED["deepal_companion_valet_" + vehicle] = deepcopy(saved["deepal_companion_valet_" + vehicle])
        await manager.start()
    env.valet = manager
    await drain(env)
    return env


async def drain(env):
    for _ in range(30):
        tasks = [t for t in list(getattr(env.valet, "_background", set())) if not t.done()]
        if not tasks:
            await asyncio.sleep(0)
            break
        await asyncio.gather(*tasks, return_exceptions=True)
        await asyncio.sleep(0)


async def emit(env, role, value, at=None, attrs=None):
    when = env.now if at is None else at
    entity = env.log.entities.get(role) or env.runtime.entities.get(role)
    assert entity, role
    old = env.hass.data.get(entity)
    data = dict(getattr(old, "attributes", {}) or {})
    if attrs:
        data.update(attrs)
    new = st(value, data, when)
    env.hass.data[entity] = new
    env.log.handle(entity, new, now=when)
    await drain(env)


async def begin(env):
    result = await env.valet.begin(user=SimpleNamespace(id="owner"), context=None)
    await drain(env)
    return result


async def finish(env, ident=None):
    result = await env.valet.finish(ident or env.valet.state["active"]["id"], user=SimpleNamespace(id="owner"), context=None)
    await drain(env)
    return result


def message_texts(env):
    return [call["message"] for call in env.engine.calls]


class PureRules(unittest.TestCase):
    def test_settings_are_checked_and_partial(self):
        self.assertEqual(valet.validate_settings({}), {})
        self.assertEqual(valet.validate_settings({"unlock": False, "distance_km": 5}), {"unlock": False, "distance_km": 5})
        for bad in ({"distance_km": 4}, {"distance_km": True}, {"unlock": "yes"}, {"unknown": 1}, []):
            with self.assertRaises(ValueError):
                valet.validate_settings(bad)
        clean = valet._clean_settings({"battery": True, "distance_km": 99, "unlock": "no"})
        self.assertEqual(clean, {"unlock": True, "openings": True, "distance": True, "distance_km": 3, "battery": True})

    def test_distance_ignores_zero_reset_jump_and_counts_plausible_steps(self):
        active = {"start": 0, "odometer_start": 100.0, "odometer_last": 100.0, "distance": 0.0, "odo_at": 0, "odo_odd": None}
        self.assertIsNone(valet.distance_update(active, 60, 0))
        self.assertEqual(active["distance"], 0.0)
        self.assertEqual(valet.distance_update(active, 120, 100.2), "moved")
        self.assertAlmostEqual(active["distance"], 0.2)
        self.assertIsNone(valet.distance_update(active, 130, 500))
        self.assertAlmostEqual(active["distance"], 0.2)
        self.assertEqual(valet.distance_update(active, 400, 100.5), "moved")
        self.assertAlmostEqual(active["distance"], 0.5)
        reset = {"start": 0, "odometer_start": 100.0, "odometer_last": 100.0, "distance": 0.0, "odo_at": 0, "odo_odd": None}
        self.assertIsNone(valet.distance_update(reset, 60, 50.0))
        self.assertEqual(valet.distance_update(reset, 120, 50.0), "reset")
        self.assertAlmostEqual(reset["distance"], 0.0, msg="the drop itself is not distance")
        self.assertEqual(valet.distance_update(reset, 180, 51.0), "moved")
        self.assertAlmostEqual(reset["distance"], 1.0)

    def test_distance_partial_when_no_reading_at_press(self):
        active = {"start": 0, "odometer_start": None, "odometer_last": None, "distance": None, "odo_at": None, "odo_odd": None}
        self.assertEqual(valet.distance_update(active, 10, 1000.0), "baseline")
        self.assertTrue(active["distance_partial"])
        self.assertEqual(active["distance"], 0.0)
        self.assertEqual(valet.distance_update(active, 60, 1001.5), "moved")
        self.assertAlmostEqual(active["distance"], 1.5)

    def test_distance_shown_in_car_unit(self):
        self.assertEqual(valet.display_distance(1609.344, "mi"), 1000.0)
        self.assertEqual(valet.distance_text(3.218688, "mi"), "2 mi")
        self.assertEqual(valet.distance_text(3.0, "mi"), "1.9 mi")
        self.assertEqual(valet.distance_text(4.0, "km"), "4 km")

    def test_timeline_joins_unlock_open_and_hides_lock_next_to_parked(self):
        rows = [
            {"cat": "security", "kind": "locked", "title": "Doors locked", "time": 105},
            {"cat": "security", "kind": "unlocked", "title": "Doors unlocked", "time": 200},
            {"cat": "security", "kind": "door_open", "title": "Front left door opened", "time": 205},
            {"cat": "security", "kind": "door_closed", "title": "Front left door closed", "time": 220},
        ]
        out = valet.build_timeline(rows, 100, 300, 105)
        self.assertEqual([(item["kind"], item["time"]) for item in out],
                         [("handover", 100), ("parked", 105), ("unlocked_open", 200), ("received", 300)])
        self.assertEqual(out[2]["roles"], ["door_fl"])
        out2 = valet.build_timeline(rows[1:], 100, 300, None)
        self.assertEqual([item["kind"] for item in out2], ["handover", "unlocked_open", "received"])

    def test_parked_rule_handles_missing_power_and_wait(self):
        hass = FakeHass()
        hass.data = {"sensor.odo": st("1000", changed=1000), "sensor.pow": st("on", changed=1000)}
        entities = {"odo": "sensor.odo", "pow": "sensor.pow"}
        self.assertFalse(valet.is_parked(hass, entities, 1000 + 10))
        self.assertFalse(valet.is_parked(hass, entities, 1000 + 599))
        self.assertTrue(valet.is_parked(hass, entities, 1000 + 600))
        hass.data["sensor.pow"] = st("off", changed=2000)
        self.assertTrue(valet.is_parked(hass, entities, 2000))
        hass.data["sensor.pow"] = st("unavailable", changed=2000)
        self.assertFalse(valet.is_parked(hass, entities, 2300))
        self.assertTrue(valet.is_parked(hass, entities, 2600))
        self.assertFalse(valet.is_parked(hass, {"pow": "sensor.pow"}, 9999), "without odometer nothing is assumed")


class ValetTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        SAVED.clear()
        LATER.clear()
        INTERVALS.clear()

    async def test_case1_parked_and_locked_arms_at_once(self):
        env = await make_env()
        result = await begin(env)
        self.assertTrue(result["accepted"])
        self.assertEqual(env.valet.state["active"]["phase"], "guarding")
        self.assertEqual(env.valet.state["active"]["parked_at"], T0)
        self.assertEqual(env.engine.calls, [])

    async def test_case2_engine_on_or_doors_open_waits_before_messages(self):
        env = await make_env(lock="on", pow_value="on", door_fl="on")
        await begin(env)
        self.assertEqual(env.valet.state["active"]["phase"], "waiting")
        env.now = T0 + 10
        await emit(env, "lock", "off", env.now)       # locked, but power still on and fresh: not parked
        self.assertEqual(env.valet.state["active"]["phase"], "waiting")
        await emit(env, "door_fl", "off", env.now)
        self.assertEqual(env.engine.calls, [], "no message while waiting for parked and locked")
        env.now = T0 + 20
        await emit(env, "pow", "off", env.now)
        self.assertEqual(env.valet.state["active"]["phase"], "guarding")
        self.assertEqual(env.engine.calls, [])
        env.now = T0 + 30
        await emit(env, "lock", "on", env.now)
        self.assertEqual(len(env.engine.calls), 1)
        self.assertEqual(env.valet.state["active"]["phase"], "waiting")

    async def test_case3_driving_away_only_reports_distance_above_limit(self):
        env = await make_env(lock="on", pow_value="on")
        env.now = T0
        await begin(env)
        env.now = T0 + 60
        await emit(env, "odo", "1001", env.now, attrs={"unit_of_measurement": "km"})
        env.now = T0 + 120
        await emit(env, "pow", "off", env.now)
        await emit(env, "lock", "off", env.now)
        self.assertEqual(env.valet.state["active"]["phase"], "guarding")
        self.assertEqual(env.engine.calls, [])
        env.now = T0 + 600
        await emit(env, "odo", "1004", env.now, attrs={"unit_of_measurement": "km"})
        self.assertEqual(len(env.engine.calls), 1)
        call = env.engine.calls[0]
        self.assertEqual(call["rule"]["id"], "valet_distance")
        self.assertEqual(call["rule"]["severity"], "important")
        self.assertEqual(call["rule"]["buttons"], [])
        self.assertEqual(call["title"], "Valet · S05")
        self.assertIn("4 km", call["message"])
        self.assertIn("3 km", call["message"])
        await emit(env, "odo", "1005", env.now + 60, attrs={"unit_of_measurement": "km"})
        self.assertEqual(len(env.engine.calls), 1, "only once per session")

    async def test_case4_unlock_door_window_is_one_sound_and_one_silent_update(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        env.now = T0 + 11
        await emit(env, "door_fl", "on", env.now)
        env.now = T0 + 11.5
        await emit(env, "win_fl", "on", env.now)
        self.assertEqual(len(env.engine.calls), 2)
        first, second = env.engine.calls
        self.assertEqual(first["rule"]["id"], second["rule"]["id"])
        self.assertEqual(first["tag"], second["tag"])
        self.assertFalse(first["silent"])
        self.assertTrue(first["announce"])
        self.assertTrue(second["silent"])
        self.assertFalse(second["announce"])
        self.assertEqual(first["message"], "Το αμάξι ξεκλείδωσε στις 20:10.")
        self.assertEqual(second["message"], "Ξεκλείδωσε στις 20:10 και άνοιξε: Εμπρός αριστερή πόρτα.")
        self.assertEqual(len(env.engine.history), 1, "the silent update does not add a second Activity row")
        self.assertEqual(env.engine.history[0]["message"], second["message"])
        self.assertEqual(env.valet.state["active"]["notifications"], 1)
        self.assertFalse(any(item["delay"] == 2 for item in LATER), "the window with its door is not delayed or announced")
        result = await finish(env, env.valet.state["active"]["id"])
        self.assertEqual(result["summary"]["openings"], 1)
        self.assertEqual(result["summary"]["notifications"], 1)

    async def test_case4_window_before_its_door_is_dropped(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        env.now = T0 + 11
        await emit(env, "win_fl", "on", env.now)
        self.assertEqual(len([item for item in LATER if not item["cancelled"] and item["delay"] == 2]), 1)
        env.now = T0 + 11.5
        await emit(env, "door_fl", "on", env.now)
        pending = [item for item in LATER if item["delay"] == 2]
        self.assertTrue(pending[-1]["cancelled"])
        self.assertEqual(len(env.engine.calls), 2)
        self.assertIn("Εμπρός αριστερή πόρτα", env.engine.calls[-1]["message"])
        self.assertNotIn("παράθυρο", env.engine.calls[-1]["message"])

    async def test_case5_lock_then_second_unlock_gets_a_new_tag(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        env.now = T0 + 20
        await emit(env, "lock", "off", env.now)
        self.assertEqual(env.valet.state["active"]["phase"], "guarding")
        env.now = T0 + 30
        await emit(env, "lock", "on", env.now)
        self.assertEqual(len(env.engine.calls), 2)
        self.assertEqual(env.engine.calls[0]["rule"]["id"], "valet_access_1")
        self.assertEqual(env.engine.calls[1]["rule"]["id"], "valet_access_2")
        self.assertNotEqual(env.engine.calls[0]["tag"], env.engine.calls[1]["tag"])
        self.assertEqual(len(env.engine.history), 2, "the earlier message stays")
        self.assertEqual(env.valet.state["active"]["notifications"], 2)

    async def test_case6_remote_climate_power_on_alone_is_not_an_event(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + 5
        await emit(env, "pow", "on", env.now)
        env.now = T0 + 10
        await emit(env, "pow", "off", env.now)
        self.assertEqual(env.engine.calls, [])
        self.assertEqual(env.valet.state["active"]["phase"], "guarding")

    async def test_case7_power_on_locked_and_odometer_still_ten_minutes_arms(self):
        env = await make_env(lock="on", pow_value="on")
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "off", env.now)
        self.assertEqual(env.valet.state["active"]["phase"], "waiting")
        await env.valet.tick(T0 + 599)
        self.assertEqual(env.valet.state["active"]["phase"], "waiting")
        await env.valet.tick(T0 + 601)
        self.assertEqual(env.valet.state["active"]["phase"], "guarding")
        self.assertEqual(env.valet.state["active"]["parked_at"], T0 + 601)

    async def test_case9_unavailable_and_same_back_is_nothing(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "unavailable", env.now)
        await emit(env, "door_fl", "unavailable", env.now)
        env.now = T0 + 20
        await emit(env, "lock", "off", env.now)
        await emit(env, "door_fl", "off", env.now)
        self.assertEqual(env.engine.calls, [])
        self.assertEqual(env.valet.state["active"]["phase"], "guarding")

    async def test_case10_locked_before_gap_unlocked_after_one_late_message(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "unavailable", env.now)
        await emit(env, "door_fl", "unavailable", env.now)
        env.now = T0 + 30
        await emit(env, "lock", "on", env.now)
        await emit(env, "door_fl", "on", env.now)
        self.assertEqual(len(env.engine.calls), 1, "one late message, not a series")
        call = env.engine.calls[0]
        self.assertEqual(call["rule"]["id"], "valet_access_1")
        self.assertEqual(call["message"], "Βρέθηκε ξεκλείδωτο όταν επανήλθε η σύνδεση, στις 20:10.")
        self.assertEqual(env.valet.state["active"]["notifications"], 1)
        self.assertEqual(env.valet.state["active"]["phase"], "waiting")

    async def test_case8_restart_in_both_phases_keeps_one_session_and_sends_nothing_again(self):
        env = await make_env()
        first = await begin(env)
        ident = first["active"]["id"]
        await env.valet.stop()
        await env.log.stop()
        env.valet = valet.Valet(env.runtime, clock=env.clock)
        env.runtime.valet = env.valet
        await env.log.start()
        await env.valet.start()
        await drain(env)
        self.assertEqual(env.valet.state["active"]["id"], ident)
        self.assertEqual(env.valet.state["active"]["phase"], "guarding")
        self.assertEqual(env.engine.calls, [])
        env.now = T0 + 20
        await emit(env, "lock", "on", env.now)
        self.assertEqual(len(env.engine.calls), 1)
        self.assertEqual(env.engine.calls[0]["rule"]["id"], "valet_access_1")
        second_id = env.valet.state["active"]["id"]
        await env.valet.stop()
        await env.log.stop()
        env.valet = valet.Valet(env.runtime, clock=env.clock)
        env.runtime.valet = env.valet
        await env.log.start()
        await env.valet.start()
        await drain(env)
        self.assertEqual(env.valet.state["active"]["id"], second_id)
        self.assertEqual(env.valet.state["active"]["phase"], "waiting")
        self.assertEqual(len(env.engine.calls), 1, "no second message after restart")
        self.assertEqual(env.valet.state["active"]["notifications"], 1)

    async def test_case8_restart_while_waiting_keeps_phase_and_no_message(self):
        env = await make_env(lock="on", pow_value="on")
        await begin(env)
        ident = env.valet.state["active"]["id"]
        self.assertEqual(env.valet.state["active"]["phase"], "waiting")
        await env.valet.stop()
        await env.log.stop()
        env.valet = valet.Valet(env.runtime, clock=env.clock)
        env.runtime.valet = env.valet
        await env.log.start()
        await env.valet.start()
        await drain(env)
        self.assertEqual(env.valet.state["active"]["id"], ident)
        self.assertEqual(env.valet.state["active"]["phase"], "waiting")
        self.assertEqual(env.engine.calls, [])

    async def test_case10_restart_lock_changed_while_down_sends_one_late_message(self):
        env = await make_env()
        await begin(env)
        await env.valet.stop()
        await env.log.stop()
        env.hass.data[env.log.entities["lock"]] = st("on", changed=T0 + 50)
        env.now = T0 + 60
        env.valet = valet.Valet(env.runtime, clock=env.clock)
        env.runtime.valet = env.valet
        await env.log.start()
        await env.valet.start()
        await drain(env)
        self.assertEqual(len(env.engine.calls), 1)
        self.assertEqual(env.engine.calls[0]["rule"]["id"], "valet_access_1")
        self.assertIn("επανήλθε η σύνδεση", env.engine.calls[0]["message"])
        self.assertEqual(env.valet.state["active"]["phase"], "waiting")

    async def test_case11_odometer_glitches_do_not_make_false_distance(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + 30
        await emit(env, "odo", "0", env.now, attrs={"unit_of_measurement": "km"})
        env.now = T0 + 40
        await emit(env, "odo", "1000", env.now, attrs={"unit_of_measurement": "km"})
        env.now = T0 + 50
        await emit(env, "odo", "999999", env.now, attrs={"unit_of_measurement": "km"})
        env.now = T0 + 60
        await emit(env, "odo", "1000", env.now, attrs={"unit_of_measurement": "km"})
        self.assertEqual(env.valet.state["active"]["distance"], 0.0)
        self.assertEqual(env.engine.calls, [])
        env.now = T0 + 120
        await emit(env, "odo", "1000.2", env.now, attrs={"unit_of_measurement": "km"})
        self.assertAlmostEqual(env.valet.state["active"]["distance"], 0.2)

    async def test_case12_miles_car_compares_and_shows_in_miles(self):
        env = await make_env(odo="1000", odo_unit="mi")
        await begin(env)
        env.now = T0 + 60
        await emit(env, "odo", "1001", env.now, attrs={"unit_of_measurement": "mi"})
        self.assertEqual(env.engine.calls, [])
        env.now = T0 + 120
        await emit(env, "odo", "1002", env.now, attrs={"unit_of_measurement": "mi"})
        self.assertEqual(len(env.engine.calls), 1)
        msg = env.engine.calls[0]["message"]
        self.assertIn("2 mi", msg)
        self.assertIn("1.9 mi", msg)
        result = await finish(env)
        self.assertEqual(result["summary"]["distance"], 2.0)
        self.assertEqual(result["summary"]["unit"], "mi")

    async def test_case12_distance_missing_at_press_is_partial(self):
        env = await make_env(odo="unavailable", odo_changed=T0 - 700)
        await begin(env)
        active = env.valet.state["active"]
        self.assertIsNone(active["odometer_start"])
        self.assertTrue(active["distance_partial"])
        env.now = T0 + 30
        await emit(env, "odo", "1000", env.now, attrs={"unit_of_measurement": "km"})
        self.assertEqual(env.valet.state["active"]["odometer_start"], 1000.0)
        env.now = T0 + 120
        await emit(env, "odo", "1004", env.now, attrs={"unit_of_measurement": "km"})
        result = await finish(env)
        self.assertTrue(result["summary"]["distance_partial"])
        self.assertEqual(result["summary"]["distance"], 4.0)

    async def test_case13_missing_power_trunk_bonnet_battery_still_works(self):
        env = await make_env(missing=("power", "trunk", "hood", "battery"), odo_changed=T0 - 700)
        await begin(env)
        active = env.valet.state["active"]
        self.assertEqual(active["phase"], "guarding")
        self.assertIsNone(active["battery_start"])
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        self.assertEqual(len(env.engine.calls), 1)
        result = await finish(env)
        summary = result["summary"]
        self.assertIsNone(summary["battery_start"])
        self.assertIsNone(summary["battery_end"])
        self.assertEqual(summary["openings"], 0)
        self.assertEqual([item["kind"] for item in summary["timeline"]],
                         ["handover", "parked", "unlocked", "received"])

    async def test_case14_notifications_off_or_no_phone_still_keeps_session_and_summary(self):
        for kwargs in ({"enabled": False}, {"devices": ()}):
            SAVED.clear()
            LATER.clear()
            env = await make_env(**kwargs)
            await begin(env)
            env.now = T0 + 10
            await emit(env, "lock", "on", env.now)
            env.now = T0 + 20
            await emit(env, "door_fl", "on", env.now)
            self.assertEqual(env.engine.calls, [])
            self.assertEqual(env.valet.state["active"]["notifications"], 0)
            result = await finish(env)
            self.assertTrue(result["accepted"])
            summary = result["summary"]
            self.assertEqual(summary["openings"], 1)
            self.assertEqual(summary["notifications"], 0)
            self.assertEqual([item["kind"] for item in summary["timeline"]][0], "handover")
            self.assertEqual(summary["timeline"][-1]["kind"], "received")

    async def test_case15_only_the_failed_phone_is_retried_and_count_stays_one(self):
        env = await make_env(fail=("mobile_app_b",))
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        self.assertEqual(len(env.engine.calls), 1)
        self.assertEqual(env.engine.calls[0]["only"], None)
        self.assertEqual(env.valet.state["active"]["notifications"], 1, "one phone got it")
        waits = [item for item in LATER if not item["cancelled"]]
        self.assertEqual([item["delay"] for item in waits], [60])
        env.engine.fail.clear()
        env.now = T0 + 70
        waits[0]["action"](None)
        await drain(env)
        self.assertEqual(len(env.engine.calls), 2)
        retry = env.engine.calls[1]
        self.assertEqual(retry["only"], ["mobile_app_b"])
        self.assertFalse(retry["announce"])
        self.assertEqual(retry["rule"]["id"], "valet_access_1")
        self.assertEqual(env.valet.state["active"]["notifications"], 1, "a retry is not a new message")

    async def test_case15_retry_stops_after_three_tries(self):
        env = await make_env(fail=("mobile_app_a", "mobile_app_b"))
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        self.assertEqual(env.valet.state["active"]["notifications"], 0, "nothing reached a phone")
        delays = []
        for _ in range(3):
            pending = [item for item in LATER if not item["cancelled"] and item["delay"] in (60, 120, 240) and not item.get("fired")]
            item = pending[-1]
            delays.append(item["delay"])
            item["fired"] = True
            env.now += item["delay"]
            item["action"](None)
            await drain(env)
        self.assertEqual(delays, [60, 120, 240])
        self.assertEqual(len(env.engine.calls), 4)
        remaining = [item for item in LATER if not item["cancelled"] and not item.get("fired") and item["delay"] in (60, 120, 240)]
        self.assertEqual(remaining, [])

    async def test_case15_end_stops_retries(self):
        env = await make_env(fail=("mobile_app_a", "mobile_app_b"))
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        pending = [item for item in LATER if not item["cancelled"] and item["delay"] == 60]
        self.assertEqual(len(pending), 1)
        await finish(env)
        self.assertTrue(pending[0]["cancelled"])
        env.now = T0 + 100
        pending[0]["action"](None)
        await drain(env)
        self.assertEqual(len(env.engine.calls), 1, "no retry after the session ended")

    async def test_case16_two_users_start_and_end_at_the_same_time(self):
        env = await make_env()
        first, second = await asyncio.gather(env.valet.begin(user=SimpleNamespace(id="a")),
                                             env.valet.begin(user=SimpleNamespace(id="b")))
        await drain(env)
        self.assertEqual(sorted([first["accepted"], second["accepted"]]), [False, True])
        active_id = env.valet.state["active"]["id"]
        accepted = first if first["accepted"] else second
        refused = second if first["accepted"] else first
        self.assertEqual(accepted["active"]["id"], active_id)
        self.assertEqual(refused["reason"], "already_active")
        self.assertEqual(len(env.valet.state["history"]), 0)
        env.now = T0 + 60
        ended = await asyncio.gather(env.valet.finish(active_id), env.valet.finish(active_id))
        await drain(env)
        self.assertEqual(sorted([item["accepted"] for item in ended]), [False, True])
        self.assertIsNone(env.valet.state["active"])
        self.assertEqual(len(env.valet.state["history"]), 1)
        self.assertEqual([item["reason"] for item in ended if not item["accepted"]], ["not_active"])
        wrong = await env.valet.finish("old-session")
        self.assertEqual(wrong["reason"], "not_active")

    async def test_case17_multi_day_and_after_midnight_and_backwards_clock(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + 3 * 86400 + 5 * 3600
        result = await finish(env)
        summary = result["summary"]
        self.assertEqual(summary["duration"], 3 * 86400 + 5 * 3600)
        self.assertEqual(summary["start"], T0)
        self.assertEqual(summary["end"], env.now)
        self.assertEqual(summary["timeline"][0], {"kind": "handover", "time": T0})
        self.assertEqual(summary["timeline"][-1], {"kind": "received", "time": env.now})
        env2 = await make_env()
        await begin(env2)
        env2.now = T0 - 3600
        self.assertEqual(env2.valet.snapshot()["active"]["duration"], 0.0)
        result2 = await finish(env2)
        self.assertEqual(result2["summary"]["duration"], 0.0)

    async def test_case18_battery_ignores_charging_rises_reference_and_one_message_per_step(self):
        env = await make_env(batt="80")
        self.assertTrue((await env.valet.change_settings({"battery": True}))["accepted"])
        await begin(env)
        env.now = T0 + 10
        await emit(env, "charging", "on", env.now)
        env.now = T0 + 20
        await emit(env, "batt", "85", env.now)
        env.now = T0 + 30
        await emit(env, "batt", "80", env.now)
        self.assertEqual(env.engine.calls, [], "nothing while charging")
        self.assertEqual(env.valet.state["active"]["battery_reference"], 85.0)
        env.now = T0 + 40
        await emit(env, "charging", "off", env.now)
        env.now = T0 + 50
        await emit(env, "batt", "79", env.now)
        self.assertEqual(len(env.engine.calls), 1)
        call = env.engine.calls[0]
        self.assertEqual(call["rule"]["id"], "valet_battery")
        self.assertEqual(call["rule"]["severity"], "info")
        self.assertEqual(call["message"], "Η μπαταρία έπεσε στο 79%. Στην παράδοση ήταν 80%.")
        env.now = T0 + 60
        await emit(env, "batt", "70", env.now)
        self.assertEqual(len(env.engine.calls), 2)
        self.assertEqual(env.engine.calls[1]["message"], "Η μπαταρία έπεσε στο 70%. Στην παράδοση ήταν 80%.")
        env.now = T0 + 70
        await emit(env, "batt", "69", env.now)
        self.assertEqual(len(env.engine.calls), 2)
        env.now = T0 + 80
        await emit(env, "batt", "65", env.now)
        self.assertEqual(len(env.engine.calls), 3)

    async def test_battery_off_by_default_and_change_applies_to_running_session(self):
        env = await make_env(batt="80")
        await begin(env)
        env.now = T0 + 10
        await emit(env, "batt", "70", env.now)
        self.assertEqual(env.engine.calls, [], "battery is off by default")
        env.now = T0 + 20
        await env.valet.change_settings({"battery": True})
        await drain(env)
        self.assertEqual(env.engine.calls, [], "no message for a drop that already happened")
        self.assertEqual(env.valet.state["active"]["battery_reference"], 70.0)
        env.now = T0 + 30
        await emit(env, "batt", "65", env.now)
        self.assertEqual(len(env.engine.calls), 1)

    async def test_reminder_once_at_24_hours_survives_restart_and_counts(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + valet.REMIND_AFTER - 1
        await env.valet.tick()
        await drain(env)
        self.assertEqual(env.engine.calls, [])
        env.now = T0 + valet.REMIND_AFTER
        await env.valet.tick()
        await drain(env)
        self.assertEqual(len(env.engine.calls), 1)
        call = env.engine.calls[0]
        self.assertEqual(call["rule"]["id"], "valet_reminder")
        self.assertEqual(call["rule"]["severity"], "info")
        self.assertEqual(call["message"], "Το Valet είναι ενεργό εδώ και 24 ώρες. Αν πήρες το αμάξι, πάτα «Το παρέλαβα».")
        self.assertEqual(env.valet.state["active"]["notifications"], 1)
        env.now = T0 + valet.REMIND_AFTER + 3600
        await env.valet.tick()
        await drain(env)
        self.assertEqual(len(env.engine.calls), 1, "never a second reminder")
        await env.valet.stop()
        await env.log.stop()
        env.valet = valet.Valet(env.runtime, clock=env.clock)
        env.runtime.valet = env.valet
        await env.log.start()
        await env.valet.start()
        await drain(env)
        env.now = T0 + valet.REMIND_AFTER + 7200
        await env.valet.tick()
        await drain(env)
        self.assertEqual(len(env.engine.calls), 1, "also after a restart")

    async def test_case19_two_vehicles_do_not_mix_state_or_tags(self):
        one = await make_env(vehicle="s05")
        two = await make_env(vehicle="s06")
        await begin(one)
        one.now = T0 + 10
        await emit(one, "lock", "on", one.now)
        self.assertEqual(len(one.engine.calls), 1)
        self.assertEqual(two.engine.calls, [])
        self.assertIsNone(two.valet.state["active"])
        self.assertEqual(one.engine.calls[0]["tag"], "deepal_companion_s05_valet_access_1")
        self.assertEqual(two.valet.state["settings"], valet.default_settings())
        await begin(two)
        two.now = T0 + 20
        await emit(two, "lock", "on", two.now)
        self.assertEqual(two.engine.calls[0]["tag"], "deepal_companion_s06_valet_access_1")
        self.assertEqual(len(one.engine.calls), 1, "the other vehicle got nothing")
        self.assertEqual(one.valet.state["active"]["id"] != two.valet.state["active"]["id"], True)

    async def test_case20_unload_stops_timers_and_keeps_state(self):
        env = await make_env(fail=("mobile_app_a", "mobile_app_b"))
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        env.now = T0 + 20
        await emit(env, "lock", "off", env.now)
        env.now = T0 + 30
        await emit(env, "lock", "on", env.now)
        env.now = T0 + 40
        await emit(env, "win_fl", "on", env.now)
        ident = env.valet.state["active"]["id"]
        timer = next(item for item in INTERVALS if item["interval"].total_seconds() == valet.TICK)
        self.assertFalse(timer["cancelled"])
        self.assertTrue(env.valet._retries or env.valet._pending_windows)
        await env.valet.stop()
        self.assertTrue(timer["cancelled"])
        self.assertEqual(env.valet._retries, {})
        self.assertEqual(env.valet._pending_windows, {})
        self.assertTrue(all(item["cancelled"] for item in LATER if not item.get("fired")))
        restart = valet.Valet(env.runtime, clock=env.clock)
        env.runtime.valet = restart
        await restart.start()
        await drain(env)
        self.assertEqual(restart.state["active"]["id"], ident)
        self.assertEqual(len(env.engine.calls), 2, "unlock messages only, no retry after stop")
        env.now = T0 + 200
        for item in LATER:
            if not item.get("fired"):
                item["fired"] = True
                item["action"](None)
        await drain(env)
        self.assertEqual(len(env.engine.calls), 2, "an old timer does nothing after stop or restart")

    async def test_settings_apply_at_once_and_distance_lower_limit_may_send_once(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + 60
        await emit(env, "odo", "1002", env.now, attrs={"unit_of_measurement": "km"})
        self.assertEqual(env.engine.calls, [])
        env.now = T0 + 70
        result = await env.valet.change_settings({"distance_km": 1})
        await drain(env)
        self.assertTrue(result["accepted"])
        self.assertEqual(result["settings"]["distance_km"], 1)
        self.assertEqual(len(env.engine.calls), 1)
        self.assertEqual(env.engine.calls[0]["rule"]["id"], "valet_distance")
        env.now = T0 + 80
        await emit(env, "odo", "1004", env.now, attrs={"unit_of_measurement": "km"})
        self.assertEqual(len(env.engine.calls), 1, "still one per session")
        await env.valet.change_settings({"unlock": False, "openings": True})
        await drain(env)
        env.now = T0 + 90
        await emit(env, "lock", "on", env.now)
        env.now = T0 + 100
        await emit(env, "door_fl", "on", env.now)
        self.assertEqual(len(env.engine.calls), 2, "unlock off: the first opening sends with sound")
        message = env.engine.calls[-1]
        self.assertEqual(message["rule"]["severity"], "important")
        self.assertFalse(message["silent"])
        self.assertIn("Άνοιξε στις 20:11", message["message"])
        with self.assertRaises(ValueError):
            await env.valet.change_settings({"distance_km": 7})

    async def test_openings_off_gives_no_opening_message_but_unlock_still_sends(self):
        env = await make_env()
        await env.valet.change_settings({"openings": False})
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        env.now = T0 + 11
        await emit(env, "door_fl", "on", env.now)
        self.assertEqual(len(env.engine.calls), 1)
        self.assertEqual(env.engine.calls[0]["message"], "Το αμάξι ξεκλείδωσε στις 20:10.")
        self.assertEqual(env.valet.state["active"]["last_event"]["kind"], "door_open")

    async def test_summary_timeline_joins_rows_and_shows_missing_values_as_none(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        env.now = T0 + 11
        await emit(env, "door_fl", "on", env.now)
        env.now = T0 + 12
        await emit(env, "win_fl", "on", env.now)
        env.now = T0 + 13
        await emit(env, "door_fl", "off", env.now)
        env.now = T0 + 14
        await emit(env, "win_fl", "off", env.now)
        env.now = T0 + 60
        result = await finish(env)
        summary = result["summary"]
        self.assertEqual(summary["openings"], 1)
        self.assertEqual(summary["notifications"], 1)
        self.assertEqual([item["kind"] for item in summary["timeline"]],
                         ["handover", "parked", "unlocked_open", "received"])
        self.assertEqual(summary["timeline"][2]["roles"], ["door_fl"])
        report = await env.valet.report(summary["id"])
        self.assertEqual(report["timeline"], summary["timeline"])
        self.assertEqual(report["openings"], 1)
        with self.assertRaises(ValueError):
            await env.valet.report("missing")

    async def test_car_log_sessions_overlap_midnight_keep_timeline_and_active_runs_to_now(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + 60
        await emit(env, "lock", "on", env.now)
        env.now = T0 + 61
        await emit(env, "door_fl", "on", env.now)
        env.now = T0 + 62
        await emit(env, "door_fl", "off", env.now)
        env.now = T0 + 5 * 3600
        result = await finish(env)
        session_id = result["summary"]["id"]
        rows = list(env.log.rows)
        after_midnight = await env.valet.car_log_sessions(T0 + 4 * 3600, T0 + 6 * 3600, env.now + 1, rows)
        self.assertEqual([item["id"] for item in after_midnight], [session_id])
        self.assertEqual((after_midnight[0]["start"], after_midnight[0]["end"]), (T0, T0 + 5 * 3600))
        self.assertEqual(after_midnight[0]["openings"], 1)
        self.assertEqual([event["kind"] for event in after_midnight[0]["timeline"]],
                         ["handover", "parked", "unlocked_open", "received"])
        self.assertEqual(await env.valet.car_log_sessions(T0 + 6 * 3600, T0 + 8 * 3600, env.now + 1, rows), [])
        self.assertEqual(env.valet.state["history"][0].get("timeline"), None, "the stored history keeps no copy of rows")
        active_env = await make_env(vehicle="s05b")
        await begin(active_env)
        active_env.now = T0 + 300
        active = await active_env.valet.car_log_sessions(T0 - 3600, T0 + 3600, active_env.now, list(active_env.log.rows))
        self.assertEqual(len(active), 1)
        self.assertIsNone(active[0]["end"])
        self.assertTrue(active[0]["active"])
        self.assertNotIn("received", [event["kind"] for event in active[0]["timeline"]])

    async def test_summary_lock_next_to_parked_is_not_repeated_and_without_log_is_synthetic(self):
        env = await make_env(lock="on", pow_value="on")
        await begin(env)
        env.now = T0 + 10
        await emit(env, "pow", "off", env.now)
        env.now = T0 + 11
        await emit(env, "lock", "off", env.now)
        env.now = T0 + 20
        result = await finish(env)
        kinds = [item["kind"] for item in result["summary"]["timeline"]]
        self.assertEqual(kinds, ["handover", "parked", "received"], "the plain lock is not repeated")
        env2 = await make_env()
        await begin(env2)
        env2.runtime.car_log = None
        env2.now = T0 + 30
        result2 = await finish(env2)
        self.assertEqual(result2["summary"]["openings"], None)
        self.assertEqual([item["kind"] for item in result2["summary"]["timeline"]],
                         ["handover", "parked", "received"])

    async def test_valet_exception_never_reaches_the_car_log(self):
        env = await make_env()
        await begin(env)
        original = env.valet.handle

        def broken(*args, **kwargs):
            raise RuntimeError("valet fault")

        env.valet.handle = broken
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        self.assertEqual(env.log.rows[-1]["title"], "Doors unlocked")
        self.assertEqual(env.valet.state["active"]["phase"], "guarding", "the fault did not reach the log")
        env.valet.handle = original

    async def test_car_log_hook_receives_batt_pow_odo(self):
        env = await make_env()
        await begin(env)
        seen = []
        env.valet.handle = lambda role, value, previous, now, late: seen.append((role, value, previous, late))
        env.now = T0 + 10
        await emit(env, "batt", "79", env.now)
        await emit(env, "pow", "on", env.now)
        await emit(env, "odo", "1001", env.now, attrs={"unit_of_measurement": "km"})
        self.assertEqual([item[0] for item in seen], ["batt", "pow", "odo"])
        self.assertEqual(seen[0][1:3], ("79", "80"))

    async def test_state_file_damage_starts_empty_and_bad_saved_values_are_cleaned(self):
        SAVED["deepal_companion_valet_s05"] = {"version": 1, "settings": {"distance_km": 9, "unlock": "x"}, "revision": 4,
                                                "active": "broken", "history": []}
        env = await make_env()
        self.assertEqual(env.valet.state["settings"], valet.default_settings())
        self.assertIsNone(env.valet.state["active"])
        self.assertEqual(env.valet.state["revision"], 0)
        SAVED.clear()
        SAVED["deepal_companion_valet_s05"] = {"version": 99}
        env2 = await make_env()
        self.assertEqual(env2.valet.state, valet.blank_state())

    async def test_history_keeps_retention_and_active_session_never_pruned(self):
        old = T0 - valet.RETENTION - 500
        SAVED["deepal_companion_valet_s05"] = {
            "version": 1, "settings": valet.default_settings(), "revision": 2,
            "active": {"id": "live", "start": T0 - 50 * 86400, "phase": "waiting"},
            "history": [{"id": "old", "start": old - 60, "end": old}, {"id": "new", "start": T0 - 60, "end": T0 - 30}]}
        env = await make_env()
        self.assertEqual([item["id"] for item in env.valet.state["history"]], ["new"])
        self.assertEqual(env.valet.state["active"]["id"], "live", "an active session is never pruned for age")
        await env.valet.stop()
        self.assertEqual(SAVED["deepal_companion_valet_s05"]["active"]["id"], "live")

    async def test_quiet_hours_keep_sound_constant_and_no_limit_quiet_call(self):
        self.assertTrue(valet.QUIET_HOURS_KEEP_SOUND)
        source = Path(__file__).resolve().parents[1] / "custom_components" / "deepal_companion" / "valet.py"
        text = source.read_text(encoding="utf-8")
        self.assertNotIn("limit_quiet", text)
        self.assertNotIn("critical", text.lower().replace("never", ""))

    async def test_window_and_retry_timers_use_callback_and_spawn_warns(self):
        env = await make_env(fail=("mobile_app_b",))
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        env.now = T0 + 11
        await emit(env, "win_fl", "on", env.now)
        delays = [item["delay"] for item in LATER if not item["cancelled"]]
        self.assertIn(60, delays)
        self.assertIn(2, delays)
        for item in LATER:
            self.assertTrue(_is_callback(item["action"]), "every timer needs @callback")
        with self.assertLogs("dcvalet.valet", level="WARNING") as logs:
            self.assertIsNone(env.valet._spawn(123))
        self.assertTrue(any("could not start a task" in line for line in logs.output))

    async def test_reports_without_active_session_never_refresh_cards(self):
        env = await make_env()
        env.runtime.hub.changed_calls.clear()
        await emit(env, "last_updated", "2026-12-29T20:10:00+00:00")
        env.now = T0 + 10
        await emit(env, "last_updated", "2026-12-29T20:10:10+00:00")
        self.assertEqual(env.runtime.hub.changed_calls, [], "no hub.changed without an active session")
        await begin(env)
        env.runtime.hub.changed_calls.clear()
        env.now = T0 + 120
        await emit(env, "last_updated", "2026-12-29T20:12:00+00:00")
        self.assertEqual(env.runtime.hub.changed_calls, ["s05"])

    async def test_silent_update_keeps_sound_for_phone_that_missed_the_first_message(self):
        env = await make_env(fail=("mobile_app_b",))
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        self.assertEqual(len(env.engine.calls), 1)
        self.assertFalse(env.engine.calls[0]["silent"])
        old_retry = next(item for item in LATER if not item["cancelled"] and item["delay"] == 60)
        env.now = T0 + 11
        await emit(env, "door_fl", "on", env.now)
        calls = env.engine.calls[1:]
        self.assertEqual(len(calls), 2)
        quiet, loud = calls
        self.assertEqual(quiet["only"], ["mobile_app_a"])
        self.assertTrue(quiet["silent"])
        self.assertFalse(quiet["announce"])
        self.assertEqual(loud["only"], ["mobile_app_b"])
        self.assertFalse(loud["silent"], "a phone that missed the first message hears the new text")
        self.assertFalse(loud["announce"])
        self.assertEqual(quiet["message"], loud["message"])
        self.assertIn("άνοιξε", loud["message"])
        self.assertTrue(old_retry["cancelled"], "the old retry text is replaced")
        pending = [item for item in LATER if not item["cancelled"] and item["delay"] in (60, 120, 240)]
        self.assertEqual(len(pending), 1)
        self.assertEqual(env.valet.state["active"]["notifications"], 1)
        self.assertEqual(len(env.engine.history), 1)
        self.assertEqual(env.engine.history[0]["message"], loud["message"])
        env.engine.fail.clear()
        env.now += 500
        pending[0]["fired"] = True
        pending[0]["action"](None)
        await drain(env)
        last = env.engine.calls[-1]
        self.assertEqual(last["only"], ["mobile_app_b"])
        self.assertFalse(last["silent"])
        self.assertIn("άνοιξε", last["message"], "the retry carries the new text")

    async def test_retry_of_silent_update_for_heard_phone_stays_silent(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        env.engine.fail.add("mobile_app_a")
        env.now = T0 + 11
        await emit(env, "door_fl", "on", env.now)
        update = env.engine.calls[-1]
        self.assertTrue(update["silent"])
        self.assertEqual(update["targets"], ["mobile_app_a", "mobile_app_b"])
        pending = [item for item in LATER if not item["cancelled"] and item["delay"] in (60, 120, 240)]
        self.assertEqual(len(pending), 1)
        env.engine.fail.clear()
        env.now += 500
        pending[0]["fired"] = True
        pending[0]["action"](None)
        await drain(env)
        last = env.engine.calls[-1]
        self.assertEqual(last["only"], ["mobile_app_a"])
        self.assertTrue(last["silent"], "a phone that already heard the sound is not rung again")
        self.assertIn("άνοιξε", last["message"])

    async def test_sends_of_the_same_tag_are_in_order_and_never_parallel(self):
        env = await make_env()
        await begin(env)
        env.engine.hold = asyncio.Event()
        env.now = T0 + 10
        entity = env.log.entities["lock"]
        new = st("on", {}, env.now)
        env.hass.data[entity] = new
        env.log.handle(entity, new, now=env.now)
        for _ in range(3):
            await asyncio.sleep(0)
        self.assertEqual(len(env.engine.calls), 1)
        door = env.log.entities["door_fl"]
        env.now = T0 + 11
        opened = st("on", {}, env.now)
        env.hass.data[door] = opened
        env.log.handle(door, opened, now=env.now)
        for _ in range(3):
            await asyncio.sleep(0)
        self.assertEqual(len(env.engine.calls), 1, "the update waits for the first send of the same tag")
        env.engine.hold.set()
        await drain(env)
        self.assertFalse(env.engine.overlap, "two sends of the same tag never run together")
        self.assertEqual(len(env.engine.calls), 2)
        self.assertIn("ξεκλείδωσε", env.engine.calls[0]["message"])
        self.assertIn("άνοιξε", env.engine.calls[1]["message"], "the newest text is the last one sent")

    async def test_first_lock_reading_after_restart_is_late(self):
        saved = {"deepal_companion_valet_s05": {
            "version": 1, "settings": valet.default_settings(), "revision": 1,
            "active": {"id": "live", "start": T0 - 100, "phase": "guarding", "parked_at": T0 - 100, "lock": "off"},
            "history": []}}
        env = await make_env(lock="unavailable", saved=saved)
        self.assertEqual(env.valet.state["active"]["id"], "live")
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        self.assertEqual(len(env.engine.calls), 1)
        self.assertEqual(env.engine.calls[0]["rule"]["id"], "valet_access_1")
        self.assertIn("επανήλθε η σύνδεση", env.engine.calls[0]["message"],
                      "the first valid reading after a restart is late, not a fresh unlock")

    async def test_first_opening_reading_after_restart_is_late(self):
        saved = {"deepal_companion_valet_s05": {
            "version": 1, "settings": valet.default_settings(), "revision": 1,
            "active": {"id": "live", "start": T0 - 100, "phase": "guarding", "parked_at": T0 - 100,
                       "lock": "off", "openings": {"door_fl": "off"}},
            "history": []}}
        env = await make_env(door_fl="unavailable", saved=saved)
        env.now = T0 + 10
        await emit(env, "door_fl", "on", env.now)
        self.assertEqual(env.engine.calls, [], "the first opening reading after a restart sends nothing")
        self.assertEqual(env.valet.state["active"]["openings"]["door_fl"], "on")

    def test_timeline_knows_hood_title_from_car_log(self):
        rows = [{"cat": "security", "kind": "unlocked", "title": "Doors unlocked", "time": 200},
                {"cat": "security", "kind": "hood_open", "title": "Hood opened", "time": 205}]
        out = valet.build_timeline(rows, 100, 300, None)
        self.assertEqual(out[1]["kind"], "unlocked_open")
        self.assertEqual(out[1]["roles"], ["hood"])

    async def test_one_damaged_history_entry_does_not_drop_active_session(self):
        SAVED["deepal_companion_valet_s05"] = {
            "version": 1, "settings": valet.default_settings(), "revision": 3,
            "active": {"id": "live", "start": T0 - 50, "phase": "guarding", "lock": "off"},
            "history": [{"id": "bad"}, {"id": "new", "start": T0 - 60, "end": T0 - 30}]}
        env = await make_env()
        self.assertEqual(env.valet.state["active"]["id"], "live")
        self.assertEqual([item["id"] for item in env.valet.state["history"]], ["new"])
        self.assertEqual(env.valet.state["revision"], 3)

    async def test_battery_steps_stay_in_whole_five_point_bands(self):
        env = await make_env(batt="75")
        await env.valet.change_settings({"battery": True})
        await begin(env)
        env.now = T0 + 10
        await emit(env, "batt", "68", env.now)
        self.assertEqual(len(env.engine.calls), 1)
        self.assertEqual(env.valet.state["active"]["battery_reference"], 70.0)
        env.now = T0 + 20
        await emit(env, "batt", "67", env.now)
        self.assertEqual(len(env.engine.calls), 1)
        env.now = T0 + 30
        await emit(env, "batt", "65", env.now)
        self.assertEqual(len(env.engine.calls), 2, "the next message is at 65%, not 63%")

    async def test_valet_get_returns_stored_record_without_timeline_or_log_read(self):
        env = await make_env()
        await begin(env)
        env.now = T0 + 10
        await emit(env, "lock", "on", env.now)
        env.now = T0 + 20
        await emit(env, "door_fl", "on", env.now)
        result = await finish(env)
        ident = result["summary"]["id"]
        self.assertIn("timeline", result["summary"])
        original = car_log.view

        async def forbidden(*args, **kwargs):
            raise AssertionError("valet_get must not read the car log")

        car_log.view = forbidden
        try:
            plain = await env.valet.view()
        finally:
            car_log.view = original
        last = plain["last"]
        self.assertEqual(last["id"], ident)
        self.assertNotIn("timeline", last)
        self.assertEqual(last["openings"], 1)
        report = await env.valet.report(ident)
        self.assertIn("timeline", report)

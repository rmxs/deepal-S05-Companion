"""Health checks: read-only, one broken check never hides the others."""
import asyncio
import importlib.util
from pathlib import Path
import re
import sys
import types
import unittest

spec = importlib.util.spec_from_file_location("health_test", Path(__file__).resolve().parents[1] / "custom_components/deepal_companion/health.py")
health = importlib.util.module_from_spec(spec)
spec.loader.exec_module(health)
NOW = 1_000_000.0


def state(value, age=60):
    return types.SimpleNamespace(state=value, last_updated=types.SimpleNamespace(timestamp=lambda: NOW - age))


def runtime(states, entities=None, worker_done=False, queued=0, engine=True):
    class Worker:
        def done(self):
            return worker_done
    queue = types.SimpleNamespace(qsize=lambda: queued)
    return types.SimpleNamespace(entities=entities or {"batt": "sensor.s05_battery_level", "cloud": "binary_sensor.s05_cloud"},
                                 hass=types.SimpleNamespace(states=types.SimpleNamespace(get=states.get)),
                                 worker=Worker(), queue=queue, engine=object() if engine else None)


def by_id(rows):
    return {row["id"]: row for row in rows}


class Sensors(unittest.TestCase):
    def test_healthy_sensors_are_ok(self):
        rows = by_id(health.sensor_checks(runtime({"sensor.s05_battery_level": state("80"), "binary_sensor.s05_cloud": state("on")}), NOW))
        self.assertEqual({r["status"] for r in rows.values()}, {"ok"})

    def test_missing_battery_is_an_error_but_missing_optional_is_a_warning(self):
        rows = by_id(health.sensor_checks(runtime({}), NOW))
        self.assertEqual(rows["sensor_batt"]["status"], "error")
        self.assertEqual(rows["sensor_cloud"]["status"], "warning")

    def test_messages_carry_a_template_and_values_for_translation(self):
        rows = by_id(health.sensor_checks(runtime({}), NOW))
        row = rows["sensor_batt"]
        self.assertEqual(row["detail"], "sensor.s05_battery_level was not found in Home Assistant.")
        self.assertEqual(row["detail_key"], "{0} was not found in Home Assistant.")
        self.assertEqual(row["args"], ["sensor.s05_battery_level"])

    def test_electric_car_does_not_check_fuel_sensors_but_a_hybrid_does(self):
        entities = {"batt": "sensor.s05_battery_level", "fuel": "sensor.s05_fuel_level", "volume": "sensor.s05_fuel_volume"}
        states = {"sensor.s05_battery_level": state("80")}
        electric = runtime(states, entities)
        electric.has_fuel = lambda: False
        rows = by_id(health.sensor_checks(electric, NOW))
        self.assertEqual(set(rows), {"sensor_batt"})
        hybrid = runtime(states, entities)
        hybrid.has_fuel = lambda: True
        rows = by_id(health.sensor_checks(hybrid, NOW))
        self.assertEqual(rows["sensor_fuel"]["status"], "warning")

    def test_unavailable_cloud_and_cloud_off_and_stale_battery(self):
        rows = by_id(health.sensor_checks(runtime({"sensor.s05_battery_level": state("80", age=7 * 3600), "binary_sensor.s05_cloud": state("off")}), NOW))
        self.assertEqual(rows["sensor_batt"]["status"], "warning")
        self.assertEqual(rows["sensor_cloud"]["status"], "warning")
        rows = by_id(health.sensor_checks(runtime({"sensor.s05_battery_level": state("unavailable"), "binary_sensor.s05_cloud": state("on")}), NOW))
        self.assertEqual(rows["sensor_batt"]["status"], "error")


class Recorder(unittest.TestCase):
    def test_states(self):
        self.assertEqual(health.backend_checks(runtime({}))[0]["status"], "ok")
        self.assertEqual(health.backend_checks(runtime({}, worker_done=True))[0]["status"], "error")
        self.assertEqual(health.backend_checks(runtime({}, engine=False))[0]["status"], "error")
        self.assertEqual(health.backend_checks(runtime({}, queued=900))[0]["status"], "warning")


class Notifications(unittest.TestCase):
    def engine(self, rules, history=(), enabled=True):
        return types.SimpleNamespace(config={"enabled": enabled, "rules": rules}, history=list(history))

    def test_no_active_alerts_is_ok(self):
        self.assertEqual(health.notification_checks(self.engine([]), [])[0]["status"], "ok")
        self.assertEqual(health.notification_checks(self.engine([{"devices": []}], enabled=False), [])[0]["status"], "ok")

    def test_alert_without_reachable_device_warns_and_failed_delivery_warns(self):
        rows = by_id(health.notification_checks(self.engine([{"devices": ["notify.gone"]}], [{"status": "error", "time": 5}]), [{"svc": "notify.phone"}]))
        self.assertEqual(rows["recipients"]["status"], "warning")
        self.assertEqual(rows["delivery"]["status"], "warning")

    def test_test_notifications_do_not_count_as_delivery_results(self):
        rows = by_id(health.notification_checks(self.engine([{"devices": ["notify.phone"]}], [{"status": "test", "time": 9}, {"status": "sent", "time": 5}]), [{"svc": "notify.phone"}]))
        self.assertEqual(rows["recipients"]["status"], "ok")
        self.assertEqual(rows["delivery"]["status"], "ok")


class Pricing(unittest.TestCase):
    def test_unpriced_paid_profile_warns_free_does_not(self):
        costs = {"profiles": [{"id": "home", "name": "Home", "price": None, "free": False, "source": "battery"},
                              {"id": "work", "name": "Work", "price": None, "free": True, "source": "battery"}]}
        row = health.pricing_checks(costs)[0]
        self.assertEqual(row["status"], "warning")
        self.assertIn("Home", row["detail"])
        self.assertNotIn("Work", row["detail"])
        self.assertEqual(health.pricing_checks({"profiles": [{"id": "h", "price": 0.2, "free": False, "source": "battery"}]})[0]["status"], "ok")

    def test_paid_meter_profile_without_price_is_reported_too(self):
        costs = {"profiles": [{"id": "wall", "name": "Wallbox meter", "price": None, "free": False, "source": "meter"}]}
        row = health.pricing_checks(costs)[0]
        self.assertEqual(row["status"], "warning")
        self.assertIn("Wallbox meter", row["detail"])


class Refuel(unittest.TestCase):
    def fake(self, source="level", entity="sensor.s05_fuel_level", present=True, tank=None, detection=None, hybrid=True):
        states = {entity: state("50")} if present else {}
        config = {"fuel_tank_l": tank, "refuel_detection": detection}
        return types.SimpleNamespace(
            hass=types.SimpleNamespace(states=types.SimpleNamespace(get=lambda e: states.get(e))),
            config=config, has_fuel=lambda: hybrid,
            _refuel_source=lambda: (source, "refuel_pct", entity if entity else None, None, None))

    def test_electric_car_has_nothing_to_check(self):
        self.assertEqual(health.refuel_checks(self.fake(hybrid=False)), [])

    def test_ready_hybrid_is_ok(self):
        self.assertEqual(health.refuel_checks(self.fake(tank=51))[0]["status"], "ok")

    def test_missing_sensor_and_no_sensor_warn(self):
        self.assertEqual(health.refuel_checks(self.fake(present=False))[0]["status"], "warning")
        self.assertEqual(health.refuel_checks(self.fake(entity=None))[0]["status"], "warning")

    def test_tank_size_outside_range_warns(self):
        self.assertEqual(health.refuel_checks(self.fake(tank=5))[0]["status"], "warning")
        self.assertEqual(health.refuel_checks(self.fake(tank=200))[0]["status"], "warning")
        self.assertEqual(health.refuel_checks(self.fake(tank=60))[0]["status"], "ok")
        row = health.refuel_checks(self.fake(tank=5))[0]
        low, high = health.TANK_RANGE
        self.assertEqual(row["detail_key"], "The fuel tank size is outside {0}–{1} L, so the default size is used.")
        self.assertEqual(row["args"], [str(low), str(high)])

    def test_detection_switched_off_is_stated(self):
        row = health.refuel_checks(self.fake(detection=False))[0]
        self.assertEqual(row["status"], "ok")
        self.assertIn("off", row["detail"])


class Build(unittest.IsolatedAsyncioTestCase):
    async def test_a_failing_check_is_reported_without_hiding_the_rest_and_nothing_is_written(self):
        writes = []
        async def db(method, *args):
            if method == "storage_stats":
                raise RuntimeError("disk")
            if method == "schema_version":
                return 3
            if method == "get":
                return {"profiles": []}
            writes.append(method)
        rt = runtime({"sensor.s05_battery_level": state("80", age=0), "binary_sensor.s05_cloud": state("on")})
        rt.hub, rt.vehicle, rt.notifications = types.SimpleNamespace(db=db), "car", None
        fake_const = types.ModuleType("deepal_companion.const")
        fake_const.VERSION = "9.9.9"
        package = types.ModuleType("deepal_companion")
        package.__path__ = []
        health.__package__ = "deepal_companion"
        sys.modules.update({"deepal_companion": package, "deepal_companion.const": fake_const})
        try:
            result = await health.build_health(rt)
        finally:
            for name in ("deepal_companion", "deepal_companion.const"):
                sys.modules.pop(name, None)
        self.assertEqual(writes, [])
        self.assertEqual(result["version"], "9.9.9")
        ids = {c["id"] for c in result["checks"]}
        self.assertIn("storage", ids)                     # the broken section is reported
        self.assertIn("sensor_batt", ids)                 # the others still ran
        self.assertEqual(result["status"], "warning")
        self.assertEqual(sum(result["counts"].values()), len(result["checks"]))
        self.assertIn("sensor.s05_battery_level", {r["entity"] for r in result["sensors"]["rows"]})



class InterruptedShutdown(unittest.IsolatedAsyncioTestCase):
    async def test_marker_is_surfaced_and_never_cleared_or_turned_into_a_write(self):
        writes = []
        async def db(method, *args):
            if method == "storage_stats":
                return {"wal_bytes": 0}
            if method == "schema_version":
                return 3
            if method == "get":
                return {}
            writes.append(method)
            return None
        rt = runtime({"sensor.s05_battery_level": state("80", age=0), "binary_sensor.s05_cloud": state("on")})
        rt.hub, rt.vehicle, rt.notifications = types.SimpleNamespace(db=db), "car", None
        rt.interrupted_shutdown = {"at": 123.0, "write": "still running"}
        fake_const = types.ModuleType("deepal_companion.const")
        fake_const.VERSION = "9.9.9"
        package = types.ModuleType("deepal_companion")
        package.__path__ = []
        health.__package__ = "deepal_companion"
        sys.modules.update({"deepal_companion": package, "deepal_companion.const": fake_const})
        try:
            result = await health.build_health(rt)
        finally:
            for name in ("deepal_companion", "deepal_companion.const"):
                sys.modules.pop(name, None)
        row = by_id(result["checks"])["interrupted_shutdown"]
        self.assertEqual(row["status"], "warning")
        self.assertIn("may be missing", row["detail"])
        self.assertEqual(row["dismiss_key"], "123.0|still running")
        self.assertEqual(writes, [], "Health only reports; it never clears the marker or writes anything")
        rt.hass.config = types.SimpleNamespace(time_zone="Asia/Tokyo")
        sys.modules.update({"deepal_companion": package, "deepal_companion.const": fake_const})
        try:
            rows = []
            for marker in ({"at": 0.0}, {"at": 1e300}, {}):
                rt.interrupted_shutdown = marker
                rows.append(by_id((await health.build_health(rt))["checks"])["interrupted_shutdown"])
        finally:
            for name in ("deepal_companion", "deepal_companion.const"):
                sys.modules.pop(name, None)
        self.assertEqual([row["args"] for row in rows], [[{"times": [0.0], "more": False}]] + [[{"times": [None], "more": False}]] * 2, "the page writes the time in the viewer's format")
        self.assertIn("1970-01-01 09:00", rows[0]["detail"], "the English text: Home Assistant's time zone")
        self.assertIn("?", rows[1]["detail"])
        async def read_history(load):
            return load(types.SimpleNamespace(damaged_blocks=lambda vehicle: {"count": 2, "first": 0, "last": 3600}))
        rt.hub.read_history = read_history
        sys.modules.update({"deepal_companion": package, "deepal_companion.const": fake_const})
        try:
            checks = by_id((await health.build_health(rt))["checks"])
        finally:
            for name in ("deepal_companion", "deepal_companion.const"):
                sys.modules.pop(name, None)
        row = checks["history_blocks"]
        self.assertEqual((row["status"], row["args"], row["dismiss_key"]), ("warning", ["2", {"times": [0.0], "more": False}, {"times": [3600.0], "more": False}], "2|0|3600"))


def full_state(value, unit=None, name=None, age=60):
    attrs = {k: v for k, v in (("unit_of_measurement", unit), ("friendly_name", name)) if v}
    return types.SimpleNamespace(state=value, attributes=attrs, last_updated=types.SimpleNamespace(timestamp=lambda: NOW - age))


def device(entity, key=None, disabled=None, name=None):
    return {"entity_id": entity, "translation_key": key, "disabled_by": disabled, "name": name}


class ShutdownHistory(unittest.TestCase):
    def test_legacy_malformed_and_versioned_records(self):
        self.assertEqual(health.shutdown_history(None), {"events": [], "dropped": 0})
        legacy = health.shutdown_history({"at": 5.0, "write": "finished"})
        self.assertEqual([health.shutdown_key(e) for e in legacy["events"]], ["5.0|finished"], "an earlier acknowledgement still matches")
        for odd in ("text", 7, [1]):
            self.assertEqual(len(health.shutdown_history(odd)["events"]), 1, "unreadable is not 'never happened'")
        self.assertEqual(len(health.shutdown_history({"version": 2, "events": []})["events"]), 1)

    def test_retention_is_bounded_and_still_counted(self):
        import importlib, tempfile
        from pathlib import Path
        package = types.ModuleType("companion_shutdown")
        package.__path__ = [str(Path(health.__file__).parent)]
        sys.modules["companion_shutdown"] = package
        database = importlib.import_module("companion_shutdown.database")
        with tempfile.TemporaryDirectory() as folder:
            db = database.Database(str(Path(folder) / "a.sqlite"))
            db.initialize()
            for car in ("one", "two"):
                db.ensure_vehicle(car, car, {"prefix": "s05", "battery_entity": "sensor.b"})
            db.put("one", "archive_incomplete_shutdown", {"at": 1.0, "write": "finished"})  # an upgraded installation
            for n in range(2, 31):
                db.add_interrupted_shutdown("one", {"id": str(n), "at": float(n), "write": "finished"})
                db.add_interrupted_shutdown("one", {"id": str(n), "at": float(n), "write": "finished"})
            record = db.get("one", "archive_incomplete_shutdown")
            self.assertEqual((len(record["events"]), record["dropped"], record["at"]), (health.SHUTDOWN_EVENTS, 10, 30.0))
            self.assertEqual(record["events"][-1]["at"], 30.0)
            self.assertIsNone(db.get("two", "archive_incomplete_shutdown"))


class ShutdownWarning(unittest.IsolatedAsyncioTestCase):
    async def warning(self, marker, dismissed):
        async def db(method, *args):
            if method == "get":
                return dismissed if args[1] == health.DISMISS_KEY else {}
            return {"wal_bytes": 0} if method == "storage_stats" else 3
        rt = runtime({"sensor.s05_battery_level": state("80", age=0), "binary_sensor.s05_cloud": state("on")})
        rt.hass.config = types.SimpleNamespace(time_zone="Europe/Athens")
        rt.hub, rt.vehicle, rt.notifications, rt.interrupted_shutdown = types.SimpleNamespace(db=db), "car", None, marker
        fake_const = types.ModuleType("deepal_companion.const")
        fake_const.VERSION = "9.9.9"
        package = types.ModuleType("deepal_companion")
        package.__path__ = []
        health.__package__ = "deepal_companion"
        sys.modules.update({"deepal_companion": package, "deepal_companion.const": fake_const})
        try:
            return by_id((await health.build_health(rt))["checks"])["interrupted_shutdown"]
        finally:
            for name in ("deepal_companion", "deepal_companion.const"):
                sys.modules.pop(name, None)

    async def test_counts_dismissal_and_daylight_saving(self):
        # 2026-03-29 03:00 Athens is skipped: one hour apart in UTC reads two hours apart on the clock
        events = [{"id": str(n), "at": at, "write": "finished"} for n, at in enumerate((1774745100.0, 1774748700.0))]
        marker = {"version": 2, "at": events[-1]["at"], "write": "finished", "events": events, "dropped": 0}
        row = await self.warning(marker, {})
        self.assertEqual(row["args"], ["2", "2", {"times": [1774748700.0, 1774745100.0], "more": False}], "the page formats the times itself")
        self.assertIn("2026-03-29 04:45, 2026-03-29 02:45", row["detail"], "the English text for Copy diagnostics")
        first = await self.warning(marker, {"interrupted_shutdown": health.shutdown_key(events[0])})
        self.assertEqual((first["status"], first["args"][1]), ("warning", "1"), "acknowledging one does not hide the next")
        both = await self.warning(marker, {"interrupted_shutdown": health.shutdown_key(events[1])})
        self.assertEqual((both["status"], both["dismissed"], both["args"][1]), ("ok", "warning", "0"))
        self.assertIn("may be missing", both["detail"], "acknowledged is not recovered")


class Labels(unittest.TestCase):
    def test_every_followed_sensor_has_a_name_people_can_read(self):
        """A role without a label was shown as its internal key ("fuel_range")."""
        text = (Path(health.__file__).parent / "const.py").read_text(encoding="utf-8")
        block = text[text.index("ENERGY_KEYS = {"):]
        roles = re.findall(r'"([a-z_]+)": "(?:binary_)?sensor\.', block[:block.index("}")]) + ["fuel_range"]
        self.assertGreater(len(roles), 8)
        self.assertEqual([role for role in roles if role not in health.LABELS], [])
        rt = runtime({"sensor.s05_fuel_range": full_state("410", "km")}, {"fuel_range": "sensor.s05_fuel_range"})
        self.assertEqual([row["title"] for row in health.sensor_checks(rt, NOW)], ["Fuel range"])


class Inventory(unittest.TestCase):
    def inventory(self, fuel):
        entities = {"batt": "sensor.s05_battery_level", "ac": "sensor.s05_ac_current", "plug": "binary_sensor.s05_plug",
                    "fuel": "sensor.s05_fuel_level", "volume": "sensor.s05_fuel_volume"}
        states = {"sensor.s05_battery_level": full_state("82", "%", "S05 Battery level"),
                  "sensor.s05_ac_current": full_state("unavailable"),
                  "sensor.s05_fuel_level": full_state("40", "%"),
                  "sensor.s05_fuel_range": full_state("unknown", "km"),
                  "sensor.s05_range": full_state("341", "km")}
        rt = runtime(states, entities)
        rt.has_fuel = lambda: fuel
        rt.device_entities = [device("sensor.s05_battery_level", "battery_level"), device("sensor.s05_ac_current", "ac_charge_current"),
                              device("sensor.s05_fuel_level", "fuel_level"), device("sensor.s05_fuel_range", "fuel_range"),
                              device("sensor.s05_range", "range"), device("sensor.s05_tyre_rr", "tyre_pressure_rr", disabled="user")]
        result = health.sensor_inventory(rt, NOW)
        return result, {r["entity"]: r for r in result["rows"]}

    def test_found_missing_unavailable_and_disabled(self):
        result, rows = self.inventory(fuel=True)
        batt = rows["sensor.s05_battery_level"]
        self.assertEqual((batt["status"], batt["role"], batt["label"], batt["state"], batt["unit"]), ("ok", "batt", "S05 Battery level", "82", "%"))
        self.assertEqual(batt["last_updated"], int(NOW - 60))
        self.assertEqual(rows["sensor.s05_ac_current"]["status"], "unavailable")
        plug = rows["binary_sensor.s05_plug"]           # a used role that Home Assistant does not know
        self.assertEqual((plug["status"], plug["label"], plug["state"], plug["last_updated"]), ("missing", "Charger plugged", None, None))
        tyre = rows["sensor.s05_tyre_rr"]
        self.assertEqual((tyre["status"], tyre["disabled"], tyre["role"]), ("disabled", True, None))
        self.assertEqual(rows["sensor.s05_range"]["status"], "ok")
        self.assertNotIn("sensor.s05_fuel_volume", rows)  # optional fuel volume without a state is left out
        self.assertEqual(result["rows"][0]["status"], "missing")  # problems first
        self.assertEqual(result["rows"][-1]["status"], "disabled")
        self.assertEqual(result["counts"]["unavailable"], 2)

    def test_hybrid_lists_fuel_entities_as_normal_rows(self):
        _, rows = self.inventory(fuel=True)
        self.assertEqual(rows["sensor.s05_fuel_level"]["status"], "ok")
        self.assertEqual(rows["sensor.s05_fuel_range"]["status"], "unavailable")

    def test_electric_car_never_reports_fuel_entities_as_a_problem(self):
        result, rows = self.inventory(fuel=False)
        self.assertEqual(rows["sensor.s05_fuel_level"]["status"], "not_used")
        self.assertEqual(rows["sensor.s05_fuel_range"]["status"], "not_used")  # unmapped, found by its key
        self.assertNotIn("sensor.s05_fuel_volume", rows)
        self.assertEqual(rows["sensor.s05_range"]["status"], "ok")             # the electric range is not a fuel sensor
        self.assertEqual(result["counts"]["unavailable"], 1)
        self.assertEqual(result["counts"]["not_used"], 2)

    def test_without_device_list_it_still_lists_the_roles(self):
        rt = runtime({"sensor.s05_battery_level": state("80")})
        rows = {r["entity"]: r for r in health.sensor_inventory(rt, NOW)["rows"]}
        self.assertEqual(rows["sensor.s05_battery_level"]["status"], "ok")
        self.assertEqual(rows["binary_sensor.s05_cloud"]["status"], "missing")

    def test_a_used_sensor_outside_the_device_is_looked_up_in_the_registry(self):
        entities = {"batt": "sensor.other_battery", "plug": "binary_sensor.other_plug", "cloud": "binary_sensor.gone"}
        registry = {"sensor.other_battery": types.SimpleNamespace(disabled_by=None),
                    "binary_sensor.other_plug": types.SimpleNamespace(disabled_by="user")}
        rt = runtime({}, entities)
        rt.registry_entry = registry.get
        rows = {r["entity"]: r for r in health.sensor_inventory(rt, NOW)["rows"]}
        self.assertEqual(rows["sensor.other_battery"]["status"], "unavailable")   # registered, not loaded
        self.assertEqual((rows["binary_sensor.other_plug"]["status"], rows["binary_sensor.other_plug"]["disabled"]), ("disabled", True))
        self.assertEqual(rows["binary_sensor.gone"]["status"], "missing")          # neither a state nor a registry entry

    def test_fuel_match_uses_the_key_or_whole_words_so_a_car_name_does_not_hide_sensors(self):
        self.assertTrue(health.is_fuel_entity(device("sensor.s05_fuel_range", "fuel_range")))
        self.assertTrue(health.is_fuel_entity(device("sensor.s05_tank", None, name="S05 Petrol level")))
        self.assertTrue(health.is_fuel_entity(device("sensor.s05_fuel_level")))
        self.assertFalse(health.is_fuel_entity(device("sensor.fuelmaster_range", None, name="Fuelmaster Range")))
        self.assertFalse(health.is_fuel_entity(device("sensor.fuel_car_battery_level", "battery_level", name="Fuel car Battery level")))
        rt = runtime({"sensor.fuel_car_battery_level": full_state("80", "%", "Fuel car Battery level")}, {"batt": "sensor.fuel_car_battery_level"})
        rt.has_fuel = lambda: False
        rt.device_entities = [device("sensor.fuel_car_battery_level", "battery_level")]
        rows = {r["entity"]: r for r in health.sensor_inventory(rt, NOW)["rows"]}
        self.assertEqual(rows["sensor.fuel_car_battery_level"]["status"], "ok")


class PreconditioningCheck(unittest.TestCase):
    def check(self, status, error=None):
        pc = types.SimpleNamespace(state={"status": status, "last_error": error})
        return health.precondition_checks(pc)[0]

    def test_failed_start_is_an_error_with_the_reason(self):
        row = self.check("FAILED", "Car did not answer")
        self.assertEqual((row["id"], row["status"]), ("preconditioning", "error"))
        self.assertIn("Car did not answer", row["detail"])
        self.assertEqual(row["detail_key"], "The last start or stop failed: {0}")

    def test_unconfirmed_state_is_a_warning(self):
        self.assertEqual(self.check("UNKNOWN", "no report")["status"], "warning")

    def test_idle_and_active_are_ok(self):
        self.assertEqual({self.check("IDLE")["status"], self.check("ACTIVE")["status"]}, {"ok"})


if __name__ == "__main__":
    unittest.main()

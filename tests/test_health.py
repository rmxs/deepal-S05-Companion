"""Health checks: read-only, one broken check never hides the others."""
import asyncio
import importlib.util
from pathlib import Path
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



def full_state(value, unit=None, name=None, age=60):
    attrs = {k: v for k, v in (("unit_of_measurement", unit), ("friendly_name", name)) if v}
    return types.SimpleNamespace(state=value, attributes=attrs, last_updated=types.SimpleNamespace(timestamp=lambda: NOW - age))


def device(entity, key=None, disabled=None, name=None):
    return {"entity_id": entity, "translation_key": key, "disabled_by": disabled, "name": name}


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

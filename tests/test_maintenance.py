"""Maintenance: presets against the manuals, calculation engine, history, notifications and storage. Everything is mocked."""
import asyncio
import importlib
import sys
import unittest
from copy import deepcopy
from datetime import date
from pathlib import Path
from types import ModuleType, SimpleNamespace

package = ModuleType("dcmaint")
package.__path__ = [str(Path(__file__).resolve().parents[1] / "custom_components/deepal_companion")]
sys.modules["dcmaint"] = package
presets = importlib.import_module("dcmaint.maintenance_presets")
m = importlib.import_module("dcmaint.maintenance")
phone = importlib.import_module("dcmaint.phone_text")

TODAY = date(2027, 1, 15)


def by_type(kind, awd=False, severe=False):
    return {i["id"]: i for i in presets.PRESETS if presets.applicable(i, kind, awd) and presets.schedule(i, severe)}


class FakeEngine:
    def __init__(self, devices=("notify.phone",)):
        self.config = {"enabled": True, "rules": [{"enabled": True, "devices": list(devices)}]}
        self.sent, self.history, self.fail = [], [], set()

    def recipients(self):
        return [{"svc": "notify.phone", "name": "Phone"}]

    async def send_to_recipient(self, device, payload):
        if device in self.fail:
            raise RuntimeError("notify." + device + " refused")
        self.sent.append((device, payload))
        return device

    async def record(self, rule, status, **details):
        self.history.append((rule["id"], status, details))

    async def persist(self):
        pass


class Runtime:
    def __init__(self, store, fuel=False, odo=10000, drive="2wd"):
        self.vehicle, self.store, self.fuel = "car1", store, fuel
        self.entities = {"odo": "sensor.odo"}
        self.config = {"drive": drive}
        self.unsubs, self.changed = [], 0
        self.states, self.odo_unit = {"sensor.odo": odo}, "km"
        self.notifications = FakeEngine()
        runtime = self

        async def db(method, vehicle, key, value=None):
            if method == "get":
                return deepcopy(runtime.store.get((vehicle, key), value))
            runtime.store[(vehicle, key)] = deepcopy(value)
        self.hub = SimpleNamespace(db=db, changed=lambda vehicle: setattr(runtime, "changed", runtime.changed + 1))
        self.hass = SimpleNamespace(states=SimpleNamespace(get=lambda entity: None if entity not in runtime.states else SimpleNamespace(
            state=str(runtime.states[entity]), attributes={"unit_of_measurement": runtime.odo_unit})), config=SimpleNamespace(language="en", currency="EUR"))

    def has_fuel(self):
        return self.fuel


def manager(store=None, fuel=False, odo=10000, drive="2wd", today=TODAY):
    runtime = Runtime({} if store is None else store, fuel, odo, drive)
    mgr = m.Maintenance(runtime)
    mgr.today = lambda: today
    return mgr, runtime


def item_row(mgr, ident):
    return next(r for r in mgr.rows() if r["id"] == ident)


class PresetTests(unittest.TestCase):
    def test_applicability_follows_the_manual_table(self):
        bev, phev = by_type("bev"), by_type("phev")
        for ident in ("engine_oil", "engine_oil_filter", "engine_air_filter", "spark_plugs", "engine_thermostat", "fuel_system", "carbon_canister",
                      "front_em_transmission_oil"):
            self.assertIn(ident, phev)
            self.assertNotIn(ident, bev)
        self.assertIn("rear_reducer_oil", bev)
        self.assertNotIn("rear_reducer_oil", phev)
        self.assertNotIn("front_reducer_oil_awd", bev)  # only when the vehicle settings say AWD
        self.assertIn("front_reducer_oil_awd", by_type("bev", awd=True))
        self.assertNotIn("front_reducer_oil_awd", phev)

    def test_user_table_values(self):
        phev, bev = by_type("phev"), by_type("bev", awd=True)
        expect = {"general_service": (20000, 12), "engine_oil": (20000, 12), "engine_air_filter": (40000, 24), "spark_plugs": (40000, 24),
                  "brake_fluid": (40000, 24), "brake_pads_discs": (20000, 12), "electrical_lighting": (40000, 24), "ac_system": (40000, 24),
                  "coolant": (80000, 36), "cooling_hoses": (40000, 24), "hv_battery": (20000, 12), "tyres": (20000, 12)}
        for ident, (km, months) in expect.items():
            schedule = presets.schedule(phev[ident], False)
            self.assertEqual((schedule["km"], schedule["months"]), (km, months), ident)
        for ident in ("general_service", "brake_fluid", "coolant", "electric_drivetrain"):
            self.assertIn(ident, bev)

    def test_time_only_items_have_no_mileage(self):
        months = {"rear_reducer_oil": 60, "front_reducer_oil_awd": 36, "front_em_transmission_oil": 36, "cabin_filter": 12, "ac_condenser": 12, "ac_evaporator": 12}
        for ident, value in months.items():
            item = presets.BY_ID[ident]
            self.assertTrue(item["time_only"])
            self.assertEqual(presets.schedule(item, False), {"km": None, "months": value})
        self.assertIn("Counted by time only: 60 months.", presets.BY_ID["rear_reducer_oil"]["note"])
        self.assertFalse([i["id"] for i in presets.PRESETS if "approved" in (i["note"] or "").lower()])

    def test_a_base_that_is_not_an_object_is_refused_in_plain_words(self):
        manager = SimpleNamespace(today=lambda: TODAY)
        for wrong in ("2026-12-20", ["2026-12-20"], 5):
            with self.assertRaisesRegex(ValueError, "Enter the date"):
                m.Maintenance._item_change(manager, {"items": {}}, presets.BY_ID["tyres"], {"base": wrong})

    def test_normal_is_default_and_severe_counts_total_kilometres(self):
        oil = presets.BY_ID["engine_oil"]
        self.assertEqual(presets.schedule(oil, False), {"km": 20000, "months": 12})
        self.assertEqual(presets.schedule(oil, True), {"km": 5000, "months": 6})
        self.assertIsNone(presets.schedule(presets.BY_ID["handbrake"], False))  # severe-only item
        self.assertEqual(presets.schedule(presets.BY_ID["handbrake"], True)["km"], 5000)
        self.assertEqual(m.clean_config(None)["driving"], "normal")

    def test_kinds_are_kept_apart(self):
        self.assertEqual(presets.BY_ID["spark_plugs"]["kinds"], ["recommended_replacement"])
        self.assertEqual(presets.BY_ID["ac_condenser"]["kinds"], ["cleaning"])
        self.assertEqual(presets.BY_ID["tyres"]["kinds"], ["inspection", "adjustment", "replacement"])
        self.assertEqual(presets.BY_ID["brake_fluid"]["resets"], ("replaced",))


class CalcTests(unittest.TestCase):
    def evaluate(self, ident, conf=None, base=None, today=TODAY, total=10000, severe=False, records=()):
        config = m.clean_config({"initial": base or {}})
        if base:
            config["initial"] = {"mode": "new", "date": base["date"], "km": base.get("km"), "completed": []}
        return m.evaluate_item(presets.BY_ID[ident], conf or {}, config, list(records), today, total, severe)

    def test_standard_mileage_and_time(self):
        row = self.evaluate("general_service", base={"date": "2026-06-20", "km": 5000}, total=8450)
        self.assertEqual((row["due_km"], row["remaining_km"], row["due_date"], row["remaining_days"]), (25000, 16550, "2027-06-20", 156))
        self.assertEqual(row["status"], "ok")

    def test_calendar_aware_months(self):
        self.assertEqual(m.add_months(date(2026, 8, 31), 6), date(2027, 2, 28))
        self.assertEqual(m.add_months(date(2024, 2, 29), 12), date(2025, 2, 28))
        self.assertEqual(m.add_months(date(2026, 1, 31), 1), date(2026, 2, 28))

    def test_due_soon_due_overdue_transitions(self):
        base = {"date": "2026-06-20", "km": 0}
        self.assertEqual(self.evaluate("general_service", base=base, total=19100)["status"], "due_soon")  # 900 km left
        self.assertEqual(self.evaluate("general_service", base=base, total=20000)["status"], "due")
        self.assertEqual(self.evaluate("general_service", base=base, total=20350)["status"], "overdue")
        self.assertEqual(self.evaluate("general_service", base=base, total=100, today=date(2027, 6, 1))["status"], "due_soon")  # 19 days
        self.assertEqual(self.evaluate("general_service", base=base, total=100, today=date(2027, 6, 20))["status"], "due")
        self.assertEqual(self.evaluate("general_service", base=base, total=100, today=date(2027, 6, 21))["status"], "overdue")

    def test_each_deadline_has_its_own_share_and_status(self):
        # the window draws one ring per deadline, so each carries its own share of the interval and its own status
        row = self.evaluate("general_service", base={"date": "2026-06-20", "km": 5000}, total=20000)
        self.assertEqual((row["days_used"], row["km_used"]), (0.573, 0.75))
        self.assertEqual((row["days_status"], row["km_status"], row["status"], row["progress"]), ("ok", "ok", "ok", 0.75))
        late = self.evaluate("general_service", base={"date": "2026-12-01", "km": 0}, total=20500)
        self.assertEqual((late["days_status"], late["km_status"], late["km_used"]), ("ok", "overdue", 1.0))
        unknown = self.evaluate("general_service", base={"date": "2026-06-20", "km": 0}, total=None)
        self.assertEqual((unknown["km_used"], unknown["km_status"]), (None, None))
        self.assertEqual(unknown["progress"], unknown["days_used"])

    def test_either_threshold_first(self):
        row = self.evaluate("general_service", base={"date": "2026-12-01", "km": 0}, total=20500)
        self.assertEqual(row["status"], "overdue")
        self.assertGreater(row["remaining_days"], 0)

    def test_missing_telemetry_never_zero_and_overdue_survives(self):
        row = self.evaluate("general_service", base={"date": "2026-06-20", "km": 0}, total=None)
        self.assertIsNone(row["remaining_km"])
        self.assertTrue(row["mileage_unavailable"])
        self.assertEqual(row["status"], "ok")  # the known time threshold still works
        late = self.evaluate("general_service", base={"date": "2025-01-01", "km": 0}, total=None)
        self.assertEqual(late["status"], "overdue")  # overdue by date even with no mileage
        km_only = self.evaluate("engine_oil", conf={"months": None}, base={"date": "2026-12-01", "km": 0}, total=None)
        self.assertIsNotNone(km_only["remaining_days"])

    def test_unavailable_when_only_mileage_threshold_is_unknown(self):
        row = self.evaluate("spark_plugs", conf={"months": 1}, base={"date": "2026-01-01", "km": 0}, total=None, today=date(2026, 6, 1))
        self.assertEqual(row["status"], "overdue")  # known time threshold is overdue regardless

    def test_setup_required_without_baseline(self):
        row = self.evaluate("general_service")
        self.assertEqual(row["status"], "setup_required")
        self.assertIsNone(row["due_date"])

    def test_disabled_keeps_configuration(self):
        row = self.evaluate("general_service", conf={"enabled": False, "months": 6}, base={"date": "2026-06-20", "km": 0})
        self.assertEqual((row["status"], row["interval_months"]), ("disabled", 6))

    def test_time_only_ignores_mileage_even_if_set(self):
        row = self.evaluate("cabin_filter", conf={"km": 5000}, base={"date": "2026-06-20", "km": 0}, total=999999)
        self.assertIsNone(row["interval_km"])
        self.assertIsNone(row["remaining_km"])
        self.assertEqual(row["due_date"], "2027-06-20")
        with self.assertRaises(ValueError):
            mgr, _ = manager()
            mgr._item_change(m.clean_config(None), presets.BY_ID["cabin_filter"], {"km": 5000})

    def test_service_uses_total_mileage_only(self):
        row = self.evaluate("engine_oil", base={"date": "2026-12-01", "km": 10000}, total=10500, severe=True)
        self.assertEqual((row["due_km"], row["remaining_km"]), (15000, 4500))
        self.assertNotIn("source", row)
        self.assertNotIn("fuel_km", row["base"])

    def test_inspection_does_not_reset_a_replacement_interval(self):
        config = m.clean_config(None)
        records = [{"id": "r1", "date": "2026-12-01", "km": 9000, "items": [{"id": "brake_fluid", "action": "inspected"}]}]
        self.assertIsNone(m.baseline_of(presets.BY_ID["brake_fluid"], {}, config, records))
        records[0]["items"][0]["action"] = "replaced"
        self.assertEqual(m.baseline_of(presets.BY_ID["brake_fluid"], {}, config, records)["km"], 9000)

    def test_summary_prefers_general_and_never_mixes_items(self):
        mgr, _ = manager()
        mgr.config["initial"] = {"mode": "new", "date": "2026-12-01", "km": 9000, "completed": []}
        mgr.config["items"]["tyres"] = {"months": 1}
        rows = mgr.rows()
        summary = m.summarize(rows, True)
        self.assertEqual(summary["item"], "general_service")
        self.assertEqual(summary["status"], "ok")
        self.assertGreaterEqual(summary["attention"], 1)  # the tyres are due before the general service
        mgr.config["items"]["general_service"] = {"enabled": False}
        self.assertNotEqual(m.summarize(mgr.rows(), True)["item"], "general_service")
        self.assertEqual(m.summarize(rows, False)["status"], "disabled")


class NextServiceItemsTests(unittest.IsolatedAsyncioTestCase):
    async def test_items_to_do_at_the_next_service(self):
        mgr, _ = manager(odo=1000)
        await mgr.load()
        await mgr.patch({"initial": {"mode": "new", "date": "2026-12-01", "km": 0}})
        for ident in ("coolant", "brake_fluid", "spark_plugs", "engine_air_filter", "ac_system", "cooling_hoses", "electrical_lighting"):
            await mgr.patch({"items": {ident: {"enabled": False}}})
        view = mgr.view()
        ids = [x["id"] for x in view["next_items"]]
        self.assertEqual(ids[0], "general_service")  # the lead comes first
        self.assertIn("tyres", ids)  # same 20,000 km / 12 months as the general service
        self.assertIn("hv_battery", ids)
        visits = {x["id"]: x["visit"] for x in view["next_items"]}
        self.assertEqual(visits["general_service"], "annual")
        self.assertEqual(visits["tyres"], "annual")  # same cycle as the general service
        self.assertEqual(visits["cabin_filter"], "annual")  # time-only 12 months
        self.assertNotIn("coolant", ids)  # disabled
        self.assertEqual(len(ids), len(set(ids)))
        mgr.config["items"]["general_service"] = {"enabled": False}
        self.assertNotEqual(mgr.view()["next_items"][0]["id"], "general_service")
        mgr.config["enabled"] = False
        self.assertEqual(mgr.view()["next_items"], [])

    async def test_page_snapshot_carries_the_summary_the_page_and_control_center_read(self):
        """The overview rows and the next-service list come from one snapshot, and a delivery mileage of 0 is a real value."""
        mgr, _ = manager(odo=3138)
        await mgr.load()
        await mgr.patch({"initial": {"mode": "new", "date": "2026-07-13", "km": 0}})
        view = mgr.view()
        summary = view["summary"]
        self.assertEqual(summary["item"], "general_service")
        self.assertEqual(summary["name"], "Annual service")
        self.assertNotEqual(summary["status"], "setup_required")
        self.assertTrue(summary["due_date"])
        self.assertEqual(summary["due_km"], 20000)
        self.assertIsNotNone(summary["remaining_days"])
        self.assertIsNotNone(summary["remaining_km"])
        self.assertEqual(view["counts"], summary["counts"])
        self.assertIn("general_service", [item["id"] for item in view["next_items"]])
        # disabled is its own state, not a missing configuration
        mgr.config["enabled"] = False
        self.assertEqual(mgr.view()["summary"]["status"], "disabled")

    async def test_longer_intervals_are_not_listed_until_close(self):
        mgr, _ = manager(odo=1000)
        await mgr.load()
        await mgr.patch({"initial": {"mode": "new", "date": "2026-12-01", "km": 0}})
        ids = [x["id"] for x in mgr.view()["next_items"]]
        self.assertNotIn("coolant", ids)  # 80,000 km / 36 months: later than the general service
        mgr.today = lambda: date(2027, 11, 20)
        row = {x["id"]: x for x in mgr.view()["next_items"]}
        self.assertEqual(row["general_service"]["status"], "due_soon")
        self.assertNotIn("coolant", row)

    async def test_setup_required_lists_nothing(self):
        mgr, _ = manager()
        await mgr.load()
        self.assertEqual(mgr.view()["next_items"], [])


class ManagerTests(unittest.IsolatedAsyncioTestCase):
    async def test_setup_record_and_independent_baselines(self):
        mgr, runtime = manager(odo=12000)
        await mgr.load()
        await mgr.patch({"initial": {"mode": "new", "date": "2026-02-01", "km": 100}})
        self.assertEqual(item_row(mgr, "general_service")["due_km"], 20100)
        await mgr.record_save({"date": "2027-01-10", "km": 11900, "items": [{"id": "general_service", "action": "serviced"}, {"id": "tyres", "action": "inspected"}]}, "EUR")
        self.assertEqual(item_row(mgr, "general_service")["due_km"], 31900)
        self.assertEqual(item_row(mgr, "tyres")["due_km"], 31900)
        self.assertEqual(item_row(mgr, "coolant")["due_km"], 80100)  # untouched
        self.assertEqual(item_row(mgr, "brake_fluid")["due_date"], "2028-02-01")  # general service does not reset it
        self.assertGreater(runtime.changed, 0)

    async def test_edit_and_delete_recalculate(self):
        mgr, _ = manager(odo=12000)
        await mgr.load()
        view = await mgr.record_save({"date": "2027-01-10", "km": 11900, "items": ["general_service"]}, "EUR")
        ident = view["history"][0]["id"]
        self.assertEqual(item_row(mgr, "general_service")["due_km"], 31900)
        await mgr.record_save({"id": ident, "date": "2027-01-10", "km": 11000, "items": ["general_service"]}, "EUR")
        self.assertEqual(item_row(mgr, "general_service")["due_km"], 31000)
        view = await mgr.record_remove(ident)
        self.assertEqual(view["history_total"], 0)
        self.assertEqual(item_row(mgr, "general_service")["status"], "setup_required")
        with self.assertRaises(ValueError):
            await mgr.record_remove("missing")

    async def test_validation(self):
        mgr, _ = manager()
        await mgr.load()
        for bad in ({"date": "", "items": ["tyres"]}, {"date": "2027-01-01", "items": []}, {"date": "x", "items": ["tyres"]},
                    {"date": "2027-01-01", "km": -5, "items": ["tyres"]}, {"date": "2027-01-01", "items": ["engine_oil"]}):
            with self.assertRaises(ValueError):
                await mgr.record_save(bad, "EUR")

    async def test_persistence_across_restart_and_vehicle_isolation(self):
        store = {}
        mgr, _ = manager(store)
        await mgr.load()
        await mgr.patch({"initial": {"mode": "new", "date": "2026-02-01", "km": 0}, "driving": "severe"})
        await mgr.record_save({"date": "2027-01-10", "km": 500, "items": ["general_service"], "workshop": "A"}, "EUR")
        again, _ = manager(store)
        await again.load()
        self.assertEqual(again.config["driving"], "severe")
        self.assertEqual(len(again.records), 1)
        self.assertEqual(item_row(again, "general_service")["due_km"], 20500)
        other_runtime = Runtime(store)
        other_runtime.vehicle = "car2"
        other = m.Maintenance(other_runtime)
        other.today = lambda: TODAY
        await other.load()
        self.assertEqual(other.records, [])
        self.assertEqual(item_row(other, "general_service")["status"], "setup_required")

    async def test_old_or_broken_data_loads(self):
        mgr, _ = manager({("car1", "maintenance"): {"items": {"nope": {}, "tyres": {"months": "x", "km": -1}}, "notify": {"days": "bad"}, "initial": 5},
                          ("car1", "maintenance_history"): [{"junk": 1}, "x"]})
        await mgr.load()
        self.assertEqual(mgr.config["notify"]["days"], [30, 10])
        self.assertEqual(mgr.records, [])
        self.assertTrue(m.clean_config(mgr.config) == mgr.config)  # idempotent

    async def test_awd_follows_the_vehicle_settings(self):
        plain, _ = manager(fuel=False)
        await plain.load()
        self.assertNotIn("front_reducer_oil_awd", [r["id"] for r in plain.rows()])
        awd, runtime = manager(fuel=False, drive="awd")
        await awd.load()
        self.assertIn("front_reducer_oil_awd", [r["id"] for r in awd.rows()])
        self.assertTrue(awd.view()["awd"])
        runtime.config["drive"] = "2wd"  # changed in Card Settings: the schedule follows at once
        self.assertNotIn("front_reducer_oil_awd", [r["id"] for r in awd.rows()])
        phev, _ = manager(fuel=True, drive="awd")
        await phev.load()
        self.assertNotIn("front_reducer_oil_awd", [r["id"] for r in phev.rows()])

    async def test_no_fuel_mileage_anywhere(self):
        mgr, _ = manager(fuel=True)
        await mgr.load()
        view = mgr.view()
        self.assertEqual(view["mileage"], 10000)
        self.assertNotIn("fuel_entity", view)
        self.assertNotIn("fuel_entity", mgr.config)
        with self.assertRaises(ValueError):
            await mgr.record_save({"date": "2027-01-01", "items": ["tyres"], "fuel_km": 5, "km": "x"}, "EUR")

    async def test_enable_disable_all_keep_settings(self):
        mgr, _ = manager()
        await mgr.load()
        await mgr.patch({"items": {"tyres": {"months": 6}}})
        await mgr.patch({"all_items": "disable"})
        self.assertTrue(all(not r["enabled"] for r in mgr.rows()))
        self.assertEqual(mgr.config["items"]["tyres"]["months"], 6)
        await mgr.patch({"all_items": "enable"})
        self.assertTrue(all(r["enabled"] for r in mgr.rows()))
        await mgr.patch({"items": {"tyres": {"reset": True}}})
        self.assertNotIn("months", mgr.config["items"]["tyres"])

    async def test_card_summary_and_tick_signals_once_on_change(self):
        mgr, runtime = manager(odo=1000)
        await mgr.load()
        await mgr.patch({"initial": {"mode": "new", "date": "2026-12-01", "km": 0}})
        runtime.changed = 0
        await mgr.tick()
        self.assertEqual(runtime.changed, 0)  # nothing changed
        runtime.states["sensor.odo"] = 1500
        await mgr.tick()
        self.assertEqual(runtime.changed, 1)
        await mgr.tick()
        self.assertEqual(runtime.changed, 1)
        card = mgr.card()
        self.assertEqual((card["item"], card["remaining_km"]), ("general_service", 18500))
        self.assertTrue(card["items"])


class ServiceGroupTests(unittest.TestCase):
    """service_groups: the pages show these groups as they are, so the rules are tested here."""

    def groups(self, initial=None, items=None, records=(), **car):
        mgr, runtime = manager(**car)
        if car.get("odo", 10000) is None:
            runtime.states.pop("sensor.odo")
        mgr.config = m.clean_config({"initial": initial or {"mode": "new", "date": "2026-07-13", "km": 0}, "items": items or {}})
        mgr.records = list(records)
        return mgr, m.service_groups(mgr.rows())

    def test_items_share_a_group_only_with_the_same_date_mileage_and_kind(self):
        mgr, groups = self.groups(fuel=True, odo=3226, items={"tyres": {"months": 18}})
        rows = {r["id"]: r for r in mgr.rows()}
        for group in groups:
            for ident in group["items"]:
                row = rows[ident]
                self.assertEqual((row["due_date"], row["due_km"], row["interval_km"] is None, row["status"], row["remaining_days"], row["remaining_km"]),
                                 (group["due_date"], group["due_km"], group["time_only"], group["status"], group["remaining_days"], group["remaining_km"]))
        self.assertEqual(sorted(i for g in groups for i in g["items"]), sorted(rows))  # every enabled item once
        of = {i: g["key"] for g in groups for i in g["items"]}
        self.assertEqual(of["engine_oil"], of["general_service"])
        self.assertEqual(of["spark_plugs"], of["engine_air_filter"])
        self.assertNotEqual(of["tyres"], of["general_service"])  # 20,000 km as well, but another date
        self.assertNotEqual(of["cabin_filter"], of["general_service"])  # the same date, but time only
        self.assertEqual(len({g["key"] for g in groups}), len(groups))

    def test_the_nearest_group_comes_first_and_overdue_before_everything(self):
        _, groups = self.groups(fuel=True, odo=3226)
        days = [g["remaining_days"] for g in groups]
        self.assertEqual(days, sorted(days))
        _, groups = self.groups(fuel=True, odo=3226, items={"spark_plugs": {"km": 3000}})
        self.assertEqual((groups[0]["items"], groups[0]["status"]), (["spark_plugs"], "overdue"))

    def test_a_completed_item_leaves_its_old_group(self):
        record = {"id": "s1", "date": "2027-01-10", "km": 9000, "items": [{"id": "engine_oil", "action": "replaced"}]}
        _, groups = self.groups(fuel=True, records=[record])
        oil = next(g for g in groups if "engine_oil" in g["items"])
        self.assertEqual((oil["items"], oil["due_km"], oil["due_date"]), (["engine_oil"], 29000, "2028-01-10"))

    def test_disabled_items_are_left_out_and_items_without_a_baseline_come_last(self):
        _, groups = self.groups(items={"tyres": {"enabled": False}})
        self.assertNotIn("tyres", [i for g in groups for i in g["items"]])
        _, groups = self.groups(initial={"mode": "serviced", "date": "2026-07-13", "km": 0, "completed": ["tyres"]})
        self.assertEqual((groups[0]["items"], groups[-1]["key"], groups[-1]["due_date"], groups[-1]["due_km"]), (["tyres"], "setup", None, None))

    def test_an_unknown_odometer_keeps_the_groups_without_a_remaining_distance(self):
        _, groups = self.groups(odo=None)
        lead = next(g for g in groups if "general_service" in g["items"])
        self.assertEqual((lead["due_km"], lead["remaining_km"], lead["mileage_unavailable"], lead["status"]), (20000, None, True, "ok"))

    def test_powertrain_drive_and_severe_conditions_decide_the_items(self):
        names = lambda groups: {i for g in groups for i in g["items"]}
        self.assertIn("front_reducer_oil_awd", names(self.groups(drive="awd")[1]))
        self.assertNotIn("front_reducer_oil_awd", names(self.groups()[1]))
        self.assertNotIn("engine_oil", names(self.groups()[1]))
        mgr, _ = self.groups(fuel=True, odo=100)
        mgr.config["driving"] = "severe"
        self.assertIn(2500, {g["due_km"] for g in m.service_groups(mgr.rows())})

    def test_the_cards_hear_about_another_item_that_becomes_due_soon(self):
        """The leading service already is due soon, so only the counts change."""
        mgr, _ = self.groups(odo=19500, items={"tyres": {"km": 21000}})
        before = mgr.summary_signature()
        row = item_row(mgr, "tyres")
        self.assertEqual((item_row(mgr, "general_service")["status"], row["status"]), ("due_soon", "ok"))
        mgr.config["items"]["tyres"]["km"] = 20400
        self.assertNotEqual(mgr.summary_signature(), before)


class NotificationTests(unittest.IsolatedAsyncioTestCase):
    async def setup_due_soon(self, odo=19100):
        mgr, runtime = manager(odo=odo)
        await mgr.load()
        mgr.config["initial"] = {"mode": "new", "date": "2026-12-01", "km": 0, "completed": []}
        for ident in presets.BY_ID:
            if ident != "general_service":
                mgr.config["items"][ident] = {"enabled": False}
        return mgr, runtime

    def titles(self, runtime):
        return [payload["title"] for _, payload in runtime.notifications.sent]

    async def test_every_threshold_is_sent_once_and_survives_restart(self):
        mgr, runtime = await self.setup_due_soon()
        await mgr.notify_pass()
        self.assertEqual(self.titles(runtime), ["Service in 1000 km"])
        await mgr.notify_pass()
        await mgr.tick()
        self.assertEqual(len(runtime.notifications.sent), 1)  # no duplicate on refresh
        again = m.Maintenance(runtime)  # a restart reloads the stored state
        again.today = lambda: TODAY
        await again.load()
        again.config = mgr.config
        await again.notify_pass()
        self.assertEqual(len(runtime.notifications.sent), 1)
        runtime.states["sensor.odo"] = 19600
        await again.notify_pass()
        self.assertEqual(self.titles(runtime)[-1], "Service in 500 km")
        runtime.states["sensor.odo"] = 20000
        await again.notify_pass()
        self.assertEqual(self.titles(runtime)[-1], "Service due")
        runtime.states["sensor.odo"] = 20300
        await again.notify_pass()
        self.assertEqual(self.titles(runtime)[-1], "Service overdue")
        self.assertIn("km overdue", runtime.notifications.sent[-1][1]["message"])
        self.assertEqual(runtime.notifications.history[-1][2]["deliveries"][0]["status"], "accepted")
        count = len(runtime.notifications.sent)
        await again.notify_pass()
        await again.tick()
        self.assertEqual(len(runtime.notifications.sent), count)

    async def test_day_thresholds_and_severity(self):
        mgr, runtime = await self.setup_due_soon(odo=1000)
        mgr.config["notify"]["km"] = []
        today = {"now": date(2027, 11, 15)}  # 16 days before 2027-12-01
        mgr.today = lambda: today["now"]
        await mgr.notify_pass()
        self.assertEqual(self.titles(runtime), ["Service in 30 days"])
        today["now"] = date(2027, 11, 24)  # 7 days left
        await mgr.notify_pass()
        self.assertEqual(self.titles(runtime)[-1], "Service in 10 days")
        self.assertEqual(runtime.notifications.sent[-1][1]["data"]["importance"], "low")
        today["now"] = date(2027, 12, 1)
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.sent[-1][1]["data"]["importance"], "high")
        today["now"] = date(2027, 12, 3)
        await mgr.notify_pass()
        self.assertEqual(self.titles(runtime)[-3:], ["Service in 10 days", "Service due", "Service overdue"])
        self.assertEqual(runtime.notifications.history[-1][0:2], ("maintenance", "sent"))

    async def test_several_thresholds_at_first_sight_announce_only_the_tightest(self):
        mgr, runtime = await self.setup_due_soon(odo=19700)  # 300 km left: 1000 and 500 are both reached
        await mgr.notify_pass()
        self.assertEqual(self.titles(runtime), ["Service in 500 km"])
        self.assertEqual(sorted(mgr.notified["general_service"]["fired"]), ["k1000", "k500"])
        await mgr.notify_pass()
        self.assertEqual(len(runtime.notifications.sent), 1)

    async def test_one_grouped_message_per_pass(self):
        mgr, runtime = await self.setup_due_soon()
        mgr.config["items"]["tyres"] = {"months": 12}  # enabled again: two items reach a lead at once
        await mgr.notify_pass()
        self.assertEqual(len(runtime.notifications.sent), 1)
        self.assertEqual(len(runtime.notifications.sent[0][1]["message"].splitlines()), 2)

    async def test_a_lead_added_later_is_not_announced_as_news(self):
        mgr, runtime = await self.setup_due_soon(odo=19700)
        await mgr.notify_pass()
        sent = len(runtime.notifications.sent)
        mgr.config["notify"]["km"] = [1000, 800, 500]  # 800 is already behind us
        await mgr.notify_pass()
        self.assertEqual(len(runtime.notifications.sent), sent)

    async def test_state_saved_by_the_older_version_does_not_repeat(self):
        mgr, runtime = await self.setup_due_soon()
        await mgr.notify_pass()
        fingerprint = mgr.notified["general_service"]["fp"]
        mgr.notified = {"general_service": {"fp": fingerprint, "stage": 1}}
        count = len(runtime.notifications.sent)
        await mgr.notify_pass()
        self.assertEqual(len(runtime.notifications.sent), count)
        self.assertIn("fired", mgr.notified["general_service"])

    async def test_disabled_items_and_invalid_data_do_not_notify(self):
        mgr, runtime = await self.setup_due_soon()
        mgr.config["items"]["general_service"] = {"enabled": False}
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.sent, [])
        mgr.config["items"].pop("general_service")
        mgr.config["initial"]["date"] = None
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.sent, [])
        mgr.config["initial"]["date"] = "2026-12-01"
        runtime.states.pop("sensor.odo")  # mileage unavailable
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.sent, [])
        self.assertTrue(item_row(mgr, "general_service")["status"] in ("ok", "due_soon"))  # the date part still works, the km part is unknown

    async def test_service_completion_resets_the_lifecycle(self):
        mgr, runtime = await self.setup_due_soon()
        await mgr.notify_pass()
        self.assertEqual(len(runtime.notifications.sent), 1)
        await mgr.record_save({"date": "2027-01-14", "km": 19100, "items": ["general_service"]}, "EUR")
        self.assertEqual(mgr.notified["general_service"]["fired"], [])
        runtime.states["sensor.odo"] = 38500
        await mgr.notify_pass()
        self.assertEqual(self.titles(runtime)[-1], "Service in 1000 km")
        self.assertEqual(len(runtime.notifications.sent), 2)

    async def test_master_switch_and_reminders_switch(self):
        mgr, runtime = await self.setup_due_soon()
        mgr.config["enabled"] = False
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.sent, [])
        mgr.config["enabled"] = True
        mgr.config["notify"]["enabled"] = False
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.sent, [])
        runtime.notifications.config["enabled"] = False
        mgr.config["notify"]["enabled"] = True
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.sent, [])
        runtime.notifications.config["enabled"] = True
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.history[0][:2], ("maintenance", "sent"))

    async def test_due_and_overdue_switches(self):
        mgr, runtime = await self.setup_due_soon(odo=20300)
        mgr.config["notify"].update(due=False, overdue=False, km=[], days=[])
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.sent, [])
        mgr.config["notify"]["overdue"] = True
        runtime.states["sensor.odo"] = 20400
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.sent, [])  # reached earlier while it was off: not news any more

    async def test_completion_confirmation_is_one_global_switch(self):
        mgr, runtime = await self.setup_due_soon()
        await mgr.record_save({"date": "2027-01-14", "km": 19100, "items": ["general_service"]}, "EUR")
        self.assertNotIn("Service recorded", self.titles(runtime))
        mgr.config["notify"]["complete"] = True
        await mgr.record_save({"date": "2027-01-14", "km": 19100, "items": ["general_service"]}, "EUR")
        self.assertIn("Service recorded", self.titles(runtime))

    async def test_phones_are_the_chosen_ones(self):
        mgr, runtime = await self.setup_due_soon()
        mgr.config["notify"]["devices"] = ["notify.mobile_app_other"]
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.sent[0][0], "notify.mobile_app_other")

    def test_due_soon_follows_the_largest_lead(self):
        mgr, _ = manager(odo=19100)
        mgr.config["initial"] = {"mode": "new", "date": "2026-12-01", "km": 0, "completed": []}
        self.assertEqual(item_row(mgr, "general_service")["status"], "due_soon")
        mgr.config["notify"]["km"] = [800, 500]
        mgr.config["notify"]["days"] = [30]
        self.assertEqual(item_row(mgr, "general_service")["status"], "ok")
        mgr.config["notify"]["km"] = [1000]
        self.assertEqual(item_row(mgr, "general_service")["status"], "due_soon")
        mgr.config["notify"].update(km=[], days=[])  # no lead set: the default lead keeps the status meaningful
        self.assertEqual(item_row(mgr, "general_service")["status"], "due_soon")

    def test_old_notification_settings_are_migrated(self):
        old = {"notify": {"days": 14, "km": 2000, "soon": True, "due": False, "overdue": True, "complete": True, "devices": ["notify.a", "bad"]},
               "items": {"tyres": {"months": 6, "notify": {"enabled": False, "days": 3}}}}
        config = m.clean_config(old)
        self.assertEqual(config["notify"], {"enabled": True, "days": [14], "km": [2000], "due": False, "overdue": True, "complete": True, "devices": ["notify.a"]})
        self.assertEqual(config["items"]["tyres"], {"months": 6})  # per-item overrides are dropped without error
        self.assertEqual(m.clean_config(config), config)  # idempotent
        off = m.clean_config({"notify": {"days": 30, "km": 1000, "soon": False}})
        self.assertEqual((off["notify"]["days"], off["notify"]["km"]), ([], []))
        self.assertEqual(m.clean_config(off), off)
        scalar_zero = m.clean_config({"notify": {"days": 0, "km": "bad"}})
        self.assertEqual((scalar_zero["notify"]["days"], scalar_zero["notify"]["km"]), ([], [1000, 500]))
        messy = m.clean_config({"notify": {"days": [10, 30, 30, 999, "x", 0, True, 5.0], "km": list(range(1, 20))}})["notify"]
        self.assertEqual(messy["days"], [30, 10, 5])
        self.assertEqual(len(messy["km"]), m.MAX_THRESHOLDS)
        self.assertEqual(m.clean_config(None)["notify"], {**m.DEFAULT_NOTIFY, "devices": []})

    def test_phone_texts_exist_in_every_language(self):
        for lang in phone.LANGUAGES:
            texts = phone._texts(lang)
            for key in ("Service due soon", "Service due", "Service overdue", "Service recorded", "and {0} more", "{0} km overdue", "{0} days overdue",
                        "Service in {0} days", "Service in 1 day", "Service in {0} km"):
                self.assertIn(key, texts, lang + ": " + key)
            self.assertIn("{0}", texts["Service in {0} days"])
            self.assertIn("{0}", texts["Service in {0} km"])


class ApiTests(unittest.IsolatedAsyncioTestCase):
    async def test_reading_is_open_changes_need_an_administrator(self):
        mgr, runtime = manager()
        await mgr.load()
        runtime.maintenance = mgr
        view = await m.request(runtime, runtime.hass, "maintenance_get", {}, False)
        self.assertEqual(view["vehicle"]["powertrain"], "bev")
        self.assertTrue(view["items"] and view["categories"])
        with self.assertRaises(PermissionError):
            await m.request(runtime, runtime.hass, "maintenance_patch", {"enabled": False}, False)
        done = await m.request(runtime, runtime.hass, "maintenance_patch", {"enabled": False}, True)
        self.assertFalse(done["enabled"])
        with self.assertRaises(ValueError):
            await m.request(runtime, runtime.hass, "maintenance_nope", {}, True)

    async def test_reminder_settings_are_read_and_validated(self):
        mgr, runtime = manager()
        await mgr.load()
        runtime.maintenance = mgr
        view = await m.request(runtime, runtime.hass, "maintenance_get", {}, False)
        self.assertEqual(view["config"]["notify"]["days"], [30, 10])
        self.assertEqual(view["devices"], [{"svc": "notify.phone", "name": "Phone"}])
        done = await m.request(runtime, runtime.hass, "maintenance_patch", {"notify": {"days": [5, 20, 20], "km": [250], "complete": True, "due": False,
                                                                                         "devices": ["notify.phone"]}}, True)
        self.assertEqual(done["config"]["notify"], {"enabled": True, "days": [20, 5], "km": [250], "due": False, "overdue": True, "complete": True, "devices": ["notify.phone"]})
        self.assertEqual(runtime.store[("car1", "maintenance")]["notify"]["km"], [250])
        for bad in ({"days": [0]}, {"days": [366]}, {"km": [50001]}, {"days": [1, 2, 3, 4, 5, 6, 7]}, {"days": "30"}, {"km": [1.5]}, {"km": [True]},
                    {"enabled": "yes"}, {"complete": 1}, {"devices": ["nope"]}, {"devices": "notify.phone"}):
            with self.assertRaises(ValueError, msg=str(bad)):
                await m.request(runtime, runtime.hass, "maintenance_patch", {"notify": bad}, True)
        self.assertEqual(mgr.config["notify"]["days"], [20, 5])  # a refused change saves nothing
        with self.assertRaises(PermissionError):
            await m.request(runtime, runtime.hass, "maintenance_patch", {"notify": {"enabled": False}}, False)
        ignored = await m.request(runtime, runtime.hass, "maintenance_patch", {"items": {"tyres": {"notify": {"enabled": False}}}}, True)
        self.assertNotIn("notify", ignored["items"][0])

    async def test_pagination_of_history(self):
        mgr, runtime = manager()
        await mgr.load()
        for day in range(1, 26):
            await mgr.record_save({"date": f"2026-{(day % 12) + 1:02d}-{day:02d}", "km": day, "items": ["tyres"]}, "EUR")
        first = mgr.view({})
        self.assertEqual((len(first["history"]), first["history_total"]), (m.PAGE, 25))
        self.assertEqual(len(mgr.view({"offset": m.PAGE})["history"]), 5)


class DeliveryTests(unittest.IsolatedAsyncioTestCase):
    """A reminder is delivered before it counts: complete or partial failures are retried, successes are never repeated."""

    async def ready(self, store=None, devices=("notify.phone",), odo=19100):
        mgr, runtime = manager(store, odo=odo)
        await mgr.load()
        runtime.notifications = FakeEngine(devices)
        mgr.config["initial"] = {"mode": "new", "date": "2026-12-01", "km": 0, "completed": []}
        for ident in presets.BY_ID:
            if ident != "general_service":
                mgr.config["items"][ident] = {"enabled": False}
        return mgr, runtime

    def titles(self, runtime):
        return [payload["title"] for _, payload in runtime.notifications.sent]

    async def test_a_complete_failure_is_not_marked_as_delivered_and_is_retried(self):
        mgr, runtime = await self.ready()
        runtime.notifications.fail = {"notify.phone"}
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.sent, [])
        self.assertEqual(mgr.notified["general_service"]["fired"], [])  # nothing was delivered
        self.assertEqual(mgr._attempts["general_service"]["n"], 1)
        await mgr.notify_pass()  # too early: bounded, not every minute
        self.assertEqual(mgr._attempts["general_service"]["n"], 1)
        runtime.notifications.fail = set()
        mgr._attempts["general_service"]["at"] = 0  # the pause has passed
        await mgr.notify_pass()
        self.assertEqual(self.titles(runtime), ["Service in 1000 km"])
        self.assertEqual(mgr.notified["general_service"]["fired"], ["k1000"])
        await mgr.notify_pass()
        self.assertEqual(len(runtime.notifications.sent), 1)  # a success is never repeated
        self.assertNotIn("general_service", mgr._attempts)

    async def test_partial_delivery_only_repeats_the_phone_that_missed_it(self):
        mgr, runtime = await self.ready()
        mgr.config["notify"]["devices"] = ["notify.a", "notify.b"]
        runtime.notifications.fail = {"notify.b"}
        await mgr.notify_pass()
        self.assertEqual([device for device, _ in runtime.notifications.sent], ["notify.a"])
        self.assertEqual(mgr.notified["general_service"]["fired"], [])
        runtime.notifications.fail = set()
        mgr._attempts["general_service"]["at"] = 0
        await mgr.notify_pass()
        self.assertEqual([device for device, _ in runtime.notifications.sent], ["notify.a", "notify.b"])
        self.assertEqual(mgr.notified["general_service"]["fired"], ["k1000"])

    async def test_concurrent_passes_send_one_message(self):
        mgr, runtime = await self.ready()
        await asyncio.gather(mgr.notify_pass(), mgr.notify_pass(), mgr.tick(), mgr.tick())
        self.assertEqual(len(runtime.notifications.sent), 1)

    async def test_a_restart_keeps_the_completed_delivery(self):
        store = {}
        mgr, runtime = await self.ready(store)
        await mgr.notify_pass()
        self.assertEqual(len(runtime.notifications.sent), 1)
        again = m.Maintenance(runtime)
        again.today = lambda: TODAY
        await again.load()
        again.config = mgr.config
        await again.notify_pass()
        self.assertEqual(len(runtime.notifications.sent), 1)

    async def test_disabled_maintenance_and_a_completed_service(self):
        mgr, runtime = await self.ready()
        mgr.config["enabled"] = False
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.sent, [])
        mgr.config["enabled"] = True
        await mgr.record_save({"date": "2027-01-14", "km": 19100, "items": ["general_service"]}, "EUR")
        self.assertEqual(runtime.notifications.sent, [])  # the lifecycle reset starts quiet
        self.assertEqual(mgr.notified["general_service"]["fired"], [])
        runtime.states["sensor.odo"] = 38500
        await mgr.notify_pass()
        self.assertEqual(self.titles(runtime)[-1], "Service in 1000 km")

    def test_phone_days_are_singular_and_plural(self):
        mgr, _ = manager()
        one = mgr.describe({"remaining_km": None, "remaining_days": 1})
        two = mgr.describe({"remaining_km": None, "remaining_days": 2})
        late = mgr.describe({"remaining_km": None, "remaining_days": -1})
        self.assertEqual(one, [("{0} day", 1)])
        self.assertEqual(two, [("{0} days", 2)])
        self.assertEqual(late, [("{0} day overdue", 1)])


class BaselineTests(unittest.IsolatedAsyncioTestCase):
    """Factory defaults and the manual baseline stay two different actions (MB-04), and a future record cannot postpone."""

    async def test_restore_factory_defaults_keeps_the_last_service(self):
        mgr, _ = manager()
        await mgr.load()
        await mgr.record_save({"date": "2027-01-10", "km": 9000, "items": ["general_service"]}, "EUR")
        await mgr.patch({"items": {"general_service": {"months": 6, "base": {"date": "2026-12-20"}}}})
        self.assertEqual(mgr.config["items"]["general_service"]["months"], 6)
        await mgr.patch({"items": {"general_service": {"reset": True}}})
        self.assertNotIn("months", mgr.config["items"]["general_service"])
        self.assertIn("base", mgr.config["items"]["general_service"])  # history and baseline untouched
        await mgr.patch({"items": {"general_service": {"clear_base": True}}})
        self.assertNotIn("base", mgr.config["items"]["general_service"])
        self.assertEqual(len(mgr.records), 1)  # the record stays
        self.assertEqual(item_row(mgr, "general_service")["base"]["origin"], mgr.records[0]["id"])

    async def test_setup_required_only_without_any_baseline(self):
        mgr, _ = manager()
        await mgr.load()
        await mgr.record_save({"date": "2027-01-10", "km": 9000, "items": ["general_service"]}, "EUR")
        await mgr.patch({"items": {"general_service": {"base": {"date": "2026-12-20"}}}})
        await mgr.patch({"items": {"general_service": {"clear_base": True}}})  # the manual baseline only
        self.assertEqual(item_row(mgr, "general_service")["status"], "ok")
        await mgr.record_remove(mgr.records[0]["id"])
        self.assertEqual(item_row(mgr, "general_service")["status"], "setup_required")

    def test_a_future_record_never_postpones_a_deadline(self):
        mgr, _ = manager()
        mgr.config["initial"] = {"mode": "new", "date": "2026-12-01", "km": 0, "completed": []}
        mgr.records = [{"id": "legacy", "date": "2099-01-01", "km": 9000, "items": [{"id": "general_service", "action": "serviced"}]}]
        self.assertEqual(item_row(mgr, "general_service")["due_km"], 20000)
        self.assertEqual(len(mgr.records), 1)  # the old row is kept, not deleted


class DateAndSwitchTests(unittest.IsolatedAsyncioTestCase):
    """MB-01 (no completed service after the local date) and MB-06 (a real Boolean switches maintenance)."""

    async def test_today_is_valid_tomorrow_is_not(self):
        mgr, _ = manager(today=date(2027, 1, 15))
        await mgr.load()
        await mgr.record_save({"date": "2027-01-15", "items": ["tyres"]}, "EUR")
        await mgr.record_save({"date": "2027-01-14", "items": ["tyres"]}, "EUR")
        with self.assertRaises(ValueError):
            await mgr.record_save({"date": "2027-01-16", "items": ["tyres"]}, "EUR")
        self.assertEqual(len(mgr.records), 2)
        with self.assertRaises(ValueError):
            await mgr.patch({"items": {"tyres": {"base": {"date": "2027-01-16"}}}})
        self.assertNotIn("base", mgr.config["items"].get("tyres", {}))
        with self.assertRaises(ValueError):
            await mgr.patch({"initial": {"mode": "new", "date": "2027-01-16"}})
        self.assertIsNone(mgr.config["initial"]["mode"])

    def test_the_local_date_decides(self):
        payload = {"date": "2027-01-16", "items": ["tyres"]}
        with self.assertRaises(ValueError):
            m.clean_record(payload, "bev", False, date(2027, 1, 15))
        self.assertEqual(m.clean_record(payload, "bev", False, date(2027, 1, 16))["date"], "2027-01-16")

    async def test_only_a_real_boolean_switches_maintenance(self):
        mgr, runtime = manager()
        await mgr.load()
        for bad in ("false", "true", 1, 0, None, [], {}):
            with self.assertRaises(ValueError, msg=repr(bad)):
                await mgr.patch({"enabled": bad})
        self.assertTrue(mgr.config["enabled"])
        await mgr.patch({"enabled": False})
        self.assertFalse(runtime.store[("car1", "maintenance")]["enabled"])


class VehicleScheduleTests(unittest.IsolatedAsyncioTestCase):
    def test_zero_mileage_is_a_known_odometer(self):
        mgr, _ = manager(odo=5000)
        mgr.config["initial"] = {"mode": "new", "date": "2026-12-01", "km": 0, "completed": []}
        row = next(r for r in mgr.rows(mileage=0) if r["id"] == "general_service")
        self.assertEqual(row["remaining_km"], 20000)  # 20,000 - 0, not the sensor value
        self.assertFalse(row["mileage_unavailable"])
        self.assertEqual(next(r for r in mgr.rows(mileage=None) if r["id"] == "general_service")["remaining_km"], 15000)

    async def test_severe_is_only_offered_for_the_phev(self):
        bev, _ = manager(fuel=False)
        await bev.load()
        self.assertFalse(bev.view()["severe_available"])
        await bev.patch({"driving": "severe"})
        self.assertEqual(item_row(bev, "brake_pads_discs")["interval_km"], 20000)  # no PHEV severe interval on a BEV
        phev, _ = manager(fuel=True)
        await phev.load()
        self.assertTrue(phev.view()["severe_available"])
        await phev.patch({"driving": "severe"})
        self.assertEqual(item_row(phev, "brake_pads_discs")["interval_km"], 5000)

    async def test_a_historical_awd_record_stays_editable_after_a_drivetrain_change(self):
        mgr, runtime = manager(drive="awd")
        await mgr.load()
        view = await mgr.record_save({"date": "2027-01-10", "km": 8000, "items": ["front_reducer_oil_awd"], "workshop": "A"}, "EUR")
        ident = view["history"][0]["id"]
        runtime.config["drive"] = "2wd"
        self.assertNotIn("front_reducer_oil_awd", [r["id"] for r in mgr.rows()])
        edited = await mgr.record_save({"id": ident, "date": "2027-01-10", "km": 8100, "items": ["front_reducer_oil_awd"],
                                        "workshop": "B", "notes": "kept"}, "EUR")
        record = edited["history"][0]
        self.assertEqual((record["km"], record["workshop"], record["notes"]), (8100, "B", "kept"))
        with self.assertRaises(ValueError):  # a new AWD item is still refused
            await mgr.record_save({"date": "2027-01-11", "items": ["front_reducer_oil_awd"]}, "EUR")

    async def test_records_use_the_home_assistant_currency(self):
        mgr, _ = manager()
        await mgr.load()
        self.assertEqual(mgr.view()["currency"], "EUR")
        view = await mgr.record_save({"date": "2027-01-10", "km": 100, "items": ["tyres"], "cost": 0}, "EUR")
        self.assertEqual((view["history"][0]["cost"], view["history"][0]["currency"]), (0, "EUR"))  # free is not unknown
        view = await mgr.record_save({"date": "2027-01-11", "km": 100, "items": ["tyres"]}, "EUR")
        self.assertIsNone(view["history"][0]["cost"])

    def test_zero_only_reminders_mean_no_advance_reminder(self):
        self.assertEqual(m.clean_config({"notify": {"days": [0], "km": [0]}})["notify"]["days"], [])
        self.assertEqual(m.clean_config({"notify": {"days": [0], "km": [0]}})["notify"]["km"], [])
        self.assertEqual(m.clean_config({"notify": {"days": []}})["notify"]["days"], [])
        self.assertEqual(m.clean_config({"notify": {"days": [15]}})["notify"]["days"], [15])
        self.assertEqual(m.clean_config({"notify": {"days": [0, 15]}})["notify"]["days"], [15])
        config = m.clean_config({"notify": {"days": [0], "km": [0]}})
        self.assertEqual(m.clean_config(config), config)


class HealthCheckTests(unittest.TestCase):
    """BF-15: the Maintenance health check reads the saved maintenance data with the module's own rows; nothing is written."""
    health = importlib.import_module("dcmaint.health")

    def check(self, mgr):
        before = deepcopy((mgr.config, mgr.records))
        rows = self.health.maintenance_checks(mgr)
        self.assertEqual(deepcopy((mgr.config, mgr.records)), before)   # read-only
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["id"], "maintenance")
        self.assertIn(rows[0]["status"], ("ok", "warning", "error"))
        return rows[0]

    def test_valid(self):
        mgr, _ = manager()
        mgr.config["initial"] = {"mode": "new", "date": "2026-12-01", "km": 9000, "completed": []}
        row = self.check(mgr)
        self.assertEqual((row["status"], row["outcome"]), ("ok", "valid"))

    def test_disabled(self):
        mgr, _ = manager()
        mgr.config["enabled"] = False
        row = self.check(mgr)
        self.assertEqual((row["status"], row["outcome"]), ("ok", "disabled"))

    def test_setup_required_without_a_baseline(self):
        mgr, _ = manager()
        row = self.check(mgr)
        self.assertEqual((row["status"], row["outcome"]), ("warning", "setup_required"))
        self.assertTrue(row["fix"])

    def test_invalid_future_service_and_odometer_above_the_car(self):
        mgr, _ = manager()
        mgr.config["initial"] = {"mode": "new", "date": "2027-03-01", "km": 0, "completed": []}
        self.assertEqual(self.check(mgr)["outcome"], "invalid")
        mgr, _ = manager(odo=5000)
        mgr.config["initial"] = {"mode": "new", "date": "2026-12-01", "km": 9000, "completed": []}
        row = self.check(mgr)
        self.assertEqual((row["status"], row["outcome"]), ("warning", "invalid"))

    def test_unavailable_odometer(self):
        mgr, runtime = manager()
        mgr.config["initial"] = {"mode": "new", "date": "2026-12-01", "km": 9000, "completed": []}
        runtime.states["sensor.odo"] = "unavailable"
        row = self.check(mgr)
        self.assertEqual((row["status"], row["outcome"]), ("warning", "unavailable_data"))

    def test_module_missing_is_unavailable_data(self):
        row = self.health.maintenance_checks(None)[0]
        self.assertEqual((row["status"], row["outcome"]), ("warning", "unavailable_data"))

    def test_not_applicable_when_every_item_is_off(self):
        mgr, _ = manager()
        for row in mgr.rows():
            mgr.config["items"].setdefault(row["id"], {})["enabled"] = False
        row = self.check(mgr)
        self.assertEqual((row["status"], row["outcome"]), ("ok", "not_applicable"))

    def test_due_or_overdue_is_not_a_set_up_fault(self):
        mgr, _ = manager()
        mgr.config["initial"] = {"mode": "new", "date": "2024-01-01", "km": 0, "completed": []}
        self.assertEqual(self.check(mgr)["outcome"], "valid")


class MilesTests(unittest.IsolatedAsyncioTestCase):
    """A car whose odometer counts miles: the UK schedule, whole miles everywhere and no reminder twice."""

    def car(self, odo, fuel=False, store=None, today=TODAY, km=0, since="2026-12-01", mode="new", **kw):
        mgr, runtime = manager(store, fuel, odo, today=today, **kw)
        runtime.odo_unit = "mi"
        mgr.config["initial"] = {"mode": mode, "date": since, "km": km, "completed": ["general_service"]}
        return mgr, runtime

    def miles(self, km):
        return None if km is None else round(km / m.MILES)

    def test_uk_schedule(self):
        expect = {"general_service": (12000, 12), "engine_oil": (12000, 12), "engine_oil_filter": (12000, 12), "spark_plugs": (24000, 24),
                  "engine_air_filter": (24000, 24), "brake_fluid": (24000, 24), "coolant": (36000, 36), "cabin_filter": (None, 24),
                  "front_em_transmission_oil": (None, 36), "key_battery": (None, 36), "brake_pads_discs": (12000, 12)}
        rows = {r["id"]: r for r in self.car(100, fuel=True)[0].rows()}
        for ident, (miles, months) in expect.items():
            self.assertEqual((self.miles(rows[ident]["interval_km"]), rows[ident]["interval_months"]), (miles, months), ident)
        self.assertNotIn("rear_reducer_filter", rows)
        rows = {r["id"]: r for r in self.car(100, drive="awd")[0].rows()}
        for ident, months in {"rear_reducer_oil": 60, "rear_reducer_filter": 60, "front_reducer_oil_awd": 36, "key_battery": 36}.items():
            self.assertEqual((rows[ident]["interval_km"], rows[ident]["interval_months"]), (None, months), ident)
        for row in rows.values():
            self.assertNotRegex(row["note"], r"\bkm\b", row["id"])
        self.assertFalse({"key_battery", "rear_reducer_filter"} & {r["id"] for r in manager(odo=100)[0].rows()}, "a car in kilometres keeps its own list")

    def test_only_a_new_bev_waits_two_years_for_its_first_service(self):
        def interval(mgr, ident="general_service"):
            row = item_row(mgr, ident)
            return self.miles(row["interval_km"]), row["interval_months"]
        mgr, _ = self.car(100)
        self.assertEqual([interval(mgr), interval(mgr, "tyres"), interval(mgr, "ac_condenser"), interval(mgr, "coolant")],
                         [(24000, 24), (24000, 24), (None, 24), (36000, 36)])
        self.assertEqual(interval(self.car(100, mode="serviced")[0]), (12000, 12))
        self.assertEqual(interval(self.car(100, fuel=True)[0]), (12000, 12))
        mgr.records = [{"id": "r", "date": "2027-01-02", "km": 160, "items": [{"id": "general_service", "action": "serviced"}]}]
        self.assertEqual(interval(mgr), (12000, 12))
        mgr.config["items"]["general_service"] = {"km": 16093, "months": 6}
        self.assertEqual(interval(mgr), (10000, 6), "the owner's own interval always wins")

    def test_what_is_left_adds_up_in_whole_miles(self):
        for odo in (0, 1, 7, 5999, 6001, 11999, 12000, 12001, 15555):
            for base in (0, 3, 5001):
                row = item_row(self.car(odo, fuel=True, km=round(base * m.MILES))[0], "general_service")
                self.assertEqual(self.miles(row["remaining_km"]), base + 12000 - odo, (odo, base))
        states = [item_row(self.car(odo, fuel=True)[0], "general_service")["km_status"] for odo in (11399, 11400, 12000, 12001)]
        self.assertEqual(states, ["ok", "due_soon", "due", "overdue"], "the default lead is 600 miles")

    async def test_the_unit_is_remembered_while_the_car_does_not_report(self):
        store = {}
        mgr, runtime = self.car(100, store=store)
        await mgr.tick()
        again, runtime = manager(store, odo="unavailable")
        runtime.odo_unit = None
        await again.load()
        self.assertEqual((again.unit, again.view()["unit"], again.card()["unit"]), ("mi", "mi", "mi"))
        self.assertIn("key_battery", {r["id"] for r in again.rows()})
        plain, _ = manager(kept := {})
        await plain.tick()
        self.assertNotIn(("car1", m.UNIT_KEY), kept, "nothing new is stored for a car in kilometres")

    async def test_reminder_texts_are_in_miles(self):
        mgr, runtime = self.car(11500, fuel=True)
        await mgr.notify_pass()
        payload = runtime.notifications.sent[0][1]
        self.assertEqual(payload["title"], "Service in 600 mi")
        self.assertIn("500 mi", payload["message"])
        self.assertNotRegex(payload["title"] + payload["message"], r"\bkm\b")
        self.assertEqual(mgr.describe({"remaining_km": -161, "remaining_days": None}), [("{0} mi overdue", 100)])

    async def test_a_change_to_the_uk_schedule_sends_nothing_twice(self):
        store = {}
        mgr, runtime = self.car(19500, fuel=True, store=store)
        runtime.odo_unit = "km"  # the car as it was before: 500 km before the European service
        await mgr.notify_pass()
        self.assertEqual(len(runtime.notifications.sent), 1)
        runtime.odo_unit, runtime.states["sensor.odo"] = "mi", 11700
        await mgr.notify_pass()
        await mgr.notify_pass()
        self.assertEqual(len(runtime.notifications.sent), 1, "the reminder that was already sent stays sent")
        runtime.states["sensor.odo"] = 12000
        await mgr.notify_pass()
        self.assertEqual(runtime.notifications.sent[-1][1]["title"], "Service due", "the next step is still news")

    async def test_a_deadline_the_uk_schedule_moves_ahead_is_announced_again(self):
        mgr, runtime = self.car(100, since="2026-02-01")
        runtime.odo_unit = "km"
        await mgr.notify_pass()
        self.assertTrue(mgr.notified["general_service"]["fired"])
        runtime.odo_unit = "mi"
        await mgr.notify_pass()
        self.assertEqual(mgr.notified["general_service"]["fired"], [])


if __name__ == "__main__":
    unittest.main()

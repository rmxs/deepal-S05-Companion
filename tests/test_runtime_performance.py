"""Observable database-call and cache regressions, using explicit HA doubles."""
import asyncio
from copy import deepcopy
from datetime import datetime
import importlib
import types
import unittest
from unittest.mock import patch
from zoneinfo import ZoneInfo

from test_lifecycle import integration
from test_recorder_resilience import snapshot_from_db

Runtime = importlib.import_module("companion_lifecycle.runtime").VehicleRuntime


class RuntimePerformanceTests(unittest.IsolatedAsyncioTestCase):
    async def test_removed_profile_marker_preserves_cost_and_clears_on_reassignment(self):
        runtime = self.runtime(1)
        settings = self.settings  # the fake archive hands out copies of this; changes here are what the next read sees
        before = (await runtime.priced_sessions())[0]
        settings["profiles"] = []
        removed = (await runtime.priced_sessions())[0]
        self.assertTrue(removed["profile_removed"])
        self.assertEqual(removed["pricing"], before["pricing"])
        self.assertEqual(removed["assignment"], before["assignment"])
        assignment = next(iter(settings["sessions"].values()))
        assignment["profile"]["id"] = "manual"
        self.assertFalse((await runtime.priced_sessions())[0]["profile_removed"])
        assignment["profile"]["id"] = "work"
        settings["profiles"] = [deepcopy(assignment["profile"])]
        self.assertFalse((await runtime.priced_sessions())[0]["profile_removed"])

    def test_fuel_follows_the_vehicle_type_then_the_fuel_sensors(self):
        module = importlib.import_module("companion_lifecycle.runtime")
        def car(mode, present=()):
            states = {entity: types.SimpleNamespace(state="50") for entity in present}
            obj = types.SimpleNamespace(config={"powertrain": mode, "prefix": "s05"}, entities={"fuel": "sensor.s05_fuel_level"},
                                        hass=types.SimpleNamespace(states=types.SimpleNamespace(get=states.get)))
            obj.capability = lambda: Runtime.capability(obj)
            return obj
        registry = types.SimpleNamespace(async_get=lambda entity: None)
        with patch.object(module.er, "async_get", lambda hass: registry, create=True):
            self.assertFalse(Runtime.has_fuel(car("ev", ["sensor.s05_fuel_level"])))  # an explicit choice wins
            self.assertTrue(Runtime.has_fuel(car("phev")))
            self.assertTrue(Runtime.has_fuel(car("auto", ["sensor.s05_fuel_range"])))
            self.assertTrue(Runtime.has_fuel(car("auto", ["sensor.s05_fuel_level"])))
            self.assertFalse(Runtime.has_fuel(car("auto")))  # no fuel sensors: electric only
            self.assertEqual(Runtime.capacity(types.SimpleNamespace(config={"powertrain": "ev", "prefix": "s05"}, has_fuel=lambda: False)), 68.8)
            self.assertEqual(Runtime.capacity(types.SimpleNamespace(config={"powertrain": "phev", "prefix": "s05"}, has_fuel=lambda: True)), 18.4)

    async def test_snapshot_does_not_treat_restored_current_as_live_charging(self):
        runtime = self.runtime(0)
        runtime.entities = {'ac': 'sensor.ac', 'batt': 'sensor.battery'}
        restored = types.SimpleNamespace(state='16', attributes={'restored': True})
        battery = types.SimpleNamespace(state='80', attributes={})
        runtime.hass.states = types.SimpleNamespace(get=lambda key: restored if key=='sensor.ac' else battery)
        self.assertEqual(runtime.snapshot(), {'ac': None, 'batt': '80'})

    async def test_page_prices_only_the_requested_database_records(self):
        runtime = self.runtime(100)
        result = await runtime.session_page(None, 5)
        self.assertEqual(len(result["rows"]), 5)
        self.assertEqual(result["total"], 100)
        self.assertNotIn("sessions", self.calls)
        self.assertEqual(self.requests, [5])

    async def test_dashboard_returns_aggregates_and_caches_them(self):
        runtime = self.runtime(100)
        module = importlib.import_module("companion_lifecycle.runtime")
        with patch.object(module.dt_util, "as_local", lambda value: value, create=True), patch.object(module.time, "time", return_value=1700000000+100*7200):
            result = await runtime.charging_dashboard()
            before = len(self.calls)
            again = await runtime.charging_dashboard()
        self.assertEqual(result, again)
        self.assertEqual(len(self.calls), before)
        self.assertEqual(result["total"], 100)
        self.assertEqual(result["priced"], 100)
        self.assertGreater(result["cost"], 0)
        self.assertAlmostEqual(result["energy"], 100 * 9.2 / .9)
        self.assertLessEqual(len(result["chart_rows"]), 31)
        self.assertNotIn("rows", result)

    async def test_dashboard_days_are_the_local_days_of_home_assistant(self):
        """A charge belongs to the day of the Home Assistant time zone, not to the UTC day, on both sides of local midnight."""
        module = importlib.import_module("companion_lifecycle.runtime")
        athens = ZoneInfo("Europe/Athens")
        local = lambda *when: datetime(*when, tzinfo=athens).timestamp()
        async def days(starts, now):
            runtime = self.runtime(len(starts))
            for row, start in zip(self.rows, starts):
                row["s"], row["e"] = int(start * 1000), int(start * 1000) + 1800000
            with patch.object(module.dt_util, "as_local", lambda value: value.astimezone(athens), create=True), patch.object(module.time, "time", return_value=now):
                result = await runtime.charging_dashboard()
            return sorted((day["s"] / 1000, day["sessions"]) for day in result["chart_rows"])
        # 23:30 and 00:30 in Athens are the same UTC day (20:30 and 21:30 in summer) but two local days.
        self.assertEqual(await days([local(2026, 7, 9, 23, 30), local(2026, 7, 10, 0, 30)], local(2026, 7, 10, 12)),
                         [(local(2026, 7, 9), 1), (local(2026, 7, 10), 1)])
        # 01:30 and 03:30 in Athens are two UTC days (22:30 and 00:30) but one local day.
        self.assertEqual(await days([local(2026, 7, 10, 1, 30), local(2026, 7, 10, 3, 30)], local(2026, 7, 10, 12)), [(local(2026, 7, 10), 2)])
        # The 31-day window also counts from the local midnight: a day that began 31 days ago is still shown, a minute later it is not.
        edge = local(2026, 7, 10, 1, 30)
        self.assertEqual(await days([edge], local(2026, 7, 10) + 31 * 86400), [(local(2026, 7, 10), 1)])
        self.assertEqual(await days([edge], local(2026, 7, 10) + 31 * 86400 + 60), [])

    async def test_odometer_distance_joins_the_recorder_and_the_archive(self):
        """Either source alone is enough, an odometer in miles is converted, and no reading at all is unknown, never 0."""
        def car(recorder, archive, unit="km", entity="sensor.odo"):
            async def recorded(*_, units):
                if recorder is None:
                    raise RuntimeError("no recorder")
                return [(t, value, "") for t, value in recorder]

            async def read_history(load):
                if archive is None:
                    raise RuntimeError("damaged")
                return load(types.SimpleNamespace(odometer_rows=lambda vehicle, names, start, end: [(row["lu"], row["s"], "") for row in archive]))

            async def read_db(load):
                return load(types.SimpleNamespace(entity_names=lambda vehicle, name: [(name, -float("inf"), float("inf"))]))

            async def ready():
                pass
            state = types.SimpleNamespace(attributes={"unit_of_measurement": unit})
            return types.SimpleNamespace(vehicle="car", entities={"odo": entity} if entity else {}, _recorder_states=recorded,
                                         names=types.SimpleNamespace(ready=ready), hub=types.SimpleNamespace(read_history=read_history, read_db=read_db), hass=types.SimpleNamespace(states=types.SimpleNamespace(get=lambda _: state)))
        points = lambda *rows: [{"lu": t, "s": s} for t, s in rows]
        distance = lambda runtime: Runtime.odometer_distance(runtime, 100, 200)
        self.assertEqual(await distance(car([(90, "1000"), (110, "unknown")], points((150, "1030"), (190, "1080")))), 80)
        self.assertEqual(await distance(car(None, points((90, "1000"), (190, "1080")))), 80)
        self.assertEqual(await distance(car([(90, "1000"), (190, "1080")], None)), 80)
        self.assertAlmostEqual(await distance(car([(90, "1000"), (190, "1010")], [], "mi")), 16.093, places=3)
        self.assertIsNone(await distance(car(None, None)))
        self.assertIsNone(await distance(car([(90, "1000"), (190, "1080")], [], entity=None)))

    async def test_dashboard_respects_zero_entered_energy(self):
        runtime = self.runtime(0)
        async def sessions():
            return [{"s": 1700000000000, "live": False, "kwh": 9.2, "pricing": {"energy": 0, "cost": 0}}]
        runtime.priced_sessions = sessions
        module = importlib.import_module("companion_lifecycle.runtime")
        with patch.object(module.dt_util, "as_local", lambda value: value, create=True), patch.object(module.time, "time", return_value=1700000010):
            result = await runtime.charging_dashboard()
        self.assertEqual(result["chart_rows"][0]["pricing"]["energy"], 0)
        self.assertEqual(result["energy"], 0)
        self.assertEqual(result["priced"], 1)

    async def test_historical_chart_period_keeps_global_totals(self):
        """Header totals cover every completed charge; the chosen period only narrows the period figures and the chart."""
        runtime = self.runtime(100)
        module = importlib.import_module("companion_lifecycle.runtime")
        start = 1700000000
        with patch.object(module.dt_util, "as_local", lambda value: value, create=True), patch.object(module.time, "time", return_value=start+100*86400):
            result = await runtime.charging_dashboard(start, start+3*7200)
            recent = await runtime.charging_dashboard()
        self.assertEqual(result['total'],100)
        self.assertEqual(recent['total'],100)
        self.assertAlmostEqual(result['energy'],100*9.2/.9)
        self.assertEqual(result['period']['sessions'],4)
        self.assertAlmostEqual(result['period']['energy'],4*9.2/.9)
        self.assertAlmostEqual(sum(day['pricing']['energy'] for day in result['chart_rows']),4*9.2/.9)
        self.assertEqual(recent['period']['sessions'],0)  # all fixture charges are older than 31 days
        self.assertEqual(recent['chart_rows'],[])

    async def test_period_totals_separate_free_paid_and_unpriced(self):
        runtime = self.runtime(0)
        async def sessions():
            base = {"s": 1700000000000, "live": False, "kwh": 5}
            return [{**base, "pricing": {"energy": 10, "cost": 0, "free": True}}, {**base, "pricing": {"energy": 8, "cost": 4}}, {**base, "pricing": {"energy": None, "cost": None}}]
        runtime.priced_sessions = sessions
        module = importlib.import_module("companion_lifecycle.runtime")
        with patch.object(module.dt_util, "as_local", lambda value: value, create=True), patch.object(module.time, "time", return_value=1700000010):
            period = (await runtime.charging_dashboard())["period"]
        self.assertEqual((period["sessions"], period["free_sessions"], period["paid_sessions"], period["unpriced"]), (3, 1, 1, 1))
        self.assertEqual((period["energy"], period["free_energy"], period["paid_energy"], period["cost"]), (23, 10, 8, 4))

    async def test_totals_that_include_an_estimated_cost_are_marked(self):
        module = importlib.import_module("companion_lifecycle.runtime")
        for estimated in (False, True):
            runtime = self.runtime(0)
            async def sessions():
                base = {"s": 1700000000000, "live": False, "kwh": 5}
                return [{**base, "pricing": {"energy": 8, "cost": 4, "cost_estimated": estimated}}]
            runtime.priced_sessions = sessions
            with patch.object(module.dt_util, "as_local", lambda value: value, create=True), patch.object(module.time, "time", return_value=1700000010):
                result = await runtime.charging_dashboard()
            self.assertEqual((result["cost_estimated"], result["period"]["cost_estimated"], result["chart_rows"][0]["pricing"]["cost_estimated"]), (estimated,) * 3)

    async def test_dashboard_keeps_charger_and_battery_energy_apart_and_counts_free_by_flag(self):
        runtime = self.runtime(0)
        async def sessions():
            base = {"s": 1700000000000, "live": False}
            return [{**base, "kwh": 5, "pricing": {"energy": 10, "cost": 0, "free": True}},
                    {**base, "kwh": 5, "pricing": {"energy": 8, "cost": 0, "free": False}},  # a price-0 tariff is not free
                    {**base, "kwh": 6, "pricing": {"energy": None, "cost": None, "free": False}}]
        runtime.priced_sessions = sessions
        module = importlib.import_module("companion_lifecycle.runtime")
        with patch.object(module.dt_util, "as_local", lambda value: value, create=True), patch.object(module.time, "time", return_value=1700000010):
            result = await runtime.charging_dashboard()
        period, day = result["period"], result["chart_rows"][0]
        self.assertEqual((period["free_sessions"], period["paid_sessions"], period["free_energy"], period["paid_energy"]), (1, 1, 10, 8))
        self.assertEqual((period["charger_energy"], period["battery_energy"], period["energy"], period["energy_mixed"]), (18, 6, 24, True))
        self.assertEqual((day["pricing"]["charger_energy"], day["pricing"]["battery_energy"], day["pricing"]["energy_mixed"]), (18, 6, True))
        self.assertEqual(day["split"], {"free": 10, "paid": 8, "unpriced": 6})
        self.assertEqual((day["sessions"], day["unpriced_sessions"]), (3, 1), "the day carries its session and unpriced counts for the expense model")
        self.assertEqual((result["charger_energy"], result["battery_energy"], result["energy"], result["energy_mixed"]), (18, 6, 24, True))

    async def test_energy_sources_keep_basis_and_certainty_apart(self):
        """BF-22L: charger-side energy estimated from the battery is never counted as measured by the charger.
        Every session lands in exactly one class and the classes reconcile with the totals."""
        runtime = self.runtime(0)
        async def sessions():
            base = {"s": 1700000000000, "live": False}
            return [{**base, "kwh": 9, "pricing": {"energy": 10, "cost": 3, "source": "meter", "estimated": False}},      # direct charger meter, paid
                    {**base, "kwh": 4, "pricing": {"energy": 5, "cost": 0, "free": True, "source": "receipt", "estimated": False}},  # receipt, free
                    {**base, "kwh": 6, "pricing": {"energy": 7, "cost": None, "source": "power", "estimated": True}},     # charger power integral, unpriced
                    {**base, "kwh": 18, "pricing": {"energy": 20, "cost": 4, "source": "battery", "estimated": True}},   # battery gain / efficiency, paid
                    {**base, "kwh": 2, "pricing": {"energy": 2.5, "cost": None, "source": "fallback", "estimated": True}},  # sensor gap, battery estimate
                    {**base, "kwh": 6, "pricing": {"energy": None, "cost": None, "source": "unassigned", "estimated": True}},  # battery side only
                    {**base, "kwh": None, "pricing": {"energy": None, "cost": None, "source": "unassigned", "estimated": True}},  # unknown
                    {**base, "kwh": 0, "pricing": {"energy": 0, "cost": 0, "source": "receipt", "estimated": False}}]     # zero energy, entered
        runtime.priced_sessions = sessions
        module = importlib.import_module("companion_lifecycle.runtime")
        with patch.object(module.dt_util, "as_local", lambda value: value, create=True), patch.object(module.time, "time", return_value=1700000010):
            result = await runtime.charging_dashboard()
        for src in (result["energy_sources"], result["period"]["energy_sources"]):
            self.assertEqual(src["charger_measured"], {"energy": 15, "sessions": 3})
            self.assertEqual(src["charger_estimated"], {"energy": 7, "sessions": 1})
            self.assertEqual(src["battery_estimated"], {"energy": 22.5, "sessions": 2})
            self.assertEqual(src["battery_side"], {"energy": 6, "sessions": 1})
            self.assertEqual(src["unknown"], {"energy": 0, "sessions": 1})
            self.assertEqual(sum(item["sessions"] for item in src.values()), 8)
            self.assertAlmostEqual(sum(item["energy"] for item in src.values()), result["energy"])
        # the existing contract is unchanged: charger side (measured or estimated) vs battery side
        self.assertEqual((result["charger_energy"], result["battery_energy"]), (44.5, 6))
        period = result["period"]
        self.assertEqual((period["paid_sessions"], period["free_sessions"], period["unpriced"]), (3, 1, 4))
        self.assertEqual(period["battery_estimated"], 2)

    def test_energy_class_rules(self):
        pricing = importlib.import_module("companion_lifecycle.pricing")
        self.assertEqual(pricing.energy_class({"energy": 3, "source": "meter"}), ("charger_measured", 3))
        self.assertEqual(pricing.energy_class({"energy": 3, "source": "power"}), ("charger_estimated", 3))
        self.assertEqual(pricing.energy_class({"energy": 3, "source": "battery"}), ("battery_estimated", 3))
        self.assertEqual(pricing.energy_class({"energy": None}, 4), ("battery_side", 4))
        self.assertEqual(pricing.energy_class({"energy": None}, 0), ("unknown", 0))
        self.assertEqual(pricing.energy_class(None, None), ("unknown", 0))
        self.assertEqual(pricing.energy_class({"energy": float("nan"), "source": "meter"}, None), ("unknown", 0))

    async def test_pricing_free_flag_follows_the_profile_only(self):
        runtime = self.runtime(1)
        for record in self.settings["sessions"].values():
            record["profile"]["free"] = True
        free = (await runtime.priced_sessions())[0]["pricing"]
        self.assertEqual((free["cost"], free["free"]), (0, True))
        for record in self.settings["sessions"].values():
            record["profile"].update(free=False, price=0)
        runtime._summary_revision += 1
        runtime.price_cache.clear()
        zero = (await runtime.priced_sessions())[0]["pricing"]
        self.assertEqual((zero["cost"], zero["free"]), (0, False))

    async def test_concurrent_pricing_reads_wait_on_the_database_and_stay_isolated(self):
        runtime = self.runtime(3)
        gate = asyncio.Event()
        original = runtime.hub.read_db
        async def blocked(load):
            await gate.wait()
            return await original(load)
        runtime.hub.read_db = blocked
        first = asyncio.ensure_future(runtime.priced_sessions())
        second = asyncio.ensure_future(runtime.priced_sessions())
        await asyncio.sleep(0)
        self.assertFalse(first.done() or second.done())
        gate.set()
        a, b = await asyncio.gather(first, second)
        self.assertTrue(a and b)
        self.assertEqual(a, b)
        self.assertIsNot(a, b)
        self.assertIsNot(a[0], b[0])
        a[0]["pricing"]["cost"] = -1
        self.assertNotEqual(b[0]["pricing"]["cost"], -1)

    def runtime(self, count):
        self.calls = []
        self.requests = []
        rows, assignments = [], {}
        self.rows = rows  # a test may move these charges in time
        profile = {"id": "home", "name": "Home", "source": "total", "entity": "sensor.meter", "price": .25, "free": False, "efficiency": 90}
        for i in range(count):
            start = 1700000000000 + i * 7200000
            rows.append({"id": str(i), "s": start, "e": start + 3600000, "live": False, "from": 20, "to": 70, "kwh": 9.2, "capacity": 18.4})
            assignments[str(round(start / 1000))] = {"profile": deepcopy(profile), "capacity": 18.4}
        self.settings = {"profiles": [profile], "sessions": assignments}
        async def db(method, *args):
            self.calls.append(method)
            await asyncio.sleep(0)
            if method == "sessions":
                return deepcopy(rows)
            if method == "session_page":
                before, limit = args[1:3]
                page = [row for row in reversed(rows) if before is None or row["s"] < before][:limit]
                return {"rows": deepcopy(page), "total": len(rows), "has_more": len(rows)>limit, "next_before": page[-1]["s"]}
            if method == "get":
                return deepcopy(self.settings)
            if method == "pricing_inputs":
                self.requests.append(len(args[1]))
                return {key: {"readings": [], "unit": "kWh"} for key, *_ in args[1]}
            raise AssertionError(method)
        hass = types.SimpleNamespace(states=types.SimpleNamespace(get=lambda entity: None))
        hub = types.SimpleNamespace(hass=hass, db=db, read_db=snapshot_from_db(db))
        return Runtime(hub, types.SimpleNamespace(unique_id="car"))

    async def test_four_sensors_share_one_summary_query(self):
        runtime = self.runtime(100)
        results = await asyncio.gather(*(runtime.summary_values() for _ in range(4)))
        self.assertEqual(self.calls, ["sessions", "get", "pricing_inputs"])
        self.assertTrue(all(row == results[0] for row in results))
        self.assertEqual(results[0]["sessions"], 100)
        self.assertEqual(results[0]["unpriced"], 0)
        self.assertAlmostEqual(results[0]["battery_kwh"], 920)
        results[0]["sessions"] = -1
        self.assertEqual((await runtime.summary_values())["sessions"], 100)

    async def test_large_archives_keep_cache_hits_and_batch_cold_meter_reads(self):
        runtime = self.runtime(1200)
        await runtime.priced_sessions()
        self.assertEqual(len(runtime.price_cache), 1000)
        await runtime.priced_sessions()
        self.assertEqual(self.requests, [1200, 200])
        self.assertEqual(self.calls.count("pricing_inputs"), 2)
        self.assertEqual(len(runtime.price_cache), 1000)

    async def test_summary_revision_recomputes_after_cost_or_session_change(self):
        runtime = self.runtime(10)
        await runtime.summary_values()
        count = len(self.calls)
        await runtime.summary_values()
        self.assertEqual(len(self.calls), count)
        runtime._summary_revision += 1
        await runtime.summary_values()
        self.assertEqual(self.calls.count("sessions"), 2)

    async def test_concurrent_pricing_reads_do_not_repeat_cold_meter_queries(self):
        runtime = self.runtime(100)
        await asyncio.gather(runtime.priced_sessions(), runtime.priced_sessions())
        self.assertEqual(self.requests, [100])

    async def test_stopped_runtime_ignores_late_callbacks(self):
        runtime = self.runtime(0)
        runtime._stopped = True
        runtime._tick(None)
        runtime._event(types.SimpleNamespace(data={"new_state": types.SimpleNamespace(state="8", attributes={}, entity_id="sensor.ac")}))
        self.assertTrue(runtime.queue.empty())

    async def test_attribute_only_state_changes_do_not_queue_duplicate_samples(self):
        runtime = self.runtime(0)
        old = types.SimpleNamespace(state="8", attributes={"unit_of_measurement": "A"})
        new = types.SimpleNamespace(state="8", attributes={"unit_of_measurement": "A", "friendly_name": "Renamed"}, entity_id="sensor.ac")
        runtime._event(types.SimpleNamespace(data={"old_state": old, "new_state": new}))
        self.assertTrue(runtime.queue.empty())

"""Backend-owned charging prices: recovered imports, re-pricing past charges and the fuel average."""
import copy
import importlib
from pathlib import Path
import tempfile
import unittest

import test_api  # loads the Home Assistant doubles and the api module (ApiTests itself is not imported, so it does not run here)

Database = test_api.Database
refuel = importlib.import_module("companion_api_test.refuel")
DEFAULT_PROFILES = test_api.DEFAULT_PROFILES


def assigned(profile, start, **extra):
    return {"start": start * 1000, "capacity": 18.4, "profile": copy.deepcopy(profile), "energy": None, "total": None, **extra}


class RepriceDatabaseTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = Database(str(Path(self.tmp.name) / "test.sqlite"))
        self.db.initialize()
        self.db.ensure_vehicle("car", "Car", {"prefix": "s05", "battery_entity": "sensor.batt", "entities": {}})

    def tearDown(self):
        self.tmp.cleanup()

    def test_import_never_stores_a_browser_price(self):
        row = {"s": 1000000, "e": 2000000, "from": 20, "to": 80, "kwh": 11.04, "capacity": 18.4,
               "pricing": {"energy": 12.2, "cost": 3.66}, "assignment": None}
        self.assertEqual(self.db.import_sessions("car", [row]), 1)
        saved = self.db.sessions("car")[0]
        self.assertNotIn("recovered_pricing", saved)
        self.assertNotIn("recovered_assignment", saved)

    def test_reprice_refreshes_copies_from_the_date_and_keeps_typed_totals(self):
        costs = self.db.get("car", "costs")
        old = {**DEFAULT_PROFILES[0], "free": True}  # the profile was free when these charges were assigned
        costs["sessions"] = {"1700000000": assigned(old, 1700000000), "1700100000": assigned(old, 1700100000),
                             "1700200000": assigned(old, 1700200000, total=4.2), "1700300000": assigned(DEFAULT_PROFILES[1], 1700300000)}
        current = {**DEFAULT_PROFILES[0], "price": 0.3, "free": False, "default": True}
        costs["profiles"] = [current, *DEFAULT_PROFILES[1:]]
        self.db.put("car", "costs", costs)
        self.assertEqual(self.db.reprice_sessions("car", "home", 1700050000 * 1000, current), 1)
        saved = self.db.get("car", "costs")["sessions"]
        self.assertTrue(saved["1700000000"]["profile"]["free"])  # before the chosen date: unchanged
        self.assertEqual(saved["1700100000"]["profile"]["price"], 0.3)
        self.assertFalse(saved["1700100000"]["profile"]["free"])
        self.assertNotIn("default", saved["1700100000"]["profile"])  # the suggestion flag is not part of a charge's price
        self.assertEqual(saved["1700200000"]["total"], 4.2)  # a typed-in total stays as entered
        self.assertTrue(saved["1700200000"]["profile"]["free"])
        self.assertEqual(saved["1700300000"]["profile"]["id"], "work")  # another profile: untouched
        self.assertEqual(self.db.reprice_sessions("car", "home", 0, current), 1)  # from the start: the older one too

    def test_reprice_changes_only_price_and_free_and_keeps_the_measuring_sensor(self):
        costs = self.db.get("car", "costs")
        current = {**DEFAULT_PROFILES[0], "price": 0.3, "source": "total", "entity": "sensor.new_meter", "efficiency": 95}
        same_price = {**current, "entity": "sensor.old_meter", "efficiency": 80, "name": "Old name"}
        old_price = {**same_price, "price": 0.2}
        costs["profiles"] = [current, *DEFAULT_PROFILES[1:]]
        costs["sessions"] = {"1700000000": assigned(same_price, 1700000000), "1700100000": assigned(old_price, 1700100000)}
        self.db.put("car", "costs", costs)
        self.assertEqual(self.db.reprice_sessions("car", "home", 0, current), 1)  # the same count the editor confirmed
        saved = self.db.get("car", "costs")["sessions"]
        self.assertEqual(saved["1700000000"]["profile"], same_price)  # price already current: not touched at all
        self.assertEqual(saved["1700100000"]["profile"], {**old_price, "price": 0.3, "free": False})  # sensor, efficiency, name kept

    def test_reprice_refuses_a_profile_changed_elsewhere_or_unknown(self):
        costs = self.db.get("car", "costs")
        costs["sessions"] = {"1700000000": assigned(DEFAULT_PROFILES[0], 1700000000)}
        self.db.put("car", "costs", costs)
        before = self.db.get("car", "costs")
        with self.assertRaises(ValueError):
            self.db.reprice_sessions("car", "home", 0, {**DEFAULT_PROFILES[0], "price": 9})
        with self.assertRaises(ValueError):
            self.db.reprice_sessions("car", "missing", 0, {})
        self.assertEqual(self.db.get("car", "costs"), before)


class RepriceApiTests(test_api.ApiTests):
    """Only the new tests run here; the inherited ApiTests stay in test_api.py."""

    async def test_costs_reprice_prices_old_charges_with_the_current_profile(self):
        costs = self.db.get("car", "costs")
        current = next(p for p in costs["profiles"] if p["id"] == "work")
        costs["sessions"] = {"1700000000": assigned({**current, "free": False, "price": 0.5}, 1700000000)}
        self.db.put("car", "costs", costs)
        denied = await self.request("costs_reprice", {"profile_id": "work", "since": 0, "expected_profile": current}, test_api.Connection(admin=False))
        self.assertEqual(denied.errors[0][0], "unauthorized")
        for invalid in ({"profile_id": "", "since": 0, "expected_profile": current}, {"profile_id": "work", "since": -1, "expected_profile": current},
                        {"profile_id": "work", "since": 0}):
            self.assertTrue((await self.request("costs_reprice", invalid)).errors)
        result = await self.request("costs_reprice", {"profile_id": "work", "since": 0, "expected_profile": current})
        self.assertFalse(result.errors)
        self.assertEqual(result.results[0], {"updated": 1})
        self.assertTrue(self.db.get("car", "costs")["sessions"]["1700000000"]["profile"]["free"])


for name in [n for n in dir(test_api.ApiTests) if n.startswith("test_")]:
    if name not in RepriceApiTests.__dict__:
        setattr(RepriceApiTests, name, None)


class RecoveredPriceTests(unittest.TestCase):
    def test_a_stored_browser_price_is_ignored_and_the_backend_prices_the_charge(self):
        from test_runtime_performance import Runtime
        profile = {"id": "home", "name": "Home", "source": "battery", "entity": "", "price": .3, "free": False, "efficiency": 100}
        record = {"profile": profile, "capacity": 20, "energy": None, "total": None}
        row = {"id": "a", "s": 1700000000000, "e": 1700003600000, "live": False, "from": 20, "to": 70, "kwh": 10, "capacity": 20,
               "recovered_pricing": {"energy": 1, "cost": 0}, "recovered_assignment": record}
        pending, requests = Runtime._plan([row], {"profiles": [profile], "sessions": {"1700000000": record}}, {})
        self.assertEqual(len(pending), 1)  # calculated by the backend, never served from the stored copy
        self.assertNotIn("recovered_pricing", row)
        self.assertEqual(requests, [])
        calculate = importlib.import_module("companion_api_test.pricing").calculate
        self.assertAlmostEqual(calculate(row, record)["cost"], 3.0)  # 50 % of 20 kWh at 0.30


class FuelAverageTests(unittest.TestCase):
    def test_fill_to_fill_average_skips_the_first_fill_and_needs_kilometres(self):
        odo = {1000.0: 10000.0, 2000.0: 10400.0, 3000.0: 10800.0}
        rows = [{"t": 1000000, "litres": 30}, {"t": 2000000, "litres": 20}, {"t": 3000000, "litres": 24},
                {"t": 2500000, "litres": 5, "status": "dismissed"}]
        result = refuel.fuel_average(rows, lambda t: odo.get(t))
        self.assertEqual(result["l_per_100km"], 5.5)  # (20 + 24) L / 800 km
        self.assertEqual(result["count"], 3)
        self.assertIsNone(refuel.fuel_average(rows[:1], lambda t: odo.get(t)))
        self.assertIsNone(refuel.fuel_average(rows, lambda t: None))  # no odometer history
        self.assertIsNone(refuel.fuel_average(rows, lambda t: 10000.0 + t / 1000))  # 2 km: too few

    def test_storage_reads_the_archived_odometer(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Database(str(Path(tmp) / "test.sqlite"))
            db.initialize()
            db.ensure_vehicle("car", "Car", {"prefix": "s05", "battery_entity": "sensor.batt", "entities": {}})
            now = 1_800_000_000
            for t, km in ((now - 20 * 86400, 5000), (now - 10 * 86400, "unavailable"), (now - 10 * 86400 - 60, 5300), (now - 86400, 5600)):
                db.sample("car", "sensor.odo", t, km, "km")
            db.create_refuel("car", (now - 20 * 86400 + 60) * 1000, 30, None, "EUR", True, now=now)
            db.create_refuel("car", (now - 86400 + 60) * 1000, 33, None, "EUR", True, now=now)
            self.assertEqual(db.fuel_average("car", "sensor.odo", now)["l_per_100km"], 5.5)
            self.assertIsNone(db.fuel_average("car", None, now))


if __name__ == "__main__":
    unittest.main()

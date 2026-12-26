"""Per day money totals of the Energy sheet: the backend adds them up per Home Assistant calendar day (pricing.py)."""
import importlib
import pathlib
import sys
import types
import unittest
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parents[1] / "custom_components" / "deepal_companion"
package = types.ModuleType("companion_day_totals")
package.__path__ = [str(ROOT)]
sys.modules["companion_day_totals"] = package
pricing = importlib.import_module("companion_day_totals.pricing")
ATHENS = ZoneInfo("Europe/Athens")


def ms(zone, *parts):
    return datetime(*parts, tzinfo=zone).timestamp() * 1000


class DayTotalsTests(unittest.TestCase):
    def test_local_day_uses_the_home_assistant_zone(self):
        late = ms(timezone.utc, 2026, 5, 3, 22, 30)  # 01:30 on 4 May in Athens
        self.assertEqual(pricing.local_day(late, ATHENS), "2026-05-04")
        self.assertEqual(pricing.local_day(late, timezone.utc), "2026-05-03")
        for bad in (None, "x", float("nan"), True):
            self.assertIsNone(pricing.local_day(bad, ATHENS))

    def test_charge_day_totals(self):
        def row(hour, cost, estimated=False, day=4, free=None):
            return {"s": ms(ATHENS, 2026, 5, day, hour), "pricing": {"cost": cost, "cost_estimated": estimated, "free": cost == 0 if free is None else free}}
        days = pricing.charge_day_totals([
            row(9, 1.25), row(18, 0.47, True),           # paid, one estimated
            row(10, 0, day=5), row(12, 0, day=5),        # free
            row(8, None, day=6),                         # not priced
            row(8, 2.0, day=7), {"s": ms(ATHENS, 2026, 5, 7, 20)},  # one priced, one without pricing
            row(9, 0, day=8, free=False),                # a price of 0 on a paid tariff is not "free"
        ], ATHENS)
        self.assertEqual(days["2026-05-08"]["free"], False, "free only for an explicitly free profile")
        self.assertEqual(days["2026-05-04"], {"cost": 1.72, "sessions": 2, "priced": 2, "free": False, "estimated": True, "energy": None, "energy_estimated": False})
        self.assertEqual(days["2026-05-05"], {"cost": 0, "sessions": 2, "priced": 2, "free": True, "estimated": False, "energy": None, "energy_estimated": False})
        self.assertEqual(days["2026-05-06"], {"cost": None, "sessions": 1, "priced": 0, "free": False, "estimated": False, "energy": None, "energy_estimated": False},
                         "a missing price is never 0")
        self.assertEqual((days["2026-05-07"]["cost"], days["2026-05-07"]["priced"], days["2026-05-07"]["sessions"]), (2.0, 1, 2))

    def test_charge_day_charger_energy_needs_every_charge(self):
        def row(day, energy, estimated=False):
            return {"s": ms(ATHENS, 2026, 5, day, 9), "pricing": {"cost": 1, "energy": energy, "estimated": estimated}}
        days = pricing.charge_day_totals([row(4, 14.691), row(4, 2, True), row(5, 14.691), row(6, 3), row(6, None), row(7, None), row(7, 3, True)], ATHENS)
        side = {key: (day["energy"], day["energy_estimated"]) for key, day in days.items()}
        self.assertEqual(side, {"2026-05-04": (16.691, True), "2026-05-05": (14.691, False),
                                "2026-05-06": (None, False), "2026-05-07": (None, False)}, "one unknown charge hides the sum of the day")

    def test_efficiency_suggestion_comes_from_the_receipts(self):
        paid, other = {"id": "eko", "free": False}, {"id": "incharge", "free": False}
        free, manual = {"id": "work", "free": True}, {"id": "manual", "free": False}
        sessions, records = [], {}

        def add(profile, battery, energy, **extra):
            start = 1_780_000_000 + 100_000 * len(sessions)
            sessions.append({"s": start * 1000, "from": 10, "to": 10 + battery, "kwh": battery, "live": False, **extra})
            records[str(start)] = {"start": start * 1000, "capacity": 100, "profile": profile, "energy": energy, "total": None}

        def ask():
            return pricing.efficiency_suggestions({"profiles": [paid, other, free], "sessions": records}, sessions)
        add(paid, 12, 14.4)
        add(other, 15, 18)
        self.assertEqual(ask(), {}, "two receipts are not enough")
        add(paid, 4, 8)                  # below 5 kWh
        add(paid, 10, 18, gap=True)      # part of the charge was not recorded
        add(paid, 10, 18, live=True)     # not finished
        add(paid, 10, 9)                 # more in the battery than from the charger
        add(paid, 10, None)              # no receipt
        self.assertEqual(ask(), {}, "small, broken, unfinished and impossible charges do not count")
        add(manual, 8, 9)
        together = {"percent": 85, "receipts": 3, "own": False}   # 35 / 41.4
        self.assertEqual(ask(), {"eko": together, "incharge": together}, "a free profile takes nothing from paid chargers")
        add(paid, 8, 10)
        add(paid, 10, 12.5)
        self.assertEqual(ask()["eko"], {"percent": 81, "receipts": 3, "own": True}, "three receipts of its own win")  # 30 / 36.9
        self.assertEqual(ask()["incharge"]["receipts"], 5)
        self.assertEqual(pricing.efficiency_suggestions({}, []), {})

    def test_charge_day_follows_the_session_start_in_local_time(self):
        start = ms(timezone.utc, 2026, 5, 3, 22, 30)
        self.assertEqual(list(pricing.charge_day_totals([{"s": start, "pricing": {"cost": 3}}], ATHENS)), ["2026-05-04"])

    def test_refuel_day_totals(self):
        def row(day, total, currency="EUR", litres=20, hour=12):
            return {"t": ms(ATHENS, 2026, 5, day, hour), "litres": litres, "total": total, "currency": currency}
        days = pricing.refuel_day_totals([
            row(4, 30.5), row(4, 10.25, hour=18),        # two priced, same currency
            row(5, 40), row(5, None),                     # one unpriced: no total for the day
            row(6, 40), row(6, 12, currency="USD"),       # mixed currencies: no total
            row(7, 25, currency=""),                      # the listed currency fills in
            row(8, 99, litres=0),                         # no litres: not a refuelling
        ], ATHENS, "EUR")
        self.assertEqual(days, {"2026-05-04": {"total": 40.75, "currency": "EUR"}, "2026-05-07": {"total": 25, "currency": "EUR"}})

    def test_refuel_unpriced_first_still_skips_the_day(self):
        rows = [{"t": ms(ATHENS, 2026, 5, 4, 8), "litres": 10, "total": None, "currency": "EUR"},
                {"t": ms(ATHENS, 2026, 5, 4, 9), "litres": 10, "total": 20, "currency": "EUR"}]
        self.assertEqual(pricing.refuel_day_totals(rows, ATHENS, "EUR"), {})


if __name__ == "__main__":
    unittest.main()

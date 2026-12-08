"""Recorded expenses are computed in the backend (pricing.expense_summary): electricity, fuel, total, average prices and the
daily model. The frontend only formats. Reconciliation fixture, unknown-vs-zero, currencies, calendar edges, deleted records."""
import importlib
import pathlib
import sys
import types
import unittest
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parents[1] / "custom_components" / "deepal_companion"
package = types.ModuleType("companion_expenses")
package.__path__ = [str(ROOT)]
sys.modules["companion_expenses"] = package
pricing = importlib.import_module("companion_expenses.pricing")
ATHENS = ZoneInfo("Europe/Athens")


def ms(zone, *parts):
    return datetime(*parts, tzinfo=zone).timestamp() * 1000


def day_row(zone, day, cost, sessions=1, unpriced=0):
    """A dashboard chart row: one per calendar day, as runtime.charging_dashboard builds it."""
    return {"s": ms(zone, 2026, 5, day), "pricing": {"cost": cost}, "split": {"unpriced": 0}, "sessions": sessions, "unpriced_sessions": unpriced}


# Reconciliation fixture (test data only): electricity EUR 1.72, fuel EUR 50.00, combined EUR 51.72, 69.9 kWh delivered,
# 12 charging sessions (8 paid on 40 kWh, 4 free on 29.9 kWh), 25 litres in one refuelling at EUR 2.00/L.
PERIOD = {"sessions": 12, "energy": 69.9, "cost": 1.72, "unpriced": 0, "paid_sessions": 8, "paid_energy": 40.0, "free_sessions": 4, "free_energy": 29.9}
CHART = [day_row(ATHENS, 2, 0.5, 4), day_row(ATHENS, 3, 0.72, 4), day_row(ATHENS, 4, 0.5, 4)]
FUEL = [{"id": "r1", "t": ms(ATHENS, 2026, 5, 3, 12), "litres": 25, "total": 50.0, "currency": "EUR", "status": "recorded", "deleted": None}]
START, END = ms(ATHENS, 2026, 5, 1), ms(ATHENS, 2026, 5, 31, 23, 59, 59)


def summary(period=PERIOD, chart=CHART, fuel=FUEL, has_fuel=True, zone=ATHENS, currency="EUR", start=START, end=END):
    return pricing.expense_summary(period, chart, fuel, start, end, zone, currency, has_fuel)


class Reconciliation(unittest.TestCase):
    def test_the_figures_of_the_fixture(self):
        out = summary()
        self.assertEqual(out["electricity"]["cost"], 1.72)
        self.assertEqual(out["fuel"]["cost"], 50.0)
        self.assertEqual(out["total"]["amount"], 51.72)
        self.assertEqual((out["total"]["state"], out["total"]["complete"], out["total"]["mixed"]), ("priced", True, False))
        self.assertEqual((out["electricity"]["energy"], out["electricity"]["sessions"]), (69.9, 12))
        self.assertEqual((out["fuel"]["litres"], out["fuel"]["count"], out["fuel"]["average_price"]), (25.0, 1, 2.0))
        self.assertAlmostEqual(out["electricity"]["average_paid_price"], 1.72 / 40.0)

    def test_daily_amounts_add_up_to_the_totals_and_litres_never_join_kwh(self):
        out = summary()
        self.assertAlmostEqual(sum(d["elec"] for d in out["days"]), 1.72)
        self.assertAlmostEqual(sum(d["fuel"] for d in out["days"]), 50.0)
        self.assertEqual(len(out["days"]), 31)
        may3 = next(d for d in out["days"] if d["day"] == "2026-05-03")
        self.assertEqual((may3["elec"], may3["fuel"], may3["n_fuel"]), (0.72, 50.0, 1))
        self.assertNotIn(69.9 + 25, [out["total"]["amount"]])

    def test_a_battery_electric_car_has_no_fuel_and_ignores_fuel_rows(self):
        out = summary(has_fuel=False)
        self.assertIsNone(out["fuel"])
        self.assertEqual((out["total"]["amount"], out["total"]["state"]), (1.72, "priced"))
        self.assertTrue(all(d["fuel"] == 0 and d["n_fuel"] == 0 for d in out["days"]))


class Classification(unittest.TestCase):
    def test_a_day_and_the_period_carry_the_estimated_flag_of_their_charges(self):
        marked = [{**CHART[0], "pricing": {**CHART[0]["pricing"], "cost_estimated": True}}, *CHART[1:]]
        out = summary(period={**PERIOD, "cost_estimated": True}, chart=marked)
        self.assertEqual([day["estimated_elec"] for day in out["days"]].count(True), 1)
        self.assertTrue(out["electricity"]["cost_estimated"])
        exact = summary()
        self.assertEqual((exact["electricity"]["cost_estimated"], any(day["estimated_elec"] for day in exact["days"])), (False, False))
        self.assertEqual(out["total"], exact["total"], "a mark changes no amount")

    def test_an_unpriced_charge_is_unknown_never_zero(self):
        period = {**PERIOD, "sessions": 1, "paid_sessions": 0, "free_sessions": 0, "unpriced": 1, "cost": 0, "paid_energy": 0, "energy": 5}
        out = summary(period, [day_row(ATHENS, 2, 0, 1, 1)], [], True)
        self.assertEqual((out["total"]["state"], out["total"]["amount"], out["total"]["unknown"], out["total"]["complete"]), ("unknown", 0, 1, False))
        self.assertEqual(out["days"][1]["unknown_elec"], 1)
        self.assertIsNone(out["electricity"]["average_paid_price"])

    def test_partial_total_is_at_least_the_known_amount(self):
        out = summary({**PERIOD, "unpriced": 2})
        self.assertEqual((out["total"]["state"], out["total"]["amount"], out["total"]["unknown"]), ("partial", 51.72, 2))

    def test_an_unpriced_refuelling_is_unknown_and_not_in_the_average(self):
        unpriced = [{**FUEL[0], "id": "r2", "total": None, "t": ms(ATHENS, 2026, 5, 5, 9)}]
        out = summary(fuel=FUEL + unpriced)
        self.assertEqual((out["fuel"]["unpriced"], out["fuel"]["count"], out["fuel"]["average_price"], out["total"]["state"]), (1, 2, 2.0, "partial"))
        self.assertEqual(next(d for d in out["days"] if d["day"] == "2026-05-05")["unknown_fuel"], 1)

    def test_free_only_and_nothing(self):
        free = {**PERIOD, "paid_sessions": 0, "paid_energy": 0, "cost": 0, "unpriced": 0, "free_sessions": 12, "free_energy": 69.9}
        out = summary(free, [], [], True)
        self.assertEqual((out["total"]["state"], out["total"]["amount"], out["total"]["complete"]), ("free", 0, True))
        empty = summary({}, [], [], True)
        self.assertEqual((empty["total"]["state"], empty["fuel"]["count"], empty["fuel"]["cost"]), ("none", 0, None))

    def test_deleted_dismissed_and_out_of_period_refuellings_are_not_counted(self):
        extra = [{**FUEL[0], "id": "d", "deleted": 1}, {**FUEL[0], "id": "x", "status": "dismissed"},
                 {**FUEL[0], "id": "o", "t": ms(ATHENS, 2026, 6, 2)}]
        out = summary(fuel=FUEL + extra)
        self.assertEqual((out["fuel"]["count"], out["fuel"]["cost"]), (1, 50.0))

    def test_two_currencies_are_never_added(self):
        out = summary(fuel=[{**FUEL[0], "currency": "USD"}])
        self.assertEqual((out["total"]["state"], out["total"]["mixed"], out["total"]["complete"]), ("mixed", True, False))
        mixed_rows = summary(fuel=[FUEL[0], {**FUEL[0], "id": "r2", "currency": "USD"}])
        self.assertIsNone(mixed_rows["fuel"]["currency"])
        self.assertTrue(mixed_rows["total"]["mixed"])


class CalendarEdges(unittest.TestCase):
    def test_daylight_saving_day_is_one_day_of_23_hours(self):
        days = pricing.calendar_days(ms(ATHENS, 2026, 3, 28, 12), ms(ATHENS, 2026, 3, 30, 12), ATHENS)
        self.assertEqual([d for d, _ in days], ["2026-03-28", "2026-03-29", "2026-03-30"])
        self.assertEqual((days[2][1] - days[1][1]) / 3600000, 23)

    def test_leap_day_and_year_boundary(self):
        self.assertEqual([d for d, _ in pricing.calendar_days(ms(timezone.utc, 2028, 2, 28), ms(timezone.utc, 2028, 3, 1), timezone.utc)],
                         ["2028-02-28", "2028-02-29", "2028-03-01"])
        self.assertEqual([d for d, _ in pricing.calendar_days(ms(ATHENS, 2026, 12, 31, 20), ms(ATHENS, 2027, 1, 1, 3), ATHENS)], ["2026-12-31", "2027-01-01"])

    def test_the_zone_decides_the_day_of_a_late_session(self):
        late = ms(timezone.utc, 2026, 5, 3, 22, 30)  # 01:30 on 4 May in Athens
        row = {"s": late, "pricing": {"cost": 1.0}, "sessions": 1, "unpriced_sessions": 0}
        athens = summary({**PERIOD}, [row], [], True)
        utc = summary({**PERIOD}, [row], [], True, zone=timezone.utc, start=ms(timezone.utc, 2026, 5, 1), end=ms(timezone.utc, 2026, 5, 31))
        self.assertEqual([d["day"] for d in athens["days"] if d["elec"]], ["2026-05-04"])
        self.assertEqual([d["day"] for d in utc["days"] if d["elec"]], ["2026-05-03"])

    def test_an_older_dashboard_without_the_session_counts_still_flags_unpriced_days(self):
        row = {"s": ms(ATHENS, 2026, 5, 2), "pricing": {"cost": 0}, "split": {"unpriced": 4.0}}
        out = summary({**PERIOD}, [row], [], True)
        self.assertEqual(out["days"][1]["unknown_elec"], 1)


if __name__ == "__main__":
    unittest.main()

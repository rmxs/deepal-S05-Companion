"""The canonical custom date range: local calendar days, inclusive, resolved in the Home Assistant zone."""
import importlib.util
import pathlib
import unittest
from datetime import datetime
from zoneinfo import ZoneInfo

# The resolver is pure Python and needs no Home Assistant import; load the file directly so this test runs alone.
_PATH = pathlib.Path(__file__).resolve().parents[1] / "custom_components" / "deepal_companion" / "date_range.py"
_SPEC = importlib.util.spec_from_file_location("deepal_date_range", _PATH)
_MODULE = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_MODULE)
MAX_DAYS, RangeError, resolve = _MODULE.MAX_DAYS, _MODULE.RangeError, _MODULE.resolve

ATHENS = "Europe/Athens"
NOW = datetime(2026, 4, 15, 10, 30, tzinfo=ZoneInfo(ATHENS))


class DateRange(unittest.TestCase):
    def test_same_day_is_one_full_day(self):
        out = resolve("2026-04-10", "2026-04-10", ATHENS, NOW)
        self.assertEqual(out["days"], 1)
        self.assertEqual(out["end"] - out["start"], 86400)
        self.assertEqual(out["from"], "2026-04-10")
        self.assertEqual(out["to"], "2026-04-10")

    def test_multi_day_crosses_month_and_year(self):
        out = resolve("2025-12-28", "2026-01-04", ATHENS, NOW)
        self.assertEqual(out["days"], 8)
        self.assertEqual(out["start"], int(datetime(2025, 12, 28, tzinfo=ZoneInfo(ATHENS)).timestamp()))
        self.assertEqual(out["end"], int(datetime(2026, 1, 5, tzinfo=ZoneInfo(ATHENS)).timestamp()))
        # whole days in winter: no DST change between them
        self.assertEqual(out["end"] - out["start"], 8 * 86400)

    def test_ranges_with_the_spring_clock_change(self):
        # EU DST starts on the last Sunday of March: 2026-03-29 is a 23-hour day in Athens.
        for name, first, days, hours in (("that day alone", "2026-03-29", 1, 23), ("with the day before", "2026-03-28", 2, 47)):
            with self.subTest(name):
                out = resolve(first, "2026-03-29", ATHENS, NOW)
                self.assertEqual((out["days"], out["end"] - out["start"]), (days, hours * 3600))

    def test_fall_back_day_is_not_24_hours(self):
        # EU DST ends on the last Sunday of October: 2026-10-25 is a 25-hour day in Athens.
        later = datetime(2026, 11, 15, tzinfo=ZoneInfo(ATHENS))
        out = resolve("2026-10-25", "2026-10-25", ATHENS, later)
        self.assertEqual(out["end"] - out["start"], 25 * 3600)

    def test_leap_day(self):
        now = datetime(2028, 3, 5, tzinfo=ZoneInfo(ATHENS))
        out = resolve("2028-02-28", "2028-03-01", ATHENS, now)
        self.assertEqual(out["days"], 3)  # 28, 29 and 1 March
        self.assertEqual(out["end"] - out["start"], 3 * 86400)

    def test_today_is_allowed_and_tomorrow_is_not(self):
        self.assertEqual(resolve("2026-04-15", "2026-04-15", ATHENS, NOW)["days"], 1)
        with self.assertRaises(RangeError):
            resolve("2026-04-15", "2026-04-16", ATHENS, NOW)
        with self.assertRaises(RangeError):
            resolve("2026-04-20", "2026-04-21", ATHENS, NOW)

    def test_reversed_range_is_refused(self):
        with self.assertRaises(RangeError):
            resolve("2026-04-10", "2026-04-09", ATHENS, NOW)

    def test_invalid_dates_are_refused(self):
        for bad in ("", None, 20260410, "2026-02-30", "10.04.2026", "2026-4-1", "2026-04-10T00:00"):
            with self.subTest(bad=bad), self.assertRaises(RangeError):
                resolve(bad, "2026-04-10", ATHENS, NOW)
        with self.assertRaises(RangeError):
            resolve("2026-04-10", "2026-04-10", "Not/AZone", NOW)
        with self.assertRaises(RangeError):
            resolve("2026-04-10", "2026-04-10", "", NOW)

    def test_range_length_is_bounded(self):
        now = datetime(2032, 1, 1, tzinfo=ZoneInfo(ATHENS))
        with self.assertRaises(RangeError):
            resolve("2026-01-01", "2031-12-31", ATHENS, now)
        self.assertEqual(resolve("2030-01-01", "2030-01-01", ATHENS, now)["days"], 1)
        # One year of calendar days is the documented limit (the widest window every consumer serves).
        self.assertEqual(MAX_DAYS, 366)
        self.assertEqual(resolve("2029-01-01", "2029-12-31", ATHENS, now)["days"], 365)
        self.assertEqual(resolve("2029-01-01", "2030-01-01", ATHENS, now)["days"], 366)  # the widest accepted range
        with self.assertRaises(RangeError):
            resolve("2029-01-01", "2030-01-02", ATHENS, now)  # 367 days refused

    def test_summer_range_is_not_a_fixed_number_of_hours(self):
        # 1 July (EEST, +3) to 2 December (EET, +2): 154 days plus the hour the clock gave back, so a fixed
        # 24-hour step would be wrong.
        later = datetime(2026, 12, 20, tzinfo=ZoneInfo(ATHENS))
        out = resolve("2026-07-01", "2026-12-01", ATHENS, later)
        self.assertEqual(out["days"], 154)
        self.assertEqual(out["end"] - out["start"], 154 * 86400 + 3600)

    def test_widest_range_across_both_dst_changes(self):
        # The widest accepted range (366 calendar days) spans both 2026 transitions and still starts and ends
        # at local midnight: the calendar, not a fixed 24-hour step, decides the window.
        now = datetime(2027, 1, 10, tzinfo=ZoneInfo(ATHENS))
        out = resolve("2026-01-01", "2027-01-01", ATHENS, now)
        self.assertEqual(out["days"], MAX_DAYS)
        self.assertEqual(out["start"], int(datetime(2026, 1, 1, tzinfo=ZoneInfo(ATHENS)).timestamp()))
        self.assertEqual(out["end"], int(datetime(2027, 1, 2, tzinfo=ZoneInfo(ATHENS)).timestamp()))
        # Both ends are winter time, so the span is 366 whole days even though two of them are 23 and 25 hours.
        self.assertEqual(out["end"] - out["start"], 366 * 86400)
        with self.assertRaises(RangeError):
            resolve("2026-01-01", "2027-01-02", ATHENS, now)  # one day more is refused

    def test_utc_zone_and_other_offsets(self):
        out = resolve("2026-04-10", "2026-04-11", "UTC", NOW)
        self.assertEqual(out["start"], int(datetime(2026, 4, 10, tzinfo=ZoneInfo("UTC")).timestamp()))
        self.assertEqual(out["end"] - out["start"], 2 * 86400)
        # a zone east of UTC starts earlier in UTC seconds: the calendar day is what counts
        tokyo = resolve("2026-04-10", "2026-04-10", "Asia/Tokyo", NOW)
        self.assertEqual(tokyo["start"], int(datetime(2026, 4, 9, 15, tzinfo=ZoneInfo("UTC")).timestamp()))


if __name__ == "__main__":
    unittest.main()

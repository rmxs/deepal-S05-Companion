"""Trips from the archived readings: the pure rules, without Home Assistant. Every car, time and place here is invented."""
from datetime import datetime, timedelta, timezone
import importlib
from pathlib import Path
import sys
import types
import unittest
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
package = types.ModuleType("companion_trips_test")
package.__path__ = [str(ROOT / "custom_components" / "deepal_companion")]
sys.modules["companion_trips_test"] = package
trips = importlib.import_module("companion_trips_test.trips")

T0 = datetime(2026, 5, 4, 8, 0, tzinfo=timezone.utc).timestamp()
MIN = 60


def drive(start, km, kmh=45.0, odometer=1000.0, every=25):
    """Odometer readings (tenths of a kilometre) of one steady drive; the first one `every` seconds after `start`."""
    rows, t, done = [], start, 0.0
    while round(done, 1) < km:
        t += every
        done = min(km, done + kmh * every / 3600)
        rows.append((t, round(odometer + done, 1)))
    return rows


class Car:
    """Collects the readings of a synthetic car, a drive or a stop at a time."""

    def __init__(self, start=T0, odometer=1000.0, battery=80.0, fuel=None):
        self.t, self.km = start, odometer
        self.odometer, self.power = [(start - 8 * 3600, odometer)], [(start - 8 * 3600, False)]
        self.battery = [] if battery is None else [(start - 8 * 3600, battery)]
        self.fuel = [] if fuel is None else [(start - 8 * 3600, fuel)]
        self.charges, self.refuels = [], []

    def on(self):
        self.power.append((self.t, True))
        return self

    def off(self):
        self.power.append((self.t, False))
        return self

    def drive(self, km, kmh=45.0, every=25):
        rows = drive(self.t, km, kmh, self.km, every)
        self.odometer += rows
        self.t, self.km = rows[-1]
        return self

    def wait(self, seconds):
        self.t += seconds
        return self

    def level(self, value):
        self.battery.append((self.t, value))
        return self

    def tank(self, value):
        self.fuel.append((self.t, value))
        return self

    def trips(self, **options):
        return trips.derive(self.odometer, self.power, self.battery, self.fuel, self.charges, self.refuels, **options)


class TripRules(unittest.TestCase):
    def test_a_plain_trip_has_start_end_distance_time_speed_and_battery(self):
        car = Car().on().wait(40).drive(18.4, 40).level(70).wait(30).off()
        found = car.trips()
        self.assertEqual(len(found), 1)
        trip = found[0]
        self.assertEqual((trip["start"], trip["end"]), (T0, car.t), "from switching on to switching off")
        self.assertEqual((trip["km"], trip["battery_start"], trip["battery_end"], trip["battery_used"]), (18.4, 80, 70, 10))
        self.assertEqual(trip["duration"], trip["end"] - trip["start"])
        self.assertAlmostEqual(trip["avg_speed_kmh"], 18.4 / trip["duration"] * 3600, delta=.06)
        self.assertEqual((trip["running"], trip["gap"], trip["start_exact"], trip["end_exact"]), (False, False, True, True))

    def test_without_a_power_status_the_odometer_alone_gives_the_trip(self):
        car = Car().drive(9.1)
        car.power = []
        trip = car.trips()[0]
        self.assertEqual((trip["start"], trip["end"], trip["km"]), (T0 + 25, car.t, 9.1))
        self.assertTrue(trip["start_exact"])

    def test_nothing_reported_gives_no_trip(self):
        self.assertEqual(trips.derive([]), [])
        self.assertEqual(trips.derive([(T0, None), (T0 + 60, None)]), [])
        self.assertEqual(trips.derive([(T0, 1000.0)]), [])
        self.assertEqual(trips.totals([]), {"trips": 0, "km": 0})

    def test_moves_below_half_a_kilometre_are_ignored(self):
        self.assertEqual(Car().on().drive(.4, 10).off().trips(), [])
        self.assertEqual([trip["km"] for trip in Car().on().drive(.5, 10).off().trips()], [.5], "half a kilometre counts")

    def test_short_stops_are_part_of_the_trip(self):
        lights = Car().on().drive(3).wait(90).drive(3).wait(4 * MIN).drive(3).off().trips()
        self.assertEqual([trip["km"] for trip in lights], [9.0])
        errand = Car().on().drive(3).off().wait(9 * MIN).on().drive(3).off().trips()
        self.assertEqual([trip["km"] for trip in errand], [6.0], "up to ten minutes with the car off are still one trip")
        jam = Car().on().drive(3).wait(15 * MIN).drive(3).off().trips()
        self.assertEqual([trip["km"] for trip in jam], [6.0], "up to twenty minutes while the car stays on")
        self.assertFalse(jam[0]["gap"], "a standing car is not a missing reading")

    def test_longer_stops_end_the_trip(self):
        parked = Car().on().drive(3).off().wait(12 * MIN).on().drive(4).off().trips()
        self.assertEqual([trip["km"] for trip in parked], [3.0, 4.0])
        waiting = Car().on().drive(3).wait(25 * MIN).drive(4).off().trips()
        self.assertEqual([trip["km"] for trip in waiting], [3.0, 4.0], "more than twenty minutes, even with the car on")
        silent = Car().drive(3).wait(12 * MIN).drive(4)
        silent.power = [(T0 - 60, None)]
        self.assertEqual(len(silent.trips()), 2, "an unknown power status never holds a trip together")

    def test_a_long_wait_with_the_car_on_is_not_driving_time(self):
        trip = Car().on().wait(30 * MIN).drive(5).off().trips()[0]
        self.assertEqual(trip["start"], T0 + 30 * MIN + 25)

    def test_a_charge_ends_the_trip_however_short_the_stop(self):
        car = Car().on().drive(5)
        plugged = car.t + 20
        car.wait(4 * MIN).drive(6).off()
        car.charges = [(plugged, plugged + 3 * MIN)]
        self.assertEqual([trip["km"] for trip in car.trips()], [5.0, 6.0])

    def test_the_last_metres_reported_after_plugging_in_belong_to_the_trip_before(self):
        car = Car().on().drive(5)
        plugged = car.t + 10
        car.odometer.append((plugged + 20, car.km + .1))
        car.t, car.km = plugged + 60 * MIN, car.km + .1
        car.charges = [(plugged, car.t - 60)]
        car.drive(6).off()
        self.assertEqual([trip["km"] for trip in car.trips()], [5.1, 6.0])

    def test_a_refuelling_ends_the_trip_at_its_stop(self):
        car = Car(fuel=10.0).on().drive(8).wait(4 * MIN + 30)
        car.refuels = [car.t + 40]  # the level rises when the car reports again
        car.drive(.1).tank(45.0).drive(20).off()
        found = car.trips(has_fuel=True)
        self.assertEqual([trip["km"] for trip in found], [8.0, 20.1])
        car.refuels = [car.t - 5 * MIN]  # nowhere near a stop: it cannot be placed
        self.assertEqual(len(car.trips(has_fuel=True)), 1)

    def test_a_trip_over_midnight_belongs_to_the_day_it_started(self):
        zone = ZoneInfo("Europe/Athens")
        late = datetime(2026, 5, 4, 23, 50, tzinfo=zone).timestamp()
        found = Car(start=late).on().drive(20, 60).off().trips()
        self.assertEqual(len(found), 1)
        self.assertGreater(found[0]["end"], late + 10 * MIN)
        self.assertEqual(trips.day_totals(found, zone), {"2026-05-04": {"trips": 1, "km": 20.0}})
        self.assertEqual(trips.day_totals(found, timezone.utc), {"2026-05-04": {"trips": 1, "km": 20.0}})

    def test_day_totals_follow_the_time_zone(self):
        early = Car(start=datetime(2026, 5, 4, 22, 30, tzinfo=timezone.utc).timestamp()).on().drive(4).off().trips()
        self.assertEqual(list(trips.day_totals(early, ZoneInfo("Europe/Athens"))), ["2026-05-05"])
        self.assertEqual(list(trips.day_totals(early, timezone.utc)), ["2026-05-04"])

    def test_a_running_trip_has_no_end_yet(self):
        car = Car().on().drive(6).level(76)
        trip = car.trips(now=car.t + 30)[0]
        self.assertEqual((trip["running"], trip["end"], trip["end_exact"], trip["duration"], trip["avg_speed_kmh"]), (True, None, None, None, None))
        self.assertEqual((trip["km"], trip["battery_end"]), (6.0, 76))
        self.assertTrue(car.trips(now=car.t + 15 * MIN)[0]["running"], "standing in traffic with the car on")
        self.assertFalse(car.trips(now=car.t + 25 * MIN)[0]["running"])
        car.wait(20).off()
        self.assertFalse(car.trips(now=car.t + 5)[0]["running"], "switched off: arrived")
        plugged = Car().on().drive(6)
        plugged.charges = [(plugged.t + 30, plugged.t + 90)]
        self.assertFalse(plugged.trips(now=plugged.t + 90)[0]["running"])

    def test_the_id_stays_the_same_while_the_trip_goes_on(self):
        car = Car().on().drive(2)
        before = car.trips(now=car.t)[0]["id"]
        car.drive(5).off()
        self.assertEqual(car.trips()[0]["id"], before)

    def test_a_stretch_without_readings_is_marked(self):
        car = Car().on().drive(5)
        car.t, car.km = car.t + 12 * MIN, car.km + 9
        car.odometer.append((car.t, car.km))
        car.drive(5).off()
        found = car.trips()
        self.assertEqual([(trip["km"], trip["gap"]) for trip in found], [(19.0, True)])
        self.assertIsNone(found[0]["kwh_per_100km"], "no average over a stretch nobody saw")

    def test_a_drive_first_seen_far_from_home_has_no_known_start(self):
        car = Car()
        car.power = []
        car.t, car.km = T0 + 3 * 3600, car.km + 30
        car.odometer.append((car.t, car.km))
        car.drive(4)
        trip = car.trips()[0]
        self.assertEqual((trip["km"], trip["gap"], trip["start_exact"], trip["duration"], trip["avg_speed_kmh"]), (34.0, True, False, None, None))
        self.assertEqual(trip["start"], T0 + 3 * 3600, "the first reading that shows the drive")

    def test_a_car_read_every_five_minutes_still_gives_whole_trips(self):
        car = Car().drive(20, 60, every=300)
        car.power = [(T0 - 60, False), (T0 + 300, True), (car.t + 300, False)]
        trip = car.trips()[0]
        self.assertEqual((trip["km"], trip["gap"], trip["start_exact"]), (20.0, False, False))
        self.assertIsNone(trip["duration"], "the first minutes were driven before the first reading")
        self.assertEqual(trip["end"], car.t + 300)

    def test_a_slower_data_update_rate_does_not_cut_trips(self):
        car = Car().drive(3, 18, every=600)
        car.power = []
        self.assertEqual([trip["km"] for trip in car.trips(spacing=600)], [3.0])

    def test_an_odometer_error_is_never_distance(self):
        car = Car().on().drive(5)
        car.odometer += [(car.t + 5, 99999.0)]
        car.wait(5).drive(5)
        car.odometer += [(car.t + 5, 0.0), (car.t + 7, 0.0)]
        car.wait(10).drive(5).off()
        found = car.trips()
        self.assertEqual([(trip["km"], trip["gap"]) for trip in found], [(15.0, False)])

    def test_an_odometer_that_starts_again_keeps_both_sides(self):
        car = Car(odometer=42000.0).on().drive(5)
        car.km = 3.0
        car.drive(5).off()
        found = car.trips()
        self.assertEqual(len(found), 1)
        self.assertTrue(found[0]["gap"], "something is missing around the restart")
        self.assertGreater(found[0]["km"], 9)
        self.assertLessEqual(found[0]["km"], 10)

    def test_unavailable_readings_do_not_split_or_invent_anything(self):
        car = Car().on().drive(5)
        car.odometer += [(car.t + 1, None)]
        car.battery += [(T0 + 5 * MIN, None)]
        car.wait(30).drive(5).off()
        trip = car.trips()[0]
        self.assertEqual(trip["km"], 10.0)
        self.assertEqual((trip["battery_start"], trip["battery_end"], trip["battery_used"]), (80, None, None))

    def test_unknown_battery_is_none_and_never_zero(self):
        trip = Car(battery=None).on().drive(12).off().trips(capacity=60, has_fuel=False)[0]
        for key in ("battery_start", "battery_end", "battery_used", "fuel_used", "kwh_per_100km", "l_per_100km"):
            self.assertIsNone(trip[key], key)

    def test_a_battery_that_wakes_up_with_the_car_is_read_once_it_answers(self):
        car = Car(battery=None)
        car.battery = [(T0 - 3600, 82), (T0 - 1800, None)]
        car.on()
        car.battery.append((T0 + 40, 81))
        car.drive(10).level(76).off()
        self.assertEqual([(trip["battery_start"], trip["battery_end"]) for trip in car.trips()], [(81, 76)])


class RepeatedReadings(unittest.TestCase):
    """The archive also holds readings that repeat the same kilometres (a restart, a car that reports while it is parked).
    A stop is measured from the last movement, never from the last repeated reading."""

    @staticmethod
    def stop(minutes, every, power_off=False, **options):
        car = Car().on().drive(5)
        arrived = car.t
        if power_off:
            car.off()
        for i in range(every, minutes, every):
            car.odometer.append((arrived + i * MIN, car.km))
        car.t = arrived + minutes * MIN
        if power_off:
            car.on()
        return car, arrived

    def test_the_stop_found_in_a_real_archive_gives_two_trips(self):
        def rise(first, last, low, high):
            count = round((high - low) * 10)
            return [((first + (last - first) * i / count) * MIN, 1000 + low + i / 10) for i in range(1, count + 1)]
        odometer = [(-60 * MIN, 1000.0), (3 * MIN, 1000.0), *rise(3, 10, 0, 1.4), *((m * MIN, 1001.4) for m in (26, 38, 55, 60)), (65 * MIN, 1001.5), *rise(65, 70, 1.5, 2.8)]
        power = [(0, True), *((m * MIN, False) for m in (10, 26, 38, 55, 60)), (63 * MIN, True), (71 * MIN, False)]
        found = trips.derive(odometer, power)
        self.assertEqual([(trip["km"], trip["start"], trip["end"]) for trip in found], [(1.4, 0, 10 * MIN), (1.4, 63 * MIN, 71 * MIN)])

    def test_repeated_readings_during_a_stop_change_nothing(self):
        for minutes, off, expected in ((4, True, 1), (9, True, 1), (12, True, 2), (30, True, 2), (12, False, 1), (30, False, 2)):
            for every in (1, 3, 60):  # 60: no repeated reading at all
                car, _ = self.stop(minutes, every, off)
                found = car.drive(6).off().trips()
                self.assertEqual((len(found), round(sum(trip["km"] for trip in found), 1)), (expected, 11.0), (minutes, off, every))

    def test_a_car_that_reports_every_few_minutes_while_parked(self):
        car, arrived = self.stop(9 * 60, 3, True)
        found = car.drive(6).off().trips()
        self.assertEqual([trip["km"] for trip in found], [5.0, 6.0])
        self.assertEqual((found[0]["end"], found[1]["start"]), (round(arrived), round(arrived + 9 * 3600)))
        self.assertFalse(found[1]["gap"])
        self.assertFalse(car.trips(now=car.t + 60)[1]["running"])

    def test_a_reading_between_switching_on_and_the_first_metres_keeps_the_start(self):
        car = Car().on()
        car.odometer.append((T0 + 60, car.km))
        self.assertEqual(car.wait(80).drive(5).off().trips()[0]["start"], T0)

    def test_a_refuelling_stop_with_repeated_readings(self):
        car, arrived = self.stop(4, 1)
        car.refuels = [arrived + 2 * MIN]
        self.assertEqual([trip["km"] for trip in car.drive(6).off().trips()], [5.0, 6.0])

    def test_a_charge_between_repeated_readings(self):
        car, arrived = self.stop(4, 1)
        car.charges = [(arrived + 70, arrived + 110)]
        self.assertEqual([trip["km"] for trip in car.drive(6).off().trips()], [5.0, 6.0])

    def test_kilometres_that_arrive_just_after_an_old_repeated_reading_are_kept(self):
        car, arrived = self.stop(180, 179, True)  # the old value once more, then the car answers: it had driven on
        car.power = car.power[:-1]
        car.km += 30
        car.odometer.append((car.t, car.km))
        car.drive(6)
        found = car.trips()
        self.assertEqual([(trip["km"], trip["gap"], trip["start_exact"]) for trip in found], [(5.0, False, True), (36.0, True, False)])

    def test_one_reading_far_too_high_after_a_long_stop_is_dropped(self):
        car, arrived = self.stop(180, 60, True)
        car.odometer.append((car.t - 5, car.km + 400))
        self.assertEqual([(trip["km"], trip["gap"]) for trip in car.drive(6).off().trips()], [(5.0, False), (6.0, False)])


class UseRules(unittest.TestCase):
    def test_an_electric_car_has_no_petrol(self):
        trip = Car(battery=80, fuel=20).on().drive(40).level(68).off().trips(capacity=60, has_fuel=False)[0]
        self.assertIsNone(trip["fuel_used"])
        self.assertEqual(trip["kwh_per_100km"], round(12 / 100 * 60 / 40 * 100, 1))

    def test_a_hybrid_on_battery_burnt_nothing_and_a_mixed_trip_has_both_averages(self):
        battery = Car(battery=80, fuel=30).on().drive(20).level(60).off().trips(capacity=18.4, has_fuel=True)[0]
        self.assertEqual((battery["fuel_used"], battery["kwh_per_100km"], battery["l_per_100km"]), (0, 18.4, None))
        mixed = Car(battery=80, fuel=30).on().drive(34).level(56).tank(28).off().trips(capacity=18.4, has_fuel=True)[0]
        self.assertEqual((mixed["fuel_used"], mixed["battery_used"]), (2, 24))
        self.assertEqual((mixed["kwh_per_100km"], mixed["l_per_100km"]), (13.0, 5.9), "each source over all kilometres of the trip")
        petrol = Car(battery=20, fuel=30).on().drive(50, 80).level(19).tank(27).off().trips(capacity=18.4, has_fuel=True)[0]
        self.assertEqual((petrol["l_per_100km"], petrol["kwh_per_100km"]), (6.0, None))

    def test_petrol_stays_unknown_when_it_cannot_be_told(self):
        missing = Car(battery=80).on().drive(20).level(60).off().trips(capacity=18.4, has_fuel=True)[0]
        self.assertIsNone(missing["fuel_used"])
        self.assertIsNone(missing["kwh_per_100km"], "an unknown petrol use is not an electric trip")
        filled = Car(battery=80, fuel=10).on().drive(5).tank(40).drive(5).off().trips(has_fuel=True)[0]
        self.assertIsNone(filled["fuel_used"], "the tank rose during the trip")
        slope = Car(battery=80, fuel=30).on().drive(5).tank(31).off().trips(has_fuel=True)[0]
        self.assertEqual(slope["fuel_used"], 0, "a small rise is the slope the car stands on")
        hole = Car(battery=80, fuel=30).on().drive(5).tank(29).tank(0).wait(10).off().trips(has_fuel=True)[0]
        self.assertEqual(hole["fuel_used"], 1, "a sensor that drops to zero did not burn the tank")

    def test_a_short_or_coarse_trip_has_no_average(self):
        self.assertIsNone(Car().on().drive(4).level(74).off().trips(capacity=60)[0]["kwh_per_100km"])
        self.assertIsNone(Car().on().drive(10).level(77).off().trips(capacity=60)[0]["kwh_per_100km"])

    def test_a_battery_that_rose_on_the_way_is_shown_as_it_is(self):
        trip = Car(battery=20, fuel=30).on().drive(40).level(26).tank(26).off().trips(capacity=18.4, has_fuel=True)[0]
        self.assertEqual((trip["battery_used"], trip["kwh_per_100km"], trip["l_per_100km"]), (-6, None, 10.0), "the petrol was burnt all the same")


class ReadingTests(unittest.TestCase):
    def test_states_become_values_or_none(self):
        self.assertEqual(trips.kilometres("12345.6", "km"), 12345.6)
        self.assertAlmostEqual(trips.kilometres("100", "mi"), 160.9344)
        for state in ("unavailable", "unknown", "", None, "nan", "-5"):
            self.assertIsNone(trips.kilometres(state), state)
        self.assertEqual([trips.switched(s) for s in ("on", "off", "sleep", "unavailable", "unknown", None)], [True, False, False, None, None, None])
        self.assertEqual([trips.percent(s) for s in ("55", "0", "101", "-1", "unavailable")], [55, 0, None, None, None])


if __name__ == "__main__":
    unittest.main()

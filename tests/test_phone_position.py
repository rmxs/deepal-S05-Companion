"""The car's position from the phone inside it: only while in the car, never following the person. All places are invented."""
import importlib
import types
import unittest
from datetime import datetime, timezone

import test_api as harness  # noqa: F401 - the Home Assistant doubles and the package under test

module = importlib.import_module("companion_api_test.phone_position")

CAR, SENSOR, PHONE, ODO, POWER = "device_tracker.car", "sensor.phone_audio", "device_tracker.phone", "sensor.car_odometer", "sensor.car_power"
NOW = 1_800_000_000.0


def state(value, age=0, **attributes):
    return types.SimpleNamespace(state=value, attributes=attributes, last_updated=datetime.fromtimestamp(NOW - age, timezone.utc))


def at(lat, age=0, **extra):
    return state("not_home", age, latitude=lat, longitude=20.0, gps_accuracy=20, source_type="gps", **extra)


class PhonePositionTests(unittest.TestCase):
    def setUp(self):
        self.states = {CAR: state("unknown"), SENSOR: state("Built-in Speaker"), PHONE: at(10.0)}
        self.phone = module.PhonePosition(types.SimpleNamespace(hass=types.SimpleNamespace(states=self.states)))
        self.phone._followed = (CAR, SENSOR, "CarPlay", PHONE, ODO, POWER)
        self.change(ODO, state("100.0"))
        self.change(ODO, state("100.1"))

    def change(self, entity, new, seconds=0):
        self.states[entity] = new
        self.phone.handle(entity, new, now=NOW + seconds)

    def latitude(self):
        return self.phone.spot and self.phone.spot["latitude"]

    def test_the_phone_counts_only_in_the_car_and_the_marker_stays(self):
        self.change(PHONE, at(11.0))
        self.assertIsNone(self.phone.spot)  # not in the car: the person is not followed
        self.change(SENSOR, state("CarPlay"))
        self.assertEqual(self.latitude(), 11.0)
        self.change(PHONE, at(12.0), 60)
        self.change(SENSOR, state("Built-in Speaker"), 120)
        self.change(PHONE, at(13.0), 122)  # the fix that arrives just after leaving: the parking spot
        self.change(PHONE, at(14.0), 125)
        self.assertEqual((self.latitude(), self.phone.spot["from"]), (13.0, "phone"))

    def test_another_car_with_the_same_value_moves_nothing(self):
        later = module.GAP + 1  # this car last moved long ago
        self.change(SENSOR, state("CarPlay"), later)
        self.change(PHONE, at(11.0), later + 1)
        self.change(SENSOR, state("Built-in Speaker"), later + 2)
        self.change(PHONE, at(12.0, age=-later), later + 3)
        self.assertIsNone(self.phone.spot)
        self.change(SENSOR, state("CarPlay"), later + 10)
        self.change(ODO, state("100.2"), later + 60)  # now it is this car that drives
        self.assertEqual(self.latitude(), 12.0)

    def test_a_phone_that_keeps_saying_carplay_is_not_followed_after_the_drive(self):
        self.change(POWER, state("on"))
        self.change(SENSOR, state("CarPlay"))
        self.change(PHONE, at(11.0), 10)
        self.change(POWER, state("off"), 20)
        self.change(ODO, state("100.2"), 21)  # the last metres, reported just after switching off
        self.change(PHONE, at(12.0), 25)  # the parking spot
        for minute in (1, 10, 180):
            self.change(PHONE, at(13.0 + minute, age=-60 * minute), 25 + 60 * minute)
        self.assertEqual(self.latitude(), 12.0)
        self.change(POWER, state("on"), 20000)
        self.change(ODO, state("100.4"), 20060)
        self.change(PHONE, at(14.0, age=-20061), 20061)
        self.assertEqual(self.latitude(), 14.0, "the next drive counts again")

    def test_without_a_power_status_the_marker_stops_with_the_odometer(self):
        self.change(SENSOR, state("CarPlay"))
        self.change(PHONE, at(11.0), module.GAP - 1)
        self.change(PHONE, at(12.0), module.GAP + 1)
        self.assertEqual(self.latitude(), 11.0)

    def test_another_car_right_after_parking_moves_nothing(self):
        self.change(POWER, state("on"))
        self.change(SENSOR, state("CarPlay"))
        self.change(POWER, state("off"), 10)
        self.change(SENSOR, state("Built-in Speaker"), 12)
        self.change(PHONE, at(11.0), 14)
        self.change(SENSOR, state("CarPlay"), 60)
        self.change(PHONE, at(12.0, age=-70), 70)
        self.assertEqual(self.latitude(), 11.0)

    def test_another_car_right_after_parking_moves_nothing_without_a_power_status(self):
        self.change(SENSOR, state("CarPlay"))
        self.change(SENSOR, state("Built-in Speaker"), 12)
        self.change(PHONE, at(11.0), 14)
        self.change(PHONE, at(11.5, age=-60), 60)
        self.change(SENSOR, state("CarPlay"), 90)
        self.change(PHONE, at(12.0, age=-100), 100)
        self.assertEqual(self.latitude(), 11.0)

    def test_the_start_of_a_drive_is_kept_when_carplay_is_reported_late(self):
        seen = []
        self.phone._write = lambda: seen.append((self.phone.spot["latitude"], self.phone.spot["at"] - NOW))
        self.change(POWER, state("on"), 1000)
        self.change(PHONE, at(1.0, age=-1000), 1000)  # long before the first metres
        self.change(PHONE, at(2.0, age=-1190), 1190)
        self.change(ODO, state("100.3"), 1200)
        self.change(PHONE, at(3.0, age=-1300), 1300)
        self.assertEqual(seen, [], "nothing is shown before the phone says that it is in the car")
        self.change(SENSOR, state("CarPlay"), 1470)
        self.assertEqual(seen, [(2.0, 1190), (3.0, 1300)])
        self.change(POWER, state("off"), 1500)
        self.assertFalse(self.phone.early)

    def test_a_corrected_odometer_is_not_a_drive(self):
        later = module.GAP + 1
        self.change(SENSOR, state("CarPlay"), later)
        for seconds, reading in enumerate((state("90.0"), state("100.1"), state("62.3", unit_of_measurement="mi"), state("100.4", unit_of_measurement="km"), state("99999"))):
            self.change(ODO, reading, later + seconds)
        self.assertIsNone(self.phone.spot)

    def test_a_restart_keeps_the_age_of_the_position(self):
        self.change(SENSOR, state("CarPlay"))
        kept = {"latitude": 10.0, "longitude": 20.0, **self.phone.attributes()}
        self.assertEqual(kept["last_seen"], datetime.fromtimestamp(NOW, timezone.utc).isoformat())
        again = module.PhonePosition(None)
        self.assertEqual(again.attributes(), {})
        again.restore(kept)
        self.assertEqual(again.attributes(), self.phone.attributes())

    def test_an_android_phone_is_told_by_a_listed_bluetooth_device(self):
        name = "AA:BB:CC:00:11:22 (My Car)"
        self.assertTrue(module.in_car(state("2", connected_paired_devices=["11:22 (Watch)", name]), "my car"))
        self.assertFalse(module.in_car(state("1", connected_paired_devices=["11:22 (Watch)"]), "my car"))
        self.assertFalse(module.in_car(state("0", paired_devices=[name]), "my car"), "paired is not connected")
        self.assertTrue(module.in_car(state("CarPlay, Bluetooth HFP"), "CarPlay"))
        self.assertTrue(module.in_car(state("on"), "on"))

    def test_an_unavailable_sensor_and_a_late_fix_move_nothing(self):
        self.change(SENSOR, state("CarPlay"))
        self.change(SENSOR, state("unavailable"), 10)
        self.change(PHONE, at(11.0), 11)
        self.assertEqual(self.latitude(), 10.0)
        self.change(SENSOR, state("carplay"), 20)  # the value is compared without case
        self.change(SENSOR, state("Built-in Speaker"), 30)
        self.change(PHONE, at(12.0), 30 + module.EXIT_GRACE + 1)
        self.assertEqual(self.latitude(), 11.0)

    def test_the_car_wins_while_it_gives_a_place(self):
        self.change(CAR, at(50.0))
        self.change(SENSOR, state("CarPlay"))
        self.change(PHONE, at(11.0))
        self.assertEqual((self.latitude(), self.phone.spot["from"]), (50.0, "car"))
        self.change(CAR, state("unknown"))
        self.assertEqual(self.latitude(), 50.0)
        self.change(PHONE, at(12.0))
        self.assertEqual(self.latitude(), 12.0)

    def test_settings_restart_and_bad_readings(self):
        full = {"phone_car_sensor": SENSOR, "phone_car_value": "CarPlay", "phone_tracker": PHONE}
        self.assertEqual(module.chosen(full), (SENSOR, "CarPlay", PHONE))
        for key, value in (("phone_car_value", ""), ("phone_tracker", "sensor.geocoded"), ("phone_car_sensor", "person.x")):
            self.assertIsNone(module.chosen({**full, key: value}))
        self.phone.restore({"latitude": 9.0, "longitude": 20.0, "position_from": "phone"})
        self.assertEqual(self.latitude(), 9.0)
        self.states[PHONE] = state("unknown")
        self.change(SENSOR, state("CarPlay"))
        self.change(PHONE, state("not_home", latitude=11.0, longitude=20.0, gps_accuracy=5000, source_type="gps"))
        self.assertEqual(self.latitude(), 9.0)


if __name__ == "__main__":
    unittest.main()

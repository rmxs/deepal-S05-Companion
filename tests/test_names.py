"""Saved data across a rename: the names of a sensor, the distance of a period and every reader of the archive (names.py,
odometer.py). Every car, meter and time here is invented; the recorder and its statistics are doubles."""
import asyncio
from datetime import datetime, timezone
import importlib
import json
import sqlite3
import time
import types
import unittest
from unittest.mock import patch

import ha_fixtures
import test_lifecycle as lifecycle
import test_trips_backend as backend
from test_trips_backend import ATHENS, BATT, FUEL, ODO, POW, Registry, state

odometer = importlib.import_module("companion_api_test.odometer")
names = backend.names
VehicleRuntime = importlib.import_module("companion_lifecycle.runtime").VehicleRuntime
NEW, NEWER = "sensor.km_total", "sensor.kilometerstand"
HOUR, DAY = 3600, 86400


class Recorder:
    """Home Assistant's recorder: states and hourly statistics by entity id, as the integration reads them."""

    def __init__(self):
        self.states, self.statistics, self.units, self.calls = {}, {}, {}, []

    def install(self):
        def states(hass, start, end, ids, **kwargs):
            start, end, out = start.timestamp(), end.timestamp(), {}
            for name in ids:
                rows = sorted(self.states.get(name, []))
                before = [row for row in rows if row[0] <= start][-1:]
                out[name] = [types.SimpleNamespace(last_changed=datetime.fromtimestamp(t, timezone.utc), state=str(value), attributes={"unit_of_measurement": unit})
                             for t, value, unit in before + [row for row in rows if start < row[0] <= end]]
            return out

        def during(hass, start, end, ids, period, units, kinds):
            self.calls.append((sorted(ids), start.timestamp(), end.timestamp()))
            assert (period, units, kinds) == ("hour", {"distance": "km"}, {"state"})
            factor = {name: 1.609344 if self.units.get(name) == "mi" else 1 for name in ids}
            return {name: [{"start": t, "end": t + HOUR, "state": value * factor[name]} for t, value in sorted(self.statistics.get(name, []))
                           if start.timestamp() <= t < end.timestamp()] for name in ids if self.statistics.get(name)}

        async def job(fn, *args):
            return await asyncio.to_thread(fn, *args)
        ha_fixtures.stub("homeassistant.components.recorder", get_instance=lambda hass: types.SimpleNamespace(async_add_executor_job=job),
                         history=types.SimpleNamespace(get_significant_states=states))
        ha_fixtures.stub("homeassistant.components.recorder.statistics", statistics_during_period=during,
                         get_metadata=lambda hass, statistic_ids: {name: (1, {"unit_of_measurement": self.units.get(name, "km")})
                                                                   for name in statistic_ids if name in self.statistics})
        ha_fixtures.stub("homeassistant.util.dt", utc_from_timestamp=lambda t: datetime.fromtimestamp(t, timezone.utc))

    def hours(self, name, start, end, km, unit="km"):
        """Hourly rows of [start, end): `km(t)` is the odometer, each row holds the value at the end of its hour."""
        self.units[name] = unit
        rows, t = self.statistics.setdefault(name, []), start // HOUR * HOUR
        while t < end:
            rows.append((t, km(t + HOUR)))
            t += HOUR


class Car(backend.Backend):
    async def asyncSetUp(self):
        await super().asyncSetUp()
        self.recorder = Recorder()
        self.recorder.install()
        self.registry = self.hass.registry = Registry(*(Registry.entry(entity, key) for entity, key in (
            (ODO, "total_odometer"), (POW, "power_status"), (BATT, "battery_level"), (FUEL, "fuel_volume"))))
        self.states[ODO] = state(1, unit_of_measurement="km")
        self.runtime._recorder_states = types.MethodType(VehicleRuntime._recorder_states, self.runtime)
        self.start = self.day(0, date=(2026, 5, 1))

    def km(self, t):
        """One kilometre an hour, from 1000 km on 1 May."""
        return 1000 + round((t - self.start) / HOUR, 3)

    def archive(self, name, first, last, unit="km", factor=1):
        """A reading at every hour of [first, last)."""
        times = [self.start + h * HOUR for h in range(first, last)]
        self.store(name, [(t, round(self.km(t) / factor, 5)) for t in times], unit)

    def rename(self, old, new, role="odo"):
        self.registry.rename(old, new)
        self.states[new] = self.states.pop(old)
        self.runtime.entities[role] = new

    async def sync(self, hours=0):
        return await self.runtime.names.sync((), self.start + hours * HOUR)

    async def distance(self, first, last):
        return await odometer.distance(self.runtime, self.start + first * HOUR, self.start + last * HOUR)

    def named(self, entity, **kwargs):
        return [name for name, _, _ in self.db.entity_names("car", entity, **kwargs)]


class LookupTests(Car):
    async def test_every_rename_is_kept_also_one_made_while_companion_was_not_running(self):
        await self.sync()
        self.rename(ODO, NEW)
        self.assertEqual(await self.sync(48), {ODO: NEW})
        self.assertEqual(await self.sync(49), {}, "noted once")
        self.rename(NEW, NEWER)
        self.runtime.names = names.EntityNames(self.runtime)  # a restart
        self.assertEqual(await self.sync(96), {NEW: NEWER})
        far = float("inf")
        self.assertEqual(self.db.entity_names("car", NEWER), [(NEWER, -far, far), (NEW, -far, self.start + 96 * HOUR), (ODO, -far, self.start + 48 * HOUR)])
        self.assertEqual(self.named(NEW), [NEW], "an old name asked for by itself stands alone")
        self.assertEqual(self.named(NEW, at=self.start + 50 * HOUR), [NEWER, NEW, ODO])
        self.assertEqual((self.named("sensor.unknown"), self.named(None), self.named(BATT)), (["sensor.unknown"], [], [BATT]))

    async def test_names_that_trade_places_are_never_mixed(self):
        await self.sync()
        self.rename(ODO, "sensor.x")
        self.rename(BATT, ODO, "batt")
        self.rename("sensor.x", BATT)
        await self.sync(10)
        moment, far = self.start + 10 * HOUR, float("inf")
        self.assertEqual(self.db.entity_names("car", ODO), [(ODO, moment, far), (BATT, -far, moment)])
        self.assertEqual(self.db.entity_names("car", BATT), [(BATT, moment, far), (ODO, -far, moment)])

    async def test_a_name_that_comes_back(self):
        await self.sync()
        for hours, old, new in ((10, ODO, NEW), (20, NEW, ODO)):
            self.rename(old, new)
            await self.sync(hours)
        self.assertEqual(self.named(ODO), [ODO, NEW, ODO])
        self.archive(ODO, 0, 10)
        self.archive(NEW, 10, 20)
        self.archive(ODO, 20, 30)
        self.assertEqual(len(self.db.history("car", [ODO], self.start, self.start + 40 * HOUR)[ODO]), 30, "each reading once")
        self.assertEqual(await self.distance(1, 25), 24)

    async def test_another_sensor_chosen_by_hand_is_never_joined(self):
        self.archive(ODO, 0, 24)
        await self.sync()
        other = "sensor.obd_odometer"
        self.registry.entities[other] = Registry.entry(other, None, "obd", "dongle", "42")
        self.archive(other, 24, 48)
        self.states[other] = state(1, unit_of_measurement="km")
        self.runtime.entities["odo"] = other
        self.states.pop(ODO)  # not even when the car's own sensor is silent now
        await self.sync(24)
        await self.runtime.names.ready()
        self.assertEqual(self.named(other), [other])
        self.assertEqual(await self.distance(0, 48), 23)
        self.runtime.entities["odo"] = ODO
        await self.sync(48)
        self.assertEqual(self.named(ODO), [ODO])

    async def test_a_trip_meter_has_its_own_key(self):
        self.registry.entities["sensor.trip"] = Registry.entry("sensor.trip", "trip_distance")
        self.archive("sensor.trip", 0, 24)
        self.runtime.entities["odo"] = "sensor.trip"
        await self.sync()
        self.runtime.entities["odo"] = ODO
        self.archive(ODO, 24, 48)
        self.assertEqual(await self.sync(24), {})
        await self.runtime.names.ready()
        self.assertEqual((self.named("sensor.trip"), self.named(ODO)), (["sensor.trip"], [ODO]))

    async def test_two_sensors_with_the_same_translation_key_are_two_sensors(self):
        await self.sync()
        self.registry.entities["sensor.twin"] = Registry.entry("sensor.twin", "total_odometer", unique="twin")
        self.runtime.entities["odo"] = "sensor.twin"
        self.assertEqual(await self.sync(10), {})
        self.assertEqual((self.named("sensor.twin"), self.named(ODO)), (["sensor.twin"], [ODO]))
        self.runtime.entities["odo"] = ODO
        await self.sync(15)
        self.rename(ODO, NEW)
        await self.sync(20)
        self.assertEqual(self.named(NEW), [NEW, ODO], "its history goes along when the form of the key changes")
        del self.registry.entities["sensor.twin"]
        await self.sync(30)
        self.assertEqual(self.named(NEW), [NEW, ODO])

    async def test_a_sensor_without_a_registry_entry_has_only_its_name(self):
        self.registry.entities.clear()
        self.assertEqual(await self.sync(), {})
        self.assertEqual(self.db._saved_names("car"), {})

    async def test_a_failed_comparison_is_repeated(self):
        await self.sync()
        self.rename(ODO, NEW)
        with patch.object(self.db, "save_names", side_effect=sqlite3.OperationalError("busy")), self.assertLogs(names._LOGGER, "WARNING"):
            self.assertEqual(await self.sync(5), {})
        self.assertEqual(await self.sync(6), {ODO: NEW})

    async def test_an_archive_of_version_3_gets_the_table_and_keeps_its_data(self):
        self.archive(ODO, 0, 5)
        with self.db.connect() as conn:
            conn.execute("DROP TABLE entity_names")
            conn.execute("DROP TABLE positions")
            conn.execute("PRAGMA user_version=3")
            before = [tuple(row) for row in conn.execute("SELECT * FROM readings")]
        self.db.initialize()
        with self.db.connect() as conn:
            self.assertEqual([tuple(row) for row in conn.execute("SELECT * FROM readings")], before)
        self.assertEqual((self.db.schema_version(), await self.sync()), (4, {}))
        self.assertEqual(self.db._saved_names("car")["sensor.total_odometer"], ODO)


class DistanceTests(Car):
    async def test_without_a_rename_or_a_gap_the_statistics_are_not_asked(self):
        self.archive(ODO, 0, 100)
        with patch.object(odometer.time, "time", return_value=self.start + 99 * HOUR):
            self.assertEqual([await self.distance(*p) for p in ((1, 99), (10, 20))], [98, 10])
        self.assertEqual(self.recorder.calls, [])

    async def test_before_across_and_after_one_and_two_renames(self):
        self.archive(ODO, 0, 24)
        self.archive(NEW, 24, 48)
        self.archive(NEWER, 48, 72)
        await self.sync()
        self.rename(ODO, NEW)
        await self.sync(24)
        self.assertEqual([await self.distance(*p) for p in ((1, 20), (10, 40), (30, 40))], [19, 30, 10])
        self.rename(NEW, NEWER)
        await self.sync(48)
        self.assertEqual([await self.distance(*p) for p in ((1, 20), (10, 40), (30, 40), (10, 60), (50, 60))], [19, 30, 10, 50, 10])

    async def test_the_recorders_states_under_both_names(self):
        await self.sync()
        self.rename(ODO, NEW)
        await self.sync(24)
        row = lambda h: (self.start + h * HOUR, self.km(self.start + h * HOUR), "km")
        for old, new in (((), range(48)), (range(24), range(24, 48)), (range(24), range(20, 48))):
            self.recorder.states = {ODO: [row(h) for h in old], NEW: [row(h) for h in new]}
            self.assertEqual([await self.distance(2, 40), await self.distance(2, 22), await self.distance(30, 40)], [38, 20, 10])

    async def test_statistics_that_moved_stayed_or_overlap(self):
        """The archive begins at hour 100; the statistics hold the hours before it, wherever Home Assistant left them."""
        self.archive(ODO, 100, 120)
        self.archive(NEW, 120, 140)
        await self.sync()
        self.rename(ODO, NEW)
        await self.sync(120)
        cases = {"moved": [(NEW, -24, 140)], "stayed": [(ODO, -24, 120), (NEW, 120, 140)], "overlap": [(ODO, -24, 60), (NEW, 40, 140)]}
        for case, parts in cases.items():
            with self.subTest(case):
                self.recorder.statistics.clear()
                for name, first, last in parts:
                    self.recorder.hours(name, self.start + first * HOUR, self.start + last * HOUR, self.km)
                self.assertEqual([await self.distance(*p) for p in ((0, 139), (0, 50), (30, 110), (45, 55), (105, 130))], [139, 50, 80, 10, 25])

    async def test_statistics_of_a_name_that_belonged_to_another_sensor_are_not_used(self):
        self.archive(ODO, 100, 120)
        await self.sync()
        self.rename(BATT, "sensor.x", "batt")
        self.rename(ODO, BATT)
        await self.sync(120)
        self.archive(BATT, 120, 140)
        self.recorder.hours(ODO, self.start, self.start + 120 * HOUR, self.km)
        self.recorder.hours(BATT, self.start - 50 * HOUR, self.start + 120 * HOUR, lambda t: 5)
        self.assertEqual(await self.distance(-20, 130), 129, "from the first hour that was measured")

    async def test_miles_in_the_archive_the_recorder_and_the_statistics(self):
        self.states[ODO] = state(1, unit_of_measurement="mi")
        self.recorder.hours(ODO, self.start, self.start + 100 * HOUR, lambda t: self.km(t) / 1.609344, "mi")
        self.archive(ODO, 100, 120, "mi", 1.609344)
        self.recorder.states[ODO] = [(self.start + 130 * HOUR, self.km(self.start + 130 * HOUR), "km")]  # shown in km since
        self.assertAlmostEqual(await self.distance(10, 131), 120, places=2)

    async def test_an_hour_ends_with_its_value_and_a_period_a_moment_before_midnight_keeps_its_last_hour(self):
        self.recorder.hours(ODO, self.start - DAY, self.start + 60 * HOUR, self.km)
        self.assertEqual(await self.distance(0, 24), 24)
        self.assertEqual(await odometer.distance(self.runtime, self.start, self.start + DAY - 1), 24)
        self.assertEqual(await self.distance(24, 48), 24, "neighbouring days neither overlap nor leave an hour out")

    async def test_the_days_of_a_clock_change(self):
        for month, day, hours in ((3, 29, 23), (10, 25, 25)):
            start, end = (datetime(2026, month, d, tzinfo=ATHENS).timestamp() for d in (day, day + 1))
            self.recorder.statistics.clear()
            self.recorder.hours(ODO, start - DAY, end + DAY, self.km)
            self.assertEqual(await odometer.distance(self.runtime, start, end), hours)

    async def test_a_stop_of_the_archive_around_an_edge_is_filled(self):
        self.archive(ODO, 0, 10)
        self.archive(ODO, 50, 60)
        self.assertEqual([await self.distance(30, 55), await self.distance(5, 30)], [46, 4], "the last known value stands when nothing else is known")
        self.recorder.hours(ODO, self.start, self.start + 60 * HOUR, self.km)
        self.assertEqual([await self.distance(30, 55), await self.distance(5, 30)], [25, 25])

    async def test_values_that_do_not_fit_are_left_out_and_a_reset_gives_no_distance(self):
        self.archive(ODO, 0, 10)
        self.archive(ODO, 50, 60)
        self.recorder.statistics[ODO] = [(self.start + h * HOUR, value) for h, value in ((20, 0), (25, 9000), (28, 3))]
        self.assertEqual(await self.distance(30, 55), 46)
        self.recorder.statistics[ODO] = [(self.start - 5 * HOUR, 90000)]
        self.assertIsNone(await self.distance(-2, 55), "an odometer that runs backwards, as before")

    async def test_a_value_from_long_before_the_period(self):
        self.recorder.hours(ODO, self.start - 40 * DAY, self.start - 39 * DAY, lambda t: 900)
        self.archive(ODO, 5, 20)
        self.assertEqual(await self.distance(0, 10), 110, "the car was out of reach in between: the last known value, as with readings")

    async def test_without_a_recorder_statistics_or_readings(self):
        self.assertIsNone(await self.distance(0, 10))
        self.archive(ODO, 5, 20)
        self.assertEqual(await self.distance(0, 10), 5)
        self.recorder.statistics[ODO], self.recorder.units[ODO] = [(self.start - HOUR, 5.0)], "kWh"
        self.assertEqual(await self.distance(0, 10), 5, "not a distance")
        ha_fixtures.stub("homeassistant.components.recorder", get_instance=lambda hass: {}["recorder_instance"])
        self.assertEqual(await self.distance(0, 10), 5)
        self.runtime.entities["odo"] = None
        self.assertIsNone(await self.distance(0, 10))

    async def test_damaged_and_compressed_hours(self):
        for name, first in ((ODO, 0), (NEW, 24)):
            times = [self.start + first * HOUR + i * 300 for i in range(24 * 12)]
            self.store(name, [(t, self.km(t)) for t in times], "km")
        await self.sync()
        self.rename(ODO, NEW)
        await self.sync(24)
        self.assertEqual(await self.distance(3, 40), 37)
        self.assertGreater(self.db.maintain_storage("car", now=self.start + 90 * DAY, limit=256)["blocks"], 40)
        self.assertEqual(await self.distance(3, 40), 37)
        with self.db.connect() as conn:
            conn.execute("UPDATE reading_blocks SET data=x'00' WHERE entity=? AND bucket=?", (ODO, self.start + 10 * HOUR))
        self.assertEqual(await self.distance(3, 40), 37, "a damaged hour in the middle changes nothing")
        found = self.db.history("car", [NEW], self.start, self.start + 48 * HOUR)
        self.assertEqual([(row["entity_id"], row["start"]) for row in found["_damaged"]], [(NEW, self.start + 10 * HOUR)])


class ReaderTests(Car):
    fuel = True

    async def test_history_carries_the_older_names_in_the_shown_unit(self):
        self.archive(ODO, 0, 24, "mi", 1.609344)
        self.archive(NEW, 24, 48)
        for name, first in ((BATT, 0), ("sensor.level", 24)):
            self.store(name, [(self.start + (first + h) * HOUR, 90 - h) for h in range(24)], "%")
        await self.sync()
        self.rename(ODO, NEW)
        self.rename(BATT, "sensor.level", "batt")
        await self.sync(24)
        self.recorder.hours(NEW, self.start - 5 * DAY, self.start, self.km)
        found = await self.result("history", {"entity_ids": [NEW, "sensor.level"], "start_time": self.start - DAY, "end_time": self.start + 2 * DAY})
        self.assertEqual((len(found[NEW]), len(found["sensor.level"])), (48, 48), "no statistics: nothing there says what the battery did")
        for row in found[NEW]:
            self.assertAlmostEqual(float(row["s"]), self.km(row["lu"]), places=2)
        thin = self.db.history("car", [NEW], self.start, self.start + 2 * DAY, budget=10)[NEW]
        self.assertEqual((thin[0]["lu"], thin[-1]["lu"], len(thin) <= 11), (self.start, self.start + 47 * HOUR, True))

    async def test_kilometres_without_the_battery_of_that_time_are_left_out(self):
        self.archive(ODO, 0, 24)
        self.archive(NEW, 24, 48)
        self.store("sensor.level", [(self.start + h * HOUR, 90 - h) for h in range(24, 48)], "%")
        self.store("sensor.level", [(self.start + 5 * HOUR + i * 60, 50 + i) for i in range(30)], "%")  # the curve of a charge read back later
        self.db.save_session("car", {"id": "c", "s": (self.start + 5 * HOUR) * 1000, "e": (self.start + 5.5 * HOUR) * 1000, "live": False, "kwh": 9})
        self.registry.entities.clear()  # both renamed before this version: only the odometer shows it by its values
        self.runtime.entities.update(odo=NEW, batt="sensor.level")
        self.states[NEW] = self.states.pop(ODO)
        ask = {"start_time": self.start, "end_time": self.start + 2 * DAY}
        found = await self.result("history", {"entity_ids": [NEW, "sensor.level"], **ask})
        self.assertEqual((len(found[NEW]), self.named(NEW)), (24, [NEW, ODO]))
        self.assertEqual(len((await self.result("history", {"entity_ids": [NEW], **ask}))[NEW]), 48)
        self.assertEqual(await self.distance(1, 47), 46, "the distance itself is known")

    async def test_the_fuel_average_across_a_rename_in_miles_and_before_the_archive(self):
        now = self.start + 400 * HOUR
        for index, hour in enumerate((100.5, 390)):
            self.db.create_refuel("car", (self.start + hour * HOUR) * 1000, 20, None, now=now + index)
        self.archive(ODO, 90, 200, "mi", 1.609344)
        self.archive(NEW, 200, 400)
        await self.sync()
        self.rename(ODO, NEW)
        await self.sync(200)
        self.assertEqual(self.db.fuel_average("car", NEW, now=now)["km"], 290)
        with self.db.connect() as conn:
            conn.execute("DELETE FROM readings WHERE entity=? AND t<?", (ODO, self.start + 150 * HOUR))
        missing = []
        self.assertIsNone(self.db.fuel_average("car", NEW, now=now, missing=missing))
        self.assertEqual(missing, [self.start + 100.5 * HOUR])
        with patch.object(backend.refuel.time, "time", return_value=now):
            self.assertIsNone((await self.result("refuel_list"))["average"])
            self.recorder.hours(ODO, self.start, self.start + 150 * HOUR, self.km)
            self.assertEqual((await self.result("refuel_list"))["average"]["km"], 289.5)
            self.recorder.statistics[ODO] = [(self.start + 99 * HOUR, 1040), (self.start + 100 * HOUR, 1101)]
            self.assertIsNone((await self.result("refuel_list"))["average"], "too uncertain within that hour")

    async def test_the_fuel_readings_follow_the_name(self):
        self.store(FUEL, [(self.start + h * HOUR, 40 - h) for h in range(5)], "L")
        self.store("sensor.tank", [(self.start + 10 * HOUR, 30)], "L")
        await self.sync()
        self.rename(FUEL, "sensor.tank", "volume")
        await self.sync(6)
        now = self.start + DAY
        self.assertEqual([v for _, v in self.db.last_fuel_volumes("car", "sensor.tank", now)], [36, 30])
        self.assertEqual(len(self.db.fuel_volume_series("car", "sensor.tank", now=now)), 6)
        self.assertEqual(self.db.last_good_readings("car", ["sensor.tank"]), {"sensor.tank": "30"})
        with self.db.connect() as conn:
            conn.execute("DELETE FROM readings WHERE entity='sensor.tank'")
        self.assertEqual(self.db.last_good_readings("car", ["sensor.tank", "sensor.none"]), {"sensor.tank": "36"})

    async def test_the_recorders_fuel_history_under_both_names(self):
        await self.sync()
        self.rename(FUEL, "sensor.tank", "volume")
        now = time.time()
        await self.runtime.names.sync((), now - 5 * DAY)
        self.recorder.states = {FUEL: [(now - 9 * DAY, 10, "L")], "sensor.tank": [(now - 2 * DAY, 40, "L")]}
        found = await VehicleRuntime._recorder_series(self.runtime, "sensor.tank", None)
        self.assertEqual([value for _, value in found], [10, 40])

    async def test_readings_removed_from_the_curve_of_an_older_charge(self):
        old, new = "sensor.ac_old", "sensor.ac_new"
        self.db.save_session("car", {"id": "c", "s": self.start * 1000, "e": (self.start + 2 * HOUR) * 1000, "live": False, "kwh": 9,
                                     "curve_entities": {"ac": old, "dc": None, "battery": BATT}})
        self.store(old, [(self.start + i * 600, 16) for i in range(1, 12)], "A")
        curve = lambda: self.db.session_curve("car", "c", {})["series"]["ac"]
        self.assertEqual(len(curve()), 11)
        self.db.exclude_readings("car", [new, None], self.start + 1000, self.start + 3000)
        self.assertEqual(len(curve()), 7, "the charge was recorded under another name")
        with self.db.connect() as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM readings WHERE entity=?", (old,)).fetchone()[0], 11, "the readings stay")

    async def test_the_curve_of_a_charge_that_ran_through_a_rename(self):
        await self.sync()
        self.store(BATT, [(self.start + i * 600, 50 + i) for i in range(6)], "%")
        self.store("sensor.level", [(self.start + HOUR + i * 600, 56 + i) for i in range(6)], "%")
        self.db.save_session("car", {"id": "c", "s": self.start * 1000, "e": (self.start + 2 * HOUR) * 1000, "live": False, "kwh": 9,
                                     "curve_entities": {"ac": None, "dc": None, "battery": BATT}})
        self.rename(BATT, "sensor.level", "batt")
        await self.sync(1)
        self.assertEqual([row["s"] for row in self.db.session_curve("car", "c", {})["series"]["battery"]], [str(50 + i) for i in range(12)])


class VehicleTests(unittest.IsolatedAsyncioTestCase):
    """The real vehicle runtime on the lifecycle doubles, with charging profiles, receipts and the expenses operation."""
    METER, RENAMED = "sensor.wallbox_energy", "sensor.garage_energy"

    async def asyncSetUp(self):
        self.addCleanup(ha_fixtures.restore, ha_fixtures.snapshot())
        self.case = lifecycle.LifecycleTests()
        await self.case.asyncSetUp()
        self.addAsyncCleanup(self.case.asyncTearDown)
        self.recorder = Recorder()
        self.recorder.install()
        ha_fixtures.stub("homeassistant.util.dt", as_local=lambda value: value.astimezone(ATHENS))
        self.hass, self.entry = self.case.hass, self.case.entry
        self.hass.config.currency, self.hass.config.time_zone = "EUR", "Europe/Athens"
        battery = Registry.entry("sensor.s05_battery_level", "battery_level")
        battery.id = "vehicle"
        self.registry = self.hass.registry = Registry(battery, Registry.entry(ODO, "total_odometer"),
                                                      Registry.entry(self.METER, None, "shelly", "wallbox", "abc-energy"))
        self.hass.values[ODO] = self.hass.state(ODO, "2000", "km")
        self.hass.values[self.METER] = self.hass.state(self.METER, "500", "kWh")
        self.assertTrue(await lifecycle.integration.async_setup(self.hass, {}))
        await self.begin()
        self.now = time.time()

    async def begin(self):
        self.assertTrue(await lifecycle.integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.case.runtime = self.entry.runtime_data
        self.hub = self.hass.data["deepal_companion"]
        self.runtime.refresh_delay = .01

    async def end(self):
        self.assertTrue(await lifecycle.integration.async_unload_entry(self.hass, self.entry))
        self.case.runtime = None

    def move(self, old, new):
        self.registry.rename(old, new)
        value = self.hass.values.pop(old)
        self.hass.values[new] = self.hass.state(new, value.state, value.attributes["unit_of_measurement"])

    async def report(self, old, new):
        self.runtime._registry_event(types.SimpleNamespace(data={"action": "update", "entity_id": new, "old_entity_id": old}))
        await asyncio.wait_for(self.runtime._refresh_task, 5)

    def store(self, entity, rows, unit):
        with self.hub.archive.connect() as conn:
            conn.executemany("INSERT OR REPLACE INTO readings VALUES('vehicle',?,?,?,?)", [(entity, t, str(value), unit) for t, value in rows])

    async def costs(self):
        return await self.hub.db("get", "vehicle", "costs")

    async def profile(self):
        value = await self.costs()
        value["profiles"] = [{"id": "home", "name": "Home", "price": .5, "free": False, "source": "energy", "entity": self.METER, "efficiency": 90},
                             {"id": "work", "name": "Work", "price": .1, "free": False, "source": "battery", "entity": self.METER, "efficiency": 90}]
        await self.hub.db("put", "vehicle", "costs", value)
        await self.runtime.refresh()

    async def charge(self, ident, start, meter, profile=True):
        self.store(meter, [(start + i * 300, 100 + i) for i in range(13)], "kWh")
        await self.hub.db("save_session", "vehicle", {"id": ident, "s": start * 1000, "e": (start + HOUR) * 1000, "from": 20, "to": 40, "kwh": 9.0,
                                                      "capacity": 45, "live": False, "gap": False, "dc": False})
        if profile:
            await self.hub.db("assign_charge_profile", "vehicle", ident, "home")
        self.runtime._summary_revision += 1

    async def prices(self):
        return {row["id"]: (row["pricing"]["energy"], row["pricing"]["cost"], row["pricing"]["source"]) for row in await self.runtime.priced_sessions()}

    async def follows(self):
        value = await self.costs()
        self.assertEqual([p["entity"] for p in value["profiles"]], [self.RENAMED, self.METER], "only the profile that reads the meter")
        self.assertIn(self.RENAMED, self.runtime.charger_entities)
        return value

    async def test_a_renamed_charger_meter_is_followed_and_old_receipts_stay(self):
        await self.profile()
        await self.charge("old", self.now - 5 * DAY, self.METER)
        await self.charge("late", self.now - 4 * DAY, self.METER, profile=False)
        before = await self.prices()
        self.assertEqual(before["old"][:2], (12, 6))
        receipts = (await self.costs())["sessions"]
        self.move(self.METER, self.RENAMED)
        await self.report(self.METER, self.RENAMED)
        self.assertEqual((await self.follows())["sessions"], receipts)
        self.runtime.price_cache.clear()
        self.assertEqual(await self.prices(), before, "priced exactly as they were")
        await self.charge("new", self.now + 60, self.RENAMED)
        await self.hub.db("assign_charge_profile", "vehicle", "late", "home")  # an older charge, its profile chosen only now
        self.runtime._summary_revision += 1
        after = await self.prices()
        self.assertEqual((after["old"], after["new"][:2], after["late"][:2]), (before["old"], (12, 6), (12, 6)))

    async def test_the_last_meter_reading_of_a_charge_is_counted_however_its_end_rounds(self):
        start = next(t for t in (self.now - 5 * DAY + i / 997 for i in range(5000)) if t + 12 * 300 > (t + HOUR) * 1000 / 1000)
        await self.profile()
        await self.charge("old", start, self.METER)
        self.assertEqual((await self.prices())["old"][:2], (12, 6))

    async def test_a_charger_meter_renamed_while_companion_was_off(self):
        await self.profile()
        await self.end()
        self.move(self.METER, self.RENAMED)
        await self.begin()
        await self.follows()

    async def test_a_name_taken_over_by_another_meter(self):
        """Both changes in one moment: the profile follows its own meter, not the name."""
        await self.profile()
        self.move(self.METER, self.RENAMED)
        self.registry.entities[self.METER] = Registry.entry(self.METER, None, "shelly", "other", "other-energy")
        self.hass.values[self.METER] = self.hass.state(self.METER, "1", "kWh")
        await self.report(self.METER, self.RENAMED)
        await self.follows()

    async def test_the_expenses_of_a_month_across_a_rename(self):
        """The statistics stayed under the first name (removed and added again); the archive begins ten days into the period."""
        await self.profile()
        start = self.now - 30 * DAY
        km = lambda t: round(1000 + (t - start) / HOUR, 3)
        rows = lambda first, hours: [(t, km(t)) for t in (start + first * DAY + h * HOUR for h in range(hours))]
        self.recorder.hours(ODO, start - 2 * DAY, start + 10 * DAY, km)
        self.store(ODO, rows(10, 240), "km")
        self.move(ODO, NEW)
        await self.runtime.refresh()
        with self.hub.archive.connect() as conn:  # the rename as it would have been noted then
            conn.execute("UPDATE entity_names SET since=? WHERE name=?", (start + 20 * DAY, NEW))
        self.store(NEW, rows(20, 200), "km")
        await self.charge("a", start + 3 * DAY, self.METER)
        request = importlib.import_module("companion_lifecycle.api").expenses_request

        async def total():
            await self.runtime.queue.join()
            out = await request(self.hass, self.runtime, "vehicle", {"start_time": start, "end_time": start + 28 * DAY, "distance": True})
            json.dumps(out, allow_nan=False)
            return out["total"]
        found = await total()
        self.assertEqual((found["state"], found["amount"]), ("priced", 6))
        self.assertAlmostEqual(found["distance_km"], 28 * 24, delta=1.01)
        self.assertAlmostEqual(found["cost_per_km"], 6 / found["distance_km"])
        await self.charge("b", start + 22 * DAY, self.METER, profile=False)
        found = await total()
        self.assertEqual((found["state"], found["cost_per_km"], found["unknown"]), ("partial", None, 1), "an unpriced charge still hides it")
        self.assertAlmostEqual(found["distance_km"], 28 * 24, delta=1.01)


if __name__ == "__main__":
    unittest.main()

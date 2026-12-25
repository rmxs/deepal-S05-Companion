"""Trips through the real archive and the WebSocket operations. Every car, time and place here is invented."""
import asyncio
from datetime import datetime, timedelta, timezone
import importlib
import json
from pathlib import Path
import tempfile
import time
import types
import unittest
from unittest.mock import patch
from zoneinfo import ZoneInfo

import ha_fixtures
import test_api as harness  # the Home Assistant doubles and the package under test (DR-11)
from test_trips import drive

api, Database, Connection = harness.api, harness.Database, harness.Connection
trips = importlib.import_module("companion_api_test.trips")
refuel = importlib.import_module("companion_api_test.refuel")
names = importlib.import_module("companion_api_test.names")
ODO, POW, BATT, FUEL = "sensor.s05_total_odometer", "sensor.s05_power_status", "sensor.s05_battery_level", "sensor.s05_fuel_volume"
ATHENS = ZoneInfo("Europe/Athens")


def state(value, **attributes):
    return types.SimpleNamespace(state=str(value), attributes=attributes, last_changed=None)


class Registry:
    """An entity registry: {entity id: entry}, by default with the translation keys of the car."""

    def __init__(self, *entries):
        self.entities = {entry.entity_id: entry for entry in entries}

    @staticmethod
    def entry(entity, key=None, platform="deepal", device="device", unique=None):
        return types.SimpleNamespace(entity_id=entity, domain=entity.split(".")[0], translation_key=key, platform=platform, device_id=device,
                                     unique_id=unique or "deepal_x_" + str(key), disabled_by=None, hidden_by=None, name=None, original_name=None)

    def async_get(self, entity):
        return self.entities.get(entity)

    def async_get_entity_id(self, domain, platform, unique):
        return next((e.entity_id for e in self.entities.values() if (e.entity_id.split(".")[0], e.platform, str(e.unique_id)) == (domain, platform, unique)), None)

    def rename(self, old, new):
        entry = self.entities.pop(old)
        entry.entity_id = new
        self.entities[new] = entry


class Runtime:
    """The parts of VehicleRuntime the trips use, on the real archive."""

    def __init__(self, hub, hass, fuel=False):
        self.hub, self.hass, self.vehicle, self.fuel = hub, hass, "car", fuel
        self.entry = types.SimpleNamespace(data={"battery_entity": BATT}, options={}, unique_id="car")
        self.entities = {"batt": BATT, "odo": ODO, "pow": POW, "volume": FUEL}
        self.config, self._summary_revision, self.signal_revision, self._device_id = {}, 0, 0, "device"
        self.names = names.EntityNames(self)
        self.trips = trips.Trips(self)

    def has_fuel(self):
        return self.fuel

    def capacity(self):
        return 60

    def known_entity(self, entity):
        return self.hass.states.get(entity) is not None

    def _refuel_source(self):
        return "volume", "refuel", FUEL, refuel.reading, "sensor"


class Backend(unittest.IsolatedAsyncioTestCase):
    fuel = False

    async def asyncSetUp(self):
        self.addCleanup(ha_fixtures.restore, ha_fixtures.snapshot())
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        parser = patch.object(api.dt_util, "parse_datetime", datetime.fromisoformat)  # another module may have left its own double
        parser.start()
        self.addCleanup(parser.stop)
        ha_fixtures.stub("homeassistant.helpers.entity_registry", async_get=lambda hass: hass.registry,
                         async_entries_for_device=lambda registry, device, include_disabled_entities=False: [e for e in registry.entities.values() if e.device_id == device])
        self.path = str(Path(self.tmp.name) / "archive.sqlite")
        self.db = Database(self.path)
        self.db.initialize()
        self.db.ensure_vehicle("car", "Car", {"prefix": "s05", "battery_entity": BATT, "entities": {}})
        self.reads = 0

        async def db(method, *args):
            return getattr(self.db, method)(*args)

        async def read(load):
            self.reads += 1
            return self.db.read_snapshot(load)
        self.states = {entity: state(1) for entity in (ODO, POW, BATT, FUEL)}
        self.hub = types.SimpleNamespace(db=db, read_db=read, read_history=read, vehicles={}, update_rate=0, archive=self.db,
                                         setting_keys=set(), changed=lambda vehicle: None)
        self.hass = types.SimpleNamespace(data={"deepal_companion": self.hub}, states=self.states, registry=Registry(),
                                          config=types.SimpleNamespace(time_zone="Europe/Athens", currency="EUR"),
                                          async_add_executor_job=lambda fn, *a: asyncio.get_running_loop().run_in_executor(None, fn, *a))
        self.runtime = self.hub.vehicles["car"] = Runtime(self.hub, self.hass, self.fuel)

    def store(self, entity, rows, unit=""):
        with self.db.connect() as conn:
            conn.executemany("INSERT OR REPLACE INTO readings VALUES('car',?,?,?,?)", [(entity, t, str(value), unit) for t, value in rows])

    def day(self, *hours, date=(2026, 5, 4)):
        return datetime(*date, *hours, tzinfo=ATHENS).timestamp()

    def drive(self, start, km, odometer=1000.0, before=80, after=70):
        rows = drive(start, km, 45, odometer)
        self.store(ODO, [(start - 3600, odometer), *rows], "km")
        self.store(POW, [(start - 3600, "off"), (start, "on"), (rows[-1][0] + 20, "off")])
        self.store(BATT, [(start - 3600, before), (rows[-1][0], after)], "%")
        return rows[-1][0] + 20

    async def ask(self, op, data=None, connection=None):
        connection = connection or Connection(admin=False)
        await api.request(self.hass, connection, {"id": 1, "op": op, "vehicle_id": "car", "data": data or {}})
        return connection

    async def result(self, op, data=None, connection=None):
        answer = await self.ask(op, data, connection)
        self.assertFalse(answer.errors, answer.errors)
        json.dumps(answer.results[0], allow_nan=False)
        return answer.results[0]


class OperationTests(Backend):
    async def test_the_list_of_a_period_carries_the_trips_and_the_totals_per_day(self):
        end = self.drive(self.day(8, 5), 18.4)
        self.drive(self.day(17, 40), 9.1, 1018.4, 70, 64)
        self.drive(self.day(9, 0, date=(2026, 5, 6)), 5.0, 1027.5, 64, 61)
        found = await self.result("trips_list", {"start_time": self.day(0), "end_time": self.day(0, date=(2026, 5, 8))})
        self.assertEqual([trip["km"] for trip in found["rows"]], [18.4, 9.1, 5.0], "oldest first")
        self.assertEqual(found["totals"], {"trips": 3, "km": 32.5})
        self.assertEqual(found["day_totals"], {"2026-05-04": {"trips": 2, "km": 27.5}, "2026-05-06": {"trips": 1, "km": 5.0}})
        first = found["rows"][0]
        self.assertEqual((first["start"], first["end"], first["battery_start"], first["battery_end"]), (self.day(8, 5), round(end), 80, 70))
        self.assertEqual((found["available"], found["has_fuel"], first["fuel_used"]), (True, False, None))
        for period in ({"start_time": self.day(0), "end_time": self.day(12)}, {"start_time": "2026-05-04T00:00:00+03:00", "end_time": "2026-05-04T12:00:00+03:00"}):
            self.assertEqual([trip["km"] for trip in (await self.result("trips_list", period))["rows"]], [18.4])

    async def test_one_trip_by_its_id(self):
        self.drive(self.day(8, 5), 18.4)
        listed = (await self.result("trips_list", {"start_time": self.day(0), "end_time": self.day(23)}))["rows"][0]
        found = await self.result("trips_get", {"id": listed["id"]})
        self.assertEqual({key: found["trip"][key] for key in listed}, listed)
        for bad in ("1", "", "x", None, 5, "9" * 40, {"id": 1}):
            answer = await self.ask("trips_get", {"id": bad})
            self.assertEqual([code for code, _ in answer.errors], ["invalid_format"], bad)

    async def test_a_trip_across_the_edge_of_the_period_is_whole_and_listed_once(self):
        self.drive(self.day(23, 50), 20.0)
        monday = await self.result("trips_list", {"start_time": self.day(0), "end_time": self.day(0, date=(2026, 5, 5))})
        tuesday = await self.result("trips_list", {"start_time": self.day(0, date=(2026, 5, 5)), "end_time": self.day(0, date=(2026, 5, 6))})
        self.assertEqual([trip["km"] for trip in monday["rows"]], [20.0])
        self.assertEqual((tuesday["rows"], tuesday["totals"]), ([], {"trips": 0, "km": 0}))

    async def test_today_counts_the_day_and_knows_the_latest_trip(self):
        now = self.day(18, 0)
        self.drive(self.day(8, 5), 10.0)
        end = self.drive(self.day(15, 0), 5.0, 1010.0, 70, 67)
        with patch.object(trips.time, "time", lambda: now):
            today = await self.result("trips_today")
        self.assertEqual((today["day"], today["trips"], today["km"], today["running"]), ("2026-05-04", 2, 15.0, False))
        self.assertEqual(today["last"]["end"], round(end))
        later = self.day(9, 0, date=(2026, 6, 20))
        with patch.object(trips.time, "time", lambda: later):
            quiet = await self.result("trips_today")
        self.assertEqual((quiet["day"], quiet["trips"], quiet["km"]), ("2026-06-20", 0, 0))
        self.assertEqual(quiet["last"]["end"], round(end), "the car stands here since its latest trip, weeks ago")

    async def test_today_while_driving(self):
        rows = drive(self.day(8, 0), 6)
        self.store(ODO, [(self.day(7), 1000.0), *rows], "km")
        self.store(POW, [(self.day(7), "off"), (self.day(8, 0), "on")])
        with patch.object(trips.time, "time", lambda: rows[-1][0] + 40):
            today = await self.result("trips_today")
        self.assertEqual((today["running"], today["last"]["end"], today["km"]), (True, None, 6.0))

    async def test_a_car_without_an_odometer_has_unknown_figures_not_zero(self):
        self.states.pop(ODO)
        today = await self.result("trips_today")
        self.assertEqual((today["available"], today["trips"], today["km"], today["last"]), (False, None, None, None))
        listed = await self.result("trips_list", {})
        self.assertEqual((listed["available"], listed["rows"], listed["totals"], listed["day_totals"]), (False, [], {"trips": None, "km": None}, {}))

    async def test_periods_are_checked_and_the_vehicle_permission_applies(self):
        for data in ({"start_time": 10, "end_time": 5}, {"start_time": 0, "end_time": 400 * 86400}, {"start_time": True}, {"start_time": "2026-05-04"}):
            self.assertEqual([code for code, _ in (await self.ask("trips_list", data)).errors], ["invalid_format"], data)
        self.assertEqual([code for code, _ in (await self.ask("trips_unknown")).errors], ["invalid_format"])
        for op in ("trips_list", "trips_get", "trips_today"):
            refused = await self.ask(op, {}, Connection(allowed=False))
            self.assertEqual(([code for code, _ in refused.errors], refused.results), (["unauthorized"], []))
        self.runtime.trips = None
        self.assertEqual([code for code, _ in (await self.ask("trips_today")).errors], ["invalid_format"], "a car that is still starting")

    async def test_a_charge_in_the_archive_ends_a_trip(self):
        start = self.day(8, 0)
        rows = drive(start, 5)
        again = drive(rows[-1][0] + 4 * 60, 6, odometer=1005.0)
        self.store(ODO, [(start - 60, 1000.0), *rows, *again], "km")
        whole = await self.result("trips_list", {"start_time": self.day(0), "end_time": self.day(12)})
        self.assertEqual([trip["km"] for trip in whole["rows"]], [11.0])
        self.db.save_session("car", {"id": "c", "s": (rows[-1][0] + 20) * 1000, "e": (rows[-1][0] + 200) * 1000, "live": False})
        self.runtime._summary_revision += 1  # a finished charge always moves the revision
        cut = await self.result("trips_list", {"start_time": self.day(0), "end_time": self.day(12)})
        self.assertEqual([trip["km"] for trip in cut["rows"]], [5.0, 6.0])

    async def test_a_damaged_hour_leaves_the_rest_readable(self):
        start = self.day(8, 5)
        self.drive(start, 12)
        self.drive(self.day(15, 0), 5.0, 1012.0, 70, 67)
        while self.db.maintain_storage("car", now=start + 60 * 86400)["more"]:
            pass
        with self.db.connect() as conn:
            self.assertTrue(conn.execute("UPDATE reading_blocks SET data=x'00' WHERE entity=? AND bucket<=? AND bucket>?", (ODO, start, start - 3600)).rowcount)
        found = await self.result("trips_list", {"start_time": self.day(0), "end_time": self.day(23)})
        self.assertEqual([(trip["km"], trip["gap"], trip["start_exact"], trip["duration"] is None) for trip in found["rows"]],
                         [(12.0, True, False, True), (5.0, False, True, False)], "the distance is kept, its times are not claimed")

    async def test_results_are_reused_until_something_changes(self):
        self.drive(self.day(8, 5), 5)
        period = {"start_time": self.day(0), "end_time": self.day(12)}
        await asyncio.gather(*(self.result("trips_list", period) for _ in range(5)))
        self.assertEqual(self.reads, 2, "one for the older names of the odometer, one for the trips")
        self.runtime.signal_revision += 1
        await self.result("trips_list", period)
        self.assertEqual(self.reads, 3)


class RenameTests(Backend):
    """The archive keeps readings under the name an entity had at that time."""

    OLD, OLDER = "sensor.my_car_km", "sensor.first_name"

    def odometer(self, entity, day, km, hours=(8, 17), unit="km", length=10.0):
        """Two drives of `length` on one day in May, saved under `entity`. Returns the kilometres at the end."""
        for hour in hours:
            rows = drive(self.day(hour, date=(2026, 5, day)), length, 45, km)
            self.store(entity, [(rows[0][0] - 1800, km), *rows], unit)
            km = rows[-1][1]
        return km

    async def month(self):
        return (await self.result("trips_list", {"start_time": self.day(0, date=(2026, 5, 1)), "end_time": self.day(0, date=(2026, 5, 31))}))["rows"]

    async def names(self):
        await self.month()
        return [entity for entity, _, _ in self.db.entity_names("car", ODO)]

    async def changed(self):
        """The mapping was rebuilt: nothing found before is trusted."""
        with self.db.connect() as conn:
            conn.execute("DELETE FROM entity_names")
        self.runtime.names._changed()

    async def test_trips_from_before_a_rename_are_listed_and_found_by_their_id(self):
        self.odometer(ODO, 6, self.odometer(self.OLD, 4, 1000.0))
        rows = await self.month()
        self.assertEqual([trip["km"] for trip in rows], [10.0] * 4)
        self.assertEqual(rows[0]["start"], int(rows[0]["id"]), "without the power status a trip starts with its first metres")
        self.assertEqual({trip["battery_start"] for trip in rows}, {None}, "no level is invented")
        for trip in rows:
            found = (await self.result("trips_get", {"id": trip["id"]}))["trip"]
            self.assertEqual({key: found[key] for key in trip}, trip)

    async def test_a_drive_during_the_rename_is_one_whole_trip(self):
        start = self.day(8)
        rows = drive(start, 18.0, 45, 1000.0)
        half = len(rows) // 2
        self.store(self.OLD, [(start - 3600, 1000.0), *rows[:half], (rows[half][0] - 1, "unavailable")], "km")
        self.store(ODO, [(rows[half][0] - 0.5, "unavailable"), *rows[half:]], "km")
        found = await self.month()
        self.assertEqual([(trip["km"], trip["gap"]) for trip in found], [(18.0, False)])
        self.assertEqual((await self.result("trips_get", {"id": found[0]["id"]}))["trip"]["km"], 18.0)

    async def test_several_renames_in_a_row(self):
        km = self.odometer(self.OLDER, 4, 1000.0)
        km = self.odometer(self.OLD, 6, km)
        self.odometer(ODO, 8, km)
        self.assertEqual([trip["km"] for trip in await self.month()], [10.0] * 6)
        self.assertEqual(await self.names(), [ODO, self.OLD, self.OLDER])

    async def test_a_name_used_only_while_parked_does_not_break_the_chain(self):
        km = self.odometer(self.OLD, 4, 1000.0)
        self.store("sensor.short_lived", [(self.day(20), km), (self.day(20, 10), km)], "km")
        self.odometer(ODO, 6, km)
        self.assertEqual(await self.names(), [ODO, self.OLD])

    async def test_readings_already_compressed_and_a_damaged_last_hour(self):
        km = self.odometer(self.OLD, 4, 1000.0)
        self.odometer(ODO, 6, km)
        before = await self.month()
        self.assertGreater(self.db.maintain_storage("car", now=self.day(8) + 60 * 86400, limit=256)["blocks"], 2)
        self.runtime._summary_revision += 1
        self.assertEqual(await self.month(), before)
        with self.db.connect() as conn:
            conn.execute("UPDATE reading_blocks SET data=x'00' WHERE entity=? AND bucket=(SELECT MAX(bucket) FROM reading_blocks WHERE entity=?)", (self.OLD, self.OLD))
        await self.changed()
        self.assertEqual(await self.names(), [ODO, self.OLD])

    async def test_drop_outs_to_zero_and_unavailable_at_the_end_are_no_obstacle(self):
        km = self.odometer(self.OLD, 4, 1000.0)
        self.store(self.OLD, [(self.day(12), 0), (self.day(12, 5), 1010), (self.day(19), 0), (self.day(19, 5), "unavailable"), (self.day(19, 6), "unknown")], "km")
        self.odometer(ODO, 6, km)
        self.assertEqual([trip["km"] for trip in await self.month()], [10.0] * 4)

    async def test_what_does_not_continue_the_odometer_is_left_alone(self):
        km = 1020.0
        def overlapping():
            self.odometer(self.OLD, 4, 1000.0)
            self.store(self.OLD, [(self.day(9, date=(2026, 5, 6)), km + 1)], "km")

        def far_below():
            self.odometer(self.OLD, 4, 960.0)

        def above():
            self.odometer(self.OLD, 4, 1001.0)

        def miles():
            self.odometer(self.OLD, 4, 1000.0, unit="mi")

        def no_unit():
            self.odometer(self.OLD, 4, 1000.0, unit="")

        def energy():
            self.odometer(self.OLD, 4, 1000.0, unit="kWh")

        def falling_range():
            self.store(self.OLD, [(self.day(8 + i // 60, i % 60), 1200 - i) for i in range(181)], "km")

        def trip_meter():
            self.odometer(self.OLD, 3, 990.0)
            self.store(self.OLD, [(self.day(1), 0), (self.day(2), 3), (self.day(3), km)], "km")

        def range_while_charging():
            self.store(self.OLD, [(self.day(8, i), 960 + i) for i in range(60)], "km")
            self.db.save_session("car", {"id": "c", "s": self.day(7, 58) * 1000, "e": self.day(9) * 1000, "live": False, "kwh": 9})

        def another_vehicle():
            self.db.ensure_vehicle("other", "Other", {"prefix": "x", "battery_entity": "sensor.x", "entities": {}})
            self.odometer(self.OLD, 4, 1000.0)
            with self.db.connect() as conn:
                conn.execute("UPDATE readings SET vehicle='other' WHERE entity=?", (self.OLD,))

        def two_at_once():
            self.odometer(self.OLD, 4, 1000.0)
            self.odometer(self.OLDER, 4, 1000.0, hours=(9, 16))

        def still_there():
            self.odometer(self.OLD, 4, 1000.0)
            self.states[self.OLD] = state(1040)

        def clear():
            with self.db.connect() as conn:
                conn.execute("DELETE FROM readings WHERE entity!=?", (ODO,))
                conn.execute("DELETE FROM sessions")
        self.odometer(ODO, 6, km)
        for case in (overlapping, far_below, above, miles, no_unit, energy, falling_range, trip_meter, range_while_charging, another_vehicle, two_at_once, still_there):
            with self.subTest(case.__name__):
                case()
                self.assertEqual(await self.names(), [ODO])
                clear()
                await self.changed()
        self.states[self.OLD] = state("unavailable", restored=True)  # what the registry leaves of a sensor that is gone
        self.odometer(self.OLD, 4, 1000.0)
        self.assertEqual(await self.names(), [ODO, self.OLD], "the same data without the fault is accepted")

    async def test_the_older_names_are_looked_for_once_and_then_kept(self):
        self.odometer(ODO, 6, self.odometer(self.OLD, 4, 1000.0))
        with patch.object(Database, "older_odometers", autospec=True, side_effect=Database.older_odometers) as lookup:
            for day in (4, 5, 6):
                await self.result("trips_list", {"start_time": self.day(0, date=(2026, 5, day)), "end_time": self.day(12, date=(2026, 5, day))})
            self.assertEqual(lookup.call_count, 1)
        self.runtime.names = names.EntityNames(self.runtime)  # a restart
        self.runtime.signal_revision += 1
        self.assertEqual((len(await self.month()), await self.names()), (4, [ODO, self.OLD]))

    async def test_an_odometer_without_a_reading_yet_is_asked_again(self):
        km = self.odometer(self.OLD, 4, 1000.0)
        self.store(ODO, [(self.day(8, date=(2026, 5, 6)), "unavailable")], "km")
        self.assertEqual(await self.month(), [])
        self.odometer(ODO, 6, km, hours=(17,))
        self.runtime.signal_revision += 1
        self.assertEqual(len(await self.month()), 3)

    async def test_a_rename_keeps_every_reading(self):
        self.drive(self.day(8), 10.0)
        self.drive(self.day(17), 10.0, 1010.0, 70, 60)
        before = await self.month()
        registry = self.hass.registry = Registry(*(Registry.entry(entity, key) for entity, key in (
            (ODO, "total_odometer"), (POW, "power_status"), (BATT, "battery_level"))))
        await self.runtime.names.sync()
        renamed = {"odo": "sensor.new_km", "pow": "sensor.new_power", "batt": "sensor.new_level"}
        for role, new in renamed.items():
            registry.rename(self.runtime.entities[role], new)
        self.runtime.entities.update(renamed)
        self.states.update({entity: state(1) for entity in renamed.values()})
        self.assertEqual(await self.runtime.names.sync((), self.day(20)), {ODO: "sensor.new_km", POW: "sensor.new_power", BATT: "sensor.new_level"})
        after = await self.month()
        self.assertEqual(after, before)
        self.assertEqual((after[0]["battery_start"], after[0]["battery_end"], after[0]["start_exact"]), (80, 70, True))


class HybridTests(Backend):
    fuel = True

    async def test_petrol_comes_from_the_refuelling_source_and_a_refuelling_cuts_the_trip(self):
        start = self.day(8, 0)
        rows = drive(start, 20, 60)
        again = drive(rows[-1][0] + 4 * 60, 15, 60, 1020.0)
        self.store(ODO, [(start - 60, 1000.0), *rows, *again], "km")
        self.store(BATT, [(start - 60, 20)], "%")
        self.store(FUEL, [(start - 60, 10.0), (rows[-1][0], 8.0), (again[0][0], 45.0), (again[-1][0], 44.0)], "L")
        with self.db.connect() as conn:
            self.db.upsert_detected(conn, "car", {"id": "refuel-1", "t": again[0][0], "volume_before": 8.0, "volume_after": 45.0, "litres_estimated": 37.0}, "confirmed")
        found = await self.result("trips_list", {"start_time": self.day(0), "end_time": self.day(12)})
        self.assertEqual([(trip["km"], trip["fuel_used"]) for trip in found["rows"]], [(20.0, 2.0), (15.0, 1.0)])
        self.assertEqual((found["has_fuel"], found["rows"][0]["l_per_100km"]), (True, 10.0))


class YearTests(Backend):
    async def test_a_year_of_readings_stays_fast(self):
        first = datetime(2025, 5, 5, tzinfo=timezone.utc)
        odometer, km, power, battery = [], 1000.0, [], []
        for day in range(365):
            level = 80
            for hour in (7, 12, 16, 19):  # four trips of half an hour, a reading every 25 seconds
                start = (first + timedelta(days=day, hours=hour)).timestamp()
                rows = drive(start, 22.5, 45, km)
                odometer += rows
                power += [(start, "on"), (rows[-1][0], "off")]
                for i in range(0, len(rows), 8):
                    level -= 1
                    battery.append((rows[i][0], level))
                km = rows[-1][1]
        self.store(ODO, odometer, "km")
        self.store(POW, power)
        self.store(BATT, battery, "%")
        now = (first + timedelta(days=365)).timestamp()
        while self.db.maintain_storage("car", now=now, limit=256)["more"]:
            pass
        start = first.timestamp()
        clock = time.perf_counter()
        found = await self.result("trips_list", {"start_time": start, "end_time": start + 366 * 86400})
        year = time.perf_counter() - clock
        self.assertEqual(found["totals"]["trips"], 4 * 365)
        clock = time.perf_counter()
        await self.result("trips_list", {"start_time": now - 7 * 86400, "end_time": now})
        week = time.perf_counter() - clock
        self.measured = (len(odometer), round(year, 2), round(week, 3))
        print("\n%d odometer readings: a year in %.2f s, a week in %.3f s, answer %d kB" % (*self.measured, len(json.dumps(found)) // 1024))
        self.assertLess(year, 15, "a year must stay far below the time a card waits")
        self.assertLess(week, 3)


if __name__ == "__main__":
    unittest.main()

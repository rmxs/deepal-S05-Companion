"""Saved positions of a drive: off by default, only the car's own tracker, private everywhere. All places are invented."""
import asyncio
from contextlib import closing
from datetime import datetime, timezone
import importlib
import json
import math
from pathlib import Path
import sqlite3
import struct
import tempfile
import types
import unittest
from unittest.mock import patch

import ha_fixtures
import test_trips_backend as backend
from test_api import Connection, Database

trips = backend.trips
diagnostics = importlib.import_module("companion_api_test.diagnostics")
ODO, POW, BATT = backend.ODO, backend.POW, backend.BATT
CAR, PHONE = "device_tracker.s05_location", "device_tracker.s05_phone"
LAT, LON = 41.12345, 23.54321  # an invented place; the tests look for these digits wherever nothing private may appear
NORTH = 1 / 111195  # degrees of latitude in one metre


def entry(entity_id, platform="deepal", device_id="device", **more):
    return types.SimpleNamespace(entity_id=entity_id, platform=platform, device_id=device_id, translation_key=None, **{"disabled_by": None, "hidden_by": None, **more})


def tracker(lat, lon, value="not_home", **attributes):
    return backend.state(value, latitude=lat, longitude=lon, source_type="gps", **attributes)


class FixTests(unittest.TestCase):
    NOW = datetime(2026, 5, 4, 8, 0, tzinfo=timezone.utc).timestamp()

    def test_a_usable_fix_is_rounded_to_about_a_metre(self):
        self.assertEqual(trips.fix(tracker(41.1234567, 23.7654321), self.NOW), (self.NOW, 41.12346, 23.76543))
        seen = datetime.fromtimestamp(self.NOW - 60, timezone.utc)
        self.assertEqual(trips.fix(tracker(LAT, LON, gps_updated=seen.isoformat()), self.NOW)[0], self.NOW - 60)
        self.assertEqual(trips.fix(tracker(LAT, LON, last_seen=seen), self.NOW)[0], self.NOW - 60)
        self.assertEqual(trips.fix(tracker(0.0, 23.5), self.NOW)[1:], (0, 23.5), "the equator is a place")

    def test_what_is_not_a_place_the_car_is_at_now_is_refused(self):
        old = datetime.fromtimestamp(self.NOW - 3600, timezone.utc).isoformat()
        for name, state in {
            "missing": None, "unavailable": tracker(LAT, LON, "unavailable"), "unknown": tracker(LAT, LON, "unknown"),
            "no coordinates": tracker(None, None), "text": tracker("north", LON), "flag": tracker(True, LON), "not finite": tracker(math.nan, LON),
            "out of range": tracker(91, LON), "zero zero": tracker(0, 0), "almost zero": tracker(0.0002, -0.0003),
            "restored": tracker(LAT, LON, restored=True), "uncertain": tracker(LAT, LON, gps_accuracy=900), "stale": tracker(LAT, LON, last_seen=old),
        }.items():
            self.assertIsNone(trips.fix(state, self.NOW), name)
        router = tracker(LAT, LON)
        router.attributes["source_type"] = "router"
        self.assertIsNone(trips.fix(router, self.NOW))


class LineTests(unittest.TestCase):
    @staticmethod
    def run_line(points):
        line, kept = trips.Line(), []
        for point in points:
            kept += line.add(point)
        return kept + line.finish()

    def test_a_straight_road_needs_few_points_and_a_corner_keeps_its_own(self):
        straight = [(i * 5, LAT + i * 50 * NORTH, LON) for i in range(100)]  # 50 m every 5 s
        kept = self.run_line(straight)
        self.assertLess(len(kept), 8)
        self.assertEqual((kept[0], kept[-1]), (straight[0], straight[-1]))
        corner = straight[:31] + [(150 + i * 5, straight[30][1], LON + i * 60 * NORTH) for i in range(1, 20)]
        self.assertIn(straight[30], self.run_line(corner))

    def test_there_and_back_keeps_the_far_end(self):
        points = [(0, LAT, LON), (20, LAT + 200 * NORTH, LON), (40, LAT, LON)]
        self.assertEqual(self.run_line(points), points)

    def test_wander_repeats_and_late_points_are_dropped(self):
        points = [(0, LAT, LON), (5, LAT + 4 * NORTH, LON), (10, LAT, LON), (4, LAT + 300 * NORTH, LON), (10, LAT + 300 * NORTH, LON)]
        self.assertEqual(self.run_line(points), points[:1])

    def test_an_impossible_jump_is_dropped_and_a_real_move_after_a_gap_is_kept(self):
        points = [(0, LAT, LON), (25, LAT + 300 * NORTH, LON), (50, LAT + 2, LON), (75, LAT + 600 * NORTH, LON)]
        self.assertNotIn(points[2], self.run_line(points))
        self.assertIn(points[3], self.run_line(points))
        wrong_start = [(0, LAT + 2, LON), (25, LAT, LON), (50, LAT + 300 * NORTH, LON), (75, LAT + 600 * NORTH, LON)]
        self.assertIn(wrong_start[1], self.run_line(wrong_start), "the place the next fixes agree with wins")
        tunnel = [(0, LAT, LON), (1200, LAT + .2, LON)]  # 22 km in 20 minutes
        self.assertEqual(self.run_line(tunnel), tunnel)


class Recording(backend.Backend):
    """The recorder on a double of Home Assistant's event helpers and entity registry, with a clock the test moves."""

    async def asyncSetUp(self):
        saved = ha_fixtures.snapshot()
        self.addCleanup(ha_fixtures.restore, saved)
        await super().asyncSetUp()
        self.registry = {CAR: entry(CAR), PHONE: entry(PHONE, "mobile_app"), "device_tracker.other": entry("device_tracker.other", device_id="else"),
                         "person.owner": entry("person.owner", "person")}
        self.hass.registry = types.SimpleNamespace(entities=self.registry)
        ha_fixtures.stub("homeassistant.helpers.entity_registry", async_get=lambda hass: hass.registry,
                         async_entries_for_device=lambda registry, device, include_disabled_entities=False: [e for e in registry.entities.values() if e.device_id == device])
        self.followed, self.cancelled = [], 0

        def track(hass, ids, action):
            self.followed.append((set(ids), action))
            return self.cancel
        ha_fixtures.stub("homeassistant.helpers.event", async_track_state_change_event=track, async_track_time_interval=lambda hass, action, every: self.cancel)
        self.tasks = []
        self.hass.async_create_task = lambda job: self.tasks.append(asyncio.ensure_future(job)) or self.tasks[-1]
        self.now = self.day(8, 0)
        clock = patch.object(trips.time, "time", lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)
        self.states.update({ODO: backend.state(1000.0, unit_of_measurement="km"), POW: backend.state("off"), CAR: tracker(LAT, LON)})
        self.positions = self.runtime.trips.positions
        await self.runtime.trips.start()

    def cancel(self):
        self.cancelled += 1

    def report(self, entity, state):
        self.states[entity] = state
        if self.followed and entity in self.followed[-1][0] and self.positions.on:
            self.followed[-1][1](types.SimpleNamespace(data={"entity_id": entity, "new_state": state}))

    def points(self):
        with closing(sqlite3.connect(self.path)) as conn:
            return conn.execute("SELECT t,lat,lon FROM positions ORDER BY t").fetchall()

    async def switch(self, on):
        return await self.result("trips_positions_set", {"on": on}, Connection())

    async def drive_north(self, steps=20, km=1000.0, metres=300):
        """A drive with a turn half way: the odometer and the tracker report every 25 seconds."""
        self.report(POW, backend.state("on"))
        lat, lon = LAT, LON
        for i in range(steps):
            self.now += 25
            km = round(km + metres / 1000, 1)
            lat, lon = (lat + metres * NORTH, lon) if i < steps / 2 else (lat, lon + metres * NORTH)
            self.report(CAR, tracker(lat, lon))
            self.report(ODO, backend.state(km, unit_of_measurement="km"))
        self.now += 20
        self.report(POW, backend.state("off"))
        self.now += 60
        await self.positions._tick()
        await asyncio.gather(*self.tasks)
        return km


class RecorderTests(Recording):
    async def test_nothing_is_saved_until_an_administrator_turns_it_on(self):
        view = await self.result("trips_positions_get")
        self.assertEqual(view, {"on": False, "supported": True, "reports": True, "saved": False, "retention_days": 90, "can_edit": False})
        self.states[CAR] = backend.state("unknown")
        self.assertEqual([(await self.result("trips_positions_get"))[key] for key in ("supported", "reports")], [True, False], "an entity that sends no place")
        self.states.pop(CAR)
        self.assertFalse((await self.result("trips_positions_get"))["reports"])
        self.states[CAR] = tracker(LAT, LON)
        await self.drive_north()
        self.assertEqual((self.points(), self.followed), ([], []), "nothing is even listened to while it is off")

    async def test_a_drive_is_saved_thinned_from_the_first_to_the_last_place(self):
        self.assertTrue((await self.switch(True))["on"])
        self.assertEqual(self.followed[-1][0], {CAR, ODO, POW}, "never a phone, a person or another car")
        self.report(CAR, tracker(LAT + 5 * NORTH, LON))
        await self.drive_north()
        saved = self.points()
        self.assertGreaterEqual(len(saved), 5)
        self.assertLess(len(saved), 15)
        self.assertLess(trips.distance((0, *saved[0][1:]), (0, LAT, LON)), 400)
        end = self.states[CAR].attributes
        self.assertLess(trips.distance((0, *saved[-1][1:]), (0, end["latitude"], end["longitude"])), 2, "the line ends where the car stands")

    async def test_a_parked_car_saves_nothing(self):
        await self.switch(True)
        await self.drive_north()
        before = self.points()
        for i in range(10):
            self.now += 300
            self.report(CAR, tracker(LAT + i * 100 * NORTH, LON))  # towed, or a wandering fix
            await self.positions._tick()
        self.assertEqual(self.points(), before)

    async def test_kilometres_reported_late_by_a_parked_car_are_not_a_drive(self):
        await self.switch(True)
        self.now += 3600
        self.report(CAR, tracker(LAT + .1, LON))
        self.report(ODO, backend.state(1012.0, unit_of_measurement="km"))  # driven while the car was not reporting; it is off again
        self.report(CAR, tracker(LAT + .1, LON + 100 * NORTH))
        self.now += 600
        await self.positions._tick()
        self.assertEqual(self.points(), [])

    async def test_a_power_status_that_stays_off_does_not_lose_the_drive(self):
        await self.switch(True)
        for i in range(1, 6):
            self.now += 25
            self.report(CAR, tracker(LAT + i * 300 * NORTH, LON))
            self.report(ODO, backend.state(1000 + i * .3, unit_of_measurement="km"))
        self.now += 600
        await self.positions._tick()
        self.assertGreaterEqual(len(self.points()), 2)

    async def test_invalid_places_in_the_middle_of_a_drive_are_left_out(self):
        await self.switch(True)
        self.report(POW, backend.state("on"))
        for i, place in enumerate((tracker(LAT, LON), tracker(0, 0), tracker(LAT, LON, "unavailable"), tracker(LAT + 3, LON), tracker(LAT + 900 * NORTH, LON))):
            self.now += 25
            self.report(ODO, backend.state(1000.2 + i * .2, unit_of_measurement="km"))
            self.report(CAR, place)
        self.now += 600
        await self.positions._tick()
        self.assertEqual([row[1:] for row in self.points()], [(LAT, LON), (round(LAT + 900 * NORTH, 5), LON)])

    async def test_switching_off_stops_saving_and_keeps_what_exists(self):
        await self.switch(True)
        km = await self.drive_north()
        saved = self.points()
        view = await self.switch(False)
        self.assertEqual((view["on"], view["saved"], self.cancelled), (False, True, 2), "the listeners are gone")
        self.now += 3600
        await self.drive_north(km=km)
        self.assertEqual(self.points(), saved)
        self.assertEqual(self.db.add_positions("car", [(self.now, LAT, LON, "car")]), 0, "a late write finds the switch off")

    async def test_the_switch_survives_a_restart(self):
        await self.switch(True)
        await self.runtime.trips.stop()
        again = trips.Trips(self.runtime)
        await again.start()
        self.assertEqual((again.positions.on, again.positions.entity), (True, CAR))

    async def test_stopping_writes_the_points_still_in_memory(self):
        await self.switch(True)
        self.report(POW, backend.state("on"))
        for i in range(1, 4):
            self.now += 25
            self.report(ODO, backend.state(1000 + i * .3, unit_of_measurement="km"))
            self.report(CAR, tracker(LAT + i * 300 * NORTH, LON))
        self.assertEqual(self.points(), [])
        await self.runtime.trips.stop()
        self.assertGreaterEqual(len(self.points()), 2)

    async def test_a_failed_write_is_tried_again_and_its_log_line_holds_no_place(self):
        await self.switch(True)
        real, fail = self.hub.db, [True]

        async def db(method, *args):
            if method == "add_positions" and fail[0]:
                raise sqlite3.OperationalError("locked at %s" % (args,))
            return await real(method, *args)
        self.hub.db = db
        with self.assertLogs(trips._LOGGER.name, "WARNING") as logged:
            await self.drive_north()
        self.assertNotIn("41.1", " ".join(logged.output))
        self.assertEqual(self.points(), [])
        fail[0] = False
        await self.positions._tick()
        self.assertGreaterEqual(len(self.points()), 5)

    async def test_only_the_cars_own_tracker_counts(self):
        self.assertEqual(self.positions.find(), CAR)
        self.registry["device_tracker.second"] = entry("device_tracker.second")
        self.assertEqual(self.positions.find(), "", "two equal trackers: nothing is guessed")
        self.runtime.config["location_entity"] = "device_tracker.second"
        self.assertEqual(self.positions.find(), "device_tracker.second")
        self.runtime.config["location_entity"] = PHONE
        self.assertEqual(self.positions.find(), "", "a phone chosen for the card's map is still never saved")
        for own in ({"disabled_by": "user"}, {"hidden_by": "user"}, {"platform": "mobile_app"}, {"device_id": "else"}):
            self.registry.clear()
            self.registry[CAR] = entry(CAR, **own)
            self.assertEqual(self.positions.find(), "", own)

    async def test_a_car_without_a_position_cannot_turn_it_on(self):
        self.registry.pop(CAR)
        self.runtime.trips.refresh()
        self.assertFalse((await self.result("trips_positions_get"))["supported"])
        refused = await self.ask("trips_positions_set", {"on": True}, Connection())
        self.assertEqual([code for code, _ in refused.errors], ["invalid_format"])
        self.assertFalse((await self.switch(False))["on"])


class PrivacyTests(Recording):
    async def test_only_an_administrator_switches_and_deletes(self):
        for op, data in (("trips_positions_set", {"on": True}), ("trips_positions_delete", {})):
            self.assertEqual([code for code, _ in (await self.ask(op, data)).errors], ["unauthorized"], op)
        self.assertFalse(self.positions.on)
        for bad in ({}, {"on": 1}, {"on": "true"}, {"on": None}):
            self.assertEqual([code for code, _ in (await self.ask("trips_positions_set", bad, Connection())).errors], ["invalid_format"], bad)

    async def recorded(self):
        """A trip in the archive with its line saved; returns the period of its day."""
        await self.switch(True)
        begin = self.now
        km = await self.drive_north()
        rows = [(begin + 25 * (i + 1), round(1000 + (i + 1) * .3, 1)) for i in range(20)]
        self.store(ODO, [(begin - 600, 1000.0), *rows], "km")
        self.store(POW, [(begin - 600, "off"), (begin, "on"), (rows[-1][0] + 20, "off")])
        self.assertEqual(km, rows[-1][1])
        self.runtime.signal_revision += 1
        return {"start_time": self.day(0), "end_time": self.day(23)}

    async def test_the_line_belongs_to_its_trip_and_the_list_only_says_that_it_exists(self):
        period = await self.recorded()
        listed = await self.result("trips_list", period)
        self.assertEqual([(trip["km"], trip["has_line"]) for trip in listed["rows"]], [(6.0, True)])
        self.assertNotIn("41.1", json.dumps(listed))
        self.assertNotIn("41.1", json.dumps(await self.result("trips_today")))
        one = await self.result("trips_get", {"id": listed["rows"][0]["id"]})
        self.assertEqual([tuple(point) for point in one["line"]], self.points())
        self.assertTrue(one["trip"]["has_line"])

    async def test_a_line_says_whether_the_car_or_the_phone_gave_it(self):
        period = await self.recorded()

        async def told():
            row = (await self.result("trips_list", period))["rows"][0]
            one = (await self.result("trips_get", {"id": row["id"]}))["trip"]
            last = (await self.result("trips_today"))["last"]
            self.assertEqual({row["line_from"], one["line_from"], last["line_from"]}, {row["line_from"]}, "the same in every answer")
            return row["has_line"], row["line_from"]

        def source(sql, *values):
            with self.db.connect() as conn:
                conn.execute("UPDATE positions SET source=" + sql, values)
        self.assertEqual(await told(), (True, "car"), "the car's own tracker")
        source("'phone'")
        self.assertEqual(await told(), (True, "phone"))
        source("CASE WHEN t=(SELECT MAX(t) FROM positions) THEN 'phone' ELSE 'car' END")
        self.assertEqual(await told(), (True, "both"), "the phone took over on the way")
        source("CASE WHEN t=(SELECT MAX(t) FROM positions) THEN 'phone' END")
        self.assertEqual(await told(), (True, None), "partly from before it was saved: nothing is claimed")

    async def test_the_tracker_of_the_phone_position_names_its_source_point_by_point(self):
        await self.switch(True)
        self.report(POW, backend.state("on"))
        for i in range(8):
            self.now += 25
            self.report(CAR, tracker(LAT + i * 300 * NORTH, LON + (i % 2) * 200 * NORTH, position_from="car" if i < 4 else "phone"))
            self.report(ODO, backend.state(round(1000.3 + i * .3, 1), unit_of_measurement="km"))
        await self.runtime.trips.stop()
        with closing(sqlite3.connect(self.path)) as conn:
            saved = [source for source, in conn.execute("SELECT source FROM positions ORDER BY t")]
        self.assertEqual((saved, set(saved)), (sorted(saved), {"car", "phone"}))
        self.assertEqual(trips.position_from(tracker(LAT, LON, position_from="elsewhere")), "car", "only the two known words count")

    async def test_a_user_without_the_tracker_sees_the_trip_but_no_line(self):
        period = await self.recorded()
        plain = Connection(admin=False)
        plain.user.permissions.check_entity = lambda entity, rule: entity != CAR
        listed = await self.result("trips_list", period, plain)
        self.assertEqual([(trip["km"], trip["has_line"], trip["line_from"]) for trip in listed["rows"]], [(6.0, False, None)])
        plain.results.clear()
        one = await self.result("trips_get", {"id": listed["rows"][0]["id"]}, plain)
        self.assertEqual((one["line"], one["trip"]["has_line"]), (None, False))
        self.registry.clear()
        self.runtime.trips.refresh()  # the tracker is gone: its old rule still holds
        plain.results.clear()
        self.assertIsNone((await self.result("trips_get", {"id": listed["rows"][0]["id"]}, plain))["line"])

    async def test_delete_removes_every_place_also_from_the_file(self):
        period = await self.recorded()
        needle = struct.pack(">d", self.points()[2][1])  # how SQLite stores the number
        self.assertTrue(any(needle in Path(name).read_bytes() for name in (self.path, self.path + "-wal") if Path(name).exists()))
        deleted = await self.result("trips_positions_delete", {}, Connection())
        self.assertGreaterEqual(deleted["deleted"], 5)
        self.assertEqual((deleted["on"], deleted["saved"], self.points()), (True, False, []), "the switch stays as it was")
        self.assertFalse(any(needle in Path(name).read_bytes() for name in (self.path, self.path + "-wal") if Path(name).exists()))
        self.assertEqual([(trip["km"], trip["has_line"]) for trip in (await self.result("trips_list", period))["rows"]], [(6.0, False)], "the trip itself stays")

    async def test_old_places_are_removed_after_the_retention_also_while_off(self):
        await self.switch(True)
        day = 86400
        self.db.add_positions("car", [(self.now - age * day, LAT, LON, "car") for age in (91, 89, 0)])
        await self.switch(False)
        self.assertEqual(self.db.purge_positions("car", self.now), 1)
        self.assertEqual([row[0] for row in self.points()], [self.now - 89 * day, self.now])

    async def test_removing_the_vehicle_removes_its_places_and_nothing_else(self):
        self.db.ensure_vehicle("other", "Other", {"prefix": "x", "battery_entity": "sensor.x", "entities": {}})
        self.db.save_session("car", {"id": "s1", "s": 1000, "e": 2000, "live": False})
        await self.switch(True)
        self.db.add_positions("car", [(1.0, LAT, LON, "car"), (2.0, LAT, LON, "phone")])
        self.db.put("other", trips.POSITION_KEY, {"on": True})
        self.db.add_positions("other", [(1.0, LAT, LON, "car")])
        self.db.forget_positions("car")
        self.assertEqual((self.db.position_switch("car"), self.db.has_positions("car")), ({"on": False, "entity": ""}, False))
        self.assertEqual([s["id"] for s in self.db.sessions("car")], ["s1"])
        self.assertTrue(self.db.has_positions("other"))

    async def test_exports_diagnostics_and_shared_answers_carry_no_place(self):
        await self.recorded()
        self.hub.vehicles["car"].charger_limit = None
        report = await diagnostics.async_get_config_entry_diagnostics(self.hass, types.SimpleNamespace(unique_id="car"))
        shared = [report, self.db.export("car"), self.db.list_vehicles(), self.db.config("car"), self.db.storage_stats(),
                  (await self.ask("export", {}, Connection())).results, (await self.ask("config_get", {}, Connection())).results]
        for part in shared:
            text = json.dumps(part, default=str)
            self.assertNotIn("41.1", text)
            self.assertNotIn(trips.POSITION_KEY, text)
        history = (await self.ask("history", {"entity_ids": [CAR], "start_time": self.day(0), "end_time": self.day(23)}, Connection())).results[0]
        self.assertEqual(history, {CAR: []}, "the tracker never enters the archive of readings")
        target = str(Path(self.tmp.name) / "copy.sqlite")
        self.db.backup(target)  # the local backup stays beside the archive and is complete, like receipts and notifications
        self.assertEqual(Database(target).line("car", 0, self.now), self.db.line("car", 0, self.now))

    async def test_deleting_the_lines_also_cleans_the_local_backup(self):
        await self.recorded()
        path = Path(self.db.path)
        copy = path.with_name(path.stem + ".backup" + path.suffix)
        self.db.backup(str(copy))
        with self.db.connect() as db:
            readings = db.execute("SELECT count(*) FROM readings").fetchone()[0]
        self.assertTrue(Database(str(copy)).has_positions("car"))
        self.assertGreater((await self.result("trips_positions_delete", {}, Connection()))["deleted"], 0)
        with closing(sqlite3.connect(copy)) as db:
            self.assertEqual([db.execute("SELECT count(*) FROM " + table).fetchone()[0] for table in ("positions", "readings")], [0, readings])

    async def test_a_line_that_could_not_be_saved_does_not_come_back_after_a_delete(self):
        await self.recorded()
        positions, ask = self.runtime.trips.positions, self.hub.db
        going, wait = asyncio.Event(), asyncio.Event()

        async def broken(name, *args):
            if name == "add_positions":
                going.set()
                await wait.wait()
                raise sqlite3.OperationalError("locked")
            return await ask(name, *args)
        positions.waiting = [(self.now, 41.1, 24.1, "car"), (self.now + 5, 41.2, 24.2, "car")]
        with patch.object(self.hub, "db", broken):
            writing = asyncio.create_task(positions.flush())
            await going.wait()
            deleting = asyncio.create_task(positions.delete())
            await asyncio.sleep(0)
            wait.set()
            await asyncio.gather(writing, deleting)
        await positions.flush()
        self.assertFalse(self.db.has_positions("car"))


class SourceColumnTests(Recording):
    async def test_an_archive_from_before_the_source_keeps_its_trips_and_lines_without_a_badge(self):
        await self.switch(True)
        begin = self.now
        await self.drive_north()
        rows = [(begin + 25 * (i + 1), round(1000 + (i + 1) * .3, 1)) for i in range(20)]
        self.store(ODO, [(begin - 600, 1000.0), *rows], "km")
        self.store(POW, [(begin - 600, "off"), (begin, "on"), (rows[-1][0] + 20, "off")])
        points, period = self.points(), {"start_time": self.day(0), "end_time": self.day(23)}
        with self.db.connect() as conn:  # the table as build 20261228-05 made it, with the same points
            conn.executescript("""ALTER TABLE positions RENAME TO new;
                CREATE TABLE positions (vehicle TEXT NOT NULL REFERENCES vehicles(id), t REAL NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
                    PRIMARY KEY(vehicle,t)) WITHOUT ROWID;
                INSERT INTO positions SELECT vehicle,t,lat,lon FROM new; DROP TABLE new;""")
        self.db.initialize()
        self.db.initialize()  # every reload checks the schema again
        self.assertEqual((self.db.schema_version(), self.points()), (4, points), "every point is still there")
        listed = (await self.result("trips_list", period))["rows"]
        self.assertEqual([(trip["km"], trip["has_line"], trip["line_from"]) for trip in listed], [(6.0, True, None)])
        self.assertEqual([tuple(point) for point in (await self.result("trips_get", {"id": listed[0]["id"]}))["line"]], points)
        with self.db.connect() as conn:  # an older Companion opens the archive again and saves the way it did
            conn.execute("INSERT OR IGNORE INTO positions(vehicle,t,lat,lon) VALUES('car',1,?,?)", (LAT, LON))
        self.assertEqual(len(self.points()), len(points) + 1)


class MigrationTests(unittest.TestCase):
    def test_a_version_three_archive_gets_the_table_and_keeps_its_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = str(Path(tmp) / "archive.sqlite")
            db = Database(path)
            db.initialize()
            db.ensure_vehicle("car", "Car", {"prefix": "s05", "battery_entity": BATT, "powertrain": "phev"})
            view = db.list_vehicles()[0]["views"][0]["id"]
            db.patch_config("car", view, {"car_color": "blue", "location_on": True})
            costs = {"profiles": [], "sessions": {"1": {"total": 3}}}
            db.put("car", "costs", costs)
            db.save_session("car", {"id": "s1", "s": 1000, "e": 2000, "live": False})
            db.sample("car", ODO, 100, 1000.0, "km")
            refuel = db.create_refuel("car", 1_780_000_000_000, 25, 50.0, "EUR", True)["row"]
            with db.connect() as conn:  # an archive as 2.1.3 wrote it
                conn.execute("DROP TABLE positions")
                conn.execute("PRAGMA user_version=3")
            before = db.config("car", view)
            upgraded = Database(path)
            upgraded.initialize()
            upgraded.initialize()  # every reload checks the schema again
            self.assertEqual(upgraded.schema_version(), 4)
            self.assertEqual(upgraded.config("car", view), before)
            self.assertEqual((upgraded.get("car", "costs"), [s["id"] for s in upgraded.sessions("car")]), (costs, ["s1"]))
            self.assertEqual([row["id"] for row in upgraded.refuels("car", 0)], [refuel["id"]])
            self.assertEqual(upgraded.history("car", [ODO], 0, 200)[ODO], [{"lu": 100, "s": "1000.0"}])
            self.assertEqual((upgraded.position_switch("car"), upgraded.has_positions("car")), ({"on": False, "entity": ""}, False), "an upgrade never turns it on")


if __name__ == "__main__":
    unittest.main()

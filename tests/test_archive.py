"""Database, restart and pricing checks runnable without a Home Assistant installation."""
import copy
from contextlib import closing
import importlib
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import types
import unittest

ROOT = Path(__file__).resolve().parents[1]
package = types.ModuleType("companion_test")
package.__path__ = [str(ROOT / "custom_components" / "deepal_companion")]
sys.modules["companion_test"] = package
Database = importlib.import_module("companion_test.database").Database
ChargingEngine = importlib.import_module("companion_test.charging").ChargingEngine
calculate = importlib.import_module("companion_test.pricing").calculate
HISTORY_POINT_BUDGET = importlib.import_module("companion_test.database").HISTORY_POINT_BUDGET


class ArchiveTests(unittest.TestCase):
    def test_database_sorts_all_records_before_selecting_a_page(self):
        rows=[]
        for index, cost in enumerate([5, 0, None, 5, 30, 1, None, 8, 2, 30, 3, 4]):
            row={"id": str(index), "s": 1000000+index*100000, "e": 1050000+index*100000, "live": False, "pricing": {"cost": cost}}
            self.db.save_session("one", row)
            rows.append(row)
        self.db.index_session_costs("one", rows)
        for order in ("newest", "oldest", "highest", "lowest"):
            found, cursor=[],None
            while True:
                page=self.db.session_page("one", cursor, limit=5, sort=order)
                found.extend(row["id"] for row in page["rows"])
                if not page["has_more"]:
                    break
                cursor=page["next_before"]
            if order in {"newest", "oldest"}:
                expected=sorted(rows,key=lambda row:row["s"],reverse=order=="newest")
            else:
                expected=sorted(rows,key=lambda row:(row["pricing"]["cost"] is None, (-(row["pricing"]["cost"] or 0) if order=="highest" else row["pricing"]["cost"] or 0),-row["s"]))
            self.assertEqual(found,[row["id"] for row in expected],order)
            self.assertEqual(len(set(found)),12)

    def test_location_filter_applies_before_pagination_and_keeps_unassigned_separate(self):
        costs = self.db.get("one", "costs")
        for index in range(12):
            start = 1000000+index*100000
            self.db.save_session("one", {"id": str(index), "s": start, "e": start+50000, "live": False})
            if index < 10:
                costs["sessions"][str(start//1000)] = {"profile": {"id": "work" if index < 6 else "old_location", "name": "Work" if index < 6 else "Old location"}}
        self.db.put("one", "costs", costs)
        first = self.db.session_page("one", location="work")
        second = self.db.session_page("one", first["next_before"], location="work")
        self.assertEqual(first["total"], 6)
        self.assertEqual(len(first["rows"]), 5)
        self.assertEqual(len(second["rows"]), 1)
        self.assertEqual(self.db.session_page("one", location="__unset__")["total"], 2)
        self.assertEqual(self.db.session_page("one", location="old_location")["total"], 4)
        self.assertIn("old_location", [item["id"] for item in first["locations"]])
        self.assertEqual(self.db.session_page("one", location="missing")["rows"], [])

    def test_session_pages_use_stable_cursors_and_do_not_repeat_rows(self):
        for index in range(12):
            self.db.save_session("one", {"id": str(index), "s": 1000000+index*100000, "e": 1050000+index*100000, "live": False})
        first = self.db.session_page("one")
        self.assertEqual(len(first["rows"]), 5)
        self.assertEqual(first["total"], 12)
        self.assertTrue(first["has_more"])
        second = self.db.session_page("one", first["next_before"])
        third = self.db.session_page("one", second["next_before"])
        self.assertEqual(len(third["rows"]), 2)
        self.assertFalse(third["has_more"])
        self.assertEqual(len({row["id"] for page in (first,second,third) for row in page["rows"]}), 12)

    def test_recovered_sessions_survive_recorder_loss_without_duplicates(self):
        row = {"s": 1000000, "e": 2000000, "from": 20, "to": 80, "kwh": 11.04, "capacity": 18.4,
               "pricing": {"energy": 12.2, "cost": 3.66, "estimated": False}, "assignment": None}
        self.assertEqual(self.db.import_sessions("one", [row]), 1)
        self.assertEqual(self.db.import_sessions("one", [row]), 0)
        self.assertEqual(self.db.import_sessions("one", [{**row, "s": 1100000}]), 0)
        with self.db.connect() as db:
            db.execute("DELETE FROM readings")
        reopened = Database(self.path)
        rows = reopened.sessions("one")
        self.assertEqual(len(rows), 1)
        self.assertNotIn("recovered_pricing", rows[0])  # the backend prices recovered charges itself
        self.assertEqual(rows[0]["origin"], "recorder")

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = str(Path(self.tmp.name) / "archive.sqlite")
        self.db = Database(self.path)
        self.db.initialize()
        self.source = {"prefix": "s05", "battery_entity": "sensor.s05_battery_level",
                       "entities": {"sensor.battery_level": "sensor.s05_battery_level"}}
        self.db.ensure_vehicle("one", "\u03a4\u03bf \u03b1\u03c5\u03c4\u03bf\u03ba\u03af\u03bd\u03b7\u03c4\u03cc \u03bc\u03bf\u03c5", self.source)
        self.views = self.db.list_vehicles()[0]["views"]

    def tearDown(self):
        self.tmp.cleanup()

    def test_three_independent_views(self):
        ids = [v["id"] for v in self.views]
        for view, space in zip(ids, ("compact", "standard", "airy")):
            self.db.patch_config("one", view, {"hero_space": space})
        self.assertEqual([self.db.config("one", v)["config"]["hero_space"] for v in ids], ["compact", "standard", "airy"])
        self.db.patch_config("one", ids[0], {"car_color": "black"})
        self.assertEqual([self.db.config("one", v)["config"]["car_color"] for v in ids], ["black"] * len(ids), "car colour is the same in every profile")

    def test_common_capacities_and_independent_layout(self):
        self.db.patch_config("one", self.views[0]["id"], {"battery_kwh": 22, "fuel_tank_liters": 51,
                                                         "buttons_hidden": ["honk"], "lvl_green": "#123abc"})
        other = self.db.config("one", self.views[1]["id"])["config"]
        self.assertEqual(other["battery_kwh"], 22)
        self.assertNotIn("buttons_hidden", other)
        self.assertNotIn("lvl_green", other)

    def test_configuration_survives_restart(self):
        view = self.views[0]["id"]
        self.db.patch_config("one", view, {"prefix": "custom", "entities": {"sensor.battery_level": "sensor.custom_batt"},
                                          "images": {"parked": "/local/mycar.webp"}, "car_color": "blue"})
        self.db.ensure_vehicle("one", "Car", self.source)
        result = Database(self.path).config("one", view)["config"]
        self.assertEqual(result["prefix"], "custom")
        self.assertEqual(result["entities"]["sensor.battery_level"], "sensor.custom_batt")
        self.assertEqual(result["car_color"], "blue")
        self.assertNotIn("_configured_prefix", result)

    def test_update_initialize_preserves_all_saved_settings(self):
        for i, view in enumerate(self.views):
            self.db.patch_config("one", view["id"], {"car_color": "white", "hidden": [],
                "lvl_green": "#123abc", "charge_curve": False, "battery_kwh": 22,
                "custom_future_setting": {"enabled": False, "value": 0}, "name": "Custom " + str(i)})
        costs = {"profiles": [], "sessions": {"1700000000": {"profile": {"id": "deleted", "name": "Old Home"}, "total": 0}}}
        notifications = {"enabled": True, "devices": ["notify.my_phone"], "rules": [{"id": "custom", "enabled": False, "title": "My alert"}]}
        notifications["live_charging"] = {"enabled": True, "devices": ["notify.my_phone"], "min_interval": 300, "battery_step": 5, "show_timer": False, "max_age": 1800}
        self.db.put("one", "costs", costs)
        self.db.put("one", "local_notifications", notifications)
        before = [self.db.config("one", v["id"]) for v in self.views]
        with self.db.connect() as connection:
            connection.execute("PRAGMA user_version=1")
        updated = Database(self.path)
        updated.initialize()
        updated.ensure_vehicle("one", "Car", {**self.source, "car_color": "black", "powertrain": "ev"})
        # A vehicle saved before powertrain was stored takes the setup choice; everything else is untouched.
        self.assertEqual([updated.config("one", v["id"]) for v in self.views],
                         [{**b, "config": {**b["config"], "powertrain": "ev"}} for b in before])
        self.assertEqual(updated.get("one", "costs"), costs)
        self.assertEqual(updated.get("one", "local_notifications"), notifications)
        self.assertEqual([v["id"] for v in updated.list_vehicles()[0]["views"]], [v["id"] for v in self.views])

    def test_setup_powertrain_keeps_only_explicit_settings_choice(self):
        # A default "auto" from an older save is not a user choice: the setup type wins.
        self.db.ensure_vehicle("two", "Second", {**self.source, "powertrain": "auto"})
        view = self.db.list_vehicles()[1]["views"][0]["id"]
        self.db.ensure_vehicle("two", "Second", {**self.source, "powertrain": "phev"})
        self.assertEqual(self.db.config("two", view)["config"]["powertrain"], "phev")
        # An explicit Settings choice, including Automatic, survives later setup values.
        self.db.patch_config("two", view, {"powertrain": "auto"})
        self.db.ensure_vehicle("two", "Second", {**self.source, "powertrain": "ev"})
        self.assertEqual(self.db.config("two", view)["config"]["powertrain"], "auto")

    def test_a_vehicle_from_before_the_automatic_background_keeps_black(self):
        ids = [v["id"] for v in self.views]
        sky = lambda: [self.db.config("one", v)["config"].get("hero_sky") for v in ids]  # noqa: E731

        def before_update(view_sky=None):
            with self.db.connect() as db:
                car = json.loads(db.execute("SELECT config FROM vehicles WHERE id='one'").fetchone()[0])
                car = {k: v for k, v in car.items() if k not in ("_sky_auto", "hero_sky")}
                db.execute("UPDATE vehicles SET config=? WHERE id='one'", (json.dumps(car),))
                db.execute("UPDATE views SET config=? WHERE id=?", (json.dumps({"hero_sky": view_sky} if view_sky else {}), ids[1]))

        self.db.ensure_vehicle("one", "Car", self.source)
        self.assertEqual(sky(), [None] * 3, "a new vehicle follows the default, also after a restart")
        before_update()
        self.db.ensure_vehicle("one", "Car", self.source)
        self.assertEqual(sky(), ["off"] * 3, "an older vehicle that never chose a background keeps black")
        self.db.patch_config("one", ids[0], {"hero_sky": "auto"})
        self.db.ensure_vehicle("one", "Car", self.source)
        self.assertEqual(sky(), ["auto"] * 3, "a later choice stays")
        before_update("night")
        self.db.ensure_vehicle("one", "Car", self.source)
        self.assertEqual(sky(), ["night"] * 3, "a choice saved in a profile stays")

    def test_schema_version_is_read_from_the_database(self):
        self.assertEqual(self.db.schema_version(), 4)

    def test_clone_rename_and_delete(self):
        view = self.views[0]["id"]
        self.db.patch_config("one", view, {"car_color": "silver", "hero_style": "carview"})
        clone = self.db.view("one", "create", name="\u0394\u03b5\u03cd\u03c4\u03b5\u03c1\u03b7 \u03ba\u03ac\u03c1\u03c4\u03b1", source=view)["view_id"]
        self.assertEqual(self.db.config("one", clone)["config"]["car_color"], "silver")
        self.db.view("one", "rename", clone, "Renamed")
        self.assertEqual(self.db.config("one", clone)["view_name"], "Renamed")
        self.db.view("one", "delete", clone)
        with self.assertRaises(ValueError):
            self.db.config("one", clone)

    def test_cross_vehicle_view_is_rejected(self):
        self.db.ensure_vehicle("two", "Other", self.source)
        with self.assertRaises(ValueError):
            self.db.patch_config("two", self.views[0]["id"], {"car_color": "red"})

    def test_persistent_readings_and_boundary(self):
        for stamp, state in ((100, 80), (200, 79), (300, 78)):
            self.db.sample("one", "sensor.batt", stamp, state, "%")
        rows = self.db.history("one", ["sensor.batt"], 150, 250)["sensor.batt"]
        self.assertEqual([r["s"] for r in rows], ["80", "79"])
        self.assertEqual(self.db.reading_unit("one", "sensor.batt"), "%")

    def test_archive_and_pricing_not_tied_to_recorder(self):
        session = {"id": "charge", "s": 100000, "e": 4000000, "live": False, "from": 20, "to": 80, "kwh": 11.04}
        self.db.save_session("one", session)
        self.db.put("one", "costs", {"profiles": [], "sessions": {"100": {"profile": {"price": .2}}}})
        reopened = Database(self.path)
        self.assertEqual(reopened.summary("one")["sessions"], 1)
        self.assertEqual(reopened.export("one")["sessions"][0]["kwh"], 11.04)
        self.assertEqual(reopened.get("one", "costs")["sessions"]["100"]["profile"]["price"], .2)

    def test_summary_reads_only_the_count_energy_and_live_sessions(self):
        for ident, kwh, start in (("a", 11.04, 100000), ("b", 3.5, 200000)):
            self.db.save_session("one", {"id": ident, "s": start, "e": start + 1000, "live": False, "kwh": kwh})
        self.db.save_session("one", {"id": "live", "s": 300000, "e": 400000, "live": True, "kwh": 1.0})
        self.db.save_session("one", {"id": "held", "s": 400000, "e": 500000, "live": True, "held": True, "kwh": 2.0})
        self.db.save_session("one", {"id": "deleted", "s": 500000, "e": 600000, "live": False, "kwh": 99.0})
        self.db.delete_session("one", "deleted")
        result = self.db.summary("one")
        self.assertEqual(result["sessions"], 2, "only completed, non-deleted sessions are counted")
        self.assertEqual(result["battery_kwh"], 14.54)
        self.assertEqual(result["active"]["id"], "live")
        self.assertEqual(result["held"]["id"], "held")
        self.assertEqual(self.db.summary("missing")["sessions"], 0)

    def test_upgrade_keeps_a_stored_legacy_charge_target(self):
        self.db.patch_config("one", self.views[0]["id"], {"charge_target": 97})
        with closing(sqlite3.connect(self.path)) as sql:
            sql.execute("PRAGMA user_version=2")
            sql.commit()
        reopened = Database(self.path)
        reopened.initialize()
        self.assertEqual(reopened.config("one")["config"]["charge_target"], 97,
                         "the upgrade never rewrites the stored limit")
        self.assertEqual(reopened.schema_version(), 4)

    def test_sqlite_backup_is_complete(self):
        self.db.put("one", "example", {"unicode": "\u0394\u03bf\u03ba\u03b9\u03bc\u03ae", "color": "#22cc99"})
        target = str(Path(self.tmp.name) / "copy.sqlite")
        self.db.backup(target)
        self.assertEqual(Database(target).get("one", "example")["unicode"], "\u0394\u03bf\u03ba\u03b9\u03bc\u03ae")

    def test_unknown_future_schema_rejected(self):
        with closing(sqlite3.connect(self.path)) as sql:
            sql.execute("PRAGMA user_version=999")
            sql.commit()
        with self.assertRaises(RuntimeError):
            self.db.initialize()

    def test_record_update_is_atomic_on_session_failure(self):
        with self.assertRaises(KeyError):
            self.db.record_update("one", [("sensor.ac", 100, "8", "A")], [{}], {"new": "checkpoint"})
        self.assertEqual(self.db.history("one", ["sensor.ac"], 0, 200)["sensor.ac"], [])
        self.assertIsNone(self.db.get("one", "engine"))

    def test_history_says_when_a_distance_was_saved_in_another_unit(self):
        entity = "sensor.s05_fuel_range"
        for stamp, state, unit in ((100, 498, "km"), (200, 497, "km"), (300, 308, "mi")):
            self.db.sample("one", entity, stamp, state, unit)
        miles = self.db.history("one", [entity], 50, 350, units={entity: "mi"})
        self.assertEqual(miles["_unit_spans"], {entity: [[None, 100, 200, 300, 1 / 1.609344]]})
        self.assertEqual([round(float(r["s"])) for r in miles[entity]], [309, 309, 308])
        self.assertNotIn("_unit_spans", self.db.history("one", [entity], 50, 250, units={entity: "km"}), "one unit: nothing changed")
        # back to kilometres: the readings taken in miles are converted too
        self.db.sample("one", entity, 400, 495, "km")
        back = self.db.history("one", [entity], 50, 450, units={entity: "km"})
        self.assertEqual(back["_unit_spans"], {entity: [[200, 300, 300, 400, 1.609344]]}, "only the readings taken in miles")
        self.assertEqual([round(float(r["s"])) for r in back[entity]], [498, 497, 496, 495])

    def test_fuel_range_archive_is_vehicle_scoped_without_schema_change(self):
        with closing(sqlite3.connect(self.path)) as sql:
            tables_before = sorted(row[0] for row in sql.execute("SELECT name FROM sqlite_master WHERE type='table'"))
            columns_before = [row[1] for row in sql.execute("PRAGMA table_info(readings)")]
        version_before = self.db.schema_version()
        self.db.ensure_vehicle("two", "Other", self.source)
        for stamp, state in ((100, 498), (200, 497)):
            self.db.sample("one", "sensor.s05_fuel_range", stamp, state, "km")
        self.db.sample("two", "sensor.s05_fuel_range", 100, 600, "km")
        rows = self.db.history("one", ["sensor.s05_fuel_range"], 50, 250)["sensor.s05_fuel_range"]
        self.assertEqual([(r["lu"], r["s"]) for r in rows], [(100, "498"), (200, "497")])
        self.assertEqual(self.db.history("two", ["sensor.s05_fuel_range"], 50, 250)["sensor.s05_fuel_range"],
                         [{"lu": 100, "s": "600"}])
        self.assertEqual(self.db.reading_unit("one", "sensor.s05_fuel_range"), "km")
        self.assertEqual(self.db.schema_version(), version_before)
        with closing(sqlite3.connect(self.path)) as sql:
            self.assertEqual(sorted(row[0] for row in sql.execute("SELECT name FROM sqlite_master WHERE type='table'")), tables_before)
            self.assertEqual([row[1] for row in sql.execute("PRAGMA table_info(readings)")], columns_before)

    def test_record_update_commits_session_and_engine_together(self):
        session = {"id": "atomic", "s": 100000, "e": 200000, "live": True, "kwh": 2}
        engine = {"session": session, "last": 200}
        self.db.record_update("one", [("sensor.ac", 100, "8", "A")], [session], engine)
        self.assertEqual(self.db.sessions("one")[0]["id"], "atomic")
        self.assertEqual(self.db.get("one", "engine"), engine)
        values = self.db.pricing_inputs("one", [("atomic", "sensor.ac", 90, 200)])
        self.assertEqual(values["atomic"], {"readings": [[100000, "8"]], "unit": "A"})


class HistoryBudgetTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = Database(str(Path(self.tmp.name) / "archive.sqlite"))
        self.db.initialize()
        self.db.ensure_vehicle("one", "One", {"prefix": "s05", "battery_entity": "sensor.b", "entities": {}})

    def tearDown(self):
        self.tmp.cleanup()

    def test_long_window_is_thinned_but_keeps_both_ends(self):
        base = 1_000_000.0
        count = HISTORY_POINT_BUDGET * 3
        with self.db.connect() as c:
            c.executemany("INSERT INTO readings VALUES(?,?,?,?,?)",
                          [("one", "sensor.b", base + i, str(i % 100), "%") for i in range(count)])
        rows = self.db.history("one", ["sensor.b"], base - 1, base + count)["sensor.b"]
        self.assertLessEqual(len(rows), HISTORY_POINT_BUDGET + 1)
        self.assertEqual(rows[0]["lu"], base)
        self.assertEqual(rows[-1]["lu"], base + count - 1)

    def test_read_snapshot_exposes_history_without_the_write_lock(self):
        base = 2_000_000.0
        with self.db.connect() as c:
            c.execute("INSERT INTO readings VALUES(?,?,?,?,?)", ("one", "sensor.b", base + 1, "10", "%"))
        out = self.db.read_snapshot(lambda snap: snap.history("one", ["sensor.b"], base, base + 60))
        self.assertEqual(out["sensor.b"], [{"lu": base + 1, "s": "10"}])

    def test_short_window_is_returned_unchanged(self):
        base = 2_000_000.0
        with self.db.connect() as c:
            c.executemany("INSERT INTO readings VALUES(?,?,?,?,?)",
                          [("one", "sensor.b", base + i, str(i), "%") for i in range(50)])
        rows = self.db.history("one", ["sensor.b"], base - 1, base + 50)["sensor.b"]
        self.assertEqual([r["lu"] for r in rows], [base + i for i in range(50)])


class DamagedBlockTests(unittest.TestCase):
    """One unreadable compressed hour must not hide the rest, must stay visible and must never be calculated from."""
    NOW = 100 * 86400
    FIRST = 10 * 86400  # the first of six stored hours, well older than the hot days
    E, OTHER = "sensor.batt", "sensor.other"

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.db = Database(str(Path(self.dir.name) / "a.sqlite"))
        self.db.initialize()
        for car in ("one", "two"):
            self.db.ensure_vehicle(car, car, {"prefix": "s05", "battery_entity": self.E})
        with self.db.connect() as db:
            db.executemany("INSERT INTO readings VALUES(?,?,?,?,?)",
                           [(car, entity, self.FIRST + hour * 3600 + i * 300, str(hour * 10 + i), "%")
                            for car in ("one", "two") for entity in (self.E, self.OTHER) for hour in range(6) for i in range(12)])
        for car in ("one", "two"):
            self.db.maintain_storage(car, self.NOW)

    def damage(self, *hours, blob=b"not zlib at all"):
        with self.db.connect() as db:
            for hour in hours:
                db.execute("UPDATE reading_blocks SET data=? WHERE vehicle='one' AND entity=? AND bucket=?", (blob, self.E, self.FIRST + hour * 3600))

    def blocks(self):
        with self.db.connect() as db:
            return [tuple(r) for r in db.execute("SELECT * FROM reading_blocks ORDER BY vehicle,entity,bucket")]

    def read(self, car="one", entity=None, **kw):
        return self.db.history(car, [entity or self.E], self.FIRST - 1, self.FIRST + 6 * 3600, **kw)

    def test_the_other_hours_are_returned_and_the_missing_one_is_marked(self):
        whole = self.read()
        self.assertNotIn("_damaged", whole)
        for hours in ((2,), (0,), (5,), (1, 4), (2, 3)):
            with self.subTest(hours=hours):
                saved = self.blocks()
                self.damage(*hours)
                before = self.blocks()
                out = self.read()
                lost = {self.FIRST + h * 3600 for h in hours}
                kept = [p for p in whole[self.E] if int(p["lu"] // 3600 * 3600) not in lost]
                self.assertEqual([p for p in out[self.E] if p["s"] != "unavailable"], kept)
                self.assertEqual([p["lu"] for p in out[self.E]], sorted(p["lu"] for p in out[self.E]))
                runs = 1 if hours in ((2, 3),) else len(hours)
                self.assertEqual(len(out["_damaged"]), runs)
                self.assertEqual([p["lu"] for p in out[self.E] if p["s"] == "unavailable"], [g["start"] for g in out["_damaged"]])
                self.assertEqual(self.blocks(), before, "damaged blocks are never rewritten")
                with self.db.connect() as db:
                    db.executemany("INSERT OR REPLACE INTO reading_blocks VALUES(?,?,?,?,?)", saved)

    def test_every_kind_of_damage_and_a_fully_damaged_period(self):
        import zlib
        for blob in (b"junk", zlib.compress(b"not json"), zlib.compress(b'{"a":1}'), zlib.compress(b'[[1,2]]'), zlib.compress(b'[["x","1","%"]]'), zlib.compress(b'[[NaN,"1","%"]]')):
            with self.subTest(blob=blob[:12]):
                self.damage(*range(6), blob=blob)
                out = self.read()
                self.assertEqual([p["s"] for p in out[self.E]], ["unavailable"], "no readable data is not an empty or zero chart")
                self.assertEqual(len(out["_damaged"]), 1)

    def test_other_entities_and_vehicles_are_unaffected_and_hot_rows_still_win(self):
        other, second = self.read(entity=self.OTHER), self.read("two")
        self.damage(2)
        self.assertEqual((self.read(entity=self.OTHER), self.read("two")), (other, second))
        with self.db.connect() as db:
            db.execute("INSERT INTO readings VALUES('one',?,?,?,?)", (self.E, self.FIRST + 2 * 3600 + 60, "77", "%"))
        self.assertIn({"lu": self.FIRST + 2 * 3600 + 60, "s": "77"}, self.read()[self.E])

    def test_point_budget_keeps_the_marker(self):
        self.damage(2)
        out = self.read(budget=10)
        self.assertLessEqual(len(out[self.E]), 11)
        self.assertEqual(sum(p["s"] == "unavailable" for p in out[self.E]), 1)

    def test_an_old_reading_does_not_stand_in_for_a_damaged_hour(self):
        self.damage(2)
        out = self.db.history("one", [self.E], self.FIRST + 3 * 3600 - 1, self.FIRST + 3 * 3600 + 600)
        self.assertEqual([p["s"] for p in out[self.E]], ["unavailable", "30", "31", "32"], "no value from the hour before the damaged one")

    def test_calculations_and_exports_never_use_part_of_the_data(self):
        window = ("k", self.E, self.FIRST + 3600, self.FIRST + 4 * 3600)
        self.assertTrue(self.db.pricing_inputs("one", [window])["k"]["readings"])
        self.damage(2)
        self.assertEqual(self.db.pricing_inputs("one", [window])["k"]["readings"], [])
        session = {"id": "s1", "s": (self.FIRST + 3600) * 1000, "e": (self.FIRST + 4 * 3600) * 1000, "live": False,
                   "from": 20, "to": 60, "kwh": 8, "capacity": 20, "curve_entities": {"battery": self.E}}
        self.db.save_session("one", session)
        curve = self.db.session_curve("one", "s1", {})
        self.assertTrue(curve["damaged"])
        priced = calculate(session, {"profile": {"source": "power", "price": 0.2, "efficiency": 90}}, [], "kW")
        self.assertEqual((priced["source"], priced["estimated"], priced["cost_estimated"]), ("fallback", True, True))
        with self.assertRaises(RuntimeError):
            self.db.export("one")
        with self.assertRaises(RuntimeError):
            self.db.last_fuel_volumes("one", self.E, self.FIRST + 5 * 3600)

    def test_compaction_leaves_a_damaged_hour_alone_and_compacts_the_rest(self):
        self.damage(2)
        before = self.blocks()
        with self.db.connect() as db:
            db.executemany("INSERT INTO readings VALUES('one',?,?,?,?)",
                           [(self.E, self.FIRST + h * 3600 + 7 + i, "1", "%") for h in (2, 3) for i in range(9)])
        self.db.maintain_storage("one", self.NOW)
        with self.db.connect() as db:
            left = [r[0] // 3600 for r in db.execute("SELECT t FROM readings WHERE vehicle='one'")]
        self.assertEqual(set(left), {(self.FIRST + 2 * 3600) // 3600})
        damaged = [row for row in self.blocks() if row[0] == "one" and row[1] == self.E and row[2] == self.FIRST + 2 * 3600]
        self.assertEqual(damaged, [row for row in before if row[:3] == ("one", self.E, self.FIRST + 2 * 3600)])

    def test_health_finds_damage_that_no_chart_has_read(self):
        self.assertIsNone(self.db.damaged_blocks("one", now=1000))
        self.damage(1, 4)
        self.assertIsNone(self.db.damaged_blocks("one", now=2000), "the full check runs at most every few hours")
        self.assertEqual(self.db.damaged_blocks("one", now=1000 + 7 * 3600),
                         {"count": 2, "first": self.FIRST + 3600, "last": self.FIRST + 4 * 3600})
        self.assertIsNone(self.db.damaged_blocks("two", now=1000 + 7 * 3600))


class ChargingTests(unittest.TestCase):
    def test_single_high_reading_is_not_believed_until_it_repeats(self):
        engine = ChargingEngine()
        engine.feed(1000, 41, True, 18.4)
        engine.feed(1060, 97, True, 18.4)
        self.assertEqual(engine.feed(1120, 41, True, 18.4)[0]["to"], 41)
        engine.feed(1180, 70, True, 18.4)
        self.assertEqual(engine.feed(1240, 70, True, 18.4)[0]["to"], 70)

    def test_active_time_counts_only_charging_not_the_hold(self):
        engine = ChargingEngine()
        step, now, row = 600, 1000, None
        def run(seconds, charging, level):
            nonlocal now, row
            for _ in range(seconds // step):
                now += step
                row = engine.feed(now, level, charging, 18.4, plugged=True)[0]
        row = engine.feed(now, 20, True, 18.4, plugged=True)[0]
        run(3600, True, 30)
        run(5 * 3600, False, 30)
        run(3600, True, 40)
        self.assertEqual(row["active_ms"], 2 * 3600 * 1000)
        self.assertEqual(row["e"] - row["s"], 7 * 3600 * 1000)

    def test_session_active_before_active_ms_existed_gets_no_partial_charging_time(self):
        engine = ChargingEngine()
        engine.feed(1000, 20, True, 18.4, plugged=True)
        del engine.state["session"]["active_ms"]          # a session stored by a version that did not know active_ms
        row = None
        for i in range(1, 7):
            row = engine.feed(1000 + i * 600, 20 + i, True, 18.4, plugged=True)[0]
        self.assertNotIn("active_ms", row)                 # the card then shows the session length, never a half count
        self.assertGreater(row["e"] - row["s"], 0)

    def test_restart_during_a_charge_keeps_the_session_and_does_not_count_downtime_as_active(self):
        import copy
        engine = ChargingEngine()
        engine.feed(1000, 20, True, 18.4, plugged=True)
        row = engine.feed(1600, 22, True, 18.4, plugged=True)[0]
        sid, start = row["id"], row["s"]
        self.assertEqual(row["active_ms"], 600_000)
        for i, now in enumerate((1900, 2500)):             # two restarts in a row, state restored from storage each time
            engine = ChargingEngine(copy.deepcopy(engine.state))
            row = engine.feed(now, 23 + i, True, 18.4, plugged=True)[0]
        self.assertEqual((row["id"], row["s"]), (sid, start))              # same session, original start kept
        self.assertEqual(row["active_ms"], 600_000)                        # downtime not confirmed as charging
        self.assertEqual(row["unverified_ms"], 300_000 + 600_000)          # but kept as explicit uncertainty
        row = engine.feed(3100, 25, True, 18.4, plugged=True)[0]            # normal readings count again
        self.assertEqual(row["active_ms"], 1_200_000)

    def test_charge_that_ended_during_downtime_is_closed_once(self):
        import copy
        engine = ChargingEngine()
        engine.feed(1000, 20, True, 18.4)
        first = engine.feed(1600, 25, True, 18.4)[0]
        engine = ChargingEngine(copy.deepcopy(engine.state))
        closed = engine.feed(1600 + 3600, 30, False, 18.4)
        self.assertEqual([r["id"] for r in closed], [first["id"]])
        self.assertTrue(closed[0]["gap"] and not closed[0]["live"])
        self.assertEqual(engine.feed(1600 + 3660, 30, False, 18.4), [])      # not finalised a second time

    def test_spike_tolerance_is_adjustable(self):
        engine = ChargingEngine()
        engine.feed(1000, 41, True, 18.4, jump=60)
        self.assertEqual(engine.feed(1060, 97, True, 18.4, jump=60)[0]["to"], 97)  # 56 points is within the allowed jump

    def test_a_short_unknown_reading_does_not_invalidate_the_session(self):
        engine = ChargingEngine()
        engine.feed(1000, 20, True, 18.4)
        engine.feed(1060, 21, None, 18.4)                    # one unknown reading, then the car answers again
        row = engine.feed(1120, 22, True, 18.4)[0]
        self.assertFalse(row["gap"], "a transient telemetry loss is not a discontinuity")
        self.assertTrue(row["live"])
        self.assertAlmostEqual(row["kwh"], 2 * 18.4 / 100)

    def test_unknown_readings_that_outlast_the_gap_stay_marked(self):
        engine = ChargingEngine()
        engine.feed(1000, 20, True, 18.4)
        engine.feed(1060, 21, None, 18.4)
        row = engine.feed(1060 + 15 * 60, 22, None, 18.4)[0]  # still unreachable after the normal reading gap
        self.assertTrue(row["gap"])
        row = engine.feed(1060 + 20 * 60, 23, True, 18.4)[0]
        self.assertTrue(row["gap"], "a confirmed discontinuity is never cleared")

    def test_unknown_reading_followed_by_a_stop_needs_no_gap(self):
        engine = ChargingEngine()
        engine.feed(1000, 20, True, 18.4)
        engine.feed(1060, 21, None, 18.4)
        row = engine.feed(1120, 21, False, 18.4, plugged=False)[0]
        self.assertFalse(row["gap"], "the session stopped normally just after a short unknown reading")
        self.assertFalse(row["live"])

    def test_data_older_than_the_gap_limit_closes_the_session_as_a_gap(self):
        engine = ChargingEngine()
        first = engine.feed(1000, 20, True, 18.4)[0]
        closed = engine.feed(1000 + 15 * 60 + 30, 25, True, 18.4)[0]
        self.assertTrue(closed["gap"])
        self.assertEqual(closed["id"], first["id"])

    def test_complete_session_and_capacity_snapshot(self):
        engine = ChargingEngine()
        first = engine.feed(1000, 20, True, 18.4)[0]
        engine.feed(1600, 50, True, 22)
        engine.feed(1700, 50, False, 22)
        ended = engine.feed(2600, 50, False, 22)[0]
        self.assertFalse(ended["live"])
        self.assertEqual(ended["id"], first["id"])
        self.assertAlmostEqual(ended["kwh"], 5.52)

    def test_pause_and_resume_same_identity(self):
        engine = ChargingEngine()
        first = engine.feed(1000, 20, True, 18.4)[0]
        engine.feed(1300, 30, False, 18.4)
        resumed = engine.feed(1500, 40, True, 18.4)[0]
        self.assertEqual(resumed["id"], first["id"])

    def test_a_pause_while_the_cable_is_in_keeps_one_session(self):
        engine = ChargingEngine()
        first = engine.feed(1000, 20, True, 18.4, plugged=True)[0]
        paused = engine.feed(1000 + 10 * 60, 30, False, 18.4, plugged=True)[0]
        self.assertEqual(paused["id"], first["id"])
        self.assertTrue(paused["live"], "a solar dip is not the end of the charge")
        self.assertTrue(paused["held"], "it is paused, not charging: the summary must not call it live")
        resumed = engine.feed(1000 + 20 * 60, 40, True, 18.4, plugged=True)[0]
        self.assertEqual(resumed["id"], first["id"])
        self.assertFalse(resumed.get("held"), "charging again clears the pause")
        self.assertAlmostEqual(resumed["kwh"], 20 * 18.4 / 100)

    def test_removing_the_cable_ends_the_session(self):
        engine = ChargingEngine()
        first = engine.feed(1000, 20, True, 18.4, plugged=True)[0]
        engine.feed(1600, 80, False, 18.4, plugged=True)
        ended = engine.feed(1700, 80, False, 18.4, plugged=False)[0]
        self.assertEqual(ended["id"], first["id"])
        self.assertFalse(ended["live"])
        self.assertAlmostEqual(ended["kwh"], 60 * 18.4 / 100)
        self.assertIsNone(engine.state["session"])

    def test_the_hold_ends_after_a_day_even_when_the_cable_stays_in(self):
        engine = ChargingEngine()
        engine.feed(1000, 20, True, 18.4, plugged=True)
        engine.feed(1600, 50, False, 18.4, plugged=True)
        still, ended = None, None
        for step in range(1, 24 * 6 + 1):   # a reading every ten minutes, so no data gap hides the hold
            row = engine.feed(1600 + step * 600, 50, False, 18.4, plugged=True)[0]
            if 1600 + step * 600 < 1600 + 24 * 3600:
                still = row
            else:
                ended = row
        self.assertTrue(still["live"], "the cable was never removed: it holds")
        self.assertFalse(ended["live"])
        self.assertIsNone(engine.state["session"])

    def test_without_a_plug_reading_the_short_gap_rule_still_ends_it(self):
        engine = ChargingEngine()
        first = engine.feed(1000, 20, True, 18.4)[0]
        ended = first
        for minute in range(1, 17):
            ended = engine.feed(1000 + minute * 60, 30, False, 18.4)[0]
        self.assertEqual(ended["id"], first["id"])
        self.assertFalse(ended["live"], "no plug reading: the old 15 minute gap ends the charge")

    def test_restart_recovers_active_session(self):
        engine = ChargingEngine()
        first = engine.feed(1000, 20, True, 18.4)[0]
        restarted = ChargingEngine(json.loads(json.dumps(engine.state)))
        current = restarted.feed(1100, 30, True, 18.4)[0]
        self.assertEqual(current["id"], first["id"])
        self.assertEqual(current["from"], 20)

    def test_long_outage_is_not_counted_as_observed_charge(self):
        engine = ChargingEngine()
        first = engine.feed(1000, 20, True, 18.4)[0]
        rows = engine.feed(10000, 80, True, 18.4)
        self.assertEqual(len(rows), 2)
        self.assertTrue(rows[0]["gap"])
        self.assertFalse(rows[0]["live"])
        self.assertNotEqual(rows[1]["id"], first["id"])

    def test_invalid_and_zero_spikes(self):
        engine = ChargingEngine()
        engine.feed(1000, 50, True, 18.4)
        row = engine.feed(1100, 0, True, 18.4)[0]
        self.assertEqual(row["to"], 50)
        row = engine.feed(1200, "unavailable", True, 18.4)[0]
        self.assertEqual(row["to"], 50)

    def test_dc_is_remembered(self):
        engine = ChargingEngine()
        engine.feed(1000, 20, True, 18.4, True)
        self.assertTrue(engine.feed(1100, 30, True, 18.4, False)[0]["dc"])

    def test_unknown_charging_state_marks_a_gap_only_after_the_normal_reading_gap(self):
        engine = ChargingEngine()
        engine.feed(1000, 20, True, 18.4)
        self.assertFalse(engine.feed(1060, 20, None, 18.4)[0]["gap"], "a single unknown reading is not a discontinuity")
        self.assertTrue(engine.feed(1060 + 15 * 60, 20, None, 18.4)[0]["gap"])

    def test_an_unreachable_spell_longer_than_the_gap_is_marked_when_the_car_comes_back(self):
        for after in (False, True):  # it answers again charging, or already stopped
            engine = ChargingEngine()
            engine.feed(1000, 20, True, 18.4)
            engine.feed(1060, 20, None, 18.4)
            engine.feed(1060 + 14 * 60, 20, None, 18.4)  # the last heartbeat is still inside the gap
            self.assertTrue(engine.feed(1060 + 15 * 60, 30, not after, 18.4, plugged=not after)[0]["gap"])

    def test_a_clock_stepping_back_never_gives_a_negative_duration(self):
        for charging, plugged in ((True, None), (False, True), (False, None), (False, False)):
            engine = ChargingEngine()
            engine.feed(10000, 20, True, 18.4)
            for row in engine.feed(9000, 21, charging, 18.4, plugged=plugged):
                self.assertGreaterEqual(row["e"], row["s"])

    def test_offline_car_does_not_split_one_charge(self):
        engine = ChargingEngine()
        first = engine.feed(1000, 20, True, 18.4)[0]["id"]
        now = 1000
        for _ in range(40):  # 40 minutes without a connection, with the one-minute heartbeat
            now += 60
            row = engine.feed(now, 20, None, 18.4)[0]
        self.assertTrue(row["live"])
        row = engine.feed(now + 60, 35, True, 18.4)[0]
        self.assertEqual((row["id"], row["from"], row["to"], row["live"]), (first, 20, 35, True))

    def test_charge_closes_when_the_car_never_comes_back(self):
        engine = ChargingEngine()
        engine.feed(1000, 20, True, 18.4)
        now, row = 1000, None
        while now < 1000 + 6 * 3600 + 120:
            now += 600
            row = engine.feed(now, None, None, 18.4)[0]
        self.assertFalse(row["live"])
        self.assertEqual(row["e"], 1000 * 1000, "it ends at the last known charging reading")
        self.assertIsNone(engine.state["session"])


class PricingTests(unittest.TestCase):
    def setUp(self):
        self.g = {"s": 0, "e": 3600000, "from": 0, "to": 50, "kwh": 9}
        self.profile = {"id": "home", "price": .2, "free": False, "source": "battery", "efficiency": 90}
        self.record = {"profile": self.profile}

    def test_estimated_wall_energy(self):
        value = calculate(self.g, self.record)
        self.assertEqual(value["energy"], 10)
        self.assertEqual(value["cost"], 2)
        self.assertTrue(value["cost_estimated"])

    def test_free_is_exact_zero(self):
        value = calculate(self.g, {"profile": {**self.profile, "free": True}})
        self.assertEqual(value["cost"], 0)
        self.assertFalse(value["cost_estimated"])

    def test_receipt_overrides_tariff(self):
        value = calculate(self.g, {**self.record, "energy": 12, "total": 7.5})
        self.assertEqual(value["energy"], 12)
        self.assertEqual(value["cost"], 7.5)

    def test_no_tariff_does_not_mean_free(self):
        self.assertIsNone(calculate(self.g, {"profile": {**self.profile, "price": None}})["cost"])
        self.assertIsNone(calculate(self.g)["cost"])

    def test_total_and_session_meters(self):
        rows = [[i * 600000, 100 + i] for i in range(7)]
        for kind in ("total", "session"):
            record = {"profile": {**self.profile, "source": kind}}
            value = calculate(self.g, record, rows, "kWh")
            self.assertEqual(value["energy"], 6)
            self.assertEqual(value["source"], "meter")
            self.assertFalse(value["estimated"])

    def test_power_integration(self):
        rows = [[i * 600000, 2000] for i in range(7)]
        value = calculate(self.g, {"profile": {**self.profile, "source": "power"}}, rows, "W")
        self.assertAlmostEqual(value["energy"], 2)
        self.assertAlmostEqual(value["cost"], .4)

    def test_all_power_and_energy_units_are_converted(self):
        for unit, source, reading, expected in (("W", "power", 2000, 2), ("kW", "power", 2, 2),
                                                ("MW", "power", .002, 2), ("mW", "power", 2000000, 2),
                                                ("Wh", "total", 2000, 2), ("kWh", "total", 2, 2), ("kwh", "total", 2, 2),
                                                ("MWh", "total", .002, 2), ("mWh", "total", 2000000, 2)):
            rows = [[i * 600000, reading * i / 6] for i in range(7)] if source == "total" else [[i * 600000, reading] for i in range(7)]
            result = calculate(self.g, {"profile": {**self.profile, "source": source}}, rows, unit)
            self.assertAlmostEqual(result["energy"], expected, msg=str((unit, result)))
            self.assertEqual(result["source"], "power" if source == "power" else "meter")
            self.assertEqual(result["estimated"], source == "power")

    def test_efficiency_only_applies_to_battery_estimates(self):
        for source, unit, rows in (("battery", "", []), ("power", "kW", [[i * 600000, 2] for i in range(7)]),
                                   ("total", "kWh", [[i * 600000, 2 * i / 6] for i in range(7)])):
            result = calculate(self.g, {"profile": {**self.profile, "source": source, "efficiency": 50}}, rows, unit)
            self.assertAlmostEqual(result["energy"], 18 if source == "battery" else 2)
        receipt = calculate(self.g, {"profile": {**self.profile, "efficiency": 50}, "energy": 7}, [], "")
        self.assertEqual((receipt["energy"], receipt["source"], receipt["estimated"]), (7, "receipt", False))

    def test_invalid_units_fall_back_to_battery_estimate(self):
        for source, unit in (("power", "Wh"), ("total", "W"), ("session", "")):
            rows = [[0, 100], [3600000, 200]]
            result = calculate(self.g, {"profile": {**self.profile, "source": source}}, rows, unit)
            self.assertEqual((result["source"], result["energy"]), ("fallback", 10))

    def test_extreme_meter_values_fall_back_to_battery(self):
        rows = [[i * 600000, i * 1e300] for i in range(7)]
        value = calculate(self.g, {"profile": {**self.profile, "source": "total"}}, rows, "kWh")
        self.assertEqual(value["source"], "fallback")
        self.assertEqual(value["energy"], 10)

    def test_reset_or_missing_meter_falls_back(self):
        for rows in ([], [[0, 100], [600000, 0], [3600000, 10]]):
            value = calculate(self.g, {"profile": {**self.profile, "source": "total"}}, rows, "kWh")
            self.assertEqual(value["source"], "fallback")
            self.assertEqual(value["energy"], 10)

    def test_snapshot_uses_saved_capacity(self):
        value = calculate(self.g, {**self.record, "capacity": 20})
        self.assertAlmostEqual(value["energy"], 10 / .9)

    def test_snapshot_is_independent_of_profile_changes(self):
        snapshot = copy.deepcopy(self.record)
        self.profile["price"] = .8
        self.assertEqual(calculate(self.g, snapshot)["cost"], 2)

    def test_free_and_paid_receipt_priority_is_explicit(self):
        # Validation rejects conflicting free+paid writes; the arithmetic preserves an explicit receipt.
        value = calculate(self.g, {"profile": {**self.profile, "free": True}, "total": 3})
        self.assertEqual(value["cost"], 3)


if __name__ == "__main__":
    unittest.main(verbosity=2)

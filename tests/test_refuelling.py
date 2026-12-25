"""Petrol refuelling: detection from one fuel source, records, costs, recovery and the v2 -> v3 migration."""
from contextlib import closing
import importlib
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest

from test_archive import Database

refuel = importlib.import_module("companion_test.refuel")

T0 = 1_780_000_000  # a fixed time in 2026
MIN = 60


def run(readings, state=None):
    """Feed (minute, litres) readings; return the detector state and the last record per id."""
    state = {} if state is None else state
    found = {}
    for minute, value in readings:
        for record in refuel.feed(state, T0 + minute * MIN, refuel.reading(value, "L")):
            found[record["id"]] = record
    return state, found


def recover(db, vehicle, entity, mapped=False, now=None, capacity=None):
    """The history recovery as the runtime runs it (VehicleRuntime._recover_refuels): read one source, detect, store."""
    if capacity:
        series = db.fuel_percent_series(vehicle, entity, capacity, now)
    else:
        series = db.fuel_volume_series(vehicle, entity, now)
    return db.store_recovered_refuels(vehicle, refuel.history_records(series, bool(capacity)), bool(series) or mapped, now,
                                      refuel.PERCENT if capacity else "sensor")


class DetectionTests(unittest.TestCase):
    def test_stable_rise_is_one_refuel_with_the_exact_estimate(self):
        _, found = run([(0, 12.4), (10, 12.4), (60, 43.8), (65, 43.8), (90, 43.6)])
        self.assertEqual(len(found), 1)
        record = next(iter(found.values()))
        self.assertAlmostEqual(record["litres_estimated"], 31.4, places=6)
        self.assertEqual((record["volume_before"], record["volume_after"]), (12.4, 43.8))
        self.assertEqual(record["id"], refuel.event_id(T0 + 60 * MIN))

    def test_rises_that_are_not_refuels(self):
        for name, readings in (("a temporary spike", [(0, 20), (5, 48), (6, 20.1), (30, 19.9), (40, 0), (41, 19.8), (50, 19.7)]),
                               ("small rises and sloshing", [(0, 30), (5, 33), (6, 29), (7, 32.5), (8, 30.2), (9, 34.4), (10, 30)])):
            with self.subTest(name):
                self.assertEqual(run(readings)[1], {})

    def test_several_increases_of_one_refuel_give_one_record(self):
        _, found = run([(0, 10), (1, 10), (30, 18), (31, 26), (32, 35), (33, 41.5), (40, 41.4), (200, 40)])
        self.assertEqual(len(found), 1)
        self.assertAlmostEqual(next(iter(found.values()))["litres_estimated"], 31.5)

    def test_duplicate_and_out_of_order_telemetry_add_nothing(self):
        state, found = run([(0, 12.4), (1, 12.4), (60, 43.8), (61, 43.8)])
        again = run([(61, 43.8), (59, 12.4), (60, 43.8)], state)[1]
        self.assertEqual(len(found), 1)
        self.assertEqual(again, {})

    def test_delayed_telemetry_still_finds_a_real_refuel(self):
        # the car went offline for eight hours; the next readings arrive late but still show the refuel
        _, found = run([(0, 15.0), (1, 15.0), (480, 47.2), (485, 47.0)])
        self.assertEqual([round(r["litres_estimated"], 3) for r in found.values()], [32.2])

    def test_restart_during_a_candidate_keeps_one_record(self):
        state, first = run([(0, 12.4), (1, 12.4), (60, 43.8)])
        self.assertEqual(first, {})
        restored = json.loads(json.dumps(state))  # saved with the engine state, read back after a restart
        _, found = run([(62, 43.7), (63, 43.7)], restored)
        self.assertEqual(len(found), 1)

    def test_invalid_readings_never_become_zero_litres(self):
        for state in ("unavailable", "unknown", "", None, "nan", "-3", "1e9"):
            self.assertIsNone(refuel.reading(state, "L"))
        self.assertIsNone(refuel.reading("40", "gal"))
        self.assertEqual(refuel.reading("40", "L"), 40.0)
        _, found = run([(0, 12.4), (5, "unavailable"), (6, "unknown"), (10, 12.4)])
        self.assertEqual(found, {})

    def test_small_genuine_refuel_is_found(self):
        _, found = run([(0, 30), (1, 30), (60, 36.5), (62, 36.4)])
        self.assertEqual(len(found), 1)

    def test_a_refuel_after_a_drive_is_measured_from_the_lowest_level(self):
        _, found = run([(0, 40), (60, 35), (90, 30), (95, 31), (200, 60), (202, 60)])
        self.assertAlmostEqual(next(iter(found.values()))["litres_estimated"], 30)

    def test_a_dip_while_filling_stays_one_refuel(self):
        # review finding: 12.4, 12.4, 30.0, 30.2, 27.0, 43.8, 43.8 at one-minute steps
        _, found = run([(m, v) for m, v in enumerate([12.4, 12.4, 30.0, 30.2, 27.0, 43.8, 43.8])])
        self.assertEqual(len(found), 1)
        self.assertAlmostEqual(next(iter(found.values()))["litres_estimated"], 31.4)

    def test_offline_zeros_are_a_hole_not_a_refuel(self):
        for readings in ([40, 40, 0, 0.5, 40, 40], [40, 40, 0, 40, 40], [40, 40, 0, 0, 0.3, 39.5, 39.4]):
            _, found = run([(m, v) for m, v in enumerate(readings)])
            self.assertEqual(found, {}, readings)

    def test_a_first_reading_alone_is_not_a_baseline(self):
        _, found = run([(0, 0), (1, 40), (2, 40), (3, 40)])
        self.assertEqual(found, {})

    def test_a_real_drop_then_a_refuel_counts_from_the_low_level(self):
        _, found = run([(0, 40), (1, 40), (2, 30), (3, 60), (4, 60)])
        self.assertEqual([r["litres_estimated"] for r in found.values()], [30])

    def test_a_refuel_after_the_merge_window_is_a_new_one(self):
        _, found = run([(0, 10), (1, 10), (10, 40), (11, 40), (100, 30), (101, 30), (300, 50), (301, 50)])
        self.assertEqual(sorted(r["litres_estimated"] for r in found.values()), [20, 30])

    def test_the_fuel_level_finds_a_refuel_from_25_to_81_percent(self):
        state, found = {}, []
        for minute, pct in [(0, 25), (5, 25), (60, 79), (62, 81), (70, 81), (80, 80)]:
            found += refuel.feed(state, T0 + minute * MIN, refuel.percent_reading(pct, "%", 51))
        records = {r["id"]: r for r in found}
        self.assertEqual(len(records), 1)
        self.assertAlmostEqual(list(records.values())[-1]["litres_estimated"], 28.56, places=2)  # 56 % of 51 L

    def test_a_parked_car_heartbeat_sets_the_baseline_for_a_later_refuel(self):
        # the runtime heartbeat repeats an unchanged level: the second reading makes the baseline, so the refuel is found
        _, found = run([(0, 12.4), (5, 12.4), (60, 12.4), (61, 40.0), (62, 40.0)])
        self.assertEqual(len(found), 1)

    def test_a_seeded_detector_catches_a_refuel_that_is_the_first_change(self):
        # review probe: 12.4 (archived, twice), then 43.8, 43.6 live must give one record
        state = {}
        self.assertTrue(refuel.seed(state, [(T0 - 7200, 12.5), (T0 - 3600, 12.4)]))
        _, found = run([(0, 43.8), (1, 43.6)], state)
        self.assertEqual([round(r["litres_estimated"], 3) for r in found.values()], [31.4])
        for readings in ([(T0 - 60, 12.4)], [(T0 - 120, 12.4), (T0 - 60, 30.0)], [], [(T0 - 60, None), (T0, 12.4)]):
            self.assertFalse(refuel.seed({}, readings), readings)  # one reading, or two far apart, is not a baseline
        self.assertFalse(refuel.seed({"base": 20}, [(1, 12.4), (2, 12.4)]))  # a running detector keeps its state


class StorageTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = str(Path(self.tmp.name) / "archive.sqlite")
        self.db = Database(self.path)
        self.db.initialize()
        for car in ("car", "other"):
            self.db.ensure_vehicle(car, car, {"prefix": "s05", "battery_entity": "sensor.battery_" + car})
        self.record = {"id": refuel.event_id(T0), "t": T0, "volume_before": 12.4, "volume_after": 43.8, "litres_estimated": 31.4}

    def tearDown(self):
        self.tmp.cleanup()

    def detect(self, record=None, vehicle="car"):
        self.db.record_update(vehicle, [], [], {"refuel": {}}, [record or self.record])

    def test_export_carries_the_refuellings_of_its_own_car_only(self):
        self.detect()
        exported = self.db.export("car")
        self.assertEqual(exported["version"], 1)  # the format version stays; the refuels key is an addition
        self.assertEqual([r["id"] for r in exported["refuels"]], [self.record["id"]])
        self.assertEqual(self.db.export("other")["refuels"], [])

    def test_detected_refuel_is_pending_and_saved_with_quantity_and_cost(self):
        self.detect()
        pending = self.db.pending_refuels("car")
        self.assertEqual(pending["count"], 1)
        row = pending["rows"][0]
        self.assertEqual((row["status"], row["litres"], row["total"], row["quality"]), ("pending", 31.4, None, "confirmed"))
        saved = self.db.save_refuel("car", row["id"], {"litres": 32.0, "total": 56.5}, row["revision"], "EUR", now=T0 + 600)
        self.assertEqual((saved["status"], saved["litres"], saved["litres_estimated"], saved["total"]), ("recorded", 32.0, 31.4, 56.5))
        self.assertAlmostEqual(saved["price_per_litre"], 56.5 / 32.0)
        self.assertEqual(saved["quantity_source"], "corrected")
        self.assertEqual(saved["currency"], "EUR")
        self.assertEqual(self.db.pending_refuels("car")["count"], 0)
        # the saved record survives reopening the database (a restart)
        reopened = Database(self.path)
        reopened.initialize()
        self.assertEqual(reopened.refuels("car")[0]["total"], 56.5)
        restored = reopened.save_refuel("car", row["id"], {"litres": None}, saved["revision"])
        self.assertEqual((restored["litres"], restored["litres_corrected"]), (31.4, None))

    def test_a_stale_revision_or_bad_value_is_rejected_and_nothing_changes(self):
        self.detect()
        row = self.db.pending_refuels("car")["rows"][0]
        self.db.save_refuel("car", row["id"], {"total": 50}, row["revision"])
        for changes, revision in (({"total": 60}, row["revision"]), ({"litres": 0}, row["revision"] + 1),
                                  ({"litres": -2}, row["revision"] + 1), ({"total": -1}, row["revision"] + 1),
                                  ({"litres": float("nan")}, row["revision"] + 1), ({"t": "yesterday"}, row["revision"] + 1)):
            with self.assertRaises(ValueError):
                self.db.save_refuel("car", row["id"], changes, revision)
        self.assertEqual(self.db.refuels("car")[0]["total"], 50)
        with self.assertRaises(ValueError):
            self.db.save_refuel("other", row["id"], {"total": 1}, row["revision"] + 1)  # another vehicle's id

    def test_zero_cost_is_free_and_differs_from_empty(self):
        self.detect()
        row = self.db.pending_refuels("car")["rows"][0]
        saved = self.db.save_refuel("car", row["id"], {"total": 0}, row["revision"])
        self.assertEqual((saved["total"], saved["status"]), (0, "recorded"))

    def test_growing_estimate_updates_but_never_touches_a_dismissed_refuel(self):
        self.detect()
        self.detect({**self.record, "volume_after": 45.0, "litres_estimated": 32.6})
        self.assertEqual(self.db.refuels("car")[0]["litres_estimated"], 32.6)
        dismissed = self.db.remove_refuel("car", self.record["id"], "dismiss", self.db.refuels("car")[0]["revision"])
        self.detect({**self.record, "volume_after": 46.0, "litres_estimated": 33.6})
        self.detect({**self.record, "id": refuel.event_id(T0 + 600), "t": T0 + 600})  # a replay a few minutes later
        self.assertEqual(self.db.refuels("car"), [])
        self.assertEqual(len(self.db.refuels("car", include_removed=True)), 1)
        restored = self.db.remove_refuel("car", self.record["id"], "restore", dismissed["revision"])
        self.assertEqual((restored["status"], restored["litres_estimated"]), ("pending", 32.6))

    def test_manual_refuel_and_overlap_with_a_detected_one(self):
        self.detect()
        overlap = self.db.create_refuel("car", (T0 + 1800) * 1000, 31, 55, "EUR", now=T0 + 3600)
        self.assertEqual(overlap["overlap"]["id"], self.record["id"])
        made = self.db.create_refuel("car", (T0 - 20 * 86400) * 1000, 20, 35.6, "EUR", now=T0 + 3600)["row"]
        self.assertEqual((made["source"], made["quality"], made["litres"], made["status"]), ("manual", "manual", 20, "recorded"))
        with self.assertRaises(ValueError):
            self.db.create_refuel("car", (T0 + 86400 * 5) * 1000, 20, 35, now=T0)  # in the future
        self.assertEqual(self.db.refuels("other"), [])  # vehicles are kept apart

    def test_the_same_refuel_sent_twice_is_kept_once(self):
        at = (T0 - 20 * 86400) * 1000
        first = self.db.create_refuel("car", at, 20, 35.6, "EUR", now=T0 + 3600)["row"]
        for force in (False, True):
            again = self.db.create_refuel("car", at, 20, 35.6, "EUR", force=force, now=T0 + 3717)["row"]
            self.assertEqual(again["id"], first["id"])
        self.assertEqual(len(self.db.refuels("car")), 1)
        unpriced = self.db.create_refuel("car", at, 20, None, now=T0 + 3823)["row"]
        self.assertNotEqual(unpriced["id"], first["id"], "another total is another refuel")
        self.assertEqual(self.db.create_refuel("car", at, 20, None, now=T0 + 3931)["row"]["id"], unpriced["id"])
        self.db.remove_refuel("car", first["id"], "delete", first["revision"])
        self.assertNotEqual(self.db.create_refuel("car", at, 20, 35.6, "EUR", now=T0 + 4049)["row"]["id"], first["id"], "a deleted one does not count")

    def test_summary_uses_effective_litres_and_only_priced_litres_for_the_average(self):
        self.detect()
        row = self.db.pending_refuels("car")["rows"][0]
        self.db.save_refuel("car", row["id"], {"litres": 32.0, "total": 57.6}, row["revision"])
        self.db.create_refuel("car", (T0 - 86400) * 1000, 30, 54, now=T0 + 10)
        self.detect({"id": refuel.event_id(T0 + 5 * 86400), "t": T0 + 5 * 86400, "volume_before": 10, "volume_after": 30, "litres_estimated": 20})
        summary = self.db.refuel_summary("car", 0, T0 + 10 * 86400)
        self.assertEqual((summary["count"], summary["litres"], summary["priced_litres"]), (3, 82.0, 62.0))
        self.assertEqual((summary["unpriced_count"], summary["unpriced_litres"]), (1, 20.0))
        self.assertAlmostEqual(summary["cost"], 111.6)
        self.assertAlmostEqual(summary["average_price"], 111.6 / 62.0)
        empty = refuel.summarise([{"litres": 10, "total": None}])
        self.assertIsNone(empty["cost"])  # unpriced stays unpriced, never zero
        mixed = refuel.summarise([{"litres": 10, "total": 20, "currency": "EUR"},
                                  {"litres": 10, "total": 30, "currency": "USD"}])
        self.assertEqual((mixed["cost"], mixed["average_price"], mixed["currency"], mixed["mixed"]),
                         (None, None, None, True), "two fuel currencies never make one cost or average")
        same = refuel.summarise([{"litres": 10, "total": 20}, {"litres": 10, "total": 30}], "EUR")
        self.assertEqual((same["cost"], same["currency"], same["mixed"]), (50.0, "EUR", False),
                         "a missing currency is the Home Assistant currency")

    def test_history_recovery_is_idempotent_and_respects_deleted_records(self):
        entity = "sensor.s05_fuel_volume"
        samples = [(entity, T0 + m * MIN, str(v), "L") for m, v in ((0, 12.4), (1, 12.4), (60, 43.8), (62, 43.7), (3000, 20), (6000, 50), (6002, 50))]
        self.db.record_update("car", samples, [], {})
        self.assertEqual(recover(self.db, "car", entity, now=T0 + 7000 * MIN), 2)
        self.assertEqual(recover(self.db, "car", entity, now=T0 + 7000 * MIN), 0)
        rows = self.db.refuels("car")
        self.assertEqual({r["quality"] for r in rows}, {"recovered"})
        self.assertTrue(all(r["total"] is None for r in rows))  # history is never priced
        self.db.remove_refuel("car", rows[0]["id"], "delete", rows[0]["revision"])
        self.assertEqual(recover(self.db, "car", entity, now=T0 + 7000 * MIN), 0)
        self.assertEqual(len(self.db.refuels("car")), 1)
        self.assertEqual(self.db.get("car", refuel.HISTORY_FLAG) is not None, True)

    def test_two_cars_with_the_same_refuel_time_keep_their_own_records(self):
        self.detect(vehicle="car")
        self.detect({**self.record, "volume_before": 5, "litres_estimated": 38.8}, vehicle="other")
        self.assertEqual([r["litres"] for r in self.db.refuels("car")], [31.4])
        self.assertEqual([r["litres"] for r in self.db.refuels("other")], [38.8])
        row = self.db.refuels("other")[0]
        self.db.save_refuel("other", row["id"], {"total": 70}, row["revision"])
        self.assertIsNone(self.db.refuels("car")[0]["total"])
        entity = "sensor.s05_fuel_volume"  # history recovery of both cars, same readings and times
        samples = [(entity, T0 + 86400 + m * MIN, str(v), "L") for m, v in ((0, 10), (1, 10), (60, 40), (61, 40))]
        for car in ("car", "other"):
            self.db.record_update(car, samples, [], {})
            self.assertEqual(recover(self.db, car, entity, now=T0 + 2 * 86400), 1)
        self.assertEqual(len(self.db.refuels("car")), 2)
        self.assertEqual(len(self.db.refuels("other")), 2)

    def test_recovered_refuels_are_pending_until_priced_and_pending_is_oldest_first(self):
        entity = "sensor.s05_fuel_volume"
        samples = [(entity, T0 - 30 * 86400 + m * MIN, str(v), "L") for m, v in ((0, 10), (1, 10), (60, 40), (61, 40))]
        self.db.record_update("car", samples, [], {})
        recover(self.db, "car", entity, now=T0)
        self.detect()
        self.detect({"id": refuel.event_id(T0 + 86400), "t": T0 + 86400, "volume_before": 5, "volume_after": 30, "litres_estimated": 25})
        pending = self.db.pending_refuels("car")
        recovered_id = refuel.event_id(T0 - 30 * 86400 + 60 * MIN)
        self.assertEqual(pending["count"], 3, "an unpriced recovered refuel can be completed on the card")
        self.assertEqual([r["id"] for r in pending["rows"]], [recovered_id, self.record["id"], refuel.event_id(T0 + 86400)])
        self.assertEqual(len(self.db.refuels("car")), 3)

    def test_a_saved_cost_freezes_the_estimate_and_cost_only_is_not_a_correction(self):
        self.detect({**self.record, "volume_after": 43.837, "litres_estimated": 31.437})
        row = self.db.refuels("car")[0]
        shown = round(row["litres_estimated"], 2)  # what the input shows
        saved = self.db.save_refuel("car", row["id"], {"litres": shown, "total": 56.5}, row["revision"])
        self.assertIsNone(saved["litres_corrected"])
        self.assertEqual(saved["quantity_source"], "sensor")
        self.detect({**self.record, "volume_after": 47.0, "litres_estimated": 34.6})  # a late rise after the cost was saved
        self.assertEqual(self.db.refuels("car")[0]["litres"], 31.437)
        cleared = self.db.save_refuel("car", row["id"], {"total": None, "litres": 30}, saved["revision"])
        self.assertEqual((cleared["total"], cleared["status"], cleared["litres"]), (None, "pending", 30))

    def test_a_late_rise_extends_an_open_record_instead_of_adding_one(self):
        self.detect()
        later = {"id": refuel.event_id(T0 + 300), "t": T0 + 300, "volume_before": 30, "volume_after": 45.0, "litres_estimated": 15}
        self.detect(later)
        rows = self.db.refuels("car")
        self.assertEqual([(r["id"], r["litres"]) for r in rows], [(self.record["id"], 32.6)])

    def test_period_end_is_exclusive_and_remove_checks_the_revision(self):
        self.detect()
        self.assertEqual(self.db.refuels("car", T0 - 10, T0), [])
        self.assertEqual(len(self.db.refuels("car", T0, T0 + 1)), 1)
        row = self.db.refuels("car")[0]
        with self.assertRaises(ValueError):
            self.db.remove_refuel("car", row["id"], "delete", row["revision"] + 1)
        with self.assertRaises(ValueError):
            self.db.remove_refuel("car", row["id"], "delete", None)
        self.assertEqual(len(self.db.refuels("car")), 1)

    def test_recovery_waits_while_there_is_nothing_to_read(self):
        self.assertEqual(recover(self.db, "car", "sensor.none", now=T0), 0)
        self.assertIsNone(self.db.get("car", refuel.HISTORY_FLAG))
        recover(self.db, "car", "sensor.none", mapped=True, now=T0)
        self.assertIsNotNone(self.db.get("car", refuel.HISTORY_FLAG))

    def test_last_archived_volumes_seed_the_detector(self):
        entity = "sensor.s05_fuel_volume"
        self.db.record_update("car", [(entity, T0 - 7200, "12.5", "L"), (entity, T0 - 3600, "unavailable", "L"),
                                      (entity, T0 - 60, "12.4", "L"), (entity, T0, "43.8", "L")], [], {})
        self.assertEqual(self.db.last_fuel_volumes("car", entity, T0), [(T0 - 7200, 12.5), (T0 - 60, 12.4)])
        self.assertEqual(self.db.last_fuel_volumes("other", entity, T0), [])

    def test_a_live_rise_promotes_a_recovered_refuel_to_the_card(self):
        with self.db.connect() as db:
            self.db.upsert_detected(db, "car", self.record, "recovered", T0)
        self.assertEqual(self.db.pending_refuels("car")["count"], 1, "an unpriced recovered refuel is pending")
        self.detect({**self.record, "volume_after": 44.0, "litres_estimated": 31.6})
        row = self.db.refuels("car")[0]
        self.assertEqual((row["quality"], row["litres"]), ("confirmed", 31.6))
        self.assertEqual(self.db.pending_refuels("car")["count"], 1)
        # a priced, corrected, dismissed or deleted recovered refuel stays as it is
        for change in ("total", "litres", "dismiss", "delete"):
            ident = refuel.event_id(T0 + 86400 * (2 + ["total", "litres", "dismiss", "delete"].index(change)))
            record = {**self.record, "id": ident, "t": int(ident.split("-")[1])}
            with self.db.connect() as db:
                self.db.upsert_detected(db, "car", record, "recovered", T0)
            current = next(r for r in self.db.refuels("car") if r["id"] == ident)
            if change in ("total", "litres"):
                self.db.save_refuel("car", ident, {change: 50.0}, current["revision"])
            else:
                self.db.remove_refuel("car", ident, change, current["revision"])
            self.detect({**record, "volume_after": 45.0, "litres_estimated": 32.6})
            stored = next(r for r in self.db.refuels("car", include_removed=True) if r["id"] == ident)
            self.assertEqual(stored["quality"], "recovered", change)
            self.assertNotEqual(stored["litres_estimated"], 32.6, change)

    # ---- one fuel source per car: the fuel level (%) by default, or litres ----
    def level(self, readings, entity="sensor.s05_fuel_level"):
        self.db.record_update("car", [(entity, t, str(v), "%") for t, v in readings], [], {})

    def pct(self, t, litres, before_t=None):
        record = {"id": "refuel-pct-%d" % t, "t": t, "before_t": before_t, "volume_before": 10.0, "volume_after": 10.0 + litres,
                  "litres_estimated": litres, "source": "fuel_percent", "quality": "percent"}
        self.db.record_update("car", [], [], {}, [record])
        return next((r for r in self.db.refuels("car", include_removed=True) if r["id"] == record["id"]), None)

    def litre_rise(self, before_t, t, before, after):
        record = {"id": refuel.event_id(t), "t": t, "before_t": before_t, "volume_before": before, "volume_after": after,
                  "litres_estimated": round(after - before, 3)}
        self.db.record_update("car", [], [], {}, [record])

    def test_the_fuel_level_history_is_recovered_once_from_percent(self):
        day = 86400
        self.level([(T0, 20), (T0 + 60, 20), (T0 + 3600, 85), (T0 + 3660, 85)])
        added = recover(self.db, "car", "sensor.s05_fuel_level", now=T0 + day, capacity=51)
        self.assertEqual(added, 1)
        row = self.db.refuels("car")[0]
        self.assertEqual((row["source"], row["quantity_source"], row["quality"], row["total"]), ("fuel_percent", "fuel_percent", "recovered", None))
        self.assertAlmostEqual(row["litres"], 65 / 100 * 51, places=3)
        self.assertTrue(row["id"].startswith("refuel-pct-"))
        self.assertIsNotNone(self.db.get("car", refuel.HISTORY_FLAG))
        self.assertEqual(self.db.pending_refuels("car")["count"], 1, "an unpriced refuel from the fuel level can be completed on the card")
        # idempotent, and a changed tank capacity never rewrites a saved record
        self.assertEqual(recover(self.db, "car", "sensor.s05_fuel_level", now=T0 + day, capacity=80), 0)
        self.assertAlmostEqual(self.db.refuels("car")[0]["litres"], 33.15, places=3)

    def test_a_switch_keeps_records_and_never_counts_one_refuel_twice(self):
        first = self.pct(T0, 28.56, before_t=T0 - 600)  # found from the fuel level, then the user switches to litres
        # the litre detector (seeded before the refuel) sees the same rise after the switch: not added
        self.litre_rise(T0 - 1200, T0 + 3 * 3600, 12.0, 41.0)
        self.assertEqual([(r["id"], r["source"]) for r in self.db.refuels("car", include_removed=True)], [(first["id"], "fuel_percent")])
        # also when the fuel-level record was dismissed or priced: the user's choice stands
        self.db.remove_refuel("car", first["id"], "dismiss", first["revision"])
        self.litre_rise(T0 - 1200, T0 + 3 * 3600 + 60, 12.0, 41.5)
        self.assertEqual(len(self.db.refuels("car", include_removed=True)), 1)
        # a later, separate refuel from litres is recorded; the fuel-level record stays as it was
        self.litre_rise(T0 + 5 * 86400 - 600, T0 + 5 * 86400, 10.0, 40.0)
        rows = sorted(self.db.refuels("car", include_removed=True), key=lambda r: r["t"])
        self.assertEqual([(r["source"], r["litres"], r["status"]) for r in rows],
                         [("fuel_percent", 28.56, "dismissed"), ("sensor", 30.0, "pending")])
        # and the other way round: a fuel-level detection next to a litre record is not added
        self.assertIsNone(self.pct(T0 + 5 * 86400 + 120, 29.0, before_t=T0 + 5 * 86400 - 900))
        self.assertEqual(len(self.db.refuels("car", include_removed=True)), 2)

    def test_old_or_removed_manual_records_never_hide_a_later_fill_up(self):
        day = 86400
        fill = lambda t, before_t: {"id": "refuel-pct-%d" % t, "t": t, "before_t": before_t, "volume_before": 10.0,
                                    "volume_after": 40.0, "litres_estimated": 30.0, "source": "fuel_percent", "quality": "percent"}
        # a 4 L top-up entered by hand and deleted again, inside a flat baseline (review probe)
        deleted = self.db.create_refuel("car", (T0 + 3 * day) * 1000, 4, 8, now=T0 + 10 * day)["row"]
        self.db.remove_refuel("car", deleted["id"], "delete", deleted["revision"], now=T0 + 10 * day)
        self.db.record_update("car", [], [], {}, [fill(T0 + 7 * day, T0)])
        # a kept small top-up entered by hand days before the fill-up, while the level stayed flat
        self.db.create_refuel("car", (T0 + 12 * day) * 1000, 4, 8, now=T0 + 20 * day)
        self.db.record_update("car", [], [], {}, [fill(T0 + 16 * day, T0 + 11 * day)])
        self.assertEqual(sorted((r["source"], r["litres"]) for r in self.db.refuels("car")),
                         [("fuel_percent", 30.0), ("fuel_percent", 30.0), ("manual", 4.0)])
        # a kept manual record within OVERLAP of the rise is the same refuel: not added again (also with litres)
        self.db.create_refuel("car", (T0 + 30 * day - 2 * 3600) * 1000, 30, 55, now=T0 + 40 * day)
        self.db.record_update("car", [], [], {}, [fill(T0 + 30 * day, T0 + 29 * day)])
        self.litre_rise(T0 + 30 * day - 600, T0 + 30 * day + 1800, 10.0, 40.0)
        self.assertEqual(len(self.db.refuels("car")), 4)

    def test_single_source_refuels_are_unchanged(self):
        self.detect()
        self.litre_rise(T0 + 86400 - 600, T0 + 86400, 10.0, 40.0)
        self.assertEqual(sorted(r["litres"] for r in self.db.refuels("car")), [30.0, 31.4])
        lone = self.pct(T0 + 9 * 86400, 25.0, before_t=T0 + 9 * 86400 - 600)
        self.assertEqual((lone["source"], lone["litres"]), ("fuel_percent", 25.0))
        # a fuel-level record is saved and removed like any other; nothing else changes
        lone = self.db.save_refuel("car", lone["id"], {"litres": 26.0, "total": 45}, lone["revision"])
        self.assertEqual((lone["litres"], lone["quantity_source"]), (26.0, "corrected"))
        self.assertEqual(sorted(r["litres"] for r in self.db.refuels("car")), [26.0, 30.0, 31.4])

    def test_a_tank_capacity_change_never_looks_like_a_refuel(self):
        state = refuel.rescale({}, 51)
        found = []
        for i, (pct, cap) in enumerate([(50, 51), (50.5, 51), (50, 65), (50, 65), (49.5, 65)]):  # review probe
            refuel.rescale(state, cap)
            found += refuel.feed(state, 1000 + i * 60, refuel.percent_reading(pct, "%", cap))
        self.assertEqual(found, [])
        self.assertAlmostEqual(state["base"], 49.5 / 100 * 65, places=2)
        # an open refuel is scaled too, and a state saved before the capacity was stored starts again
        state = {"capacity": 50, "base": 10, "event": {"before": 10, "after": 40, "last_v": 40}, "low": [5, 1, 10]}
        refuel.rescale(state, 60)
        self.assertEqual((state["base"], state["event"]["after"], state["low"]), (12, 48, [6, 1, 12]))
        self.assertEqual(refuel.rescale({"base": 20}, 51), {"capacity": 51})

    def test_percent_readings_and_tank_capacity(self):
        self.assertEqual(refuel.percent_reading("50", "%", 51), 25.5)
        self.assertEqual((refuel.fuel_source({}), refuel.fuel_source({"refuel_source": "volume"}),
                          refuel.fuel_source({"refuel_source": "x"})), ("volume", "volume", "volume"))
        self.assertEqual(refuel.fuel_source({"refuel_source": "level"}), "level")
        for state, unit in (("101", "%"), ("-1", "%"), ("unavailable", "%"), ("50", "L")):
            self.assertIsNone(refuel.percent_reading(state, unit, 51), (state, unit))
        self.assertEqual(refuel.tank_litres({}), 51)
        self.assertEqual(refuel.tank_litres({"fuel_tank_l": 60}), 60)
        for bad in (10, 500, "x", True, None):
            self.assertEqual(refuel.tank_litres({"fuel_tank_l": bad}), 51)


class MigrationTests(unittest.TestCase):
    def test_version_two_archive_upgrades_and_keeps_its_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = str(Path(tmp) / "archive.sqlite")
            db = Database(path)
            db.initialize()
            db.ensure_vehicle("car", "Car", {"prefix": "s05", "battery_entity": "sensor.battery"})
            db.put("car", "costs", {"profiles": [], "sessions": {"1": {"total": 3}}})
            db.save_session("car", {"id": "s1", "s": 1000, "e": 2000, "live": False})
            with db.connect() as conn:  # make it a version 2 archive, as written by 2.0.1-b6 and older
                conn.execute("DROP TABLE refuels")
                conn.execute("PRAGMA user_version=2")
            upgraded = Database(path)
            upgraded.initialize()
            self.assertEqual(upgraded.schema_version(), 4)
            self.assertEqual(upgraded.get("car", "costs"), {"profiles": [], "sessions": {"1": {"total": 3}}})
            self.assertEqual([s["id"] for s in upgraded.sessions("car")], ["s1"])
            self.assertEqual(upgraded.refuels("car"), [])
            with closing(sqlite3.connect(path)) as conn:
                conn.execute("PRAGMA user_version=5")
                conn.commit()
            with self.assertRaises(RuntimeError):
                Database(path).initialize()


class RecoveryMergeTests(unittest.TestCase):
    """The history recovery reads the recorder and the archive: merged, de-duplicated and converted before detection."""

    def test_merge_drops_none_sorts_and_keeps_one_reading_per_timestamp(self):
        merged = refuel.merge_series([(30, 3.0), (10, None), (20, 2.0)], [(20, 9.0), (5, 1.0), (30, 3.0)])
        self.assertEqual(merged, [(5, 1.0), (20, 2.0), (30, 3.0)], "the first source wins at the same timestamp")
        self.assertEqual(refuel.merge_series(None, [], [(1, 1.0)]), [(1, 1.0)])

    def test_states_series_converts_levels_and_drops_invalid_states(self):
        self.assertEqual(refuel.states_series([(1, "25"), (2, "unavailable"), (3, "81")], "%", 51),
                         [(1, 12.75), (3, 41.31)])
        self.assertEqual(refuel.states_series([(1, "12.5"), (2, "unknown")], "L"), [(1, 12.5)])
        self.assertEqual(refuel.states_series([(1, "12.5")], "kWh"), [])

    def test_recorder_and_archive_give_the_25_to_81_percent_refuel_of_28_56_litres(self):
        t0 = T0 - 2 * 86400
        recorder = refuel.states_series([(t0, "25"), (t0 + 60, "25"), (t0 + 3600, "81")], "%", 51)
        archive = refuel.states_series([(t0 + 3600, "81"), (t0 + 3660, "81")], "%", 51)
        records = refuel.history_records(refuel.merge_series(recorder, archive), percent=True)
        self.assertEqual(len(records), 1)
        self.assertAlmostEqual(records[0]["litres_estimated"], 28.56, places=2)
        self.assertTrue(records[0]["id"].startswith("refuel-pct-"))

    def test_the_recovered_flag_is_the_v2_key(self):
        self.assertEqual(refuel.HISTORY_FLAG, "refuel_history_v2")


if __name__ == "__main__":
    unittest.main()

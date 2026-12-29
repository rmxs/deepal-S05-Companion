"""Charge plan health: plan list parsing, health rows, the plan log and the debug view. Everything is mocked."""
import asyncio
import importlib
import json
import time
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch

STUBS = {name: ModuleType(name) for name in (
    "homeassistant", "homeassistant.const", "homeassistant.core", "homeassistant.helpers",
    "homeassistant.helpers.entity_registry", "homeassistant.helpers.event", "homeassistant.helpers.storage",
    "homeassistant.helpers.dispatcher")}
STUBS["homeassistant.const"].EVENT_CALL_SERVICE = "call_service"
STUBS["homeassistant.core"].callback = lambda func: func
STUBS["homeassistant.helpers"].entity_registry = STUBS["homeassistant.helpers.entity_registry"]
STUBS["homeassistant.helpers.event"].async_track_state_change_event = lambda hass, ids, cb: (lambda: None)
SENT = []
STUBS["homeassistant.helpers.dispatcher"].async_dispatcher_send = lambda hass, signal, *args: SENT.append((signal, args))
STUBS["homeassistant.helpers.event"].async_track_time_interval = lambda hass, cb, interval: (lambda: None)
STUBS["homeassistant.helpers.event"].async_call_later = lambda hass, seconds, action: (lambda: None)


class FakeStore:
    """Stands in for the Home Assistant storage helper: keeps what was saved in memory."""
    saved = {}

    def __init__(self, hass, version, key):
        self.key = key

    async def async_load(self):
        return FakeStore.saved.get(self.key)

    async def async_save(self, data):
        FakeStore.saved[self.key] = data

    def async_delay_save(self, producer, delay):
        FakeStore.saved[self.key] = producer()
        FakeStore.delayed = delay


STUBS["homeassistant.helpers.storage"].Store = FakeStore
package = ModuleType("dcplan")
package.__path__ = [str(Path(__file__).resolve().parents[1] / "custom_components/deepal_companion")]
with patch.dict(sys.modules, {**STUBS, "dcplan": package}):
    plan_health = importlib.import_module("dcplan.plan_health")

PLACEHOLDER = {"planId": 1, "isValid": 0, "startTime": "0100", "endTime": "2300"}


def coordinator(plans, log=None):
    condition = SimpleNamespace(raw_data={"charge": {"chargePlanList": plans}} if plans is not None else {})
    return SimpleNamespace(data={"car": condition}, vehicles=[SimpleNamespace(car_id="car")], async_add_listener=lambda cb: (lambda: None))


def info_for(plans, switch="on"):
    parsed = plan_health.read_plans(coordinator(plans), "car")
    return {"plans": parsed, "switch": switch, "facts": plan_health.analyse(parsed, switch) if parsed is not None else None}


class Parsing(unittest.TestCase):
    def test_plans_keep_order_and_flag_the_default_plan(self):
        plans = plan_health.read_plans(coordinator([
            {"planId": 2123, "isValid": 1, "startTime": "0000", "endTime": "0800"}, PLACEHOLDER]), "car")
        self.assertEqual([p["id"] for p in plans], ["2123", "1"])
        self.assertEqual((plans[0]["start"], plans[0]["end"], plans[0]["active"]), ("00:00", "08:00", True))
        self.assertTrue(plans[1]["placeholder"])
        self.assertFalse(plans[1]["active"])

    def test_missing_list_is_none_not_empty(self):
        self.assertIsNone(plan_health.read_plans(coordinator(None), "car"))
        self.assertEqual(plan_health.read_plans(coordinator([]), "car"), [])

    def test_mqtt_vehicle_reads_the_plan_list_copied_into_the_battery(self):
        condition = SimpleNamespace(raw_data={}, battery=SimpleNamespace(charge_plans=[
            {"planId": 7, "isValid": 1, "startTime": "2300", "endTime": "0700"}, PLACEHOLDER]))
        coord = SimpleNamespace(data={"car": condition})
        plans = plan_health.read_plans(coord, "car")
        self.assertEqual([(p["id"], p["active"], p["start"], p["end"]) for p in plans], [("7", True, "23:00", "07:00"), ("1", False, "01:00", "23:00")])

    def test_empty_battery_list_means_not_loaded_yet(self):
        condition = SimpleNamespace(raw_data={}, battery=SimpleNamespace(charge_plans=[]))
        self.assertIsNone(plan_health.read_plans(SimpleNamespace(data={"car": condition}), "car"))

    def test_raw_list_wins_over_the_battery_copy(self):
        condition = SimpleNamespace(raw_data={"charge": {"chargePlanList": [PLACEHOLDER]}}, battery=SimpleNamespace(charge_plans=[{"planId": 7, "isValid": 1}]))
        self.assertEqual([p["id"] for p in plan_health.read_plans(SimpleNamespace(data={"car": condition}), "car")], ["1"])

    def test_bad_entries_are_skipped(self):
        plans = plan_health.read_plans(coordinator(["x", {"isValid": 1}, PLACEHOLDER]), "car")
        self.assertEqual([p["id"] for p in plans], ["1"])


class Checks(unittest.TestCase):
    def row(self, plans, switch="on"):
        rows = plan_health.plan_checks(info_for(plans, switch))
        self.assertEqual(len(rows), 1)
        return rows[0]

    def test_no_row_without_plan_entities(self):
        self.assertEqual(plan_health.plan_checks(None), [])

    def test_active_plan_is_ok_and_shows_times(self):
        row = self.row([{"planId": 22, "isValid": 1, "startTime": "0000", "endTime": "1500"}, PLACEHOLDER])
        self.assertEqual((row["id"], row["status"]), ("plan", "ok"))
        self.assertIn("00:00 to 15:00", row["detail"])

    def test_off_plan_is_ok(self):
        row = self.row([{"planId": 22, "isValid": 0, "startTime": "0000", "endTime": "1500"}, PLACEHOLDER], switch="off")
        self.assertEqual(row["status"], "ok")
        self.assertIn("Plan off", row["detail"])

    def test_an_off_app_plan_with_the_switch_on_is_a_disagreement(self):
        # Live S05 PHEV: plan 1 is the plan saved in the app or on the car, not a placeholder.
        row = self.row([PLACEHOLDER], switch="on")
        self.assertEqual(row["status"], "warning")

    def test_the_first_plan_is_the_one_followed_and_short_times_are_padded(self):
        # The car and the app follow only the first entry, even when an older one is active.
        first = {"planId": 6, "isValid": 1, "startTime": "930", "endTime": "1700"}
        older = {"planId": 1, "isValid": 1, "startTime": "0300", "endTime": "0900"}
        facts = plan_health.analyse(plan_health.read_plans(coordinator([first, older]), "car"), "on")
        self.assertEqual((facts["shown"]["id"], facts["shown"]["start"], facts["mismatch"]), ("6", "09:30", False))
        self.assertEqual([p["id"] for p in facts["older_active"]], ["1"])
        plans = plan_health.read_plans(coordinator([first, older]), "car")
        self.assertEqual([(p["followed"], p["source"]) for p in plans], [(True, "home_assistant"), (False, "app_or_car")])

    def test_an_off_app_plan_shows_its_times(self):
        row = self.row([PLACEHOLDER], switch="off")
        self.assertEqual((row["status"], row["detail"]), ("ok", "Plan off, 01:00 to 23:00."))

    def test_a_plan_without_an_end_charges_until_full(self):
        full = {"planId": 1, "isValid": 1, "startTime": "1402"}
        row = self.row([full], switch="on")
        self.assertEqual((row["status"], row["detail"]), ("ok", "Plan on, from 14:02 until full."))
        row = self.row([{**full, "isValid": 0}], switch="off")
        self.assertEqual(row["detail"], "Plan off, from 14:02 until full.")

    def test_an_older_active_record_warns(self):
        row = self.row([{"planId": 3, "isValid": 1, "startTime": "0000", "endTime": "0800"},
                        {"planId": 1, "isValid": 1, "startTime": "0300", "endTime": "0900"}, PLACEHOLDER])
        self.assertEqual(row["status"], "warning")
        self.assertEqual(row["args"], ["1"])

    def test_plan_changes_tell_records_with_the_same_id_apart(self):
        def parse(raw):
            return plan_health.read_plans(coordinator(raw), "car")
        a = {"planId": 1, "isValid": 1, "startTime": "1402"}
        b = {"planId": 1, "isValid": 0, "startTime": "0300", "endTime": "0900"}
        # A new save adds a record with the same id on top: only that one is "added".
        events = plan_health.plan_changes(parse([b]), parse([a, b]))
        self.assertEqual([(e, p["start"]) for e, p in events], [("plan_added", "14:02")])
        # A time edit of the followed plan is a change, not removed + added.
        events = plan_health.plan_changes(parse([a, b]), parse([{**a, "startTime": "1400"}, b]))
        self.assertEqual([(e, p["start"]) for e, p in events], [("plan_changed", "14:00")])
        # Only the state changed: one change, matched by id and times.
        events = plan_health.plan_changes(parse([a, b]), parse([{**a, "isValid": 0}, b]))
        self.assertEqual([(e, p["active"]) for e, p in events], [("plan_changed", False)])
        # Identical records are matched in order; removing one is one "removed".
        events = plan_health.plan_changes(parse([b, b]), parse([b]))
        self.assertEqual([e for e, _ in events], ["plan_removed"])

    def test_switch_and_car_disagreeing_warns(self):
        row = self.row([{"planId": 3, "isValid": 0, "startTime": "0000", "endTime": "0800"}, PLACEHOLDER], switch="on")
        self.assertEqual(row["status"], "warning")

    def test_unavailable_switch_does_not_warn(self):
        row = self.row([{"planId": 3, "isValid": 1, "startTime": "0000", "endTime": "0800"}], switch="unavailable")
        self.assertEqual(row["status"], "ok")

    def test_missing_list_is_not_a_problem_and_falls_back_to_the_entities(self):
        row = plan_health.plan_checks({"plans": None, "switch": "on", "facts": None, "times": {"start": "01:00", "end": "08:00"}})[0]
        self.assertEqual((row["status"], row["detail"]), ("ok", "Plan on, 01:00 to 08:00."))
        row = plan_health.plan_checks({"plans": None, "switch": "off", "facts": None, "times": {"start": "01:00", "end": "08:00"}})[0]
        self.assertEqual((row["status"], row["detail"]), ("ok", "Plan off, 01:00 to 08:00."))

    def test_missing_list_without_entity_values_is_still_ok(self):
        row = plan_health.plan_checks({"plans": None, "switch": "unavailable", "facts": None, "times": {"start": None, "end": None}})[0]
        self.assertEqual((row["status"], row["detail"], row["fix"]), ("ok", "The plan list from the car is not available yet.", ""))

    def test_entity_time_trims_seconds_and_ignores_bad_states(self):
        self.assertEqual(plan_health.entity_time(SimpleNamespace(state="01:00:00")), "01:00")
        self.assertIsNone(plan_health.entity_time(SimpleNamespace(state="unavailable")))
        self.assertIsNone(plan_health.entity_time(None))


class Log(unittest.TestCase):
    def log(self, tracked=("switch.s05_charge_schedule",)):
        log = plan_health.PlanLog(SimpleNamespace(hass=None))
        log.tracked = tracked
        return log

    @staticmethod
    def service(domain, service, data):
        return SimpleNamespace(data={"domain": domain, "service": service, "service_data": data})

    def test_card_service_call_is_recorded(self):
        log = self.log()
        log._watched = SimpleNamespace(vehicles=[object()])
        log._service(self.service("deepal", "set_charge_schedule", {"start_time": "00:00", "end_time": "08:00", "enabled": True}))
        row = log.rows[0]
        self.assertEqual((row["event"], row["service"]), ("service", "deepal.set_charge_schedule"))
        # The log marks the call as attempted: what the car answered is recorded by the plan sync, not here.
        self.assertEqual(row["data"], {"start_time": "00:00", "end_time": "08:00", "enabled": True, "result": "attempted"})

    def test_untargeted_service_call_is_skipped_when_there_are_several_vehicles(self):
        log = self.log()
        log._watched = SimpleNamespace(vehicles=[object(), object()])
        log._service(self.service("deepal", "set_charge_schedule", {"start_time": "00:00", "end_time": "08:00", "enabled": True}))
        log._service(self.service("deepal", "set_charge_schedule", {"entity_id": "switch.s05_charge_schedule", "enabled": True}))
        self.assertEqual(len(log.rows), 1)

    def test_switch_call_only_counts_for_the_plan_entity(self):
        log = self.log()
        log._service(self.service("switch", "turn_off", {"entity_id": "switch.s05_charge_schedule"}))
        log._service(self.service("switch", "turn_off", {"entity_id": "switch.kitchen"}))
        log._service(self.service("light", "turn_on", {"entity_id": "light.x"}))
        self.assertEqual(len(log.rows), 1)

    def test_state_change_recorded_only_when_the_state_differs(self):
        log = self.log()
        state = lambda value: SimpleNamespace(state=value, entity_id="switch.s05_charge_schedule")
        log._state(SimpleNamespace(data={"old_state": state("on"), "new_state": state("on")}))
        log._state(SimpleNamespace(data={"old_state": state("on"), "new_state": state("off")}))
        log._state(SimpleNamespace(data={"old_state": state("off"), "new_state": None}))
        self.assertEqual([(r["old"], r["new"]) for r in log.rows], [("on", "off")])

    def test_log_keeps_seven_days_and_drops_older_rows(self):
        log = self.log()
        now = time.time()
        log.rows.extend([{"time": now - 8 * 86400, "source": "ha", "event": "state"},
                         {"time": now - 6.9 * 86400, "source": "ha", "event": "state"},
                         {"time": now - 60, "source": "ha", "event": "state"}])
        log.prune()
        self.assertEqual(len(log.rows), 2)
        self.assertEqual(plan_health.RETENTION, 7 * 86400)

    def test_open_health_pages_are_told_when_the_plan_activity_changes(self):
        log = plan_health.PlanLog(SimpleNamespace(hass=None, vehicle="s05"))
        SENT.clear()
        log.add("state", entity="switch.s05_charge_schedule", old="on", new="off")
        self.assertEqual(SENT, [(plan_health.PLAN_SIGNAL, ("s05",))])

    def test_a_plan_the_car_adds_or_removes_is_pushed_once_per_change(self):
        log = plan_health.PlanLog(SimpleNamespace(hass=None, vehicle="s05"))
        log._entities = {"switch": "switch.s05_charge_schedule"}
        def plan(pid, on):
            return {"id": str(pid), "active": on, "start": "01:00", "end": "08:00", "placeholder": False}
        feed = [[plan(7, True)]]
        with patch.object(plan_health, "find_source", return_value=(coordinator(None), "car")), \
             patch.object(plan_health, "read_plans", side_effect=lambda c, i: list(feed[0])):
            log.watch()          # first look is only the starting point
            SENT.clear()
            log.watch()          # nothing changed
            self.assertEqual(SENT, [])
            feed[0] = [plan(7, True), plan(8, False)]
            log.watch()
            self.assertEqual(len(SENT), 1)
            feed[0] = [plan(8, False)]
            log.watch()
            self.assertEqual(len(SENT), 2)

    def test_log_memory_is_bounded(self):
        log = self.log()
        for index in range(plan_health.MAX_ROWS + 20):
            log.add("state", entity="switch.x", old="a", new=str(index))
        self.assertEqual(len(log.rows), plan_health.MAX_ROWS)

    def test_service_data_that_is_not_json_is_made_plain(self):
        log = self.log()
        log._service(self.service("time", "set_value", {"entity_id": "switch.s05_charge_schedule", "value": SimpleNamespace()}))
        self.assertIsInstance(log.rows[0]["data"]["value"], str)

    def test_the_cars_list_is_read_again_soon_after_a_command(self):
        """Deepal Alternative hides the list after a command and would show it with its next update, up to 5 minutes later."""
        planned, asked, feed = [], [], [None]

        async def call(domain, service, data, blocking=False):
            asked.append((domain, service, data))

        def later(hass, seconds, action):
            entry = [seconds, action]
            planned.append(entry)
            return lambda: planned.remove(entry)
        log = self.log()
        log.runtime = SimpleNamespace(hass=SimpleNamespace(services=SimpleNamespace(async_call=call)))
        log._entities = {"switch": "switch.s05_charge_schedule"}

        def look(_runtime):
            plans = feed[0]
            return {"facts": plan_health.analyse(plans, "on") if plans else None}
        one = {"id": "8", "active": True, "start": "01:00", "end": "05:00"}
        with patch.object(plan_health, "async_call_later", later), patch.object(plan_health, "plan_info", look), patch.object(log, "watch", lambda: None):
            log.add("state", entity="switch.x", old="off", new="on")
            self.assertEqual(planned, [])
            for feed[0], waits in ((None, [40, 90]), ([one, {**one, "id": "7"}], [40, 90]), ([one], [40])):
                with self.subTest(list=feed[0]):
                    asked.clear()
                    log.add("service", service="deepal.set_charge_schedule")
                    log.add("service", service="deepal.set_charge_schedule")
                    seen = []
                    while planned:
                        self.assertEqual(len(planned), 1)  # the newest command replaces the earlier reading
                        seconds, action = planned.pop()
                        log._reading = None
                        seen.append(seconds)
                        asyncio.run(action(None))
                    self.assertEqual(seen, waits)
                    self.assertEqual(asked, [("homeassistant", "update_entity", {"entity_id": ["switch.s05_charge_schedule"]})] * len(waits))
            log.add("service", service="deepal.set_charge_schedule")
            asyncio.run(log.stop())
            self.assertEqual(planned, [])

    def test_opening_the_plan_window_reads_the_cars_list_now(self):
        """A change made in the Deepal app shows within seconds: read when the window opens, but never in a burst and never over a command."""
        asked, planned, clock = [], [], [1000.0]

        async def call(domain, service, data, blocking=False):
            asked.append((domain, service, data["entity_id"], blocking))

        def later(hass, seconds, action):
            planned.append(seconds)
            return planned.clear
        log = self.log()
        log.runtime = SimpleNamespace(hass=SimpleNamespace(services=SimpleNamespace(async_call=call)), plan_log=log)
        looked = []
        one = ("homeassistant", "update_entity", ["switch.s05_charge_schedule"], True)
        fake_time = SimpleNamespace(monotonic=lambda: clock[0], time=time.time)
        with patch.object(plan_health, "time", fake_time), patch.object(plan_health, "async_call_later", later), \
                patch.object(log, "watch", lambda: looked.append(1)), patch.object(plan_health, "debug_view", lambda runtime: {"available": True}):
            log._entities = {}
            self.assertFalse(asyncio.run(log.read_now()), "a car without a plan switch has nothing to read")
            log._entities = {"switch": "switch.s05_charge_schedule"}

            async def twice():
                return await asyncio.gather(log.read_now(), log.read_now())
            self.assertEqual(sorted(asyncio.run(twice())), [False, True], "two windows that open together read once")
            self.assertEqual((asked, looked), ([one], [1]))
            clock[0] += plan_health.READ_GAP - 1
            self.assertFalse(asyncio.run(log.read_now()))
            clock[0] += 1
            self.assertEqual(asyncio.run(plan_health.read_view(log.runtime)), {"available": True})
            self.assertEqual(asked, [one, one])
            clock[0] += 60
            log.add("service", service="deepal.set_charge_schedule")
            self.assertEqual(planned, [40])
            self.assertFalse(asyncio.run(log.read_now()), "the reading after the command brings the answer")
            self.assertEqual((len(asked), planned), (2, [40]))
        self.assertEqual({entry[:2] for entry in asked}, {("homeassistant", "update_entity")}, "nothing is ever sent to the car")

    def test_open_pages_are_told_when_the_cars_list_is_back(self):
        """After a command the list is hidden for a while; it can come back unchanged, and a page that waits must still hear it."""
        log = self.log()
        log._entities = {"switch": "switch.s05_charge_schedule"}
        lists = [[PLACEHOLDER], None, None, [PLACEHOLDER], [PLACEHOLDER]]
        told = []
        for raw in lists:
            SENT.clear()
            with patch.object(plan_health, "find_source", lambda hass, entities, raw=raw: (log._watched or coordinator(raw), "car")):
                if log._watched is not None:
                    log._watched.data = coordinator(raw).data
                log.watch()
            told.append(len(SENT))
        self.assertEqual(told, [0, 0, 0, 1, 0])
        self.assertEqual(list(log.rows), [], "nothing changed, so nothing is written to the log")

    def test_a_failed_reading_leaves_the_view_as_it_is(self):
        async def call(*_args, **_kwargs):
            raise RuntimeError("offline")
        log = self.log()
        log.runtime = SimpleNamespace(hass=SimpleNamespace(services=SimpleNamespace(async_call=call)), plan_log=log)
        log._entities = {"switch": "switch.s05_charge_schedule"}
        with patch.object(log, "watch", lambda: None), patch.object(plan_health, "debug_view", lambda runtime: {"available": True}):
            self.assertEqual(asyncio.run(plan_health.read_view(log.runtime)), {"available": True})

    def test_the_log_survives_a_restart_and_leaves_out_old_rows(self):
        FakeStore.saved = {}
        runtime = SimpleNamespace(hass=SimpleNamespace(bus=SimpleNamespace(async_listen=lambda *a: (lambda: None))), vehicle="Veh-1", _device_id=None)
        first = plan_health.PlanLog(runtime)
        asyncio.run(first.start())
        first.add("state", entity="switch.x", old="off", new="on")
        asyncio.run(first.stop())
        key = "deepal_companion_plan_log_veh_1"
        self.assertEqual(len(FakeStore.saved[key]["rows"]), 1)
        FakeStore.saved[key]["rows"].append({"time": time.time() - 9 * 86400, "source": "ha", "event": "state"})
        second = plan_health.PlanLog(runtime)
        asyncio.run(second.start())
        self.assertEqual([row["new"] for row in second.rows], ["on"])
        asyncio.run(second.stop())

    def test_a_damaged_saved_log_starts_a_new_one(self):
        FakeStore.saved = {"deepal_companion_plan_log_veh_2": {"rows": ["x", {"time": "bad", "event": "state"}, {"event": "state"}]}}
        runtime = SimpleNamespace(hass=SimpleNamespace(bus=SimpleNamespace(async_listen=lambda *a: (lambda: None))), vehicle="veh_2", _device_id=None)
        log = plan_health.PlanLog(runtime)
        asyncio.run(log.start())
        self.assertEqual(len(log.rows), 0)
        asyncio.run(log.stop())

    def test_plan_list_changes_are_logged_from_the_car_side(self):
        log = self.log()
        log._entities = {"switch": "switch.s05_charge_schedule"}
        log.runtime = SimpleNamespace(hass=None)
        listeners = []
        plans = [{"planId": 1, "isValid": 0, "startTime": "0100", "endTime": "2300"}]
        coord = coordinator(plans)
        coord.async_add_listener = lambda cb: listeners.append(cb) or (lambda: None)
        with patch.object(plan_health, "find_source", return_value=(coord, "car")):
            log.watch()
            self.assertEqual(len(log.rows), 0)  # the first look is only the starting point
            log.watch()
            self.assertEqual(len(listeners), 1)  # listens once
            coord.data["car"].raw_data = {"charge": {"chargePlanList": [{"planId": 9, "isValid": 1, "startTime": "0000", "endTime": "0800"}] + plans}}
            log.watch()
            coord.data["car"].raw_data = {"charge": {"chargePlanList": [{"planId": 9, "isValid": 0, "startTime": "0000", "endTime": "0800"}] + plans}}
            log.watch()
            coord.data["car"].raw_data = {"charge": {"chargePlanList": plans}}
            log.watch()
        self.assertEqual([(r["event"], r["plan_id"], r["source"]) for r in log.rows],
                         [("plan_added", "9", "deepal"), ("plan_changed", "9", "deepal"), ("plan_removed", "9", "deepal")])


class DebugView(unittest.TestCase):
    def runtime(self, plans, deepal_log, own_log):
        hass = SimpleNamespace(states=SimpleNamespace(get=lambda entity: SimpleNamespace(state="on")))
        own = plan_health.PlanLog(SimpleNamespace(hass=None))
        own._entities = {"switch": "switch.s05_charge_schedule"}
        now = time.time()
        own.rows.extend({**row, "time": now - 1000 + row["time"]} for row in own_log)
        return SimpleNamespace(hass=hass, plan_log=own, _device_id="dev"), coordinator(plans, deepal_log)

    def test_view_lists_the_log_newest_first_and_names_the_shown_plan(self):
        plans = [{"planId": 9, "isValid": 1, "startTime": "0000", "endTime": "0800"}, PLACEHOLDER]
        runtime, coord = self.runtime(plans, [],
                                      [{"time": 10, "source": "ha", "event": "state", "entity": "switch.x", "old": "off", "new": "on"},
                                       {"time": 30, "source": "ha", "event": "service", "service": "deepal.set_charge_schedule", "entities": [], "data": {}}])
        with patch.object(plan_health, "plan_entities", return_value={"switch": "switch.s05_charge_schedule"}), \
                patch.object(plan_health, "find_source", return_value=(coord, "car")):
            view = plan_health.debug_view(runtime)
        self.assertTrue(view["available"])
        self.assertEqual((view["shown"], view["active"], view["switch"]), ("9", ["9"], "on"))
        self.assertEqual([r["event"] for r in view["log"]], ["service", "state"])
        self.assertEqual(view["retention_days"], 7)

    def test_view_before_the_first_vehicle_update_is_pending_and_carries_the_entity_times(self):
        runtime, coord = self.runtime(None, [], [])
        runtime.hass.states.get = lambda entity: SimpleNamespace(state={"switch.s05_charge_schedule": "on", "time.start": "01:00:00", "time.end": "08:00:00"}.get(entity))
        entities = {"switch": "switch.s05_charge_schedule", "start": "time.start", "end": "time.end"}
        with patch.object(plan_health, "plan_entities", return_value=entities), \
                patch.object(plan_health, "find_source", return_value=(coord, "car")):
            view = plan_health.debug_view(runtime)
        self.assertTrue(view["pending"])
        self.assertEqual((view["plans"], view["times"], view["switch"]), ([], {"start": "01:00", "end": "08:00"}, "on"))

    def test_vehicle_without_plan_entities_is_unavailable(self):
        runtime, _ = self.runtime([], [], [])
        with patch.object(plan_health, "plan_entities", return_value={}):
            self.assertEqual(plan_health.debug_view(runtime), {"available": False, "plans": [], "log": []})


class OnePlan(unittest.IsolatedAsyncioTestCase):
    """After a save in Home Assistant the car keeps one active plan: the ones that stay on behind it are deleted, once each.
    The clock, the car and its cloud are simulated: nothing here reaches a real car."""
    ENTITIES = {"switch": "switch.s05_charge_schedule", "start": "time.s05_start", "end": "time.s05_end"}

    def setUp(self):
        self.now, self.timers = 1000000.0, []
        self.plans, self.deleted, self.told, self.asked = [], [], [], 0
        self.stuck, self.refuse, self.s05, self.switch, self.on_delete = set(), set(), True, "on", None
        self.coordinator = coordinator(self.plans)
        self.coordinator.client = SimpleNamespace(control_charge_plan_delete=self.delete)
        self.coordinator.async_execute_command = self.execute
        self.options = []
        hass = SimpleNamespace(states=SimpleNamespace(get=self.state), services=SimpleNamespace(async_call=self.call), config=SimpleNamespace(language="en"))
        self.runtime = SimpleNamespace(hass=hass, vehicle="car", _device_id="dev", notifications=None)
        self.log = self.runtime.plan_log = plan_health.PlanLog(self.runtime)
        self.log._entities = dict(self.ENTITIES)

        async def tell(engine, rule, title, message, **more):
            self.told.append((rule["id"], title, message))
        clock = SimpleNamespace(time=lambda: self.now, monotonic=lambda: self.now)
        vehicle_model = ModuleType("custom_components.deepal.vehicle_model")
        vehicle_model.is_s05 = lambda vehicle: self.s05
        modules = {name: ModuleType(name) for name in ("custom_components", "custom_components.deepal")}
        limiter, texts = ModuleType("dcplan.charger_limit"), ModuleType("dcplan.phone_text")
        notifications = ModuleType("dcplan.notifications")
        notifications.notification_tag = lambda vehicle, kind: vehicle + "_" + kind
        limiter.tell, texts.tr = tell, lambda hass, text: text
        for patcher in (patch.object(plan_health, "time", clock), patch.object(plan_health, "async_call_later", self.later),
                        patch.object(plan_health, "plan_entities", lambda hass, device: dict(self.ENTITIES)),
                        patch.object(plan_health, "find_source", lambda hass, entities: (self.coordinator, "car")),
                        patch.dict(sys.modules, {**modules, "custom_components.deepal.vehicle_model": vehicle_model,
                                                 "dcplan.charger_limit": limiter, "dcplan.notifications": notifications, "dcplan.phone_text": texts})):
            patcher.start()
            self.addCleanup(patcher.stop)

    def state(self, entity):
        first = self.plans[0] if self.plans else {}
        clock = lambda text: (text[:2] + ":" + text[2:] + ":00") if text else "unknown"
        return SimpleNamespace(state={"switch.s05_charge_schedule": self.switch, "time.s05_start": clock(first.get("startTime")),
                                      "time.s05_end": clock(first.get("endTime"))}.get(entity), attributes={})

    async def call(self, domain, service, data, blocking=False):
        self.assertEqual((domain, service), ("homeassistant", "update_entity"))
        self.asked += 1

    def later(self, hass, seconds, action):
        entry = [self.now + seconds, action]
        self.timers.append(entry)
        return lambda: self.timers.remove(entry) if entry in self.timers else None

    async def execute(self, car_id, send, **options):
        self.options.append((car_id, options))
        return await send()

    async def delete(self, car_id, plan_id, *args):
        self.deleted.append(plan_id)
        if self.on_delete:
            self.on_delete(plan_id)
        if plan_id in self.refuse:
            raise RuntimeError("no signal")
        if plan_id not in self.stuck:
            self.plans[:] = [p for p in self.plans if str(p["planId"]) != plan_id]

    async def go(self, seconds):
        end = self.now + seconds
        while due := sorted((t for t in self.timers if t[0] <= end), key=lambda t: t[0]):
            self.timers.remove(due[0])
            self.now = due[0][0]
            await due[0][1](None)
        self.now = end

    @staticmethod
    def plan(ident, start="2300", end="0700", on=1):
        return {"planId": ident, "isValid": on, "startTime": start, "endTime": end}

    def save(self, start="23:00", end="07:00", enabled=True):
        self.log.add("service", service="deepal.set_charge_schedule", entities=[], data={"enabled": enabled, "start_time": start, "end_time": end, "result": "accepted"})

    async def test_the_older_plans_are_deleted_once_and_the_new_one_stays(self):
        self.plans[:] = [self.plan(9), self.plan(8, "0100", "0500"), self.plan(7, "0200", "0600"), self.plan(6, "0300", "0600", 0)]
        self.save()
        await self.go(129)
        self.assertEqual(self.deleted, [], "the car needs time to show the new plan first")
        await self.go(3600)
        self.assertEqual(self.deleted, ["8", "7"])
        self.assertEqual([p["planId"] for p in self.plans], [9, 6], "a plan that is off is left alone")
        self.assertEqual(self.options, [("car", {"serialize": True, "wake_first": True})] * 2)
        self.assertEqual([(r["plan_id"], r["result"]) for r in self.log.rows if r["event"] == "plan_delete"], [("8", "accepted"), ("7", "accepted")])
        self.assertEqual((self.told, self.asked, self.timers), ([], 3, []))

    async def test_nothing_is_sent_when_there_is_one_plan(self):
        self.plans[:] = [self.plan(9), self.plan(8, "0100", "0500", 0)]
        self.save()
        await self.go(3600)
        self.assertEqual((self.deleted, self.told), ([], []))

    async def test_a_plan_that_stays_is_told_once_and_never_sent_again(self):
        self.plans[:] = [self.plan(9), self.plan(8, "0100", "0500")]
        self.stuck = {"8"}
        self.save()
        await self.go(86400)
        self.assertEqual((self.deleted, len(self.told)), (["8"], 1))
        self.assertEqual(sum(r["event"] == "plan_left" for r in self.log.rows), 1)

    async def test_a_refused_delete_is_not_repeated_and_the_next_one_still_goes(self):
        self.plans[:] = [self.plan(9), self.plan(8, "0100", "0500"), self.plan(7, "0200", "0600")]
        self.refuse = {"8"}
        self.save()
        await self.go(86400)
        self.assertEqual((self.deleted, len(self.told)), (["8", "7"], 1))
        self.assertEqual([r["result"] for r in self.log.rows if r["event"] == "plan_delete"], ["failed", "accepted"])

    async def test_the_plan_of_the_car_or_its_app_is_never_deleted(self):
        self.plans[:] = [self.plan(9), self.plan(1, "0100", "0500"), self.plan(9, "0200", "0600")]
        self.save()
        await self.go(86400)
        self.assertEqual((self.deleted, self.told), ([], []))

    async def test_a_first_plan_that_is_not_the_one_asked_for_stops_everything(self):
        older = self.plan(8, "0100", "0500")
        for first in (self.plan(9, "2200"), self.plan(9, "2300", "0800"), self.plan(9, "2300", ""), self.plan(9, "2300", "0700", 0),
                      self.plan(1), self.plan(9, "", "")):
            with self.subTest(first=first):
                self.plans[:] = [first, older]
                self.save()
                await self.go(3600)
                self.assertEqual((self.deleted, self.told), ([], []))

    async def test_a_plan_without_an_end(self):
        self.plans[:] = [self.plan(9, "2300", ""), self.plan(8, "0100", "0500")]
        self.save(end="")
        await self.go(3600)
        self.assertEqual(self.deleted, ["8"])

    async def test_switched_off_leaves_no_older_plan_on(self):
        self.switch = "off"
        self.plans[:] = [self.plan(9, on=0), self.plan(8, "0100", "0500")]
        self.save(enabled=False)
        await self.go(3600)
        self.assertEqual(self.deleted, ["8"])

    def test_the_message_has_every_phone_language(self):
        for language in ("el", "de", "es", "it"):
            texts = json.loads((Path(plan_health.__file__).parent / "phone_text" / (language + ".json")).read_text(encoding="utf-8"))
            self.assertTrue(texts.get(plan_health.LEFT_TITLE) and texts.get(plan_health.LEFT_TEXT), language)

    async def test_only_on_an_s05(self):
        self.s05 = False
        self.plans[:] = [self.plan(9), self.plan(8, "0100", "0500")]
        self.save()
        await self.go(3600)
        self.assertEqual(self.deleted, [])

    async def test_an_older_deepal_alternative_without_these_functions(self):
        self.plans[:] = [self.plan(9), self.plan(8, "0100", "0500")]
        with patch.dict(sys.modules, {"custom_components.deepal.vehicle_model": ModuleType("custom_components.deepal.vehicle_model")}):
            self.save()
            await self.go(3600)
        del self.coordinator.async_execute_command
        self.save()
        await self.go(3600)
        self.assertEqual((self.deleted, self.told), ([], []))

    async def test_no_save_in_home_assistant_no_command(self):
        self.plans[:] = [self.plan(9), self.plan(8, "0100", "0500")]
        self.log.watch()
        self.plans.insert(0, self.plan(1, "0400", "0600"))  # changed in the Deepal app
        self.log.watch()
        await self.log.read_now()  # the plan window opens
        self.log.add("state", entity="switch.s05_charge_schedule", old="unavailable", new="on")  # connected again
        await self.go(86400)
        self.assertEqual((self.deleted, self.told), ([], []))

    async def test_a_newer_save_or_a_stop_ends_it_between_two_commands(self):
        for stop in (lambda _id: self.save("22:00"), lambda _id: self.log._entities.clear()):
            self.plans[:] = [self.plan(9), self.plan(8, "0100", "0500"), self.plan(7, "0200", "0600")]
            self.log._entities = dict(self.ENTITIES)
            self.deleted.clear()
            self.on_delete = stop
            self.save()
            await self.go(135)
            self.on_delete = None
            await self.go(3600)
            self.assertEqual((self.deleted, self.told), (["8"], []))


if __name__ == "__main__":
    unittest.main()

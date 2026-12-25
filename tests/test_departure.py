"""Departure, one time: the calculation (pure) and the steps that send, watch and put back a charge plan.
The car, the phones and the cabin are simulated: no test sends a real command or message."""
from copy import deepcopy
from datetime import datetime, timezone
import importlib
import json
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch
from zoneinfo import ZoneInfo

import test_preconditioning as pre  # the simulated cabin, clock and phones
from ha_fixtures import defaults

# Only what is missing: another module may have installed its own double (DR-11).
defaults("homeassistant.const", EVENT_CALL_SERVICE="call_service")
defaults("homeassistant.helpers.storage", Store=object)
defaults("homeassistant.core", Context=lambda user_id=None: SimpleNamespace(user_id=user_id))
dep = importlib.import_module("dcpkg.departure")
plan_health = importlib.import_module("dcpkg.plan_health")
charger_limit = importlib.import_module("dcpkg.charger_limit")
phone_text = importlib.import_module("dcpkg.phone_text")

ATHENS = ZoneInfo("Europe/Athens")
NIGHT = {"enabled": True, "start": "23:00", "end": "07:00", "until_full": False}


def at(text, fold=0):
    """Athens wall time as epoch seconds."""
    return datetime.fromisoformat(text).replace(tzinfo=ATHENS, fold=fold).timestamp()


def clock(ts):
    return datetime.fromtimestamp(ts, ATHENS).strftime("%d %H:%M")


# ---- the calculation ------------------------------------------------------------------------------------------------
class TimeTests(unittest.TestCase):
    def test_the_next_time_is_today_or_tomorrow(self):
        self.assertEqual(clock(dep.next_time("07:30", ATHENS, at("2026-11-16 07:00"))), "16 07:30")
        self.assertEqual(clock(dep.next_time("07:30", ATHENS, at("2026-11-16 07:30"))), "17 07:30", "this very minute has passed")
        self.assertEqual(clock(dep.next_time("00:00", ATHENS, at("2026-11-16 23:59"))), "17 00:00")
        for hour in range(24):  # never later than a day, whatever the hour
            now = at("2026-11-16 %02d:10" % hour)
            self.assertTrue(0 < dep.next_time("07:30", ATHENS, now) - now <= 86400)

    def test_a_time_the_spring_change_skips_moves_forward(self):
        found = dep.next_time("03:30", ATHENS, at("2027-03-27 20:00"))
        self.assertEqual(clock(found), "28 04:30")
        self.assertEqual(found - at("2027-03-28 02:30"), 3600)

    def test_the_autumn_hour_that_comes_twice_gives_the_next_one(self):
        first, second = at("2026-10-25 03:30"), at("2026-10-25 03:30", fold=1)
        self.assertEqual(second - first, 3600)
        self.assertEqual(dep.next_time("03:30", ATHENS, at("2026-10-24 20:00")), first)
        self.assertEqual(dep.next_time("03:30", ATHENS, first), second)
        self.assertEqual(clock(dep.next_time("03:30", ATHENS, second)), "26 03:30")


def charge(start=0, minutes=300, low=40, high=90, **more):
    return {"s": start * 1000, "e": (start + minutes * 60) * 1000, "from": low, "to": high, "live": False, "gap": False, "dc": False, **more}


class EstimateTests(unittest.TestCase):
    def test_only_finished_steady_charges_of_the_same_kind_count(self):
        self.assertTrue(dep.comparable(charge(), False))
        self.assertTrue(dep.comparable(charge(active_ms=290 * 60000), False))
        for wrong in (charge(live=True), charge(gap=True), charge(dc=True), charge(high=44), charge(low=None), charge(active_ms=100 * 60000),
                      charge(unverified_ms=5), charge(minutes=0)):
            self.assertFalse(dep.comparable(wrong, False), wrong)
        self.assertTrue(dep.comparable(charge(dc=True), True))

    def test_each_point_is_measured_and_the_first_partial_one_left_out(self):
        readings = [(0, 40), (60, 41), (660, 42), (660, "unavailable"), (1260, 43), (1300, 42), (3060, 44)]
        self.assertEqual(dep.charge_steps(charge(high=50), readings), {41: 10, 42: 10, 43: 30})
        self.assertEqual(dep.charge_steps(charge(high=50, minutes=100), []), {level: 10 for level in range(40, 50)}, "without readings: the average")
        self.assertEqual(dep.charge_steps(charge(high=50, minutes=300, active_ms=100 * 60000), [])[45], 10, "the time it was charging")

    def test_history_includes_the_slow_end_the_car_has_shown(self):
        steps = {**{level: 6 for level in range(50, 95)}, **{level: 18 for level in range(95, 100)}}
        found = dep.estimate(90, 100, charges=[steps], power_kw=7, capacity=60)
        self.assertEqual((found["basis"], found["charges"], found["power_kw"]), ("history", 1, None))
        self.assertEqual(found["minutes"], round((5 * 6 + 5 * 18) * 1.10))
        self.assertEqual(found["margin_minutes"], 12)

    def test_history_takes_the_middle_of_several_charges_and_slows_down_where_none_was_seen(self):
        found = dep.estimate(80, 82, charges=[{80: 5, 81: 5}, {80: 6, 81: 6}, {80: 60, 81: 60}])
        self.assertEqual(found["minutes"], round(12 * 1.1), "one odd charge does not decide")
        unseen = dep.estimate(96, 100, charges=[{level: 10 for level in range(50, 60)}])
        self.assertEqual(unseen["minutes"], round((2 * 15 + 2 * 25) * 1.1), "the stated factors near full")

    def test_power_then_the_stated_default_then_nothing(self):
        found = dep.estimate(50, 60, power_kw=6, capacity=60)
        self.assertEqual((found["basis"], found["minutes"], found["power_kw"]), ("power", 72, 6))
        found = dep.estimate(50, 60, capacity=18.4)
        self.assertEqual((found["basis"], found["power_kw"]), ("default", 2.07))
        self.assertEqual(found["minutes"], round(1.84 / 2.07 * 60 * 1.25))
        for nothing in (dep.estimate(None, 80, capacity=60), dep.estimate("unavailable", 80, capacity=60), dep.estimate(150, 80, capacity=60),
                        dep.estimate(50, 80), dep.estimate(50, 80, capacity=0, power_kw=5), dep.estimate(50, 80, capacity=60, dc=True)):
            self.assertEqual((nothing["basis"], nothing["minutes"], nothing["steps"]), ("none", None, None))

    def test_the_level_after_some_time(self):
        self.assertEqual([dep.level_after(62.4, [10] * 20, minutes) for minutes in (0, 9, 10, 95, 900)], [62, 62, 63, 71, 82])


def line(now, departure, *, level=60, target=90, stop_by="end_time", minutes=10, usual=NIGHT, charging=False):
    steps = None if minutes is None else [minutes] * max(0, target - (level or 0))
    return dep.timeline(now, departure, ATHENS, level=level, target=target, stop_by=stop_by, steps=steps, usual=usual, charging=charging)


class TimelineTests(unittest.TestCase):
    now, morning = at("2026-11-16 20:00"), at("2026-11-17 07:30")

    def test_over_midnight_from_the_start_of_the_normal_plan(self):
        out = line(self.now, self.morning)  # 30 points, 5 hours
        self.assertEqual((clock(out["start"]), out["start_reason"], clock(out["ready"])), ("16 23:00", "usual", "17 04:00"))
        self.assertEqual((out["short"], out["level_at_departure"], out["action"]), (False, 90, "temporary"))
        self.assertEqual(out["plan"], {"enabled": True, "start": "23:00", "end": "04:00", "until_full": False}, "the end time stops at the target")

    def test_short_time_starts_at_once_and_says_the_level(self):
        out = line(at("2026-11-16 15:00"), at("2026-11-16 18:00"))
        self.assertEqual((clock(out["start"]), out["start_reason"], out["ready"], out["short"]), ("16 15:03", "now", None, True))
        self.assertEqual(out["level_at_departure"], 77)  # 177 minutes of charging, 10 minutes a point
        self.assertEqual((out["plan"]["start"], out["plan"]["end"]), ("15:03", "18:00"))

    def test_too_little_time_after_the_usual_start_begins_earlier(self):
        out = line(self.now, self.morning, minutes=20)  # 10 hours: from 23:00 it would be 09:00
        self.assertEqual((out["start_reason"], clock(out["ready"])), ("now", "17 06:03"))

    def test_the_normal_plan_is_left_alone_when_it_already_does_the_job(self):
        for stop_by in ("limit", "car", "full"):
            out = line(self.now, self.morning, stop_by=stop_by)
            self.assertEqual((out["action"], out["why"], out["plan"], out["start_reason"]), ("usual", "usual_plan_fits", None, "usual"))
        out = line(self.now, self.morning, stop_by="full", usual={**NIGHT, "end": "02:00"})
        self.assertEqual((out["action"], out["plan"]["end"]), ("temporary", "07:30"), "it would end too early")
        endless = {"enabled": True, "start": "23:00", "end": None, "until_full": True}
        self.assertEqual(line(self.now, self.morning, stop_by="limit", usual=endless)["action"], "usual")
        self.assertEqual(line(self.now, self.morning, usual=endless)["action"], "temporary", "only an end time can stop at the target")

    def test_inside_the_running_normal_window(self):
        out = line(at("2026-11-17 00:30"), self.morning, stop_by="limit")
        self.assertEqual((out["action"], out["start_reason"]), ("usual", "now"))
        endless = {"enabled": True, "start": "23:00", "end": None, "until_full": True}
        self.assertEqual(line(at("2026-11-17 00:30"), self.morning, stop_by="limit", usual=endless, charging=True)["action"], "usual")
        self.assertEqual(line(at("2026-11-17 00:30"), self.morning, stop_by="limit", usual=endless)["action"], "temporary", "it may be over already")

    def test_no_plan_is_needed_when_the_plan_is_off_and_something_stops_the_charge(self):
        off = {**NIGHT, "enabled": False}
        out = line(self.now, self.morning, stop_by="limit", usual=off)
        self.assertEqual((out["action"], out["why"], out["start_reason"]), ("none", "no_plan_needed", "now"))
        self.assertEqual(line(self.now, self.morning, usual=off)["action"], "temporary")

    def test_already_at_the_target(self):
        out = line(self.now, self.morning, level=92)
        self.assertEqual((out["action"], out["why"], out["start"], out["level_at_departure"]), ("none", "already_there", None, 92))

    def test_no_figure_charges_until_the_departure(self):
        out = line(self.now, self.morning, level=None, minutes=None)
        self.assertEqual((out["stop_by"], out["ready"], out["short"], out["level_at_departure"]), ("departure", None, False, None))
        self.assertEqual((out["plan"]["start"], out["plan"]["end"]), ("20:03", "07:30"))

    def test_a_window_is_never_too_short_for_the_car_nor_too_long_for_a_day(self):
        out = line(self.now, self.morning, level=89, minutes=5)
        self.assertEqual((out["plan"]["start"], out["plan"]["end"]), ("23:00", "23:30"), "the car refuses less than 30 minutes")
        out = line(at("2026-11-16 08:00"), at("2026-11-17 07:55"), level=None, minutes=None, usual={**NIGHT, "enabled": False})
        self.assertEqual((out["start_reason"], out["plan"]["start"], out["plan"]["end"]), ("window", "09:00", "07:55"))

    def test_spring_night_loses_an_hour(self):
        now, leave = at("2027-03-27 20:00"), at("2027-03-28 07:30")
        self.assertEqual(leave - now, 10.5 * 3600)
        out = line(now, leave)
        self.assertEqual((clock(out["start"]), clock(out["ready"])), ("27 23:00", "28 05:00"), "five real hours after 23:00")
        self.assertEqual(out["plan"]["end"], "05:00")
        self.assertTrue(dep.clock_changes(now, leave, ATHENS))
        self.assertEqual(line(now, leave, minutes=16)["start_reason"], "now", "eight hours no longer fit after 23:00")
        self.assertEqual(line(at("2027-03-26 20:00"), at("2027-03-27 07:30"), minutes=16)["start_reason"], "usual")

    def test_autumn_night_gains_an_hour(self):
        now, leave = at("2026-10-24 20:00"), at("2026-10-25 07:30")
        out = line(now, leave)
        self.assertEqual((clock(out["start"]), clock(out["ready"])), ("24 23:00", "25 03:00"))
        self.assertEqual(out["ready"], at("2026-10-25 03:00", fold=1))
        self.assertEqual(line(now, leave, minutes=18)["start_reason"], "usual", "nine hours do fit this night")
        self.assertFalse(dep.clock_changes(at("2026-10-23 20:00"), at("2026-10-24 07:30"), ATHENS))

    def test_a_window_inside_the_hour_that_comes_twice_cannot_be_told_to_the_car(self):
        out = line(at("2026-10-25 03:40"), at("2026-10-25 03:35", fold=1), minutes=30)
        self.assertEqual((out["action"], out["plan"], out["reason"]), ("temporary", None, "clock_change"))

    def test_what_stops_the_charge(self):
        self.assertEqual(dep.stop_rule(90), (90, "end_time", False))
        self.assertEqual(dep.stop_rule(100), (100, "full", False))
        self.assertEqual(dep.stop_rule(90, 80), (80, "limit", True))
        self.assertEqual(dep.stop_rule(90, 90), (90, "limit", False))
        self.assertEqual(dep.stop_rule(80, 90), (80, "end_time", False), "the limit would stop too late")
        self.assertEqual(dep.stop_rule(100, None, 90), (90, "car", True))
        self.assertEqual(dep.stop_rule(100, None, 100), (100, "full", False))


class PlanTests(unittest.TestCase):
    @staticmethod
    def info(switch="on", start="23:00", end="07:00", full=None, plans="same"):
        if plans == "same":
            plans = [{"id": "2", "active": switch == "on", "start": start, "end": end or ""}]
        facts = plan_health.analyse(plans, switch) if plans is not None else None
        return {"plans": plans, "facts": facts, "plan": plan_health.describe_plan(switch, start, end, full, plans, full is not None)}

    def test_a_plan_is_read_only_when_every_part_is_known(self):
        self.assertEqual(dep.read_plan(self.info()), NIGHT)
        self.assertEqual(dep.read_plan(self.info(switch="off")), {**NIGHT, "enabled": False})
        self.assertEqual(dep.read_plan(self.info(plans=None)), NIGHT)
        self.assertEqual(dep.read_plan(self.info(end=None)), {"enabled": True, "start": "23:00", "end": None, "until_full": True}, "start only (EV)")
        self.assertEqual(dep.read_plan(self.info(end=None, full="on"))["until_full"], True)
        for unknown in (None, self.info(switch="unknown", plans=None), self.info(start=None, plans=None), self.info(end=None, plans=None),
                        self.info(plans=[{"id": "2", "active": False, "start": "23:00", "end": "07:00"}]),  # switch and car disagree
                        self.info(full="on")):  # Until full says one thing, the car's end time the other
            self.assertIsNone(dep.read_plan(unknown), unknown)

    def test_what_the_car_holds(self):
        off = {**NIGHT, "enabled": False}
        self.assertIs(dep.holds(self.info(), NIGHT), True)
        self.assertIs(dep.holds(self.info(end="06:00"), NIGHT), False)
        self.assertIs(dep.holds(self.info(switch="off", start=None, end=None, plans=[]), off), True, "off is off, whatever its times")
        self.assertIs(dep.holds(self.info(switch="off"), NIGHT), False)
        self.assertIsNone(dep.holds(None, NIGHT))
        self.assertIsNone(dep.holds(self.info(end=None, plans=None), NIGHT))
        self.assertTrue(dep.reported(self.info(), NIGHT, 1))
        self.assertFalse(dep.reported(self.info(plans=None), NIGHT, 100), "Home Assistant shows the wanted values first")
        self.assertTrue(dep.reported(self.info(plans=None), NIGHT, 130))

    def test_the_request_the_card_would_send(self):
        full = {"enabled": True, "start": "23:00", "end": None, "until_full": True}
        self.assertEqual(dep.plan_request(NIGHT, {}), {"start_time": "23:00", "end_time": "07:00", "enabled": True})
        self.assertEqual(dep.plan_request(full, {"full": "x"}), {"start_time": "23:00", "end_time": "", "enabled": True, "until_full": True})
        self.assertEqual(dep.plan_request(full, {}), {"start_time": "23:00", "end_time": "", "enabled": True, "no_end": True})
        self.assertEqual(dep.plan_request(NIGHT, {"full": "x"}, full)["until_full"], False)

    def test_the_store_has_a_version(self):
        state, problem = dep.load_state(None)
        self.assertEqual((state, problem), (dep.blank_state(), None))
        saved = {**dep.blank_state(), "revision": 4, "charge": {"on": True}, "later": 1}
        state, problem = dep.load_state(saved)
        self.assertEqual((state["revision"], state["charge"]["on"], state["charge"]["plan_status"], problem), (4, True, "none", None))
        self.assertEqual(dep.load_state({"version": 2, "revision": 9}), (dep.blank_state(), "store_newer"))
        self.assertEqual(dep.load_state({"revision": 9})[0], dep.blank_state())

    def test_requests_are_checked(self):
        read = dep.read_request({"time": "07:30", "charge": {"target": 95}, "seat": {"on": True, "level": 2}})
        self.assertEqual((read["charge"], read["cabin"], read["seat"]), ({"on": True, "target": 95}, {"on": True}, {"on": True, "level": 2}))
        for wrong in ({}, {"time": "7:30"}, {"time": "24:00"}, {"time": 730}, {"time": "07:30", "charge": {"target": 42}}, {"time": "07:30", "charge": {"target": 0}},
                      {"time": "07:30", "charge": {"on": "yes"}}, {"time": "07:30", "charge": True}, {"time": "07:30", "cabin": {"temperature": 50}},
                      {"time": "07:30", "seat": {"level": 4}}, {"time": "07:30", "seat": {"level": True}}, {"time": "07:30", "cabin": {"power": 1}}):
            with self.assertRaises(ValueError, msg=wrong):
                dep.read_request(wrong)

    def test_every_message_has_every_phone_language(self):
        for language in ("el", "de", "es", "it"):
            texts = json.loads((Path(dep.__file__).parent / "phone_text" / (language + ".json")).read_text(encoding="utf-8"))
            for title, message, _severity, _icon in dep.MESSAGES.values():
                for text in (title, message):
                    self.assertIn(text, texts, language)
                    for mark in ("{0}", "{1}"):
                        self.assertEqual(mark in text, mark in texts[text], (language, text))


# ---- the simulated car ------------------------------------------------------------------------------------------------
PLAN_IDS = {"switch": "switch.s05_charge_schedule", "enabled": "binary_sensor.s05_charge_schedule_enabled",
            "start": "time.s05_charge_schedule_start", "end": "time.s05_charge_schedule_end"}
FULL = "switch.s05_charge_schedule_to_full"
SEAT = "number.s05_front_left_seat_heating_level"


class World:
    """One car. After a plan command Home Assistant shows the wanted plan at once, the car's own list `delay` seconds later."""

    def __init__(self, test):
        self.t, self.cabin = test, pre.States(test.car)
        self.plan, self.shown, self.pending = dict(NIGHT), dict(NIGHT), None
        self.delay, self.calls, self.fail, self.ignore, self.saved = 20, [], [], 0, []
        self.has_plan, self.lists, self.loaded, self.controllable, self.full_switch = True, True, True, True, False
        self.plugged, self.charging, self.power, self.has_climate, self.seat, self.limit = "on", "off", None, True, None, None
        self.older, self.keeps = [], set()  # plans still on behind the newest one; the commands (1 = first) that do not delete them

    def advance(self):
        if self.pending and self.t.now >= self.pending[0]:
            self.older = self.pending[2] if len(self.pending) > 2 else []
            self.plan, self.shown, self.pending = dict(self.pending[1]), dict(self.pending[1]), None

    def by_hand(self, **plan):
        """A person changes the plan in the Deepal app or in the car."""
        self.pending = None
        self.plan = {**NIGHT, **plan}
        self.shown = dict(self.plan)

    def get(self, entity):
        self.advance()
        st = pre.st
        if entity in (*PLAN_IDS.values(), FULL):
            if not self.has_plan or entity == FULL and not self.full_switch:
                return None
            if not self.loaded:
                return st("unavailable")
            return {PLAN_IDS["switch"]: st("on" if self.shown["enabled"] else "off", {"controllable": self.controllable}),
                    PLAN_IDS["enabled"]: st("on" if self.shown["enabled"] else "off"), PLAN_IDS["start"]: st((self.shown["start"] or "unknown") + ":00"),
                    PLAN_IDS["end"]: st((self.shown["end"] or "unknown") + ":00"), FULL: st("on" if self.shown["until_full"] else "off")}[entity]
        if entity == "climate.s05_cabin_climate" and not self.has_climate:
            return None
        own = {"binary_sensor.s05_charger_plugged": self.plugged, "binary_sensor.s05_charging": self.charging, "sensor.charger_power": self.power,
               "number.s05_charge_limit": self.limit, SEAT: self.seat}
        if entity in own:
            return None if own[entity] is None else st(own[entity], {"max": 3} if entity == SEAT else {})
        return self.cabin.get(entity)

    def info(self, _runtime=None):
        self.advance()
        if not self.has_plan:
            return None
        plan, shown = self.plan, self.shown
        plans = [{"id": "2", "active": plan["enabled"], "start": plan["start"], "end": plan["end"] or ""}] if self.lists and self.loaded and plan["start"] else None
        if plans:
            plans += [{"id": str(3 + i), "active": True, "start": old["start"], "end": old["end"] or ""} for i, old in enumerate(self.older)]
        switch = "unavailable" if not self.loaded else "on" if shown["enabled"] else "off"
        start, end = (shown["start"], shown["end"]) if self.loaded else (None, None)
        full = ("on" if shown["until_full"] else "off") if self.full_switch and self.loaded else None
        entities = {**PLAN_IDS, **({"full": FULL} if self.full_switch else {})}
        return {"entities": entities, "coordinator": None, "car_id": "car", "plans": plans, "times": {"start": start, "end": end}, "switch": switch,
                "full": full, "facts": plan_health.analyse(plans, switch) if plans is not None else None,
                "plan": plan_health.describe_plan(switch, start, end, full, plans, self.full_switch)}

    async def async_call(self, domain, service, data, blocking=True, context=None):
        self.calls.append((domain, service, dict(data)))
        self.saved.append(json.loads(self.t.store["departure_state"]))
        if self.fail:
            error = self.fail.pop(0)
            if error:
                raise error
        if self.ignore:
            self.ignore -= 1
            return
        new = dict(self.shown)
        if service == "set_charge_schedule":
            new = {"enabled": data["enabled"], "start": data["start_time"], "end": data["end_time"], "until_full": False}
        elif service == "set_value":
            new["start"] = data["time"][:5]
        elif service == "turn_on":
            new.update(enabled=True, end=None, until_full=True)
        left = [dict(self.plan)] * bool(self.plan["enabled"]) + self.older if len(self.calls) in self.keeps else []
        self.shown, self.pending = new, (self.t.now + self.delay, new, left)

    def sent(self):
        return [(data["start_time"], data["end_time"], data["enabled"]) for _, service, data in self.calls if service == "set_charge_schedule"]


class Hub:
    """The key and value store as the archive keeps it (JSON), so a restart reads exactly what was saved."""

    def __init__(self, store):
        self.store, self.sessions, self.points = store, [], {}

    async def db(self, method, vehicle, key, value=None):
        if method == "put":
            self.store[key] = json.dumps(value)
            return None
        return json.loads(self.store[key]) if key in self.store else value

    async def read_db(self, load):
        return load(SimpleNamespace(sessions=lambda vehicle, start, end, include_curve=False: deepcopy(self.sessions),
                                    history=lambda vehicle, entities, start, end: {entities[0]: [p for p in self.points.get(entities[0], []) if start <= p["lu"] <= end]}))


class Engine:
    def __init__(self):
        self.config = {"enabled": True, "rules": [{"enabled": True, "devices": ["notify.mobile_app_phone"]}]}
        self.records, self.sent, self.quiet, self.state = [], [], False, {}

    def limit_quiet(self):
        return self.quiet

    async def record(self, rule, status, **details):
        self.records.append((rule["id"], status, details["title"]))

    async def persist(self):
        pass

    async def send_to_recipient(self, device, payload):
        self.sent.append(payload)


class Base(pre.Base):
    """09:00 in Athens on 16 November; the plan is 23:00 to 07:00; the battery is at 60 %."""

    async def asyncSetUp(self):
        await super().asyncSetUp()
        self.runtime = runtime = self.ctl.runtime
        self.world, self.engine = World(self), Engine()
        self.hass.states = self.world
        self.hass.services = self.world
        self.hass.config.language = "en"
        runtime.hub = Hub(self.store)
        runtime.config.update(charge_target=90, entities={})
        runtime.capacity, runtime.has_fuel = lambda: 60.0, lambda: False
        runtime.engine, runtime.notifications, runtime.preconditioning, runtime._summary_revision = SimpleNamespace(state={}), self.engine, self.ctl, 0
        self.ctl.config["notify"]["enabled"] = False
        self.limiter = runtime.charger_limit = charger_limit.ChargerLimit(runtime, clock=lambda: self.now)
        self.limiter.config = charger_limit.validate({"power": "sensor.charger_power"})
        runtime.hub.sessions = [charge(self.now - 5 * 86400 - i * 86400, 400, 50, 90) for i in range(3)]  # 10 minutes a point
        started = patch.object(plan_health, "plan_info", self.world.info)
        started.start()
        self.addCleanup(started.stop)
        self.user, self.allowed = SimpleNamespace(id="user", is_admin=False, permissions=SimpleNamespace(check_entity=lambda entity, rule: self.allowed(entity))), lambda entity: True
        self.users["user"] = self.user
        await self.restart()

    async def restart(self):
        """Home Assistant starts (again): only what was saved is left."""
        for task in self.tasks:
            task.cancel()
        self.tasks.clear()
        self.dep = self.runtime.departure = dep.Departure(self.runtime, clock=lambda: self.now)
        await self.dep.start()

    async def ask(self, op, **data):
        context = SimpleNamespace(user_id="user")
        if op in ("prepare", "cancel", "restore"):
            data.setdefault("revision", self.dep.state["revision"])
        return await dep.request(self.runtime, "departure_" + op, data, self.user, context)

    async def prepare(self, time="07:30", settle=True, **data):
        data.setdefault("cabin", {"on": False})
        answer = await self.ask("prepare", time=time, **data)
        if settle:
            await self.settle()
        return answer

    async def go(self, ts, step=15):
        """Let the time pass until ts (an Athens wall time or seconds)."""
        ts = at(ts) if isinstance(ts, str) else ts
        while self.now < ts:
            self.now = min(self.now + step, ts)
            self.car.report = self.now
            await self.dep.tick()
            await self.ctl.tick()
            await self.settle()

    async def pass_by(self, seconds):
        await self.go(self.now + seconds)

    def part(self, name):
        return self.dep.state[name]

    def titles(self):
        return [payload["title"] for payload in self.engine.sent]

    def not_put_back(self):
        return self.titles().count("Your normal charge plan was not put back")

    TEMP = ("23:00", "04:30", True)  # 30 points, 5 h and the margin of 10 %
    BACK = ("23:00", "07:00", True)


# ---- one plan stays -------------------------------------------------------------------------------------------------
class OnePlanTests(Base):
    """The car follows its newest plan. The plan log deletes the older ones (tests/test_plan_health.py, OnePlan); the
    departure sends nothing for it and only tells when one stayed."""
    OLDER = "Departure: an older charge plan is still on"

    async def back(self, *keeps):
        """A departure is prepared and cancelled; the commands in `keeps` leave the older plans behind."""
        self.world.keeps = set(keeps)
        await self.prepare()
        await self.pass_by(60)
        await self.ask("cancel")
        await self.settle()
        await self.pass_by(60)
        self.assertEqual((self.part("restore")["status"], self.world.sent()), ("done", [self.TEMP, self.BACK]))

    async def test_nothing_more_is_sent_when_only_the_normal_plan_is_there(self):
        await self.back()
        await self.pass_by(7200)
        self.assertEqual((len(self.world.calls), self.titles(), self.part("restore")["tidy"]), (2, [], None))

    async def test_an_older_plan_that_the_plan_log_deleted_needs_nothing_more(self):
        await self.back(2)
        self.assertEqual([old["end"] for old in self.world.older], ["04:30"])
        await self.pass_by(100)
        self.world.older = []  # what PlanLog does about two minutes after the command
        await self.pass_by(7200)
        self.assertEqual((len(self.world.calls), self.titles(), self.part("restore")["tidy"], self.part("restore")["status"]), (2, [], None, "done"))

    async def test_an_older_plan_that_stays_is_told_once_and_nothing_more_is_sent(self):
        await self.back(2)
        await self.pass_by(86400)
        self.assertEqual((len(self.world.calls), self.titles(), self.part("restore")["tidy"]), (2, [self.OLDER], None))
        self.assertIn("switch the charge plan off", self.engine.sent[0]["message"])

    async def test_the_plan_log_already_told_it(self):
        await self.back(2)
        self.runtime.plan_log = SimpleNamespace(rows=[{"event": "plan_left", "time": self.now}], add=lambda *args, **more: None)
        await self.pass_by(86400)
        self.assertEqual((len(self.world.calls), self.titles(), self.part("restore")["tidy"]), (2, [], None))

    async def test_an_older_plan_behind_a_plan_that_is_off(self):
        self.world.by_hand(enabled=False)
        await self.prepare(charge={"on": True, "target": 90})
        await self.pass_by(60)
        self.assertEqual(len(self.world.calls), 1)
        self.world.keeps = {2}
        await self.ask("cancel")
        await self.settle()
        await self.pass_by(86400)
        self.assertEqual([enabled for _, _, enabled in self.world.sent()], [True, False])
        self.assertEqual(self.titles(), [self.OLDER])
        self.assertIn("switch the charge plan on", self.engine.sent[0]["message"])

    async def test_a_restart_sends_nothing_and_tells_it_once(self):
        await self.back(2)
        await self.pass_by(150)
        self.part("restore")["tidy"]["again"] = True  # a state saved by an earlier version
        await self.dep.save()
        for _ in range(2):
            await self.restart()
            await self.pass_by(3600)
            self.assertEqual((len(self.world.calls), self.titles()), (2, [self.OLDER]))

    async def test_a_restart_before_the_look_still_looks(self):
        await self.back(2)
        self.world.loaded = False
        await self.restart()
        await self.pass_by(900)
        self.assertEqual(self.titles(), [])
        self.world.loaded = True
        await self.pass_by(60)
        self.assertEqual((len(self.world.calls), self.titles()), (2, [self.OLDER]))

    async def test_a_plan_changed_by_hand_is_left_alone(self):
        await self.back(2)
        older = self.world.older
        self.world.by_hand(start="21:00")
        self.world.older = older
        await self.pass_by(86400)
        self.assertEqual((len(self.world.calls), self.titles(), self.part("restore")["tidy"], self.world.plan["start"]), (2, [], None, "21:00"))

    async def test_a_change_asked_in_home_assistant_is_left_alone(self):
        await self.back(2)
        self.runtime.plan_log = SimpleNamespace(rows=[{"event": "service", "service": "time.set_value", "time": self.now}], add=lambda *args, **more: None)
        await self.pass_by(3600)
        self.assertEqual((len(self.world.calls), self.titles(), self.part("restore")["tidy"]), (2, [], None))

    async def test_a_plan_saved_on_the_card_ends_it(self):
        await self.back(2)
        revision = self.dep.state["revision"]

        async def save():
            return {"ok": True}
        await self.dep.person_plan(save)
        self.assertEqual((self.part("restore")["tidy"], self.dep.state["revision"]), (None, revision))
        await self.restart()
        await self.pass_by(3600)
        self.assertEqual((len(self.world.calls), self.titles()), (2, []))

    async def test_another_plan_that_is_not_ours_is_not_touched(self):
        await self.back()
        self.world.older = [{"start": "12:00", "end": "13:00"}]
        await self.pass_by(3600)
        self.assertEqual((len(self.world.calls), self.titles()), (2, []))

    async def test_a_new_departure_with_its_own_plan_takes_over(self):
        await self.back(2)
        await self.prepare()
        self.assertEqual((self.part("restore")["tidy"], self.part("restore")["status"], len(self.world.calls)), (None, "armed", 3))
        await self.pass_by(60)
        self.assertEqual(self.world.older, [])

    async def test_a_departure_that_sends_no_plan_keeps_looking(self):
        await self.back(2)
        await self.prepare(charge={"on": False}, cabin={"on": True, "temperature": 21})
        await self.pass_by(900)
        self.assertEqual((self.world.sent()[2:], self.titles()), ([], [self.OLDER]))


# ---- preview ----------------------------------------------------------------------------------------------------------
class PreviewTests(Base):
    async def test_a_preview_calculates_and_sends_nothing(self):
        before = dict(self.store)
        view = await self.ask("preview", time="07:30", charge={"on": True}, cabin={"on": True, "temperature": 21})
        self.assertEqual((view["ok"], view["reason"], view["warnings"], view["time"], view["date"]), (True, None, ["stops_by_time"], "07:30", "2026-11-17"))
        c = view["charge"]
        self.assertEqual((c["level"], c["target"], c["target_asked"], c["stop_by"]), (60, 90, 90, "end_time"))
        self.assertEqual((c["estimate"]["basis"], c["estimate"]["minutes"], c["estimate"]["charges"]), ("history", 330, 3))
        self.assertEqual((clock(c["start"]), clock(c["ready"]), c["action"], c["plan"]["end"]), ("16 23:00", "17 04:30", "temporary", "04:30"))
        self.assertEqual((c["usual_plan"], clock(c["restore_at"])), (NIGHT, "17 07:35"))
        self.assertEqual((clock(view["cabin"]["start"]), clock(view["cabin"]["end"]), view["cabin"]["minutes"], view["cabin"]["temperature"]),
                         ("17 07:15", "17 07:30", 15, 21))
        await self.ask("get")
        self.assertEqual((self.world.calls, self.car.calls, self.store, self.tasks), ([], [], before, []))

    async def test_estimates_fall_back_to_power_and_then_to_the_default(self):
        self.runtime.hub.sessions = []
        self.assertEqual((await self.ask("preview", time="07:30"))["charge"]["estimate"]["basis"], "default")
        self.world.power = "6666.7"
        found = (await self.ask("preview", time="07:30"))["charge"]["estimate"]
        self.assertEqual((found["basis"], found["power_kw"]), ("power", 6.0))
        self.world.power = None
        self.runtime.engine.state["session"] = {"live": True, "dc": False, "from": 50, "to": 60, "active_ms": 2 * 3600000}
        found = (await self.ask("preview", time="07:30"))["charge"]["estimate"]
        self.assertEqual((found["basis"], found["power_kw"]), ("power", 3.0), "what the running charge has put in")

    async def test_the_readings_of_a_charge_are_used_when_the_archive_has_them(self):
        start = self.now - 5 * 86400
        self.runtime.hub.sessions = [charge(start, 400, 50, 90)]
        self.runtime.hub.points = {"sensor.s05_battery_level": [{"lu": start + 60 + i * 300, "s": str(50 + i)} for i in range(41)]}
        found = (await self.ask("preview", time="07:30"))["charge"]["estimate"]
        self.assertEqual((found["basis"], found["minutes"]), ("history", 165), "5 minutes a point")

    async def test_unknown_level_gives_no_figure(self):
        self.car.soc = None
        view = await self.ask("preview", time="07:30")
        self.assertEqual((view["charge"]["estimate"]["minutes"], view["charge"]["ready"], view["charge"]["stop_by"]), (None, None, "departure"))
        self.assertTrue(view["ok"])
        self.assertIn("level_unknown", view["warnings"])
        self.assertIn("target_not_kept", view["warnings"])

    async def test_short_time_and_no_cable_are_warnings(self):
        self.world.plugged = "off"
        view = await self.ask("preview", time="12:00")
        self.assertEqual((view["ok"], view["charge"]["short"], view["charge"]["level_at_departure"]), (True, True, 76))
        self.assertTrue({"short", "not_plugged"} <= set(view["warnings"]))

    async def test_a_working_charger_limit_or_car_limit_stops_the_charge(self):
        self.world.limit = "80"
        c = (await self.ask("preview", time="07:30"))
        self.assertEqual((c["charge"]["stop_by"], c["charge"]["target"], c["charge"]["action"]), ("car", 80, "usual"))
        self.assertIn("target_limited", c["warnings"])
        self.world.limit = None
        self.limiter.config["mode"] = "live"
        with patch.object(type(self.limiter), "phase", lambda s: "waiting"):
            c = (await self.ask("preview", time="07:30"))["charge"]
            self.assertEqual((c["stop_by"], c["target"], c["action"], c["restore_at"]), ("limit", 90, "usual", None))
        with patch.object(type(self.limiter), "phase", lambda s: "failed"):
            self.assertEqual((await self.ask("preview", time="07:30"))["charge"]["stop_by"], "end_time")

    async def test_nothing_to_do_and_too_soon(self):
        view = await self.ask("preview", time="07:30", charge={"on": False}, cabin={"on": False})
        self.assertEqual((view["ok"], view["reason"]), (False, "nothing_to_do"))
        self.assertEqual((await self.ask("preview", time="09:04"))["reason"], "too_soon")
        self.car.soc = 95.0
        self.assertEqual((await self.ask("preview", time="07:30", cabin={"on": False}))["reason"], "nothing_to_do")

    async def test_a_plan_of_the_app_is_said_and_the_cabin_stays(self):
        self.world.controllable = False
        view = await self.ask("preview", time="07:30", cabin={"on": True})
        self.assertEqual((view["ok"], view["reason"], view["charge"]["available"], view["cabin"]["available"]), (False, "plan_locked", False, True))
        self.assertTrue((await self.ask("preview", time="07:30", charge={"on": False}, cabin={"on": True}))["ok"])
        answer = await self.prepare(cabin={"on": True})
        self.assertEqual((answer["accepted"], answer["reason"], self.world.calls), (False, "plan_locked", []))
        self.assertTrue((await self.prepare(charge={"on": False}, cabin={"on": True}))["accepted"])

    async def test_a_plan_that_is_not_fully_known_is_never_replaced(self):
        for change in ({"lists": False, "shown": {**NIGHT, "end": None}}, {"lists": False, "shown": {**NIGHT, "start": None}}, {"loaded": False},
                       {"plan": {**NIGHT, "enabled": False}},  # the switch says on, the car says off
                       {"lists": False, "shown": {"enabled": False, "start": None, "end": None, "until_full": False}}):
            keep = dict(self.world.__dict__)
            self.world.__dict__.update(change)
            answer = await self.prepare()
            self.assertEqual((answer["accepted"], answer["reason"]), (False, "plan_unclear"), change)
            self.world.__dict__.update(keep)
        self.assertEqual(self.world.calls, [])
        self.assertNotIn("departure_state", self.store)

    async def test_an_endless_plan_this_car_could_not_get_back_is_not_replaced(self):
        self.world.by_hand(end=None, until_full=True)
        self.assertEqual((await self.prepare())["reason"], "usual_not_restorable")
        self.assertEqual(self.world.calls, [])

    async def test_cars_without_plan_climate_or_seats(self):
        self.world.has_plan = False
        view = await self.ask("preview", time="07:30")
        self.assertEqual((view["charge"]["available"], view["charge"]["reason"], view["cabin"]["available"]), (False, "no_plan", True))
        self.assertTrue((await self.ask("preview", time="07:30", charge={"on": False}))["ok"])
        self.world.has_plan, self.world.has_climate = True, False
        view = await self.ask("preview", time="07:30", seat={"on": True})
        self.assertEqual((view["cabin"]["reason"], view["seat"]["reason"], view["ok"]), ("no_climate", "no_seat_heating", False))
        self.assertTrue((await self.ask("preview", time="07:30", cabin={"on": False}))["ok"])

    async def test_the_seat_goes_only_with_the_cabin(self):
        self.world.seat = "0"
        view = await self.ask("preview", time="07:30", seat={"on": True, "level": 2})
        self.assertEqual((view["seat"], view["ok"]), ({"on": True, "available": True, "reason": None, "level": 2, "max_level": 3}, True))
        view = await self.ask("preview", time="07:30", cabin={"on": False}, seat={"on": True})
        self.assertEqual((view["seat"]["reason"], view["ok"]), ("needs_cabin", False))

    async def test_a_time_the_clock_change_skips_is_said(self):
        self.now = at("2027-03-27 20:00")
        view = await self.ask("preview", time="03:30")
        self.assertEqual((view["time"], view["date"]), ("04:30", "2027-03-28"))
        self.assertTrue({"time_moved", "clock_change"} <= set(view["warnings"]))


# ---- from Prepare to the normal plan -------------------------------------------------------------------------------------
class PlanFlowTests(Base):
    async def test_the_whole_way(self):
        answer = await self.prepare(charge={"on": True, "target": 90}, cabin={"on": True, "temperature": 21}, settle=False)
        self.assertEqual((answer["accepted"], answer["status"], answer["revision"], answer["charge"]["plan_status"]), (True, "prepared", 1, "planned"))
        self.assertEqual(self.world.calls, [], "saved first")
        self.assertEqual(json.loads(self.store["departure_state"])["restore"]["plan"], NIGHT)
        await self.settle()
        self.assertEqual(self.world.sent(), [self.TEMP])
        saved = self.world.saved[0]
        self.assertEqual((saved["charge"]["plan_status"], saved["restore"]["status"], saved["restore"]["plan"]), ("sending", "armed", NIGHT), "saved before the command")
        await self.pass_by(15)
        self.assertEqual(self.dep.state["status"], "plan_sent", "Home Assistant shows the wanted plan, the car does not yet")
        await self.pass_by(15)
        self.assertEqual((self.dep.state["status"], self.part("charge")["plan_status"]), ("plan_confirmed", "confirmed"))
        await self.go("2026-11-16 23:00")
        self.world.charging = "on"
        await self.pass_by(60)
        self.assertEqual(self.dep.state["status"], "charging")
        self.car.soc, self.world.charging = 90.0, "off"
        await self.go("2026-11-17 07:14")
        self.assertEqual((self.part("charge")["progress"], self.car.calls), ("charged", []))
        await self.go("2026-11-17 07:15")
        self.assertEqual(self.car.calls, [("set_temperature", {"entity_id": "climate.s05_cabin_climate", "temperature": 21.0, "hvac_mode": "heat_cool"})])
        await self.pass_by(60)
        self.assertEqual((self.dep.state["status"], self.part("cabin")["status"]), ("cabin", "on"))
        await self.go("2026-11-17 07:30")
        self.assertEqual((self.dep.state["status"], self.part("restore")["status"], len(self.world.sent())), ("done", "pending", 1))
        await self.go("2026-11-17 07:35")
        self.assertEqual(self.world.sent(), [self.TEMP, self.BACK])
        self.assertEqual(self.world.saved[1]["restore"]["status"], "sending", "saved before the command")
        await self.pass_by(60)
        self.assertEqual((self.part("restore")["status"], self.part("restore")["plan"], self.world.plan), ("done", None, NIGHT))
        await self.go("2026-11-18 12:00", 300)
        self.assertEqual((len(self.world.calls), len([c for c in self.car.calls if c[0] == "set_temperature"]), self.titles()), (2, 1, []), "once")

    async def test_the_normal_plan_is_enough(self):
        self.world.limit = "90"
        await self.prepare()
        self.assertEqual((self.part("charge")["plan_status"], self.part("restore")["status"]), ("usual", "none"))
        await self.go("2026-11-17 09:00", 60)
        self.assertEqual((self.world.calls, self.dep.state["status"]), ([], "done"))

    async def test_an_until_full_plan_comes_back_through_its_own_switch(self):
        self.world.full_switch = True
        self.world.by_hand(end=None, until_full=True)
        await self.prepare()
        self.assertEqual(self.world.calls[0], ("deepal", "set_charge_schedule", {"start_time": "23:00", "end_time": "04:30", "enabled": True}))
        await self.go("2026-11-17 07:40", 60)
        self.assertEqual(self.world.calls[1:], [("switch", "turn_on", {"entity_id": FULL})])
        self.assertEqual((self.part("restore")["status"], self.world.plan["until_full"]), ("done", True))

    async def test_a_plan_that_was_off_goes_back_to_off(self):
        self.world.by_hand(enabled=False)
        await self.prepare()
        self.assertEqual(self.world.sent()[0][2], True)
        await self.go("2026-11-17 07:40", 60)
        self.assertEqual((self.world.sent()[1], self.part("restore")["status"]), (("23:00", "07:00", False), "done"))

    async def test_a_car_without_its_own_list_counts_only_after_the_hold(self):
        self.world.lists = False
        await self.prepare()
        await self.pass_by(120)
        self.assertEqual(self.dep.state["status"], "plan_sent")
        await self.pass_by(15)
        self.assertEqual(self.dep.state["status"], "plan_confirmed")

    async def test_not_confirmed_is_said_once_and_the_plan_still_goes_back(self):
        self.world.delay = 1200
        await self.prepare()
        await self.pass_by(660)
        self.assertEqual((self.titles(), self.dep.state["status"], self.part("charge")["reason"]),
                         (["Departure: the charge plan is not confirmed"], "plan_sent", "unconfirmed"))
        await self.pass_by(600)
        self.assertEqual(self.dep.state["status"], "plan_confirmed", "late, but there")
        await self.go("2026-11-16 23:30")  # plugged in and not charging: the person was told already
        self.world.delay = 20
        await self.go("2026-11-17 07:40", 60)
        self.assertEqual((len(self.titles()), self.world.plan, self.part("restore")["status"]), (1, NIGHT, "done"))

    async def test_never_taken_by_the_car_ends_without_a_second_command(self):
        self.world.ignore = 1
        await self.prepare()
        await self.go("2026-11-17 07:50", 60)
        self.assertEqual((len(self.world.calls), self.part("restore")["status"]), (1, "done"), "the car still has the normal plan")

    async def test_a_refused_plan_is_said_and_ends_the_departure(self):
        self.world.fail = [RuntimeError("cloud offline")]
        await self.prepare()
        self.assertEqual((self.titles(), self.dep.state["status"], self.part("charge")["plan_status"]), (["Departure: the charge plan was not sent"], "failed", "failed"))
        await self.pass_by(700)
        self.assertEqual((len(self.world.calls), self.part("restore")["status"]), (1, "done"))

    async def test_a_refused_plan_keeps_the_cabin(self):
        self.world.fail = [RuntimeError("cloud offline")]
        await self.prepare(cabin={"on": True})
        self.assertIsNone(self.dep.state["ended"])
        await self.go("2026-11-17 07:20", 60)
        self.assertEqual(self.part("cabin")["status"], "on")
        await self.go("2026-11-17 07:31")
        self.assertEqual((self.dep.state["status"], len(self.titles())), ("done", 1))

    async def test_a_plan_the_failed_command_left_behind_is_put_back(self):
        async def half(domain, service, data, blocking=True, context=None):
            await World.async_call(self.world, domain, service, data)
            if len(self.world.calls) == 1:
                raise RuntimeError("timed out after the car took it")
        self.hass.services = SimpleNamespace(async_call=half)
        await self.prepare()
        self.assertEqual(self.dep.state["status"], "failed")
        await self.pass_by(240)
        self.assertEqual((self.world.sent(), self.world.plan), ([self.TEMP, self.BACK], NIGHT))

    async def test_a_command_that_left_the_car_without_a_plan_asks_the_person(self):
        self.world.fail = [RuntimeError("the old plan was deleted, the new one refused")]
        await self.prepare(settle=False)
        self.world.by_hand(enabled=False)
        await self.settle()
        await self.pass_by(600)
        self.assertEqual((self.part("restore")["status"], self.part("restore")["reason"], len(self.world.calls)), ("failed", "differs", 1), "not guessed")
        self.assertEqual(self.titles()[-1], "Your normal charge plan was not put back")
        self.assertEqual(self.engine.sent[-1]["message"], "It was 23:00 to 07:00. Open Departure to put it back, or set it yourself.")
        self.assertTrue((await self.ask("get"))["restore"]["can_restore"])
        self.assertEqual((await self.prepare("20:00"))["reason"], "restore_first", "the present plan is not taken for the normal one")
        await self.ask("restore")
        await self.settle()
        await self.pass_by(60)
        self.assertEqual((self.world.plan, self.part("restore")["status"]), (NIGHT, "done"))

    async def test_nothing_is_sent_when_it_cannot_be_saved(self):
        async def broken(*args):
            raise OSError("disk full")
        with patch.object(self.runtime.hub, "db", broken), self.assertRaises(OSError):
            await self.prepare()
        await self.settle()
        self.assertEqual((self.world.calls, self.dep.active()), ([], False))


class CableTests(Base):
    async def test_not_plugged_in_at_the_start_is_said_once(self):
        self.world.plugged = "off"
        answer = await self.prepare()
        self.assertTrue(answer["accepted"])
        self.assertIn("not_plugged", answer["view"]["warnings"])
        await self.go("2026-11-16 22:59", 60)
        self.assertEqual(self.titles(), [])
        await self.go("2026-11-17 03:00", 60)
        self.assertEqual(self.titles(), ["Departure: the cable is not plugged in"])
        self.assertEqual(self.engine.sent[0]["message"], "Charging for your departure at 07:30 should have started. Plug in the cable.")
        self.assertEqual(self.engine.sent[0]["data"]["tag"], "deepal_companion_v1_departure_not_plugged")

    async def test_a_departure_that_starts_now_gives_time_to_plug_in(self):
        self.world.plugged = "off"
        await self.prepare("12:00")
        await self.pass_by(500)
        self.assertEqual(self.titles(), [])
        await self.pass_by(200)
        self.assertEqual(len(self.titles()), 1)

    async def test_plugged_in_but_not_charging_is_said_once(self):
        await self.prepare()
        await self.go("2026-11-16 23:14", 60)
        self.assertEqual(self.titles(), [])
        await self.go("2026-11-17 03:00", 60)
        self.assertEqual(self.titles(), ["Departure: charging has not started"])

    async def test_a_pause_after_charging_began_says_nothing(self):
        await self.prepare()
        self.world.charging = "on"
        await self.go("2026-11-16 23:30", 60)
        self.world.charging = "off"
        await self.go("2026-11-17 07:00", 60)
        self.assertEqual(self.titles(), [])

    async def test_messages_follow_the_switch_and_quiet_hours_of_the_alerts(self):
        self.world.plugged, self.engine.quiet = "off", True
        await self.prepare()
        await self.go("2026-11-16 23:01", 60)
        self.assertEqual(self.engine.sent[0]["data"]["push"]["interruption-level"], "passive")
        self.assertEqual(self.engine.records, [("departure", "sent", "Departure: the cable is not plugged in")])
        self.engine.config["enabled"] = False
        await self.dep._tell("not_charging", "07:30")
        self.assertEqual((len(self.engine.sent), self.engine.records[-1][:2]), (1, ("departure", "departure")), "only the activity row")


# ---- the normal plan goes back only over our own ---------------------------------------------------------------------------
class RestoreTests(Base):
    async def test_a_plan_changed_by_hand_stays_and_the_old_one_is_forgotten(self):
        for change in ({"start": "22:00"}, {"enabled": False}, {"end": None, "until_full": True}):
            self.world.by_hand()
            self.world.calls.clear()
            await self.prepare("07:30", cabin={"on": True})
            await self.pass_by(60)
            self.world.by_hand(**change)
            await self.pass_by(240)
            c, r = self.part("charge"), self.part("restore")
            self.assertEqual((c["plan_status"], r["status"], r["reason"], r["plan"]), ("yours", "skipped", "changed_by_person", None), change)
            self.assertIsNone(self.dep.state["ended"], "the cabin part goes on")
            await self.ask("cancel")
            await self.pass_by(900)
            self.assertEqual(len(self.world.calls), 1, change)

    async def test_a_short_flicker_is_not_a_change(self):
        await self.prepare()
        await self.pass_by(60)
        temp = dict(self.world.plan)
        self.world.by_hand(start="22:00")
        await self.pass_by(60)
        self.world.by_hand(**temp)
        await self.go("2026-11-17 07:40", 60)
        self.assertEqual((self.world.plan, self.part("restore")["status"]), (NIGHT, "done"))

    async def test_changed_after_the_departure_time_but_before_the_restore(self):
        await self.prepare()
        await self.go("2026-11-17 07:31", 60)
        self.world.by_hand(start="21:00")
        await self.go("2026-11-17 08:00", 60)
        self.assertEqual((len(self.world.calls), self.part("restore")["status"], self.world.plan["start"]), (1, "skipped", "21:00"))

    async def test_a_change_made_while_the_restore_is_being_saved_is_not_overwritten(self):
        await self.prepare()
        await self.go("2026-11-17 07:34:30", 30)
        save, changed = self.dep.save, []

        async def slow():
            await save()
            if self.part("restore")["status"] == "sending" and not changed:
                changed.append(1)
                self.world.by_hand(start="21:00")
        with patch.object(self.dep, "save", slow):
            await self.go("2026-11-17 08:00", 15)
        self.assertEqual((changed, len(self.world.calls), self.part("restore")["reason"], self.world.plan["start"]), ([1], 1, "changed_by_person", "21:00"))

    async def test_a_change_the_car_does_not_show_yet_is_not_overwritten(self):
        await self.prepare()
        await self.go("2026-11-17 07:34:30", 30)
        self.runtime.plan_log = SimpleNamespace(rows=[{"event": "service", "service": "time.set_value", "time": self.now}], add=lambda *args, **more: None)
        self.world.pending = (self.now + 100, {**NIGHT, "start": "22:00"})  # the car still lists the temporary plan
        await self.go("2026-11-17 08:00", 15)
        self.assertEqual((len(self.world.calls), self.part("restore")["reason"], self.world.plan["start"]), (1, "changed_by_person", "22:00"))

    async def test_a_change_that_never_reached_the_car_only_delays_the_restore(self):
        await self.prepare()
        await self.go("2026-11-17 07:34:30", 30)
        self.runtime.plan_log = SimpleNamespace(rows=[{"event": "service", "service": "time.set_value", "time": self.now}], add=lambda *args, **more: None)
        await self.go("2026-11-17 07:37", 15)
        self.assertEqual(len(self.world.calls), 1)
        await self.go("2026-11-17 07:39", 15)
        self.assertEqual((self.world.plan, self.part("restore")["status"]), (NIGHT, "done"))

    async def test_a_plan_saved_on_the_card_wins_at_once(self):
        await self.prepare()
        await self.pass_by(60)

        async def save():
            self.world.by_hand(start="20:00")
            return {"ok": True}
        revision = self.dep.state["revision"]
        self.assertEqual(await self.dep.person_plan(save), {"ok": True})
        self.assertEqual((self.part("charge")["plan_status"], self.part("restore")["plan"], self.dep.state["revision"]), ("yours", None, revision + 1))
        await self.go("2026-11-17 08:00", 60)
        self.assertEqual(len(self.world.calls), 1)

    async def test_a_refused_save_on_the_card_changes_nothing(self):
        await self.prepare()

        async def save():
            raise ValueError("refused")
        with self.assertRaises(ValueError):
            await self.dep.person_plan(save)
        self.assertEqual((self.part("restore")["status"], self.dep.lock.locked()), ("armed", False))

    async def test_a_failed_restore_is_tried_again_a_few_times_then_said(self):
        await self.prepare()
        await self.go("2026-11-17 07:30", 60)
        self.world.fail = [RuntimeError("the car is being driven")] * 50
        await self.go("2026-11-17 15:00", 60)
        self.assertEqual(len(self.world.calls), 1 + 1 + len(dep.RESTORE_WAITS), "bounded")
        r = self.part("restore")
        self.assertEqual((r["status"], r["reason"], r["plan"], self.not_put_back()), ("failed", "gave_up", NIGHT, 1))
        self.assertEqual(self.engine.records[-1][:2], ("departure", "error"))
        self.assertEqual((await self.ask("preview", time="20:00"))["charge"]["usual_plan"], NIGHT, "still known as the normal plan")
        self.world.fail = []
        self.assertTrue((await self.ask("restore"))["accepted"])
        await self.settle()
        await self.pass_by(60)
        self.assertEqual((self.world.plan, self.part("restore")["status"]), (NIGHT, "done"))

    async def test_a_restore_the_car_ignores_is_tried_again(self):
        await self.prepare()
        await self.go("2026-11-17 07:30", 60)
        self.world.ignore = 1
        await self.go("2026-11-17 08:00", 60)
        self.assertEqual((len(self.world.calls), self.world.plan, self.part("restore")["status"]), (3, NIGHT, "done"))

    async def test_a_plan_put_right_by_hand_ends_a_failed_restore(self):
        await self.prepare()
        await self.go("2026-11-17 07:30", 60)
        self.world.fail = [RuntimeError("x")] * 50
        await self.go("2026-11-17 15:00", 60)
        sent = len(self.world.calls)
        self.world.by_hand()
        await self.pass_by(15)
        self.assertEqual((self.part("restore")["status"], self.part("restore")["plan"], len(self.world.calls)), ("done", None, sent))

    async def test_the_person_may_keep_the_present_plan(self):
        await self.prepare()
        await self.go("2026-11-17 07:30", 60)
        answer = await self.ask("restore", keep=True)
        self.assertEqual((answer["accepted"], answer["restore"]["status"], answer["restore"]["reason"]), (True, "skipped", "kept"))
        await self.go("2026-11-17 09:00", 60)
        self.assertEqual(len(self.world.calls), 1)
        self.assertEqual((await self.ask("restore"))["reason"], "nothing_to_restore")

    async def test_an_unreadable_car_is_waited_for_and_costs_no_try(self):
        await self.prepare()
        await self.go("2026-11-17 07:30", 60)
        self.world.loaded = False
        await self.go("2026-11-17 12:00", 60)
        self.assertEqual((self.part("restore")["status"], self.part("restore")["attempts"], len(self.world.calls)), ("pending", 0, 1))
        self.world.loaded = True
        await self.pass_by(60)
        self.assertEqual((self.world.plan, self.part("restore")["status"]), (NIGHT, "done"))

    async def test_a_car_that_never_answers_ends_with_a_message(self):
        await self.prepare()
        await self.go("2026-11-17 07:30", 60)
        self.world.loaded = False
        await self.go("2026-11-17 20:00", 120)
        self.assertEqual((self.part("restore")["reason"], self.not_put_back(), len(self.world.calls)), ("unreadable", 1, 1))


# ---- cancel ----------------------------------------------------------------------------------------------------------------
class CancelTests(Base):
    async def test_before_the_plan_is_sent_nothing_is_sent_at_all(self):
        await self.prepare(settle=False)
        self.assertTrue((await self.ask("cancel"))["accepted"])
        await self.settle()
        await self.pass_by(900)
        self.assertEqual((self.world.calls, self.dep.state["status"], self.part("restore")["status"]), ([], "cancelled", "none"))

    async def test_after_the_plan_was_sent_the_normal_one_goes_back_at_once(self):
        await self.prepare()
        await self.pass_by(60)
        await self.ask("cancel")
        await self.settle()
        self.assertEqual(self.world.sent(), [self.TEMP, self.BACK])
        await self.pass_by(60)
        self.assertEqual((self.part("restore")["status"], self.dep.state["status"]), ("done", "cancelled"))

    async def test_before_the_car_has_answered(self):
        self.world.delay = 90
        await self.prepare()
        await self.ask("cancel")
        await self.settle()
        self.assertEqual(len(self.world.calls), 1, "the car still shows the normal plan; the temporary one is on its way")
        await self.pass_by(400)
        self.assertEqual((self.world.sent(), self.world.plan, self.part("restore")["status"]), ([self.TEMP, self.BACK], NIGHT, "done"))

    async def test_while_the_plan_is_being_sent(self):
        async def slow(domain, service, data, blocking=True, context=None):
            await World.async_call(self.world, domain, service, data)
            if len(self.world.calls) == 1:
                await self.ask("cancel")
        self.hass.services = SimpleNamespace(async_call=slow)
        await self.prepare()
        await self.pass_by(120)
        self.assertEqual((self.world.plan, self.dep.state["status"], self.part("restore")["status"]), (NIGHT, "cancelled", "done"))

    async def test_a_cabin_that_was_planned_or_is_running(self):
        await self.prepare(charge={"on": False}, cabin={"on": True})
        await self.ask("cancel")
        await self.go("2026-11-17 07:31", 60)
        self.assertEqual((self.car.calls, self.part("cabin")["status"]), ([], "cancelled"))
        await self.prepare(charge={"on": False}, cabin={"on": True})
        await self.go("2026-11-18 07:20", 60)
        self.assertEqual(self.part("cabin")["status"], "on")
        await self.ask("cancel")
        await self.settle()
        self.assertEqual((self.car.calls[-1][0], self.part("cabin")["status"]), ("set_hvac_mode", "cancelled"))

    async def test_a_cabin_someone_else_started_is_not_stopped(self):
        await self.prepare(charge={"on": False}, cabin={"on": True})
        await self.ctl.request_start(22, 15)
        await self.settle()
        await self.ask("cancel")
        await self.settle()
        self.assertEqual([call[0] for call in self.car.calls], ["set_temperature"])

    async def test_a_new_start_by_hand_after_ours_is_not_stopped(self):
        await self.prepare(charge={"on": False}, cabin={"on": True})
        await self.go("2026-11-17 07:18", 60)
        await self.ctl.request_stop()
        await self.settle()
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual((self.part("cabin")["status"], self.car.calls[-1][0]), ("on", "set_temperature"), "no step has looked yet")
        await self.ask("cancel")
        await self.settle()
        self.assertEqual(self.car.calls[-1][0], "set_temperature")

    async def test_without_a_departure(self):
        self.assertEqual((await self.ask("cancel"))["reason"], "not_active")


# ---- the cabin -------------------------------------------------------------------------------------------------------------
class CabinTests(Base):
    async def only_cabin(self, **more):
        self.assertTrue((await self.prepare(charge={"on": False}, cabin={"on": True, "temperature": 22}, **more))["accepted"])

    async def test_the_driver_seat_goes_through_the_cabin_start(self):
        self.world.seat, asked = "0", []

        async def start(temperature, duration, **more):
            asked.append((temperature, duration, more["comfort"], more["source"], more["run_key"], more["context"].user_id))
            return {"accepted": False, "reason": "already_on"}
        await self.only_cabin(seat={"on": True, "level": 2})
        with patch.object(self.ctl, "request_start", start):
            await self.go("2026-11-17 07:16", 15)
        self.assertEqual(asked, [(22.0, 15, {"driver_seat": "heat2"}, "departure", "departure@" + self.dep.state["id"], "user")])
        self.assertEqual((self.part("cabin")["status"], self.part("cabin")["reason"]), ("skipped", "already_on"))

    async def test_a_cabin_already_on_is_left_alone(self):
        await self.only_cabin()
        self.car.on = True
        await self.go("2026-11-17 07:31", 60)
        self.assertEqual((self.car.calls, self.part("cabin")["reason"]), ([], "already_on"))

    async def test_a_stop_by_hand_wins_before_and_after_the_start(self):
        await self.only_cabin()
        await self.go("2026-11-17 07:05", 60)
        await self.ctl.request_start(22, 15)
        await self.settle()
        await self.ctl.request_stop()
        await self.settle()
        sent = len(self.car.calls)
        await self.go("2026-11-17 07:40", 60)
        self.assertEqual((len(self.car.calls), self.part("cabin")["reason"]), (sent, "stopped_by_person"))
        await self.only_cabin()
        await self.go("2026-11-18 07:18", 60)
        self.assertEqual(self.part("cabin")["status"], "on")
        await self.ctl.request_stop()
        await self.settle()
        sent = len(self.car.calls)
        await self.go("2026-11-18 07:29", 60)
        self.assertEqual((len(self.car.calls), self.part("cabin")["status"]), (sent, "stopped"))

    async def test_a_stop_by_hand_before_prepare_does_not_count(self):
        await self.go("2026-11-17 07:10", 600)
        await self.ctl.request_start(22, 15)
        await self.settle()
        await self.ctl.request_stop()
        await self.go("2026-11-17 07:20", 15)
        sent = len(self.car.calls)
        await self.only_cabin()  # asked for after the stop: that is the later wish
        await self.pass_by(60)
        self.assertGreater(len(self.car.calls), sent)
        self.assertIn(self.part("cabin")["status"], ("starting", "on"))

    async def test_a_right_taken_away_is_checked_again_at_the_start(self):
        await self.only_cabin()
        self.allowed = lambda entity: False
        await self.go("2026-11-17 07:31", 60)
        self.assertEqual((self.car.calls, self.part("cabin")["reason"]), ([], "permission"))
        self.allowed = lambda entity: True
        await self.only_cabin()
        self.users.clear()
        await self.go("2026-11-18 07:31", 60)
        self.assertEqual((self.car.calls, self.part("cabin")["reason"]), ([], "permission"))

    async def test_the_battery_guard_still_decides(self):
        await self.only_cabin()
        self.ctl.config["battery"].update(enabled=True, block_start=True, min_soc=30)
        self.car.soc = 20.0
        await self.go("2026-11-17 07:31", 15)
        self.assertEqual((self.car.calls, self.part("cabin")["status"], self.part("cabin")["reason"]), ([], "skipped", "battery_low"))

    async def test_a_start_that_fails_is_shown(self):
        await self.only_cabin()
        self.car.fail = [RuntimeError("Authentication failed: token expired")]
        await self.go("2026-11-17 07:17", 15)
        self.assertEqual((self.part("cabin")["status"], self.part("cabin")["reason"]), ("failed", "start_failed"))

    async def test_a_late_departure_shortens_the_cabin(self):
        answer = await self.prepare("09:10", charge={"on": False}, cabin={"on": True})
        self.assertEqual(answer["view"]["cabin"]["minutes"], 10)
        await self.pass_by(30)
        self.assertEqual(len(self.car.calls), 1)
        self.assertEqual(self.ctl.state["stop_at"] - self.ctl.state["session_start"], 600)


# ---- a restart in every state ------------------------------------------------------------------------------------------------
class RestartTests(Base):
    async def test_starting_sends_nothing(self):
        await self.restart()
        await self.pass_by(600)
        self.assertEqual((self.world.calls, self.car.calls, self.dep.state["status"]), ([], [], "none"))
        self.assertNotIn("departure_state", self.store)

    async def test_saved_but_not_sent(self):
        await self.prepare(settle=False)
        await self.restart()
        await self.pass_by(30)
        self.assertEqual((self.world.calls, self.dep.state["status"], self.part("charge")["reason"]), ([], "failed", "interrupted"))
        self.assertEqual((len(self.titles()), self.part("restore")["status"]), (1, "none"))
        await self.restart()
        await self.go("2026-11-17 09:00", 120)
        self.assertEqual((self.world.calls, len(self.titles())), ([], 1))

    async def test_while_sending_the_plan(self):
        for arrived in (True, False):
            self.world.calls.clear()
            self.world.by_hand()
            await self.prepare(settle=False)
            self.dep.state["charge"].update(plan_status="sending", sent_at=self.now)
            await self.dep.save()
            if arrived:
                self.world.by_hand(end="04:30")
            await self.restart()
            leave = self.dep.state["departure"]
            await self.go(self.now + 700, 60)
            self.assertEqual(self.part("charge")["plan_status"], "confirmed" if arrived else "sent")
            await self.go(leave + 1200, 120)
            self.assertEqual(self.world.sent(), [self.BACK] if arrived else [], "never sent again; put back only when it arrived")
            self.assertEqual((self.world.plan, self.part("restore")["status"]), (NIGHT, "done"))

    async def test_after_each_state_the_plan_goes_back_once(self):
        for moment in ("2026-11-16 09:00:05", "2026-11-16 09:01", "2026-11-16 23:30", "2026-11-17 07:20", "2026-11-17 07:32", "2026-11-17 07:35:05"):
            self.now = pre.T0
            self.store.clear()
            self.world.by_hand()
            self.world.calls.clear()
            self.car.calls.clear()
            self.car.on, self.world.charging = False, "off"
            self.ctl.state, self.ctl.history = self.ctl.blank_state(), []
            await self.restart()
            await self.prepare(cabin={"on": True})
            await self.go("2026-11-16 09:02" if moment > "2026-11-16 09:02" else moment, 5)
            self.world.charging = "on"
            await self.go(moment, 5 if self.now > at("2026-11-17 07:00") or moment < "2026-11-16 10" else 30)
            before = self.dep.state["status"]
            await self.restart()
            await self.go("2026-11-17 09:00", 30)
            self.assertEqual(self.world.sent(), [self.TEMP, self.BACK], (moment, before))
            self.assertEqual(len([c for c in self.car.calls if c[0] == "set_temperature"]), 1, (moment, before))
            self.assertEqual((self.dep.state["status"], self.part("restore")["status"], self.world.plan), ("done", "done", NIGHT), (moment, before))

    async def test_the_time_passed_while_home_assistant_was_off(self):
        await self.prepare(cabin={"on": True})
        await self.pass_by(60)
        self.now = at("2026-11-17 10:00")
        await self.restart()
        await self.pass_by(15)
        self.assertEqual((self.dep.state["status"], self.part("cabin")["status"], self.car.calls), ("expired", "missed", []))
        self.assertEqual(self.world.sent(), [self.TEMP, self.BACK])
        await self.pass_by(120)
        self.assertEqual((self.part("restore")["status"], self.titles()), ("done", []))

    async def test_the_cabin_start_is_never_late_and_never_repeated(self):
        await self.prepare(charge={"on": False}, cabin={"on": True})
        self.now = at("2026-11-17 07:21")
        await self.restart()
        await self.pass_by(60)
        self.assertEqual((self.car.calls, self.part("cabin")["reason"]), ([], "too_late"))
        await self.ask("cancel")
        await self.prepare("20:00", charge={"on": False}, cabin={"on": True})
        self.part("cabin").update(status="starting")
        await self.dep.save()
        self.now = at("2026-11-17 19:46")
        await self.restart()
        await self.pass_by(60)
        self.assertEqual((self.car.calls, self.part("cabin")["reason"]), ([], "interrupted"))

    async def test_a_restore_that_was_interrupted_is_checked_first(self):
        await self.prepare()
        await self.go("2026-11-17 07:32", 60)
        self.part("restore").update(status="sending", attempts=1, sent_at=self.now)
        await self.dep.save()
        self.world.by_hand()  # it did arrive
        await self.restart()
        await self.pass_by(30)
        self.assertEqual((len(self.world.calls), self.part("restore")["status"]), (1, "done"))

    async def test_a_store_of_a_newer_version_is_left_alone(self):
        self.store["departure_state"] = kept = json.dumps({"version": 9, "revision": 3})
        await self.restart()
        self.assertEqual((await self.prepare())["reason"], "store_newer")
        await self.dep.stop()
        self.assertEqual((self.store["departure_state"], self.world.calls), (kept, []))

    async def test_an_unreadable_store_starts_empty(self):
        self.store["departure_state"] = "{broken"
        with self.assertLogs("dcpkg.departure", "ERROR"):
            await self.restart()
        self.assertTrue((await self.prepare())["accepted"])

    async def test_stopping_leaves_no_task_behind(self):
        await self.prepare(settle=False)
        await self.dep.stop()
        self.assertEqual((self.dep._background, self.world.calls), (set(), []))
        await self.dep.tick()
        self.assertEqual(self.world.calls, [])


# ---- two pages, a second departure, permission ---------------------------------------------------------------------------------
class RequestTests(Base):
    async def test_an_old_page_is_refused(self):
        await self.prepare()
        for op in ("prepare", "cancel", "restore"):
            answer = await self.ask(op, time="08:00", revision=0)
            self.assertEqual((answer["accepted"], answer["reason"], answer["revision"]), (False, "stale", 1))
            with self.assertRaises(ValueError):
                await self.ask(op, time="08:00", revision=None)
        self.assertEqual(len(self.world.calls), 1)

    async def test_two_presses_give_one_departure(self):
        first, second = await self.prepare(settle=False, revision=0), await self.prepare(settle=False, revision=0)
        await self.settle()
        self.assertEqual((first["accepted"], second["accepted"], second["reason"], len(self.world.calls)), (True, False, "stale", 1))

    async def test_a_page_left_open_overnight(self):
        view = await self.ask("preview", time="07:30")
        self.now += 86400
        answer = await self.prepare(departure=view["departure"])
        self.assertEqual((answer["accepted"], answer["reason"], self.world.calls), (False, "time_changed", []))
        self.assertTrue((await self.prepare(departure=answer["view"]["departure"]))["accepted"])

    async def test_a_second_departure_keeps_the_first_normal_plan(self):
        await self.prepare()
        await self.pass_by(60)
        answer = await self.prepare("06:30", charge={"target": 80})
        self.assertEqual((answer["accepted"], answer["view"]["charge"]["usual_plan"]), (True, NIGHT))
        self.assertEqual((self.part("restore")["plan"], len(self.part("restore")["ours"])), (NIGHT, 2))
        await self.go("2026-11-17 06:40", 60)
        self.assertEqual(self.world.sent(), [self.TEMP, ("23:00", "02:40", True), self.BACK])
        self.assertEqual((self.world.plan, self.part("restore")["status"]), (NIGHT, "done"))

    async def test_a_second_plan_the_car_ignores_is_not_taken_for_a_change_by_hand(self):
        await self.prepare()
        await self.pass_by(60)
        self.world.ignore = 1
        await self.prepare("06:30", charge={"target": 80})
        await self.pass_by(900)
        self.assertEqual((self.part("restore")["status"], self.titles()), ("armed", ["Departure: the charge plan is not confirmed"]))
        await self.go("2026-11-17 06:40", 60)
        self.assertEqual((self.world.plan, self.part("restore")["status"]), (NIGHT, "done"))

    async def test_a_second_departure_with_the_same_plan_sends_nothing(self):
        await self.prepare()
        await self.pass_by(60)
        await self.prepare("07:45")
        self.assertEqual((len(self.world.calls), self.part("charge")["plan_status"]), (1, "confirmed"))
        await self.go("2026-11-17 07:40", 60)
        self.assertEqual(len(self.world.calls), 1, "the first departure time no longer counts")
        await self.go("2026-11-17 07:55", 60)
        self.assertEqual((self.world.plan, len(self.world.calls)), (NIGHT, 2))

    async def test_a_second_departure_without_a_plan_puts_the_normal_one_back_now(self):
        await self.prepare()
        await self.pass_by(60)
        await self.prepare(charge={"on": False}, cabin={"on": True})
        self.assertEqual(self.world.sent(), [self.TEMP, self.BACK])
        await self.pass_by(60)
        self.assertEqual((self.part("restore")["status"], self.dep.active()), ("done", True))

    async def test_a_second_departure_waits_for_the_answer_to_the_first(self):
        self.world.delay = 300
        await self.prepare()
        self.assertEqual((await self.prepare("06:30"))["reason"], "plan_pending")
        await self.pass_by(330)
        self.assertTrue((await self.prepare("06:30", charge={"target": 80}))["accepted"])

    async def test_a_second_departure_waits_for_a_restore_on_its_way(self):
        self.world.delay = 60
        await self.prepare()
        await self.pass_by(120)
        await self.ask("cancel")
        await self.settle()
        self.assertEqual((self.part("restore")["status"], (await self.prepare())["reason"]), ("sent", "plan_pending"))
        self.assertTrue((await self.prepare(charge={"on": False}, cabin={"on": True}))["accepted"])
        await self.pass_by(120)
        self.assertEqual((self.world.sent(), self.part("restore")["status"]), ([self.TEMP, self.BACK], "done"), "not sent a second time")
        self.assertTrue((await self.prepare())["accepted"])

    async def test_permission(self):
        self.allowed = lambda entity: entity not in PLAN_IDS.values()
        view = await self.ask("preview", time="07:30")
        self.assertEqual((view["charge"]["reason"], view["cabin"]["available"]), ("permission", True))
        with self.assertRaises(PermissionError):
            await self.prepare()
        self.assertTrue((await self.prepare(charge={"on": False}, cabin={"on": True}))["accepted"], "the cabin needs only its own permission")
        self.allowed = lambda entity: not entity.startswith("climate.")
        with self.assertRaises(PermissionError):
            await self.ask("cancel")
        with self.assertRaises(PermissionError):
            await self.prepare("08:00", cabin={"on": True})
        self.world.seat, self.allowed = "0", lambda entity: entity != SEAT
        with self.assertRaises(PermissionError):
            await self.prepare("08:00", charge={"on": False}, cabin={"on": True}, seat={"on": True})
        self.assertEqual((self.world.calls, self.car.calls), ([], []))

    async def test_putting_back_needs_the_plan_permission(self):
        await self.prepare()
        await self.go("2026-11-17 07:30", 60)
        self.allowed = lambda entity: False
        for op in ("cancel", "restore"):
            if op == "cancel":
                self.assertEqual((await self.ask(op))["reason"], "not_active")
                continue
            with self.assertRaises(PermissionError):
                await self.ask(op)
        await self.go("2026-11-17 07:40", 60)
        self.assertEqual(self.world.plan, NIGHT, "Companion still puts its own temporary plan away")

    async def test_the_state_for_the_page(self):
        await self.prepare(cabin={"on": True, "temperature": 21})
        await self.pass_by(60)
        got = await self.ask("get")
        self.assertEqual((got["active"], got["status"], got["live"]["holds"], got["live"]["plan"]["end"], got["restore"]["can_restore"]),
                         (True, "plan_confirmed", "temporary", "04:30", False))
        self.assertNotIn("op_id", got["cabin"])
        json.dumps(got)
        with self.assertRaises(ValueError):
            await self.ask("unknown")
        self.runtime.departure = None
        with self.assertRaises(ValueError):
            await self.ask("get")


if __name__ == "__main__":
    unittest.main()

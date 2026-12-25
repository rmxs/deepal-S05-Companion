"""Departure, one time: the car charged and the cabin ready at the time a person says they leave.

The car holds ONE daily charge plan and has no one-time mode. So Companion remembers the present plan, sends a temporary
one and puts the remembered one back afterwards. Nothing is sent before a person presses Prepare.

Rules that keep it safe:
- The state is saved before every command. After a restart no command is repeated: a plan whose sending was interrupted is
  only watched, a cabin start that was interrupted is never replayed, and a departure whose time has passed gets nothing
  but the normal plan back.
- The remembered plan goes back only while the car still holds exactly a temporary plan Companion sent. A plan a person
  changed meanwhile (app, car, card) stays, and the remembered one is forgotten.
- A plan that cannot be read completely (on or off, start, end or until full) is never replaced.
- Nothing is sent when it is not needed: a normal plan that already covers the charge is left alone, and with no plan the
  car charges as soon as it is plugged in.
- One plan stays behind: the plan log deletes the older plans after every save (plan_health.PlanLog). This module sends
  nothing for it; it only looks once, and tells the person when an older one stayed and the plan log has not said so.
- Plan commands go only through plan_health.set_plan, the cabin and the driver's seat only through the preconditioning
  controller (its checks, retries, battery guard and history). The charging target is stopped by what stops it today: the
  Charger limit, the car's own limit or a full battery. If none of them can, the end time of the plan stops it.

The top half is pure (no Home Assistant), the manager is below. All times are epoch seconds; the plan itself is wall time
in the Home Assistant time zone, as everywhere else.
"""
from __future__ import annotations

import asyncio
from copy import deepcopy
from datetime import datetime, time as dtime, timedelta
import logging
import math
from statistics import median
import time
from types import SimpleNamespace
import uuid

from . import plan_health
from .charger_limit import POWER_IDLE_W, UNKNOWN_STATES, tell
from .charging import number
from .const import valid_charge_target, vehicle_entity
from .notifications import action_user, notification_tag, permitted
from .phone_text import tr
from .preconditioning import COMFORT_SEATS, HHMM, HOLD_SECONDS, MAX_SESSION_MIN, START_GRACE, START_PHASES, STOP_PHASES, _temp, localize

_LOGGER = logging.getLogger(__name__)

STORE_VERSION = 1
STORE_KEY = "departure_state"
INTERVAL = 15
MIN_LEAD = 300            # a departure closer than this cannot be prepared
START_LEAD = 180          # "now" for the car's plan: its start must still lie ahead when the car receives it
PLAN_WINDOW = plan_health.PLAN_MIN_MINUTES  # the car integration refuses a shorter window
MAX_WINDOW = 22 * 3600 + 55 * 60  # one daily window, valid on both daylight-saving nights too (wall time differs by an hour)
CONFIRM_WAIT = 600        # seconds the car may take to show a plan before the person is told
SETTLE = plan_health.REQUEST_GRACE  # another plan must stay this long before it counts as a person's change
SEND_LIMIT = 240          # seconds one plan command may take
PLUG_WAIT = 600           # not plugged in: the reminder waits this long after Prepare (the page already said it)
CHARGE_WAIT = 900         # seconds after the start before "charging has not started"
RESTORE_DELAY = 300       # seconds after the departure
LOCK_WAIT = 5             # a short check in progress is waited for; a running command is not ("busy")
RESTORE_WAITS = (120, 300, 900, 1800, 3600, 7200)  # between the tries: a car that is being driven may refuse for hours
RESTORE_LIMIT = 12 * 3600  # a car whose plan cannot be read for this long: stop waiting and say so
EXPIRE_GRACE = 300        # Home Assistant came back this long after the departure: it expired
STOP_WINDOW = 900         # a cabin stop by hand this shortly before the cabin start, and after Prepare, means "not now"

# -- charging time
HISTORY_DAYS = 180
HISTORY_CHARGES = 8       # latest comparable charges used
MIN_GAIN = 5              # a comparable charge added at least this many points
STEADY = 0.9              # and was charging for this share of its time (no solar dips or pauses)
MARGIN = {"history": 0.10, "power": 0.20, "default": 0.25}  # added to the time, by how well it is known
DEFAULT_AC_KW = 2.3       # a household socket: the stated default when nothing was ever measured
EFFICIENCY = 0.9          # wall to battery, as in the default charging profiles
# How much slower a battery point is than the usual pace, for points no charge has shown yet: (from this level, factor)
SLOW = {False: ((98, 2.5), (95, 1.5)), True: ((90, 6.0), (80, 3.0), (60, 1.5))}  # AC, DC


# ---- pure: time -------------------------------------------------------------------------------------------------
def wall(ts, tz):
    return datetime.fromtimestamp(ts, tz).strftime("%H:%M")


def ceil_minute(ts):
    return int(math.ceil(ts / 60)) * 60


def next_time(text, tz, after):
    """The first moment later than `after` at which clocks show `text`. A time skipped by the spring change moves forward
    by the gap; in the autumn hour that comes twice, both times count."""
    clock = dtime(*map(int, text.split(":")))
    day = datetime.fromtimestamp(after, tz).date()
    while True:
        naive = datetime.combine(day, clock)
        found = {localize(naive, tz).timestamp()}
        again = naive.replace(tzinfo=tz, fold=1).timestamp()
        if wall(again, tz) == text:
            found.add(again)
        later = [ts for ts in found if ts > after]
        if later:
            return min(later)
        day += timedelta(days=1)


def clock_changes(start, end, tz):
    """True when the clocks change between two moments."""
    return datetime.fromtimestamp(start, tz).utcoffset() != datetime.fromtimestamp(end, tz).utcoffset()


# ---- pure: how long a charge takes ------------------------------------------------------------------------------
def slow_factor(level, dc=False):
    return next((factor for start, factor in SLOW[bool(dc)] if level >= start), 1.0)


def comparable(session, dc):
    """A finished, steady charge of the same kind that added enough to say something about the pace."""
    low, high = number(session.get("from")), number(session.get("to"))
    if session.get("live") or session.get("gap") or session.get("unverified_ms") or bool(session.get("dc")) != bool(dc):
        return False
    if low is None or high is None or high - low < MIN_GAIN or not session["e"] > session["s"]:
        return False
    active = session.get("active_ms")
    return not isinstance(active, (int, float)) or active >= STEADY * (session["e"] - session["s"])


def charge_steps(session, readings):
    """{level: minutes from this level to the next} of one charge. readings: [(seconds, level)] in time order.
    The first point is left out (the charge began somewhere inside it). Without usable readings every point gets the
    average of the whole charge."""
    rises = []
    for t, value in readings:
        value = number(value)
        if value is not None and 0 <= value <= 100 and (not rises or value > rises[-1][1]):
            rises.append((t, value))
    steps = {}
    for (t0, low), (t1, high) in zip(rises[1:], rises[2:]):
        pace = (t1 - t0) / 60 / (high - low)
        if 0.05 <= pace <= 240:
            steps.update({level: pace for level in range(int(low), int(math.ceil(high)))})
    if len(steps) >= MIN_GAIN - 2:
        return steps
    minutes = (session.get("active_ms") or session["e"] - session["s"]) / 60000
    low, high = int(session["from"]), int(session["to"])
    return {level: minutes / (high - low) for level in range(low, high)}


def estimate(level, target, *, charges=(), power_kw=None, capacity=None, dc=False):
    """How long from `level` to `target`: {"basis", "minutes", "margin_minutes", "charges", "power_kw", "steps"}.

    basis: "history" (recent comparable charges, point by point, so the slow end is their own), "power" (what this charger
    has shown), "default" (battery capacity and a stated household socket, AC only) or "none": no figure at all.
    minutes already holds the margin. steps are the minutes of each point, for the level reached when time is short."""
    out = {"basis": "none", "minutes": None, "margin_minutes": None, "charges": 0, "power_kw": None, "steps": None}
    level, target = number(level), number(target)
    if level is None or target is None or not 0 <= level <= 100:
        return out
    points = range(int(level), int(math.ceil(target)))
    charges = [steps for steps in charges if steps]
    if charges:
        basis, pace = "history", median(minutes / slow_factor(point, dc) for steps in charges for point, minutes in steps.items())
    else:
        capacity = number(capacity)
        if not capacity or capacity <= 0:
            return out
        power = number(power_kw)
        basis = "power" if power and power > 0 else None if dc else "default"
        if basis is None:
            return out
        power = power if basis == "power" else DEFAULT_AC_KW * EFFICIENCY
        out["power_kw"] = round(power, 2)
        pace = capacity / 100 / power * 60
    plain = []
    for point in points:
        seen = [steps[point] for steps in charges if point in steps]
        plain.append(median(seen) if seen else pace * slow_factor(point, dc))
    margin = MARGIN[basis]
    out.update(basis=basis, minutes=round(sum(plain) * (1 + margin)), margin_minutes=round(sum(plain) * margin), charges=len(charges),
               steps=[minutes * (1 + margin) for minutes in plain])
    return out


def level_after(level, steps, minutes):
    """The level reached after some minutes of charging (whole points only)."""
    reached = int(level)
    for step in steps:
        minutes -= step
        if minutes < 0:
            break
        reached += 1
    return reached


# ---- pure: what stops the charge, and the time line -------------------------------------------------------------
def stop_rule(target, limiter_target=None, car_limit=None):
    """(target that will really be reached, what stops the charge, whether it is lower than asked).
    limiter_target: the target of a Charger limit that is live and working; car_limit: the car's own limit."""
    stops = [(value, name) for value, name in ((limiter_target, "limit"), (car_limit, "car")) if value and value < 100]
    if stops and min(stops)[0] <= target:
        value, name = min(stops)
        return value, name, value < target
    return (100, "full", False) if target >= 100 else (target, "end_time", False)


def usual_window(usual, tz, now, charging=False):
    """(start, end or None) of the normal plan's running window, else of its next one. A plan until full has no end: it
    counts as running only while the car is charging."""
    begins = next_time(usual["start"], tz, now)
    previous = next_time(usual["start"], tz, now - 26 * 3600)
    while previous + 60 <= now:
        later = next_time(usual["start"], tz, previous + 60)
        if later > now:
            break
        previous = later
    if previous <= now:
        if usual["until_full"]:
            if charging:
                return previous, None
        else:
            end = next_time(usual["end"], tz, previous)
            if end > now:
                return previous, end
    return begins, None if usual["until_full"] else next_time(usual["end"], tz, begins)


def timeline(now, departure, tz, *, level, target, stop_by, steps, usual, charging=False):
    """When to charge, and whether the car needs another plan for it. Returns start, start_reason ("usual": the normal
    plan's own start is early enough, "now", or "window": as early as one daily window allows), ready (None when it is
    not known or not in time), short, level_at_departure, stop_by, action ("none", "usual", "temporary"), why, plan and
    reason (why a temporary plan is impossible)."""
    out = {"start": None, "start_reason": None, "ready": None, "short": False, "level_at_departure": None, "stop_by": stop_by,
           "action": "none", "why": None, "plan": None, "reason": None}
    if level is not None and level >= target:
        out.update(why="already_there", level_at_departure=int(level), stop_by=None)
        return out
    need = sum(steps) * 60 if steps is not None else None
    if need is None and stop_by == "end_time":
        stop_by = out["stop_by"] = "departure"  # no figure and nothing that stops at the target: it ends when they leave
    start, why = ceil_minute(now + START_LEAD), "now"
    window = usual_window(usual, tz, now, charging) if usual and usual["enabled"] else None
    if window and need is not None and window[0] > start and window[0] + need <= departure:
        start, why = window[0], "usual"

    def place(begin, reason):
        ready = None if need is None or begin + need > departure else ceil_minute(begin + need)
        short = need is not None and ready is None
        reached = None if need is None else level_after(level, steps, (departure - begin) / 60) if short else target
        out.update(start=begin, start_reason=reason, ready=ready, short=short, level_at_departure=reached)
        return ready

    ready = place(start, why)
    if stop_by not in ("end_time", "departure"):
        if usual and not usual["enabled"]:
            out.update(why="no_plan_needed")  # without a plan the car charges whenever it is plugged in
            return out
        if window and (window[0] <= now or window[0] == start) and (window[1] is None or window[1] >= (ready or departure)):
            out.update(action="usual", why="usual_plan_fits")
            return out
    if departure - start > MAX_WINDOW:
        start = departure - MAX_WINDOW
        ready = place(start, "window")
    end = max(ready if stop_by == "end_time" and ready else departure, start + PLAN_WINDOW * 60)
    plan = {"enabled": True, "start": wall(start, tz), "end": wall(end, tz), "until_full": False}
    gap = plan_health.plan_gap(plan["start"], plan["end"])
    if gap < PLAN_WINDOW or plan_health.plan_window_error(plan["start"], plan["end"]) or abs(gap * 60 - (end - start)) > 3600:
        out.update(action="temporary", reason="clock_change")  # inside the hour the clocks change: the car cannot be told apart
    elif plan == usual:
        out.update(action="usual", why="usual_plan_fits")
    else:
        out.update(action="temporary", plan=plan)
    return out


# ---- pure: the car's plan ---------------------------------------------------------------------------------------
def _clock(text):
    return isinstance(text, str) and bool(plan_health.TIME.match(text))


def read_plan(info):
    """The plan the car holds as {"enabled", "start", "end", "until_full"}, or None when any part of it is not known or
    Home Assistant and the car disagree. Never completed by a guess."""
    if not info:
        return None
    plan, facts = info["plan"], info.get("facts") or {}
    shown = facts.get("shown")
    if facts.get("mismatch") or plan_health.full_disagrees(plan, shown) or plan["enabled"] is None or not _clock(plan["start"]):
        return None
    endless = plan["until_full"] is True or bool(shown and shown["start"] and not shown["end"])
    if not endless and not _clock(plan["end"]):
        return None
    return {"enabled": plan["enabled"], "start": plan["start"], "end": None if endless else plan["end"], "until_full": endless}


def holds(info, plan):
    """True when the car holds exactly this plan, False when it holds another, None when it cannot be told. Two plans that
    are off are the same: the car does nothing with the times of a plan that is off."""
    if not info or (info.get("facts") or {}).get("mismatch") or info["plan"]["enabled"] is None:
        return None
    if info["plan"]["enabled"] != plan["enabled"]:
        return False
    if not plan["enabled"]:
        return True
    present = read_plan(info)
    return None if present is None else present == plan


def reported(info, plan, age):
    """True when the car itself reports this plan. Right after a command Home Assistant shows the wanted values for about
    two minutes, so without the car's own list they count only after that (`age`: seconds since the command)."""
    return holds(info, plan) is True and (bool(info["plans"]) or age >= HOLD_SECONDS)


def plan_request(plan, entities, held=None):
    """The plan_set request for a plan, the same one the card sends."""
    out = {"start_time": plan["start"], "end_time": plan["end"] or "", "enabled": plan["enabled"]}
    if plan["until_full"]:
        out["until_full" if "full" in entities else "no_end"] = True
    elif "full" in entities and held and held["until_full"]:
        out["until_full"] = False
    return out


# ---- the saved state --------------------------------------------------------------------------------------------
def blank_state():
    return {"version": STORE_VERSION, "revision": 0, "id": None, "status": "none", "user_id": None, "created": None, "departure": None,
            "time": None, "ended": None, "told": [],
            "charge": {"on": False, "plan_status": "none", "progress": "off", "reason": None, "action": None, "plan": None, "target": None,
                       "stop_by": None, "start": None, "ready": None, "short": False, "level": None, "level_at_departure": None,
                       "basis": None, "sent_at": None, "confirmed_at": None, "reached_at": None},
            "cabin": {"on": False, "status": "off", "reason": None, "temperature": None, "start": None, "seat": None, "op_id": None},
            "restore": {"status": "none", "reason": None, "plan": None, "ours": [], "due": None, "since": None, "attempts": 0,
                        "sent_at": None, "raised": False, "tidy": None}}


def load_state(saved):
    """(state, problem). Keys a later 1.x adds get their default. A store written by a newer version is not touched."""
    state = blank_state()
    if not isinstance(saved, dict):
        return state, None
    version = saved.get("version")
    if type(version) is int and version > STORE_VERSION:
        return state, "store_newer"
    if version != STORE_VERSION:
        return state, None
    for key, default in state.items():
        if not isinstance(default, dict):
            state[key] = saved.get(key, default)
        elif isinstance(saved.get(key), dict):
            state[key] = {**default, **saved[key]}
    return state, None


def read_request(data):
    """The time and the three switches of a request, checked. Charging and cabin are on unless switched off."""
    if not isinstance(data.get("time"), str) or not HHMM.fullmatch(data["time"]):
        raise ValueError("Choose a departure time")
    out = {"time": data["time"]}
    for key, default, fields in (("charge", True, {"on", "target"}), ("cabin", True, {"on", "temperature"}), ("seat", False, {"on", "level"})):
        part = data.get(key, {})
        if not isinstance(part, dict) or set(part) - fields or type(part.get("on", default)) is not bool:
            raise ValueError("Invalid departure settings")
        out[key] = {"on": default, **part}
    target, level = out["charge"].get("target"), out["seat"].get("level")
    if target is not None and (not target or not valid_charge_target(target)):
        raise ValueError("Choose a charging target from 50 to 100 %")
    if level is not None and (type(level) is not int or not 1 <= level <= 3):
        raise ValueError("Invalid seat level")
    if out["cabin"].get("temperature") is not None:
        out["cabin"]["temperature"] = _temp(out["cabin"]["temperature"])
    return out


# kind -> (title, message, severity, icon). {0} is the departure time, or a part of the normal plan.
MESSAGES = {
    "not_plugged": ("Departure: the cable is not plugged in", "Charging for your departure at {0} should have started. Plug in the cable.", "important", "mdi:power-plug-off-outline"),
    "plan_failed": ("Departure: the charge plan was not sent", "The charge plan for your departure at {0} could not be sent to the car. Check the charge plan.", "important", "mdi:calendar-alert"),
    "plan_unconfirmed": ("Departure: the charge plan is not confirmed", "The car has not confirmed the charge plan for your departure at {0}. Check the charge plan.", "important", "mdi:calendar-alert"),
    "not_charging": ("Departure: charging has not started", "The car is not charging for your departure at {0}. Check the cable and the charger.", "important", "mdi:battery-alert"),
    "restore_fixed": ("Your normal charge plan was not put back", "It was {0} to {1}. Open Departure to put it back, or set it yourself.", "critical", "mdi:calendar-alert"),
    "restore_full": ("Your normal charge plan was not put back", "It was from {0} until full. Open Departure to put it back, or set it yourself.", "critical", "mdi:calendar-alert"),
    "restore_off": ("Your normal charge plan was not put back", "It was off. Open Departure to put it back, or switch the plan off yourself.", "critical", "mdi:calendar-alert"),
    "restore_older": ("Departure: an older charge plan is still on", "Your normal charge plan is back, but the car also keeps an older plan that is on. To remove it, switch the charge plan off and save, then set it again.", "important", "mdi:calendar-alert"),
    "restore_older_off": ("Departure: an older charge plan is still on", "Your charge plan is off again, but the car keeps an older plan that is on. To remove it, switch the charge plan on and save, then switch it off.", "important", "mdi:calendar-alert"),
}
OPEN_RESTORE = ("armed", "pending", "sending", "sent", "failed")  # a remembered plan still exists
# Companion putting back its own temporary plan needs no person: like the end of a cabin session, it cleans up what a
# person with permission started. Used for nothing else.
COMPANION = SimpleNamespace(is_admin=False, permissions=SimpleNamespace(check_entity=lambda entity, policy: True))
NO_PLAN_PERMISSION = "You do not have permission to change this vehicle's charge plan"
NO_CLIMATE_PERMISSION = "You do not have permission to control this vehicle's climate"
NO_SEAT_PERMISSION = "You do not have permission to control the seats or steering wheel of this vehicle"


class Departure:
    """The one active departure of a vehicle and the plan it has to put back."""

    def __init__(self, runtime, *, clock=time.time, notifier=None):
        self.runtime, self.hass = runtime, runtime.hass
        self.clock, self.notifier = clock, notifier
        self.state = blank_state()
        self.problem = None          # "store_newer": saved by a newer version, left alone
        self.lock = asyncio.Lock()   # one plan command or check at a time
        self.unsubs = []
        self.stopped = False
        self._background = set()
        self._other_since = None     # when the car first showed a plan that is not ours
        self._pace = None            # (key, steps of the comparable charges)

    # -- persistence and life cycle
    async def start(self):
        from homeassistant.helpers.event import async_track_time_interval
        try:
            saved = await self.runtime.hub.db("get", self.runtime.vehicle, STORE_KEY, None)
        except ValueError:
            _LOGGER.error("The saved departure of %s cannot be read; it is dropped", self.runtime.vehicle)
            saved = None
        self.state, self.problem = load_state(saved)
        st = self.state
        # An interrupted command is never repeated here: its result is read from the car.
        if st["charge"]["plan_status"] == "planned":
            self._release(st, self.clock())
            st["charge"].update(plan_status="failed", reason="interrupted", progress="off")
        elif st["charge"]["plan_status"] == "sending":
            st["charge"]["plan_status"] = "sent"
        if st["restore"]["status"] == "sending":
            st["restore"]["status"] = "sent"
        self.unsubs.append(async_track_time_interval(self.hass, self._tick_cb, timedelta(seconds=INTERVAL)))

    async def stop(self):
        self.stopped = True
        for task in list(self._background):
            task.cancel()
        self._background.clear()
        for unsub in self.unsubs:
            unsub()
        self.unsubs.clear()  # nothing to save: every change was saved when it was made

    async def save(self):
        if self.problem is None:
            await self.runtime.hub.db("put", self.runtime.vehicle, STORE_KEY, self.state)

    def _spawn(self, coro):
        task = self.hass.async_create_task(coro)
        if task is not None and hasattr(task, "add_done_callback"):
            self._background.add(task)
            task.add_done_callback(self._background.discard)
        return task

    # -- readings (the Charger limit and the preconditioning controller already read them: one source each)
    @property
    def ctl(self):
        return self.runtime.preconditioning

    @property
    def limiter(self):
        return self.runtime.charger_limit

    def tz(self):
        return self.ctl.tz()

    def plan_info(self):
        return plan_health.plan_info(self.runtime)

    def charging(self):
        """True, False, or None when neither the car nor the charger says."""
        power = self.limiter.power()
        if power is not None and power >= POWER_IDLE_W:
            return True
        state = self.hass.states.get(vehicle_entity(self.runtime, "binary_sensor.charging"))
        if state is None or str(state.state).lower() in UNKNOWN_STATES:
            return None if power is None else False
        return state.state == "on"

    def car_limit(self):
        """The car's own charge limit in percent when it has a readable one (never changed here)."""
        for logical in ("number.charge_limit", "sensor.charge_limit"):
            state = self.hass.states.get(vehicle_entity(self.runtime, logical))
            value = number(getattr(state, "state", None))
            if value is not None and 0 < value <= 100:
                return int(value)
        return None

    def limiter_target(self):
        """The Charger limit's target while it can really stop the charger, else None."""
        return self.limiter.usable_target() if self.limiter.config["mode"] == "live" and self.limiter.phase() in ("waiting", "stopped") else None

    def active(self):
        return self.state["id"] is not None and self.state["ended"] is None

    async def _charge_estimate(self, level, target):
        session = ((getattr(getattr(self.runtime, "engine", None), "state", None) or {}).get("session")) or {}
        dc = bool(session.get("dc"))
        power = None
        gained = (number(session.get("to")) or 0) - (number(session.get("from")) or 0)
        hours = (session.get("active_ms") or 0) / 3600000
        if session.get("live") and gained >= 3 and hours >= 0.25:
            power = gained * self.runtime.capacity() / 100 / hours  # what the running charge has put into the battery
        elif (self.limiter.power() or 0) >= 10 * POWER_IDLE_W:
            power = self.limiter.power() / 1000 * EFFICIENCY
        return estimate(level, target, charges=await self._history(dc), power_kw=power, capacity=self.runtime.capacity(), dc=dc)

    async def _history(self, dc):
        """The pace of the latest comparable charges, read once per ten minutes or finished charge."""
        now = self.clock()
        key = (dc, int(now // 600), getattr(self.runtime, "_summary_revision", 0))
        if self._pace and self._pace[0] == key:
            return self._pace[1]
        vehicle, own = self.runtime.vehicle, vehicle_entity(self.runtime, "sensor.battery_level")

        def load(snap):
            found = [row for row in snap.sessions(vehicle, now - HISTORY_DAYS * 86400, now, include_curve=True) if comparable(row, dc)]
            out = []
            for row in found[-HISTORY_CHARGES:]:
                start, end = row["s"] / 1000, row["e"] / 1000
                kept = (row.get("curve") or {}).get("battery")
                if kept:
                    readings = [(t / 1000, value) for t, value in kept]
                else:
                    entity = (row.get("curve_entities") or {}).get("battery") or own
                    readings = [(point["lu"], point["s"]) for point in snap.history(vehicle, [entity], start, end).get(entity, [])]
                out.append(charge_steps(row, [point for point in readings if start <= point[0] <= end]))
            return out
        try:
            pace = await self.runtime.hub.read_db(load)
        except Exception:  # noqa: BLE001 - without the history the estimate falls back to the power
            _LOGGER.warning("The earlier charges of %s could not be read for an estimate", self.runtime.vehicle, exc_info=True)
            pace = []
        self._pace = (key, pace)
        return pace

    # -- the calculation behind preview and prepare (reads only: no command, nothing saved)
    def _usual(self, info):
        """(the normal plan, why it is not known). While the car holds a temporary plan of ours, it is the remembered one."""
        r = self.state["restore"]
        if r["plan"] and r["status"] in OPEN_RESTORE:
            c = self.state["charge"]
            if r["status"] in ("sending", "sent") or c["plan_status"] == "sent" and self.clock() - c["sent_at"] < CONFIRM_WAIT:
                return None, "plan_pending"  # the car has not answered the last command yet: what it holds is not known
            if any(holds(info, plan) for plan in r["ours"]):
                return r["plan"], None
            if r["status"] == "failed" and not holds(info, r["plan"]):
                return None, "restore_first"
        present = read_plan(info)
        if present is None and info["plan"]["enabled"] is False and not (info.get("facts") or {}).get("mismatch"):
            present = {"enabled": False, "start": None, "end": None, "until_full": False}  # its times are not known: see _plan_block
        return present, None if present else "plan_unclear"

    def _restorable(self, plan, info):
        """Whether plan_set can write this plan again later."""
        if not plan["enabled"]:
            return True
        if not plan["until_full"]:
            return not plan_health.plan_window_error(plan["start"], plan["end"])
        if "full" in info["entities"]:
            return True
        try:
            from custom_components.deepal.charge_schedule import async_set_charge_schedule  # noqa: F401 - plan_set needs it for this plan
        except ImportError:
            return False
        return info.get("coordinator") is not None

    def _plan_block(self, line, usual, info, user):
        """Why the temporary plan cannot be sent, or None."""
        entities = info["entities"]
        states = {key: self.hass.states.get(entities[key]) for key in ("switch", "start", "end")}
        if (getattr(states["switch"], "attributes", None) or {}).get("controllable") is False:
            return "plan_locked"
        if any(state is None or state.state == "unavailable" for state in states.values()):
            return "plan_unavailable"
        if line["reason"]:
            return line["reason"]
        if usual["start"] is None:
            return "plan_unclear"  # it could not be put back
        if not self._restorable(usual, info):
            return "usual_not_restorable"
        held = read_plan(info)
        if held and held["until_full"] and "full" in entities and not permitted(user, entities["full"]):
            return "permission"
        return None

    async def _charge_view(self, asked, now, departure, user, warnings):
        battery, plugged, charging = self.limiter.battery(), self.limiter.plugged(), self.charging()
        level = battery["soc"] if battery["soc"] is not None and 0 <= battery["soc"] <= 100 else None
        wanted = int(asked.get("target") or self.limiter.target() or 100)
        target, stop_by, limited = stop_rule(wanted, self.limiter_target(), self.car_limit())
        view = {"on": asked["on"], "available": False, "reason": None, "level": level, "level_fresh": battery["fresh"], "plugged": plugged,
                "charging": charging, "target": target, "target_asked": wanted, "usual_plan": None, "estimate": None, "start": None,
                "start_reason": None, "ready": None, "short": False, "level_at_departure": None, "stop_by": stop_by, "action": None,
                "why": None, "plan": None, "restore_at": None}
        access = plan_health.plan_access(self.runtime, user)
        if access["reason"]:  # no plan entities, only some of them, or no permission
            view["reason"] = {"entities": "plan_entities"}.get(access["reason"], access["reason"])
            return view
        info = self.plan_info()
        usual, problem = self._usual(info)
        view["usual_plan"] = usual
        if problem:
            view["reason"] = problem
            return view
        found = await self._charge_estimate(level, target)
        steps = found.pop("steps")
        view["estimate"] = found
        line = timeline(now, departure, self.tz(), level=level, target=target, stop_by=stop_by, steps=steps, usual=usual, charging=bool(charging))
        block = self._plan_block(line, usual, info, user) if line["action"] == "temporary" else None
        line.pop("reason")
        view.update(line, available=block is None, reason=block)
        if view["action"] == "temporary":
            view["restore_at"] = departure + RESTORE_DELAY
        if asked["on"] and view["why"] != "already_there":
            for code, true in (("not_plugged", plugged is False), ("plug_unknown", plugged is None), ("level_unknown", level is None),
                               ("level_old", level is not None and not battery["fresh"]), ("short", view["short"]), ("target_limited", limited),
                               ("stops_by_time", view["stop_by"] == "end_time"), ("target_not_kept", view["stop_by"] == "departure"),
                               ("clock_change", view["action"] == "temporary" and clock_changes(now, departure, self.tz()))):
                if true:
                    warnings.append(code)
        return view

    def _cabin_view(self, asked, now, departure, user, warnings):
        temperature = asked.get("temperature")
        begin = max(now, departure - MAX_SESSION_MIN * 60)
        view = {"on": asked["on"], "available": True, "reason": None, "start": begin, "end": departure,
                "minutes": math.ceil((departure - begin) / 60), "temperature": self.ctl.config["default_temperature"] if temperature is None else temperature}
        if self.ctl.get("climate.cabin_climate") is None:
            view.update(available=False, reason="no_climate")
        elif not permitted(user, self.ctl.entity("climate.cabin_climate")):
            view.update(available=False, reason="permission")
        elif asked["on"] and self.ctl.battery_blocks() == "battery_low":
            warnings.append("battery_low")  # decided again, on a fresh reading, when the cabin starts
        return view

    def _seat_view(self, asked, cabin_on, user):
        """The driver's seat heating. It is a part of the cabin start (preconditioning "comfort"): there is no other way."""
        top = self.ctl.comfort_options()["driver_seat"]["heat"]
        level = min(asked.get("level") or 2, top) if top else None
        view = {"on": asked["on"], "available": bool(top), "reason": None if top else "no_seat_heating", "level": level, "max_level": top}
        if top and not all(permitted(user, entity) for entity in self._seat_entities(level)):
            view.update(available=False, reason="permission")
        elif top and not cabin_on:
            view.update(available=False, reason="needs_cabin")
        return view

    def _seat_entities(self, level):
        return {self.ctl.entity(COMFORT_SEATS["driver_seat"][0]), *self.ctl.comfort_targets({"driver_seat": "heat%d" % level})}

    async def calculate(self, data, user):
        """Everything the window shows for a time and its switches."""
        asked, now, tz = read_request(data), self.clock(), self.tz()
        departure, warnings = next_time(asked["time"], tz, now), []
        if wall(departure, tz) != asked["time"]:
            warnings.append("time_moved")  # this time does not exist on the night the clocks go forward
        charge = await self._charge_view(asked["charge"], now, departure, user, warnings)
        cabin = self._cabin_view(asked["cabin"], now, departure, user, warnings)
        seat = self._seat_view(asked["seat"], asked["cabin"]["on"], user)
        works = (charge["on"] and charge["why"] != "already_there") or cabin["on"]
        blocked = next((part["reason"] for part in (charge, cabin, seat) if part["on"] and not part["available"]), None)
        reason = self.problem or ("too_soon" if departure - now < MIN_LEAD else None) or blocked or (None if works else "nothing_to_do")
        return {"now": now, "revision": self.state["revision"], "departure": departure, "time": wall(departure, tz),
                "date": datetime.fromtimestamp(departure, tz).date().isoformat(), "ok": reason is None, "reason": reason, "warnings": warnings,
                "charge": charge, "cabin": cabin, "seat": seat}

    def snapshot(self):
        """The saved departure and what the car says now. Never sends anything."""
        st, info = self.state, self.plan_info()
        r, c = st["restore"], st["charge"]
        held = None
        if r["plan"] and info:
            ours = [holds(info, plan) for plan in r["ours"]]
            held = "temporary" if True in ours else "usual" if holds(info, r["plan"]) else None if None in ours or not ours else "other"
        battery = self.limiter.battery()
        out = {key: deepcopy(st[key]) for key in ("revision", "id", "status", "created", "departure", "time", "ended", "told")}
        return {**out, "now": self.clock(), "active": self.active(), "busy": self.lock.locked(), "problem": self.problem,
                "charge": deepcopy(c), "cabin": {k: v for k, v in st["cabin"].items() if k != "op_id"},
                "restore": {**{k: deepcopy(r[k]) for k in ("status", "reason", "plan", "due", "attempts")},
                            "can_restore": bool(r["plan"]) and r["status"] in ("pending", "sent", "failed")},
                "live": {"level": battery["soc"], "level_fresh": battery["fresh"], "plugged": self.limiter.plugged(), "charging": self.charging(),
                         "plan": read_plan(info), "holds": held}}

    async def _ready(self):
        try:
            await asyncio.wait_for(self.lock.acquire(), LOCK_WAIT)
            return True
        except asyncio.TimeoutError:
            return False

    # -- what a person asks for
    def _refused(self, reason, **more):
        return {"accepted": False, "reason": reason, **more, **self.snapshot()}

    def _checked(self, data):
        """Why this request cannot be taken: a newer version wrote the state, Companion is stopping, or the page is too old."""
        revision = data.get("revision")
        if type(revision) is not int:
            raise ValueError("Departure revision missing. Reload before saving.")
        return self.problem or ("busy" if self.stopped else "stale" if revision != self.state["revision"] else None)

    async def prepare(self, data, user, context):
        """Save a departure and send its temporary plan. An active one is replaced in place: the new departure takes over
        the remembered normal plan, so a temporary plan is never remembered as the normal one and the car is not sent the
        normal plan in between."""
        reason = self._checked(data) or (None if await self._ready() else "busy")
        if reason:
            return self._refused(reason)
        try:
            answer, send = await self._prepare(data, user)
        finally:
            self.lock.release()
        if answer["accepted"]:
            self._spawn(self._send_temporary(self.state, user, context) if send else self.tick())
        return answer

    async def _prepare(self, data, user):
        view = await self.calculate(data, user)
        for part, message in (("charge", NO_PLAN_PERMISSION), ("cabin", NO_CLIMATE_PERMISSION), ("seat", NO_SEAT_PERMISSION)):
            if view[part]["on"] and view[part]["reason"] == "permission":
                raise PermissionError(message)
        expected = number(data.get("departure"))
        if expected is not None and abs(expected - view["departure"]) >= 60:
            return self._refused("time_changed", view=view), False  # "7:30" is another day by now than the page showed
        if not view["ok"] or self._checked(data):
            return self._refused(view["reason"] or "stale", view=view), False
        now, info, charge, cabin, seat = self.clock(), self.plan_info(), view["charge"], view["cabin"], view["seat"]
        old = self.state["restore"]
        ours = old["ours"] if old["status"] in OPEN_RESTORE else []  # the car holds one of these, or one may still arrive
        new, send = blank_state(), False
        new.update(revision=self.state["revision"] + 1, id=uuid.uuid4().hex[:12], status="prepared", user_id=getattr(user, "id", None),
                   created=now, departure=view["departure"], time=view["time"])
        if charge["on"]:
            there = charge["why"] == "already_there"
            new["charge"].update({key: charge[key] for key in ("target", "stop_by", "action", "start", "ready", "short", "level", "level_at_departure")},
                                 on=True, basis=charge["estimate"]["basis"], progress="charged" if there else "waiting",
                                 plan_status="usual" if charge["action"] == "usual" else "none")
            if charge["action"] == "temporary":
                send = not (charge["plan"] in ours and holds(info, charge["plan"]))  # the very same temporary plan is in the car already
                new["charge"].update(plan=charge["plan"], plan_status="planned" if send else "confirmed", confirmed_at=None if send else now)
                new["restore"].update(status="armed", plan=charge["usual_plan"], ours=[*(plan for plan in ours if plan != charge["plan"]), charge["plan"]])
        if ours and new["restore"]["status"] == "none":  # this departure needs no temporary plan: the normal one goes back now
            new["restore"] = deepcopy(old)
            if old["status"] == "armed":
                new["restore"].update(status="pending", due=now, since=now)
        elif new["restore"]["status"] == "none":
            new["restore"]["tidy"] = deepcopy(old["tidy"])  # nothing is sent now, so what is left behind is still looked at
        if cabin["on"]:
            new["cabin"].update(on=True, status="planned", temperature=cabin["temperature"], start=cabin["start"],
                                seat=seat["level"] if seat["on"] else None)
        before, self.state, self._other_since = self.state, new, None
        try:
            await self.save()  # before the first command; without it nothing is sent
        except BaseException:
            self.state = before
            raise
        return {"accepted": True, "reason": None, "view": view, **self.snapshot()}, send

    async def cancel(self, data, user, context):
        reason = self._checked(data) or (None if self.active() else "not_active")
        if reason:
            return self._refused(reason)
        st = self.state
        self._require(user)
        st["revision"] += 1
        self._end(st, "cancelled", self.clock())
        self._release(st, self.clock())
        cabin, stop = st["cabin"], False
        if cabin["status"] == "planned":
            cabin["status"] = "cancelled"
        elif cabin["status"] in ("starting", "on"):
            stop = self._our_session(st)
            cabin["status"] = "cancelled"
        await self.save()
        if stop:
            await self.ctl.request_stop(source="departure", reason="manual", user=user, context=context)
        self._spawn(self.tick())
        return {"accepted": True, "reason": None, **self.snapshot()}

    async def restore(self, data, user, context):
        """Put the remembered plan back because a person asks for it, or with keep: true leave the car's plan as it is."""
        r = self.state["restore"]
        reason = self._checked(data) or (None if r["plan"] and r["status"] in ("pending", "sending", "sent", "failed") else "nothing_to_restore")
        if reason:
            return self._refused(reason)
        if type(data.get("keep", False)) is not bool:
            raise ValueError("Invalid departure settings")
        self._require_plan(user)
        if not await self._ready():
            return self._refused("busy")
        try:
            r = self.state["restore"]
            reason = self._checked(data) or (None if r["plan"] else "nothing_to_restore")  # it may have ended while waiting
            if reason:
                return self._refused(reason)
            self.state["revision"] += 1
            if data.get("keep"):
                self._settle(r, "skipped", "kept")
            else:
                r.update(status="pending", due=self.clock(), since=self.clock(), attempts=0, reason=None, raised=False)
            await self.save()
        finally:
            self.lock.release()
        if not data.get("keep"):
            self._spawn(self._restore_for(user, context))
        return {"accepted": True, "reason": None, **self.snapshot()}

    async def person_plan(self, save):
        """A person saves the charge plan by hand (card or Control Center). A command of ours that is running finishes
        first, so theirs is the last one the car gets; their plan then stays and the remembered one is forgotten."""
        async with self.lock:
            result = await save()
            st, tidy = self.state, self.state["restore"]["tidy"]
            st["restore"]["tidy"] = None  # their command also deletes the older plans
            if st["restore"]["status"] in OPEN_RESTORE or (self.active() and st["charge"]["on"]):
                self._hand_over(st)
                st["revision"] += 1
                await self.save()
            elif tidy:
                await self.save()
        return result

    def _require_plan(self, user):
        if plan_health.plan_access(self.runtime, user)["can_control"] is not True:
            raise PermissionError(NO_PLAN_PERMISSION)

    def _require(self, user):
        """Cancelling undoes the parts of this departure, so it needs the permission each of them needed."""
        if self.state["charge"]["on"]:
            self._require_plan(user)
        if self.state["cabin"]["on"] and not permitted(user, self.ctl.entity("climate.cabin_climate")):
            raise PermissionError(NO_CLIMATE_PERMISSION)

    # -- changes of the saved state (no command)
    @staticmethod
    def _end(st, status, now):
        st.update(status=status, ended=now)

    @staticmethod
    def _release(st, due):
        """The temporary plan is over: the remembered plan is due. Nothing to put back when no command was ever sent."""
        r = st["restore"]
        if r["status"] != "armed":
            return
        if st["charge"]["plan_status"] == "planned" and len(r["ours"]) == 1:
            r.update(blank_state()["restore"])
        else:
            r.update(status="pending", due=due, since=due)

    @staticmethod
    def _settle(r, status, reason=None):
        r.update(status=status, reason=reason, plan=None, ours=[], due=None)

    def _put_back(self, r):
        """The normal plan is in the car. Whether it is the only one is looked at later: see _tidy_step."""
        tidy = {"plan": r["plan"], "ours": r["ours"], "since": r["sent_at"]} if r["sent_at"] else None
        self._settle(r, "done")
        r["tidy"] = tidy

    def _hand_over(self, st):
        """A person's plan is in the car: it stays, and this departure no longer looks after the charge."""
        self._other_since = None
        if st["restore"]["status"] in OPEN_RESTORE:
            self._settle(st["restore"], "skipped", "changed_by_person")
        if st["ended"] is None and st["charge"]["on"]:
            st["charge"].update(plan_status="yours", progress="yours", reason="changed_by_person")

    def _settled(self, now):
        """True once the car has shown another plan for SETTLE seconds in a row: its list flickers after a command."""
        if self._other_since is None:
            self._other_since = now
        return now - self._other_since >= SETTLE

    @staticmethod
    def _derive(st):
        """The one status of an active departure, from its two parts."""
        c = st["charge"]
        if st["cabin"]["status"] in ("starting", "on"):
            return "cabin"
        if c["progress"] == "charging" or (c["progress"] == "charged" and c["reached_at"]):
            return "charging"
        return {"confirmed": "plan_confirmed", "sent": "plan_sent"}.get(c["plan_status"], "prepared")

    # -- commands
    async def _save_plan(self, plan, user, context):
        info = self.plan_info()
        if info is None:
            raise ValueError("This car has no charge plan")
        await asyncio.wait_for(plan_health.set_plan(self.hass, self.runtime, user, plan_request(plan, info["entities"], read_plan(info)), context), SEND_LIMIT)

    async def _send_temporary(self, st, user, context):
        async with self.lock:
            c = st["charge"]
            if self.stopped or st is not self.state or st["ended"] is not None or c["plan_status"] != "planned":
                return  # cancelled before anything was sent
            c.update(plan_status="sending", sent_at=self.clock())
            await self.save()  # before the command: after a restart it is watched, never sent again
            if st["ended"] is not None:  # cancelled while this was being saved
                c.update(plan_status="none", sent_at=None)
            else:
                try:
                    await self._save_plan(c["plan"], user, context)
                    c.update(plan_status="sent", sent_at=self.clock())
                except Exception as error:  # noqa: BLE001 - every refusal of the car or Home Assistant ends here
                    _LOGGER.warning("The departure plan of %s could not be sent: %s", self.runtime.vehicle, str(error)[:300] or type(error).__name__)
                    c.update(plan_status="failed", reason="send_failed", progress="off", sent_at=self.clock())
                    # The car may still have taken it: the restore step looks once the car has had time to answer.
                    st["restore"].update(status="pending", due=self.clock() + SETTLE, since=self.clock(), raised=True)
                    await self._charge_failed(st)
            await self.save()

    async def _charge_failed(self, st):
        """No temporary plan: say it once. The cabin part goes on; without one the departure has nothing left to do."""
        if st["ended"] is not None:
            return  # cancelled while it was being sent: nobody waits for this plan any more
        await self._tell("plan_failed", st["time"])
        if st["ended"] is None and not st["cabin"]["on"]:
            self._end(st, "failed", self.clock())

    async def _restore_for(self, user, context):
        async with self.lock:
            r = self.state["restore"]
            if self.stopped or r["status"] != "pending" or not r["plan"]:
                return
            info = self.plan_info()
            if holds(info, r["plan"]) is True and not any(holds(info, plan) for plan in r["ours"]):
                return  # it is there already: the restore step confirms it once nothing of ours can still arrive
            await self._restore_once(r, user, context)
            await self.save()

    async def _restore_once(self, r, user=COMPANION, context=None):
        before = {key: r[key] for key in ("status", "attempts", "sent_at")}
        r.update(status="sending", attempts=r["attempts"] + 1, sent_at=self.clock())
        await self.save()
        if user is COMPANION and not any(holds(self.plan_info(), plan) for plan in r["ours"]):
            r.update(before)  # the plan changed while this was being saved: the next step looks again
            return
        try:
            await self._save_plan(r["plan"], user, context)
            r.update(status="sent", sent_at=self.clock())
        except Exception as error:  # noqa: BLE001 - tried again later, a bounded number of times
            _LOGGER.warning("The normal charge plan of %s could not be put back (try %s): %s", self.runtime.vehicle, r["attempts"], str(error)[:300] or type(error).__name__)
            r.update(raised=True, sent_at=self.clock())
            await self._restore_retry(r)

    async def _restore_retry(self, r):
        if r["attempts"] > len(RESTORE_WAITS):
            await self._restore_failed(r, "gave_up")
        else:
            r.update(status="pending", due=self.clock() + RESTORE_WAITS[r["attempts"] - 1])

    async def _restore_failed(self, r, reason):
        """Stop trying and say what the normal plan was. It stays remembered, so a person can still put it back."""
        r.update(status="failed", reason=reason, due=None)
        plan = r["plan"]
        kind = "restore_off" if not plan["enabled"] else "restore_full" if plan["until_full"] else "restore_fixed"
        await self._tell(kind, plan["start"], plan["end"] or "", once=False)

    async def _tell(self, kind, *args, once=True):
        """One message, saved as sent before it goes out, so a restart cannot repeat it."""
        st = self.state
        if once:
            if kind in st["told"]:
                return
            st["told"].append(kind)
        await self.save()
        title, message, severity, icon = MESSAGES[kind]
        title, message = tr(self.hass, title), tr(self.hass, message)
        for index, value in enumerate(args):
            message = message.replace("{%d}" % index, str(value))
        rule = {"id": "departure", "name": "Departure", "severity": severity, "data": {"notification_icon": icon}}
        tag = notification_tag(self.runtime.vehicle, "departure_" + ("restore" if kind.startswith("restore") else kind))
        await tell(getattr(self.runtime, "notifications", None), rule, title, message, group="deepal_companion_departure", tag=tag, notifier=self.notifier)

    # -- the steps that are due (every 15 s)
    async def _tick_cb(self, _now=None):
        try:
            await self.tick()
        except Exception:  # noqa: BLE001 - a departure must never break the vehicle
            _LOGGER.exception("Departure step for %s failed", self.runtime.vehicle)

    async def tick(self):
        if self.stopped or self.problem or self.lock.locked() or not (
                self.active() or self.state["restore"]["status"] in OPEN_RESTORE or self.state["restore"]["tidy"]):
            return
        async with self.lock:
            st, before = self.state, deepcopy(self.state)
            now, info = self.clock(), self.plan_info()
            if self.active():
                if now >= st["departure"]:
                    self._finish(st, now)
                else:
                    await self._plan_step(st, info, now)
                    await self._charging_step(st, now)
                    await self._cabin_step(st, now)
            if st["ended"] is None:
                st["status"] = self._derive(st)
            if st["restore"]["status"] in OPEN_RESTORE:
                await self._restore_step(st, self.plan_info(), self.clock())
            elif st["restore"]["tidy"]:
                await self._tidy_step(st, self.plan_info(), self.clock())
            if st != before:
                await self.save()

    def _finish(self, st, now):
        c, b = st["charge"], st["cabin"]
        late = now - st["departure"] > EXPIRE_GRACE  # Home Assistant was off: nothing is prepared after the time
        if b["status"] == "planned":
            b.update(status="missed", reason="too_late")
        charged = c["on"] and c["plan_status"] != "failed"
        cabin = b["on"] and b["status"] not in ("failed", "missed")
        self._end(st, "expired" if late else "done" if charged or cabin else "failed", now)
        self._release(st, now if late else st["departure"] + RESTORE_DELAY)

    async def _plan_step(self, st, info, now):
        """Has the car taken the temporary plan, and does it still hold it?"""
        c, r = st["charge"], st["restore"]
        if c["plan_status"] == "failed" and c["reason"] == "interrupted" and "plan_failed" not in st["told"]:
            await self._charge_failed(st)
        if c["plan_status"] not in ("sent", "confirmed") or r["status"] != "armed":
            return
        waiting = c["plan_status"] == "sent"
        if waiting and reported(info, c["plan"], now - c["sent_at"]):
            c.update(plan_status="confirmed", confirmed_at=now, reason=None)
            return
        ours = [holds(info, plan) for plan in r["ours"]]
        other = not any(ours) and None not in ours and not (waiting and holds(info, r["plan"]))  # neither ours nor the one from before
        if not other:
            self._other_since = None
        if waiting and now - c["sent_at"] < CONFIRM_WAIT:
            return
        if other:
            if self._settled(now):
                _LOGGER.info("The charge plan of %s was changed by hand; the departure leaves it alone", self.runtime.vehicle)
                self._hand_over(st)
        elif waiting:
            c["reason"] = "unconfirmed"
            await self._tell("plan_unconfirmed", st["time"])

    async def _charging_step(self, st, now):
        c = st["charge"]
        if c["progress"] not in ("waiting", "charging"):
            return
        level = self.limiter.battery()["soc"]
        if level is not None and level >= c["target"]:
            c.update(progress="charged", reached_at=now)
            return
        if now < c["start"]:
            return
        charging, plugged = self.charging(), self.limiter.plugged()
        if charging:
            c["progress"] = "charging"
        elif c["progress"] == "charging" or st["told"]:
            return  # a pause of a charge that did start, or the person was told already
        elif plugged is False:
            if now >= max(c["start"], st["created"] + PLUG_WAIT):
                await self._tell("not_plugged", st["time"])
        elif charging is False and now >= max(c["start"], st["created"]) + CHARGE_WAIT:  # also when the plug sensor does not answer
            await self._tell("not_charging", st["time"])

    # -- the cabin (preconditioning does the work; here is only when, and when not)
    def _key(self, st):
        return "departure@" + str(st["id"])

    def _our_session(self, st):
        """The cabin session that is starting or running now is the one of this departure."""
        s = self.ctl.state
        return s.get("run_key") == self._key(st) and s["status"] not in STOP_PHASES and (s["status"] in START_PHASES or s.get("owner") == "companion")

    def _stopped_by_hand(self, since):
        return any(row.get("kind") == "stop_requested" and row.get("source") in ("manual", "notification") and row["time"] >= since for row in self.ctl.history)

    def _follow_cabin(self, st):
        b, s = st["cabin"], self.ctl.state
        if b["op_id"] is None:  # interrupted between the decision and the start: never replayed
            if s.get("run_key") != self._key(st):
                b.update(status="missed", reason="interrupted")
                return
            b["op_id"] = s.get("op_id")
        kinds = {row["kind"] for row in self.ctl.history if row.get("op_id") == b["op_id"]}
        if self._stopped_by_hand(b["start"]):
            b.update(status="stopped", reason="stopped_by_person")
        elif "start_confirmed" in kinds:
            b["status"] = "on"
        elif kinds & {"already_on", "start_blocked"}:
            b.update(status="skipped", reason="already_on" if "already_on" in kinds else "battery_low")
        elif kinds & {"start_failed", "start_unknown"}:
            b.update(status="failed", reason="start_failed" if "start_failed" in kinds else "not_confirmed")

    async def _cabin_step(self, st, now):
        b, ctl = st["cabin"], self.ctl
        if b["status"] in ("starting", "on"):
            self._follow_cabin(st)
            return
        if b["status"] != "planned" or now < b["start"]:
            return
        if now - b["start"] > START_GRACE:
            b.update(status="missed", reason="too_late")  # the same limit as a preconditioning schedule: never late
            return
        if not ctl.climate()["available"] and now - b["start"] < START_GRACE - 2 * INTERVAL:
            return  # just after a restart the car's entities are not there yet
        entity = ctl.entity("climate.cabin_climate")
        user = await action_user(self.hass, SimpleNamespace(user_id=st["user_id"]))
        reason = "stopped_by_person" if self._stopped_by_hand(max(now - STOP_WINDOW, st["created"])) else None if permitted(user, entity) else "permission"
        if reason:
            b.update(status="skipped", reason=reason)
            return
        from homeassistant.core import Context
        comfort = None
        if b["seat"] and ctl.comfort_options()["driver_seat"]["heat"] and all(permitted(user, seat) for seat in self._seat_entities(b["seat"])):
            comfort = {"driver_seat": "heat%d" % b["seat"]}
        b["status"] = "starting"
        await self.save()  # before the command: a restart never replays it
        if st["ended"] is not None or self.stopped:
            return
        context = Context(user_id=st["user_id"])  # the person who prepared it: their permission is read again before each command
        try:
            minutes = max(1, min(MAX_SESSION_MIN, math.ceil((st["departure"] - self.clock()) / 60)))
            result = await ctl.request_start(b["temperature"], minutes, source="departure", run_key=self._key(st), comfort=comfort, user=user, context=context)
        except (PermissionError, ValueError) as error:
            _LOGGER.warning("The cabin start of the departure of %s was refused: %s", self.runtime.vehicle, error)
            b.update(status="failed", reason="permission" if isinstance(error, PermissionError) else "start_failed")
            return
        if not result["accepted"]:  # already on, a session or a stop is running, or the battery guard: theirs or safer, left alone
            if b["status"] == "starting":
                b.update(status="skipped", reason=result["reason"])
        elif st["ended"] is not None:  # cancelled while it was being started
            await ctl.request_stop(source="departure", reason="manual", user=user, context=context)
        else:
            b["op_id"] = result["state"]["op_id"]

    # -- the normal plan goes back
    async def _restore_step(self, st, info, now):
        r = st["restore"]
        if r["status"] == "armed" or (r["status"] == "pending" and now < r["due"]):
            return
        ours = [holds(info, plan) for plan in r["ours"]]
        held, readable, usual = True in ours, None not in ours and bool(ours), holds(info, r["plan"])
        if held or not readable or usual:
            self._other_since = None
        last = max(r["sent_at"] or 0, r["since"] or 0)
        if r["status"] == "failed":  # nothing more is sent by itself; a plan put right by hand ends it
            if usual and not held:
                self._settle(r, "done")
            elif r["reason"] == "gave_up" and readable and not held and self._settled(now):
                self._hand_over(st)
        elif r["status"] == "sent":
            if reported(info, r["plan"], now - r["sent_at"]):
                self._put_back(r)
            elif now - r["sent_at"] < CONFIRM_WAIT:
                return
            elif held:
                await self._restore_retry(r)  # accepted, but the car still holds the temporary plan
            elif not readable:
                await self._unreadable(r, now)
            elif not usual and self._settled(now):
                await self._restore_failed(r, "differs")
        elif held:
            if now - self._asked(max(r["sent_at"] or 0, st["charge"]["sent_at"] or 0)) >= SETTLE:
                await self._restore_once(r)
        elif not readable:
            await self._unreadable(r, now)
        elif usual:
            if now - last >= (SETTLE if st["charge"]["confirmed_at"] else CONFIRM_WAIT):  # a command of ours may still be on its way
                self._put_back(r)
        elif self._settled(now):
            if r["raised"]:  # our own command failed half way (the car deletes the old plan first): the person decides
                await self._restore_failed(r, "differs")
            else:
                self._hand_over(st)

    @staticmethod
    def _older(info, tidy):
        """The plans of this departure the car still lists as on, behind the one it follows. Any other extra plan is not ours
        to remove: Health shows it."""
        known = {(plan["start"], plan["end"]) for plan in (*tidy["ours"], tidy["plan"])}
        return [p for p in ((info or {}).get("facts") or {}).get("older_active") or [] if (p["start"], p["end"] or None) in known]

    async def _tidy_step(self, st, info, now):
        """The car should keep one plan. The plan log deletes the older ones about two minutes after the last command, on a
        car where it can (see PlanLog._keep_one). Here is only the last word, after a regular update of the car's list."""
        r = st["restore"]
        t, usual = r["tidy"], holds(info, r["tidy"]["plan"])
        if usual is not False:
            self._other_since = None
        age = now - t["since"]
        if age < SETTLE:
            return
        if self._asked(t["since"]) or age > RESTORE_LIMIT or (usual is False and self._settled(now)):
            r["tidy"] = None  # somebody set a plan after ours, or the car does not say: nothing more is sent
        elif usual and info["plans"] and age >= CONFIRM_WAIT:
            r["tidy"] = None
            if self._older(info, t) and not self._logged("plan_left", t["since"]):
                await self._tell("restore_older" if t["plan"]["enabled"] else "restore_older_off")

    def _logged(self, event, since):
        """Whether the plan log wrote this event after our own command."""
        rows = getattr(getattr(self.runtime, "plan_log", None), "rows", None) or ()
        return any(row.get("event") == event and row["time"] >= since for row in rows)

    def _asked(self, since):
        """When somebody last changed the plan in Home Assistant after our own command (0 = nobody). The car's list needs a
        moment to show it, so the restore waits and then decides by what the car really holds."""
        rows = getattr(getattr(self.runtime, "plan_log", None), "rows", None) or ()
        return max((row["time"] for row in rows if row.get("event") == "service" and row["time"] > since + 1), default=0)

    async def _unreadable(self, r, now):
        if now - max(r["since"] or 0, r["sent_at"] or 0) > RESTORE_LIMIT:
            await self._restore_failed(r, "unreadable")


async def request(runtime, op, data, user, context):
    """The departure operations. preview and get only read; the others need the permission of what they command: control of
    the charge plan entities (as plan_set), of the climate entity (as precondition_start) and of the seat."""
    manager = getattr(runtime, "departure", None)
    if manager is None:
        raise ValueError("Companion is still starting. Try again in a moment.")
    if op == "departure_get":
        return manager.snapshot()
    if op == "departure_preview":
        return await manager.calculate(data, user)
    if op == "departure_prepare":
        return await manager.prepare(data, user, context)
    if op == "departure_cancel":
        return await manager.cancel(data, user, context)
    if op == "departure_restore":
        return await manager.restore(data, user, context)
    raise ValueError("Unknown Companion operation")

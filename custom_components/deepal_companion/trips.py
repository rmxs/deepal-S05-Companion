"""Trips: what the car drove, worked out from the readings the archive already holds.

Nothing about a trip is stored. Each read derives the trips of a period again from the odometer, the power status, the
battery level, the fuel source of the refuelling logic, the charges and the refuellings, so a correction in the archive is
always followed. Times are epoch seconds and distances kilometres; the frontend only formats them.

The rules, in one place:
- a trip is a run of odometer increases. A stop belongs to the trip when it is shorter than STOP, or shorter than STOP_ON
  while the car stays switched on (a traffic jam, waiting in the car). A charge or a refuelling always ends the trip;
- fewer than MIN_KM kilometres are not a trip;
- a trip belongs to the calendar day it started on, also when it ends after midnight;
- an odometer that runs backwards or jumps further than a car can drive is never counted as distance;
- what the car did not report stays None. `gap` marks a trip with a stretch nobody recorded;
- the archive keeps readings by entity id; those from before a rename are found through the names of the sensor (names.py).

The line on the map is separate and optional: while its switch is on, the positions the car's own tracker reports during a
drive are saved, thinned, for POSITION_DAYS, each with where it came from (the car or the phone in it). They are private: no
log line, error text, export, diagnostics or notification may carry one.
"""
from __future__ import annotations

import asyncio
from bisect import bisect_left, bisect_right
from collections import deque
from contextlib import closing
from datetime import datetime, time as clock, timedelta
import json
import logging
import math
from pathlib import Path
import sqlite3
import time

from .refuel import HOLE_LEVEL, PROVISIONAL_DROP, SUPPORT_TOLERANCE

STOP = 10 * 60         # seconds: a stop up to this long is part of the trip (owner decision, 2026-12-27; 5 minutes before)
STOP_ON = 20 * 60      # seconds: the same while the car stays switched on
CRAWL_KMH = 20.0       # between two readings the car is taken to have driven at least this fast; the rest of the time it stood
MIN_KM = 0.5           # shorter moves (parking, washing the car) are not trips
EDGE = 6 * 60          # seconds: switching on this long before the first metres, or off this long after the last, is the trip's own start or end
GAP = 7 * 60           # seconds without an odometer reading ...
GAP_KM = 1.0           # ... while the car drove more than this: a stretch without detail
START_GAP_KM = 10.0    # the first reading of a trip already this far on: its beginning was not recorded
FAST_KMH = 130.0       # the least time a first stretch takes: switched on later than that, the car was already under way
MAX_KMH = 250.0        # an odometer step faster than this is not driving
JUMP_KM = 2.0          # smaller steps are never a jump (two readings can arrive in the same second)
REFUEL_STOP = 90       # seconds the car must have stood for a refuelling to split a trip there
REFUEL_BEFORE, REFUEL_AFTER = 10 * 60, 2 * 60  # the fuel level often rises only once the car reports again
LEVEL_OLD = 5 * 60     # seconds before the end of a trip a last battery or fuel reading still counts for it
LATE = 2 * 60          # seconds: the last metres can be reported just after charging started
SETTLE = 60            # seconds the battery and fuel readings get to follow the last metres
PAD = 24 * 3600        # readings around a period that are read too, so a trip across its edge is seen whole
AVERAGE_KM, AVERAGE_POINTS = 5.0, 5        # an average from the battery level needs this much: one percent is a coarse step
AVERAGE_FUEL_KM, AVERAGE_LITRES = 10.0, 2.0  # and an average from the fuel level this much
KM_PER_MILE = 1.609344
FRESH = 15             # seconds a result that reaches the present is reused, so several open cards share one read
KEEP = 8               # periods kept in memory per vehicle
LAST_TRIP_DAYS = (1, 14, 90)  # how far back the latest trip is looked for, the nearest first

POSITION_DAYS = 90     # saved positions are removed after this many days
POSITION_FROM = ("car", "phone")  # what a saved position can come from; a line with both is "both"
POSITION_KEY = "trip_positions"  # kv: {"on": bool, "entity": the tracker the saved positions came from}
ACCURACY_M = 200.0     # a fix less certain than this is not a place
STALE = 7 * 60         # seconds: an older fix is not where the car is now
NULL_ISLAND = 0.001    # degrees: 0/0 is what a tracker without a fix sends
NEAR_M = 15.0          # metres: closer than this to the last fix is GPS wander
JUMP_M = 500.0         # metres: a farther place that MAX_KMH could not reach in time is an error
TURN_DEG = 10.0        # a change of direction worth a point
FAR_M = 1000.0         # the longest stretch without a point, however straight the road
OFF_GRACE = 30         # seconds: the last fix can arrive just after the car reports that it is off
FLUSH_POINTS = 20      # points kept in memory before they are written; the minute tick writes fewer
WAITING_POINTS = 2000  # most points kept in memory while the archive cannot be written
LINE_POINTS = 2000     # most points one line is sent with
EARTH_M = 6371000.0

_LOGGER = logging.getLogger(__name__)


def number(value):
    try:
        result = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return result if math.isfinite(result) else None


def kilometres(state, unit=""):
    """One odometer state in kilometres, or None when it is not a usable reading."""
    value = number(state)
    if value is None or value < 0:
        return None
    return value * KM_PER_MILE if str(unit or "").strip().lower() in ("mi", "mile", "miles") else value


def odometer_unit(unit):
    """"km" or "mi", or None for anything that is not a distance an odometer counts in."""
    text = str(unit or "").strip().lower()
    return "km" if text in ("km", "kilometer", "kilometers", "kilometre", "kilometres") else "mi" if text in ("mi", "mile", "miles") else None


def to_unit(value, unit, wanted):
    """A distance of one sensor in the unit the car counts in. Unchanged when it already is, or when one of the two is not known."""
    unit, wanted = odometer_unit(unit), odometer_unit(wanted)
    if value is None or not unit or not wanted or unit == wanted:
        return value
    return value / KM_PER_MILE if wanted == "mi" else value * KM_PER_MILE


def switched(state):
    """True or False for the power status, None when the car does not say."""
    text = str(state).strip().lower()
    return None if text in ("unavailable", "unknown", "none", "") else text == "on"


def percent(state, _unit=""):
    value = number(state)
    return value if value is not None and 0 <= value <= 100 else None


def without_holes(series):
    """A fuel series without readings near zero after a filled tank: the sensor drops out, the tank does not empty."""
    out, last = [], None
    for t, value in series:
        if value is not None and value < HOLE_LEVEL and last is not None and last - value > PROVISIONAL_DROP:
            continue
        out.append((t, value))
        last = value if value is not None else last
    return out


def _plausible(before, after):
    km, seconds = after[1] - before[1], after[0] - before[0]
    return 0 <= km and (km <= JUMP_KM or km <= MAX_KMH * seconds / 3600)


def moves(odometer):
    """[(since, to, km, silent, lost)] for every increase between two odometer readings, oldest first.

    `since` is when the car came to stand on the old kilometres: readings that repeat them say nothing new. `silent` is how
    many seconds before `to` the last reading came. A reading that no car could have reached from the last one waits for the
    next: when that one fits the old value again the odd reading was an error and is dropped. Otherwise the kilometres were
    driven since the car came to stand (the old value was only repeated), or, when that is impossible too, the odometer
    starts again from the new value and the difference is not distance. `lost` marks the first step after such a restart in
    the middle of a drive."""
    out, base, still, odd, lost = [], None, None, None, False
    for t, km in odometer:
        if km is None or (km == 0 and base is not None and base[1] > 0):
            continue  # not a reading; zero after a real value is a sensor that dropped out, however long it lasts
        here = (t, km)
        if base is None:
            base = still = here
            continue
        if not _plausible(base, here):
            if odd is None or not _plausible(odd, here):
                odd = here
                continue
            if _plausible(still, odd):
                out.append((still[0], odd[0], odd[1] - still[1], odd[0] - still[0], lost))
                lost = False
            else:
                lost = lost or odd[0] - base[0] <= GAP
            base = still = odd
        odd = None
        if km > base[1]:
            out.append((still[0], t, km - base[1], t - base[0], lost))
            lost = False
            still = here
        base = here
    return out


class Power:
    """The power status over time, for questions about one moment or one stretch."""

    def __init__(self, series):
        self.rows, last = [], None
        for t, on in series:
            if not self.rows or on != last:
                self.rows.append((t, on))
            last = on
        self.times = [t for t, _ in self.rows]

    def stayed_on(self, start, end):
        """True only when the car said it was on at the start and nothing else until the end."""
        index = bisect_right(self.times, start) - 1
        return index >= 0 and self.rows[index][1] is True and (index + 1 == len(self.rows) or self.rows[index + 1][0] >= end)

    def last_on(self, start, end):
        """When the car was last switched on in (start, end], or None."""
        for t, on in reversed(self.rows[bisect_right(self.times, start):bisect_right(self.times, end)]):
            if on:
                return t
        return None

    def first_off(self, start, end):
        """When the car was first switched off in [start, end), or None. Off reported with the last metres, up to SETTLE
        before them, counts from start."""
        index = bisect_right(self.times, start) - 1
        if index >= 0 and self.rows[index][1] is False and self.rows[index][0] >= start - SETTLE:
            return start
        for t, on in self.rows[index + 1:bisect_left(self.times, end)]:
            if on is False:
                return t
        return None


class Levels:
    """Battery or fuel readings over time; None is an unavailable reading."""

    def __init__(self, series):
        self.rows = list(series)
        self.times = [t for t, _ in self.rows]

    def before(self, t):
        """The level that held at t. When the car was not reporting: the first reading within LATE after it, else None."""
        index = bisect_right(self.times, t) - 1
        if index >= 0 and self.rows[index][1] is not None:
            return self.rows[index][1]
        for index in range(index + 1, len(self.rows)):
            when, value = self.rows[index]
            if when > t + LATE:
                break
            if value is not None:
                return value
        return None

    def after(self, t, start):
        """The level that held at t. When the car stopped reporting: its last reading of the LEVEL_OLD seconds before, since start."""
        index = bisect_right(self.times, t) - 1
        if index >= 0 and self.rows[index][1] is not None:
            return self.rows[index][1]
        for index in range(index - 1, -1, -1):
            when, value = self.rows[index]
            if when < max(start, t - LEVEL_OLD - SETTLE):
                break
            if value is not None:
                return value
        return None


def standing(before, step):
    """Seconds the car must have stood still between the last metres of one step and those of the next, crediting it with
    CRAWL_KMH for the distance."""
    return max(0.0, step[1] - before[1] - step[2] / CRAWL_KMH * 3600)


def _charged(before, step, charges, late):
    """True when a charge lies between two steps. The last metres reported just after its start still belong to the trip before."""
    for start, end in charges:
        if start < step[1] and end > before[1] and not start < step[1] <= start + late:
            return True
    return False


def group(steps, power, charges, spacing=0):
    """The steps of each trip, by the stop and charge rules."""
    out = []
    for step in steps:
        if out:
            before = out[-1][-1]
            stood = standing(before, step)
            joined = stood <= STOP + spacing or (stood <= STOP_ON + spacing and power.stayed_on(before[1], step[1]))
            if joined and (stood < SETTLE or not _charged(before, step, charges, LATE + spacing)):
                out[-1].append(step)
                continue
        out.append([step])
    return out


def split_refuels(groups, refuels):
    """Cut a trip at the longest stop close to each refuelling. A refuelling without a stop next to it cuts nothing."""
    out = []
    for steps in groups:
        cuts = set()
        for t in refuels:
            if not steps[0][0] < t <= steps[-1][1] + REFUEL_BEFORE:
                continue
            stops = [(standing(before, step), index) for index, (before, step) in enumerate(zip(steps, steps[1:]), 1)
                     if before[1] <= t + REFUEL_AFTER and step[1] >= t - REFUEL_BEFORE]
            if stops and max(stops)[0] >= REFUEL_STOP:
                cuts.add(max(stops)[1])
        first = 0
        for cut in sorted(cuts):
            out.append(steps[first:cut])
            first = cut
        out.append(steps[first:])
    return out


def _start(first, power):
    """(time, exact) of the start: switching on shortly before the first metres, else the first reading that shows movement.
    Not exact when the car had already driven a kilometre by then and was not on long enough to have been seen starting."""
    since, t, km = first[:3]
    on = power.last_on(since, t)
    if on is not None and t - on > EDGE + km / CRAWL_KMH * 3600:
        on = None  # switched on long before it moved: the wait is not part of the trip
    return (on if on is not None else t), km <= GAP_KM or (on is not None and t - on >= km / FAST_KMH * 3600)


def _hidden(step, spacing):
    return step[3] > GAP + spacing and step[2] > GAP_KM


def _round(value, digits):
    return None if value is None else round(value, digits)


def _averages(trip, capacity, has_fuel):
    """Average use: what the battery and the tank gave, each divided by all kilometres of the trip, as everywhere else. A figure
    that would mostly be the rounding of its own reading stays out, and so does everything while the petrol is unknown."""
    used, litres, km = trip["battery_used"], trip["fuel_used"], trip["km"]
    if trip["running"] or trip["gap"] or used is None or (has_fuel and litres is None):
        return
    if capacity and used >= AVERAGE_POINTS and km >= AVERAGE_KM:
        trip["kwh_per_100km"] = round(used / 100 * capacity / km * 100, 1)
    if has_fuel and litres >= AVERAGE_LITRES and km >= AVERAGE_FUEL_KM:
        trip["l_per_100km"] = round(litres / km * 100, 1)


def derive(odometer, power=(), battery=(), fuel=(), charges=(), refuels=(), now=None, spacing=0, capacity=None, has_fuel=False):
    """Every trip in the readings, oldest first.

    odometer: [(t, km or None)]; power: [(t, True, False or None)]; battery: [(t, % or None)]; fuel: [(t, litres or None)], all
    oldest first; charges: [(start, end)]; refuels: [t]. `now` is given when the readings reach the present, so the last trip can
    still be running. `spacing` is the data update rate in seconds: with 5 or 10 minutes the readings lie that far apart."""
    switch, levels, tank = Power(power), Levels(battery), Levels(without_holes(fuel))
    charges, refuels = sorted(charges), sorted(refuels)
    groups = split_refuels(group(moves(odometer), switch, charges, spacing), refuels)
    out = []
    for index, steps in enumerate(groups):
        first, last = steps[0], steps[-1]
        km = round(sum(step[2] for step in steps), 3)
        if km < MIN_KM:
            continue
        following = groups[index + 1][0][1] if index + 1 < len(groups) else math.inf
        start, exact = _start(first, switch)
        off = switch.first_off(last[1], min(following, last[1] + EDGE + 1))
        running = False
        if now is not None and following == math.inf and off is None and not any(begin <= now and end > last[1] for begin, end in charges):
            quiet = now - last[1]
            running = quiet <= GAP + spacing or (quiet <= STOP_ON + spacing and switch.stayed_on(last[1], now))
        end = None if running else off if off is not None else last[1]
        seen = exact if len(steps) == 1 else not _hidden(last, spacing)  # the last metres were recorded as they were driven
        end_exact = None if running else off is not None or seen
        settled = now if running else min(end + SETTLE, following - 1)
        level_start, level_end = levels.before(first[1] - 5), levels.after(settled, first[1])
        # A tank filled at the stop before can be reported together with the first metres: the trip then starts from that level.
        filled = max((t for t in refuels if first[1] - 5 < t <= min(first[1] + REFUEL_AFTER, settled)), default=first[1] - 5)
        litres_start, litres_end = (tank.before(filled), tank.after(settled, first[1])) if has_fuel else (None, None)
        burnt = None
        if litres_start is not None and litres_end is not None and not any(filled < t <= settled for t in refuels):
            burnt = litres_start - litres_end
            burnt = round(max(0.0, burnt), 2) if burnt >= -SUPPORT_TOLERANCE else None  # a larger rise is fuel nobody recorded
        duration = round(end - start) if exact and end_exact else None
        trip = {"id": str(int(first[1])), "start": round(start), "start_exact": exact, "end": None if end is None else round(end),
                "end_exact": end_exact, "running": running,
                "gap": bool(any(step[4] for step in steps) or first[2] > START_GAP_KM or any(_hidden(step, spacing) for step in steps[1:])),
                "km": round(km, 1), "duration": duration,
                "avg_speed_kmh": round(km / duration * 3600, 1) if duration and duration >= 60 else None,
                "battery_start": _round(level_start, 1), "battery_end": _round(level_end, 1),
                "battery_used": _round(level_start - level_end, 1) if level_start is not None and level_end is not None else None,
                "fuel_used": burnt, "kwh_per_100km": None, "l_per_100km": None}
        _averages(trip, capacity, has_fuel)
        out.append(trip)
    return out


def totals(trips):
    """Number of trips and kilometres. No trip is a real zero; the kilometres are those of the listed trips."""
    return {"trips": len(trips), "km": round(sum(trip["km"] for trip in trips), 1)}


def day_totals(trips, zone):
    """The totals per Home Assistant calendar day (YYYY-MM-DD), each trip on the day it started."""
    from .pricing import local_day
    days = {}
    for trip in trips:
        days.setdefault(local_day(trip["start"] * 1000, zone), []).append(trip)
    return {day: totals(rows) for day, rows in days.items() if day is not None}


# ---- positions -----------------------------------------------------------------------------------------------------

def distance(a, b):
    """Metres between two (t, lat, lon) points (the great-circle rule of Home Assistant's zones)."""
    lat1, lat2 = math.radians(a[1]), math.radians(b[1])
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(math.radians(b[2] - a[2]) / 2) ** 2
    return 2 * EARTH_M * math.asin(min(1.0, math.sqrt(h)))


def bearing(a, b):
    lat1, lat2, east = math.radians(a[1]), math.radians(b[1]), math.radians(b[2] - a[2])
    return math.degrees(math.atan2(math.sin(east) * math.cos(lat2),
                                   math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(east))) % 360


def _moment(value):
    """Epoch seconds of a time attribute (text or datetime with a time zone), or None."""
    try:
        parsed = value if isinstance(value, datetime) else datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed.timestamp() if parsed.tzinfo is not None else None
    except (AttributeError, TypeError, ValueError, OverflowError):
        return None


def place(state):
    """(lat, lon) a tracker state gives, or None: unavailable, restored after a restart, no or impossible coordinates, 0/0,
    not from GPS or too uncertain. Five decimals are about a metre."""
    if state is None or str(state.state).strip().lower() in ("unavailable", "unknown", "none", ""):
        return None
    given = state.attributes
    lat, lon = (None if isinstance(given.get(key), bool) else number(given.get(key)) for key in ("latitude", "longitude"))
    if given.get("restored") or lat is None or lon is None or not -90 <= lat <= 90 or not -180 <= lon <= 180:
        return None
    if (abs(lat) < NULL_ISLAND and abs(lon) < NULL_ISLAND) or str(given.get("source_type") or "gps").rsplit(".", 1)[-1].lower() != "gps":
        return None
    accuracy = number(given.get("gps_accuracy"))
    if accuracy is not None and accuracy > ACCURACY_M:
        return None
    return round(lat, 5), round(lon, 5)


def fix(state, now):
    """(t, lat, lon) of a tracker state, or None when it is not a place the car is at now (place(), or too old)."""
    where = place(state)
    if where is None:
        return None
    given = state.attributes
    seen = next((t for t in (_moment(given.get(key)) for key in ("last_seen", "last_reported", "gps_updated")) if t is not None), now)
    if now - seen > STALE:
        return None
    return round(min(seen, now), 1), *where


def position_from(state):
    """"car" or "phone": who gave the place of a tracker state. The tracker of phone_position.py says it; any other one the lines
    follow is the car's own."""
    given = state.attributes.get("position_from")
    return given if given in POSITION_FROM else "car"


class Line:
    """Thins the points of one drive as they arrive: a point is kept where the road turns, and at least every FAR_M."""

    def __init__(self):
        self.kept = self.last = self.odd = None
        self.seen = -math.inf

    def add(self, point):
        """The points to keep now that `point` is known; it is itself only kept once the next one shows it matters."""
        if point[0] <= self.seen:
            return []  # reported before, or late
        self.seen = point[0]
        return self._add(point)

    def _add(self, point):
        if self.last is None:
            self.kept = self.last = point
            return [point]
        if self._jump(self.last, point):
            if self.odd is None or self._jump(self.odd, point):
                self.odd = point  # one place the car cannot have reached: wait for the next to say which one is wrong
                return []
            start, self.kept, self.last, self.odd = self.odd, self.odd, self.odd, None
            return [start, *self._add(point)]
        self.odd = None
        if distance(self.last, point) < NEAR_M:
            return []
        out = []
        if self.last is not self.kept:
            turn = abs(bearing(self.kept, self.last) - bearing(self.last, point))
            if min(turn, 360 - turn) >= TURN_DEG or distance(self.kept, point) >= FAR_M:
                out, self.kept = [self.last], self.last
        self.last = point
        return out

    def finish(self):
        """The place the drive ended, when it is not kept yet."""
        return [self.last] if self.last is not self.kept else []

    @staticmethod
    def _jump(a, b):
        metres = distance(a, b)
        return metres > JUMP_M and metres > MAX_KMH / 3.6 * (b[0] - a[0])


class Positions:
    """Saves the positions of a drive while the switch is on, from the state changes Home Assistant already gets. It asks the
    car for nothing and reads only the tracker of the car itself, or the car's position that phone_position.py keeps when the
    owner set it up."""

    def __init__(self, runtime):
        self.runtime = runtime
        self.on, self.entity, self.source = False, "", ""  # source: the tracker the saved positions came from
        self._listen = self._timer = None
        self._followed = ()
        self._writing = asyncio.Lock()  # a delete never runs between a write and its retry
        self._reset()

    def _reset(self):
        self.moved = self.off = None        # when the odometer last rose, when the car was switched off
        self.odometer = None                # the last (time, kilometres)
        self.held = deque(maxlen=FLUSH_POINTS)  # fixes from just before the first metres: saved only if the car then drives
        self.line, self.waiting = Line(), []

    # ---- life cycle
    async def start(self):
        saved = await self.runtime.hub.db("position_switch", self.runtime.vehicle)
        self.on, self.source = saved["on"], saved["entity"]
        self.refresh()

    async def stop(self):
        self._unfollow()
        self.waiting += self.line.finish()
        await self.flush()

    def find(self):
        """The tracker the lines come from: the car's position from the phone when that is set up, else the car's own."""
        phone = getattr(self.runtime, "phone", None)
        return (phone.entity_id if phone is not None else "") or self.car_tracker()

    def car_tracker(self):
        """The tracker of the car's own device from the car's own integration; "" when there is none, or several and none is chosen."""
        from homeassistant.helpers import entity_registry as er
        from .const import DEEPAL_PLATFORM
        device = getattr(self.runtime, "_device_id", None)
        if not device:
            return ""
        found = [entry.entity_id for entry in er.async_entries_for_device(er.async_get(self.runtime.hass), device)
                 if entry.entity_id.startswith("device_tracker.") and getattr(entry, "platform", None) == DEEPAL_PLATFORM
                 and not getattr(entry, "disabled_by", None) and not getattr(entry, "hidden_by", None)]
        chosen = self.runtime.config.get("location_entity")  # the card's own choice counts when it is one of these
        return chosen if chosen in found else found[0] if len(found) == 1 else ""

    def refresh(self):
        """Follow the car's entities again; called whenever the entity mapping is rebuilt."""
        self.entity = self.find()
        wanted = (self.entity, self.runtime.entities.get("odo"), self.runtime.entities.get("pow")) if self.on and self.entity else ()
        if wanted == self._followed:
            return
        self._unfollow()
        self._followed = wanted
        if not wanted:
            return
        from homeassistant.core import callback
        from homeassistant.helpers.event import async_track_state_change_event, async_track_time_interval
        hass = self.runtime.hass
        for entity in wanted[1:]:
            self.handle(entity, hass.states.get(entity) if entity else None)  # where the car stands now, never a movement
        self._listen = async_track_state_change_event(hass, [entity for entity in wanted if entity],
                                                      callback(lambda event: self.handle(event.data.get("entity_id"), event.data.get("new_state"))))
        self._timer = async_track_time_interval(hass, self._tick, timedelta(minutes=1))

    def _unfollow(self):
        for cancel in (self._listen, self._timer):
            if cancel is not None:
                cancel()
        self._listen = self._timer = None
        self._followed = ()

    # ---- recording
    def driving(self, now):
        return self.moved is not None and now - self.moved <= GAP and (self.off is None or now - self.off <= OFF_GRACE)

    def handle(self, entity, state, now=None):
        if not self.on or not self._followed or state is None:
            return
        now, (tracker, odometer, power) = time.time() if now is None else now, self._followed
        if entity == tracker:
            point = fix(state, now)
            if point is not None:
                point = (*point, position_from(state))
                if self.driving(now):
                    self.waiting += self.line.add(point)
                else:
                    self.held.append(point)
        elif entity == odometer:
            km = kilometres(state.state, state.attributes.get("unit_of_measurement"))
            if km:  # an unavailable or zero reading says nothing about the car
                before, self.odometer = self.odometer, (now, km)
                if before is not None and km > before[1] and _plausible(before, self.odometer):
                    if self.off is not None and now - self.off > LATE and self.moved is not None and now - self.moved <= GAP:
                        self.off = None  # it keeps moving, whatever the power status says; one step alone is a late reading
                    self.moved = now
                    if self.driving(now):
                        for point in self.held:
                            if point[0] >= now - LATE:
                                self.waiting += self.line.add(point)
                        self.held.clear()
        elif entity == power and switched(state.state) is not None:
            self.off = None if switched(state.state) else now
        if len(self.waiting) >= FLUSH_POINTS:
            self.runtime.hass.async_create_task(self.flush())

    async def _tick(self, _now=None):
        if not self.driving(time.time()) and self.line.last is not None:
            self.waiting += self.line.finish()  # the drive is over: the next one starts a new line
            self.line = Line()
        await self.flush()

    async def flush(self):
        async with self._writing:
            await self._flush()

    async def _flush(self):
        points, self.waiting = self.waiting, []
        if not points or not self.on:
            return
        try:
            if self.source != self.entity and self.entity:
                await self._save_switch()
            await self.runtime.hub.db("add_positions", self.runtime.vehicle, points)
        except Exception as error:  # noqa: BLE001 - the drive goes on; the error's own text stays out of the log
            self.waiting = [*points, *self.waiting][-WAITING_POINTS:]
            _LOGGER.warning("Companion for %s could not save its trip lines yet (%s)", self.runtime.vehicle, type(error).__name__)

    # ---- the switch
    async def _save_switch(self):
        self.source = self.entity or self.source
        await self.runtime.hub.db("put", self.runtime.vehicle, POSITION_KEY, {"on": self.on, "entity": self.source})

    async def switch(self, on):
        if not isinstance(on, bool):
            raise ValueError("Saving positions must be on or off")
        self.entity = self.find()
        if on and not self.entity:
            raise ValueError("This car does not report its position")
        if on == self.on:
            return
        if not on:
            self.waiting += self.line.finish()
            await self.flush()  # what was driven until now was allowed; nothing after it is
        before, self.on = self.on, on
        try:
            await self._save_switch()
        except Exception:
            self.on = before
            raise
        self._reset()
        self.refresh()

    async def delete(self):
        """Remove every saved position of this car. The switch stays as it is; a drive in progress starts a new line."""
        async with self._writing:
            self.waiting, self.line = [], Line()
            self.held.clear()
            return await self.runtime.hub.db("delete_positions", self.runtime.vehicle)

    async def view(self, admin):
        entity = self.find()
        return {"on": self.on, "supported": bool(entity), "reports": bool(entity and place(self.runtime.hass.states.get(entity))),
                "saved": await self.runtime.hub.db("has_positions", self.runtime.vehicle), "retention_days": POSITION_DAYS, "can_edit": bool(admin)}

    def readable(self, user):
        """The rule of the card's map: a user sees the car's place only with read access to its tracker."""
        from homeassistant.auth.permissions.const import POLICY_READ
        entity = self.entity or self.source
        return bool(user.permissions.check_entity(entity, POLICY_READ)) if entity else bool(user.is_admin)


# ---- reading the archive -------------------------------------------------------------------------------------------

class TripStorage:
    """The archive reads behind the trips (Database mixin). Every method runs in the executor."""

    def trip_readings(self, vehicle, sources, start, end, db=None):
        """{role: [(t, state, unit)]} of a period, oldest first, each with the reading before it. `sources` is trip_sources().
        An hour that cannot be read counts as unavailable: a level from before it must not stand in for what happened in it."""
        out = {}
        with self._use(db) as conn:
            for role, names in sources.items():
                found = out[role] = []
                for entity, since, until in names:
                    if since >= end or until <= start:
                        continue
                    damaged = []
                    rows = self._history_rows(conn, vehicle, entity, max(start, since), min(end, until), apply_exclusions=False, damaged=damaged)
                    found += [(row["t"], row["state"], row["unit"]) for row in rows if row["t"] >= since]
                    found += [(max(hour, since), "unavailable", "") for hour in damaged]
                found.sort(key=lambda row: row[0])
        return out

    def trip_sources(self, vehicle, entities, db=None):
        """{role: entity_names()}: the names each reading was archived under, newest first."""
        with self._use(db) as conn:
            return {role: self.entity_names(vehicle, entity, db=conn) for role, entity in entities.items()}

    # ---- positions (table `positions`, schema version 4)
    def position_switch(self, vehicle):
        """{"on", "entity"}; off until an administrator turned it on. A value that cannot be read counts as off."""
        try:
            saved = self.get(vehicle, POSITION_KEY)
        except ValueError:
            saved = None
        saved = saved if isinstance(saved, dict) else {}
        return {"on": saved.get("on") is True, "entity": saved["entity"] if isinstance(saved.get("entity"), str) else ""}

    def add_positions(self, vehicle, points):
        """Save [(t, lat, lon, "car" or "phone")]. Checked against the switch in the same transaction, so nothing is written once
        it is off."""
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT value FROM kv WHERE vehicle=? AND key=?", (vehicle, POSITION_KEY)).fetchone()
            if row is None or json.loads(row["value"]).get("on") is not True:
                return 0
            return db.executemany("INSERT OR IGNORE INTO positions(vehicle,t,lat,lon,source) VALUES(?,?,?,?,?)",
                                  [(vehicle, t, lat, lon, source) for t, lat, lon, source in points]).rowcount

    def line(self, vehicle, start, end, db=None):
        """[[t, lat, lon]] of a period, oldest first."""
        with self._use(db) as conn:
            return [[row["t"], row["lat"], row["lon"]] for row in
                    conn.execute("SELECT t,lat,lon FROM positions WHERE vehicle=? AND t>=? AND t<=? ORDER BY t", (vehicle, start, end))]

    def lines_in(self, vehicle, spans, db=None):
        """{id: source} of the {id: (start, end)} spans that hold a line, so at least two points. The source is "car", "phone" or
        "both"; None for a line with points from before it was saved, because their source is not known."""
        with self._use(db) as conn:
            known = conn.execute("SELECT MIN(t) AS first,MAX(t) AS last FROM positions WHERE vehicle=?", (vehicle,)).fetchone()
            if known["first"] is None:
                return {}
            out = {}
            for ident, (start, end) in spans.items():
                if end < known["first"] or start > known["last"]:
                    continue
                row = conn.execute("SELECT COUNT(*) AS points,COUNT(source) AS told,MIN(source) AS low,MAX(source) AS high FROM positions "
                                   "WHERE vehicle=? AND t>=? AND t<=?", (vehicle, start, end)).fetchone()
                if row["points"] > 1:
                    out[ident] = None if row["told"] < row["points"] else row["low"] if row["low"] == row["high"] else "both"
            return out

    def has_positions(self, vehicle):
        with self.connect() as db:
            return db.execute("SELECT 1 FROM positions WHERE vehicle=? LIMIT 1", (vehicle,)).fetchone() is not None

    def purge_positions(self, vehicle, now=None):
        """Remove the positions older than POSITION_DAYS. It also runs while the switch is off."""
        return self.delete_positions(vehicle, (time.time() if now is None else now) - POSITION_DAYS * 86400)

    def delete_positions(self, vehicle, before=None):
        """Remove a vehicle's positions (all, or those older than `before`) and overwrite them in the file, and in the local
        backup copy beside it. Returns the count."""
        with self.connect() as db:
            db.execute("PRAGMA secure_delete=ON").fetchall()
            count = db.execute("DELETE FROM positions WHERE vehicle=? AND t<?", (vehicle, math.inf if before is None else before)).rowcount
        if count:
            with self.connect() as db:
                db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchall()  # the write-ahead log still held the old pages
        try:
            self._clean_backup(vehicle, math.inf if before is None else before)
        except sqlite3.Error:
            if before is None:
                raise  # the person asked for everything to go: say that a copy still holds it
            _LOGGER.warning("Old trip lines could not be removed from the local backup")
        return count

    def _clean_backup(self, vehicle, before):
        path = Path(self.path)
        copy = path.with_name(path.stem + ".backup" + path.suffix)
        if not copy.is_file():
            return
        with closing(sqlite3.connect(copy)) as db:
            if db.execute("SELECT 1 FROM sqlite_master WHERE name='positions'").fetchone():
                db.execute("PRAGMA secure_delete=ON").fetchall()
                with db:
                    db.execute("DELETE FROM positions WHERE vehicle=? AND t<?", (vehicle, before))
                db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchall()

    def forget_positions(self, vehicle):
        """The vehicle was removed from Home Assistant: its positions go and the switch returns to off. Everything else stays,
        so adding the vehicle again finds its charges and settings."""
        with self.connect() as db:
            db.execute("DELETE FROM kv WHERE vehicle=? AND key=?", (vehicle, POSITION_KEY))
        return self.delete_positions(vehicle)


def read_trips(store, vehicle, car, start, end, now):
    """The trips that start in [start, end), from one snapshot of the archive. `car` is Trips.car() with its "sources"."""
    since, until = start - PAD, min(end + PAD, now)
    rows = store.trip_readings(vehicle, car["sources"], since, until)
    charges = [(row["s"] / 1000, now if row.get("live") else row["e"] / 1000) for row in store.sessions(vehicle, since, until)]
    # A refuelling typed in by hand has the time its owner remembers, so only detected ones cut a trip.
    refuels = [row["t"] / 1000 for row in store.refuels(vehicle, since, until) if row.get("source") != "manual"] if car["has_fuel"] else []
    found = derive([(t, kilometres(state, unit)) for t, state, unit in rows["odo"]],
                   [(t, switched(state)) for t, state, _ in rows["pow"]],
                   [(t, percent(state)) for t, state, _ in rows["batt"]],
                   [(t, car["litres"](state, unit)) for t, state, unit in rows["fuel"]] if car["has_fuel"] else (),
                   charges, refuels, now=now if until == now else None, spacing=car["spacing"], capacity=car["capacity"], has_fuel=car["has_fuel"])
    return [trip for trip in found if start <= trip["start"] < end]


class Trips:
    """The trips of one vehicle. Reads never take the archive write lock and send nothing to the car."""

    def __init__(self, runtime):
        self.runtime = runtime
        self.positions = Positions(runtime)
        self._cache, self._lock = {}, asyncio.Lock()

    async def start(self):
        await self.positions.start()

    async def stop(self):
        await self.positions.stop()

    def refresh(self):
        self.positions.refresh()

    def car(self):
        """What the derivation has to know about the car: its entities, its fuel source and how often readings are saved."""
        from .const import update_floor
        runtime = self.runtime
        fuel = bool(runtime.has_fuel())
        _, _, entity, litres, _ = runtime._refuel_source()
        return {"entities": {**{role: runtime.entities.get(role) for role in ("odo", "pow", "batt")}, "fuel": entity if fuel else None},
                "has_fuel": fuel, "litres": litres, "capacity": runtime.capacity(), "spacing": update_floor(runtime)}

    def available(self):
        """False for a car without an odometer: then there is nothing to say about trips, not even zero."""
        entity = self.runtime.entities.get("odo")
        return bool(entity) and bool(self.runtime.known_entity(entity))

    async def period(self, start, end):
        """The trips that start in [start, end), oldest first. The rows are shared: a caller that adds to one copies it."""
        now, runtime = time.time(), self.runtime
        await runtime.names.ready()
        car = self.car()
        key = (start, end, runtime._summary_revision, runtime.signal_revision, car["spacing"], tuple(sorted(car["entities"].items(), key=str)), runtime.names.version,
               int(now // FRESH) if end + PAD >= now else None)
        async with self._lock:  # a second request for the same period waits and then finds the result
            if key not in self._cache:
                self._cache[key] = await runtime.hub.read_history(lambda snap: read_trips(
                    snap, runtime.vehicle, {**car, "sources": snap.trip_sources(runtime.vehicle, car["entities"])}, start, end, now))
                while len(self._cache) > KEEP:
                    del self._cache[next(iter(self._cache))]
            return self._cache[key]

    async def find(self, ident):
        """One trip by its id (the second of its first odometer reading), or None when the archive no longer gives it."""
        if not isinstance(ident, str) or not ident.isdigit() or len(ident) > 12:
            return None
        rows = await self.period(int(ident) - PAD, int(ident) + 1)
        return next((trip for trip in rows if trip["id"] == ident), None)

    @staticmethod
    def _span(trip):
        return trip["start"] - SETTLE, (time.time() if trip["end"] is None else trip["end"]) + SETTLE

    async def with_lines(self, rows, user):
        """The same trips, each told whether a line is saved for it and whose positions it holds (lines_in()). A user who may not
        see the car's place is told no."""
        found = {}
        if rows and self.positions.readable(user):
            spans = {trip["id"]: self._span(trip) for trip in rows}
            found = await self.runtime.hub.read_db(lambda snap: snap.lines_in(self.runtime.vehicle, spans))
        return [{**trip, "has_line": trip["id"] in found, "line_from": found.get(trip["id"])} for trip in rows]

    async def line(self, trip, user):
        """[[t, latitude, longitude]] of one trip, oldest first, or None without a saved line or without access to it."""
        if not self.positions.readable(user):
            return None
        if trip["running"]:
            await self.positions.flush()
        from .database import thin_rows
        points = await self.runtime.hub.read_db(lambda snap: snap.line(self.runtime.vehicle, *self._span(trip)))
        return thin_rows(points, LINE_POINTS) if len(points) > 1 else None

    async def today(self, zone):
        """The calendar day in `zone`: its trips, and the latest trip however long ago (up to 90 days)."""
        day = datetime.fromtimestamp(time.time(), zone).date()
        midnight = datetime.combine(day, clock.min, zone).timestamp()
        until, last, rows = datetime.combine(day + timedelta(days=1), clock.min, zone).timestamp(), None, []
        for days in LAST_TRIP_DAYS:
            found = await self.period(midnight - days * 86400, until)
            rows = [trip for trip in found if trip["start"] >= midnight]
            if found:
                last = found[-1]
                break
        return {"day": day.isoformat(), "rows": rows, "last": last}

"""Valet guard: one active session per vehicle, watched while the car is handed over.

The state is saved per vehicle (Home Assistant Store, version 1) and shared by every user and device. A session
ends only when a person presses "I got the car back". While it is active the car has two phases:

- waiting: handed over but not parked and locked yet. Distance, battery, reminder and timeline are counted, but
  no unlock or opening message is sent (otherwise the valet driving away would wake the owner).
- guarding: parked and locked. Unlock and opening messages are armed. Unlocking returns to waiting; locking while
  parked arms it again.

No command is ever sent to the car. Messages go through NotificationEngine.deliver() with a complete rule built
here; phones are the ones already chosen in the Alert Center (charger_limit.recipients). A failing phone is retried
with the existing waits, and a failure never stops the session. Quiet hours are deliberately not applied (see
QUIET_HOURS_KEEP_SOUND): the owner pressed the button for exactly this.

Times are epoch seconds; odometer values are kept in kilometres inside a session and shown in the car's own unit.
The pure decision helpers are at the top and can be tested without Home Assistant.
"""
from __future__ import annotations

import asyncio
from copy import deepcopy
from datetime import datetime, timedelta
import logging
import math
import time
import uuid

from .car_log import BAD, RETENTION, WINDOW_NUDGE
from .charger_limit import recipients
from .phone_text import tr
from .trips import _plausible, kilometres, number, odometer_unit, to_unit

_LOGGER = logging.getLogger(__name__)

STORE_VERSION = 1
REMIND_AFTER = 24 * 3600          # one reminder this long after the press, if the session is still active
PARKED_WAIT = 600                 # ten minutes without a change of power status or odometer while the power is not off
INCIDENT_WINDOW = 120             # seconds after the unlock message in which an opening belongs to the same incident
BATTERY_STEP = 5                  # one message for each full 5 percentage points below the reference
DISTANCE_LIMITS = (1, 2, 3, 5, 10)  # km
DEFAULT_SETTINGS = {"unlock": True, "openings": True, "distance": True, "distance_km": 3, "battery": False}
TICK = 30                         # seconds between the time-based checks (parked rule, reminder)
SAVE_DELAY = 30                   # seconds for a delayed save of frequent readings
CHANGED_MIN = 60                  # seconds between background UI refreshes for a shown value
HISTORY_CAP = 100
PARK_MATCH = 5                    # a plain lock this close to "parked and locked" is not shown twice
QUIET_HOURS_KEEP_SOUND = True     # owner decision: Valet messages keep their sound during quiet hours
DOOR_WINDOW = {"door_fl": "win_fl", "door_fr": "win_fr", "door_rl": "win_rl", "door_rr": "win_rr"}
WINDOW_DOOR = {v: k for k, v in DOOR_WINDOW.items()}
OPEN_ROLES = ("door_fl", "door_fr", "door_rl", "door_rr", "win_fl", "win_fr", "win_rl", "win_rr", "trunk", "hood")
OPEN_KINDS = {"door_open", "window_open", "trunk_open", "hood_open"}
OPENING_NAMES = {
    "door_fl": "Front left door", "door_fr": "Front right door", "door_rl": "Rear left door", "door_rr": "Rear right door",
    "win_fl": "Front left window", "win_fr": "Front right window", "win_rl": "Rear left window", "win_rr": "Rear right window",
    "trunk": "Trunk", "hood": "Bonnet",
}


# ---- pure: settings and records ----------------------------------------------------------------------------------
def default_settings():
    return dict(DEFAULT_SETTINGS)


def validate_settings(data):
    """The checked part of a settings request. Unknown keys and wrong types are refused."""
    if not isinstance(data, dict):
        raise ValueError("Expected Valet settings")
    out = {}
    for key, value in data.items():
        if key not in DEFAULT_SETTINGS:
            raise ValueError("Unknown Valet setting")
        if key == "distance_km":
            if type(value) is not int or value not in DISTANCE_LIMITS:
                raise ValueError("Choose a distance limit: 1, 2, 3, 5 or 10 km")
        elif type(value) is not bool:
            raise ValueError("Invalid Valet setting")
        out[key] = value
    return out


def _clean_settings(saved):
    out = default_settings()
    if isinstance(saved, dict):
        for key, value in saved.items():
            if key == "distance_km":
                if type(value) is int and value in DISTANCE_LIMITS:
                    out[key] = value
            elif key in out and type(value) is bool:
                out[key] = value
    return out


def blank_state():
    return {"version": STORE_VERSION, "settings": default_settings(), "revision": 0, "active": None, "history": []}


def build_timeline(rows, start, end, parked_at):
    """The summary timeline: handover first, parked-and-locked where guarding began, received last.

    Unlock and openings within 120 seconds are one row. Closings are left out. A plain lock is not repeated next
    to "parked and locked" for the same moment.
    """
    def role_of(title):
        for role, name in OPENING_NAMES.items():
            names = (name, "Hood") if role == "hood" else (name,)
            if any(title in (alias + " opened", alias + " closed") for alias in names):
                return role
        return None

    events = []
    for row in sorted((r for r in rows if isinstance(r, dict) and r.get("cat") == "security"), key=lambda r: r.get("time", 0)):
        kind, when = row.get("kind") or "", row.get("time")
        if not isinstance(when, (int, float)) or not kind:
            continue
        if kind.endswith("_closed"):
            continue
        if kind in OPEN_KINDS:
            events.append({"kind": kind, "role": role_of(row.get("title") or ""), "time": when})
        elif kind in ("unlocked", "locked", "left_unlocked"):
            events.append({"kind": kind, "time": when})
        else:
            events.append({"kind": kind, "time": when})
    joined, i = [], 0
    while i < len(events):
        ev = events[i]
        if ev["kind"] == "unlocked":
            roles, j = [], i + 1
            while (j < len(events) and events[j]["kind"] in OPEN_KINDS
                   and ev["time"] <= events[j]["time"] <= ev["time"] + INCIDENT_WINDOW):
                roles.append(events[j].get("role"))
                j += 1
            if roles:
                joined.append({"kind": "unlocked_open", "roles": roles, "time": ev["time"]})
                i = j
                continue
        joined.append(ev)
        i += 1
    if parked_at is not None:
        joined = [ev for ev in joined if not (ev["kind"] == "locked" and abs(ev["time"] - parked_at) <= PARK_MATCH)]
    out = [{"kind": "handover", "time": start}]
    if parked_at is not None and start <= parked_at <= max(end, start):
        out.append({"kind": "parked", "time": parked_at})
    out.extend(joined)
    out.append({"kind": "received", "time": end})
    out.sort(key=lambda ev: ev["time"])
    return out


def distance_update(active, now, km):
    """Apply one odometer reading (km) to a session's distance. A drop to 0, a reset or an implausible jump is not
    distance. Returns "baseline", "moved", "reset" or None."""
    if km is None:
        return None
    if active.get("odometer_start") is None:
        active.update(odometer_start=km, odometer_last=km, distance=0.0, distance_partial=True, odo_at=now, odo_odd=None)
        return "baseline"
    last_km, last_t = active.get("odometer_last"), active.get("odo_at") or active.get("start")
    if last_km is None:
        active.update(odometer_start=km, odometer_last=km, distance=0.0, distance_partial=True, odo_at=now, odo_odd=None)
        return "baseline"
    if km == 0 and last_km > 0:
        return None  # a sensor that drops out
    odd = active.get("odo_odd") if isinstance(active.get("odo_odd"), dict) else None
    if km < last_km:
        if km > 0 and odd is not None and km >= odd["km"] and _plausible((odd["t"], odd["km"]), (now, km)):
            base = odd["km"]
            delta = max(0.0, km - base)
            active.update(odometer_last=km, odo_at=now, odo_odd=None)
            if delta:
                active["distance"] = round((active.get("distance") or 0.0) + delta, 6)
                return "moved"
            return "reset"
        active["odo_odd"] = {"t": now, "km": km}
        return None
    if km == last_km:
        return None
    if not _plausible((last_t, last_km), (now, km)):
        if odd is not None and _plausible((odd["t"], odd["km"]), (now, km)):
            delta = max(0.0, km - odd["km"])
            active.update(odometer_last=km, odo_at=now, odo_odd=None)
            if delta:
                active["distance"] = round((active.get("distance") or 0.0) + delta, 6)
                return "moved"
            return "reset"
        active["odo_odd"] = {"t": now, "km": km}
        return None
    active["odo_odd"] = None
    active["distance"] = round((active.get("distance") or 0.0) + (km - last_km), 6)
    active.update(odometer_last=km, odo_at=now)
    return "moved"


def display_distance(km, unit):
    """A distance in km shown in the car's unit (km or mi)."""
    if km is None:
        return None
    wanted = odometer_unit(unit) or "km"
    return round(to_unit(km, "km", wanted), 3)


def distance_text(km, unit):
    wanted = odometer_unit(unit) or "km"
    value = to_unit(km, "km", wanted) if km is not None else None
    if value is None:
        return ""
    text = ("%.1f" % value).rstrip("0").rstrip(".")
    return text + " " + wanted


def level_text(value):
    return str(int(round(float(value))))


def is_parked(hass, entities, now, wait=PARKED_WAIT):
    """The car is parked: power off, or power on/unknown/not available and neither power nor odometer changed for
    the whole wait. The odometer must be valid; without both readings nothing is assumed."""
    def reading(role):
        state = hass.states.get(entities.get(role) or "")
        if state is None or str(getattr(state, "state", "")) in BAD:
            return None
        return state

    def age(state):
        changed = getattr(state, "last_changed", None)
        try:
            return now - changed.timestamp()
        except Exception:  # noqa: BLE001
            return None

    raw_power, power, odo = hass.states.get(entities.get("pow") or ""), reading("pow"), reading("odo")
    if power is not None and str(power.state) == "off":
        return True
    if odo is None:
        return False
    odo_age = age(odo)
    if odo_age is None or odo_age < wait:
        return False
    if raw_power is None:
        return True  # no power entity: the odometer alone shows it stood still
    power_age = age(raw_power)
    return power_age is not None and power_age >= wait


def _time_format(hass):
    locale = getattr(hass, "locale", None)
    value = locale.get("time_format") if isinstance(locale, dict) else getattr(locale, "time_format", None)
    if value is None:
        value = getattr(getattr(hass, "config", None), "time_format", None)
    return "12" if str(value) == "12" else "24"


def format_time(hass, ts):
    """A time of day in the Home Assistant time zone, language and 12/24-hour preference."""
    try:
        from .live_charging import local_time
        if _time_format(hass) == "12":
            text = local_time(ts, "%I:%M %p", hass)
            return text[1:] if text.startswith("0") else text
        return local_time(ts, "%H:%M", hass)
    except Exception:  # noqa: BLE001
        try:
            from zoneinfo import ZoneInfo
            zone = ZoneInfo(getattr(getattr(hass, "config", None), "time_zone", "UTC"))
        except Exception:  # noqa: BLE001
            zone = None
        return datetime.fromtimestamp(ts, zone).strftime("%H:%M")


def vehicle_name(runtime):
    entry = getattr(runtime, "entry", None)
    return getattr(runtime, "name", None) or (getattr(runtime, "config", None) or {}).get("name") or getattr(entry, "title", None) or "Deepal S05"


class Valet:
    """The one active Valet session of a vehicle."""

    def __init__(self, runtime, *, clock=time.time):
        self.runtime, self.hass = runtime, runtime.hass
        self.clock = clock
        self.state = blank_state()
        self.lock = asyncio.Lock()
        self.unsubs = []
        self.stopped = False
        self.ready = False
        self._store = None
        self._background = set()
        self._retries = {}
        self._heard = {}        # rule id -> phones that accepted the sound message of this incident
        self._gens = {}         # rule id -> newest payload; an old send never schedules a retry
        self._rule_locks = {}   # rule id -> one send at a time for the same tag
        self._pending_windows = {}
        self._door_times = {}
        self._last_signal = 0
        self._entities = None

    # ---- life cycle ---------------------------------------------------------------------------------------------
    async def start(self):
        from homeassistant.helpers.event import async_track_time_interval
        from homeassistant.helpers.storage import Store
        name = "".join(c if c.isalnum() else "_" for c in str(getattr(self.runtime, "vehicle", "")).lower())
        self._store = Store(self.hass, 1, "deepal_companion_valet_" + name)
        try:
            saved = await self._store.async_load()
        except Exception:  # noqa: BLE001 - a damaged state file must not stop the vehicle
            _LOGGER.warning("The saved Valet state could not be read; starting empty", exc_info=True)
            saved = None
        self.state = self._load(saved, self.clock())
        self._entities = dict(self._car_log_entities())
        self.ready = True
        self._reconcile(self.clock())
        self.unsubs.append(async_track_time_interval(self.hass, self._tick_cb, timedelta(seconds=TICK)))

    async def stop(self):
        self.stopped = True
        for unsub in self.unsubs:
            try:
                unsub()
            except Exception:  # noqa: BLE001
                pass
        self.unsubs.clear()
        self._cancel_timers()
        for task in list(self._background):
            task.cancel()
        self._background.clear()
        if self._store is not None:
            try:
                await self._store.async_save(deepcopy(self.state))
            except Exception:  # noqa: BLE001
                _LOGGER.warning("The Valet state of %s could not be saved", self.runtime.vehicle, exc_info=True)

    def refresh(self):
        """Called when the car log refreshes its entities (renamed or mapped again)."""
        entities = dict(self._car_log_entities())
        if entities == self._entities:
            return
        self._entities = entities
        if self.ready and not self.stopped:
            self._reconcile(self.clock())

    # ---- persistence --------------------------------------------------------------------------------------------
    def _load(self, saved, now):
        fresh = blank_state()
        if saved is None:
            return fresh
        if not isinstance(saved, dict) or saved.get("version") != STORE_VERSION:
            _LOGGER.warning("The saved Valet state is unknown or damaged; starting empty")
            return fresh
        try:
            out = blank_state()
            out["settings"] = _clean_settings(saved.get("settings"))
            if type(saved.get("revision")) is int:
                out["revision"] = saved["revision"]
            active = saved.get("active")
            if active is not None:
                active = self._normalize_active(active)
                out["active"] = active
            history = []
            cutoff = now - RETENTION
            for item in saved.get("history", []):
                if (not isinstance(item, dict) or not isinstance(item.get("id"), str)
                        or type(item.get("start")) not in (int, float) or type(item.get("end")) not in (int, float)):
                    _LOGGER.warning("One saved Valet history entry was damaged and skipped")
                    continue
                if item["end"] >= cutoff:
                    history.append(item)
            history.sort(key=lambda item: item.get("end", 0), reverse=True)
            out["history"] = history[:HISTORY_CAP]
            return out
        except Exception:  # noqa: BLE001
            _LOGGER.warning("The saved Valet state is damaged or unknown; starting empty", exc_info=True)
            return fresh

    @staticmethod
    def _normalize_active(raw):
        if not isinstance(raw, dict) or not isinstance(raw.get("id"), str) or not raw["id"]:
            raise ValueError("bad session")
        if type(raw.get("start")) not in (int, float) or raw.get("phase") not in ("waiting", "guarding"):
            raise ValueError("bad session")
        active = dict(raw)
        active["parked_at"] = active.get("parked_at") if type(active.get("parked_at")) in (int, float) else None
        active["odometer_start"] = active.get("odometer_start") if type(active.get("odometer_start")) in (int, float) else None
        active["odometer_last"] = active.get("odometer_last") if type(active.get("odometer_last")) in (int, float) else None
        active["distance"] = active.get("distance") if type(active.get("distance")) in (int, float) else None
        active["distance_partial"] = bool(active.get("distance_partial", active["odometer_start"] is None))
        for key in ("battery_start", "battery_reference", "battery_last"):
            active[key] = active.get(key) if type(active.get(key)) in (int, float) else None
        active["incident"] = active.get("incident") if type(active.get("incident")) is int and active["incident"] >= 0 else 0
        active["incidents"] = active.get("incidents") if type(active.get("incidents")) is int and active["incidents"] >= active["incident"] else active["incident"]
        sent = active.get("sent") if isinstance(active.get("sent"), dict) else {}
        active["sent"] = {"distance": bool(sent.get("distance")), "reminder": bool(sent.get("reminder"))}
        openings = active.get("openings") if isinstance(active.get("openings"), dict) else {}
        active["openings"] = {role: str(value) for role, value in openings.items() if role in OPEN_ROLES and str(value) in ("on", "off")}
        active["lock"] = active.get("lock") if active.get("lock") in ("on", "off") else None
        active["unit"] = odometer_unit(active.get("unit")) or "km"
        active["odo_at"] = active.get("odo_at") if type(active.get("odo_at")) in (int, float) else active["start"]
        odd = active.get("odo_odd")
        active["odo_odd"] = odd if isinstance(odd, dict) and type(odd.get("t")) in (int, float) and type(odd.get("km")) in (int, float) else None
        active["incident_at"] = active.get("incident_at") if type(active.get("incident_at")) in (int, float) else None
        active["incident_kind"] = active.get("incident_kind") if active.get("incident_kind") in ("unlock", "open", "late") else None
        active["incident_parts"] = [role for role in (active.get("incident_parts") or []) if role in OPEN_ROLES]
        active["incident_counted"] = bool(active.get("incident_counted", False))
        counted = active.get("counted") if isinstance(active.get("counted"), dict) else {}
        active["counted"] = {str(key): True for key, value in counted.items() if value}
        active["notifications"] = active.get("notifications") if type(active.get("notifications")) is int and active["notifications"] >= 0 else 0
        active["charging"] = active.get("charging") if isinstance(active.get("charging"), bool) else None
        event = active.get("last_event")
        active["last_event"] = event if isinstance(event, dict) and event.get("kind") and type(event.get("time")) in (int, float) else None
        return active

    def _data(self):
        return deepcopy(self.state)

    async def save(self):
        if self._store is None:
            return
        try:
            await self._store.async_save(self._data())
        except Exception:  # noqa: BLE001
            _LOGGER.warning("The Valet state of %s could not be saved", self.runtime.vehicle, exc_info=True)

    def _commit(self, immediate=False):
        if self._store is None:
            return
        if immediate:
            self._spawn(self.save())
        else:
            try:
                self._store.async_delay_save(self._data, SAVE_DELAY)
            except Exception:  # noqa: BLE001 - a delayed save is a convenience
                pass

    def _spawn(self, coro):
        create = getattr(self.hass, "async_create_task", None)
        try:
            task = create(coro) if create is not None else asyncio.ensure_future(coro)
        except Exception:  # noqa: BLE001
            try:
                coro.close()
            except Exception:  # noqa: BLE001
                pass
            _LOGGER.warning("Valet could not start a task for %s", self.runtime.vehicle, exc_info=True)
            return None
        if task is not None and hasattr(task, "add_done_callback"):
            self._background.add(task)
            task.add_done_callback(self._background.discard)
        return task

    def _prune_history(self, now):
        cutoff = now - RETENTION
        self.state["history"] = sorted(
            (item for item in self.state["history"] if item.get("end", 0) >= cutoff),
            key=lambda item: item.get("end", 0), reverse=True)[:HISTORY_CAP]

    # ---- readings -----------------------------------------------------------------------------------------------
    def _car_log_entities(self):
        log = getattr(self.runtime, "car_log", None)
        return getattr(log, "entities", {}) or {}

    def _live(self, role):
        entity = self._car_log_entities().get(role)
        state = self.hass.states.get(entity or "") if entity else None
        if state is None or str(getattr(state, "state", "")) in BAD:
            return None
        return str(state.state)

    def _charging_live(self):
        value = self._live("charging")
        return None if value is None else value == "on"

    def _battery_live(self):
        value = self._live("batt")
        return self._battery_value(value)

    @staticmethod
    def _battery_value(value):
        value = number(value)
        return value if value is not None and 0 <= value <= 100 else None

    def _odometer_from(self, value):
        entity = self._car_log_entities().get("odo")
        state = self.hass.states.get(entity or "") if entity else None
        unit = (getattr(state, "attributes", None) or {}).get("unit_of_measurement") if state is not None else ""
        km = kilometres(value, unit) if value is not None and str(value) not in BAD else None
        return km, (odometer_unit(unit) or "km")

    def _odometer_live(self):
        entity = self._car_log_entities().get("odo")
        state = self.hass.states.get(entity or "") if entity else None
        value = None if state is None or str(getattr(state, "state", "")) in BAD else state.state
        return self._odometer_from(value)

    def _parked(self, now):
        return is_parked(self.hass, self._car_log_entities(), now)

    def _last_signal_time(self):
        entity = self._car_log_entities().get("last_updated")
        state = self.hass.states.get(entity or "") if entity else None
        if state is None or str(getattr(state, "state", "")) in BAD:
            return None
        raw = str(state.state)
        try:
            if raw.endswith("Z"):
                raw = raw[:-1] + "+00:00"
            return datetime.fromisoformat(raw).timestamp()
        except Exception:  # noqa: BLE001
            return None

    def handle(self, role, value, previous, now, late=False):
        """One valid reading from the car log. Never raises: a failure here must never reach the log."""
        if not self.ready or self.stopped:
            return
        try:
            self._handle(role, value, previous, now, late)
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Valet reading %s failed for %s", role, self.runtime.vehicle, exc_info=True)

    def _handle(self, role, value, previous, now, late):
        active = self.state.get("active")
        if active is None:
            return
        if role == "last_updated":
            self._signal(now)
            return
        if role == "odo":
            km, unit = self._odometer_from(value)
            if km is not None:
                payload = self._odometer_reading(active, now, km, unit)
                self._commit(bool(payload))
                if payload:
                    self._send_payload(payload, active)
            return
        value = str(value)
        if role == "lock":
            self._lock_reading(active, value, previous, now, late)
        elif role in OPEN_ROLES:
            self._opening_reading(active, role, value, previous, now, late)
        elif role == "pow":
            if active.get("phase") == "waiting" and self._maybe_guard(active, now):
                self._commit(True)
                self._signal(now, force=True)
        elif role == "batt":
            if not self._charging_known(active):
                active["charging"] = self._charging_live()
            payload = self._battery_reading(active, now, self._battery_value(value))
            self._commit(bool(payload))
            if payload:
                self._send_payload(payload, active)
        elif role == "charging":
            active["charging"] = value == "on"
            self._commit(False)

    def _charging_known(self, active):
        return isinstance(active.get("charging"), bool)

    def _lock_reading(self, active, value, previous, now, late):
        if value not in ("on", "off"):
            return
        known = active.get("lock")
        if known is None:
            active["lock"] = value
            changed = value == "off" and self._maybe_guard(active, now)
            self._commit(True)
            if changed:
                self._signal(now, force=True)
            return
        if known == value:
            active["lock"] = value
            return
        if value == "on":
            self._unlock(active, now, late=late or previous is None)
        else:
            self._lock(active, now, late=late or previous is None)

    def _unlock(self, active, now, late=False):
        settings = self.state["settings"]
        phase = active.get("phase")
        payload = None
        if phase != "guarding":
            active["lock"] = "on"
            active["last_event"] = {"kind": "unlocked", "time": now}
            self._commit(False)
            self._signal(now)
            return
        # a new incident, with a new tag
        n = int(active.get("incidents", 0)) + 1
        active.update(incident=n, incidents=n, incident_at=None, incident_kind=None, incident_parts=[], incident_counted=False)
        active["phase"] = "waiting"
        active["lock"] = "on"
        active["last_event"] = {"kind": "unlocked", "time": now}
        self._cancel_windows()
        if late:
            active["incident_kind"] = "late"
            if settings.get("unlock"):
                active["incident_at"] = now
                slot = "access_%d" % n
                payload = self._payload("valet_access_%d" % n, slot, "Found unlocked when the connection returned, at {0}.",
                                        [self._hhmm(now)], "important", incident=n, count_slot=slot)
        elif settings.get("unlock"):
            active["incident_at"] = now
            active["incident_kind"] = "unlock"
            slot = "access_%d" % n
            payload = self._payload("valet_access_%d" % n, slot, "The car was unlocked at {0}.",
                                    [self._hhmm(now)], "important", incident=n, count_slot=slot)
        self._commit(True)
        self._signal(now, force=True)
        if payload:
            self._send_payload(payload, active)

    def _lock(self, active, now, late=False):
        active["lock"] = "off"
        active.update(incident=0, incident_at=None, incident_kind=None, incident_parts=[], incident_counted=False)
        active["last_event"] = {"kind": "locked", "time": now}
        changed = self._maybe_guard(active, now)
        self._commit(True)
        self._signal(now, force=changed)

    def _maybe_guard(self, active, now):
        if active.get("phase") == "waiting" and active.get("lock") == "off" and self._parked(now):
            active["phase"] = "guarding"
            if active.get("parked_at") is None:
                active["parked_at"] = now
            return True
        return False

    # ---- openings -----------------------------------------------------------------------------------------------
    def _opening_reading(self, active, role, value, previous, now, late):
        if value not in ("on", "off"):
            return
        late = late or previous is None
        stored = active.setdefault("openings", {}).get(role)
        if stored == value:
            return
        active["openings"][role] = value
        if stored is None:
            self._commit(False)  # the first reading of a role is only a baseline
            return
        if value == "off":
            if role in DOOR_WINDOW:
                self._door_moved(role, now)
            self._commit(False)
            return
        # an opening
        if role in WINDOW_DOOR:
            position = WINDOW_DOOR[role]
            door_at = self._door_times.get(position)
            if door_at is not None and abs(now - door_at) <= WINDOW_NUDGE:
                self._commit(False)  # the window moved with its door
                return
            if not late:
                self._schedule_window(role, now, late)
            self._commit(False)
            return
        if role in DOOR_WINDOW:
            self._door_moved(role, now)  # also drops a window that arrived just before it
        self._commit(False)
        if not late:
            self._open_event(active, role, now)

    def _door_moved(self, position, now):
        self._door_times[position] = now
        window = DOOR_WINDOW.get(position)
        pending = self._pending_windows.get(window) if window else None
        if pending and abs(pending["time"] - now) <= WINDOW_NUDGE:
            self._cancel_window(window)

    def _cancel_window(self, role):
        pending = self._pending_windows.pop(role, None)
        if pending:
            try:
                pending["cancel"]()
            except Exception:  # noqa: BLE001
                pass

    def _cancel_windows(self):
        for role in list(self._pending_windows):
            self._cancel_window(role)

    def _schedule_window(self, role, when, late):
        from homeassistant.core import callback
        from homeassistant.helpers.event import async_call_later
        self._cancel_window(role)
        token = object()
        pending = {"time": when, "late": late, "token": token}

        @callback
        def fire(_now=None):
            if self.stopped:
                return
            current = self._pending_windows.get(role)
            if not current or current.get("token") is not token:
                return
            self._pending_windows.pop(role, None)
            self._spawn(self._finish_window(role, when, late))

        try:
            cancel = async_call_later(self.hass, WINDOW_NUDGE, fire)
        except Exception:  # noqa: BLE001 - without a timer the window is simply not announced
            self._spawn(self._finish_window(role, when, late))
            return
        pending["cancel"] = cancel
        self._pending_windows[role] = pending

    async def _finish_window(self, role, when, late):
        if self.stopped or late:
            return
        position = WINDOW_DOOR.get(role)
        door_at = self._door_times.get(position)
        if door_at is not None and abs(door_at - when) <= WINDOW_NUDGE:
            return
        active = self.state.get("active")
        if active is not None:
            try:
                self._open_event(active, role, when)
            except Exception:  # noqa: BLE001
                _LOGGER.warning("Valet window reading failed for %s", self.runtime.vehicle, exc_info=True)

    def _open_event(self, active, role, when):
        settings = self.state["settings"]
        kind = ("door_open" if role in DOOR_WINDOW else "window_open" if role in WINDOW_DOOR
                else "trunk_open" if role == "trunk" else "hood_open")
        active["last_event"] = {"kind": kind, "role": role, "time": when}
        incident = int(active.get("incident", 0))
        payload = None
        if incident > 0:
            if not settings.get("openings"):
                self._commit(False)
                self._signal(when)
                return
            parts = active.setdefault("incident_parts", [])
            if active.get("incident_at") is not None and active["incident_at"] <= when <= active["incident_at"] + INCIDENT_WINDOW:
                if role not in parts:
                    parts.append(role)
                names = ", ".join(tr(self.hass, OPENING_NAMES[p]) for p in parts)
                kind = active.get("incident_kind")
                slot = "access_%d" % incident
                if kind in ("unlock", "late"):
                    text = self._tx("Unlocked at {0} and opened: {1}.", self._hhmm(active["incident_at"]), names)
                else:
                    text = self._tx("Opened at {0}: {1}.", self._hhmm(active["incident_at"]), names)
                payload = self._payload("valet_access_%d" % incident, slot, None, None, "important", incident=incident,
                                        silent=True, announce=False, update_activity=True, message=text, count_slot=slot)
            elif active.get("incident_at") is None:
                if role not in parts:
                    parts.append(role)
                names = ", ".join(tr(self.hass, OPENING_NAMES[p]) for p in parts)
                active["incident_at"] = when
                active["incident_kind"] = "open"
                slot = "access_%d" % incident
                payload = self._payload("valet_access_%d" % incident, slot, "Opened at {0}: {1}.",
                                        [self._hhmm(when), names], "important", incident=incident, count_slot=slot)
            else:
                # later than 120 seconds: timeline only
                self._commit(False)
                self._signal(when)
                return
        elif active.get("phase") == "guarding":
            if not settings.get("openings"):
                self._commit(False)
                self._signal(when)
                return
            n = int(active.get("incidents", 0)) + 1
            active.update(incident=n, incidents=n, incident_at=when, incident_kind="open", incident_parts=[role], incident_counted=False)
            names = tr(self.hass, OPENING_NAMES[role])
            slot = "access_%d" % n
            payload = self._payload("valet_access_%d" % n, slot, "Opened at {0}: {1}.", [self._hhmm(when), names],
                                    "important", incident=n, count_slot=slot)
        else:
            # while waiting for another reason: timeline only
            self._commit(False)
            self._signal(when)
            return
        self._commit(True)
        self._signal(when)
        if payload:
            self._send_payload(payload, active)

    # ---- odometer and battery readings --------------------------------------------------------------------------
    def _odometer_reading(self, active, now, km, unit):
        active["unit"] = active.get("unit") or unit or "km"
        status = distance_update(active, now, km)
        if status is None:
            return None
        return self._distance_payload(active, now)

    def _distance_payload(self, active, now):
        settings = self.state["settings"]
        sent = active.setdefault("sent", {})
        if not settings.get("distance") or sent.get("distance"):
            return None
        distance = active.get("distance")
        if distance is None:
            return None
        limit = settings.get("distance_km") or 3
        if distance <= limit:
            return None
        sent["distance"] = True
        unit = active.get("unit") or "km"
        return self._payload("valet_distance", "distance_msg", "It drove {0} since you handed it over. The limit is {1}.",
                             [distance_text(distance, unit), distance_text(float(limit), unit)], "important", count_slot="distance")

    def _battery_reading(self, active, now, value):
        if value is None:
            return None
        if active.get("battery_start") is None:
            active.update(battery_start=value, battery_reference=value, battery_last=value)
            return None
        active["battery_last"] = value
        reference, start = active.get("battery_reference"), active.get("battery_start")
        if active.get("charging") is True:
            if reference is None or value > reference:
                active["battery_reference"] = value
            return None
        if reference is None:
            active["battery_reference"] = value
            return None
        if value > reference:
            active["battery_reference"] = value
            return None
        if not self.state["settings"].get("battery") or value > reference - BATTERY_STEP:
            return None
        steps = int(math.floor((reference - value) / BATTERY_STEP))
        active["battery_reference"] = reference - steps * BATTERY_STEP
        active["battery_messages"] = int(active.get("battery_messages", 0)) + 1
        slot = "battery_%d" % active["battery_messages"]
        return self._payload("valet_battery", slot, "The battery dropped to {0}%. It was {1}% at handover.",
                             [level_text(value), level_text(start)], "info", count_slot=slot)

    # ---- messages -----------------------------------------------------------------------------------------------
    def _handle_name(self):
        return "Valet · " + vehicle_name(self.runtime)

    def _tx(self, key, *args):
        out = tr(self.hass, key)
        for index, value in enumerate(args):
            out = str(out).replace("{%d}" % index, str(value))
        return out

    def _hhmm(self, ts):
        return format_time(self.hass, ts)

    def _payload(self, rule_id, slot, text_key, args, severity, *, incident=None, silent=False, announce=True,
                 update_activity=False, message=None, count_slot=None):
        text = message if message is not None else self._tx(text_key, *(args or ()))
        return {"rule_id": rule_id, "slot": slot, "title": self._handle_name(), "message": text, "severity": severity,
                "incident": incident, "silent": silent, "announce": announce, "update_activity": update_activity,
                "count_slot": count_slot}

    def _rule_lock(self, rule_id):
        lock = self._rule_locks.get(rule_id)
        if lock is None:
            lock = asyncio.Lock()
            self._rule_locks[rule_id] = lock
        return lock

    def _send_payload(self, payload, active):
        rule_id = payload["rule_id"]
        session = active.get("id")
        gen = self._gens.get(rule_id, 0) + 1
        self._gens[rule_id] = gen
        payload = {**payload, "_gen": gen}
        update = bool(payload.get("silent"))
        previous = self._retries.get(rule_id)
        self._cancel_retry(rule_id)
        if update:
            # an update keeps the retry step of phones that did not get the sound message yet
            attempt = int(previous.get("attempt", 1)) if previous else 0
        else:
            self._heard.pop(rule_id, None)
            attempt = 0
        self._spawn(self._deliver_serial(payload, session, attempt=attempt, only=None))

    def _rule(self, rule_id, title, message, severity, devices):
        return {
            "id": rule_id, "name": title, "title": title, "message": message, "condition": "true", "enabled": True,
            "severity": severity, "devices": list(devices), "buttons": [], "url": "",
            "data": {"notification_icon": "mdi:key-variant"},
            "quiet": {"enabled": False, "from": "00:00", "to": "00:00", "mode": "silent"},
            "recipient_conditions": {}, "variables": {}, "checks": [],
            "delay": 0, "repeat": 0, "max_sends": 1, "cooldown": 0, "clear_on_resolve": False,
        }

    async def _deliver_serial(self, payload, session, attempt=0, only=None):
        """Send one message for one tag. Sends of the same tag run one at a time, oldest first, so an old text
        can never cover a newer one. A silent update goes out silently to the phones that already accepted the
        sound message of this incident, and with sound (new text) to the rest, which keep their retries."""
        rule_id = payload["rule_id"]
        try:
            async with self._rule_lock(rule_id):
                active = self.state.get("active")
                if self.stopped or active is None or active.get("id") != session:
                    return
                engine = getattr(self.runtime, "notifications", None)
                if engine is None:
                    return
                config = getattr(engine, "config", None) or {}
                if not config.get("enabled", True):
                    return
                devices = recipients(config)
                if not devices:
                    return
                targets = devices if only is None else [device for device in devices if device in only]
                if not targets:
                    return
                update = bool(payload.get("silent"))
                if update:
                    heard = self._heard.get(rule_id, set())
                    groups = [(True, [device for device in targets if device in heard]),
                              (False, [device for device in targets if device not in heard])]
                else:
                    groups = [(False, targets)]
                outcomes_all = []
                for quiet, group in groups:
                    if not group:
                        continue
                    active = self.state.get("active")
                    if self.stopped or active is None or active.get("id") != session:
                        return
                    rule = self._rule(rule_id, payload["title"], payload["message"], payload["severity"], devices)
                    preview = {"title": payload["title"], "message": payload["message"]}
                    announce = bool(payload.get("announce", True)) and attempt == 0
                    silent_arg = True if (update and quiet) else (False if update else bool(payload.get("silent", False)))
                    try:
                        outcomes = await engine.deliver(rule, preview, "", silent=silent_arg,
                                                        only=(group if (update or only is not None) else None),
                                                        announce=announce)
                    except Exception:  # noqa: BLE001 - a failed send never stops the session
                        _LOGGER.warning("Valet message %s could not be sent for %s", rule_id, self.runtime.vehicle, exc_info=True)
                        outcomes = [{"service": device, "status": "error"} for device in group]
                    if not isinstance(outcomes, list):
                        outcomes = []
                    outcomes_all.extend(outcomes)
                    active = self.state.get("active")
                    alive = active is not None and active.get("id") == session and not self.stopped
                    if alive and not silent_arg:
                        heard_set = self._heard.setdefault(rule_id, set())
                        for row in outcomes:
                            if row.get("status") == "accepted":
                                name = row.get("service") or row.get("device")
                                if name:
                                    heard_set.add(name)
                active = self.state.get("active")
                alive = active is not None and active.get("id") == session and not self.stopped
                accepted = [row for row in outcomes_all if row.get("status") == "accepted"]
                failed = []
                for row in outcomes_all:
                    if row.get("status") == "error":
                        name = row.get("service") or row.get("device")
                        if name and name not in failed:
                            failed.append(name)
                if accepted and alive:
                    if payload.get("count_slot"):
                        self._mark_counted(session, payload["count_slot"])
                    if payload.get("update_activity"):
                        await self._update_activity(rule_id, payload["title"], payload["message"])
                if failed and alive and self._gens.get(rule_id) == payload.get("_gen"):
                    from .notifications import RETRY_WAITS
                    if attempt < len(RETRY_WAITS):
                        info = {**payload, "session": session, "only": failed, "attempt": attempt + 1}
                        self._schedule_retry(rule_id, info, RETRY_WAITS[attempt])
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Valet message handling failed for %s", self.runtime.vehicle, exc_info=True)

    def _mark_counted(self, session, slot):
        active = self.state.get("active")
        if active is None or active.get("id") != session or not slot:
            return
        counted = active.setdefault("counted", {})
        if counted.get(slot):
            return
        counted[slot] = True
        active["notifications"] = int(active.get("notifications", 0)) + 1
        self._commit(True)

    async def _update_activity(self, rule_id, title, message):
        engine = getattr(self.runtime, "notifications", None)
        history = getattr(engine, "history", None) if engine is not None else None
        if not isinstance(history, list):
            return
        for item in history:
            if isinstance(item, dict) and item.get("rule_id") == rule_id:
                item["title"], item["message"] = title, message
                persist = getattr(engine, "persist", None)
                if callable(persist):
                    try:
                        await persist()
                    except Exception:  # noqa: BLE001
                        pass
                break

    def _schedule_retry(self, rule_id, info, delay):
        from homeassistant.core import callback
        from homeassistant.helpers.event import async_call_later
        self._cancel_retry(rule_id)
        token = object()

        @callback
        def fire(_now=None):
            if self.stopped:
                return
            current = self._retries.get(rule_id)
            if not current or current.get("token") is not token:
                return
            self._retries.pop(rule_id, None)
            self._spawn(self._run_retry(current))

        try:
            cancel = async_call_later(self.hass, delay, fire)
        except Exception:  # noqa: BLE001
            return
        self._retries[rule_id] = {**info, "token": token, "cancel": cancel}

    async def _run_retry(self, info):
        active = self.state.get("active")
        if self.stopped or active is None or active.get("id") != info["session"]:
            return
        await self._deliver_serial(info, info["session"], attempt=info["attempt"], only=info["only"])

    def _cancel_retry(self, rule_id):
        info = self._retries.pop(rule_id, None)
        if info:
            try:
                info["cancel"]()
            except Exception:  # noqa: BLE001
                pass

    def _cancel_timers(self):
        for rule_id in list(self._retries):
            self._cancel_retry(rule_id)
        self._cancel_windows()
        self._door_times.clear()
        self._heard.clear()

    def _signal(self, now, force=False):
        if not force and now - self._last_signal < CHANGED_MIN:
            return
        self._last_signal = now
        hub = getattr(self.runtime, "hub", None)
        changed = getattr(hub, "changed", None)
        if callable(changed):
            try:
                changed(self.runtime.vehicle)
            except Exception:  # noqa: BLE001
                pass

    # ---- time-based checks --------------------------------------------------------------------------------------
    async def _tick_cb(self, _now=None):
        try:
            await self.tick()
        except Exception:  # noqa: BLE001 - Valet must never break the vehicle
            _LOGGER.warning("Valet step failed for %s", self.runtime.vehicle, exc_info=True)

    async def tick(self, now=None):
        if self.stopped:
            return
        now = self.clock() if now is None else now
        active = self.state.get("active")
        if active is None:
            return
        if self._maybe_guard(active, now):
            await self.save()
            self._signal(now, force=True)
        sent = active.setdefault("sent", {})
        if not sent.get("reminder") and now - active.get("start", now) >= REMIND_AFTER:
            sent["reminder"] = True
            payload = self._payload("valet_reminder", "reminder",
                                    'Valet has been active for 24 hours. If you have the car back, tap "I got the car back".',
                                    [], "info", count_slot="reminder")
            await self.save()
            self._send_payload(payload, active)

    # ---- start, end and snapshot --------------------------------------------------------------------------------
    def _new_active(self, now, user=None):
        lock = self._live("lock")
        openings = {}
        for role in OPEN_ROLES:
            value = self._live(role)
            if value in ("on", "off"):
                openings[role] = value
        km, unit = self._odometer_live()
        battery = self._battery_live()
        active = {
            "id": uuid.uuid4().hex[:12], "start": now, "phase": "waiting", "parked_at": None,
            "odometer_start": km, "odometer_last": km, "distance": 0.0 if km is not None else None,
            "distance_partial": km is None, "odo_at": now if km is not None else None, "odo_odd": None,
            "battery_start": battery, "battery_reference": battery, "battery_last": battery,
            "unit": unit or "km", "incident": 0, "incidents": 0, "incident_at": None, "incident_kind": None,
            "incident_parts": [], "incident_counted": False, "sent": {"distance": False, "reminder": False},
            "openings": openings, "lock": lock, "counted": {}, "notifications": 0,
            "charging": self._charging_live(), "last_event": None, "user_id": getattr(user, "id", None),
        }
        if lock == "off" and self._parked(now):
            active["phase"] = "guarding"
            active["parked_at"] = now
        return active

    def _reconcile(self, now):
        """After a start or a rename: apply live values as the baseline. Only a real change from the saved
        locked to unlocked while guarding is announced, once, late."""
        active = self.state.get("active")
        if active is None:
            return
        changed = False
        lock = self._live("lock")
        if lock in ("on", "off"):
            known = active.get("lock")
            if known is None:
                active["lock"] = lock
                changed = True
                if lock == "off" and self._maybe_guard(active, now):
                    self._signal(now, force=True)
            elif known != lock:
                if known == "off" and lock == "on":
                    if active.get("phase") == "guarding":
                        self._unlock(active, now, late=True)
                    else:
                        active["lock"] = "on"
                        active["last_event"] = {"kind": "unlocked", "time": now}
                        changed = True
                else:
                    self._lock(active, now, late=False)
                changed = False  # _unlock/_lock committed
        openings = active.setdefault("openings", {})
        for role in OPEN_ROLES:
            value = self._live(role)
            if value not in ("on", "off"):
                continue
            stored = openings.get(role)
            if stored != value:
                openings[role] = value
                changed = True
                if role in DOOR_WINDOW or role in WINDOW_DOOR:
                    position = WINDOW_DOOR.get(role) if role in WINDOW_DOOR else role
                    self._door_times[position] = now
        km, unit = self._odometer_live()
        if km is not None:
            payload = self._odometer_reading(active, now, km, unit)
            if payload:
                self._commit(True)
                self._send_payload(payload, active)
                changed = False
        charging = self._charging_live()
        if isinstance(charging, bool):
            active["charging"] = charging
        battery = self._battery_live()
        if battery is not None:
            payload = self._battery_reading(active, now, battery)
            if payload:
                self._commit(True)
                self._send_payload(payload, active)
                changed = False
        if changed:
            self._commit(False)

    async def begin(self, user=None, context=None):
        async with self.lock:
            if self.stopped:
                return {"accepted": False, "reason": "busy", **self.snapshot()}
            if self.state.get("active") is not None:
                return {"accepted": False, "reason": "already_active", **self.snapshot()}
            now = self.clock()
            self.state["active"] = self._new_active(now, user)
            self.state["revision"] += 1
            await self.save()
        return {"accepted": True, "reason": None, **self.snapshot()}

    def _record(self, active, now):
        unit = active.get("unit") or "km"
        return {
            "id": active["id"], "start": active["start"], "end": now, "parked_at": active.get("parked_at"),
            "odometer_start": display_distance(active.get("odometer_start"), unit),
            "odometer_end": display_distance(active.get("odometer_last"), unit),
            "distance": display_distance(active.get("distance"), unit), "unit": unit,
            "distance_partial": bool(active.get("distance_partial")),
            "battery_start": active.get("battery_start"), "battery_end": active.get("battery_last"),
            "openings": None, "notifications": int(active.get("notifications", 0)),
            "incidents": int(active.get("incidents", 0)),
        }

    async def _window_data(self, record):
        start, end = record["start"], record["end"]
        synthetic = build_timeline([], start, max(end, start), record.get("parked_at"))
        log = getattr(self.runtime, "car_log", None)
        if log is None:
            return None, synthetic
        try:
            from .car_log import view as car_log_view
            last = max(start, end) + 0.001
            data = await car_log_view(self.runtime, {"start": start, "end": last, "limit": 500})
        except Exception:  # noqa: BLE001 - the summary still works without the log rows
            _LOGGER.warning("The car log rows for a Valet summary could not be read", exc_info=True)
            return None, synthetic
        if not data.get("ready"):
            return None, synthetic
        rows = [row for row in data.get("rows", []) if row.get("cat") == "security" and start <= row["time"] <= end]
        openings = sum(1 for row in rows if row.get("kind") in OPEN_KINDS)
        return openings, build_timeline(rows, start, max(end, start), record.get("parked_at"))

    async def _summary(self, record):
        openings, timeline = await self._window_data(record)
        out = deepcopy(record)
        if openings is not None:
            out["openings"] = openings
        elif "openings" not in out:
            out["openings"] = None
        out["timeline"] = timeline
        out["duration"] = max(0.0, float(record.get("end", 0)) - float(record.get("start", 0)))
        return out

    async def finish(self, ident, user=None, context=None):
        if not isinstance(ident, str) or not ident:
            raise ValueError("Choose a Valet session")
        async with self.lock:
            active = self.state.get("active")
            if active is None:
                return {"accepted": False, "reason": "not_active", **self.snapshot()}
            if active.get("id") != ident:
                return {"accepted": False, "reason": "wrong_session", **self.snapshot()}
            now = self.clock()
            record = self._record(active, now)
            openings, timeline = await self._window_data(record)
            if openings is not None:
                record["openings"] = openings
            self._cancel_timers()
            self.state["active"] = None
            self.state["revision"] += 1
            self.state["history"].insert(0, record)
            self._prune_history(now)
            await self.save()
            summary = deepcopy(record)
            summary["timeline"] = timeline
            summary["duration"] = max(0.0, float(record.get("end", 0)) - float(record.get("start", 0)))
        return {"accepted": True, "reason": None, "summary": summary, **self.snapshot()}

    async def report(self, ident):
        if not isinstance(ident, str) or not ident:
            raise ValueError("Choose a Valet session")
        record = next((item for item in self.state.get("history", []) if item.get("id") == ident), None)
        if record is None:
            raise ValueError("This Valet session was not found")
        return await self._summary(record)

    async def car_log_sessions(self, start, end, now, rows=None):
        """Finished and active sessions that overlap [start, end), with their timeline from the log rows already read
        by car_log.view(). The stored history is never changed; the timeline is built on the fly, never saved."""
        def security_between(a, b):
            return [row for row in (rows or []) if isinstance(row, dict) and row.get("cat") == "security"
                    and a <= (row.get("time") or 0) <= b]
        items = []
        active = self.state.get("active")
        if active is not None:
            record = self._record(active, now)
            record["end"] = None
            record["active"] = True
            items.append(record)
        for saved in self.state.get("history", []):
            if isinstance(saved, dict):
                record = deepcopy(saved)
                record["active"] = False
                items.append(record)
        out = []
        for record in items:
            session_start, session_end = record.get("start"), record.get("end")
            if type(session_start) not in (int, float):
                continue
            finish = now if record.get("active") else session_end
            if type(finish) not in (int, float) or session_start >= end or finish <= start:
                continue
            sec = security_between(session_start, finish)
            if rows is not None:
                record["openings"] = sum(1 for row in sec if row.get("kind") in OPEN_KINDS)
            timeline = build_timeline(sec, session_start, max(finish, session_start), record.get("parked_at"))
            if record.get("active"):
                timeline = [event for event in timeline if event.get("kind") != "received"]
            record["timeline"] = timeline
            record["duration"] = max(0.0, float(finish) - float(session_start))
            out.append(record)
        out.sort(key=lambda item: item.get("start", 0))
        return out

    async def change_settings(self, data, user=None, context=None):
        changes = validate_settings(data)
        async with self.lock:
            old = deepcopy(self.state["settings"])
            self.state["settings"].update(changes)
            active = self.state.get("active")
            if self.state["settings"] != old:
                self.state["revision"] += 1
                if (old.get("battery") is not True and self.state["settings"].get("battery") is True and active is not None
                        and active.get("battery_last") is not None):
                    active["battery_reference"] = active["battery_last"]
                await self.save()
            if active is not None:
                payload = self._distance_payload(active, self.clock())
                if payload:
                    await self.save()
                else:
                    payload = None
            else:
                payload = None
        if payload:
            self._send_payload(payload, active)
        return {"accepted": True, "reason": None, **self.snapshot()}

    def _active_view(self, active, now):
        unit = active.get("unit") or "km"
        distance = display_distance(active.get("distance"), unit) if active.get("distance") is not None else None
        return {
            "id": active["id"], "start": active["start"], "phase": active["phase"],
            "parked_at": active.get("parked_at"), "duration": max(0.0, now - active.get("start", now)),
            "distance": distance, "unit": unit, "distance_partial": bool(active.get("distance_partial")),
            "battery": active.get("battery_last"), "battery_start": active.get("battery_start"),
            "notifications": int(active.get("notifications", 0)), "incidents": int(active.get("incidents", 0)),
            "last_event": deepcopy(active.get("last_event")), "last_signal": self._last_signal_time(),
            "locked": True if active.get("lock") == "off" else False if active.get("lock") == "on" else None,
            "unlocked": True if active.get("lock") == "on" else False if active.get("lock") == "off" else None,
        }

    def _notify_view(self):
        engine = getattr(self.runtime, "notifications", None)
        config = getattr(engine, "config", None)
        if not isinstance(config, dict):
            return {"enabled": False, "phones": 0}
        try:
            phones = len(recipients(config))
        except Exception:  # noqa: BLE001 - the window still works without the phone list
            phones = 0
        return {"enabled": bool(config.get("enabled", True)), "phones": phones}

    def snapshot(self):
        now = self.clock()
        active = self.state.get("active")
        return {"revision": self.state["revision"], "settings": deepcopy(self.state["settings"]), "now": now,
                "notify": self._notify_view(),
                "active": self._active_view(active, now) if active is not None else None,
                "last": deepcopy(self.state["history"][0]) if self.state.get("history") else None}

    async def view(self):
        return self.snapshot()


async def request(runtime, op, data, user, context):
    manager = getattr(runtime, "valet", None)
    if manager is None:
        raise ValueError("Companion is still starting. Try again in a moment.")
    if op == "valet_get":
        return await manager.view()
    if op == "valet_start":
        return await manager.begin(user, context)
    if op == "valet_end":
        return await manager.finish(data.get("id"), user, context)
    if op == "valet_report":
        return await manager.report(data.get("id"))
    if op == "valet_settings":
        return await manager.change_settings(data, user, context)
    raise ValueError("Unknown Companion operation")

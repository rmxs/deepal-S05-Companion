"""Remote cabin climate preconditioning: one controller for manual, scheduled and notification START/STOP.

Verified behaviour of the Deepal Alternative climate entity (custom_components/deepal/climate.py):
- explicit commands, not a toggle: climate.turn_off sends OFF; climate.set_temperature with hvac_mode heat_cool sends ON
  with the target. Since 1.10.0 a temperature alone is only stored while the A/C is off; older versions ignore the mode;
- a blocking service call returns after the gateway reports the command result and raises on failure;
- the coordinator keeps an optimistic value for about 120 s, so Home Assistant state right after a command is
  not proof. A START/STOP is confirmed only when the call succeeded AND a vehicle report newer than the command
  shows the wanted state; a later re-check after the optimistic window catches early vehicle-side shutdown.
The original Deepal app states the A/C turns off automatically "within 15 mins" after remote activation, so a
session never runs longer than 15 minutes here, is never extended, and the end time is always an estimate.
"""
from __future__ import annotations

import asyncio
from copy import deepcopy
from datetime import date, datetime, time as dtime, timedelta
import logging
import re
import time
import uuid

from .const import vehicle_entity
from .phone_text import tr

_LOGGER = logging.getLogger(__name__)

MAX_SESSION_MIN = 15
ON_MODE = "heat_cool"       # the only "on" mode of the Deepal Alternative climate entity
HOLD_SECONDS = 130          # optimistic hold in the coordinator (120 s) plus margin
START_GRACE = 300           # a scheduled START older than this is marked missed, never run late
POLL = 5
VERIFY_POKE_FIRST = 8      # seconds after a command before asking the vehicle for a fresh report
VERIFY_POKE_EVERY = 25    # then again at this interval while the answer is still missing
REPORT_TOLERANCE = 2      # vehicle report times are whole seconds: a report in the same second as the command counts
MANUAL_REFRESH_GAP = 15   # seconds between two refreshes asked for with the card's button
REFRESH_WAIT = 45         # seconds to wait for a fresh vehicle report after "Refresh vehicle data"
# After a refresh the car's report time (sensor.last_updated) can advance on a partial report first: a live report carries
# only some fields and Deepal Alternative keeps the previous cabin temperature / SOC for the rest. In the owner's Full
# Diagnostics the report carrying the cabin and the SOC followed the first newer report time within 0-11.6 s in every
# observed wake (9 of 9, incl. 2026-12-17 07:22: +4.8 s), and the condition answers a refresh requests always carry both
# (MQTT 371/371, REST 252/252). So a value that did not change counts as refreshed only once this settling time has
# passed after the first newer car report, inside the same REFRESH_WAIT; a value that changes earlier is used at once.
REFRESH_SETTLE = 15
HISTORY_LIMIT = 500
HISTORY_DAYS = 30  # session history rotation
UNKNOWN_STATES = {"unknown", "unavailable", "none", ""}
STATES = ("IDLE", "START_REQUESTED", "STARTING", "VERIFYING_START", "RETRYING_START", "ACTIVE", "STOP_REQUESTED",
          "STOPPING", "VERIFYING_STOP", "RETRYING_STOP", "INACTIVE", "FAILED", "UNKNOWN", "SUPERSEDED")
START_PHASES = {"START_REQUESTED", "STARTING", "VERIFYING_START", "RETRYING_START"}
STOP_PHASES = {"STOP_REQUESTED", "STOPPING", "VERIFYING_STOP", "RETRYING_STOP"}
EVENTS = {  # notification event -> default (quiet by default: results and problems only)
    "start_requested": False, "start_confirmed": True, "stop_requested": False, "stop_confirmed": True,
    "retry": False, "failure": True, "unknown": True, "schedule_result": True, "session_ended": True,
    "battery": True,
}
DEFAULT = {
    "scheduling_enabled": False, "default_temperature": 22.0, "default_duration": MAX_SESSION_MIN,
    "max_attempts": 3, "retry_delay": 30, "verify_timeout": 90,
    "battery": {"enabled": False, "min_soc": 20, "block_start": True, "auto_stop": True, "while_charging": True, "max_age": 1800},
    "notify": {"enabled": False, "devices": [], "live": True, "events": dict(EVENTS)},
    "schedules": [],
    "manual_comfort": {},  # the seats and steering wheel last chosen for a manual Start (remembered like the temperature)
}
RANGES = {"default_duration": (1, MAX_SESSION_MIN), "max_attempts": (1, 3), "retry_delay": (10, 120), "verify_timeout": (30, 180)}
HHMM = re.compile(r"([01]\d|2[0-3]):[0-5]\d")
# Seats and steering wheel a schedule may set after its climate start is confirmed. A missing key means "no change",
# so plans saved before this option behave exactly as before. Same entities and services as the card's seat chips.
COMFORT_WHEEL = "switch.steering_wheel_heating"
COMFORT_SEATS = {"driver_seat": ("number.front_left_seat_heating_level", "number.front_left_seat_ventilation_level"),
                 "passenger_seat": ("number.front_right_seat_heating_level", "number.front_right_seat_ventilation_level")}
COMFORT_SEAT_VALUE = re.compile(r"off|(heat|vent)[1-3]")
COMFORT_ATTEMPTS = 2
COMFORT_RETRY = 5  # seconds a seat or wheel retry waits: retry_delay is the climate's, and a seat must not hold the plan
# Intelligent Climate: an optional per-schedule condition on the cabin temperature at the moment a run is due.
# The vehicle's climate entity (Deepal Alternative) accepts one command, "set temperature" 18-32 degrees C in 0.5 steps (it
# turns the climate on towards that target and chooses heating or cooling itself), so Heat and Cool only decide WHETHER to
# start; the command is always the same. Thresholds are readings of the cabin sensor, not commands: 5-40 degrees C.
INTEL_STRATEGIES = ("auto", "heat", "cool")
INTEL_DEFAULT = {"enabled": False, "strategy": "auto", "target": 22.0, "heat_below": 18.0, "cool_above": 26.0}
INTEL_TARGET = (18.0, 32.0)
INTEL_THRESHOLD = (5.0, 40.0)
# A cabin reading is current when the car's own report (sensor.last_updated, which advances even when the temperature
# is unchanged) is at most this old. 30 minutes is the battery reading's default age too: the cabin of a parked car
# changes slowly, and an older report is refreshed once (bounded) and otherwise the occurrence is skipped.
CABIN_MAX_AGE = 1800
CABIN_VALID = (-40.0, 85.0)  # physically plausible cabin readings in degrees C; anything else is invalid
INTEL_REASONS = {"heating_needed": "Heating needed", "cooling_needed": "Cooling needed",
                 "within_comfort_interval": "Skipped: cabin temperature within comfort interval",
                 "heating_not_needed": "Skipped: heating condition not met",
                 "cooling_not_needed": "Skipped: cooling condition not met",
                 "temperature_unavailable": "Skipped: cabin temperature unavailable",
                 "temperature_stale": "Skipped: cabin temperature stale"}
DEVICE = re.compile(r"(?:notify\.[a-z0-9_]+|mobile_app_[a-z0-9_]+)")
ACTION_STOP = "DEEPAL_COMPANION_PRECONDITION_STOP"
# Events that also appear in Notifications → Recent activity: (title, severity, icon)
ACTIVITY = {
    "start_requested": ("Preconditioning start requested", "info", "mdi:fan-clock"),
    "start_confirmed": ("Preconditioning on", "info", "mdi:fan"),
    "already_on": ("Climate already on, nothing changed", "info", "mdi:fan"),
    "start_blocked": ("Preconditioning blocked", "important", "mdi:battery-alert"),
    "start_failed": ("Preconditioning start failed", "critical", "mdi:alert-circle-outline"),
    "start_unknown": ("Preconditioning start not confirmed", "important", "mdi:help-circle-outline"),
    "stop_requested": ("Preconditioning stop requested", "info", "mdi:fan-off"),
    "stop_confirmed": ("Preconditioning stopped", "info", "mdi:fan-off"),
    "stop_failed": ("Preconditioning stop failed", "critical", "mdi:alert-circle-outline"),
    "stop_unknown": ("Preconditioning stop not confirmed", "important", "mdi:help-circle-outline"),
    "auto_shutdown": ("Preconditioning ended by the car", "info", "mdi:timer-off-outline"),
    "battery_stop": ("Battery protection stopped the climate", "important", "mdi:battery-alert"),
    "schedule_missed": ("Scheduled preconditioning missed", "important", "mdi:calendar-remove"),
    "schedule_skipped": ("Scheduled preconditioning skipped", "info", "mdi:calendar-blank"),
    "recovered": ("Preconditioning resumed after restart", "info", "mdi:restart"),
    "session_abandoned": ("Preconditioning state unknown", "important", "mdi:help-circle-outline"),
    "handed_over": ("Preconditioning handed over to the driver", "info", "mdi:steering"),
}


class CommandError(Exception):
    def __init__(self, message, retry=True, in_use=False):
        super().__init__(message)
        self.retry = retry
        self.in_use = in_use


def explain(text):
    """Turn a Deepal / Home Assistant error into a plain reason. Returns (message, retry, car_in_use)."""
    low = text.lower()
    if "1036" in low or "engine status" in low:
        return ("The car is switched on or being driven, so Deepal does not allow remote climate. "
                "It works only when the car is parked and switched off.", False, True)
    if "auth" in low or "credential" in low or "token" in low or "forbidden" in low or "permission" in low or "401" in low or "403" in low:
        # Two different problems. A sign-in that is no longer valid (expired session, bad credentials, failed
        # authentication) is fixed only by signing in again, so retrying cannot help. A request the account is not
        # allowed to make says nothing about the sign-in: report what was returned and keep the normal retry limit.
        if any(word in low for word in ("expire", "401", "unauthorized", "unauthorised", "authentication", "credential",
                                         "invalid token", "token invalid", "re-auth", "reauth", "not logged in", "login")):
            return ("The Deepal sign-in has expired. Open Deepal Alternative in Home Assistant and sign in again.", False, False)
        return ("Deepal rejected the request as not allowed for this account. Your sign-in itself looks fine: "
                "check that the account may control this car and that the car is still linked to it.", True, False)
    if "rate" in low or "too many" in low or "frequent" in low:
        return ("Deepal refused because too many commands were sent in a short time. Companion waits before trying again.", True, False)
    if "timed out" in low or "timeout" in low:
        return ("The car did not answer in time (weak mobile signal or the car is in deep sleep).", True, False)
    if "unavailable" in low or "not ready" in low:
        return ("The car is offline right now, so the command could not be delivered.", True, False)
    return (text, True, False)


def _temp(value, field="temperature"):
    if type(value) not in (int, float) or not 18 <= value <= 32 or round(value * 2) != value * 2:
        raise ValueError(f"Invalid {field}: use 18–32 °C in 0.5 steps")
    return float(value)


def _half(value, field, low, high):
    """A finite number in [low, high] in 0.5 steps (booleans and non-numbers never count)."""
    if type(value) not in (int, float) or value != value or value in (float("inf"), float("-inf")) or not low <= value <= high or round(value * 2) != value * 2:
        raise ValueError(f"Invalid {field}: use {low:g}\u2013{high:g} \u00b0C in 0.5 steps")
    return float(value)


def validate_intelligent(value):
    """{"enabled", "strategy": auto|heat|cool, "target", "heat_below", "cool_above"} in degrees C; absent keys take the defaults.
    The cross rules apply to an enabled configuration (a disabled one only keeps its values, in range, for later)."""
    if not isinstance(value, dict) or set(value) - set(INTEL_DEFAULT):
        raise ValueError("Invalid Intelligent Climate setting")
    out = {**INTEL_DEFAULT, **value}
    if type(out["enabled"]) is not bool:
        raise ValueError("Invalid Intelligent Climate switch")
    if out["strategy"] not in INTEL_STRATEGIES:
        raise ValueError("Invalid climate strategy")
    out["target"] = _half(out["target"], "cabin target", *INTEL_TARGET)
    out["heat_below"] = _half(out["heat_below"], "heating threshold", *INTEL_THRESHOLD)
    out["cool_above"] = _half(out["cool_above"], "cooling threshold", *INTEL_THRESHOLD)
    if out["enabled"]:
        heat, cool, target = out["heat_below"], out["cool_above"], out["target"]
        if out["strategy"] == "auto":
            if heat >= cool:
                raise ValueError("The heating threshold must be lower than the cooling threshold")
            if not heat <= target <= cool:
                raise ValueError("The cabin target must lie between the heating and cooling thresholds")
        elif out["strategy"] == "heat" and target < heat:
            raise ValueError("The cabin target must be at or above the heating threshold")
        elif out["strategy"] == "cool" and target > cool:
            raise ValueError("The cabin target must be at or below the cooling threshold")
    return out


def to_celsius(value, unit):
    """A temperature reading in degrees C. Returns None for anything that is not a finite number in a known unit."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number != number or number in (float("inf"), float("-inf")):
        return None
    unit = str(unit or "\u00b0C").strip().upper().replace("\u00b0", "").replace(" ", "")
    if unit == "C":
        return number
    if unit == "F":
        return (number - 32) * 5 / 9
    if unit == "K":
        return number - 273.15
    return None


def system_temperature(celsius, unit):
    """A physical temperature in degrees C as the number Home Assistant's climate service expects. The service reads the value
    in the Home Assistant system unit (a Fahrenheit installation sends 71.6 for 22 degrees C) and converts it to the
    entity's own unit, so sending 22 there would mean 22 degrees F, about -5.6 degrees C."""
    return round(celsius * 9 / 5 + 32, 2) if "F" in str(unit or "").upper() else float(celsius)


def decide_intelligent(config, cabin, status="ok"):
    """THE decision (the card's preview mirrors it; tests/intelligent_cases.json holds the shared cases).

    config: a validated Intelligent Climate setting. cabin: degrees C or None. status: "ok" | "unavailable" | "stale".
    Returns {"activate": bool, "mode": "heat"|"cool"|None, "reason": code (INTEL_REASONS), "threshold": the one that mattered}.
    Auto starts strictly below the heating or strictly above the cooling threshold; both boundaries are comfortable.
    A missing or old reading never starts anything."""
    heat, cool, strategy = config["heat_below"], config["cool_above"], config["strategy"]
    if status == "stale":
        return {"activate": False, "mode": None, "reason": "temperature_stale", "threshold": None}
    if status != "ok" or type(cabin) not in (int, float) or cabin != cabin or cabin in (float("inf"), float("-inf")):
        return {"activate": False, "mode": None, "reason": "temperature_unavailable", "threshold": None}
    if strategy in ("auto", "heat") and cabin < heat:
        return {"activate": True, "mode": "heat", "reason": "heating_needed", "threshold": heat}
    if strategy in ("auto", "cool") and cabin > cool:
        return {"activate": True, "mode": "cool", "reason": "cooling_needed", "threshold": cool}
    reason = {"auto": "within_comfort_interval", "heat": "heating_not_needed", "cool": "cooling_not_needed"}[strategy]
    return {"activate": False, "mode": None, "reason": reason, "threshold": {"auto": None, "heat": heat, "cool": cool}[strategy]}


def validate_comfort(value):
    """{"steering_wheel": "on"|"off", "driver_seat"/"passenger_seat": "off"|"heat1-3"|"vent1-3"}; absent = no change."""
    if value is None:
        return {}
    if not isinstance(value, dict) or set(value) - {"steering_wheel", *COMFORT_SEATS}:
        raise ValueError("Invalid seat and steering wheel setting")
    out = {}
    for key, want in value.items():
        if want in (None, ""):
            continue  # no change
        if key == "steering_wheel" and want not in ("on", "off"):
            raise ValueError("Invalid steering wheel heating setting")
        if key != "steering_wheel" and (not isinstance(want, str) or not COMFORT_SEAT_VALUE.fullmatch(want)):
            raise ValueError("Invalid seat setting")
        out[key] = want
    return out


def validate_schedule(item):
    if not isinstance(item, dict):
        raise ValueError("Invalid schedule")
    allowed = {"id", "name", "enabled", "repeat", "date", "days", "time", "mode", "duration", "temperature", "comfort", "intelligent", "created", "updated"}
    if set(item) - allowed:
        raise ValueError("Unknown schedule field")
    out = {"id": item.get("id") or uuid.uuid4().hex[:12], "name": str(item.get("name", ""))[:60],
           "enabled": item.get("enabled", True), "repeat": item.get("repeat", "once"), "date": item.get("date", ""),
           "days": item.get("days", []), "time": item.get("time", ""), "mode": item.get("mode", "start"),
           "duration": item.get("duration", MAX_SESSION_MIN), "temperature": _temp(item.get("temperature", 22.0)),
           "comfort": validate_comfort(item.get("comfort")),
           "created": item.get("created") or time.time(), "updated": item.get("updated") or time.time()}
    if "intelligent" in item:  # absent stays absent: a schedule without it runs exactly as before
        out["intelligent"] = validate_intelligent(item["intelligent"])
    if not isinstance(out["id"], str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", out["id"]):
        raise ValueError("Invalid schedule id")
    if type(out["enabled"]) is not bool:
        raise ValueError("Invalid schedule enabled")
    if out["repeat"] not in ("once", "daily", "weekdays", "custom"):
        raise ValueError("Invalid schedule repeat")
    if out["mode"] not in ("start", "ready_by"):
        raise ValueError("Invalid schedule mode")
    if not isinstance(out["time"], str) or not HHMM.fullmatch(out["time"]):
        raise ValueError("Invalid schedule time")
    if type(out["duration"]) is not int or not 1 <= out["duration"] <= MAX_SESSION_MIN:
        raise ValueError("Duration must be 1–15 minutes")
    if out["repeat"] == "once":
        try:
            date.fromisoformat(out["date"])
        except (TypeError, ValueError):
            raise ValueError("Choose a date for a one-time schedule") from None
        out["days"] = []
    else:
        out["date"] = ""
        if out["repeat"] == "daily":
            out["days"] = list(range(7))
        elif out["repeat"] == "weekdays":
            out["days"] = [0, 1, 2, 3, 4]
        elif not isinstance(out["days"], list) or not out["days"] or any(type(d) is not int or not 0 <= d <= 6 for d in out["days"]):
            raise ValueError("Choose at least one weekday")
        out["days"] = sorted(set(out["days"]))
    return out


def validate(value):
    if not isinstance(value, dict):
        raise ValueError("Invalid preconditioning settings")
    if set(value) - set(DEFAULT):
        raise ValueError("Unknown preconditioning setting")
    result = {**deepcopy(DEFAULT), **deepcopy(value)}
    if type(result["scheduling_enabled"]) is not bool:
        raise ValueError("Invalid scheduling switch")
    result["default_temperature"] = _temp(result["default_temperature"], "default temperature")
    result["manual_comfort"] = validate_comfort(result["manual_comfort"])
    for key, (low, high) in RANGES.items():
        if type(result[key]) is not int or not low <= result[key] <= high:
            raise ValueError(f"Invalid {key.replace('_', ' ')}")
    battery = {**DEFAULT["battery"], **(result["battery"] if isinstance(result["battery"], dict) else {})}
    if set(battery) - set(DEFAULT["battery"]):
        raise ValueError("Unknown battery protection setting")
    for key in ("enabled", "block_start", "auto_stop", "while_charging"):
        if type(battery[key]) is not bool:
            raise ValueError("Invalid battery protection " + key)
    if type(battery["min_soc"]) is not int or battery["min_soc"] not in range(10, 51, 5):
        raise ValueError("Minimum battery must be 10–50 % in 5 % steps")
    if type(battery["max_age"]) is not int or not 300 <= battery["max_age"] <= 7200:
        raise ValueError("Invalid battery reading age")
    result["battery"] = battery
    notify = {**DEFAULT["notify"], **(result["notify"] if isinstance(result["notify"], dict) else {})}
    if set(notify) - set(DEFAULT["notify"]):
        raise ValueError("Unknown notification setting")
    if type(notify["enabled"]) is not bool or type(notify["live"]) is not bool:
        raise ValueError("Invalid notification switch")
    events = {**EVENTS, **(notify["events"] if isinstance(notify["events"], dict) else {})}
    if set(events) - set(EVENTS) or any(type(v) is not bool for v in events.values()):
        raise ValueError("Invalid notification events")
    devices = notify["devices"]
    if not isinstance(devices, list) or len(devices) > 20 or any(not isinstance(d, str) or not DEVICE.fullmatch(d) for d in devices):
        raise ValueError("Choose Mobile App devices")
    notify.update(events=events, devices=list(dict.fromkeys(devices)))
    result["notify"] = notify
    if not isinstance(result["schedules"], list) or len(result["schedules"]) > 20:
        raise ValueError("Up to 20 schedules")
    result["schedules"] = [validate_schedule(item) for item in result["schedules"]]
    if len({s["id"] for s in result["schedules"]}) != len(result["schedules"]):
        raise ValueError("Duplicate schedule id")
    return result


# ---- schedule time maths ---------------------------------------------------------------------------------------
def localize(naive, tz):
    """Local wall time -> aware datetime. A time skipped by a DST jump moves forward by the gap; an ambiguous
    time uses its first occurrence. Never raises."""
    aware = naive.replace(tzinfo=tz, fold=0)
    back = aware.astimezone(tz).replace(tzinfo=None)
    if back != naive:  # nonexistent (spring forward): Python returns the pre-gap offset; normalise to real time
        aware = aware.astimezone(tz)
    return aware


def occurrences(schedule, tz, start, end):
    """(start_ts, stop_ts, key) for runs whose START falls in [start, end). Ready By moves START earlier by the
    preparation time, possibly into the previous day (overnight)."""
    first = datetime.fromtimestamp(start, tz).date() - timedelta(days=1)
    last = datetime.fromtimestamp(end, tz).date() + timedelta(days=1)
    hh, mm = map(int, schedule["time"].split(":"))
    day, out = first, []
    while day <= last:
        if (schedule["repeat"] == "once" and day.isoformat() == schedule["date"]) or (schedule["repeat"] != "once" and day.weekday() in schedule["days"]):
            anchor = localize(datetime.combine(day, dtime(hh, mm)), tz).timestamp()
            begin = anchor - schedule["duration"] * 60 if schedule["mode"] == "ready_by" else anchor
            if start <= begin < end:
                out.append((begin, begin + schedule["duration"] * 60, f"{schedule['id']}@{day.isoformat()}"))
        day += timedelta(days=1)
    return sorted(out)


def next_run(schedule, tz, now):
    """The next run the scheduler will really fire. A one-time schedule is looked up on its own date, however far
    ahead it is; repeating schedules always have a run inside the eight-day scan. A past one-time run has none."""
    if not schedule["enabled"]:
        return None
    if schedule["repeat"] == "once":
        hh, mm = map(int, schedule["time"].split(":"))
        day = date.fromisoformat(schedule["date"])
        anchor = localize(datetime.combine(day, dtime(hh, mm)), tz).timestamp()
        begin = anchor - schedule["duration"] * 60 if schedule["mode"] == "ready_by" else anchor
        return (begin, begin + schedule["duration"] * 60, f"{schedule['id']}@{day.isoformat()}") if begin >= now else None
    runs = occurrences(schedule, tz, now, now + 8 * 86400)
    return runs[0] if runs else None


# ---- controller ------------------------------------------------------------------------------------------------
class Preconditioning:
    def __init__(self, runtime, *, clock=time.time, sleep=asyncio.sleep, call=None, notifier=None):
        self.runtime, self.hass = runtime, runtime.hass
        self.clock, self.sleep = clock, sleep
        self.call = call or (lambda d, s, data, context=None: self.hass.services.async_call(d, s, data, blocking=True, context=context))
        self.notifier = notifier
        self.config = deepcopy(DEFAULT)
        self.state = self.blank_state()
        self.history = []
        self.lock = asyncio.Lock()       # serialises every command
        self.gen = 0                     # bumped by every new operation; stale workers stop applying results
        self.task = None
        self.unsubs = []
        self.stopped = False
        self._activity = []  # waiting to be written to Recent activity at the next persist
        self._last_logged = None  # the activity entry the next notify() belongs to
        self._manual_refresh_at = -1e9
        self._measured = {}  # logical id -> (state, last_changed, measured time) last seen by measured_at (F-02), memory only
        self._background = set()  # recover and refresh tasks, cancelled by stop()

    @staticmethod
    def blank_state():
        return {"status": "IDLE", "requested": None, "confirmed": None, "op_id": None, "op_kind": None, "session_id": None,
                "attempts": 0, "last_command": None, "last_verify": None, "session_start": None, "deadline": None,
                "stop_at": None, "schedule_id": None, "run_key": None, "owner": None, "temperature": None, "last_error": None,
                "recheck_at": None, "fired": {}, "missed_stop": False, "battery_block": None,
                "last_start_ok": None, "last_stop_ok": None, "last_failure": None, "last_report": None, "last_retries": 0}

    # -- persistence
    async def db(self, *args):
        return await self.runtime.hub.db(*args)

    async def start(self):
        from homeassistant.helpers.event import async_track_time_interval
        self.config = validate(await self.db("get", self.runtime.vehicle, "precondition_config", DEFAULT))
        self.state = {**self.blank_state(), **await self.db("get", self.runtime.vehicle, "precondition_state", {})}
        self.history = await self.db("get", self.runtime.vehicle, "precondition_history", [])
        self.prune_history()
        self.unsubs.append(async_track_time_interval(self.hass, self._tick_cb, timedelta(seconds=15)))
        self.unsubs.append(self.hass.bus.async_listen("mobile_app_notification_action", self._action_event))
        self._spawn(self.recover())

    def _spawn(self, coro):
        """Run a background coroutine that stop() can cancel, so nothing outlives an unload."""
        task = self.hass.async_create_task(coro)
        if task is not None and hasattr(task, "add_done_callback"):
            self._background.add(task)
            task.add_done_callback(self._background.discard)
        return task

    async def stop(self):
        self.stopped = True
        for task in list(self._background):
            task.cancel()
        self._background.clear()
        for unsub in self.unsubs:
            unsub()
        self.unsubs.clear()
        if self.task and not self.task.done():
            self.task.cancel()
        await self.persist()

    async def persist(self):
        await self.flush_activity()
        await self.db("put", self.runtime.vehicle, "precondition_state", self.state)
        self.prune_history()
        await self.db("put", self.runtime.vehicle, "precondition_history", self.history[:HISTORY_LIMIT])
        # No general "vehicle changed" broadcast here: it made open dashboards and cards reload (and jump to the top).
        # The preconditioning views poll their own state.

    async def save(self, value):
        if isinstance(value, dict) and isinstance(value.get("notify"), dict) and "devices" in value["notify"]:
            value = {**value, "notify": {k: v for k, v in value["notify"].items() if k != "devices"}}
        if isinstance(value, dict) and "notify_devices" in value:
            await self.set_devices(value["notify_devices"])
            value = {k: v for k, v in value.items() if k != "notify_devices"}
        old = {s["id"]: s for s in self.config["schedules"]}
        for item in value.get("schedules", []) if isinstance(value, dict) else []:
            if isinstance(item, dict) and item.get("id") in old:
                item.setdefault("created", old[item["id"]]["created"])
                item.setdefault("comfort", old[item["id"]].get("comfort", {}))  # a page without this option keeps it
                if "intelligent" in old[item["id"]]:
                    item.setdefault("intelligent", old[item["id"]]["intelligent"])  # so does a page without Intelligent Climate
                if {k: v for k, v in item.items() if k != "updated"} != {k: v for k, v in old[item["id"]].items() if k != "updated"}:
                    item["updated"] = self.clock()  # edited: runs before this moment are never reported missed
        merged = validate({**self.config, **value})
        await self.db("put", self.runtime.vehicle, "precondition_config", merged)
        self.config = merged
        await self.persist()
        return self.snapshot()

    def prune_history(self):
        """Rotation: entries older than HISTORY_DAYS are removed, and the list is capped."""
        cutoff = self.clock() - HISTORY_DAYS * 86400
        self.history = [h for h in self.history if isinstance(h, dict) and isinstance(h.get("time"), (int, float)) and h["time"] >= cutoff][:HISTORY_LIMIT]

    async def clear_history(self):
        self.history = []
        await self.persist()
        return self.snapshot()

    def log(self, kind, **details):
        entry = {"id": uuid.uuid4().hex, "time": self.clock(), "kind": kind, **details}
        self.history.insert(0, entry)
        del self.history[HISTORY_LIMIT:]
        _LOGGER.info("Preconditioning %s: %s", kind, {k: v for k, v in details.items() if k in ("source", "reason", "error", "attempts", "schedule_id", "temperature", "duration", "soc")})
        if kind in ACTIVITY:
            title, severity, icon = ACTIVITY[kind]
            title = self.tx(title)
            message = details.get("error") or (self.reason_text(details["reason"]) if details.get("reason") else "")
            if kind == "start_requested":
                message = f"{details.get('temperature', '')} °C · {details.get('duration', '')} min · {details.get('source', '')}"
            entry = {"kind": kind, "title": title, "severity": severity, "icon": icon, "message": message, "deliveries": []}
            self._activity.append(entry)
            self._last_logged = entry

    async def flush_activity(self):
        """Write queued events to the shared notification activity list (bell and Notifications page)."""
        engine = getattr(self.runtime, "notifications", None)
        if not self._activity or engine is None or not hasattr(engine, "record"):
            self._activity.clear()
            return
        queued, self._activity = self._activity, []
        for item in queued:
            rule = {"id": "preconditioning", "name": "Preconditioning", "severity": item["severity"], "data": {"notification_icon": item["icon"]}}
            status = "error" if item["severity"] == "critical" else ("sent" if any(d.get("status") == "accepted" for d in item["deliveries"]) else "preconditioning")
            details = {"title": item["title"], "message": item["message"]}
            if item["deliveries"]:
                details["deliveries"] = item["deliveries"]
            try:
                await engine.record(rule, status, **details)
            except Exception:  # noqa: BLE001 - activity is informative only
                _LOGGER.exception("Preconditioning activity could not be recorded")
        try:
            await engine.persist()
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Notification activity could not be saved")

    # -- phones: shared with the Live climate notification, so both places always use the same phones
    def devices(self):
        engine = getattr(self.runtime, "notifications", None)
        if engine is None:
            return list(self.config["notify"].get("devices", []))
        return list(engine.config.get("live_climate", {}).get("devices", []))

    async def set_devices(self, devices):
        engine = getattr(self.runtime, "notifications", None)
        if not isinstance(devices, list) or any(not isinstance(d, str) or not DEVICE.fullmatch(d) for d in devices):
            raise ValueError("Choose Mobile App devices")
        if engine is None:
            raise ValueError(self.tx("Notifications are still starting. Try again in a moment."))
        live = {**engine.config.get("live_climate", {}), "devices": list(dict.fromkeys(devices))}
        if live.get("enabled") and not live["devices"]:
            live["enabled"] = False  # Live climate cannot run without a phone
        await engine.save({**engine.config, "live_climate": live}, engine.config)

    # -- vehicle readings
    def entity(self, logical):
        return vehicle_entity(self.runtime, logical)

    def get(self, logical):
        return self.hass.states.get(self.entity(logical))

    def car_report_time(self):
        """Report time stated by the car itself (sensor.last_updated), or None. Never the HA write time."""
        state = self.get("sensor.last_updated")
        if state is not None and str(state.state).lower() not in UNKNOWN_STATES:
            try:
                return datetime.fromisoformat(str(state.state)).timestamp()
            except ValueError:
                pass
        return None

    def report_time(self):
        """Time of the latest vehicle report (sensor.last_updated), not when HA last wrote an entity."""
        car = self.car_report_time()
        if car is not None:
            return car
        flag = self.get("binary_sensor.climate_on") or self.get("climate.cabin_climate")
        value = getattr(flag, "last_reported", None) or getattr(flag, "last_updated", None)
        return value.timestamp() if isinstance(value, datetime) else None

    def climate(self):
        """{'on': True/False/None, 'report': ts, 'car_report': ts from the car only (no HA fallback), 'current' and 'target' in degrees C, 'available'}"""
        flag, main = self.get("binary_sensor.climate_on"), self.get("climate.cabin_climate")
        on = None
        if flag is not None and str(flag.state).lower() in ("on", "off"):
            on = flag.state == "on"
        elif main is not None and str(main.state).lower() not in UNKNOWN_STATES:
            on = main.state != "off"
        cloud = self.get("binary_sensor.cloud_connection")
        available = main is not None and str(main.state).lower() != "unavailable" and not (cloud is not None and cloud.state == "off")

        # Both are degrees C, whatever the home uses: the sensor carries its own unit, a climate entity's attributes are in the system unit.
        cabin = self.get("sensor.inside_temperature")
        current = None if cabin is None else to_celsius(cabin.state, (getattr(cabin, "attributes", None) or {}).get("unit_of_measurement"))
        target = to_celsius((main.attributes or {}).get("temperature"), self.system_unit()) if main is not None else None
        current, target = (None if value is None else round(value, 2) for value in (current, target))
        return {"on": on, "report": self.report_time(), "car_report": self.car_report_time(), "current": current, "target": target,
                "available": available}

    def measured_at(self, logical, state=None):
        """When the car measured this entity's current value, as far as Home Assistant can show it (F-02), or None.

        The car's report time (sensor.last_updated) is not enough: a report that does not carry a field keeps that field's
        previous value (Deepal Alternative carries it forward), and Alternative rewrites every entity with its cached value,
        so last_reported moves too. A value that CHANGED was measured no later than both its change time and the car's
        report time; the earlier of the two also rejects a value restored by a reload (a fresh last_changed, an old car
        report). An unchanged value is not shown to be new by a newer report alone: nothing Home Assistant receives from
        the integration tells a re-measured identical value from one carried forward because the report omitted the field
        (the sensor's last_reported moves for both, and mqtt_data lists only fields no entity reads). It becomes new only
        through a completed refresh (_refresh: a newer car report after the press plus REFRESH_SETTLE), which records the
        value with the first newer report time (owner decision 2026-12-18: an unchanged refreshed value is accepted)."""
        state = self.get(logical) if state is None else state
        if state is None or str(state.state).lower() in UNKNOWN_STATES:
            return None
        changed = getattr(state, "last_changed", None)
        changed = changed.timestamp() if isinstance(changed, datetime) else None
        text, seen = str(state.state), self._measured.get(logical)
        if seen and seen[0] == text and seen[1] == changed:
            return seen[2]
        if seen and seen[0] == text:
            # The same value with a new change time went through unknown/unavailable: a reload or restart restored it.
            # That is not a measurement, so it keeps the time it had (a later report cannot make it new either).
            measured = seen[2]
        else:
            report = self.car_report_time()
            measured = None if changed is None else changed if report is None else min(changed, report)
        self._measured[logical] = (text, changed, measured)
        return measured

    def cabin(self):
        """The cabin temperature the intelligent condition may use: {"temperature": degrees C or None, "status":
        "ok"|"unavailable"|"stale", "report": ts, "age": seconds}. Only the cabin sensor counts, never the outside
        temperature. "report" is when the car measured the value (measured_at): the car's general report time alone
        never makes an old cabin value current, because a report may not contain the cabin temperature at all."""
        state = self.get("sensor.inside_temperature")
        value = None
        if state is not None and str(state.state).lower() not in UNKNOWN_STATES:
            value = to_celsius(state.state, (getattr(state, "attributes", None) or {}).get("unit_of_measurement"))
        if value is not None and not CABIN_VALID[0] <= value <= CABIN_VALID[1]:
            value = None
        report = self.measured_at("sensor.inside_temperature", state) if value is not None else None
        age = None if report is None else max(0.0, self.clock() - report)
        if value is None:
            return {"temperature": None, "status": "unavailable", "report": report, "age": age}
        fresh = age is not None and age <= CABIN_MAX_AGE
        return {"temperature": round(value, 1), "status": "ok" if fresh else "stale", "report": report, "age": age}

    async def _intelligent_verdict(self, schedule, key, config):
        """Decide once for one due run. A reading that is not current is refreshed once with the existing bounded
        "Refresh vehicle data" (the same one every START already uses); nothing is polled again, and a skipped run is
        final: it is never retried and never starts later because the temperature changed."""
        reading = self.cabin()
        refreshed = False
        if reading["status"] != "ok" and self.hass.states.get(self.entity("button.refresh_vehicle_data")) is not None:
            refreshed = True
            # the cabin value itself must be measured after the refresh, not just any newer report (F-02)
            await self._refresh(self.gen, wait_for=("sensor.inside_temperature",))
            reading = self.cabin()
        verdict = decide_intelligent(config, reading["temperature"], reading["status"])
        details = dict(schedule_id=schedule["id"], run_key=key, strategy=config["strategy"], cabin=reading["temperature"],
                       cabin_status=reading["status"], cabin_age=None if reading["age"] is None else round(reading["age"]),
                       heat_below=config["heat_below"], cool_above=config["cool_above"], threshold=verdict["threshold"],
                       target=config["target"], mode=verdict["mode"], reason=verdict["reason"], refreshed=refreshed)
        self.log("intelligent_activated" if verdict["activate"] else "intelligent_skipped", **details)
        await self.persist()
        return verdict

    def battery(self):
        """Traction battery SOC (sensor.battery_level; not fuel, not 12 V). Fresh only if the vehicle reported
        recently: the SOC entity is not rewritten when its value is unchanged, so the report time is used."""
        opts = self.config["battery"]
        soc_state, report = self.get("sensor.battery_level"), self.report_time()
        try:
            soc = float(soc_state.state)
        except (AttributeError, TypeError, ValueError):
            soc = None
        charging = self.get("binary_sensor.charging")
        is_charging = charging is not None and charging.state == "on"
        fresh = soc is not None and report is not None and 0 <= self.clock() - report <= opts["max_age"]
        # START gating needs the SOC itself to be measured recently (F-02); the automatic stop keeps the report time,
        # so a flat low SOC the car keeps reporting still stops the climate (the protective direction).
        measured = self.measured_at("sensor.battery_level", soc_state) if soc is not None else None
        measured_fresh = measured is not None and 0 <= self.clock() - measured <= opts["max_age"]
        return {"soc": soc, "report": report, "fresh": fresh, "measured": measured, "measured_fresh": measured_fresh,
                "charging": is_charging, "threshold": opts["min_soc"]}

    def battery_blocks(self, reading=None):
        """None if START may proceed, else a reason. Unknown or stale SOC blocks (conservative)."""
        opts = self.config["battery"]
        if not opts["enabled"] or not opts["block_start"]:
            return None
        b = reading or self.battery()
        fresh = b.get("measured_fresh", b["fresh"])
        if b["charging"] and not opts["while_charging"] and fresh:
            return None
        if b["soc"] is None:
            return "battery_unavailable"
        if not fresh:
            return "battery_stale"
        if b["soc"] <= opts["min_soc"]:
            return "battery_low"
        return None

    # -- public commands (UI, schedules, notification actions all land here)
    # -- permissions: a user's operation acts only on entities that user may control; schedules and safety stops have no user
    @staticmethod
    def _require(user, entities, message):
        """Refuse a user's request before anything is sent. user None means Companion itself (schedule, safety stop)."""
        from .notifications import permitted
        if user is not None and not all(permitted(user, entity, "control") for entity in entities):
            raise PermissionError(message)

    async def _permitted_now(self, context, entity):
        """Whether the user behind this context may still control the entity, read again just before a command."""
        user_id = getattr(context, "user_id", None)
        get_user = getattr(getattr(self.hass, "auth", None), "async_get_user", None)
        if not user_id or get_user is None:
            return False
        try:
            user = await get_user(user_id)
        except Exception:  # noqa: BLE001 - an auth failure must never authorize a command
            return False
        if user is None or getattr(user, "is_active", True) is False:
            return False
        from .notifications import permitted
        return permitted(user, entity, "control")

    async def _call(self, domain, service, data, context):
        # The user's own context goes with their command, so Home Assistant attributes it and applies its own permissions.
        await (self.call(domain, service, data) if context is None else self.call(domain, service, data, context=context))

    def comfort_targets(self, comfort):
        """The seat and wheel entities these settings would send a command to right now."""
        return [self.entity(logical) for _, logical, domain, service, data in self.comfort_commands(comfort or {})
                if domain is not None and not self._comfort_already(service, logical, data)]

    async def request_start(self, temperature=None, duration=None, *, source="manual", schedule_id=None, run_key=None, comfort=None,
                            user=None, context=None):
        temperature = _temp(self.config["default_temperature"] if temperature is None else temperature)
        comfort = validate_comfort(comfort)  # seats and steering wheel, sent after the climate start is confirmed
        duration = self.config["default_duration"] if duration is None else duration
        if type(duration) is not int or not 1 <= duration <= MAX_SESSION_MIN:
            raise ValueError("Duration must be 1–15 minutes")
        self._require(user, [self.entity("climate.cabin_climate")], "You do not have permission to control this vehicle's climate")
        self._require(user, self.comfort_targets(comfort), "You do not have permission to control the seats or steering wheel of this vehicle")
        if self.state["status"] in START_PHASES:
            return {"accepted": False, "reason": "start_in_progress", **self.snapshot()}  # duplicate request
        if self.state["status"] in STOP_PHASES:
            return {"accepted": False, "reason": "stop_in_progress", **self.snapshot()}
        if self.state["status"] == "ACTIVE" and self.state.get("owner") == "companion":
            # Our own session is running: a second start never reaches the car, whatever the car reports right now
            # (an unreadable state must not look like "off"). The session, deadline and status stay as they are.
            return {"accepted": False, "reason": "already_active", **self.snapshot()}
        now_reading = self.climate()
        if now_reading["on"] is True:  # already on (Deepal app, in the car, or earlier): nothing is changed
            self.log("already_on", source=source, owner=self.state.get("owner") or "external")
            await self.persist()
            return {"accepted": False, "reason": "already_on", **self.snapshot()}
        blocked = self.battery_blocks()
        if blocked in ("battery_stale", "battery_unavailable"):
            blocked = None  # an old reading is not a verdict: the refresh before START gets a new one, then the full check runs
        if blocked:
            self.state["battery_block"] = {"reason": blocked, "time": self.clock(), "source": source}
            self.log("start_blocked", reason=blocked, source=source, schedule_id=schedule_id, battery=self.battery())
            await self.notify("battery", "Preconditioning not started", self.reason_text(blocked), key="battery_block")
            await self.persist()
            return {"accepted": False, "reason": blocked, **self.snapshot()}
        self.gen += 1
        op = uuid.uuid4().hex[:12]
        self.state.update(status="START_REQUESTED", requested="on", op_id=op, op_kind="start", attempts=0, last_error=None,
                          schedule_id=schedule_id, run_key=run_key, temperature=temperature, battery_block=None,
                          pending_duration=duration, source=source, comfort=comfort or None)
        self.log("start_requested", op_id=op, source=source, temperature=temperature, duration=duration, schedule_id=schedule_id,
                 comfort=comfort or None)  # what the page sent with Start, so a missing seat command can be traced
        await self.notify("start_requested", "Starting preconditioning", "Target {0} °C", f"{temperature:g}", ongoing=True)
        await self.persist()
        self.task = self.hass.async_create_task(self._run_start(self.gen, op, temperature, duration, context))
        return {"accepted": True, **self.snapshot()}

    async def request_stop(self, *, source="manual", reason=None, user=None, context=None):
        """STOP always wins: it supersedes a pending START and cancels its retries."""
        self._require(user, [self.entity("climate.cabin_climate")], "You do not have permission to control this vehicle's climate")
        if self.state["status"] in STOP_PHASES:
            return {"accepted": False, "reason": "stop_in_progress", **self.snapshot()}
        superseded = self.state["status"] in START_PHASES
        self.gen += 1
        op = uuid.uuid4().hex[:12]
        if superseded:
            self.log("superseded", op_id=self.state["op_id"])
        self.state.update(status="STOP_REQUESTED", requested="off", op_id=op, op_kind="stop", attempts=0, last_error=None,
                          stop_reason=reason or source)
        self.log("stop_requested", op_id=op, source=source, reason=reason)
        await self.notify("stop_requested", "Stopping preconditioning", "", ongoing=True)
        await self.persist()
        self.task = self.hass.async_create_task(self._run_stop(self.gen, op, context))
        return {"accepted": True, "superseded_start": superseded, **self.snapshot()}

    # -- workers
    def current(self, gen):
        return gen == self.gen and not self.stopped

    async def _pause(self, gen, seconds):
        """Wait before a retry in short steps: it ends as soon as the command is replaced or Companion stops."""
        end = self.clock() + seconds
        while self.current(gen) and self.clock() < end:
            await self.sleep(min(POLL, end - self.clock()))

    async def _send(self, service, data, context=None):
        entity = self.entity("climate.cabin_climate")
        if context is not None and not await self._permitted_now(context, entity):
            raise CommandError(self.tx("No permission to control this"), retry=False)
        try:
            await asyncio.wait_for(self._call("climate", service, {"entity_id": entity, **data}, context), 75)
        except asyncio.TimeoutError:
            raise CommandError("Command timed out") from None
        except asyncio.CancelledError:
            raise
        except Exception as error:  # noqa: BLE001 - HomeAssistantError and friends
            text = str(error)[:300] or type(error).__name__
            message, retry, in_use = explain(text)
            if message != text:
                message = f"{self.tx(message)} (Deepal: {text[:160]})"
            raise CommandError(message, retry=retry, in_use=in_use) from error

    async def _refresh(self, gen, wait_for=()):
        """Press "Refresh vehicle data" and wait briefly for a newer report, so START decisions use fresh data.
        A refresh that fails or times out never blocks the START: the usual checks still run on what is known.

        wait_for: logical ids whose own value a decision needs (F-02). The first newer report may not carry them (the
        car's report time can move on a partial report before the one with every field), so the wait goes on, within
        the same REFRESH_WAIT, until each has changed, or until REFRESH_SETTLE has passed since the first newer car
        report: then the refresh is complete and an unchanged value is recorded as measured at that report (_settled).
        A refresh whose newer report or settling time does not fall inside REFRESH_WAIT verifies nothing.
        Returns whether a newer report arrived, as before."""
        button = self.entity("button.refresh_vehicle_data")
        if self.hass.states.get(button) is None:
            return False
        before = self.report_time() or 0
        car_before = self.car_report_time()
        start = self.clock()
        values = {logical: self._state_text(logical) for logical in wait_for}
        try:
            await asyncio.wait_for(self.call("button", "press", {"entity_id": button}), 30)
        except asyncio.CancelledError:
            raise
        except Exception as error:  # noqa: BLE001
            self.log("refresh_error", error=str(error)[:200])
            return False
        deadline = self.clock() + REFRESH_WAIT
        answered = False
        newer = None  # (when Companion first saw a newer car report, that report's time): only the car's own report counts
        while self.current(gen) and self.clock() < deadline:
            answered = answered or (self.report_time() or 0) > before
            car = self.car_report_time()
            if newer is None and car is not None and (car_before is None or car > car_before):
                newer = (self.clock(), car)
            if answered and all(self._changed_since(logical, values[logical], start) for logical in wait_for):
                return True
            if newer is not None and self.clock() - newer[0] >= REFRESH_SETTLE:
                self._settled(wait_for, values, start, min(newer[1], self.clock()))
                return True
            await self.sleep(POLL)
        return answered or (self.report_time() or 0) > before

    def _settled(self, wait_for, values, since, report):
        """A completed refresh: record each needed value that is available and did not change as measured at the first
        newer car report. A value that changed is shown by its own change (measured_at); an unknown or unavailable
        value stays unverified."""
        for logical in wait_for:
            state = self.get(logical)
            if self._state_text(logical) is None or self._changed_since(logical, values[logical], since):
                continue
            changed = getattr(state, "last_changed", None)
            changed = changed.timestamp() if isinstance(changed, datetime) else None
            self._measured[logical] = (str(state.state), changed, report)

    def _state_text(self, logical):
        state = self.get(logical)
        return None if state is None or str(state.state).lower() in UNKNOWN_STATES else str(state.state)

    def _changed_since(self, logical, value, since):
        """True once the entity shows a value written after `since` that differs from `value` (a new measurement)."""
        state = self.get(logical)
        now_value = self._state_text(logical)
        if now_value is None or now_value == value:
            return False
        changed = getattr(state, "last_changed", None)
        return not isinstance(changed, datetime) or changed.timestamp() >= since - 1

    async def refresh_now(self, user=None):
        """The card's refresh button: ask the car for fresh data and wait for the new report. Never changes the climate."""
        button = self.entity("button.refresh_vehicle_data")
        if self.hass.states.get(button) is not None:
            self._require(user, [button], "You do not have permission to refresh this vehicle's data")
        fresh, throttled = False, False
        if self.stopped or self.state.get("status") in (*START_PHASES, *STOP_PHASES):
            throttled = True
        elif self.clock() - self._manual_refresh_at < MANUAL_REFRESH_GAP:
            throttled = True
        else:
            self._manual_refresh_at = self.clock()
            fresh = await self._refresh(self.gen)
        return {**self.snapshot(), "fresh": fresh, "throttled": throttled}

    def _refresh_later(self):
        """After an action: ask for one more refresh so every screen shows the result. Does not wait."""
        button = self.entity("button.refresh_vehicle_data")
        if self.stopped or self.hass.states.get(button) is None:
            return
        async def run():
            try:
                await asyncio.wait_for(self.call("button", "press", {"entity_id": button}), 30)
            except Exception:  # noqa: BLE001
                pass
        try:
            self._spawn(run())
        except Exception:  # noqa: BLE001
            pass

    async def _poke_refresh(self):
        """Ask the vehicle for a new report without waiting for it (the verify loop picks it up)."""
        button = self.entity("button.refresh_vehicle_data")
        if self.hass.states.get(button) is None:
            return
        try:
            await asyncio.wait_for(self.call("button", "press", {"entity_id": button}), 30)
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - verification continues on the normal vehicle updates
            pass

    async def _verify(self, gen, want_on, since):
        """Wait for a vehicle report newer than the command that shows the wanted state.
        The vehicle is asked for a fresh report shortly after the command and again while waiting, because
        the normal update interval can be longer than the verification time."""
        start = self.clock()
        deadline = start + self.config["verify_timeout"]
        next_poke = start + VERIFY_POKE_FIRST
        while self.current(gen):
            reading = self.climate()
            self.state["last_verify"] = self.clock()
            self.state["last_report"] = reading["report"]
            if reading["report"] is not None and reading["report"] >= since - REPORT_TOLERANCE and reading["on"] is want_on:
                return True
            if self.clock() >= deadline:
                return None if reading["on"] is None or reading["report"] is None or reading["report"] < since - REPORT_TOLERANCE else False
            if self.clock() >= next_poke:
                next_poke = self.clock() + VERIFY_POKE_EVERY
                await self._poke_refresh()
            await self.sleep(POLL)
        return None

    def _start_data(self, temperature):
        """The start command: the target together with the mode that turns the A/C on. Home Assistant refuses a mode the entity
        does not list, so an entity with other modes gets the temperature alone."""
        modes = (getattr(self.get("climate.cabin_climate"), "attributes", None) or {}).get("hvac_modes")
        mode = {"hvac_mode": ON_MODE} if not modes or ON_MODE in modes else {}
        return {"temperature": system_temperature(temperature, self.system_unit()), **mode}

    async def _run_start(self, gen, op, temperature, duration, context=None):
        async with self.lock:
            if not self.current(gen):
                return
            self.state["status"] = "STARTING"
            await self.persist()
            # with the battery gate on, the SOC itself must be measured recently, not only the car's report (F-02)
            opts = self.config["battery"]
            need = ("sensor.battery_level",) if opts["enabled"] and opts["block_start"] and not self.battery()["measured_fresh"] else ()
            fresh = await self._refresh(gen, wait_for=need)
            self.log("refreshed" if fresh else "refresh_no_new_report", op_id=op)
            if not self.current(gen):
                return
            blocked = self.battery_blocks()
            if blocked:  # the refreshed reading passes the same battery gate
                self.state["battery_block"] = {"reason": blocked, "time": self.clock(), "source": "refresh"}
                self.log("start_blocked", reason=blocked, source="refresh", op_id=op)
                await self.notify("battery", "Preconditioning not started", self.reason_text(blocked), key="battery_block")
                return await self._fail(gen, self.reason_text(blocked), "start")
            reading = self.climate()
            if not reading["available"]:
                return await self._fail(gen, "Vehicle unavailable", "start")
            if reading["on"] is True and reading["report"] is not None and self.clock() - reading["report"] < 600:
                # Already on (Deepal app, in the car, or an earlier command): do not send, do not claim ownership.
                self.state.update(status="ACTIVE" if self.state.get("owner") == "companion" else "INACTIVE", confirmed="on")
                self.log("already_on", op_id=op, owner=self.state.get("owner") or "external")
                if self.state.get("owner") != "companion":
                    self.state.update(requested=None, op_kind=None)
                await self.persist()
                return
            max_attempts = self.config["max_attempts"]
            for attempt in range(1, max_attempts + 1):
                if not self.current(gen):
                    return
                if attempt > 1:
                    blocked = self.battery_blocks()
                    if blocked:  # retries pass the same battery gate as the first attempt
                        self.state["battery_block"] = {"reason": blocked, "time": self.clock(), "source": "retry"}
                        self.log("start_blocked", reason=blocked, source="retry", op_id=op)
                        await self.notify("battery", "Preconditioning retry stopped", self.reason_text(blocked), key="battery_block")
                        return await self._fail(gen, self.reason_text(blocked), "start")
                    await self._refresh(gen)
                    if not self.current(gen):
                        return
                    fresh = self.climate()  # fresh state before every retry: never send a second ON blindly
                    if fresh["on"] is True and fresh["report"] and fresh["report"] >= self.state["last_command"] - REPORT_TOLERANCE:
                        return await self._confirmed_start(gen, op, temperature, duration, attempt, context)
                    if fresh["on"] is None:
                        return await self._unknown(gen, "Climate state cannot be read; not retrying", "start")
                    self.state.update(status="RETRYING_START")
                    await self.notify("retry", "Retrying preconditioning", "Attempt {0} of {1}", attempt, max_attempts, ongoing=True)
                    await self.persist()
                self.state.update(status="STARTING", attempts=attempt, last_command=self.clock())
                await self.persist()
                sent = self.state["last_command"]
                try:
                    await self._send("set_temperature", self._start_data(temperature), context)  # sets the target AND turns on
                except CommandError as error:
                    if not self.current(gen):
                        return
                    self.state["last_error"] = str(error)
                    self.log("start_error", op_id=op, attempt=attempt, error=str(error))
                    if not error.retry:
                        return await self._fail(gen, str(error), "start")
                    if attempt < max_attempts:
                        await self._pause(gen, self.config["retry_delay"])
                        continue
                    return await self._fail(gen, str(error), "start")
                if not self.current(gen):
                    return
                self.state["status"] = "VERIFYING_START"
                await self.persist()
                result = await self._verify(gen, True, sent)
                if not self.current(gen):
                    return
                if result:
                    return await self._confirmed_start(gen, op, temperature, duration, attempt, context)
                if attempt < max_attempts:
                    await self._pause(gen, self.config["retry_delay"])
            if self.current(gen):
                await self._unknown(gen, "Climate ON could not be confirmed by the vehicle", "start")

    async def _confirmed_start(self, gen, op, temperature, duration, attempt, context=None):
        now = self.clock()
        # The real activation moment is between the command and this report; the command time is the safe
        # (earliest) estimate, so the 15-minute window is never estimated longer than the vehicle's.
        begin = self.state.get("last_command") or now
        deadline = begin + MAX_SESSION_MIN * 60
        stop_at = begin + duration * 60 if duration < MAX_SESSION_MIN else None
        self.state.update(status="ACTIVE", confirmed="on", session_id=uuid.uuid4().hex[:12], session_start=begin, deadline=deadline,
                          stop_at=stop_at, owner="companion", last_start_ok=now, last_retries=attempt - 1, recheck_at=now + HOLD_SECONDS,
                          duration=duration)
        self.log("start_confirmed", op_id=op, session_id=self.state["session_id"], attempts=attempt, deadline=deadline, stop_at=stop_at,
                 schedule_id=self.state.get("schedule_id"))
        self._refresh_later()
        await self.notify("start_confirmed", "Preconditioning on", "Target {0} °C · auto-off by about {1} (estimated)", f"{temperature:g}", self.hm(min(x for x in (deadline, stop_at) if x)), ongoing=True)
        if self.state.get("schedule_id"):
            await self.notify("schedule_result", "Scheduled preconditioning started", "", key="schedule")
        await self.persist()
        comfort = self.state.get("comfort")  # chosen with the manual Start or stored in the plan
        if comfort:
            self.state["comfort_set"] = []
            self._spawn(self._apply_comfort(self.state.get("schedule_id"), dict(comfort), self.state["session_id"], context))

    # -- seats and steering wheel of a scheduled run (after the climate start is confirmed; never blocks the climate)
    def _level_of(self, logical):
        state = self.get(logical)
        try:
            return float(state.state)
        except (AttributeError, TypeError, ValueError):
            return None

    def _comfort_top(self, state):
        """The highest level one seat function offers (1-3), from the entity's own max."""
        try:
            return max(1, min(3, int(float((state.attributes or {}).get("max", 3)))))
        except (TypeError, ValueError):
            return 3

    def comfort_options(self):
        """What the plan editor may offer: only entities this car has. Seat values are the highest level (0 = none)."""
        def top(logical):
            state = self.get(logical)
            return 0 if state is None else self._comfort_top(state)
        return {"steering_wheel": self.get(COMFORT_WHEEL) is not None,
                **{seat: {"heat": top(heat), "vent": top(vent)} for seat, (heat, vent) in COMFORT_SEATS.items()}}

    def comfort_commands(self, comfort):
        """[(item, logical, domain, service, data)] for one plan's settings. A missing entity has domain None."""
        out, options = [], self.comfort_options()
        if comfort.get("steering_wheel"):
            missing = not options["steering_wheel"]
            out.append(("steering_wheel", COMFORT_WHEEL, None if missing else "switch", "turn_" + comfort["steering_wheel"], {}))
        for seat, (heat, vent) in COMFORT_SEATS.items():
            want = comfort.get(seat)
            if not want:
                continue
            kind, level = ("off", 0) if want == "off" else (want[:4], int(want[4:]))
            wanted, other = [], []
            for which, logical in (("heat", heat), ("vent", vent)):
                if not options[seat][which]:
                    if which == kind:
                        out.append((seat, logical, None, None, None))
                    continue
                if kind not in ("off", which) and not (self._level_of(logical) or 0) > 0:
                    continue  # the other function of this seat is already off: nothing to send
                entry = (seat, logical, "number", "set_value", {"value": min(level, options[seat][which]) if which == kind else 0})
                (wanted if which == kind else other).append(entry)
            out.extend(other + wanted)  # the old function off first: a car with one combined comfort mode cannot undo the wanted one
        return out

    def _comfort_already(self, service, logical, data):
        """True when the entity already reads what the plan asks for, so there is nothing to send and nothing to undo."""
        state = self.get(logical)
        if service in ("turn_on", "turn_off"):
            return getattr(state, "state", None) == ("on" if service == "turn_on" else "off")
        want = (data or {}).get("value")
        level = self._level_of(logical)
        return want is not None and level is not None and int(level) == want

    async def _comfort_call(self, domain, service, logical, data, context=None):
        """One seat or wheel command with one silent retry. Returns the error text, or None when it worked."""
        error = None
        for attempt in range(1, COMFORT_ATTEMPTS + 1):
            entity = self.entity(logical)
            if context is not None and not await self._permitted_now(context, entity):
                return self.tx("No permission to control this")
            try:
                await asyncio.wait_for(self._call(domain, service, {"entity_id": entity, **data}, context), 75)
                return None
            except asyncio.CancelledError:
                raise
            except Exception as err:  # noqa: BLE001 - a seat command never affects the climate
                error = (str(err) or type(err).__name__)[:200]
                if attempt < COMFORT_ATTEMPTS:
                    await self.sleep(min(COMFORT_RETRY, self.config["retry_delay"]))
        return error

    async def _apply_comfort(self, schedule_id, comfort, session_id, context=None):
        """Send each seat and wheel command, retry a failure once without any message, and record one result that the
        plan's last run shows. Every function switched on is remembered in the session (comfort_set), so the end of the
        session turns exactly those off again. A failure here never touches the climate session."""
        applied, failed, skipped, late = [], [], [], []
        for item, logical, domain, service, data in self.comfort_commands(comfort):
            if domain is None:
                skipped.append({"item": item, "reason": "missing"})
                continue
            if self.stopped or self.state.get("session_id") != session_id:
                skipped.append({"item": item, "reason": "session_ended"})
                continue
            if self._comfort_already(service, logical, data):
                # already like this before the session: this session did not switch it on, so its end leaves it alone
                applied.append(item)
                continue
            error = await self._comfort_call(domain, service, logical, data, context)
            if error is None:
                applied.append(item)
                if service == "turn_on" or (data or {}).get("value", 0) > 0:
                    entry = {"item": item, "logical": logical, "domain": domain}
                    if self.state.get("session_id") == session_id:
                        self.state.setdefault("comfort_set", []).append(entry)
                    else:
                        late.append(entry)  # the session ended while this was being sent: switched off again below
            else:
                _LOGGER.warning("Preconditioning %s: %s %s failed: %s", schedule_id or "manual start", self.entity(logical), service, error)
                failed.append({"item": item, "error": error})
        self.log("comfort_result", schedule_id=schedule_id, session_id=session_id, applied=sorted(set(applied)),
                 failed=failed, skipped=skipped)
        if late:
            await self._comfort_off(session_id, schedule_id, late, "session_ended")
        await self.persist()

    def _end_comfort(self, reason, context=None):
        """The session ends: switch off every seat and wheel function this session switched on, and nothing else."""
        items = self.state.pop("comfort_set", None)
        if items:
            self._spawn(self._comfort_off(self.state.get("session_id"), self.state.get("schedule_id"), list(items), reason, context))

    async def _comfort_off(self, session_id, schedule_id, items, reason, context=None):
        """Switch off what this session switched on. This is Companion's own clean-up: after a user's Stop it runs under
        that user where they may control the entity, and otherwise as Companion, so no seat or wheel is left heating."""
        off, failed = [], []
        for entry in {e["logical"]: e for e in items}.values():
            switch = entry["domain"] == "switch"
            own = context if context is not None and await self._permitted_now(context, self.entity(entry["logical"])) else None
            error = await self._comfort_call(entry["domain"], "turn_off" if switch else "set_value", entry["logical"], {} if switch else {"value": 0}, own)
            if error is None:
                off.append(entry["item"])
            else:
                _LOGGER.warning("Preconditioning %s: turning off %s failed: %s", schedule_id or "manual start", self.entity(entry["logical"]), error)
                failed.append({"item": entry["item"], "error": error})
        self.log("comfort_off", schedule_id=schedule_id, session_id=session_id, reason=reason, off=sorted(set(off)), failed=failed)
        await self.persist()

    async def set_comfort(self, area, kind, value, *, user=None, context=None):
        """Change one seat or steering wheel function of the running session from the card popup's buttons.

        The command goes to the car at once and is booked on the session, so its end switches off only what is still on.
        area: a seat key or "steering_wheel"; kind: heat/vent for a seat; value: 0-3, or 0/1 for the wheel.
        """
        if self.state.get("owner") != "companion" or not self.state.get("session_id"):
            raise ValueError("Start preconditioning before changing the seats")
        options = self.comfort_options()
        try:
            value = int(value)
        except (TypeError, ValueError):
            raise ValueError("Invalid seat level") from None
        commands, choice = [], {}
        if area == "steering_wheel":
            if kind not in (None, "") or not options["steering_wheel"]:
                raise ValueError("Invalid steering wheel setting")
            commands.append(("steering_wheel", COMFORT_WHEEL, "switch", "turn_on" if value else "turn_off", {}))
            choice["steering_wheel"] = "on" if value else "off"
        else:
            if area not in COMFORT_SEATS or kind not in ("heat", "vent") or not options[area][kind]:
                raise ValueError("Invalid seat setting")
            level = max(0, min(value, options[area][kind]))
            heat, vent = COMFORT_SEATS[area]
            logical, other = (heat, vent) if kind == "heat" else (vent, heat)
            other_kind = "vent" if kind == "heat" else "heat"
            if level and options[area][other_kind] and (self._level_of(other) or 0) > 0:
                commands.append((area, other, "number", "set_value", {"value": 0}))  # the other function first: one comfort per seat
            commands.append((area, logical, "number", "set_value", {"value": level}))
            choice[area] = f"{kind}{level}" if level else "off"
        self._require(user, [self.entity(logical) for _, logical, _, service, data in commands if not self._comfort_already(service, logical, data)],
                      "You do not have permission to control the seats or steering wheel of this vehicle")
        errors = []
        for item, logical, domain, service, data in commands:
            if self._comfort_already(service, logical, data):
                continue  # already like that: nothing to send and nothing changes on the session
            error = await self._comfort_call(domain, service, logical, data, context)
            if error:
                errors.append(error)
                continue
            held = [e for e in self.state.setdefault("comfort_set", []) if e.get("logical") != logical]
            if service == "turn_on" or (data or {}).get("value", 0) > 0:
                held.append({"item": item, "logical": logical, "domain": domain})
            self.state["comfort_set"] = held
        if errors:
            raise ValueError(errors[0])
        self.state["comfort"] = {**(self.state.get("comfort") or {}), **choice}
        await self.persist()
        return self.snapshot()

    async def _run_stop(self, gen, op, context=None):
        async with self.lock:
            if not self.current(gen):
                return
            self.state["status"] = "STOPPING"
            await self.persist()
            await self._refresh(gen)  # fresh data before deciding whether a STOP is needed at all
            if not self.current(gen):
                return
            max_attempts = self.config["max_attempts"]
            for attempt in range(1, max_attempts + 1):
                if not self.current(gen):
                    return
                reading = self.climate()  # recheck before each attempt; no STOP if the car is already off
                if reading["on"] is False and reading["report"] and reading["report"] >= (self.state.get("last_command") or 0):
                    return await self._confirmed_stop(gen, op, attempt, sent=False, context=context)
                if attempt > 1:
                    await self._refresh(gen)  # fresh data first: the car may already be off
                    if not self.current(gen):
                        return
                    reading = self.climate()
                    if reading["on"] is False and reading["report"] and reading["report"] >= (self.state.get("last_command") or 0) - REPORT_TOLERANCE:
                        return await self._confirmed_stop(gen, op, attempt, sent=True, context=context)
                    self.state["status"] = "RETRYING_STOP"
                    await self.notify("retry", "Retrying stop", "Attempt {0} of {1}", attempt, max_attempts, ongoing=True)
                self.state.update(status="STOPPING", attempts=attempt, last_command=self.clock())
                await self.persist()
                sent = self.state["last_command"]
                try:
                    # Deepal Alternative does not advertise TURN_OFF (supported_features=1), so HA rejects climate.turn_off.
                    await self._send("set_hvac_mode", {"hvac_mode": "off"}, context)
                except CommandError as error:
                    if not self.current(gen):
                        return
                    self.state["last_error"] = str(error)
                    self.log("stop_error", op_id=op, attempt=attempt, error=str(error))
                    if error.in_use:  # someone is driving: the climate now belongs to the driver
                        return await self._handed_over(gen, op)
                    if not error.retry or attempt == max_attempts:
                        return await self._fail(gen, str(error), "stop")
                    await self._pause(gen, self.config["retry_delay"])
                    continue
                self.state["status"] = "VERIFYING_STOP"
                await self.persist()
                result = await self._verify(gen, False, sent)
                if not self.current(gen):
                    return
                if result:
                    return await self._confirmed_stop(gen, op, attempt, sent=True, context=context)
                if attempt < max_attempts:
                    await self._pause(gen, self.config["retry_delay"])
            if self.current(gen):
                await self._unknown(gen, "Climate OFF could not be confirmed by the vehicle", "stop")

    async def _confirmed_stop(self, gen, op, attempt, sent, context=None):
        now = self.clock()
        reason = self.state.get("stop_reason")
        self.log("stop_confirmed", op_id=op, session_id=self.state.get("session_id"), attempts=attempt, command_sent=sent, reason=reason)
        self._end_comfort(reason or "stopped", context)
        self.end_session("INACTIVE", now)
        self.state.update(last_stop_ok=now, last_retries=attempt - 1)
        self._refresh_later()
        title = "Climate stopped by battery protection" if reason == "battery" else "Preconditioning stopped"
        await self.notify("battery" if reason == "battery" else "stop_confirmed", title, "", end=True)
        await self.persist()

    async def _handed_over(self, gen, op, reason="The car is being driven"):
        if not self.current(gen):
            return
        self.log("handed_over", op_id=op, reason=reason, session_id=self.state.get("session_id"))
        await self.notify("session_ended", "Preconditioning handed over to the driver",
                          "{0}, so Companion stopped managing the climate and sent no further commands.", self.tx(reason), end=True)
        self.end_session("INACTIVE", self.clock())
        await self.persist()

    def end_session(self, status, now):
        self.state.pop("session_odometer", None)
        # A driver who took over keeps the seats as they are; the normal ends switch them off first (_end_comfort).
        self.state.pop("comfort", None)
        self.state.pop("comfort_set", None)
        self.state.update(status=status, confirmed="off", requested=None, op_kind=None, session_start=None, deadline=None, stop_at=None,
                          owner=None, recheck_at=None, session_id=None, schedule_id=None, missed_stop=False, stop_reason=None)
        self.state.pop("unknown_kind", None)

    async def _fail(self, gen, error, kind, schedule_note=True):
        if not self.current(gen):
            return
        error = self.tx(error)
        self.state.update(status="FAILED", last_error=error, last_failure={"time": self.clock(), "kind": kind, "error": error})
        self.log(kind + "_failed", op_id=self.state["op_id"], error=error)
        await self.notify("failure", "Preconditioning start failed" if kind == "start" else "Preconditioning stop failed", error, end=True)
        if schedule_note and self.state.get("schedule_id"):
            await self.notify("schedule_result", "Scheduled preconditioning failed", error, key="schedule")
        if kind == "start" and self.state.get("owner") != "companion":
            self.state.update(requested=None, op_kind=None)
        await self.persist()

    async def _unknown(self, gen, error, kind):
        if not self.current(gen):
            return
        error = self.tx(error)
        self.state.update(status="UNKNOWN", last_error=error, last_failure={"time": self.clock(), "kind": kind, "error": error})
        if kind == "start":
            # A START that may have worked owns a provisional session so its STOP obligation is still kept.
            begin = self.state.get("last_command") or self.clock()
            dur = self.state.get("pending_duration") or MAX_SESSION_MIN
            self.state.update(owner="companion", session_start=begin, deadline=begin + MAX_SESSION_MIN * 60,
                              stop_at=begin + dur * 60 if dur < MAX_SESSION_MIN else None, duration=dur)
        self.log(kind + "_unknown", op_id=self.state["op_id"], error=error)
        await self.notify("unknown", "Climate state unknown", error, end=True)
        await self.persist()

    # -- monitoring and schedules (every 15 s)
    async def _tick_cb(self, _now=None):
        if not self.stopped:
            try:
                await self.tick()
            except Exception:  # noqa: BLE001
                _LOGGER.exception("Preconditioning tick failed")

    async def tick(self):
        if self.lock.locked() or self.state["status"] in START_PHASES | STOP_PHASES:
            return
        now, changed = self.clock(), False
        reading = self.climate()
        owned = self.state.get("owner") == "companion" and self.state.get("session_start")
        if owned:
            fresh_off = reading["on"] is False and reading["report"] and reading["report"] > (self.state.get("last_command") or 0) and \
                (not self.state.get("recheck_at") or now >= self.state["recheck_at"])
            if fresh_off:  # vehicle switched off on its own (15-minute limit or earlier)
                self.log("auto_shutdown", session_id=self.state.get("session_id"), observed=reading["report"], before_deadline=reading["report"] < self.state["deadline"])
                await self.notify("session_ended", "Preconditioning ended", "The vehicle turned the climate off.", end=True)
                self._end_comfort("auto_shutdown")
                self.end_session("INACTIVE", now)
                await self.persist()
                return
            if await self._stop_still_on(reading):
                return
            if self.state["status"] == "UNKNOWN" and reading["on"] is True and reading["report"] and reading["report"] > (self.state.get("last_command") or 0)                     and self._unconfirmed_kind() != "stop":  # ON after an unconfirmed STOP is never shown as a normal session
                self.state.update(status="ACTIVE", confirmed="on")
                changed = True
            odo = self.get("sensor.total_odometer")
            try:
                odo_value = float(odo.state)
            except (AttributeError, TypeError, ValueError):
                odo_value = None
            if odo_value is not None:
                start_odo = self.state.setdefault("session_odometer", odo_value)
                if odo_value - start_odo >= 0.5:  # the car moved during the session: the driver is in charge now
                    self.state.pop("session_odometer", None)
                    return await self._handed_over(self.gen, self.state.get("op_id"), "The car started moving")
            if self.config["battery"]["enabled"] and self.config["battery"]["auto_stop"] and reading["on"] is not False:
                b = self.battery()
                skip = b["charging"] and not self.config["battery"]["while_charging"]
                if b["fresh"] and b["soc"] <= b["threshold"] and not skip:
                    self.log("battery_stop", soc=b["soc"], threshold=b["threshold"], session_id=self.state.get("session_id"))
                    await self.notify("battery", "Battery protection", "Battery at {0} % — stopping climate", f"{b['soc']:g}", key="battery_stop")
                    await self.request_stop(source="battery", reason="battery")
                    return
            due = self.state.get("stop_at") and now >= self.state["stop_at"]
            limit = now >= self.state["deadline"]
            failed_at = (self.state.get("last_failure") or {}).get("time", 0) if self.state["status"] == "FAILED" else 0
            if (due or limit) and now - failed_at < 300:
                pass  # an automatic stop just failed: wait 5 minutes before asking again (no retry storm)
            elif due or limit:
                if reading["on"] is True or (reading["on"] is not False and due):
                    await self.request_stop(source="duration" if due else "limit", reason="duration" if due else "limit")
                    return
                if reading["on"] is None and limit and self.state["status"] != "UNKNOWN":
                    self.state.update(status="UNKNOWN", last_error=self.tx("Climate state cannot be confirmed after the 15-minute limit"))
                    await self.notify("unknown", "Climate state unknown", self.state["last_error"], end=True)
                    changed = True
                if limit and now - self.state["deadline"] > 3600:  # give up holding a session nobody can verify
                    self.log("session_abandoned", session_id=self.state.get("session_id"))
                    self._end_comfort("session_abandoned")  # its seats and wheel are switched off like any other end
                    kind = self._unconfirmed_kind()
                    self.end_session("UNKNOWN", now)
                    self.state["unknown_kind"] = kind  # end_session clears op_kind; a later car report resolves by it
                    changed = True
        else:
            if self.state["status"] == "UNKNOWN" and await self._auto_resolve(reading, now):
                return
            if reading["on"] is not None and self.state.get("confirmed") != ("on" if reading["on"] else "off"):
                if reading["on"] and self.state.get("confirmed") is not None:
                    self.log("external_on")  # Deepal app or in-car: never stopped automatically here
                self.state["confirmed"] = "on" if reading["on"] else "off"
                changed = True
        changed = await self.run_schedules(now) or changed
        if changed:
            await self.persist()

    # -- an UNKNOWN status resolved by a later report of the car itself (read-only: never sends a command)
    def _unconfirmed_kind(self):
        """'start' or 'stop': the command whose result the car did not confirm."""
        kind = self.state.get("op_kind")
        if kind in ("start", "stop"):
            return kind
        requested = self.state.get("requested")
        if requested in ("on", "off"):
            return "start" if requested == "on" else "stop"
        failure = self.state.get("last_failure") if isinstance(self.state.get("last_failure"), dict) else {}
        kind = self.state.get("unknown_kind") or failure.get("kind")
        return kind if kind in ("start", "stop") else "start"

    def _fresh_car_report(self, reading):
        """The car's own report time if it shows on/off and is newer than the unconfirmed command, else None.
        The HA write-time fallback of report_time() never counts here."""
        report = reading.get("car_report")
        if reading.get("on") is None or not report:
            return None
        failure = self.state.get("last_failure") if isinstance(self.state.get("last_failure"), dict) else {}
        since = self.state.get("last_command") or failure.get("time") or 0
        return report if report > since else None

    async def _stop_still_on(self, reading):
        """A STOP the car did not confirm, and a newer car report says ON: an error, never cleared silently."""
        if self.state["status"] != "UNKNOWN" or self._unconfirmed_kind() != "stop" or reading.get("on") is not True                 or self._fresh_car_report(reading) is None:
            return False
        gen = self.gen
        self.state["confirmed"] = "on"
        # new last_failure: a dismissal does not hide it; one phone message only (no extra schedule message)
        await self._fail(gen, "Climate is still on – the stop did not work", "stop", schedule_note=False)
        return True

    async def _auto_resolve(self, reading, now):
        """UNKNOWN without an owned session: a newer car report settles it (start: on or off; stop: off)."""
        report = self._fresh_car_report(reading)
        if report is None:
            return False
        if await self._stop_still_on(reading):
            return True
        kind, observed = self._unconfirmed_kind(), "on" if reading["on"] else "off"
        self.log("auto_resolved", command=kind, observed=observed, report=report, owner="external" if reading["on"] else None)
        self.end_session("INACTIVE", now)
        self.state.update(confirmed=observed, last_error=None)
        await self.persist()
        return True

    async def run_schedules(self, now):
        if not self.config["scheduling_enabled"]:
            return False
        tz = self.tz()
        changed = False
        fired = self.state.setdefault("fired", {})
        for schedule in self.config["schedules"]:
            if not schedule["enabled"]:
                continue
            for begin, _end, key in occurrences(schedule, tz, now - 2 * 86400, now + 1):
                if key in fired or begin < schedule["updated"]:
                    continue
                fired[key] = now  # recorded before acting: a restart can never run it twice
                changed = True
                if now - begin > START_GRACE:
                    self.log("schedule_missed", schedule_id=schedule["id"], run_key=key, due=begin)
                    await self.notify("schedule_result", "Scheduled preconditioning missed", "Home Assistant was not running at the start time.", key="schedule")
                    continue
                busy = self.state["status"] in START_PHASES | STOP_PHASES or (self.state.get("owner") and self.state.get("session_start"))
                if busy:
                    self.log("schedule_skipped", schedule_id=schedule["id"], run_key=key, reason="busy")
                    continue
                if self.climate()["on"] is True:
                    self.log("schedule_skipped", schedule_id=schedule["id"], run_key=key, reason="already_on")
                    continue
                blocked = self.battery_blocks()
                if blocked in ("battery_stale", "battery_unavailable"):
                    blocked = None  # decided after the refresh that runs before every START
                if blocked:
                    self.log("schedule_skipped", schedule_id=schedule["id"], run_key=key, reason=blocked)
                    await self.notify("battery", "Scheduled preconditioning skipped", self.reason_text(blocked), key="battery_block")
                    continue
                temperature = schedule["temperature"]
                intel = schedule.get("intelligent")
                if intel and intel["enabled"]:
                    if not (await self._intelligent_verdict(schedule, key, intel))["activate"]:
                        continue  # an expected, successful evaluation: not a failure, and the schedule stays on for its next run
                    temperature, now = intel["target"], self.clock()
                remaining = max(1, min(schedule["duration"], int((begin + schedule["duration"] * 60 - now) // 60) or 1))
                await self.request_start(temperature, remaining, source="schedule", schedule_id=schedule["id"], run_key=key,
                                         comfort=schedule.get("comfort"))
            if schedule["repeat"] == "once" and any(k.startswith(schedule["id"] + "@") for k in fired):
                schedule["enabled"] = False
                await self.db("put", self.runtime.vehicle, "precondition_config", self.config)
                changed = True
        cutoff = now - 3 * 86400
        for key in [k for k, v in fired.items() if v < cutoff]:
            del fired[key]
        return changed

    async def recover(self):
        """After a restart: never replay START; keep STOP obligations; resolve unfinished operations."""
        async with self.lock:
            status = self.state["status"]
            if status in START_PHASES:
                self.log("recovered", previous=status, action="start not replayed")
                begin = self.state.get("last_command")
                if begin:
                    dur = self.state.get("pending_duration") or MAX_SESSION_MIN
                    self.state.update(owner="companion", session_start=begin, deadline=begin + MAX_SESSION_MIN * 60,
                                      stop_at=begin + dur * 60 if dur < MAX_SESSION_MIN else None)
                self.state.update(status="UNKNOWN", last_error=self.tx("Interrupted by a restart; checking the vehicle"))
            elif status in STOP_PHASES:
                self.log("recovered", previous=status, action="stop resumed")
                self.state["status"] = "UNKNOWN"
                self.state["missed_stop"] = True
            await self.persist()
        if self.state.get("missed_stop") and self.climate()["on"] is not False:
            await self.request_stop(source="recovery", reason=self.state.get("stop_reason") or "recovery")
        await self.tick()

    # -- notifications (existing Companion notification engine and its Mobile App transport)
    async def notify(self, event, title, message, *args, ongoing=False, end=False, key="status"):
        entry, self._last_logged = self._last_logged, None  # the activity entry written for this very event
        title, message = self.tx(title, *args), self.tx(message, *args)
        opts = self.config["notify"]
        engine = getattr(self.runtime, "notifications", None)
        devices = self.devices()
        if not opts["enabled"] or not devices or not opts["events"].get(event):
            return
        if engine is not None and not engine.config.get("enabled", True):
            return  # global notification switch off
        send = self.notifier or (engine.send_to_recipient if engine else None)
        if send is None:
            return
        # stable (updates replace, no duplicates) and within the 64-byte APNs collapse-id limit: a longer tag is rejected by Apple
        from .notifications import notification_tag
        tag = notification_tag(self.runtime.vehicle, "precondition_" + key)
        data = {"tag": tag, "group": "deepal_companion_precondition", "notification_icon": "mdi:fan"}
        if ongoing and key == "status" and self.state.get("owner") == "companion":
            data["actions"] = [{"action": self.stop_token(), "title": self.tx("Stop")}]  # the ongoing view itself is Live climate
        payload = {"title": title, "message": message or title, "data": data}
        deliveries = []
        for device in devices:
            try:
                await send(device, payload)
                deliveries.append({"device": device, "status": "accepted"})
            except Exception as error:  # noqa: BLE001 - delivery failure never affects the command
                deliveries.append({"device": device, "status": "error", "error": str(error)[:200]})
                self.log("notify_error", device=device, error=str(error)[:200])
        # the entry of this very event: same kind first, otherwise the entry logged just before this message
        target = next((item for item in reversed(self._activity) if item["kind"] == event and not item["deliveries"]), None)
        if target is None and entry is not None and not entry["deliveries"] and any(item is entry for item in self._activity):
            target = entry
        if target is None:  # a message without a matching event (for example a retry warning)
            target = {"kind": event, "title": title, "severity": "info", "icon": "mdi:fan-clock", "message": message, "deliveries": []}
            self._activity.append(target)
        target["deliveries"] = deliveries

    async def test_notification(self):
        """Send one example message to the chosen phones, like the other Companion notification tests."""
        from .notifications import notification_tag
        devices = self.devices()
        if not devices:
            raise ValueError(self.tx("Choose a phone first"))
        engine = getattr(self.runtime, "notifications", None)
        send = self.notifier or (engine.send_to_recipient if engine else None)
        if send is None:
            raise ValueError(self.tx("Notifications are still starting. Try again in a moment."))
        payload = {"title": self.tx("Preconditioning on"), "message": self.tx("Test · target {0} °C · auto-off within 15 min", f"{self.config['default_temperature']:g}"),
                   "data": {"tag": notification_tag(self.runtime.vehicle, "precondition_test", test=True), "group": "deepal_companion_precondition",
                            "notification_icon": "mdi:fan"}}
        deliveries = []
        for device in devices:
            try:
                await send(device, payload)
                deliveries.append({"device": device, "status": "accepted"})
            except Exception as error:  # noqa: BLE001
                deliveries.append({"device": device, "status": "error", "error": str(error)[:200]})
        self._activity.append({"kind": "test", "title": self.tx("Preconditioning test notification"), "severity": "info", "icon": "mdi:fan",
                               "message": payload["message"], "deliveries": deliveries})
        await self.persist()
        return {"deliveries": deliveries}

    def stop_token(self):
        """This vehicle's and this session's own Stop token.

        The vehicle part stops one car's notification from stopping another car. The session part stops a notification
        left over from an earlier session (or a delayed tap) from stopping the session running now.
        """
        from .notifications import vehicle_key
        token = ACTION_STOP + "_" + vehicle_key(self.runtime.vehicle)
        session = self.state.get("session_id")
        return token + "_" + str(session) if session else token

    def _stop_button_live(self, action):
        """Whether this Stop button may still act: its session is running and its notifications are still switched on."""
        engine = getattr(self.runtime, "notifications", None)
        return (isinstance(action, str) and action == self.stop_token() and self.state.get("owner") == "companion"
                and bool(self.state.get("session_id")) and bool(self.config["notify"]["enabled"])
                and (engine is None or engine.config.get("enabled", True)))

    async def _action_event(self, event):
        action = event.data.get("action")
        if not self._stop_button_live(action):
            return
        from .notifications import action_user, permitted
        user = await action_user(self.hass, getattr(event, "context", None))
        if not permitted(user, self.entity("climate.cabin_climate"), "control") or not self._stop_button_live(action):
            return
        await self.request_stop(source="notification", user=user, context=event.context)

    # -- helpers
    def system_unit(self):
        """The Home Assistant temperature unit the climate service reads (degrees C when unknown)."""
        return getattr(getattr(getattr(self.hass, "config", None), "units", None), "temperature_unit", "\u00b0C")

    def tz(self):
        from zoneinfo import ZoneInfo
        try:
            return ZoneInfo(self.hass.config.time_zone)
        except Exception:  # noqa: BLE001
            return ZoneInfo("UTC")

    def hm(self, ts):
        return datetime.fromtimestamp(ts, self.tz()).strftime("%H:%M")

    def tx(self, text, *args):
        """A fixed text in the Home Assistant language (phone_text/<lang>.json); {0}, {1}… are filled from args."""
        out = tr(self.hass, text) if isinstance(text, str) else text
        for index, value in enumerate(args):
            out = str(out).replace("{%d}" % index, str(value))
        return out

    def reason_text(self, reason):
        return self.tx({"battery_low": "Battery is at or below the protection level.",
                        "battery_stale": "Battery level is not current, so protection blocked it.",
                        "battery_unavailable": "Battery level is unavailable, so protection blocked it.",
                        "already_on": "Climate is already on, so nothing was changed.",
                        "already_active": "A preconditioning session is already running.",
                        "duration": "Planned duration reached.", "battery": "Stopped by battery protection.", "manual": "Stopped by you.",
                        "schedule": "Stopped by the schedule.", "recovery": "Recovered after a Home Assistant restart.",
                        "busy": "Another session was running.", **INTEL_REASONS}.get(reason, reason))

    def snapshot(self):
        now, tz = self.clock(), self.tz()
        upcoming = []
        for schedule in self.config["schedules"]:
            nxt = next_run(schedule, tz, now) if self.config["scheduling_enabled"] else None
            last = next((h for h in self.history if h.get("schedule_id") == schedule["id"] and h["kind"] in
                         ("start_confirmed", "start_failed", "start_unknown", "schedule_missed", "schedule_skipped", "start_blocked", "intelligent_skipped")), None)
            comfort = None
            if last and last["kind"] == "start_confirmed" and last.get("session_id"):
                comfort = next((h for h in self.history if h.get("kind") == "comfort_result" and h.get("session_id") == last["session_id"]), None)
            upcoming.append({"id": schedule["id"], "next_start": nxt and nxt[0], "next_stop": nxt and nxt[1], "last": last, "comfort": comfort})
        reading = self.climate()
        state = {k: v for k, v in self.state.items() if k != "fired"}
        remaining = None
        if state.get("session_start") and state.get("owner"):
            ends = [x for x in (state.get("deadline"), state.get("stop_at")) if x]
            remaining = max(0, min(ends) - now) if ends else None  # stored state without an end time must not break the status call
        config = deepcopy(self.config)
        config["notify"]["devices"] = self.devices()
        live = getattr(getattr(self.runtime, "notifications", None), "config", {}).get("live_climate", {})
        return {"config": config, "live_climate": bool(live.get("enabled")), "global_notifications": bool(getattr(getattr(self.runtime, "notifications", None), "config", {}).get("enabled", True)), "state": state, "climate": reading, "battery": {**self.battery(), "blocked": self.battery_blocks()},
                "upcoming": upcoming, "comfort_options": self.comfort_options(),
                "cabin": self.cabin(), "intelligent_limits": {"target": list(INTEL_TARGET), "threshold": list(INTEL_THRESHOLD), "step": 0.5, "max_age": CABIN_MAX_AGE}, "history": self.history[:HISTORY_LIMIT], "estimated_remaining": remaining, "max_minutes": MAX_SESSION_MIN, "now": now}

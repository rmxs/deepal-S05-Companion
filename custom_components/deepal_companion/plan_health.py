"""Charge plan health and diagnostics for one vehicle.

Read-only: nothing here sends a command to the car. The plan list comes from the
Deepal Alternative coordinator (the same data its entities use). The log is built
here, with nothing recorded inside Deepal Alternative: it follows the service calls, the plan
entities and the car's plan list, so a switch that disagrees with the car can be traced.
"""
from __future__ import annotations

import logging
import re
import time
from collections import deque
from datetime import timedelta

from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_track_state_change_event, async_track_time_interval
from homeassistant.helpers.storage import Store

from .const import PLAN_SIGNAL
from .health import Msg, item

TIME = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

PLACEHOLDER_ID = "1"   # the id of every plan saved in the Deepal app or on the car (not unique: a new save adds another)
RETENTION = 7 * 86400  # the plan log keeps seven days
MAX_ROWS = 2000        # safety cap on memory, far above a week of normal use
VIEW_LIMIT = 500       # newest entries sent to the page
SAVE_DELAY = 30        # seconds to wait before writing the log, so a burst is saved once
_LOGGER = logging.getLogger(__name__)
SUFFIXES = {"switch": "_charge_schedule", "enabled": "_charge_schedule_enabled",
            "start": "_charge_schedule_start", "end": "_charge_schedule_end",
            # The Deepal Alternative "Charge schedule to full" switch (S05 PHEV). Its unique id and translation key are
            # "charge_schedule_full", whatever language Home Assistant names the entity in.
            "full": "_charge_schedule_full"}
NO_VALUE = ("unknown", "unavailable", "none", "None", "null", "")
REQUEST_GRACE = 180    # seconds a requested plan may take to show in the car's report before it counts as a difference
WATCHED_SERVICES = {("deepal", "set_charge_schedule"), ("switch", "turn_on"), ("switch", "turn_off"),
                    ("switch", "toggle"), ("time", "set_value")}


def hhmm(value):
    text = str(value or "").strip()
    if text.isdigit() and len(text) == 3:
        text = text.zfill(4)
    return text[:2] + ":" + text[2:4] if len(text) == 4 and text.isdigit() else text


def entity_time(state):
    """HH:MM from a Home Assistant time state such as 01:00:00, or None when it has no usable value."""
    text = getattr(state, "state", None)
    return text[:5] if isinstance(text, str) and len(text) >= 5 and text[2] == ":" else None


def plan_entities(hass, device_id):
    """Map the plan entities of this vehicle's Deepal Alternative device."""
    found = {}
    if not device_id:
        return found
    for entry in er.async_get(hass).entities.values():
        if entry.device_id != device_id or entry.platform != "deepal" or not entry.unique_id:
            continue
        for key, suffix in SUFFIXES.items():
            if entry.unique_id.endswith(suffix) and key not in found:
                found[key] = entry.entity_id
    return found


def find_source(hass, entities):
    """Return (coordinator, car_id) of the Deepal Alternative vehicle behind these entities."""
    switch = entities.get("switch")
    entry = er.async_get(hass).async_get(switch) if switch else None
    unique = getattr(entry, "unique_id", "") or ""
    car_id = unique[len("deepal_"):-len(SUFFIXES["switch"])] if unique.startswith("deepal_") else None
    if not car_id:
        return None, None
    for config in hass.config_entries.async_entries("deepal"):
        coordinator = getattr(getattr(config, "runtime_data", None), "coordinator", None)
        if coordinator is not None and any(v.car_id == car_id for v in getattr(coordinator, "vehicles", [])):
            return coordinator, car_id
    return None, None


def read_plans(coordinator, car_id):
    """Plans the car reports, in the car's own order, or None when the list is not available."""
    condition = (getattr(coordinator, "data", None) or {}).get(car_id)
    raw = (((getattr(condition, "raw_data", None) or {}).get("charge")) or {}).get("chargePlanList")
    if not isinstance(raw, list):
        # A vehicle that reports over MQTT keeps no raw app data; the app's plan list is copied into the battery
        # section instead. The car always lists its default plan, so an empty list means "not loaded yet".
        raw = getattr(getattr(condition, "battery", None), "charge_plans", None)
        if not isinstance(raw, list) or not raw:
            return None
    plans = []
    for plan in raw:
        if not isinstance(plan, dict) or plan.get("planId") is None:
            continue
        plan_id = str(plan["planId"])
        plans.append({"id": plan_id, "active": str(plan.get("isValid")).lower() in ("1", "true"),
                      "start": hhmm(plan.get("startTime")), "end": hhmm(plan.get("endTime")),
                      # Kept for older pages: id 1 is the app/car plan, not a placeholder.
                      "placeholder": plan_id == PLACEHOLDER_ID,
                      "source": "app_or_car" if plan_id == PLACEHOLDER_ID else "home_assistant",
                      "index": len(plans), "followed": not plans})
    return plans


def plan_key(plan):
    """Identity of a plan in the log: id plus times (no end = until full). The state is not part of it.

    The id alone is not unique (every app or car save uses id 1), so the times tell the records apart.
    The cloud only accepts the id in delete and on/off commands, so this key is for display, never a command target.
    """
    return (plan["id"], plan["start"], plan["end"] or "full")


def analyse(plans, switch_state):
    """Facts about the plan list: the plan the car and the app follow, how many are active, and whether HA agrees.

    The car and the app follow only the first entry. Later entries are older records the cloud kept; one that is
    still active is reported, because nothing can switch it off from Home Assistant.
    """
    shown = plans[0] if plans else None
    active = [p for p in plans if p["active"]]
    older_active = [p for p in plans[1:] if p["active"]]
    ha_on = switch_state == "on"
    return {"shown": shown, "active": active, "older_active": older_active, "real": len(plans),
            "mismatch": bool(shown) and switch_state in ("on", "off") and ha_on != bool(shown["active"])}


def _minutes(text):
    try:
        hours, minutes = str(text).split(":")
        return int(hours) * 60 + int(minutes)
    except (TypeError, ValueError):
        return None


def describe_plan(switch, start, end, full, plans, full_supported):
    """The one authoritative reading of the charge plan, shared by every surface (card, Control Center, agenda, Health).

    switch: state of the schedule switch; start/end: the time entities as HH:MM or None; full: state of the Deepal
    "Charge schedule to full" switch or None when this car has none; plans: the car's own plan list or None.
    Returns kind (disabled, fixed, overnight, until_full, start_only, unknown), enabled (True/False/None), start, end,
    until_full (True/False/None), full_supported/full_available, and until_full_source (switch, car, None).

    Until full means the plan has a start and the car reports no end. It is never a battery percentage limit and no end
    time is ever invented for it. A car without the switch still reports it through its plan list (no end), but then it
    is only "start_only" (the capability to change it is unknown), never a made-up end.
    """
    shown = plans[0] if plans else None
    enabled = True if switch == "on" else False if switch == "off" else (bool(shown["active"]) if shown else None)
    if shown:
        start, end = shown["start"] or start, shown["end"] or None
    available = bool(full_supported) and full in ("on", "off")
    if available:
        until_full, source = full == "on", "switch"
    elif shown and shown["start"]:
        until_full, source = (False, "car") if shown["end"] else (None if not full_supported else True, "car")
    else:
        until_full, source = None, None
    if until_full:
        end = None  # the car reports no cutoff: show none
    if enabled is None and not start:
        kind = "unknown"
    elif enabled is False:
        kind = "disabled"
    elif until_full:
        kind = "until_full"
    elif start and end:
        a, b = _minutes(start), _minutes(end)
        kind = "overnight" if a is not None and b is not None and b < a else "fixed"
    elif start:
        kind = "start_only"
    else:
        kind = "unknown"
    return {"kind": kind, "enabled": enabled, "start": start or None, "end": end or None, "until_full": until_full,
            "until_full_source": source, "full_supported": bool(full_supported), "full_available": available}


def full_disagrees(plan, shown):
    """True when the Until full switch says one thing and the car's own plan list the other (end time present or not)."""
    return bool(plan and shown and shown["start"] and plan.get("until_full_source") == "switch"
                and bool(shown["end"]) == bool(plan["until_full"]))


def requested_plan(rows, entities):
    """The newest plan Home Assistant asked for (from the plan log): enabled, start, end and, when the Until full
    switch was used in the same request, until_full. None when nothing was requested."""
    schedule = next((r for r in rows if r.get("event") == "service" and r.get("service") == "deepal.set_charge_schedule"), None)
    if schedule is None:
        return None
    data = schedule.get("data") or {}
    out = {"time": schedule["time"], "enabled": data.get("enabled"), "start": hhmm(data.get("start_time")) or None,
           "end": hhmm(data.get("end_time")) or None, "until_full": None}
    full_entity = entities.get("full")
    if full_entity:
        call = next((r for r in rows if r.get("event") == "service" and r.get("service") in ("switch.turn_on", "switch.turn_off")
                     and full_entity in (r.get("entities") or []) and r["time"] >= schedule["time"] - 5), None)
        if call is not None:
            out["until_full"] = call["service"] == "switch.turn_on"
    return out


def compare_requested(requested, reported, now):
    """Fields where the car's report differs from the newest request. A request younger than REQUEST_GRACE is not
    compared yet (the car has not had time to answer). Until full is compared only when it was part of the request;
    the end is compared only for a plan that was not requested as Until full."""
    if not requested or now - requested["time"] < REQUEST_GRACE:
        return []
    out = []
    if isinstance(requested.get("enabled"), bool) and reported["enabled"] is not None and requested["enabled"] != reported["enabled"]:
        out.append("enabled")
    if requested.get("start") and reported["start"] and requested["start"] != reported["start"]:
        out.append("start")
    if requested.get("until_full") is not None and reported["until_full"] is not None and requested["until_full"] != reported["until_full"]:
        out.append("until_full")
    elif requested.get("until_full") is None and requested.get("end") and reported["end"] and reported["until_full"] is not True and requested["end"] != reported["end"]:
        out.append("end")
    return out



def plan_checks(info):
    """Health rows for the plan. No row when the vehicle has no charge plan entities."""
    if info is None:
        return []
    if info["plans"] is None:
        # Right after a restart the car's plan list arrives with the first vehicle update. That is not a problem:
        # show what the Home Assistant entities say meanwhile.
        times, switch = info.get("times") or {}, info["switch"]
        if switch in ("on", "off") and times.get("start") and times.get("end"):
            return [item("plan", "ok", "Charge plan", Msg("Plan " + switch + ", {0} to {1}.", times["start"], times["end"]))]
        return [item("plan", "ok", "Charge plan", "The plan list from the car is not available yet.")]
    facts = info["facts"]
    shown = facts["shown"]
    fix = "Open this row to see the plans the car reports and the recent plan commands."
    if facts["older_active"]:
        return [item("plan", "warning", "Charge plan", Msg("{0} older plan record(s) are still active. The car follows only the first plan.", len(facts["older_active"])), fix)]
    if facts["mismatch"]:
        return [item("plan", "warning", "Charge plan", "The switch in Home Assistant and the car's newest plan disagree.", fix)]
    if full_disagrees(info.get("plan"), shown):
        return [item("plan", "warning", "Charge plan", "The Until full switch and the car's plan disagree.", fix)]
    if shown and shown["active"]:
        if not shown["end"]:
            return [item("plan", "ok", "Charge plan", Msg("Plan on, from {0} until full.", shown["start"]))]
        return [item("plan", "ok", "Charge plan", Msg("Plan on, {0} to {1}.", shown["start"], shown["end"]))]
    if shown:
        if not shown["end"]:
            return [item("plan", "ok", "Charge plan", Msg("Plan off, from {0} until full.", shown["start"]))]
        return [item("plan", "ok", "Charge plan", Msg("Plan off, {0} to {1}.", shown["start"], shown["end"]))]
    return [item("plan", "ok", "Charge plan", "No charge plan is set.")]


def plan_info(runtime):
    """Current plan facts, or None when this vehicle has no Deepal Alternative charge plan."""
    hass = runtime.hass
    entities = plan_entities(hass, getattr(runtime, "_device_id", None))
    if "switch" not in entities:
        return None
    coordinator, car_id = find_source(hass, entities)
    plans = read_plans(coordinator, car_id) if coordinator else None
    state = hass.states.get(entities["switch"])
    times = {key: entity_time(hass.states.get(entities[key])) if key in entities else None for key in ("start", "end")}
    full_state = hass.states.get(entities["full"]) if "full" in entities else None
    info = {"entities": entities, "coordinator": coordinator, "car_id": car_id, "plans": plans, "times": times,
            "switch": state.state if state else None, "full": full_state.state if full_state else None}
    info["facts"] = analyse(plans, info["switch"]) if plans is not None else None
    info["plan"] = describe_plan(info["switch"], times.get("start"), times.get("end"), info["full"], plans, "full" in entities)
    return info


def _plain(value):
    """Keep log data JSON safe: Home Assistant service data can hold times, dates and other objects."""
    return value if isinstance(value, (str, int, float, bool)) or value is None else str(value)


def plan_changes(before, now):
    """Events between two plan lists, matched by id and times (see plan_key), not by id alone.

    Identical records are matched in list order. A record whose state changed is "changed". A time edit of the
    plan the car follows (same id, first in both lists) is "changed" too, not "removed" plus "added".
    """
    def keyed(plans):
        seen, out = {}, []
        for plan in plans:
            key = plan_key(plan)
            seen[key] = seen.get(key, 0) + 1
            out.append((key + (seen[key],), plan))
        return out
    old, new = keyed(before), keyed(now)
    old_map, new_map = dict(old), dict(new)
    events = [("plan_changed", plan) for key, plan in new if key in old_map and old_map[key]["active"] != plan["active"]]
    gone = [plan for key, plan in old if key not in new_map]
    came = [plan for key, plan in new if key not in old_map]
    if gone and came and before and now and gone[0] is before[0] and came[0] is now[0] and before[0]["id"] == now[0]["id"]:
        events.append(("plan_changed", now[0]))
        gone, came = gone[1:], came[1:]
    events += [("plan_added", plan) for plan in came] + [("plan_removed", plan) for plan in gone]
    return events


class PlanLog:
    """Seven days of plan activity: service calls, plan entity changes and plans the car added, changed or removed. Saved in the Home Assistant storage folder so a restart keeps it."""

    def __init__(self, runtime):
        self.runtime = runtime
        self.rows = deque(maxlen=MAX_ROWS)
        self.unsubs = []
        self.tracked = ()
        self._plans = None      # plan list as last seen, to spot plans that appear, change or disappear
        self._watched = None    # the Deepal Alternative coordinator we listen to
        self._watch_unsub = None
        self._store = None
        self._entities = {}

    async def start(self):
        hass = self.runtime.hass
        name = re.sub(r"[^a-z0-9_]", "_", str(getattr(self.runtime, "vehicle", "")).lower())
        self._store = Store(hass, 1, "deepal_companion_plan_log_" + name)
        try:
            saved = await self._store.async_load()
        except Exception:  # noqa: BLE001 - a damaged log file must not stop the vehicle
            _LOGGER.warning("The saved charge plan log could not be read; starting a new one", exc_info=True)
            saved = None
        cutoff = time.time() - RETENTION
        for row in (saved or {}).get("rows", []):
            if isinstance(row, dict) and isinstance(row.get("time"), (int, float)) and row["time"] >= cutoff and row.get("event"):
                self.rows.append(row)
        self.unsubs.append(hass.bus.async_listen(EVENT_CALL_SERVICE, self._service))
        self.unsubs.append(async_track_time_interval(hass, self._tick, timedelta(minutes=1)))
        self.refresh()

    async def stop(self):
        for unsubscribe in self.unsubs:
            unsubscribe()
        self.unsubs.clear()
        if self._watch_unsub is not None:
            self._watch_unsub()
        self._watch_unsub = self._watched = self._plans = None
        self.tracked = ()
        self.__dict__.pop("_state_unsub", None)
        if self._store is not None:
            try:
                await self._store.async_save(self._data())
            except Exception:  # noqa: BLE001
                _LOGGER.warning("The charge plan log could not be saved", exc_info=True)
        self.rows.clear()

    def _data(self):
        return {"rows": list(self.rows)}

    def _save_soon(self):
        if self._store is not None:
            self._store.async_delay_save(self._data, SAVE_DELAY)

    def refresh(self):
        """Follow the plan entities again; called whenever the vehicle's entity mapping is rebuilt."""
        self._entities = plan_entities(self.runtime.hass, getattr(self.runtime, "_device_id", None))
        ids = tuple(sorted(set(self._entities.values())))
        if ids == self.tracked:
            return
        previous = self.__dict__.pop("_state_unsub", None)
        if previous is not None:
            previous()
            self.unsubs.remove(previous)
        self.tracked = ids
        if ids:
            self._state_unsub = async_track_state_change_event(self.runtime.hass, list(ids), self._state)
            self.unsubs.append(self._state_unsub)

    def add(self, event, **fields):
        self.rows.append({"time": time.time(), "source": "ha", "event": event, **fields})
        self._save_soon()
        self._notify()

    def _notify(self):
        """Tell open Health pages that the plan activity changed, so they update without a refresh button."""
        try:
            async_dispatcher_send(self.runtime.hass, PLAN_SIGNAL, getattr(self.runtime, "vehicle", None))
        except Exception:  # noqa: BLE001 - a missed live update must never disturb the vehicle
            _LOGGER.debug("Charge plan update signal failed", exc_info=True)

    def prune(self):
        cutoff = time.time() - RETENTION
        kept = [row for row in self.rows if row["time"] >= cutoff]
        if len(kept) != len(self.rows):
            self.rows.clear()
            self.rows.extend(kept)
            self._save_soon()

    def watch(self):
        """Record plans that appear, change or disappear in the car's plan list.

        This is how the log learns what the car did, without Deepal Alternative keeping any log of its own.
        """
        entities = self._entities
        coordinator, car_id = find_source(self.runtime.hass, entities) if "switch" in entities else (None, None)
        if coordinator is not self._watched:
            if self._watch_unsub is not None:
                self._watch_unsub()
            self._watch_unsub, self._watched, self._plans = None, coordinator, None
            if coordinator is not None:
                self._watch_unsub = coordinator.async_add_listener(self.watch)
        plans = read_plans(coordinator, car_id) if coordinator is not None else None
        if plans is None:
            return
        before, self._plans = self._plans, plans
        if before is None:  # first look is only the starting point
            return
        events = plan_changes(before, plans)
        for event, plan in events:
            self.rows.append({"time": time.time(), "source": "deepal", "event": event, "plan_id": plan["id"],
                              "start": plan["start"], "end": plan["end"], "active": plan["active"]})
        if events:
            self._save_soon()
            self._notify()

    @callback
    def _tick(self, _now):
        self.watch()
        self.prune()

    @callback
    def _state(self, event):
        new, old = event.data.get("new_state"), event.data.get("old_state")
        if new is None or (old is not None and old.state == new.state):
            return
        self.add("state", entity=new.entity_id, old=old.state if old else None, new=new.state)

    @callback
    def _service(self, event):
        data = event.data
        if (data.get("domain"), data.get("service")) not in WATCHED_SERVICES:
            return
        payload = data.get("service_data") or {}
        targets = payload.get("entity_id")
        targets = [targets] if isinstance(targets, str) else list(targets or [])
        if not set(targets) & set(self.tracked):
            # A deepal call without a target could mean any vehicle: log it only when there is just one
            vehicles = getattr(self._watched, "vehicles", None) or []
            if data.get("domain") != "deepal" or targets or len(vehicles) != 1:
                return
        keep = {k: _plain(payload[k]) for k in ("enabled", "start_time", "end_time", "value") if k in payload}
        self.add("service", service=data["domain"] + "." + data["service"], entities=[str(t) for t in targets], data=keep)


def debug_view(runtime):
    """Everything the plan box shows: plans, the plan the app shows, and the merged log (newest first)."""
    info = plan_info(runtime)
    if info is None:
        return {"available": False, "plans": [], "log": []}
    log = getattr(runtime, "plan_log", None)
    if log is not None:
        log.watch()
        log.prune()
        rows = list(log.rows)
    else:
        rows = []
    rows.sort(key=lambda r: r["time"], reverse=True)
    facts = info["facts"] or {}
    shown = facts.get("shown")
    plan = info["plan"]
    asked = requested_plan(rows, info["entities"])
    now = time.time()
    differs = compare_requested(asked, plan, now)
    return {"available": True, "plan": plan, "requested": asked, "requested_differs": differs,
            "requested_pending": bool(asked and not differs and now - asked["time"] < REQUEST_GRACE),
            "mismatch_fields": (["enabled"] if facts.get("mismatch") else []) + (["until_full"] if full_disagrees(plan, shown) else []),
            "pending": info["plans"] is None, "times": info.get("times") or {},
            "plans": info["plans"] or [], "shown": shown["id"] if shown else None,
            "active": [p["id"] for p in facts.get("active", [])], "switch": info["switch"],
            "mismatch": bool(facts.get("mismatch")), "log": rows[:VIEW_LIMIT], "retention_days": RETENTION // 86400, "now": int(time.time())}


def plan_access(runtime, user):
    """What this user may do with the charge plan. Changing the plan is a vehicle operation: it needs the same Home Assistant
    permission as controlling the plan's own entities (administrators always have it). Never broader than that.

    can_control is None when the car has no plan entities (nothing to control), else True or False.
    """
    from homeassistant.auth.permissions.const import POLICY_CONTROL
    info = plan_info(runtime)
    if info is None:
        return {"can_control": None, "admin": bool(getattr(user, "is_admin", False)), "reason": "no_plan"}
    ids = [info["entities"][key] for key in ("switch", "start", "end") if key in info["entities"]]
    allowed = len(ids) == 3 and all(user.permissions.check_entity(eid, POLICY_CONTROL) for eid in ids)
    return {"can_control": allowed, "admin": bool(getattr(user, "is_admin", False)), "reason": "" if allowed else "permission" if len(ids) == 3 else "entities"}


async def _send_without_end(hass, runtime, info, start):
    """Save an active plan with a start time and no end on a car without the Until full switch (S05 EV).

    The car and the Deepal app allow it, but the deepal.set_charge_schedule service always needs an end time, so this
    uses the same function of Deepal Alternative that its own Until full switch uses (S05 PHEV), with no end. The request
    is written to the plan log like a service call, so Health shows it.
    """
    coordinator, car_id = info.get("coordinator"), info.get("car_id")
    vehicle = next((v for v in getattr(coordinator, "vehicles", None) or [] if getattr(v, "car_id", None) == car_id), None)
    if coordinator is None or vehicle is None:
        raise ValueError("The charge plan is not available right now")
    try:
        from custom_components.deepal.charge_schedule import async_set_charge_schedule, ha_gmt_offset
    except ImportError as err:
        raise ValueError("This version of Deepal Alternative cannot save a plan without an end time. Update it, or choose an end time.") from err
    log = getattr(runtime, "plan_log", None)
    if log is not None:
        log.add("service", service="deepal.set_charge_schedule", entities=[], data={"enabled": True, "start_time": start, "end_time": ""})
    await async_set_charge_schedule(coordinator, vehicle, start.replace(":", ""), None, True, ha_gmt_offset(hass))


async def set_plan(hass, runtime, user, data, context=None):
    """The one authoritative way for the card and the Control Center to change the plan.

    Sends exactly what the card always sent: deepal.set_charge_schedule (start, end, enabled), then the Until full switch when
    "until_full" is given. With "no_end" (a car without the Until full switch, the S05 EV) an enabled plan gets only a start
    time, as the car and the Deepal app save it: see _send_without_end. Nothing is sent unless the user may control every entity involved, the entities exist and are
    available, the plan is not locked (set in the app or car) and the times are valid.
    """
    from homeassistant.auth.permissions.const import POLICY_CONTROL
    info = plan_info(runtime)
    if info is None:
        raise ValueError("This car has no charge plan")
    entities = info["entities"]
    if not all(key in entities for key in ("switch", "start", "end")):
        raise ValueError("The charge plan entities of this car were not found")
    wanted = {key: entities[key] for key in ("switch", "start", "end")}
    full = data.get("until_full")
    if full is not None:
        if not isinstance(full, bool):
            raise ValueError("Until full must be on or off")
        if "full" not in entities:
            raise ValueError("This car does not support Until full")
        wanted["full"] = entities["full"]
    no_end = data.get("no_end", False)
    if not isinstance(no_end, bool):
        raise ValueError("Choose a start and end time")
    if no_end and (full is not None or "full" in entities):
        raise ValueError("Use Until full to charge without an end time.")
    start, end, enabled = data.get("start_time"), data.get("end_time"), data.get("enabled")
    if no_end and not (isinstance(end, str) and TIME.match(end)) and isinstance(start, str) and TIME.match(start):
        # Switching an endless plan off still goes through the schedule service, which needs some end time.
        end = "%02d:%02d" % divmod((_minutes(start) + 480) % 1440, 60)
    if not isinstance(start, str) or not TIME.match(start) or not isinstance(end, str) or not TIME.match(end):
        raise ValueError("Choose a start time." if no_end else "Choose a start and end time")
    if not isinstance(enabled, bool):
        raise ValueError("Scheduled charging must be on or off")
    if not all(user.permissions.check_entity(eid, POLICY_CONTROL) for eid in wanted.values()):
        raise PermissionError("You do not have permission to change this vehicle's charge plan")
    for eid in wanted.values():
        state = hass.states.get(eid)
        if state is None or state.state == "unavailable":
            raise ValueError("The charge plan is not available right now")
    switch = hass.states.get(entities["switch"])
    if (getattr(switch, "attributes", None) or {}).get("controllable") is False:
        raise ValueError("This plan was set in the Deepal app or in the car. Turn it off there first, then set it here.")
    if no_end and enabled:
        await _send_without_end(hass, runtime, info, start)
        return {"ok": True}
    gap = (_minutes(end) - _minutes(start)) % 1440
    if gap < 30:
        raise ValueError("The end time must be at least 30 minutes after the start time.")
    await hass.services.async_call("deepal", "set_charge_schedule", {"start_time": start, "end_time": end, "enabled": enabled}, blocking=True, context=context)
    if full is not None:
        await hass.services.async_call("switch", "turn_on" if full else "turn_off", {"entity_id": entities["full"]}, blocking=True, context=context)
    return {"ok": True}

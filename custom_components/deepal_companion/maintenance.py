"""Vehicle maintenance: schedule, calculation engine, service history and notifications for one vehicle.

The backend is the only place that calculates. Everything is derived from the saved baselines (initial set-up, item
baselines and service records) plus the odometer the vehicle already reports, so correcting or deleting a record recalculates
by itself and nothing is polled: the vehicle's one-minute pass asks the manager to look again, and only a changed result is
sent on to the cards. Data is kept in the existing key-value storage of each vehicle (no schema change).
"""
from __future__ import annotations

import asyncio
import calendar
import logging
import re
import time
import uuid
from copy import deepcopy
from datetime import date, datetime

from .maintenance_presets import (ACTIONS, CATEGORIES, CATEGORY_NAMES, KIND_ACTION, KM_PER_MILE as MILES, PRESETS, BY_ID, applicable,
                                  schedule, severe_supported)
from .trips import odometer_unit

_LOGGER = logging.getLogger(__name__)

CONFIG_KEY, HISTORY_KEY, NOTIFY_KEY, UNIT_KEY = "maintenance", "maintenance_history", "maintenance_notify", "maintenance_unit"
MAX_RECORDS = 500
PAGE = 20
STATUS_RANK = {"disabled": 0, "setup_required": 0, "unavailable": 0, "ok": 1, "due_soon": 2, "due": 3, "overdue": 4}
# The maintenance reminders (one set for the vehicle): lead days and kilometres, "when due", "when overdue", "service recorded", phones.
DEFAULT_NOTIFY = {"enabled": True, "days": [30, 10], "km": [1000, 500], "due": True, "overdue": True, "complete": False}
LIMITS = {"days": 365, "km": 50000}
# On a car that counts miles the two default leads are round figures too: 600 and 300 miles. No whole number of miles is
# 1000 or 500 km, so these two can only be the defaults, never a lead somebody typed in miles.
MILE_LEADS = {1000: 966, 500: 483}
MAX_THRESHOLDS = 6
RETRY_MAX = 6 * 3600  # a reminder whose delivery failed is tried again, at most this far apart
ENTITY = re.compile(r"[a-z0-9_]+\.[a-z0-9_]+")
DEFAULT = {"version": 1, "enabled": True, "driving": "normal",
           "initial": {"mode": None, "date": None, "km": None, "completed": []},
           "notify": {**DEFAULT_NOTIFY, "devices": []}, "items": {}}


# ---------------------------------------------------------------- dates and numbers
def add_months(day: date, months: int) -> date:
    """Calendar-aware: 31 Jan + 1 month is the last day of February."""
    index = day.year * 12 + day.month - 1 + int(months)
    year, month = divmod(index, 12)
    return date(year, month + 1, min(day.day, calendar.monthrange(year, month + 1)[1]))


def parse_date(value):
    if value in (None, ""):
        return None
    if isinstance(value, date):
        return value
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except ValueError:
        raise ValueError("Enter a valid date") from None


def number(value, low=0, high=2_000_000, what="value"):
    """A kilometre figure or None; a missing value is never turned into 0."""
    if value in (None, ""):
        return None
    if isinstance(value, bool):
        raise ValueError("Enter a valid " + what)
    try:
        result = float(value)
    except (TypeError, ValueError):
        raise ValueError("Enter a valid " + what) from None
    if result != result or not low <= result <= high:
        raise ValueError("Enter a valid " + what)
    return int(result) if result == int(result) else round(result, 1)


# ---------------------------------------------------------------- the calculation engine (pure)
def soon_limits(config):
    """How early "due soon" starts: the largest day and kilometre lead of the reminders (the defaults while none is set)."""
    notify = config["notify"]
    return max(notify["days"] or DEFAULT_NOTIFY["days"]), max(notify["km"] or DEFAULT_NOTIFY["km"])


def interval_of(item, conf, severe, uk=None, first=False):
    """The interval in force: the owner's custom value when there is one, else the factory schedule of the driving conditions."""
    factory = schedule(item, severe, uk, first) or {"km": None, "months": None}
    months = conf.get("months") if conf.get("months") is not None else factory["months"]
    km = None if item["time_only"] else (conf.get("km") if conf.get("km") is not None else factory["km"])
    return {"months": months, "km": km, "factory": factory,
            "custom": conf.get("months") is not None or (conf.get("km") is not None and not item["time_only"])}


def baseline_of(item, conf, config, records):
    """The latest completed service of an item: the initial set-up, the item's own baseline and the service records that
    state an action which resets it (an inspection never resets a replacement-only interval). Latest date wins."""
    found = []
    initial = config["initial"]
    if initial.get("date") and (initial["mode"] == "new" or (initial["mode"] == "serviced" and item["id"] in initial.get("completed", []))):
        found.append((initial["date"], initial.get("km"), "initial"))
    own = conf.get("base")
    if own and own.get("date"):
        found.append((own["date"], own.get("km"), "item"))
    for record in records:
        for entry in record["items"]:
            if entry["id"] == item["id"] and entry["action"] in item["resets"]:
                found.append((record["date"], record.get("km"), record["id"]))
    if not found:
        return None
    found.sort(key=lambda row: (row[0], row[1] if row[1] is not None else -1))
    best = found[-1]
    return {"date": best[0], "km": best[1], "origin": best[2]}


def _share(value):
    """How much of an interval is used, 0 to 1."""
    return round(min(1.0, max(0.0, value)), 3)


def _part_status(left, soon):
    """The status of one deadline from the days or kilometres that are left."""
    return "overdue" if left < 0 else "due" if left == 0 else "due_soon" if left <= soon else "ok"


def whole_miles(km):
    return round(km / MILES)


def km_left(due, mileage, uk):
    """Whole kilometres to a deadline. A car that counts miles is counted in its own whole miles, so that the deadline, the
    odometer and what is left always add up on the screen."""
    return round((whole_miles(due) - int(mileage / MILES + 1e-6)) * MILES) if uk else int(due - int(mileage))


def evaluate_item(item, conf, config, records, today, mileage, severe, uk=None):
    """One item's deadlines and status. `mileage` is the total odometer in km, or None. A deadline that cannot be worked
    out is None, never 0, and a known overdue deadline stays overdue even when the other one is unknown. `uk` is the
    drivetrain of a car that counts miles (the UK schedule), else None."""
    soon_days, soon_km = soon_limits(config)
    base = baseline_of(item, conf, config, records)
    first = bool(base) and base["origin"] == "initial" and config["initial"]["mode"] == "new"
    interval = interval_of(item, conf, severe, uk, first)
    row = {"id": item["id"], "name": item["name"], "category": item["category"], "kinds": item["kinds"], "note": item["note_uk" if uk else "note"],
           "time_only": item["time_only"], "enabled": conf.get("enabled", True) is not False,
           "interval_months": interval["months"], "interval_km": interval["km"],
           "factory_months": interval["factory"]["months"], "factory_km": None if item["time_only"] else interval["factory"]["km"],
           "custom": interval["custom"], "base": base,
           "due_date": None, "due_km": None, "remaining_days": None, "remaining_km": None, "progress": None,
           "days_used": None, "km_used": None, "days_status": None, "km_status": None,
           "mileage_unavailable": False, "status": "disabled"}
    if not row["enabled"]:
        return row
    months, km = interval["months"], interval["km"]
    if base is None or not (months or km):
        row["status"] = "setup_required"
        return row
    days, left = None, None
    if months and base["date"]:
        due = add_months(parse_date(base["date"]), months)
        row["due_date"], days = due.isoformat(), (due - today).days
        row["remaining_days"] = days
        span = (due - parse_date(base["date"])).days
        row["days_used"], row["days_status"] = _share(1 - days / span if span else 1), _part_status(days, soon_days)
    if km:
        if base["km"] is not None:
            row["due_km"] = base["km"] + km
            current = mileage
            if current is None:
                row["mileage_unavailable"] = True
            else:
                left = km_left(row["due_km"], current, uk)
                row["remaining_km"] = left
                row["km_used"], row["km_status"] = _share(1 - left / km), _part_status(left, soon_km)
        else:
            row["mileage_unavailable"] = True
    if days is None and left is None:
        row["status"] = "setup_required" if row["due_km"] is None else "unavailable"
        return row
    # Whichever comes first: the item is as far, and as urgent, as the worse of its two deadlines.
    row["progress"] = max(part for part in (row["days_used"], row["km_used"]) if part is not None)
    row["status"] = max((part for part in (row["days_status"], row["km_status"]) if part), key=STATUS_RANK.get)
    return row


def urgency(row):
    """Order of attention: status first, then the least time left."""
    return (STATUS_RANK[row["status"]], -(row["remaining_days"] if row["remaining_days"] is not None else 10 ** 6),
            -(row["remaining_km"] if row["remaining_km"] is not None else 10 ** 9))


def summarize(rows, master):
    """The single "Next service" the card shows. The general service leads when it is enabled; otherwise the most urgent enabled
    item. Days and kilometres always come from the same item. `attention` counts other items that need earlier attention."""
    active = [r for r in rows if r["enabled"]]
    counts = {"due_soon": sum(r["status"] == "due_soon" for r in active), "due": sum(r["status"] == "due" for r in active),
              "overdue": sum(r["status"] == "overdue" for r in active), "setup_required": sum(r["status"] == "setup_required" for r in active)}
    if not master:
        return {"status": "disabled", "counts": counts}
    if not active:
        return {"status": "setup_required", "counts": counts, "item": None}
    general = next((r for r in active if r["id"] == "general_service"), None)
    lead = general or max(active, key=urgency)
    others = [r for r in active if r is not lead and STATUS_RANK[r["status"]] >= 2 and STATUS_RANK[r["status"]] > STATUS_RANK[lead["status"]]]
    return {"status": lead["status"], "item": lead["id"], "name": lead["name"], "due_date": lead["due_date"], "due_km": lead["due_km"],
            "remaining_days": lead["remaining_days"], "remaining_km": lead["remaining_km"], "progress": lead["progress"],
            **{key: lead[key] for key in ("days_used", "km_used", "days_status", "km_status")},
            "mileage_unavailable": lead["mileage_unavailable"], "time_only": lead["interval_km"] is None,
            "attention": len(others), "attention_item": max(others, key=urgency)["name"] if others else None, "counts": counts}


def service_groups(rows):
    """The enabled items gathered by the deadline they really share, nearest group first, for the pages to show as they are.

    Items belong together only when the due date, the due mileage and the kind of deadline (time only, or time and distance)
    are all the same; equal mileage alone never joins two items. An item without a baseline has no deadline and goes to one
    last "setup" group. Nothing is calculated again: every figure is the one evaluate_item gave the items."""
    groups = {}
    for row in rows:
        if not row["enabled"]:
            continue
        known = row["due_date"] is not None or row["due_km"] is not None
        key = (f"{row['due_date'] or ''}|{'' if row['due_km'] is None else row['due_km']}|{'time' if row['interval_km'] is None else 'both'}"
               if known else "setup")
        group = groups.get(key)
        if group is None:
            group = groups[key] = {"key": key, "due_date": row["due_date"], "due_km": row["due_km"], "time_only": known and row["interval_km"] is None,
                                   "status": row["status"], "remaining_days": row["remaining_days"], "remaining_km": row["remaining_km"],
                                   "mileage_unavailable": row["mileage_unavailable"], "items": []}
        group["items"].append(row["id"])
    far = 10 ** 9
    return sorted(groups.values(), key=lambda g: (g["key"] == "setup", -STATUS_RANK[g["status"]],
                                                  far if g["remaining_days"] is None else g["remaining_days"],
                                                  far if g["remaining_km"] is None else g["remaining_km"], g["key"]))


def next_service_items(rows):
    """What is to be done at the next service: the lead item (the general service when enabled) first, then every other enabled
    item that is due, due soon or overdue, or whose deadline falls on or before the lead's (date or kilometres)."""
    active = [r for r in rows if r["enabled"] and r["status"] not in ("setup_required", "unavailable", "disabled")]
    if not active:
        return []
    lead = next((r for r in active if r["id"] == "general_service"), None) or max(active, key=urgency)

    def falls(row):
        if row["status"] in ("overdue", "due", "due_soon"):
            return True
        if lead["due_date"] and row["due_date"] and row["due_date"] <= lead["due_date"]:
            return True
        return lead["due_km"] is not None and row["due_km"] is not None and row["due_km"] <= lead["due_km"]
    chosen = [r for r in active if r is not lead and falls(r)]
    chosen.sort(key=urgency, reverse=True)

    def visit(row):
        """Which visit an item belongs to, relative to the lead: the annual service itself (same or shorter cycle), the major service
        (the next, twice as long cycle: every second visit), the long-life fluids (three years or more) or something else that is due."""
        if row is lead:
            return "annual"
        months, lead_months = row["interval_months"], lead["interval_months"]
        row_km, lead_km = row["interval_km"], lead["interval_km"]
        if months and lead_months and months <= lead_months and (row_km is None or lead_km is None or row_km <= lead_km):
            return "annual"
        if months and lead_months and months == 2 * lead_months and (row_km is None or lead_km is None or row_km == 2 * lead_km):
            return "major"
        if (months and months >= 36) or (row_km and row_km >= 80000):
            return "longlife"
        return "other"
    return [{"visit": visit(r), "id": r["id"], "name": r["name"], "kinds": r["kinds"], "status": r["status"], "due_date": r["due_date"], "due_km": r["due_km"],
             "remaining_days": r["remaining_days"], "remaining_km": r["remaining_km"], "time_only": r["interval_km"] is None,
             "lead": r is lead} for r in [lead, *chosen]]


# ---------------------------------------------------------------- validation
def clean_config(value):
    """A saved configuration, tolerant of old or partial data: unknown keys are dropped, bad values fall back to defaults."""
    result = deepcopy(DEFAULT)
    if not isinstance(value, dict):
        return result
    # Only a real Boolean says "on": a saved "false" is not read as true (a change is refused, see patch()).
    enabled = value.get("enabled", True)
    result["enabled"] = enabled if isinstance(enabled, bool) else True
    result["driving"] = "severe" if value.get("driving") == "severe" else "normal"
    initial = value.get("initial") if isinstance(value.get("initial"), dict) else {}
    if initial.get("mode") in ("new", "serviced"):
        result["initial"] = {"mode": initial["mode"], "date": _safe_date(initial.get("date")), "km": _safe_number(initial.get("km")),
                             "completed": [i for i in initial.get("completed", []) if i in BY_ID] if isinstance(initial.get("completed"), list) else []}
    result["notify"] = clean_notify(value.get("notify"))
    for ident, conf in (value.get("items") or {}).items() if isinstance(value.get("items"), dict) else []:
        if ident in BY_ID and isinstance(conf, dict):
            result["items"][ident] = clean_item(BY_ID[ident], conf)
    return result


def _levels(value, high, default):
    """Lead values as a descending list of unique whole numbers (at most MAX_THRESHOLDS). An older single number becomes a
    one-element list (0 meant "no lead": an empty list); unusable data falls back to the default."""
    if value is None:
        return list(default)
    if not isinstance(value, list):
        try:
            single = int(value)
        except (TypeError, ValueError):
            return list(default)
        return [min(high, single)] if single >= 1 and not isinstance(value, bool) else ([] if single == 0 else list(default))
    found = set()
    for item in value:
        try:
            whole = int(item)
        except (TypeError, ValueError):
            continue
        if not isinstance(item, bool) and 1 <= whole <= high:
            found.add(whole)
    # An explicit list is taken as written: [0] (or an empty list) means no advance reminder, never the default leads.
    return sorted(found, reverse=True)[:MAX_THRESHOLDS]


def clean_notify(value):
    """The saved reminder settings, tolerant of every older shape: per-item overrides are not part of it, an old "due soon" switch
    turned off becomes an empty lead list, an old single lead becomes a one-element list. Idempotent."""
    value = value if isinstance(value, dict) else {}
    fresh = isinstance(value.get("days"), list) or isinstance(value.get("km"), list)
    legacy_off = value.get("soon") is False and not fresh
    out = {"enabled": value.get("enabled", True) is not False}
    for key, high in LIMITS.items():
        out[key] = [] if legacy_off else _levels(value.get(key), high, DEFAULT_NOTIFY[key])
    out.update(due=value.get("due", True) is not False, overdue=value.get("overdue", True) is not False, complete=bool(value.get("complete", False)),
               devices=[d for d in value.get("devices", []) if isinstance(d, str) and ENTITY.fullmatch(d)][:20] if isinstance(value.get("devices"), list) else [])
    return out


def merge_notify(current, change):
    """An administrator's change of the reminders: strictly validated, a bad value is refused and never guessed."""
    merged = dict(current)
    for key in ("enabled", "due", "overdue", "complete"):
        if key in change:
            if not isinstance(change[key], bool):
                raise ValueError("Invalid maintenance reminder setting")
            merged[key] = change[key]
    for key, high in LIMITS.items():
        if key in change:
            values = change[key]
            if (not isinstance(values, list) or len(values) > MAX_THRESHOLDS
                    or any(isinstance(v, bool) or not isinstance(v, int) or not 1 <= v <= high for v in values)):
                raise ValueError("Enter whole numbers within the allowed range")
            merged[key] = sorted(set(values), reverse=True)
    if "devices" in change:
        devices = change["devices"]
        if not isinstance(devices, list) or len(devices) > 20 or any(not isinstance(d, str) or not ENTITY.fullmatch(d) for d in devices):
            raise ValueError("Choose a phone from the list")
        merged["devices"] = list(dict.fromkeys(devices))
    return merged


def _safe_date(value):
    try:
        day = parse_date(value)
        return day.isoformat() if day else None
    except ValueError:
        return None


def _safe_number(value):
    try:
        return number(value)
    except ValueError:
        return None


def _clamp(value, low, high, default):
    try:
        return max(low, min(high, int(value)))
    except (TypeError, ValueError):
        return default


def clean_item(item, conf):
    out = {}
    if conf.get("enabled") is False:
        out["enabled"] = False
    months = _clamp(conf.get("months"), 1, 240, None) if conf.get("months") is not None else None
    if months:
        out["months"] = months
    km = _safe_number(conf.get("km")) if not item["time_only"] else None
    if km:
        out["km"] = km
    base = conf.get("base")
    if isinstance(base, dict) and _safe_date(base.get("date")):
        out["base"] = {"date": _safe_date(base["date"]), "km": _safe_number(base.get("km"))}
    return out  # older per-item notification overrides are ignored and dropped here


def completed_on_or_before(day, today):
    """A completed service never lies in the future: today is valid, tomorrow is not. `today` is Home Assistant's local date."""
    return day is not None and day <= (today or date.today())


def clean_record(value, powertrain, awd, today=None, keep=()):
    """A service record, validated against the vehicle and the local date. `keep` names the item ids of the record being
    edited: a historical item that the vehicle no longer offers (the drivetrain changed) stays editable, a newly added one
    must apply today."""
    if not isinstance(value, dict):
        raise ValueError("Invalid service record")
    day = parse_date(value.get("date"))
    if day is None:
        raise ValueError("Enter the service date")
    if not completed_on_or_before(day, today):
        raise ValueError("A completed service cannot be in the future")
    items, seen = [], set()
    for entry in value.get("items") if isinstance(value.get("items"), list) else []:
        ident = entry.get("id") if isinstance(entry, dict) else entry
        if ident not in BY_ID or ident in seen:
            continue
        item = BY_ID[ident]
        if not applicable(item, powertrain, awd) and ident not in keep:
            raise ValueError("This item does not apply to this vehicle")
        action = entry.get("action") if isinstance(entry, dict) else None
        action = action if action in ACTIONS else KIND_ACTION[item["kinds"][0]]
        seen.add(ident)
        items.append({"id": ident, "action": action})
    if not items:
        raise ValueError("Choose at least one maintenance item")
    cost = number(value.get("cost"), 0, 1_000_000, "cost")
    return {"date": day.isoformat(), "km": number(value.get("km"), what="mileage"),
            "items": items, "workshop": str(value.get("workshop") or "")[:120], "cost": cost,
            "notes": str(value.get("notes") or "")[:1000]}


# ---------------------------------------------------------------- the manager (one per vehicle)
class Maintenance:
    def __init__(self, runtime):
        self.runtime, self.hass = runtime, runtime.hass
        self.config, self.records, self.notified = deepcopy(DEFAULT), [], {}
        self._unit = None  # the last unit the odometer was seen counting in
        self.lock = asyncio.Lock()
        self.signature = None
        self._tick_lock = asyncio.Lock()
        # One reminder pass at a time (the scheduled one and a change could otherwise send the same reminder twice), plus the
        # retry bookkeeping of a reminder the notification service has not accepted yet.
        self._notify_lock = asyncio.Lock()
        self._attempts = {}
        self._partial = {}

    # storage -----------------------------------------------------------
    async def db(self, method, *args):
        return await self.runtime.hub.db(method, *args)

    async def load(self):
        vehicle = self.runtime.vehicle
        self.config = clean_config(await self.db("get", vehicle, CONFIG_KEY, None))
        records = await self.db("get", vehicle, HISTORY_KEY, [])
        self.records = [r for r in records if isinstance(r, dict) and r.get("id") and r.get("date") and isinstance(r.get("items"), list)] if isinstance(records, list) else []
        self.notified = await self.db("get", vehicle, NOTIFY_KEY, {})
        if not isinstance(self.notified, dict):
            self.notified = {}
        self._unit = odometer_unit(await self.db("get", vehicle, UNIT_KEY, None))
        await self.follow_unit()
        self.signature = self.summary_signature()

    async def start(self):
        await self.load()
        from datetime import timedelta
        from homeassistant.helpers.event import async_track_time_interval
        # No request to the car: the vehicle's own minute re-reads the odometer Home Assistant already holds and the local date.
        self.runtime.unsubs.append(async_track_time_interval(self.hass, self._on_minute, timedelta(minutes=1)))

    async def _on_minute(self, _now):
        await self.tick()

    async def save(self, config=None, records=None):
        vehicle = self.runtime.vehicle
        if config is not None:
            self.config = config
            await self.db("put", vehicle, CONFIG_KEY, self.config)
        if records is not None:
            self.records = records
            await self.db("put", vehicle, HISTORY_KEY, self.records)

    async def follow_unit(self):
        """Remember what the odometer counts in, so the schedule stays the same while the car does not report."""
        unit = self.unit
        if unit and unit != (self._unit or "km"):
            await self.db("put", self.runtime.vehicle, UNIT_KEY, unit)
            self._unit = unit

    async def save_notified(self):
        await self.db("put", self.runtime.vehicle, NOTIFY_KEY, self.notified)

    # vehicle facts -----------------------------------------------------
    @property
    def powertrain(self):
        try:
            return "phev" if self.runtime.has_fuel() else "bev"
        except Exception:  # noqa: BLE001 - a runtime still starting has no answer yet
            return "bev"

    def reading(self, entity):
        state = self.hass.states.get(entity) if entity else None
        if state is None or state.state in ("unknown", "unavailable", ""):
            return None
        try:
            value = float(state.state)
        except (TypeError, ValueError):
            return None
        if value != value or value < 0:
            return None
        unit = str((getattr(state, "attributes", None) or {}).get("unit_of_measurement", "")).lower()
        return value * MILES if unit in ("mi", "mile", "miles") else value

    @property
    def awd(self):
        """Four-wheel drive, chosen in the vehicle settings (setup and Card Settings); never detected."""
        return (getattr(self.runtime, "config", None) or {}).get("drive") == "awd"

    @property
    def unit(self):
        """"km" or "mi": what the odometer counts in, or did when it was last seen; None when it was never seen."""
        entity = getattr(self.runtime, "entities", {}).get("odo")
        state = self.hass.states.get(entity) if entity else None
        return odometer_unit((getattr(state, "attributes", None) or {}).get("unit_of_measurement")) or self._unit

    @property
    def uk(self):
        """The drivetrain whose UK schedule applies, or None for a car that counts kilometres."""
        return self.powertrain if self.unit == "mi" else None

    @property
    def notify(self):
        """The reminder settings as they apply to this car: the default distance leads are round in its own unit."""
        notify = self.config["notify"]
        return {**notify, "km": [MILE_LEADS.get(n, n) for n in notify["km"]]} if self.uk else notify

    def mileage(self):
        """The total odometer the vehicle already reports (km), or None; service is never based on fuel kilometres."""
        return self.reading(getattr(self.runtime, "entities", {}).get("odo"))

    def today(self):
        from homeassistant.util import dt as dt_util
        return dt_util.now().date()

    def vehicle_name(self):
        return getattr(self.runtime, "name", None) or (getattr(self.runtime, "config", None) or {}).get("name") or "Deepal S05"

    # calculation -------------------------------------------------------
    def rows(self, today=None, mileage=None):
        today = self.today() if today is None else today
        mileage = self.mileage() if mileage is None else mileage  # an explicit 0 is a known odometer, never "missing"
        severe = self.config["driving"] == "severe" and severe_supported(self.powertrain)
        # A record dated after today cannot postpone a deadline (only older data can hold one: a new record is refused).
        records = sorted((r for r in self.records if str(r["date"])[:10] <= today.isoformat()), key=lambda r: (r["date"], r.get("km") or 0))
        rows, uk, config = [], self.uk, {**self.config, "notify": self.notify}
        for item in PRESETS:
            if not applicable(item, self.powertrain, self.awd) or schedule(item, severe, uk) is None:
                continue
            rows.append(evaluate_item(item, config["items"].get(item["id"], {}), config, records, today, mileage, severe, uk))
        return rows

    def summary(self, rows=None):
        return summarize(rows if rows is not None else self.rows(), self.config["enabled"])

    def summary_signature(self):
        """What the cards show of the result. The counts are part of it: another item that becomes due soon changes the list
        even while the leading service stays the same."""
        return repr((self.unit, sorted((k, sorted(v.items()) if isinstance(v, dict) else v) for k, v in self.summary().items())))

    # the pages -----------------------------------------------------------
    def view(self, data=None):
        """Everything the one Maintenance page shows; one call, one snapshot of the odometer."""
        data = data or {}
        today, mileage = self.today(), self.mileage()
        rows = self.rows(today, mileage)
        offset = max(0, _clamp(data.get("offset"), 0, 10 ** 6, 0))
        history = sorted(self.records, key=lambda r: (r["date"], r.get("created", 0)), reverse=True)
        summary = self.summary(rows)
        return {"enabled": self.config["enabled"], "vehicle": {"name": self.vehicle_name(), "powertrain": self.powertrain},
                "today": today.isoformat(), "mileage": mileage, "unit": self.unit, "awd": self.awd,
                "config": {"driving": self.config["driving"], "initial": self.config["initial"], "notify": self.notify}, "summary": summary, "counts": summary["counts"], "next_items": next_service_items(rows) if self.config["enabled"] else [],
                "groups": service_groups(rows) if self.config["enabled"] else [],
                "categories": [{"id": c, "name": CATEGORY_NAMES[c]} for c in CATEGORIES], "items": rows,
                "item_names": {item["id"]: item["name"] for item in PRESETS},
                "history": history[offset:offset + PAGE], "history_total": len(history), "history_offset": offset,
                "currency": getattr(getattr(self.hass, "config", None), "currency", None) or None,
                "severe_available": severe_supported(self.powertrain),
                "devices": self.runtime.notifications.recipients() if getattr(self.runtime, "notifications", None) else []}

    def card(self):
        """The small result for the vehicle card: the next-service summary and the items that need attention."""
        rows = self.rows()
        summary = summarize(rows, self.config["enabled"])
        if not self.config["enabled"]:
            return summary
        summary["items"] = [{"id": r["id"], "name": r["name"], "status": r["status"], "due_date": r["due_date"], "due_km": r["due_km"],
                             "remaining_days": r["remaining_days"], "remaining_km": r["remaining_km"], "time_only": r["interval_km"] is None,
                             "mileage_unavailable": r["mileage_unavailable"]} for r in rows if r["enabled"]]
        summary["groups"] = service_groups(rows)
        summary["today"] = self.today().isoformat()
        summary["unit"] = self.unit
        return summary

    # changes -------------------------------------------------------------
    async def patch(self, data):
        """Change the configuration (initial set-up, driving conditions, reminders, item settings, enable/disable all)."""
        async with self.lock:
            config = deepcopy(self.config)
            if "enabled" in data:
                if not isinstance(data["enabled"], bool):  # "false" is not a switch that means on
                    raise ValueError("Enter a valid value")
                config["enabled"] = data["enabled"]
            if data.get("driving") in ("normal", "severe"):
                config["driving"] = data["driving"]
            if isinstance(data.get("notify"), dict):
                config["notify"] = merge_notify(config["notify"], data["notify"])
            if isinstance(data.get("initial"), dict):
                config["initial"] = self._initial(data["initial"])
            if data.get("all_items") in ("enable", "disable"):
                for item in PRESETS:
                    conf = config["items"].setdefault(item["id"], {})
                    if data["all_items"] == "disable":
                        conf["enabled"] = False
                    else:
                        conf.pop("enabled", None)
            for ident, change in (data.get("items") or {}).items() if isinstance(data.get("items"), dict) else []:
                if ident not in BY_ID or not isinstance(change, dict):
                    raise ValueError("Unknown maintenance item")
                self._item_change(config, BY_ID[ident], change)
            config = clean_config(config)
            await self.save(config=config)
        await self.after_change()
        return self.view()

    def _initial(self, value):
        mode = value.get("mode")
        if mode is None:
            return deepcopy(DEFAULT["initial"])
        if mode not in ("new", "serviced"):
            raise ValueError("Choose new vehicle or previous service")
        day = parse_date(value.get("date"))
        if day is None:
            raise ValueError("Enter the date")
        if not completed_on_or_before(day, self.today()):
            raise ValueError("A completed service cannot be in the future")
        return {"mode": mode, "date": day.isoformat(), "km": number(value.get("km"), what="mileage"),
                "completed": [i for i in value.get("completed", []) if i in BY_ID]}

    def _item_change(self, config, item, change):
        conf = config["items"].setdefault(item["id"], {})
        if "enabled" in change:
            if change["enabled"] is False:
                conf["enabled"] = False
            else:
                conf.pop("enabled", None)
        if change.get("reset") is True:  # restore factory defaults: interval (history stays)
            for key in ("months", "km"):
                conf.pop(key, None)
        if change.get("clear_base") is True:  # clear last service: the item's own manual baseline goes, history stays
            conf.pop("base", None)
        for key, what in (("months", "months"), ("km", "kilometres")):
            if key in change:
                if change[key] in (None, ""):
                    conf.pop(key, None)
                    continue
                if key == "km" and item["time_only"]:
                    raise ValueError("This item is time-based only")
                value = number(change[key], 1, 240 if key == "months" else 500000, what)
                conf[key] = int(value)
        if "base" in change:
            base = change["base"]
            if base in (None, {}):
                conf.pop("base", None)
            else:
                if not isinstance(base, dict):
                    raise ValueError("Enter the date")
                day = parse_date(base.get("date"))
                if day is None:
                    raise ValueError("Enter the date")
                if not completed_on_or_before(day, self.today()):
                    raise ValueError("A completed service cannot be in the future")
                conf["base"] = {"date": day.isoformat(), "km": number(base.get("km"), what="mileage")}
        config["items"][item["id"]] = clean_item(item, conf)

    async def record_save(self, data, admin_currency=None):
        async with self.lock:
            records = deepcopy(self.records)
            ident = data.get("id")
            old = next((r for r in records if r["id"] == ident), None) if ident else None
            if ident and old is None:
                raise ValueError("Choose a service record")
            keep = tuple(entry["id"] for entry in old["items"]) if old else ()
            clean = clean_record(data, self.powertrain, self.awd, self.today(), keep)
            if ident:
                clean.update(id=ident, created=old.get("created", time.time()), currency=old.get("currency"))
                if clean["cost"] is not None and admin_currency and not clean["currency"]:
                    clean["currency"] = admin_currency
                records[records.index(old)] = clean
            else:
                if len(records) >= MAX_RECORDS:
                    raise ValueError("The service history is full")
                clean.update(id=uuid.uuid4().hex, created=time.time(), currency=admin_currency if clean["cost"] is not None else None)
                records.append(clean)
            await self.save(records=records)
        await self.after_change(completed=None if ident else clean)
        return self.view()

    async def record_remove(self, ident):
        async with self.lock:
            records = [r for r in self.records if r["id"] != ident]
            if len(records) == len(self.records):
                raise ValueError("Choose a service record")
            await self.save(records=records)
        await self.after_change()
        return self.view()

    async def after_change(self, completed=None):
        """Recalculate, send a completion note when asked, and tell the cards once when the result changed."""
        try:
            if completed:
                await self.confirm_completed(completed)
            await self.notify_pass()
        except Exception:  # noqa: BLE001 - a notification problem must never undo a saved change
            _LOGGER.exception("Maintenance notifications for %s failed", self.runtime.vehicle)
        self.signature = self.summary_signature()
        self.runtime.hub.changed(self.runtime.vehicle)

    # the one-minute pass ----------------------------------------------------
    async def tick(self):
        """Called by the vehicle's own one-minute pass: no request to the car. Notifications and a card refresh only on change."""
        if self._tick_lock.locked():
            return
        async with self._tick_lock:
            try:
                await self.follow_unit()
                await self.notify_pass()
            except Exception:  # noqa: BLE001
                _LOGGER.exception("Maintenance notifications for %s failed", self.runtime.vehicle)
            signature = self.summary_signature()
            if signature != self.signature:
                self.signature = signature
                self.runtime.hub.changed(self.runtime.vehicle)

    # notifications (through the existing engine: recipients, history and delivery) ---
    def devices(self):
        engine = getattr(self.runtime, "notifications", None)
        chosen = self.config["notify"]["devices"]
        if chosen or engine is None:
            return chosen
        found = []
        for rule in engine.config.get("rules", []):
            if rule.get("enabled"):
                found += [d for d in rule.get("devices", []) if d not in found]
        return found

    def crossed(self, row):
        """Which reminders this item has reached: "d<N>" / "k<N>" for each configured lead, "due" and "over"."""
        notify, days, left = self.notify, row["remaining_days"], row["remaining_km"]
        keys = {f"d{n}" for n in notify["days"] if days is not None and days <= n}
        keys |= {f"k{n}" for n in notify["km"] if left is not None and left <= n}
        if (days is not None and days <= 0) or (left is not None and left <= 0):
            keys.add("due")
        if (days is not None and days < 0) or (left is not None and left < 0):
            keys.add("over")
        return keys

    def announcement(self, fresh):
        """The one reminder to announce for an item out of the newly reached ones: the tightest that the owner switched on.
        Returns (rank, kind, lead) with rank 3 overdue, 2 due, 1 a lead (kind "d" or "k"), or None."""
        notify = self.notify
        if "over" in fresh and notify["overdue"]:
            return 3, None, None
        if "due" in fresh and notify["due"]:
            return 2, None, None
        leads = [(int(k[1:]) / max(notify["days" if k[0] == "d" else "km"]), k[0], int(k[1:])) for k in fresh if k[0] in "dk" and k[1:].isdigit()]
        if leads:
            _, kind, lead = min(leads)
            return 1, kind, lead
        return None

    async def notify_pass(self):
        """Serialized so a scheduled pass and a change can never send the same reminder twice."""
        async with self._notify_lock:
            await self._notify_pass()

    async def _notify_pass(self):
        """One reminder pass. A reminder counts as delivered only once the notification service has accepted it for every
        phone, so a complete failure is retried later (with growing pauses) instead of being suppressed for good."""
        engine = getattr(self.runtime, "notifications", None)
        notify, unit = self.notify, "mi" if self.uk else "km"
        if engine is None or not self.config["enabled"] or not notify["enabled"] or not engine.config.get("enabled", True):
            return
        configured = {f"d{n}" for n in notify["days"]} | {f"k{n}" for n in notify["km"]} | {"due", "over"}
        events, changed = [], False
        for row in self.rows():
            if not row["enabled"]:
                continue  # a disabled item keeps its state, so re-enabling it does not repeat what was already sent
            if row["status"] in ("setup_required", "unavailable"):
                continue  # invalid or missing data never notifies and never changes what was already sent
            base = row["base"] or {}
            fingerprint = "|".join(str(x) for x in (base.get("date"), base.get("km"), row["interval_months"], row["interval_km"]))
            state = self.notified.get(row["id"])
            if state is not None and state.get("unit", "km") != unit:
                state = self.in_unit(state, unit, row, fingerprint)
            first = state is None or state.get("fp") != fingerprint
            if first:
                # A new baseline (service recorded or corrected) starts a new lifecycle. What is already reached when it is first
                # seen is announced once (only the tightest); a freshly measured "ok" starts quiet.
                state = {"fp": fingerprint, "fired": [], "known": []}
            fired, known = set(state.get("fired", [])) & configured, set(state.get("known", []))
            fresh = self.crossed(row) - fired
            if not first:
                unseen = fresh - known  # a lead the owner added later, or state saved by an older version: never announced as news
                fired |= unseen
                fresh -= unseen
            if fresh:
                event = self.announcement(fresh)
                if event:
                    events.append((row, event, fresh))  # marked as fired only after the phones accepted it
                else:
                    fired |= fresh  # nothing to announce for what was reached: not news later
            current = {"fp": fingerprint, "fired": sorted(fired), "known": sorted(configured), **({"unit": unit} if unit == "mi" else {})}
            if current != state or self.notified.get(row["id"]) is None:
                self.notified[row["id"]] = current
                changed = True
        if changed:
            await self.save_notified()
        if not events:
            return
        now = time.time()
        due = [group for group in events if self._attempts.setdefault(group[0]["id"], {"n": 0, "at": 0})["at"] <= now]
        if not due:
            return  # a failed delivery waits for its next try instead of repeating every minute
        if await self.send(due) in ("sent", "skipped"):
            for row, _event, keys in due:
                self._attempts.pop(row["id"], None)
                state = self.notified.get(row["id"])
                if state is not None:
                    state["fired"] = sorted(set(state.get("fired", [])) | set(keys))
            await self.save_notified()
            return
        for row, _event, _keys in due:
            attempt = self._attempts.setdefault(row["id"], {"n": 0, "at": 0})
            attempt["n"] += 1
            attempt["at"] = now + min(RETRY_MAX, 60 * 4 ** (attempt["n"] - 1))

    def in_unit(self, state, unit, row, fingerprint):
        """What was already sent for an item, after the odometer changed between kilometres and miles and with it the schedule.
        On the same last service nothing that is still true is announced again; what the new schedule moved ahead is news later."""
        if str(state.get("fp")).split("|")[:2] != fingerprint.split("|")[:2]:
            return state
        names = MILE_LEADS if unit == "mi" else {mi: km for km, mi in MILE_LEADS.items()}
        keys = {f"k{old}": f"k{new}" for old, new in names.items()}
        fired, known = ({keys.get(key, key) for key in state.get(part, [])} for part in ("fired", "known"))
        return {"fp": fingerprint, "fired": sorted(fired & self.crossed(row)), "known": sorted(known)}

    def distance(self, km):
        """A distance in whole units of this car."""
        return whole_miles(km) if self.uk else km

    def describe(self, row):
        """The short "how far away" of a reminder: singular and plural wording, so a phone never reads "1 days"."""
        parts = []
        if row["remaining_km"] is not None:
            left = self.distance(row["remaining_km"])
            late, ahead = ("{0} mi overdue", "{0} mi") if self.uk else ("{0} km overdue", "{0} km")
            parts.append((late, -left) if left < 0 else (ahead, left))
        if row["remaining_days"] is not None:
            days = row["remaining_days"]
            if days < 0:
                parts.append(("{0} day overdue" if days == -1 else "{0} days overdue", -days))
            else:
                parts.append(("{0} day" if days == 1 else "{0} days", days))
        return parts

    async def send(self, events):
        """One grouped message for everything newly reached in this pass; the title names the most urgent reminder. Returns
        the delivery status: only "sent" (or "skipped", nobody to tell) lets the caller mark the reminders as delivered."""
        from .phone_text import tr
        top = max(event[0] for _, event, _keys in events)
        if top == 3:
            title = tr(self.hass, "Service overdue")
        elif top == 2:
            title = tr(self.hass, "Service due")
        else:
            kinds = {event[1] for _, event, _keys in events}
            if len(kinds) > 1:
                title = tr(self.hass, "Service due soon")
            elif "k" in kinds:
                lead = self.distance(min(event[2] for _, event, _keys in events))
                title = (tr(self.hass, "Service in {0} mi") if self.uk else tr(self.hass, "Service in {0} km")).format(lead)
            else:
                lead = min(event[2] for _, event, _keys in events)
                title = tr(self.hass, "Service in 1 day") if lead == 1 else tr(self.hass, "Service in {0} days").format(lead)
        ordered = sorted(events, key=lambda group: -group[1][0])
        lines = []
        for row, _event, _keys in ordered[:6]:
            detail = ", ".join(tr(self.hass, text).format(value) for text, value in self.describe(row))
            lines.append(tr(self.hass, row["name"]) + (" (" + detail + ")" if detail else ""))
        if len(ordered) > 6:
            lines.append(tr(self.hass, "and {0} more").format(len(ordered) - 6))
        return await self.deliver(title, "\n".join(lines), "critical" if top == 3 else "warning" if top == 2 else "info")

    async def confirm_completed(self, record):
        from .phone_text import tr
        notify = self.config["notify"]
        if getattr(self.runtime, "notifications", None) is None or not (self.config["enabled"] and notify["enabled"] and notify["complete"]):
            return
        names = [tr(self.hass, BY_ID[entry["id"]]["name"]) for entry in record["items"]
                 if self.config["items"].get(entry["id"], {}).get("enabled", True) is not False]
        if names:
            await self.deliver(tr(self.hass, "Service recorded"), "\n".join(names), "info")

    async def deliver(self, title, message, severity):
        """Send one message to every chosen phone. A phone that already accepted this exact message is not asked again, so
        a partial failure only repeats the missing phones. "accepted" is what the notification service confirmed; whether
        the phone then shows it is outside what Home Assistant reports."""
        engine = self.runtime.notifications
        devices = self.devices()
        rule = {"id": "maintenance", "name": "Maintenance", "severity": severity, "data": {"notification_icon": "mdi:wrench"}}
        if not devices:
            await engine.record(rule, "skipped", title=title, message=message, deliveries=[])
            return "skipped"
        signature = title + "\n" + message
        accepted = self._partial.get(signature, set())
        waiting = [device for device in devices if device not in accepted]
        if not waiting:
            self._partial.pop(signature, None)
            return "sent"
        data = {"tag": "deepal_companion_maintenance_" + self.runtime.vehicle, "group": "deepal_companion_" + self.runtime.vehicle,
                "push": {"interruption-level": "passive" if severity == "info" else "time-sensitive"},
                "importance": "low" if severity == "info" else "high"}

        async def send(device):
            try:
                async with asyncio.timeout(15):
                    resolved = await engine.send_to_recipient(device, {"title": title, "message": message, "data": deepcopy(data)})
                return {"device": resolved, "status": "accepted"}
            except Exception as error:  # noqa: BLE001
                return {"device": device, "status": "error", "error": str(error)[:300] or type(error).__name__}
        outcomes = await asyncio.gather(*(send(d) for d in waiting))
        delivered = accepted | {o["device"] for o in outcomes if o["status"] == "accepted"}
        errors = [o for o in outcomes if o["status"] == "error"]
        if errors:
            if len(self._partial) > 8:
                self._partial.clear()  # only the message being retried matters; older ones are gone
            self._partial[signature] = delivered
        else:
            self._partial.pop(signature, None)
        status = "sent" if not errors else "partial" if delivered else "error"
        await engine.record(rule, status, title=title, message=message, deliveries=outcomes)
        await engine.persist()
        return status


async def request(runtime, hass, op, data, is_admin):
    """The WebSocket operations of the Maintenance page. Reading is open to every user of the vehicle; changes need an administrator."""
    manager = getattr(runtime, "maintenance", None)
    if manager is None:
        raise ValueError("Maintenance is not ready")
    if op == "maintenance_get":
        return manager.view(data)
    if not is_admin:
        raise PermissionError("Administrator access is required to change maintenance")
    if op == "maintenance_patch":
        return await manager.patch(data)
    currency = getattr(getattr(hass, "config", None), "currency", None) or "EUR"
    if op == "maintenance_record_save":
        return await manager.record_save(data, currency)
    if op == "maintenance_record_remove":
        ident = data.get("id")
        if not isinstance(ident, str):
            raise ValueError("Choose a service record")
        return await manager.record_remove(ident)
    raise ValueError("Unknown Companion operation")

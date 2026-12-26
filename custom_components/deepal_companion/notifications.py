"""Integration-owned vehicle alerts, delivery and bounded notification activity."""
from __future__ import annotations

import asyncio
from copy import deepcopy
from functools import partial
import hashlib
import json
import logging
import math
import re
import time
import uuid

from .const import expected_entity, normalise_charge_target, vehicle_entity
from .phone_text import tr
from .trips import number, odometer_unit, to_unit

SERVICE = re.compile(r"^mobile_app_[a-z0-9_]+$")
ENTITY = re.compile(r"^notify\.[a-z0-9_]+$")
IDENTITY = re.compile(r"^[a-zA-Z0-9_-]{1,80}$")
DEFAULT = {"enabled": False, "rules": []}
_LOGGER = logging.getLogger(__name__)
# A delivery that reached nobody is retried a bounded number of times with a growing wait, so a phone or the Mobile App data
# that is briefly unavailable does not use up an alert. A recipient skipped by its own condition is never retried.
RETRY_WAITS = (60, 120, 240)


async def action_user(hass, context):
    """The Home Assistant user who tapped an actionable notification, or None.

    The iOS and Android Companion apps both send the tapping user's context with
    ``mobile_app_notification_action``. A missing, unknown or system-generated user is treated as
    unauthorized: there is deliberately no weaker fallback, because the event itself can be fired
    by anything with access to Home Assistant's event bus.
    """
    user_id = getattr(context, "user_id", None)
    auth = getattr(hass, "auth", None)
    get_user = getattr(auth, "async_get_user", None)
    if not user_id or get_user is None:
        return None
    try:
        user = await get_user(user_id)
    except Exception:  # noqa: BLE001 - an auth failure must never authorize a command
        return None
    if user is None or getattr(user, "system_generated", False) or getattr(user, "is_active", True) is False:
        return None  # a disabled account keeps its old permissions, so it must not authorize a command
    return user


def permitted(user, entity, policy="control"):
    """Whether the user may use this entity. A permission error is a refusal, never a grant."""
    if user is None or not isinstance(entity, str) or not entity:
        return False
    try:
        from homeassistant.auth.permissions.const import POLICY_CONTROL, POLICY_READ
        return bool(user.permissions.check_entity(entity, POLICY_CONTROL if policy == "control" else POLICY_READ))
    except Exception:  # noqa: BLE001
        return False


def vehicle_key(vehicle):
    """A short, stable key for one vehicle, safe inside a notification action (never the VIN itself)."""
    return hashlib.sha256(str(vehicle).encode()).hexdigest()[:12]


PARKED_PRESETS = ("unlocked", "open", "lights", "climate", "comfort")


def migrate_parked(config, vehicle_config, has_entity, resolve=None):
    """Update saved alerts that still use the old "parked" check (power status off for a fixed time) to the current one:
    the car is off, or it is on but the odometer has not changed. Nothing has to be saved again by hand. Only the saved
    condition changes; the user's times, texts and switches stay as they are. Returns True when something changed."""
    changed = False
    resolve = resolve or (lambda logical: vehicle_config.get("entities", {}).get(logical) or expected_entity(vehicle_config, logical))
    power, odo = resolve("sensor.power_status"), resolve("sensor.total_odometer")
    if not has_entity(power) or not has_entity(odo):
        return changed
    old = re.compile(r"\(is_state\('" + re.escape(power) + r"', 'off'\) and \(now\(\) - states\." + re.escape(power) + r"\.last_changed\)\.total_seconds\(\) >= \d+\)")
    for rule in config.get("rules", []):
        condition = rule.get("condition", "")
        options = rule.get("preset_options") if isinstance(rule.get("preset_options"), dict) else {}
        advanced = options.get("adv") if isinstance(options.get("adv"), dict) else {}
        if rule.get("preset") not in PARKED_PRESETS or advanced.get("on") is True or odo in condition or not old.search(condition):
            continue
        delay = options.get("delay") if type(options.get("delay")) is int else int(rule.get("delay", 0)) // 60
        wait = options.get("wait") if type(options.get("wait")) is int else 30
        seconds = max(120, (max(wait, 10) - delay) * 60)
        fresh = (f"(is_state('{power}', 'off') or (is_state('{power}', 'on') and (states.{power} is not none and (now() - states.{power}.last_changed).total_seconds() >= {seconds})"
                 f" and (states.{odo} is not none and (now() - states.{odo}.last_changed).total_seconds() >= {seconds})))")
        rule["condition"] = old.sub(lambda _: fresh, condition, count=1)
        changed = True
    return changed


READ_ENTITY = re.compile(r"""(?:states\.|states\(\s*['"]|states\[\s*['"]|is_state\(\s*['"]|state_attr\(\s*['"])([a-z_]+\.[a-z0-9_]+)""")  # car sensors an alert reads
UNGUARDED_AGE = re.compile(r"(?<!is not none and )\(now\(\) - states\.([a-z0-9_]+\.[a-z0-9_]+)\.last_changed\)")


def migrate_entity_guard(config):
    """Add the "sensor exists" check in front of saved alert conditions that read states.<entity>.last_changed. Without it a
    sensor that is not loaded yet (None, for example just after a Home Assistant restart) makes the condition a template
    error. Only the guard is added: texts, times and switches stay as they are. Returns True when something changed."""
    changed = False
    for rule in config.get("rules", []):
        condition = rule.get("condition", "")
        if not isinstance(condition, str) or not UNGUARDED_AGE.search(condition):
            continue
        rule["condition"] = UNGUARDED_AGE.sub(lambda m: f"states.{m[1]} is not none and {m[0]}", condition)
        changed = True
    return changed


def rename_entity_text(text, old, new):
    """The text with the entity id `old` replaced by `new`, only where it is a whole entity id (binary_sensor.cable is
    not found inside binary_sensor.cable_2 or my_binary_sensor.cable)."""
    if not isinstance(text, str) or not old or old == new or old not in text:
        return text
    return re.sub(r"(?<![a-z0-9_])" + re.escape(old) + r"(?![a-z0-9_])", lambda _: new, text)


def _rule_texts(rule):
    """Every saved text of an alert rule that can name an entity: the condition, each string variable, each check's
    test and show, and the builder's entity. Yields (holder, key) pairs."""
    yield rule, "condition"
    variables = rule.get("variables")
    if isinstance(variables, dict):
        for key, value in variables.items():
            if isinstance(value, str):
                yield variables, key
    for check in rule.get("checks") or []:
        if isinstance(check, dict):
            yield check, "test"
            yield check, "show"
    builder = rule.get("builder")
    if isinstance(builder, dict):
        yield builder, "entity"


def _rewrite_rule(rule, fix):
    """Apply fix(text) to every entity-bearing text of the rule. Returns True when something changed."""
    changed = False
    for holder, key in list(_rule_texts(rule)):
        text = holder.get(key)
        if not isinstance(text, str):
            continue
        fixed = fix(text)
        if fixed != text:
            holder[key] = fixed
            changed = True
    return changed


def rename_entity_in_rules(config, old, new):
    """Follow a renamed entity in the saved alerts (condition, variables, checks, builder). Returns True when something
    changed."""
    changed = False
    for rule in config.get("rules", []):
        if isinstance(rule, dict) and _rewrite_rule(rule, lambda text: rename_entity_text(text, old, new)):
            changed = True
    return changed


def migrate_renamed(config, vehicle_config, known, resolve):
    """A car sensor renamed while Home Assistant was off: a saved alert still names the old id, which Home Assistant
    does not know any more, while the car's entity for that role now resolves to another known id. The condition,
    variables, checks and builder follow it. Returns True when something changed."""
    changed = False
    prefix = "." + (vehicle_config or {}).get("prefix", "s05") + "_"
    saved = {value: logical for logical, value in ((vehicle_config or {}).get("entities") or {}).items() if value}
    for rule in config.get("rules", []):
        if not isinstance(rule, dict):
            continue
        names = []
        for holder, key in _rule_texts(rule):
            text = holder.get(key)
            if not isinstance(text, str):
                continue
            if holder is rule.get("builder") and key == "entity":
                names.append(text.strip())
            else:
                names.extend(READ_ENTITY.findall(text))
        renames = {}
        for entity in dict.fromkeys(n for n in names if n):
            if known(entity):
                continue
            logical = saved.get(entity) or (entity.replace(prefix, ".", 1) if prefix in entity else None)
            current = resolve(logical) if logical else ""
            if current and current != entity and known(current):
                renames[entity] = current

        def fix(text, renames=renames):
            for entity, current in renames.items():
                text = rename_entity_text(text, entity, current)
            return text
        if renames and _rewrite_rule(rule, fix):
            changed = True
    return changed


CABLE_TEST = re.compile(r"not\s+is_state\('([^']+)',\s*'off'\)")


def migrate_charge_done(config, vehicle_config, has_entity, resolve=None):
    """Correct saved "Charging complete" alerts that were written with the old test: it fired while the cable was still
    in, so a solar dip or a charger pause below 100 % sent "Charging complete". Only the cable test in the saved
    condition changes (still plugged -> unplugged); texts, times and switches stay as they are, and nothing has to be
    saved again by hand. Returns True when something changed."""
    changed = False
    resolve = resolve or (lambda logical: vehicle_config.get("entities", {}).get(logical) or expected_entity(vehicle_config, logical))
    plug = resolve("binary_sensor.charger_plugged")
    if not has_entity(plug):
        return changed
    # The saved text may name the plug sensor under the expected id or under a renamed/mapped one, so the cable test is
    # flipped wherever it appears instead of matching one exact string (either entity id is accepted).
    for rule in config.get("rules", []):
        if rule.get("preset") != "charge_done":
            continue
        condition = rule.get("condition", "")
        flipped = CABLE_TEST.sub(lambda match: f"is_state('{match.group(1)}', 'off')", condition)
        if flipped != condition:
            rule["condition"] = flipped
            changed = True
    return changed


COMFORT_END = "{%- endfor -%}"
REMOTE_CLIMATE = 20  # minutes; a remote start ends by itself after 15, so only a climate that was forgotten is reported


def migrate_climate_alert(config, vehicle_config, has_entity, resolve=None, name="Climate"):
    """"Climate left on" became a part of "Comfort functions left on". A saved comfort alert also watches the climate from
    now on (the same lines as notification-rules.js writes), and the separate alert goes. Texts, times and phones stay as
    they are. When only the climate alert was on, the comfort alert is switched on, so nobody loses a warning. An active
    climate alert without a comfort alert beside it stays as it is. Returns True when something changed."""
    resolve = resolve or (lambda logical: vehicle_config.get("entities", {}).get(logical) or expected_entity(vehicle_config, logical))
    running, climate = resolve("binary_sensor.climate_on"), resolve("climate.cabin_climate")
    if running and has_entity(running):
        entity, test = running, f"is_state('{running}', 'on')"
    elif climate and has_entity(climate):
        entity, test = climate, f"states('{climate}') not in ['off', 'unavailable', 'unknown']"
    else:
        return False
    changed = False
    rules = config.get("rules", [])
    old = next((r for r in rules if r.get("preset") == "climate"), None)
    comfort = next((r for r in rules if r.get("preset") == "comfort"), None)
    if comfort and entity not in comfort.get("condition", "") and COMFORT_END in comfort.get("condition", ""):
        options = comfort.get("preset_options") if isinstance(comfort.get("preset_options"), dict) else {}
        delay = options.get("delay") if type(options.get("delay")) is int else int(comfort.get("delay", 0)) // 60
        added = "\n".join((COMFORT_END, f"{{%- if {test} and (states.{entity} is not none and (now() - states.{entity}.last_changed).total_seconds() >= {max(0, REMOTE_CLIMATE - delay) * 60}) -%}}",
                           f"{{%- set ns.l = [{json.dumps(name, ensure_ascii=False)}] + ns.l -%}}", "{%- endif -%}"))
        changed = _rewrite_rule(comfort, lambda text: text.replace(COMFORT_END, added, 1))
    if old and (comfort or not old.get("enabled")):
        events = (config.get("ui") or {}).get("events")
        if old.get("enabled") and not comfort.get("enabled"):
            comfort["enabled"] = True
            comfort["devices"] = comfort.get("devices") or list(old.get("devices", []))
            if isinstance(events, dict) and isinstance(events.get("comfort"), dict):
                events["comfort"]["on"] = True
        if isinstance(events, dict):
            events.pop("climate", None)
        rules.remove(old)
        changed = True
    return changed


def notification_tag(vehicle, rule_id, *, test=False):
    """HA maps tag to APNs collapse ID, which is limited to 64 UTF-8 bytes."""
    if test:
        return "deepal_companion_test_" + uuid.uuid4().hex
    tag = f"deepal_companion_{vehicle}_{rule_id}"
    if len(tag.encode("utf-8")) <= 64:
        return tag
    identity = json.dumps([vehicle, rule_id], ensure_ascii=True).encode("utf-8")
    return "deepal_companion_" + hashlib.sha256(identity).hexdigest()[:40]


def validate(value):
    """Validate even disabled rules, so enabling cannot reveal malformed options."""
    if not isinstance(value, dict) or type(value.get("enabled")) is not bool:
        raise ValueError("Expected notification settings")
    rules = value.get("rules")
    if not isinstance(rules, list) or len(rules) > 32:
        raise ValueError("Use up to 32 notification rules")
    result = {"enabled": value["enabled"], "rules": []}
    if "live_charging" in value:
        from .live_charging import validate_live
        result["live_charging"] = validate_live(value["live_charging"])
    if "live_climate" in value or "live_open" in value:
        from .live_status import validate_all
        result.update(validate_all(value))
    if "ui" in value:
        if not isinstance(value["ui"], dict) or len(json.dumps(value["ui"], allow_nan=False)) > 100000:
            raise ValueError("Invalid notification preferences")
        result["ui"] = deepcopy(value["ui"])
    ids = set()
    for source in rules:
        if not isinstance(source, dict):
            raise ValueError("Invalid notification rule")
        rule = deepcopy(source)
        ident = rule.get("id", "")
        if not isinstance(ident, str) or not IDENTITY.fullmatch(ident) or ident in ids:
            raise ValueError("Rule IDs must be unique")
        ids.add(ident)
        for key, limit in {"name": 120, "title": 500, "message": 4000, "condition": 8000, "url": 300}.items():
            text = rule.get(key, "")
            if not isinstance(text, str) or len(text) > limit:
                raise ValueError("Invalid " + key)
            rule[key] = text
        if not rule["name"].strip() or not rule["condition"].strip() or not rule["message"].strip():
            raise ValueError("A name, condition and message are required")
        if type(rule.get("enabled")) is not bool:
            raise ValueError("Rule enabled must be true or false")
        for key, maximum, default in (("delay", 86400, 0), ("repeat", 86400, 0), ("max_sends", 20, 1), ("cooldown", 604800, 1800)):
            number = rule.get(key, default)
            if type(number) not in (int, float) or not math.isfinite(number) or not 0 <= number <= maximum or (key == "max_sends" and (number < 1 or int(number) != number)):
                raise ValueError("Invalid " + key)
            rule[key] = number
        devices = rule.get("devices", [])
        if not isinstance(devices, list) or len(devices) > 20 or any(not isinstance(s, str) or not (SERVICE.fullmatch(s) or ENTITY.fullmatch(s)) for s in devices):
            raise ValueError("Choose mobile app notification devices")
        rule["devices"] = list(dict.fromkeys(devices))
        conditions = rule.get("recipient_conditions", {})
        if not isinstance(conditions, dict) or any(key not in devices or not isinstance(template, str) or len(template)>2000 for key,template in conditions.items()):
            raise ValueError("Invalid recipient conditions")
        rule["recipient_conditions"] = conditions
        if rule["enabled"] and not devices:
            raise ValueError("Choose a device for each enabled rule")
        variables = rule.get("variables", {})
        if not isinstance(variables, dict) or len(variables) > 30 or any(not re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_]{0,49}", k) or k in {"states", "state_attr", "is_state", "now", "repeat"} or not isinstance(v, str) or len(v) > 8000 for k, v in variables.items()):
            raise ValueError("Invalid message variables")
        rule["variables"] = variables
        if rule.get("severity", "info") not in {"info", "important", "critical"}:
            raise ValueError("Unknown notification priority")
        rule["severity"] = rule.get("severity", "info")
        quiet = rule.get("quiet", {"enabled": False, "from": "22:00", "to": "07:00", "mode": "silent"})
        if not isinstance(quiet, dict) or type(quiet.get("enabled")) is not bool or quiet.get("mode") not in {"silent", "skip"} or any(not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", str(quiet.get(k, ""))) for k in ("from", "to")):
            raise ValueError("Invalid quiet hours")
        rule["quiet"] = quiet
        extra = rule.get("data", {})
        if not isinstance(extra, dict) or len(json.dumps(extra, allow_nan=False)) > 12000:
            raise ValueError("Invalid extra notification data")
        if "actions" in extra or "tag" in extra:
            raise ValueError("Use the action buttons and tag controls")
        if "push" in extra and not isinstance(extra["push"], dict):
            raise ValueError("Push options must be an object")
        rule["data"] = extra
        buttons = rule.get("buttons", ["dismiss"])
        if not isinstance(buttons, list) or any(b not in {"dismiss", "open", "lock"} for b in buttons):
            raise ValueError("Unknown notification button")
        rule["buttons"] = list(dict.fromkeys(buttons))
        checks = rule.get("checks", [])
        if not isinstance(checks, list) or len(checks) > 24 or any(
                not isinstance(c, dict) or any(not isinstance(c.get(k, ""), str) for k in ("label", "test", "show", "help")) or not c.get("label") or not c.get("test")
                or len(c["label"]) > 160 or len(c["test"]) > 3000 or len(c.get("show", "")) > 1500 or len(c.get("help", "")) > 1500 for c in checks):
            raise ValueError("Invalid condition checks")
        rule["checks"] = [{"label": c["label"], "test": c["test"], "show": c.get("show", ""), "help": c.get("help", "")} for c in checks]
        rule["clear_on_resolve"] = rule.get("clear_on_resolve", True)
        if type(rule["clear_on_resolve"]) is not bool:
            raise ValueError("Clear on resolve must be true or false")
        if rule["enabled"] and rule.get("builder") and not re.fullmatch(r"[a-z_]+\.[a-z0-9_]+", str(rule["builder"].get("entity", ""))):
            raise ValueError("Choose an entity for your custom alert")
        result["rules"].append(rule)
    return result


_MISSING = object()
CONFLICT = "Notification settings changed elsewhere. Reload before saving."


def merge3(base, theirs, mine):
    """Three-way merge: keep what each side changed, reject only the same field changed in two ways."""
    if mine == theirs or theirs == base:
        return mine
    if mine == base:
        return theirs
    if isinstance(base, dict) and isinstance(theirs, dict) and isinstance(mine, dict):
        merged = {}
        for key in dict.fromkeys([*theirs, *mine, *base]):
            value = merge3(base.get(key, _MISSING), theirs.get(key, _MISSING), mine.get(key, _MISSING))
            if value is not _MISSING:
                merged[key] = value
        return merged
    raise ValueError(CONFLICT)


def merge_config(base, theirs, mine):
    """Merge a save made from an older copy (base) into the settings stored since (theirs)."""
    def split(config):
        return ({k: v for k, v in config.items() if k != "rules"}, {r["id"]: r for r in config.get("rules", [])})
    (base_rest, base_rules), (their_rest, their_rules), (my_rest, my_rules) = split(base), split(theirs), split(mine)
    merged = merge3(base_rest, their_rest, my_rest)
    rules = merge3(base_rules, their_rules, my_rules)
    order = [ident for ident in my_rules if ident in rules] + [ident for ident in their_rules if ident in rules and ident not in my_rules]
    return {**merged, "rules": [rules[ident] for ident in order]}


def apply_silent(data):
    """The quiet-hours look of a push: passive, no sound, low priority. Shared by the alerts and the Charger limit messages."""
    data["push"] = {"interruption-level": "passive", "sound": "none"}
    data.update(importance="low", priority="normal", channel="Deepal Companion Silent")
    return data


def quiet_now(quiet, minute):
    if not quiet["enabled"] or quiet["from"] == quiet["to"]:
        return False
    start, end = quiet["from"], quiet["to"]
    return start <= minute < end if start < end else minute >= start or minute < end


LIMIT_GUARDED = ("charge_done", "plugged_idle", "charge_interrupted")  # the charger was stopped on purpose: these would only repeat what the Charger limit says
_OWN_NUMBER = re.compile(r"(\| float\(0\) >= )(\d+)(?![\d.])\)")  # the battery level compared with the alert's own number (not the 0.5 A current check)


_FUEL_LIMIT = re.compile(r"(\| float\(100000\) < )(\d+)(?![\d.])")  # the limit of "Low fuel", saved in km


def fuel_condition(rule, text, unit):
    """The "Low fuel" condition compares the sensor itself with a limit saved in km. A sensor that reports miles gets the limit in
    miles, rounded as the settings show it. Nothing saved is changed."""
    if rule.get("preset") != "fuel_low" or odometer_unit(unit) != "mi":
        return text
    return _FUEL_LIMIT.sub(lambda m: m[1] + str(math.floor(to_unit(int(m[2]), "km", "mi") + .5)), text)


def limit_condition(rule, goal):
    """The saved "Charge limit reached" condition with the alert's own number replaced by the charging target (1-99 %).
    Rules saved before the alert followed the target carry the number as text, so it is swapped when the rule is evaluated:
    nothing has to be saved again. A condition that already follows the target (or has no number) is returned unchanged."""
    condition = rule.get("condition", "")
    if rule.get("preset") != "charge_target" or "charge_target_pct" in condition or not 1 <= goal <= 99:
        return condition
    return _OWN_NUMBER.sub(lambda m: m[1] + str(goal) + ")", condition, count=1)


class NotificationEngine:
    def __init__(self, runtime):
        self.runtime, self.hass = runtime, runtime.hass
        self.config = deepcopy(DEFAULT)
        self.state, self.history = {}, []
        self.baseline = set()  # rules whose condition has not yet been seen false since the engine started
        # Availability of the car sensors the alerts read, in memory only (F-01). An entity that goes unknown/unavailable
        # and comes back with the same value has not measured anything new, even though Home Assistant gives it a fresh
        # last_changed; a value that really differs is a change. A restart starts empty: the start-up baseline covers it.
        self._lost = {}         # entity -> (state, unit) it had before it became unknown/unavailable/missing
        self._recovered = {}    # entity -> time it came back with that same value and unit
        self._changed = {}      # entity -> time its value last really changed
        self._inactive_at = {}  # rule id -> time of the last evaluation in which its condition was false
        self._watched = set()
        self.state_unsub = None
        self.lock = asyncio.Lock()
        self.stopped = False
        self.unsub = None
        self.event_unsub = None

    async def start(self):
        from homeassistant.helpers.event import async_track_time_interval
        from datetime import timedelta
        self.config = validate(await self.db("get", self.runtime.vehicle, "local_notifications", DEFAULT))
        corrected = migrate_parked(self.config, self.runtime.config, lambda entity: self.hass.states.get(entity) is not None,
                                   lambda logical: vehicle_entity(self.runtime, logical))
        if migrate_charge_done(self.config, self.runtime.config, lambda entity: self.hass.states.get(entity) is not None,
                               lambda logical: vehicle_entity(self.runtime, logical)):
            corrected = True
        if migrate_entity_guard(self.config):
            corrected = True
        if migrate_climate_alert(self.config, self.runtime.config, lambda entity: self.hass.states.get(entity) is not None,
                                 lambda logical: vehicle_entity(self.runtime, logical), tr(self.hass, "Climate")):
            corrected = True
        known = lambda entity: self.runtime.known_entity(entity) if hasattr(self.runtime, "known_entity") else self.hass.states.get(entity) is not None  # noqa: E731
        if migrate_renamed(self.config, self.runtime.config, known, lambda logical: vehicle_entity(self.runtime, logical)):
            corrected = True
        if corrected:
            await self.db("put", self.runtime.vehicle, "local_notifications", self.config)
        self.state = await self.db("get", self.runtime.vehicle, "local_notification_state", {})
        self.history = await self.db("get", self.runtime.vehicle, "local_notification_history", [])
        if any("id" not in item for item in self.history):
            for item in self.history:
                item.setdefault("id", uuid.uuid4().hex)
            await self.db("put", self.runtime.vehicle, "local_notification_history", self.history)
        from .live_charging import LiveCharging
        from .live_status import LiveStatus
        self.live, self.live_status = LiveCharging(self), LiveStatus(self)
        await self.live.start()
        await self.live_status.start()
        # A pending duration must be observed again after restart. Sent/dismissed latches survive.
        for state in self.state.values():
            state["since"] = None
        self.arm_baseline()
        self.watch_entities()
        from homeassistant.core import callback
        self.state_unsub = self.hass.bus.async_listen(
            "state_changed", callback(lambda event: self.note_state(event.data.get("entity_id"), event.data.get("old_state"), event.data.get("new_state"))))
        self.unsub =async_track_time_interval(self.hass, self.tick, timedelta(seconds=15))
        self.event_unsub = self.hass.bus.async_listen("mobile_app_notification_action", self.action)

    async def db(self, *args):
        return await self.runtime.hub.db(*args)

    async def rename_entity(self, old, new):
        """Home Assistant renamed an entity: the saved alert conditions follow it, and the change is saved. Returns True
        when a rule changed."""
        async with self.lock:
            if not rename_entity_in_rules(self.config, old, new):
                return False
            await self.db("put", self.runtime.vehicle, "local_notifications", self.config)
            return True

    def recipients(self):
        """Discover enabled Mobile App notify entities without exposing push credentials."""
        from homeassistant.helpers import entity_registry as er, device_registry as dr
        from homeassistant.util import slugify
        registry, devices = er.async_get(self.hass), dr.async_get(self.hass)
        trackers = {e.device_id: e.entity_id for e in registry.entities.values() if e.domain == "device_tracker" and e.platform == "mobile_app" and e.device_id and not e.disabled_by}
        rows = []
        for entity in registry.entities.values():
            if entity.domain != "notify" or entity.platform != "mobile_app" or entity.disabled_by:
                continue
            entry = self.hass.config_entries.async_get_entry(entity.config_entry_id)
            if entry is None or entry.domain != "mobile_app":
                continue
            device = devices.async_get(entity.device_id) if entity.device_id else None
            tracker = trackers.get(entity.device_id, "")
            rows.append({"svc": entity.entity_id, "name": entity.name or (device.name_by_user or device.name if device else None) or entry.title,
                         "tracker": tracker, "legacy_service": "mobile_app_" + slugify(entry.data.get("device_name", entry.title))})
        return sorted(rows, key=lambda row: (row["name"].casefold(), row["svc"]))

    def phone_names(self, webhook):
        """The names under which a phone registration can be saved: its notification entity first, then the older service
        name. Empty when the phone is unknown or switched off."""
        try:
            from homeassistant.helpers import entity_registry as er
            registry = er.async_get(self.hass)
            for row in self.recipients():
                entity = registry.async_get(row["svc"])
                entry = self.hass.config_entries.async_get_entry(entity.config_entry_id) if entity else None
                if entry is not None and entry.data.get("webhook_id") == webhook:
                    return [row["svc"], row["legacy_service"]]
        except Exception:  # an unreadable registry must not stop the notifications
            pass
        return []

    def recipient_os(self, recipient):
        """The phone's platform ("ios" or "android"), or "" when it cannot be told."""
        try:
            from homeassistant.helpers import entity_registry as er
            entity = er.async_get(self.hass).async_get(recipient)
            entry = self.hass.config_entries.async_get_entry(entity.config_entry_id) if entity else None
            return str((entry.data if entry else {}).get("os_name", "")).lower()
        except Exception:
            return ""

    async def send_to_recipient(self, recipient, payload):
        """Use the entity's current registration for rich Mobile App notifications."""
        if not ENTITY.fullmatch(recipient):
            # Preserve saved legacy rules, but resolve an unambiguous enabled entity.
            matches = [row for row in self.recipients() if row["legacy_service"] == recipient]
            if len(matches) > 1:
                raise ValueError("Multiple Mobile App registrations match. Select the current phone in Notifications.")
            if not matches:
                await self.hass.services.async_call("notify", recipient, payload, blocking=True)
                return recipient
            recipient = matches[0]["svc"]
        from homeassistant.helpers import entity_registry as er
        try:
            from homeassistant.components.mobile_app.const import DOMAIN, DATA_NOTIFY
        except ImportError as error:  # Home Assistant changed the Mobile App internals this integration uses
            raise ValueError("This Home Assistant version is not supported for Mobile App notifications. Update Deepal Companion.") from error
        entity = er.async_get(self.hass).async_get(recipient)
        if entity is None or entity.platform != "mobile_app" or entity.disabled_by:
            raise ValueError("Selected Mobile App notification entity is unavailable. Select your phone again.")
        entry = self.hass.config_entries.async_get_entry(entity.config_entry_id)
        if entry is None or entry.domain != DOMAIN:
            raise ValueError("Selected phone registration is unavailable")
        notifier = self.hass.data.get(DOMAIN, {}).get(DATA_NOTIFY)
        webhook = entry.data.get("webhook_id")
        if notifier is None or not webhook:
            raise ValueError("Mobile App notifications are not ready. Reload the Mobile App integration.")
        # HA's rich notification transport accepts exact registration targets. The
        # entity send_message action currently supports only title and message.
        await notifier.async_send_message(**payload, target=[webhook])
        return recipient

    async def save(self, value, expected=None):
        config = validate(value)
        async with self.lock:
            merged = expected is not None and expected != self.config
            if merged:
                # Another tab or device saved first: keep both sets of changes unless they collide.
                config = validate(merge_config(expected, self.config, config))
            for rule in config["rules"]:
                await self.preview(rule)
            await self.db("put", self.runtime.vehicle, "local_notifications", config)
            previous = {r["id"]: r for r in self.config["rules"]}
            current = {r["id"]: r for r in config["rules"]}
            # An alert that is switched off or removed can no longer clear itself, so clear it here.
            stale = [old for old in self.config["rules"]
                     if self.state.get(old["id"], {}).get("count") and old.get("clear_on_resolve", True)
                     and (not config["enabled"] or old["id"] not in current or not current[old["id"]]["enabled"])]
            last_sent = {old["id"]: self.state[old["id"]].get("last", 0) for old in stale}
            # A phone removed from an alert that is still on can no longer be reached by that alert's clear: clear it here.
            dropped = [(old, [device for device in old["devices"] if device not in current[old["id"]]["devices"]])
                       for old in self.config["rules"]
                       if config["enabled"] and old["id"] in current and current[old["id"]]["enabled"]
                       and old.get("clear_on_resolve", True) and self.state.get(old["id"], {}).get("count")]
            dropped = [(old, gone) for old, gone in dropped if gone]
            # Editing never rearms an already-sent issue. Restart only its pending duration.
            self.state = {r["id"]: self.state.get(r["id"], {}) for r in config["rules"]}
            for old in stale:
                if old["id"] in self.state:
                    self.state[old["id"]] = {"last": last_sent[old["id"]]}
            for rule in config["rules"]:
                if rule != previous.get(rule["id"]):
                    self.state[rule["id"]]["since"] = None
            self.config = config
            # The settings are saved: what follows (a phone that cannot be reached) must never read as a failed save.
            after = [partial(self.clear_rule, old) for old in stale] + [partial(self.clear_rule, old, gone) for old, gone in dropped]
            after += [getattr(self, name).tick for name in ("live", "live_status") if hasattr(self, name)] + [self.persist]
            for step in after:
                try:
                    await step()
                except Exception:  # noqa: BLE001
                    _LOGGER.warning("The alert settings were saved, but a step after it failed", exc_info=True)
            return merged

    async def clear_rule(self, rule, devices=None):
        """Remove this rule's delivered notification from its devices (or from `devices`, when a phone was removed)."""
        for service in rule["devices"] if devices is None else devices:
            try:
                async with asyncio.timeout(2):
                    await self.send_to_recipient(service, {"message": "clear_notification", "data": {"tag": notification_tag(self.runtime.vehicle, rule["id"])}})
            except Exception as error:
                await self.record(rule, "error", error="Could not clear notification: " + str(error)[:200])

    async def render(self, text, variables):
        from homeassistant.helpers.template import Template
        try:
            return Template(text, self.hass).async_render(variables, parse_result=False)
        except Exception as error:
            raise ValueError("Notification template: " + str(error)[:300]) from error

    def limit_quiet(self):
        """True while the quiet hours of the first enabled alert that has quiet hours switched on are running. The Charger limit
        uses it for its own non-critical messages (it has no quiet hours of its own)."""
        rule = next((r for r in self.config.get("rules", []) if r.get("enabled") and (r.get("quiet") or {}).get("enabled")), None)
        if rule is None:
            return False
        from homeassistant.util import dt as dt_util
        return quiet_now(rule["quiet"], dt_util.now().strftime("%H:%M"))

    def limit_vars(self):
        """What the Charger limit is doing, for the alert conditions: the charging target (0 = none), whether the charger is
        stopped on purpose, and whether it is stopped or about to be. The last two are True only when the limit will really
        tell the phones itself (master switch on, a phone chosen), so no alert is lost when it cannot."""
        limiter = getattr(self.runtime, "charger_limit", None)
        try:
            target = limiter.target() if limiter is not None else normalise_charge_target(float(self.runtime.config.get("charge_target") or 0))
        except Exception:  # noqa: BLE001 - a bad value must never stop the alerts
            target = 0
        stopped = stopping = False
        if limiter is not None:
            try:
                delivers = limiter.delivers()
                stopped = bool(delivers and limiter.holds())
                stopping = bool(delivers and limiter.stopping())
            except Exception:  # noqa: BLE001
                stopped = stopping = False
        return {"charge_target_pct": target, "limit_stopped": stopped, "limit_stopping": stopping}

    async def context(self, rule, index=1):
        context = {"repeat": {"index": index}, **self.limit_vars()}
        for key, template in rule["variables"].items():
            context[key] = await self.render(template, context)
            if key in ("range", "fuel_range"):
                context[key] = self.shown_range(rule, key, context[key])
        return context

    def unit_of(self, entity):
        state = self.hass.states.get(entity) if entity else None
        return odometer_unit((getattr(state, "attributes", None) or {}).get("unit_of_measurement"))

    def car_unit(self):
        """The unit the car counts in, that of its odometer; None when it does not say."""
        return self.unit_of((getattr(self.runtime, "entities", None) or {}).get("odo"))

    def range_unit(self, rule, key):
        """The unit the sensor behind {range} or {fuel_range} reports."""
        entity = READ_ENTITY.search(str((rule.get("variables") or {}).get(key, "")))
        return self.unit_of(entity[1]) if entity else None

    def shown_range(self, rule, key, value):
        """A range in the unit the car counts in, whatever unit its own sensor uses."""
        own, car, amount = self.range_unit(rule, key), self.car_unit(), number(value)
        return value if amount is None or not own or not car or own == car else math.floor(to_unit(amount, own, car) + .5)

    def arm_baseline(self):
        """After a start (and a Home Assistant restart, which resets every sensor's last_changed) a condition that is already true
        is not a new event: a rule must be seen false, with its sensors loaded, before a later true can send."""
        self.baseline = {rule["id"] for rule in self.config["rules"] if rule["enabled"]}

    @staticmethod
    def read_entities(rule):
        """The entity ids an alert reads in its condition and its variables."""
        text = " ".join([str(rule.get("condition", "")), *map(str, rule.get("variables", {}).values())])
        return set(READ_ENTITY.findall(text))

    def watch_entities(self):
        self._watched = set().union(*(self.read_entities(rule) for rule in self.config.get("rules", []) if rule.get("enabled")))

    def note_state(self, entity, old, new, now=None):
        """Record one state change of a sensor an alert reads (F-01). old/new are Home Assistant State objects or None."""
        if entity not in self._watched:
            return
        now = time.time() if now is None else now
        def value(state):
            if state is None or str(state.state) in ("unknown", "unavailable"):
                return None
            return (str(state.state), str((getattr(state, "attributes", None) or {}).get("unit_of_measurement") or ""))
        before, after = value(old), value(new)
        if after is None:
            if before is not None and entity not in self._lost:
                self._lost[entity] = before
            return
        lost = self._lost.pop(entity, None)
        if before is None and lost is not None and lost == after:
            self._recovered[entity] = now  # back with the value it had: availability only, nothing was measured
        elif before is None and lost is None:
            self._changed[entity] = now  # first value seen since the engine started: the start-up baseline governs it
        elif before != after or (before is None and lost != after):
            self._changed[entity] = now

    def recovery_only(self, rule, now):
        """True when a condition that was false turns true and, since it was last seen false, its sensors only came back
        from unknown/unavailable with their old values. That is not a new event: a sensor update, a reload or a restored
        value does not show that anything happened to the car (F-01: a fresh last_changed re-armed "Charging complete")."""
        since = self._inactive_at.get(rule["id"])
        if since is None:
            return False
        entities = self.read_entities(rule)
        recovered = any(since < self._recovered.get(entity, float("-inf")) <= now for entity in entities)
        changed = any(self._changed.get(entity, float("-inf")) > since for entity in entities)
        return recovered and not changed

    def sensors_ready(self, rule):
        """False while a car sensor the alert reads is missing or has no value yet (for example just after a restart)."""
        for entity in self.read_entities(rule):
            found = self.hass.states.get(entity)
            if found is None or found.state in ("unknown", "unavailable"):
                return False
        return True

    def sensor_units(self, rule, text):
        """The texts are written and saved with "km" ("{range} km"). What stands right after the placeholder follows the number put there
        (shown_range): the unit the car counts in, else that of the range's own sensor. Nothing saved is changed."""
        def unit(match):
            own = self.range_unit(rule, match[2])
            return match[1] + ((own and self.car_unit()) or own or match[3])
        return re.sub(r"(\{(range|fuel_range)\}\s*)(km|mi)\b", unit, text)

    async def preview(self, rule, index=1, samples=None):
        context = await self.context(rule, index)
        # Tests and previews: a value that is empty only because nothing is wrong right now gets an example so the message reads naturally.
        for key, example in (samples or {}).items():
            if key in context and not str(context[key]).strip():
                context[key] = example
        try:
            active = str(await self.render(fuel_condition(rule, limit_condition(rule, context["charge_target_pct"]), self.range_unit(rule, "fuel_range")), context)).strip().lower() == "true"
        except ValueError as error:
            # A sensor that is not loaded (None, for example just after a Home Assistant restart) is not an error: the condition is not met.
            if "'None'" not in str(error):
                raise
            _LOGGER.debug("Alert %s condition not checked, a sensor is not loaded yet: %s", rule.get("id"), error)
            active = False
        # Also for alerts saved before the guard existed (their condition has no limit_stopped): no second message for a stop the Charger limit already reported.
        if active and rule.get("preset") in LIMIT_GUARDED and context["limit_stopped"]:
            active = False
        if active and rule.get("preset") == "charge_target" and context["limit_stopping"]:
            active = False
        # Simple {name} placeholders coexist with advanced HA {{ templates }}.
        def simple(text):
            text = self.sensor_units(rule, text)
            return re.sub(r"(?<!\{)\{([a-zA-Z_]\w*)\}(?!\})", lambda m: str(context.get(m[1], m[0])), text)
        return {"active": active, "title": str(await self.render(simple(tr(self.hass, rule["title"])), context)),
                "message": str(await self.render(simple(tr(self.hass, rule["message"])), context))}

    async def record(self, rule, status, **details):
        self.history.insert(0, {"id": uuid.uuid4().hex, "time": time.time(), "rule_id": rule["id"], "name": rule["name"], "status": status,
                                "icon": rule.get("data", {}).get("notification_icon", "mdi:bell-outline"),
                                "severity": rule.get("severity", "info"), **details})
        self.combine_live_history()
        del self.history[200:]

    def combine_live_history(self):
        """Pair live lifecycles before pagination, including previously saved separate events."""
        opened, rows = {}, []
        for item in reversed(self.history):
            key = item.get("rule_id")
            if item.get("status") == "live_started":
                item.setdefault("start_time", item["time"])
                opened[key] = item
            elif item.get("status") == "live_ended" and key in opened:
                start = opened.pop(key)
                start.update(end_time=item.get("end_time", item["time"]), time=item["time"], status="live_ended")
                if item.get("trigger"):
                    start["end_trigger"] = item["trigger"]
                continue
            rows.append(item)
        # Oldest first, then reversed: entries with the same timestamp stay newest first.
        self.history = sorted(rows, key=lambda row: row["time"])[::-1]

    def history_page(self, limit=5, before=None):
        """Bounded responses; the dashboard requests subsequent pages explicitly."""
        if type(limit) is not int or not 1 <= limit <= 20:
            raise ValueError("Choose between 1 and 20 activity entries")
        self.combine_live_history()
        start = 0
        if before is not None:
            if not isinstance(before, str) or not re.fullmatch(r"[a-f0-9]{32}", before):
                raise ValueError("Invalid activity cursor")
            index = next((i for i, item in enumerate(self.history) if item.get("id") == before), None)
            if index is None:
                raise ValueError("Activity changed. Refresh the activity list.")
            start = index + 1
        rows = self.history[start:start + limit]
        more = start + len(rows) < len(self.history)
        return {"rows": deepcopy(rows), "total": len(self.history), "has_more": more,
                "next_before": rows[-1]["id"] if more and rows else None}

    async def unread(self, user, mark=False):
        """Alerts newer than the last time this Home Assistant user opened the list. A new user starts at zero, so old alerts are not shown as new."""
        if not isinstance(user, str) or not user:
            raise ValueError("Unknown user")
        key = "local_notification_seen"
        seen = await self.db("get", self.runtime.vehicle, key, {})
        seen = seen if isinstance(seen, dict) else {}
        latest = float(self.history[0].get("time", 0)) if self.history else 0.0
        if user not in seen or (mark and seen[user] != latest):
            if user not in seen and len(seen) >= 50:
                seen.pop(next(iter(seen)))
            seen[user] = latest
            await self.db("put", self.runtime.vehicle, key, seen)
        return {"unread": sum(1 for item in self.history if float(item.get("time", 0)) > seen[user])}

    async def delete_history(self, ident=None):
        if ident is not None and (not isinstance(ident, str) or not re.fullmatch(r"[a-f0-9]{32}", ident)):
            raise ValueError("Invalid activity entry")
        async with self.lock:
            remaining = [item for item in self.history if item.get("id") != ident] if ident else []
            await self.db("put", self.runtime.vehicle, "local_notification_history", remaining)
            self.history = remaining

    async def persist(self):
        await self.db("put", self.runtime.vehicle, "local_notification_state", self.state)
        await self.db("put", self.runtime.vehicle, "local_notification_history", self.history)

    async def deliver(self, rule, preview, token, test=False, silent=False, index=1, only=None, announce=True):
        severity = rule["severity"]
        soft = silent or severity == "info"
        data = deepcopy(rule["data"])
        data.update({"tag": notification_tag(self.runtime.vehicle, rule["id"], test=test),
                     "group": "deepal_companion_" + self.runtime.vehicle})
        data.setdefault("push", {"interruption-level": "passive" if soft else "critical" if severity == "critical" else "time-sensitive"})
        if not soft:
            data["push"].setdefault("sound", "default")
        if severity == "critical" and not silent:
            if data["push"].get("sound") == "default":
                data["push"]["sound"] = {"name": "default", "critical": 1, "volume": 1.0}
        if silent:
            apply_silent(data)
        data.setdefault("importance", "low" if soft else "max" if severity == "critical" else "high")
        if not soft:
            data.setdefault("priority", "high")
        if rule["url"]:
            data.update(url=rule["url"], clickAction=rule["url"])
        actions = []
        if "dismiss" in rule["buttons"] and not test:
            actions.append({"action": token, "title": tr(self.hass, "Dismiss")})
        if "lock" in rule["buttons"] and not test:
            actions.append({"action": token.replace("_DISMISS_", "_LOCK_"), "title": tr(self.hass, "Lock vehicle")})
        if "open" in rule["buttons"] and rule["url"]:
            actions.append({"action": "URI", "title": tr(self.hass, "Open dashboard"), "uri": rule["url"]})
        if actions:
            data["actions"] = actions
        async def send(service):
            try:
                if not test and service in rule.get("recipient_conditions", {}):
                    allowed = str(await self.render(rule["recipient_conditions"][service], await self.context(rule, index))).strip().lower() == "true"
                    if not allowed:
                        return {"device": service, "service": service, "status": "skipped"}
                async with asyncio.timeout(15):
                    resolved = await self.send_to_recipient(service, {"title": (("[" + tr(self.hass, "Test") + "] ") if test else "") + preview["title"], "message": preview["message"], "data": deepcopy(data)})
                return {"device": resolved, "service": service, "status": "accepted"}
            except Exception as error:
                # Everything that did not leave the integration is a temporary delivery failure: the caller keeps it owed.
                return {"device": service, "service": service, "status": "error", "error": str(error)[:300] or type(error).__name__}
        targets = [service for service in rule["devices"] if only is None or service in only]
        outcomes = await asyncio.gather(*(send(service) for service in targets))
        status = "skipped" if outcomes and all(d["status"] == "skipped" for d in outcomes) else "error" if outcomes and all(d["status"] == "error" for d in outcomes) else "partial" if any(d["status"] == "error" for d in outcomes) else "sent"
        if announce:
            await self.record(rule, "test" if test else status, title=preview["title"], message=preview["message"], deliveries=outcomes)
        return outcomes

    async def any_recipient_allowed(self, rule, index=1):
        """False only when every device has its own condition and none of them is true right now."""
        conditions = rule.get("recipient_conditions", {})
        if not rule["devices"] or any(device not in conditions for device in rule["devices"]):
            return True
        context = await self.context(rule, index)
        for device in rule["devices"]:
            try:
                if str(await self.render(conditions[device], context)).strip().lower() == "true":
                    return True
            except ValueError:
                return True  # a broken condition is reported by the delivery itself
        return False

    async def test(self, rule, samples=None):
        async with self.lock:
            preview = await self.preview(rule, samples=samples)
            test_rule = deepcopy(rule)
            lifted = test_rule["severity"] == "info"
            if lifted:
                test_rule["severity"] = "important"
            result = await self.deliver(test_rule, preview, "", test=True)
            await self.persist()
            return {**preview, "deliveries": result, "priority_lifted": lifted}

    def anchor(self):
        """The vehicle's anchor entity: reading it is what proves access to this vehicle."""
        entity = (getattr(self.runtime, "entities", None) or {}).get("batt")
        return entity or vehicle_entity(self.runtime, "sensor.battery_level")

    async def action(self, event):
        token = event.data.get("action")
        context = getattr(event, "context", None)
        if isinstance(token, str) and token.startswith("DEEPAL_COMPANION_LIVE_") and hasattr(self, "live_status") and not self.stopped:
            await self.live_status.action(token, context)
            return
        if not isinstance(token, str) or not token.startswith(("DEEPAL_COMPANION_DISMISS_", "DEEPAL_COMPANION_LOCK_")) or not self.config["enabled"] or self.stopped:
            return
        lock_action = token.startswith("DEEPAL_COMPANION_LOCK_")
        match_token = token.replace("_LOCK_", "_DISMISS_") if lock_action else token
        async with self.lock:
            # Only the Home Assistant user who tapped the notification may act, and only while that user may still use this
            # vehicle. Both the user and the switches are read here, after any wait, so a revocation is respected.
            user = await action_user(self.hass, context)
            if user is None or self.stopped or not self.config["enabled"]:
                return
            for ident, state in self.state.items():
                if state.get("token") == match_token and not state.get("dismissed"):
                    rule = next((r for r in self.config["rules"] if r["id"] == ident), None)
                    if not rule or not rule["enabled"]:
                        return
                    if lock_action:
                        if "lock" not in rule["buttons"]:
                            return
                        entity = vehicle_entity(self.runtime, "lock.doors")
                        if not permitted(user, entity, "control"):
                            return
                        try:
                            async with asyncio.timeout(15):
                                await self.hass.services.async_call("lock", "lock", {"entity_id": entity}, blocking=True, context=context)
                        except Exception as error:
                            await self.record(rule, "error", error=str(error)[:300])
                            await self.persist()
                            return
                    elif not permitted(user, self.anchor(), "read"):
                        return  # dismissing the shared alert state needs access to this vehicle
                    state["dismissed"] = True
                    await self.record(rule, "locked" if lock_action else "dismissed")
                    await self.persist()
                    return

    async def explain_checks(self, rule, index, step):
        """Each part of the condition on its own, with the values right now, so the user sees which one is not true."""
        checks = rule.get("checks") or []
        if not checks:
            return
        context = await self.context(rule, index)
        for number, check in enumerate(checks):
            try:
                ok = str(await self.render(fuel_condition(rule, check["test"], self.range_unit(rule, "fuel_range")), context)).strip().lower() == "true"
                shown = str(await self.render(check["show"], context)).strip()[:200] if check.get("show") else ""
            except Exception:
                step("check" + str(number), "wait", check["label"], "Could not be checked.", check.get("help", ""))
                continue
            step("check" + str(number), "pass" if ok else "block", check["label"], ("Now: " + shown) if shown else "", check.get("help", ""))

    async def explain(self, rule_id):
        """Say why a saved alert is or is not being sent right now. Read-only: no state change, nothing is sent."""
        rule = next((r for r in self.config["rules"] if r["id"] == rule_id), None)
        if rule is None:
            raise ValueError("Alert not found")
        now = time.time()
        state = self.state.get(rule_id, {})
        steps = []

        def step(ident, status, title, detail="", help=""):
            steps.append({"id": ident, "status": status, "title": title, "detail": detail, **({"help": help} if help else {})})

        def verdict(kind, summary, retry=None):
            return {"rule_id": rule_id, "name": rule["name"], "verdict": kind, "summary": summary, "retry_in": retry,
                    "steps": steps, "checked": int(now)}

        def wait_text(seconds):
            seconds = max(0, int(seconds + .999))
            return str(seconds // 60) + " min " + str(seconds % 60) + " s" if seconds >= 60 else str(seconds) + " s"

        if not self.config["enabled"]:
            step("master", "block", "Notifications switch", "All vehicle notifications are switched off.")
            return verdict("blocked", "The main notifications switch is off.")
        step("master", "pass", "Notifications switch", "On.")
        if not rule["enabled"]:
            step("rule", "block", "Alert switch", "This alert is switched off.")
            return verdict("blocked", "This alert is switched off.")
        step("rule", "pass", "Alert switch", "On.")
        index = state.get("count", 0) + 1
        try:
            preview = await self.preview(rule, index)
        except Exception as error:
            step("condition", "block", "Condition", "Could not be evaluated: " + str(error)[:200])
            return verdict("blocked", "The condition has an error, so the alert cannot fire.")
        if not preview["active"]:
            step("condition", "block", "Condition", "The condition is not true right now.")
            await self.explain_checks(rule, index, step)
            return verdict("inactive", "The condition is not true, so there is nothing to send.")
        step("condition", "pass", "Condition", "True right now.")
        if state.get("dismissed"):
            step("dismissed", "block", "Dismissed", "You dismissed this alert. It fires again after the condition clears and returns.")
            return verdict("blocked", "The alert was dismissed.")
        since = state.get("since")
        remaining = rule["delay"] - (now - since) if since is not None else rule["delay"]
        if remaining > 0:
            step("delay", "wait", "Delay", "The condition must stay true for " + wait_text(rule["delay"]) + "; " + wait_text(remaining) + " left.")
            return verdict("waiting", "Waiting for the delay to pass.", remaining)
        step("delay", "pass", "Delay", "Passed.")
        count = state.get("count", 0)
        if count >= rule["max_sends"]:
            step("limit", "block", "Send limit", "Already sent " + str(count) + " of " + str(rule["max_sends"]) + " allowed. It resets when the condition clears.")
            return verdict("blocked", "The send limit has been reached.")
        if count and not rule["repeat"]:
            step("repeat", "block", "Repeat", "Sent once and repeating is off. It resets when the condition clears.")
            return verdict("blocked", "Already sent; repeating is off.")
        if count:
            left = rule["repeat"] - (now - state.get("last", 0))
            if left > 0:
                step("repeat", "wait", "Repeat", "Next repeat in " + wait_text(left) + ".")
                return verdict("waiting", "Waiting for the next repeat.", left)
        step("limit", "pass", "Send limit", str(count) + " of " + str(rule["max_sends"]) + " sent.")
        if not count:
            left = rule["cooldown"] - (now - state.get("last", 0))
            if left > 0:
                step("cooldown", "wait", "Cooldown", "This alert was sent recently. It can send again in " + wait_text(left) + ".")
                return verdict("waiting", "Waiting for the cooldown.", left)
            step("cooldown", "pass", "Cooldown", "Passed.")
        from homeassistant.util import dt as dt_util
        quiet = quiet_now(rule["quiet"], dt_util.now().strftime("%H:%M")) and rule["severity"] != "critical"
        if quiet and rule["quiet"]["mode"] == "skip":
            step("quiet", "wait", "Quiet hours", "Quiet hours are on (" + rule["quiet"]["from"] + "-" + rule["quiet"]["to"] + "). The alert is held until they end.")
            return verdict("waiting", "Held until quiet hours end.")
        step("quiet", "pass", "Quiet hours", "Delivered silently during quiet hours." if quiet else "Not in quiet hours." if rule["quiet"]["enabled"] else "Not used.")
        rows = self.recipients()
        reachable = {row["svc"] for row in rows}
        saved = {row["legacy_service"] for row in rows if row.get("legacy_service")}
        devices = rule["devices"]
        usable = [d for d in devices if d in reachable or d in saved or not reachable]
        if not devices:
            step("devices", "block", "Devices", "No device is chosen for this alert.")
            return verdict("no_recipient", "No device is chosen.")
        if reachable and not usable:
            step("devices", "block", "Devices", "None of the chosen devices is available in Home Assistant.")
            return verdict("no_recipient", "The chosen devices are not available.")
        step("devices", "pass", "Devices", str(len(usable)) + " of " + str(len(devices)) + " chosen device(s) available.")
        return verdict("would_send", "Everything passes. It will be sent on the next check (within 15 seconds).", 15)

    async def tick(self, _now=None):
        if self.stopped or self.lock.locked():
            return
        async with self.lock:
            now = time.time()
            if hasattr(self, "live"):
                try:
                    await self.live.tick(now)
                except Exception as error:
                    message = str(error)[:300]
                    if getattr(self, "live_error", None) != message:
                        await self.record({"id": "live_charging", "name": "Live charging"}, "error", error=message)
                        self.live_error = message
                        await self.persist()
            if hasattr(self, "live_status"):
                try:
                    await self.live_status.tick(now)
                except Exception as error:
                    message = str(error)[:300]
                    if getattr(self, "live_status_error", None) != message:
                        await self.record({"id": "live_status", "name": "Live notifications"}, "error", error=message)
                        self.live_status_error = message
                        await self.persist()
            if not self.config["enabled"]:
                return
            before = json.dumps([self.state, self.history], sort_keys=True)
            self.watch_entities()
            for rule in self.config["rules"]:
                if not rule["enabled"]:
                    continue
                state = self.state.setdefault(rule["id"], {})
                try:
                    preview = await self.preview(rule, state.get("count", 0) + 1)
                    state.pop("error", None)
                    if not preview["active"]:
                        self._inactive_at[rule["id"]] = now
                        if rule["id"] in self.baseline and self.sensors_ready(rule):
                            self.baseline.discard(rule["id"])
                        if state.get("count") and not self.sensors_ready(rule):
                            # A sensor it reads is unknown/unavailable: that does not resolve an alert already sent. It is
                            # neither cleared from the phones nor re-armed, so the sensor's return cannot send it again (F-01).
                            continue
                        if state.get("count") and rule.get("clear_on_resolve", True):
                            await self.clear_rule(rule)
                        self.state[rule["id"]] = {"last": state.get("last", 0)}
                        continue
                    if not state.get("count") and state.get("since") is None and self.recovery_only(rule, now):
                        # True only because its sensors came back with their old values (a reload): not a new event. Treated
                        # like a condition already true at start-up: it must be seen false before a later true can send.
                        self.baseline.add(rule["id"])
                    if rule["id"] in self.baseline:
                        # Already true when the engine started (or before its sensors loaded): not a new event. A delivery a
                        # restart interrupted after only some recipients had it is still owed, so it is completed.
                        if not state.get("retry"):
                            continue
                        self.baseline.discard(rule["id"])
                    if state.get("since") is None:
                        state["since"] = now
                    from homeassistant.util import dt as dt_util
                    quiet = quiet_now(rule["quiet"], dt_util.now().strftime("%H:%M")) and rule["severity"] != "critical"
                    if state.get("dismissed"):
                        state.pop("retry", None)
                        continue
                    # A delivery that reached only some recipients is completed for the rest: no new send count, no second
                    # notification for a phone that already has it, and the recipients its own condition excluded stay out.
                    owed_to = state.get("retry")
                    if owed_to:
                        if now < owed_to.get("at", 0):
                            continue
                        owed = [device for device in rule["devices"]
                                if device not in owed_to.get("skipped", ()) and device not in state.get("delivered", ())]
                        if not owed:
                            state.pop("retry", None)
                            continue
                        outcomes = await self.deliver(rule, preview, state.get("token", ""), silent=quiet,
                                                     index=state.get("count", 1), only=owed, announce=False)
                        state["delivered"] = sorted({*state.get("delivered", ()),
                                                     *(row["service"] for row in outcomes if row["status"] == "accepted")})
                        failed = [row for row in outcomes if row["status"] == "error"]
                        attempt = owed_to.get("attempts", 1)
                        if failed and attempt < len(RETRY_WAITS):
                            state["retry"] = {**owed_to, "attempts": attempt + 1, "at": now + RETRY_WAITS[attempt]}
                        else:
                            state.pop("retry", None)
                            if failed:
                                await self.record(rule, "error", error=failed[0].get("error", ""), deliveries=outcomes)
                            else:
                                await self.record(rule, "partial" if len(state["delivered"]) < len(rule["devices"]) else "sent", deliveries=outcomes)
                        continue
                    if now - state["since"] < rule["delay"]:
                        continue
                    count = state.get("count", 0)
                    if count >= rule["max_sends"] or (count and (not rule["repeat"] or now - state.get("last", 0) < rule["repeat"])):
                        continue
                    if not count and now - state.get("last", 0) < rule["cooldown"]:
                        continue
                    if quiet and rule["quiet"]["mode"] == "skip":
                        # Hold, do not consume a send: a problem that outlasts quiet hours must still be reported.
                        if not state.get("held"):
                            state["held"] = True
                            await self.record(rule, "quiet_hours", message="Notification held until quiet hours end")
                        continue
                    state.pop("held", None)
                    if not await self.any_recipient_allowed(rule, count + 1):
                        # Nobody may receive it yet (for example "only when I am away"): wait, do not use up the send.
                        if not state.get("waiting"):
                            state["waiting"] = True
                            await self.record(rule, "waiting_recipient", message="Held until a recipient condition is true")
                        continue
                    state.pop("waiting", None)
                    state["token"] = "DEEPAL_COMPANION_DISMISS_" + uuid.uuid4().hex
                    state.update(count=count + 1, last=now)
                    state.pop("delivered", None)
                    state.pop("retry", None)
                    # Persist the attempt before sending: a restart must not duplicate it.
                    await self.persist()
                    outcomes = await self.deliver(rule, preview, state["token"], silent=quiet, index=count + 1)
                    accepted = [row["service"] for row in outcomes if row["status"] == "accepted"]
                    failed = [row for row in outcomes if row["status"] == "error"]
                    if accepted:
                        state["delivered"] = sorted(set(accepted))
                    if failed:
                        if not accepted:
                            # Nothing reached anybody (the phone or the Mobile App data is briefly unavailable): the alert is
                            # not used up, so a reminder that outlasts the outage is still sent; the cooldown spaces the tries.
                            state.update(count=count, last=now)
                            state.pop("delivered", None)
                        state["retry"] = {"at": now + RETRY_WAITS[0], "attempts": 1,
                                          "skipped": [row["service"] for row in outcomes if row["status"] == "skipped"]}
                except Exception as error:
                    message = str(error)[:300]
                    if state.get("error") != message:
                        await self.record(rule, "error", error=message)
                        state["error"] = message
            if before != json.dumps([self.state, self.history], sort_keys=True):
                await self.persist()

    async def stop(self):
        self.stopped = True
        if self.unsub:
            self.unsub()
        if self.event_unsub:
            self.event_unsub()
        if self.state_unsub:
            self.state_unsub()
            self.state_unsub = None
        async with self.lock:
            await self.persist()

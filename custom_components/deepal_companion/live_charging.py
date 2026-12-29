"""Persistent charging Live Activities (iOS) and Live Updates (Android)."""
from __future__ import annotations

import asyncio
from collections.abc import Mapping
from copy import deepcopy
from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import re
import time
import uuid

from .const import normalise_charge_target, update_floor, vehicle_entity
from .phone_text import tr

DEFAULT = {"enabled": False, "devices": [], "min_interval": 300,
           "battery_step": 5, "show_timer": True, "max_age": 1800, "icon": "", "url": ""}

RULE = {"id": "live_charging", "name": "Live charging", "data": {"notification_icon": "mdi:lightning-bolt-circle"}}


def validate_live(value):
    if not isinstance(value, dict):
        raise ValueError("Invalid live charging settings")
    result = {**DEFAULT, **value}
    if set(result) - set(DEFAULT):
        raise ValueError("Unknown live charging setting")
    for key in ("enabled", "show_timer"):
        if type(result[key]) is not bool:
            raise ValueError("Invalid live charging " + key)
    for key, low, high in (("min_interval", 60, 3600), ("battery_step", 1, 20), ("max_age", 300, 86400)):
        if type(result[key]) is not int or not low <= result[key] <= high:
            raise ValueError("Invalid live charging " + key)
    if not isinstance(result["icon"], str) or (result["icon"] and (len(result["icon"]) > 84 or not re.fullmatch(r"mdi:[a-z0-9-]+", result["icon"]))):
        raise ValueError("Invalid icon")
    if not isinstance(result["url"], str) or (result["url"] and not re.fullmatch(r"/[\w\-./%]{0,160}", result["url"])):
        raise ValueError("Invalid page to open when tapped")
    devices = result["devices"]
    if not isinstance(devices, list) or len(devices) > 20 or any(
        not isinstance(device, str) or not re.fullmatch(r"(?:notify\.[a-z0-9_]+|mobile_app_[a-z0-9_]+)", device) for device in devices
    ):
        raise ValueError("Choose Mobile App devices for live charging")
    result["devices"] = list(dict.fromkeys(devices))
    if result["enabled"] and not devices:
        raise ValueError("Choose a device for live charging")
    return result


def supported():
    from homeassistant.const import __version__
    match = re.match(r"(\d+)\.(\d+)", __version__)
    return bool(match and tuple(map(int, match.groups())) >= (2026, 7))


LEVELS = ("red", "orange", "yellow", "green")
_COLOR = re.compile(r"#[a-fA-F0-9]{6}")
_DEFAULTS = {}


def card_defaults():
    """The shipped card defaults (defaults.json, built from the card source): the one place the default colours live."""
    if not _DEFAULTS:
        try:
            _DEFAULTS.update(json.loads((Path(__file__).parent / "defaults.json").read_text(encoding="utf-8")))
        except (OSError, ValueError):
            _DEFAULTS["_unreadable"] = True
    return _DEFAULTS


async def async_preload(hass):
    """Read defaults.json once in the executor, so nothing reads the file inside the event loop later."""
    await hass.async_add_executor_job(card_defaults)


def palette_color(config, setting):
    """The colour a live notification state uses: the level colour (red, orange, yellow or green) the user chose for `setting`
    in the card's colour settings, taken from their saved palette, otherwise from the card defaults."""
    defaults = card_defaults()
    level = config.get(setting)
    if level not in LEVELS:
        level = defaults.get(setting)
    for source in (config, defaults):
        value = source.get("lvl_" + str(level))
        if isinstance(value, str) and _COLOR.fullmatch(value):
            return value
    return "#63cba3"  # only if defaults.json is unreadable


def stamp(state):
    value = getattr(state, "last_reported", None) or getattr(state, "last_updated", None)
    return value.timestamp() if isinstance(value, datetime) else 0


def local_time(timestamp, fmt, hass=None):
    """Format a UTC timestamp in the Home Assistant time zone (month names in the Home Assistant language)."""
    from homeassistant.util import dt as dt_util
    from .phone_text import month
    local = dt_util.as_local(datetime.fromtimestamp(timestamp, timezone.utc))
    name = month(hass, local.month) if hass is not None and "%b" in fmt else None
    return local.strftime(fmt.replace("%b", name) if name else fmt)


def number(state):
    try:
        value = float(state.state)
        return value if math.isfinite(value) else None
    except (AttributeError, TypeError, ValueError):
        return None


async def end_live(send, device, tag):
    """End a live notification with the one command Home Assistant documents for it. On iOS Home Assistant turns this
    clear into the activity's own end push, which dismisses it at once; any other message (for example a made-up
    "end_live_activity") is not a command and iOS delivers it as an ordinary notification, so it is never sent."""
    return await send(device, {"message": "clear_notification", "data": {"tag": tag}})


LATE_GAP, LATE_TRIES = 30, 10  # seconds between late clears of one notification on one phone, and how many at most


def waiting_tags(hass, now):
    """[(phone registration, tag)] of the live notifications that Home Assistant can still end on an iPhone.

    An iPhone tells Home Assistant about a live notification some time after it appears. A clear that was sent earlier
    does nothing, so the notification would stay. Android has no such list: there a clear works by its tag alone.
    This is an internal list of the Mobile App integration: when it is missing or looks different, nothing is done."""
    data = getattr(hass, "data", None)
    app = data.get("mobile_app") if isinstance(data, Mapping) else None
    phones = app.get("live_activity_tokens") if isinstance(app, Mapping) else None
    found = []
    for webhook, tags in (list(phones.items()) if isinstance(phones, Mapping) else ()):
        for tag, record in (list(tags.items()) if isinstance(tags, Mapping) else ()):
            until = record.get("expires_at") if isinstance(record, Mapping) else None
            if isinstance(tag, str) and isinstance(until, (int, float)) and until > now:
                found.append((webhook, tag))
    return found


async def end_late(engine, now, ended):
    """Clear our ended live notifications that an iPhone reported too late for the earlier clears, also after a restart.
    `ended(tag, names)` says whether the tag is ours and must not show on the phone with these names."""
    tries = engine.late
    engine.late = {}
    for webhook, tag in waiting_tags(engine.hass, now):
        if not tag.startswith(("dc_charge_", "dc_live_")):
            continue
        names = engine.owner.phone_names(webhook)
        if not names or not ended(tag, names):
            continue
        last, count = tries.get((webhook, tag), (None, 0))
        pending = any(item[0] in names and item[1] == tag for item in engine.repeats)  # the normal repeats come first
        if not pending and count < LATE_TRIES and (last is None or now - last >= LATE_GAP):
            await end_live(engine.send, names[0], tag)
            last, count = now, count + 1
        engine.late[(webhook, tag)] = (last, count)


class LiveCharging:
    def __init__(self, owner):
        self.owner, self.runtime, self.hass = owner, owner.runtime, owner.hass
        self.state = {}
        self.last_attempt = {}
        self.last_errors = {}
        self.repeats = []
        self.late = {}

    async def start(self):
        self.state = await self.owner.db("get", self.runtime.vehicle, "live_charging_state", {})

    async def persist(self):
        await self.owner.db("put", self.runtime.vehicle, "live_charging_state", self.state)

    def options(self):
        options = validate_live(self.owner.config.get("live_charging", DEFAULT))
        options["min_interval"] = max(options["min_interval"], update_floor(self.runtime))  # "Data update rate" is a lower limit
        return options

    def get(self, role, logical=None):
        entity = getattr(self.runtime, "entities", {}).get(role) or getattr(self.runtime, "live_entities", {}).get(role)
        if logical:
            mapped = self.runtime.config.get("entities", {}).get(logical)
            if mapped and self.runtime.known_entity(mapped):  # the saved mapping only while Home Assistant still knows it
                entity = mapped
            else:
                entity = self.runtime.resolve_entity(logical) or entity or vehicle_entity(self.runtime, logical)
        return self.hass.states.get(entity) if entity else None

    def snapshot(self, now, options):
        def fresh(state):
            return state is not None and not getattr(state, "attributes", {}).get("restored") and \
                str(state.state).lower() not in {"unknown", "unavailable", "none", ""} and \
                0 <= now - stamp(state) <= options["max_age"]
        cloud = self.get("cloud")
        if cloud is not None and (not fresh(cloud) or cloud.state == "off"):
            return None
        batt = self.get("batt")
        level = number(batt)
        if not fresh(batt) or level is None or not 0 <= level <= 100:
            return None
        currents = [(mode, self.get(role)) for role, mode in (("ac", "AC"), ("dc", "DC"))]
        currents = [(mode, state) for mode, state in currents if fresh(state) and number(state) is not None and number(state) >= 0]
        binary, plug = self.get("charging"), self.get("plug")
        evidence = [(stamp(state), number(state) > .5) for _, state in currents]
        if fresh(binary) and binary.state in {"on", "off"}:
            evidence.append((stamp(binary), binary.state == "on"))
        if fresh(plug) and plug.state == "off":
            evidence.append((stamp(plug), False))
        if not evidence:
            return None
        latest = max(ts for ts, _ in evidence)
        charging = any(active for ts, active in evidence if ts == latest)
        active = [(mode, state) for mode, state in currents if number(state) > .5]
        mode, current = max(active, key=lambda pair: number(pair[1]), default=("", None))
        result = {"charging": charging, "battery": round(level), "mode": mode,
                  "current": round(number(current), 1) if current else None,
                  "updated": min(stamp(batt), latest), "evidence": latest, "end": None, "goal": 100}
        # Optional mapped sensor, then the same formatted sensor aliases as the card.
        remaining = self.get("remaining", "sensor.remaining_charge_time_h_mm")
        if remaining is None:
            remaining = self.get("remaining", "sensor.remaining_charge_time_hhmm")
        if fresh(remaining):
            text = str(remaining.state)
            match = re.fullmatch(r"(\d{1,3}):(\d{2})(?::(\d{2}))?", text)
            seconds = None
            if match and int(match[2]) < 60 and int(match[3] or 0) < 60:
                seconds = int(match[1]) * 3600 + int(match[2]) * 60 + int(match[3] or 0)
            else:
                duration = number(remaining)
                unit = remaining.attributes.get("unit_of_measurement", "")
                if duration is not None and unit in {"min", "h", "s"}:
                    seconds = duration * {"min": 60, "h": 3600, "s": 1}[unit]
            if seconds is not None and 0 < seconds <= 86400:
                # The car counts to 100 %. With a target still ahead this charge ends there: the same share as chargeEnd in ui-tools.js.
                target = normalise_charge_target(self.runtime.config.get("charge_target") or 0)
                if level < target < 100:
                    seconds, result["goal"] = seconds * (target - level) / (100 - level), target
                end = stamp(remaining) + seconds
                if end > now:
                    result["end"] = round(end)
        return result

    def tag(self, test=False):
        key = hashlib.sha256(self.runtime.vehicle.encode()).hexdigest()[:20]
        return "dc_test_" + key if test else "dc_charge_" + key + "_" + uuid.uuid4().hex[:16]

    def over(self, tag, names, options):
        """True for a notification of this car's earlier charge, or of this charge on a phone that no longer gets it."""
        mine = "dc_charge_" + hashlib.sha256(self.runtime.vehicle.encode()).hexdigest()[:20] + "_"
        if not tag.startswith(mine):
            return False
        return tag != self.state.get("tag") or not any(name in self.state.get("active", {}) or name in options["devices"] for name in names)

    def payload(self, snapshot, options, tag, test=False, now=None):
        updated = local_time(snapshot["updated"], "%H:%M", self.hass)
        status = tr(self.hass, "Charging" if snapshot["charging"] else "Not charging")
        parts = [(tr(self.hass, "Test") + " · " if test else "") + status, str(snapshot["battery"]) + "%"]
        remaining = None
        if options["show_timer"] and snapshot["charging"] and snapshot["end"]:
            # Hours and minutes as text (a phone timer always counts seconds); it is refreshed with every update.
            minutes = max(1, round((snapshot["end"] - (time.time() if now is None else now)) / 60))
            span = f"{minutes // 60}h {minutes % 60}m" if minutes >= 60 else f"{minutes} min"
            goal = snapshot.get("goal", 100)
            remaining = (tr(self.hass, "Est. {0} to {1}%").replace("{1}", str(goal)) if goal < 100 else tr(self.hass, "Est. {0} remaining")).replace("{0}", span)
        parts.append(tr(self.hass, "Updated") + " " + updated)
        color = palette_color(self.runtime.config, "notify_charge_level")
        data = {"tag": tag, "live_update": True, "progress": snapshot["battery"], "progress_max": 100,
                "critical_text": str(snapshot["battery"]) + "%", "notification_icon": options.get("icon") or "mdi:lightning-bolt-circle",
                "color": color, "notification_icon_color": color, "progress_bar_color": color, "text_color": "#FFFFFF",
                "silent": True, "alert_once": True, "chronometer": False}
        if options.get("url"):
            data.update(url=options["url"], clickAction=options["url"])
        # The title is the state and level; the message starts with the time left, then the details.
        details = ([remaining] if remaining else []) + parts[2:]
        return {"title": " · ".join(parts[:2]), "message": " · ".join(details), "data": data}

    async def send(self, device, payload):
        try:
            async with asyncio.timeout(10):
                resolved = await self.owner.send_to_recipient(device, deepcopy(payload))
            return {"device": resolved, "status": "accepted"}
        except Exception as error:
            return {"device": device, "status": "error", "error": str(error)[:300]}

    async def tick(self, now=None):
        now = time.time() if now is None else now
        options = self.options()
        enabled = self.owner.config["enabled"] and options["enabled"] and supported()
        before = deepcopy(self.state)
        await self.repeat_ends(now)  # housekeeping first, so a new activity this tick is still the last thing sent
        await end_late(self, now, lambda tag, names: self.over(tag, names, options))
        active = self.state.setdefault("active", {})
        snap = self.snapshot(now, options) if enabled else None
        # A fresh stop must be observed twice; mixed sensor updates do not end an activity.
        stopped = False
        if snap and not snap["charging"]:
            self.state.setdefault("stop_since", now)
            stopped = now - self.state["stop_since"] >= 30
        else:
            self.state.pop("stop_since", None)
        # A car that stays unreachable cannot keep the notification alive: end it after the reading age limit.
        if enabled and snap is None and active:
            self.state.setdefault("unknown_since", now)
            stopped = now - self.state["unknown_since"] >= options["max_age"]
        else:
            self.state.pop("unknown_since", None)
        for device in list(active):
            if not enabled or device not in options["devices"] or stopped:
                if now - self.last_attempt.get(device, 0) < options["min_interval"]:
                    continue
                if not self.state.get("tag"):  # a restored block without a tag: nothing to clear under a known tag
                    del active[device]
                    continue
                tag = self.state["tag"]
                result = await end_live(self.send, device, tag)
                self.last_attempt[device] = now
                # The push behind a clear can be dropped: repeat the clear twice more, silently.
                self.repeats = [*self.repeats, *((device, tag, now + delay) for delay in (30, 60))]
                if result["status"] == "accepted":
                    del active[device]
        if not active and (not enabled or stopped):
            if self.state.get("logged"):
                await self.owner.record(RULE, "live_ended")
                await self.owner.persist()
            self.state = {"test_devices": self.state["test_devices"]} if self.state.get("test_devices") else {}
        elif enabled and snap and snap["charging"]:
            if not self.state.get("tag"):
                self.state.update(tag=self.tag())
            for device in options["devices"]:
                previous = active.get(device, {})
                if now - self.last_attempt.get(device, previous.get("sent", 0)) < options["min_interval"]:
                    continue
                end = snap["end"] if options["show_timer"] else None
                signature = [snap["battery"] // options["battery_step"], snap["mode"], end is not None]
                changed = signature != previous.get("signature") or abs((end or 0) - (previous.get("end") or 0)) >= 300
                # At most one refresh per five minutes when readings are newly reported.
                refreshed = now - previous.get("sent", 0) >= 300 and snap["updated"] > previous.get("updated", 0)
                if previous and not changed and not refreshed:
                    continue
                result = await self.send(device, self.payload(snap, options, self.state["tag"], now=now))
                self.last_attempt[device] = now
                if result["status"] == "accepted":
                    active[device] = {"sent": now, "signature": signature, "end": end, "updated": snap["updated"]}
                    self.last_errors.pop(device, None)
                    if not self.state.get("logged"):  # one Recent activity entry per charge, not one per update
                        self.state["logged"] = True
                        await self.owner.record(RULE, "live_started", deliveries=[result])
                        await self.owner.persist()
                elif self.last_errors.get(device) != result["error"]:
                    self.last_errors[device] = result["error"]
                    await self.owner.record({"id": "live_charging", "name": "Live charging"}, "error", error=result["error"])
                    await self.owner.persist()
        if before != self.state:
            await self.persist()

    async def repeat_ends(self, now):
        """Silent clears of activities that already ended, in case the first push was dropped. A clear is a command, never a
        message, so repeating it shows nothing on the phone."""
        due = [item for item in self.repeats if item[2] <= now]
        self.repeats = [item for item in self.repeats if item[2] > now]
        for device, tag, _ in due:
            if self.state.get("tag") == tag and self.state.get("active", {}).get(device):
                continue  # the same activity is showing again: it must stay
            await self.send(device, {"message": "clear_notification", "data": {"tag": tag}})

    async def test(self, value, stop=False):
        options = validate_live(value)
        if not supported():
            raise ValueError("Live charging needs Home Assistant Core 2026.7 or later")
        async with self.owner.lock:
            if stop:
                targets = self.state.get("test_devices", [])
                if not targets:
                    return {"deliveries": [], "ended": True}
                results = [await end_live(self.send, device, self.tag(test=True)) for device in targets]
            else:
                snap = self.snapshot(time.time(), options)
                if snap is None:
                    raise ValueError("Fresh battery and charging readings are needed for a live test")
                targets = options["devices"]
                if not targets:
                    raise ValueError("Choose a Mobile App phone first")
                payload = self.payload(snap, options, self.tag(test=True), test=True)
                results = [await self.send(device, payload) for device in targets]
            tracked = set(self.state.get("test_devices", []))
            for result in results:
                if result["status"] == "accepted":
                    (tracked.discard if stop else tracked.add)(result["device"])
            if tracked:
                self.state["test_devices"] = sorted(tracked)
            else:
                self.state.pop("test_devices", None)
            await self.persist()
            await self.owner.record({"id": "live_charging", "name": "Live charging test"}, "test_ended" if stop else "test", deliveries=results)
            await self.owner.persist()
            return {"deliveries": results, "ended": stop}

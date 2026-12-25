"""Live climate and live "left open or unlocked" notifications (iOS Live Activities, Android Live Updates)."""
from __future__ import annotations

import asyncio
from copy import deepcopy
from datetime import datetime
import hashlib
import re
import time
import uuid

from .const import update_floor, vehicle_entity
from .live_charging import end_late, end_live, local_time, number, palette_color, stamp, supported
from .notifications import action_user, permitted, vehicle_key
from .phone_text import tr

OPEN_ITEMS = {
    "front_left_door": ("binary_sensor.front_left_door", "Front left door"),
    "front_right_door": ("binary_sensor.front_right_door", "Front right door"),
    "rear_left_door": ("binary_sensor.rear_left_door", "Rear left door"),
    "rear_right_door": ("binary_sensor.rear_right_door", "Rear right door"),
    "front_left_window": ("binary_sensor.front_left_window_open", "Front left window"),
    "front_right_window": ("binary_sensor.front_right_window_open", "Front right window"),
    "rear_left_window": ("binary_sensor.rear_left_window_open", "Rear left window"),
    "rear_right_window": ("binary_sensor.rear_right_window_open", "Rear right window"),
    "hood": ("binary_sensor.hood", "Bonnet"),
    "trunk": ("binary_sensor.trunk", "Trunk"),
}
COLOR = re.compile(r"#[a-fA-F0-9]{6}")
ICON = re.compile(r"mdi:[a-z0-9-]+")
PAGE = re.compile(r"/[\w\-./%]{0,160}")
KINDS = {
    "climate": {
        "key": "live_climate", "name": "Live climate", "icon": "mdi:fan", "title": "Climate",
        "default": {"enabled": False, "devices": [], "min_interval": 120, "max_age": 1800, "start_delay": 0, "end_delay": 30, "parked_after": 360,
                    "temp_step": 1, "ready_margin": 1, "show_target": True, "show_outside": False, "show_progress": True,
                    "show_timer": True, "show_updated": False, "turn_off_button": True, "max_run": 0, "only_parked": True, "title": "", "icon": "", "color": "", "url": ""},
        "ranges": {"min_interval": (30, 3600), "max_age": (300, 86400), "start_delay": (0, 600), "end_delay": (0, 600),
                   "temp_step": (1, 5), "ready_margin": (0, 5), "max_run": (0, 240), "parked_after": (60, 3600)},
        "bools": ("enabled", "show_target", "show_outside", "show_progress", "show_timer", "show_updated", "turn_off_button", "only_parked"),
    },
    "open": {
        "key": "live_open", "name": "Live left open or unlocked", "icon": "mdi:car-door-lock-open", "title": "Left open",
        "default": {"enabled": False, "devices": [], "min_interval": 30, "max_age": 3600, "start_delay": 300, "end_delay": 10, "parked_after": 360,
                    "items": list(OPEN_ITEMS), "include_unlocked": True, "only_parked": True, "lock_button": True, "max_shown": 4, "show_count": True,
                    "show_timer": True, "show_updated": False, "title": "", "icon": "", "color": "", "url": ""},
        "ranges": {"min_interval": (15, 3600), "max_age": (300, 86400), "start_delay": (0, 3600), "end_delay": (0, 600), "max_shown": (1, 10),
                   "parked_after": (60, 3600)},
        "bools": ("enabled", "include_unlocked", "only_parked", "lock_button", "show_count", "show_timer", "show_updated"),
    },
}
ACTIONS = {"DEEPAL_COMPANION_LIVE_CLIMATE_OFF": "climate", "DEEPAL_COMPANION_LIVE_OPEN_LOCK": "open"}


def validate_status(kind, value):
    spec = KINDS[kind]
    if not isinstance(value, dict):
        raise ValueError("Invalid " + spec["name"].lower() + " settings")
    result = {**spec["default"], **value}
    if set(result) - set(spec["default"]):
        raise ValueError("Unknown " + spec["name"].lower() + " setting")
    for key in spec["bools"]:
        if type(result[key]) is not bool:
            raise ValueError(f"Invalid {spec['name'].lower()} {key}")
    for key, (low, high) in spec["ranges"].items():
        if type(result[key]) is not int or not low <= result[key] <= high:
            raise ValueError(f"Invalid {spec['name'].lower()} {key}")
    if not isinstance(result["title"], str) or len(result["title"]) > 80:
        raise ValueError("Invalid title")
    if not isinstance(result["icon"], str) or (result["icon"] and (len(result["icon"]) > 84 or not ICON.fullmatch(result["icon"]))):
        raise ValueError("Invalid icon")
    if not isinstance(result["color"], str) or (result["color"] and not COLOR.fullmatch(result["color"])):
        raise ValueError("Invalid colour")
    if not isinstance(result["url"], str) or (result["url"] and not PAGE.fullmatch(result["url"])):
        raise ValueError("Invalid page to open when tapped")
    devices = result["devices"]
    if not isinstance(devices, list) or len(devices) > 20 or any(
        not isinstance(device, str) or not re.fullmatch(r"(?:notify\.[a-z0-9_]+|mobile_app_[a-z0-9_]+)", device) for device in devices
    ):
        raise ValueError("Choose Mobile App devices for " + spec["name"].lower())
    result["devices"] = list(dict.fromkeys(devices))
    if kind == "open":
        items = result["items"]
        if not isinstance(items, list) or any(item not in OPEN_ITEMS for item in items):
            raise ValueError("Invalid items to watch")
        result["items"] = [item for item in OPEN_ITEMS if item in items]
        if result["enabled"] and not result["items"] and not result["include_unlocked"]:
            raise ValueError("Choose at least one thing to watch")
    if result["enabled"] and not devices:
        raise ValueError("Choose a device for " + spec["name"].lower())
    return result


def validate_all(value):
    """Validate the optional live climate / live open blocks of the notification settings."""
    return {spec["key"]: validate_status(kind, value[spec["key"]]) for kind, spec in KINDS.items() if spec["key"] in value}


class LiveStatus:
    """One persistent live notification per kind. Nothing here ever sends a command except the two buttons the user taps."""

    def __init__(self, owner):
        self.owner, self.runtime, self.hass = owner, owner.runtime, owner.hass
        self.state = {}
        self.last_attempt = {}
        self.last_errors = {}
        self.repeats = []
        self.late = {}

    async def start(self):
        self.state = await self.owner.db("get", self.runtime.vehicle, "live_status_state", {})
        pending = self.state.get("open", {})
        if not pending.get("active"):
            pending.pop("since", None)  # Downtime cannot prove a continuous pending condition.

    async def persist(self):
        await self.owner.db("put", self.runtime.vehicle, "live_status_state", self.state)

    def options(self, kind):
        spec = KINDS[kind]
        options = validate_status(kind, self.owner.config.get(spec["key"], spec["default"]))
        options["min_interval"] = max(options["min_interval"], update_floor(self.runtime))  # "Data update rate" is a lower limit
        return options

    def entity(self, logical):
        return vehicle_entity(self.runtime, logical)

    def get(self, logical):
        return self.hass.states.get(self.entity(logical))

    @staticmethod
    def fresh(state, now, options):
        return state is not None and not getattr(state, "attributes", {}).get("restored") and \
            str(state.state).lower() not in {"unknown", "unavailable", "none", ""} and 0 <= now - stamp(state) <= options["max_age"]

    def connected(self, now, options):
        cloud = self.get("binary_sensor.cloud_connection")
        return cloud is None or (self.fresh(cloud, now, {**options, "max_age": 10 ** 9}) and cloud.state != "off")

    # ---- readings -------------------------------------------------------------------------------------------------
    def climate_snapshot(self, now, options):
        if not self.connected(now, options):
            return None
        main, flag = self.get("climate.cabin_climate"), self.get("binary_sensor.climate_on")
        if flag is not None and str(flag.state).lower() in {"on", "off"}:
            on, base = flag.state == "on", flag
        elif main is not None and str(main.state).lower() not in {"unknown", "unavailable", "none", ""}:
            on, base = main.state != "off", main
        else:
            return None
        attrs = main.attributes if main is not None else {}
        current = number(self.get("sensor.inside_temperature"))
        if current is None:
            try:
                current = float(attrs.get("current_temperature"))
            except (TypeError, ValueError):
                current = None
        try:
            target = float(attrs.get("temperature"))
        except (TypeError, ValueError):
            target = None
        outside = number(self.get("sensor.outside_temperature"))
        unit = getattr(getattr(self.hass.config, "units", None), "temperature_unit", "°C")
        on = on and 0 <= now - stamp(base) <= options["max_age"]  # a reading that stopped updating cannot keep a live notification alive
        if options["only_parked"] and self.running(options, now):
            on = False  # same rule as the left-open alert: nothing while the car is moving; a running one ends after its end delay
        return {"active": on, "current": current, "target": target, "outside": outside, "unit": unit if isinstance(unit, str) else "°C",
                "updated": stamp(base)}

    @staticmethod
    def wait(kind, options):
        """The user-selected full delay, without a hidden minimum or subtraction."""
        return options["start_delay"]

    @staticmethod
    def moved_at(odo):
        """When the odometer value last changed. A report with the same value does not count as movement."""
        changed = getattr(odo, "last_changed", None)
        return changed.timestamp() if isinstance(changed, datetime) else stamp(odo)

    def running(self, options=None, now=None):
        """True while the car is moving. The car never switches itself off, so "on" does not mean in use: it counts as moving
        until the odometer value has stayed the same for "Parked after" (set with the notification, to suit how often the
        car reports). Without an odometer, the engine and power status decide."""
        window = (options or {}).get("parked_after", KINDS["open"]["default"]["parked_after"])
        odo = self.get("sensor.total_odometer")
        if odo is not None and str(odo.state).lower() not in {"unknown", "unavailable", "none", ""}:
            return (time.time() if now is None else now) - self.moved_at(odo) < window
        engine, power = self.get("binary_sensor.engine"), self.get("sensor.power_status")
        if engine is not None and str(engine.state).lower() == "on":
            return True
        return power is not None and str(power.state).lower() not in {"off", "unknown", "unavailable", "none", ""}

    def open_snapshot(self, now, options, keep=False, held=None):
        """`held` is what the showing notification last reported (items and unlocked). While it shows (`keep`), a reading
        that is unavailable, unknown or old keeps its held value: only a fresh closed or locked reading ends it."""
        held = held if keep and isinstance(held, dict) else None
        if not self.connected(now, options):
            # A cloud outage tells nothing about the car: a showing notification stays as it was, without an update.
            return {"active": bool(held["items"] or held["unlocked"]), "items": list(held["items"]), "unlocked": bool(held["unlocked"]),
                    "updated": held.get("updated", 0)} if held else None
        odo = self.get("sensor.total_odometer")
        stale_odo = bool(options["only_parked"] and odo is not None and not self.fresh(odo, now, options))
        if options["only_parked"] and self.running(options, now):
            # Open windows while driving are normal: nothing to report, and a running notification ends.
            lock = self.get("lock.doors")
            return {"active": False, "items": [], "unlocked": False, "updated": stamp(lock) if lock else 0}
        items, known = [], False
        for key in options["items"]:
            logical, label = OPEN_ITEMS[key]
            state = self.get(logical)
            if not self.fresh(state, now, options):
                if held and label in held["items"]:
                    items.append(label)  # no fresh reading: still open as far as anyone knows
                continue
            known = True
            if state.state != "on":
                continue
            if key.endswith("_window"):
                opening = self.get("sensor." + logical.split(".", 1)[1].removesuffix("_open") + "_opening")
                if opening is not None and not self.fresh(opening, now, options):
                    if held and label in held["items"]:
                        items.append(label)
                    continue
                value = number(opening) if opening is not None else None
                if value is not None and value <= 0:
                    continue
            items.append(label)
        unlocked, lock = False, self.get("lock.doors")
        if options["include_unlocked"]:
            if self.fresh(lock, now, options):
                known = True
                unlocked = lock.state == "unlocked"
            elif held and held["unlocked"]:
                unlocked = True  # an unavailable, unknown or old lock reading is not "locked"
            sensor = self.get("binary_sensor.doors_lock_state")
            if unlocked and sensor is not None:
                if self.fresh(sensor, now, options) and sensor.state in {"on", "off"}:
                    known = True
                    unlocked = sensor.state == "on"  # a missing or stale second sensor does not hide an unlocked car
        if not known and not held:
            return None
        stamps = [stamp(self.get(OPEN_ITEMS[key][0])) for key in options["items"] if self.get(OPEN_ITEMS[key][0]) is not None]
        snap = {"active": bool(items or unlocked), "items": items, "unlocked": unlocked, "updated": max(stamps + [stamp(lock) if lock else 0])}
        # A parked car does not report its odometer, so an old report is normal. It cannot prove the car is parked, so it never
        # starts an alert, but it must not keep a running one alive once fresh reports show everything closed and locked.
        # `keep` is for a notification that is already showing: a stale odometer must not end it while the lock and the
        # watched doors, windows, bonnet or trunk still report it open or unlocked. It ends on the fresh locked reading.
        return None if stale_odo and snap["active"] and not keep else snap

    def end_reason(self, kind, options):
        """The plain reason a live notification ended because its condition stopped."""
        if options["only_parked"] and self.running(options):
            return "Vehicle moving"
        return "Climate turned off" if kind == "climate" else "Everything closed and locked"

    def trigger_details(self, kind, now, options, snap, since=None):
        """Capture the decision when it happens, rather than consulting later sensor values."""
        details = {"condition_since": since, "configured_wait_seconds": options["start_delay"],
                   "effective_wait_seconds": self.wait(kind, options), "snapshot": deepcopy(snap), "sensors": []}
        logicals = (["sensor.total_odometer", "sensor.power_status", "binary_sensor.engine", "lock.doors", "binary_sensor.doors_lock_state"]
                    + [OPEN_ITEMS[key][0] for key in options["items"]]) if kind == "open" else ["binary_sensor.climate_on", "climate.cabin_climate", "sensor.inside_temperature"]
        for logical in logicals:
            sensor = self.get(logical)
            if sensor is not None:
                details["sensors"].append({"entity": self.entity(logical), "value": str(sensor.state), "reported": stamp(sensor)})
        if kind == "open":
            details.update(items=list((snap or {}).get("items", [])), unlocked=bool((snap or {}).get("unlocked")),
                           only_parked=options["only_parked"], moving=self.running(options, now),
                           parked_after_seconds=options["parked_after"],
                           parking_basis=f"Odometer unchanged for {options['parked_after']} seconds means parked; otherwise moving. Without odometer, engine/power status is used.")
        return details

    def snapshot(self, kind, now, options, keep=False, held=None):
        return self.climate_snapshot(now, options) if kind == "climate" else self.open_snapshot(now, options, keep, held)

    # ---- notification content -----------------------------------------------------------------------------------
    def color(self, kind, options, snap):
        if options["color"]:
            return options["color"]
        setting = "notify_climate_level" if kind == "climate" else "notify_alert_level" if snap.get("unlocked") or snap.get("items") else "notify_ok_level"
        return palette_color(self.runtime.config, setting)

    def payload(self, kind, snap, options, tag, since, test=False):
        spec = KINDS[kind]
        degree = "°" if snap.get("unit", "°C") in {"°C", "°F"} else ""
        data = {"tag": tag, "live_update": True, "notification_icon": options["icon"] or spec["icon"], "silent": True, "alert_once": True,
                "chronometer": False, "color": self.color(kind, options, snap)}
        # Every coloured part follows the one state colour from the card palette.
        data["notification_icon_color"] = data["progress_bar_color"] = data["text_color"] = data["color"]
        parts = []
        if kind == "climate":
            cur, tar = snap["current"], snap["target"]
            ready = cur is not None and tar is not None and abs(tar - cur) <= options["ready_margin"]
            if cur is not None:
                text = f"{tr(self.hass, 'Inside')} {cur:.1f}{degree}"
                if options["show_target"] and tar is not None:
                    text += f" → {tar:g}{degree}"
                parts.append(text)
            else:
                parts.append(tr(self.hass, "Climate on"))
            if ready:
                parts.append(tr(self.hass, "Ready"))
            if options["show_outside"] and snap.get("outside") is not None:
                parts.append(f"{tr(self.hass, 'Outside')} {snap['outside']:.0f}{degree}")
            if cur is not None:
                data["critical_text"] = f"{cur:.1f}{degree}"
            start = snap.get("start_temp")
            if options["show_progress"] and cur is not None and tar is not None and start is not None and tar != start:
                data.update(progress=round(max(0, min(1, (cur - start) / (tar - start))) * 100), progress_max=100)
            if ready and options["show_progress"]:
                data.update(progress=100, progress_max=100)
            if options["turn_off_button"] and not test:
                data["actions"] = [{"action": self.token("climate"), "title": tr(self.hass, "Turn off")}]
        else:
            shown = [tr(self.hass, item) for item in snap["items"][:options["max_shown"]]]
            extra = len(snap["items"]) - len(shown)
            if shown:
                parts.append(", ".join(shown) + (f" +{extra} {tr(self.hass, 'more')}" if extra > 0 else ""))
            if snap["unlocked"]:
                parts.append(tr(self.hass, "Unlocked"))
            count = len(snap["items"]) + (1 if snap["unlocked"] else 0)
            if options["show_count"]:
                data["critical_text"] = str(count)
            if options["lock_button"] and not test:
                data["actions"] = [{"action": self.token("open"), "title": tr(self.hass, "Lock vehicle")}]
        if options["url"]:
            data.update(url=options["url"], clickAction=options["url"])
        if options["show_timer"] and since:
            data.update(chronometer=True, when=round(since), when_relative=False)
        if options["show_updated"] and snap.get("updated"):
            parts.append(tr(self.hass, "Reported") + " " + local_time(snap["updated"], "%H:%M"))
        if test:
            parts.append(tr(self.hass, "Test"))
        # The title is the information itself; the message carries the details.
        return {"title": parts[0] if parts else tr(self.hass, spec["title"]), "message": " · ".join(parts[1:]) or tr(self.hass, spec["title"]), "data": data}

    def token(self, kind):
        """This notification cycle's own action token.

        It names the vehicle (so another car's notification never matches) and the cycle (so a notification from an
        earlier start of this alert cannot act on the one showing now). Without a cycle marker the token is the
        pre-upgrade form, which only matches a notification restored from before the upgrade.
        """
        base = next(base for base, name in ACTIONS.items() if name == kind)
        token = base + "_" + vehicle_key(self.runtime.vehicle)
        cycle = self.state.get(kind, {}).get("cycle")
        return token + "_" + cycle if cycle else token

    @staticmethod
    def rule(kind):
        spec = KINDS[kind]
        return {"id": spec["key"], "name": spec["name"], "data": {"notification_icon": spec["icon"]}}

    def tag(self, kind, test=False):
        key = hashlib.sha256((self.runtime.vehicle + kind).encode()).hexdigest()[:20]
        return f"dc_{'test' if test else 'live'}_{kind}_{key}"

    def over(self, tag, names):
        """True for one of this car's live notifications that has ended, or that this phone no longer gets."""
        kind = next((kind for kind in KINDS if tag == self.tag(kind)), None)
        if kind is None:
            return False
        state, devices = self.state.get(kind, {}), self.options(kind)["devices"]
        return not any(name in state.get("active", {}) or (state.get("tag") and name in devices) for name in names)

    async def send(self, device, payload):
        try:
            async with asyncio.timeout(10):
                resolved = await self.owner.send_to_recipient(device, deepcopy(payload))
            return {"device": resolved, "status": "accepted"}
        except Exception as error:
            return {"device": device, "status": "error", "error": str(error)[:300] or type(error).__name__}

    def signature(self, kind, snap, options):
        if kind == "climate":
            step = options["temp_step"]
            cur = None if snap["current"] is None else round(snap["current"] / step)
            ready = snap["current"] is not None and snap["target"] is not None and abs(snap["target"] - snap["current"]) <= options["ready_margin"]
            return [cur, snap["target"], ready, snap.get("outside") is not None and round(snap["outside"])]
        return [sorted(snap["items"]), snap["unlocked"]]

    # ---- engine -------------------------------------------------------------------------------------------------
    async def end_on_phone(self, device, tag, kind, now):
        """End the live notification without showing anything (see end_live). The push behind a clear can be dropped, so the
        clear is repeated twice more (30 s and 60 s later) unless a new notification took over the tag in the meantime."""
        result = await end_live(self.send, device, tag)
        self.repeats = [*self.repeats, *((device, tag, kind, now + delay) for delay in (30, 60))]
        return result

    async def repeat_ends(self, now):
        due = [item for item in self.repeats if item[3] <= now]
        self.repeats = [item for item in self.repeats if item[3] > now]
        for device, tag, kind, _ in due:
            if self.state.get(kind, {}).get("active", {}).get(device):
                continue  # a new notification is showing: it must stay
            await self.send(device, {"message": "clear_notification", "data": {"tag": tag}})  # a command, so repeating it shows nothing

    async def tick(self, now=None):
        now = time.time() if now is None else now
        before = deepcopy(self.state)
        for kind in KINDS:
            await self.tick_kind(kind, now)
        await self.repeat_ends(now)  # after the kinds, so a notification that just started keeps its tag
        await end_late(self, now, self.over)
        for kind in list(self.state):
            if not self.state[kind].get("active"):
                self.state[kind].pop("active", None)
            if not self.state[kind]:
                del self.state[kind]
        if before != self.state:
            await self.persist()

    async def tick_kind(self, kind, now):
        spec, options = KINDS[kind], self.options(kind)
        enabled = self.owner.config["enabled"] and options["enabled"] and supported()
        state = self.state.setdefault(kind, {})
        active = state.setdefault("active", {})
        snap = self.snapshot(kind, now, options, keep=bool(active), held=state.get("held")) if enabled else None
        if kind == "open" and active and snap is not None:  # what the showing notification stands for, as last known
            state["held"] = {"items": list(snap["items"]), "unlocked": bool(snap["unlocked"]), "updated": state.get("held", {}).get("updated", 0)}
        if enabled and snap is None:
            state.setdefault("unknown_since", now)
        else:
            state.pop("unknown_since", None)
        # Missing reports never end a showing open/unlocked notification; only a fresh closed and locked reading does.
        lost = enabled and snap is None and now - state.get("unknown_since", now) >= options["max_age"] and not (kind == "open" and active)
        wanted = bool(snap and snap["active"])
        moving = options.get("only_parked") and self.running(options, now)
        if (kind == "open" or moving) and not wanted and not active:
            state.pop("since", None)  # Restart pending delay on closed, moving, stale or unknown. Climate restarts it only when moving.
        if wanted:
            state.pop("stop_since", None)
            state.setdefault("since", now)
            if kind == "climate" and "start_temp" not in state and snap["current"] is not None:
                state["start_temp"] = snap["current"]
        elif snap is not None:
            state.setdefault("stop_since", now)
        ended = lost or (snap is not None and not wanted and now - state.get("stop_since", now) >= options["end_delay"])
        too_long = kind == "climate" and options["max_run"] and wanted and now - state.get("since", now) - options["start_delay"] >= options["max_run"] * 60
        if too_long:
            state["expired"] = True
        if state.get("expired") and not wanted:
            state.pop("expired", None)
        stop = ended or bool(state.get("expired"))
        for device in list(active):
            if not enabled or device not in options["devices"] or stop:
                if now - self.last_attempt.get((kind, device), 0) < 30:
                    continue
                if not state.get("tag"):  # a restored block without a tag: nothing was sent under a known tag, so there is nothing to clear
                    del active[device]
                    continue
                result = await self.end_on_phone(device, state["tag"], kind, now)
                self.last_attempt[(kind, device)] = now
                if result["status"] == "accepted":
                    del active[device]
        if not active and (not enabled or stop):
            kept = {key: state[key] for key in ("test_devices", "expired") if state.get(key)}
            if state.get("logged"):
                await self.owner.record(self.rule(kind), "live_ended", trigger={"reason": "Disabled or recipient removed" if not enabled else "Reports unavailable or stale" if lost else "Maximum runtime reached" if state.get("expired") else self.end_reason(kind, options), "snapshot": deepcopy(snap)})
                await self.owner.persist()
            self.state[kind] = kept
            return
        if not (enabled and wanted) or state.get("expired") or now - state.get("since", now) < self.wait(kind, options):
            return
        if not state.get("tag"):
            state["tag"] = self.tag(kind)
        # A new showing notification is a new cycle: its action token changes with it, so an old tap cannot act here.
        if not state.get("cycle"):
            state["cycle"] = uuid.uuid4().hex[:12]
        for device in options["devices"]:
            previous = active.get(device, {})
            if now - self.last_attempt.get((kind, device), previous.get("sent", 0)) < options["min_interval"]:
                continue
            signature = self.signature(kind, snap, options)
            refreshed = now - previous.get("sent", 0) >= 600 and snap["updated"] > previous.get("updated", 0)
            if previous and signature == previous.get("signature") and not refreshed:
                continue
            payload = self.payload(kind, {**snap, "start_temp": state.get("start_temp")}, options, state["tag"], state.get("since"))
            result = await self.send(device, payload)
            self.last_attempt[(kind, device)] = now  # same key as the reads above, or a failed push is retried every tick
            if result["status"] == "accepted":
                active[device] = {"sent": now, "signature": signature, "updated": snap["updated"]}
                if kind == "open":
                    state["held"] = {"items": list(snap["items"]), "unlocked": bool(snap["unlocked"]), "updated": snap["updated"]}
                self.last_errors.pop((kind, device), None)
                if not state.get("logged"):  # one Recent activity entry per live notification, not one per update
                    state["logged"] = True
                    await self.owner.record(self.rule(kind), "live_started", deliveries=[result], trigger=self.trigger_details(kind, now, options, snap, state.get("since")))
                    await self.owner.persist()
            elif self.last_errors.get((kind, device)) != result["error"]:
                self.last_errors[(kind, device)] = result["error"]
                await self.owner.record({"id": spec["key"], "name": spec["name"]}, "error", error=result["error"])
                await self.owner.persist()

    async def action(self, token, context=None):
        """A tap on the notification's own button. Only works while that live notification is running,
        for the vehicle that sent it, and for a user who may still control the target entity."""
        kind = next((name for base, name in ACTIONS.items()
                     if token == base + "_" + vehicle_key(self.runtime.vehicle)
                     or token == base + "_" + vehicle_key(self.runtime.vehicle) + "_" + str(self.state.get(name, {}).get("cycle"))), None)
        if not kind or not self.owner.config["enabled"] or not self.options(kind)["enabled"] or not self.state.get(kind, {}).get("active"):
            return
        # The token must be this cycle's token, not merely this vehicle's: a delayed tap from a previous notification
        # cycle is refused here, after the current cycle replaced it.
        if token != self.token(kind):
            return
        spec = KINDS[kind]
        entity = self.entity("climate.cabin_climate") if kind == "climate" else self.entity("lock.doors")
        async with self.owner.lock:
            state = self.state.get(kind, {})
            # Everything is read again under the lock: while this tap waited, the notification can have ended, a concurrent tap
            # can have used the token, notifications can have been switched off or the permission revoked.
            if (getattr(self.owner, "stopped", False) or not self.owner.config["enabled"] or not self.options(kind)["enabled"]
                    or not state.get("active") or token != self.token(kind)):
                return
            user = await action_user(self.hass, context)
            if not permitted(user, entity, "control"):
                return
            service = ("climate", "set_hvac_mode", entity) if kind == "climate" else ("lock", "lock", entity)
            try:
                async with asyncio.timeout(15):
                    # Deepal climate has no TURN_OFF feature
                    await self.hass.services.async_call(service[0], service[1], {"entity_id": service[2], **({"hvac_mode": "off"} if kind == "climate" else {})}, blocking=True, context=context)
            except Exception as error:
                # A failed command leaves the cycle untouched, so the button can be tried again.
                await self.owner.record({"id": spec["key"], "name": spec["name"]}, "error", error=str(error)[:300] or type(error).__name__)
            else:
                # One command per token: a duplicate or delayed tap must not send it a second time. The notification can stay
                # (for example an open trunk after locking), so its next update carries a new token that works again.
                state["cycle"] = uuid.uuid4().hex[:12]
                for sent in state["active"].values():
                    sent["signature"] = None
                await self.persist()
                await self.owner.record({"id": spec["key"], "name": spec["name"]}, "turned_off" if kind == "climate" else "locked")
            await self.owner.persist()

    async def test(self, kind, value, stop=False):
        if kind not in KINDS:
            raise ValueError("Unknown live notification")
        options = validate_status(kind, value)
        spec = KINDS[kind]
        if not supported():
            raise ValueError(spec["name"] + " needs Home Assistant Core 2026.7 or later")
        async with self.owner.lock:
            state = self.state.setdefault(kind, {})
            if stop:
                targets = state.get("test_devices", [])
                if not targets:
                    return {"deliveries": [], "ended": True}
                results = [await end_live(self.send, device, self.tag(kind, test=True)) for device in targets]
            else:
                targets = options["devices"]
                if not targets:
                    raise ValueError("Choose a Mobile App phone first")
                sample = ({"current": 18.5, "target": 22.0, "outside": 9.0, "unit": "°C", "start_temp": 12.0, "updated": time.time()} if kind == "climate"
                          else {"items": ["Front left door", "Trunk"], "unlocked": True, "updated": time.time()})
                payload = self.payload(kind, sample, options, self.tag(kind, test=True), time.time() - 120, test=True)
                results = [await self.send(device, payload) for device in targets]
            tracked = set(state.get("test_devices", []))
            for result in results:
                if result["status"] == "accepted":
                    (tracked.discard if stop else tracked.add)(result["device"])
            if tracked:
                state["test_devices"] = sorted(tracked)
            else:
                state.pop("test_devices", None)
            await self.persist()
            await self.owner.record({"id": spec["key"], "name": spec["name"] + " test"}, "test_ended" if stop else "test", deliveries=results)
            await self.owner.persist()
            return {"deliveries": results, "ended": stop}

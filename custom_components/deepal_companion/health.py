"""Read-only health checks for one vehicle. Nothing here changes data or sends a notification."""
from __future__ import annotations

import re
import time
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

BAD_STATES = {"unavailable", "unknown"}
REQUIRED_ROLES = {"batt"}
STALE_SECONDS = 6 * 3600   # a battery reading older than this is suspicious
BACKLOG_LIMIT = 500        # queued readings waiting for the archive worker
TANK_RANGE = (20, 120)     # litres accepted for fuel_tank_l; the same as refuel.TANK_RANGE (this file also loads alone in tests)
WAL_LIMIT = 100 * 1024 * 1024
LABELS = {"batt": "Battery level", "ac": "AC charge current", "dc": "DC charge current", "odo": "Odometer",
          "pow": "Power status", "fuel": "Fuel level", "charging": "Charging", "plug": "Charger plugged",
          "volume": "Fuel volume", "fuel_range": "Fuel range", "cloud": "Cloud connection"}
FUEL_ROLES = {"fuel", "volume"}
RANK = {"ok": 0, "warning": 1, "error": 2}
# An unmapped entity with one of these words in its translation key (else as a whole word in its id or name) only exists on a
# plug-in hybrid. Whole words, so a car named "Fuelmaster" does not turn its normal sensors into fuel sensors.
FUEL_WORD = re.compile(r"(?<![a-z0-9])(fuel|petrol|gasoline)(?![a-z0-9])")
INVENTORY_ORDER = {"missing": 0, "unavailable": 1, "ok": 2, "disabled": 3, "not_used": 4}


class When(str):
    """Stored times as a value of a Msg. The English text has them in Home Assistant's time zone; the page gets the seconds and
    shows them in the date and time format of the person who looks."""
    def __new__(cls, runtime, *seconds, more=False):
        obj = super().__new__(cls, ", ".join(local_text(runtime, at) for at in seconds) + (", …" if more else ""))
        obj.wire = {"times": [clean_seconds(at) for at in seconds], "more": more}
        return obj


class Msg(str):
    """English text for API users, plus the template and values so the panel can translate it."""
    def __new__(cls, template, *args):
        obj = super().__new__(cls, template.format(*args))
        obj.key, obj.args = template, [a.wire if isinstance(a, When) else str(a) for a in args]
        return obj


def item(ident, status, title, detail="", fix="", dismiss=None):
    """dismiss: a fingerprint of a past event (warning or error only). The owner may hide that one event; a new event has a new
    fingerprint and shows again. Live configuration problems never get one, so they cannot be hidden."""
    row = {"id": ident, "status": status, "title": title, "detail": detail, "fix": fix}
    if isinstance(detail, Msg):
        row["detail_key"], row["args"] = detail.key, detail.args
    if dismiss is not None and status in ("warning", "error"):
        row["dismiss_key"] = str(dismiss)
    return row


DISMISS_KEY = "health_dismissed"  # kv value per vehicle: {check id: fingerprint the owner dismissed}


def apply_dismissed(checks, dismissed):
    """A dismissed row whose event is unchanged is reported as ok, with its original status kept in "dismissed".
    A row marked "attention" is already ok but still listed under Needs attention, so it can be acknowledged too."""
    dismissed = dismissed if isinstance(dismissed, dict) else {}
    for row in checks:
        key = row.get("dismiss_key")
        covered = {key}
        if key and row.get("occurrence") and row["status"] == "ok":  # an acknowledged warning also covers the milder state of the same outage
            covered.add(key.rsplit("|", 1)[0] + "|warning")
        if key and (row["status"] in ("warning", "error") or row.get("attention")) and dismissed.get(row["id"]) in covered:
            row["dismissed"], row["status"] = row["status"], "ok"
    return checks


def sensor_checks(runtime, now):
    rows = []
    # An electric-only car has no fuel sensors, so they are not checked or reported as missing.
    fuel = getattr(runtime, "has_fuel", lambda: True)()
    for role, entity in sorted(runtime.entities.items()):
        if role in FUEL_ROLES and not fuel:
            continue
        label = LABELS.get(role, role)
        state = runtime.hass.states.get(entity)
        if role == "volume" and state is None:
            continue
        required = role in REQUIRED_ROLES
        bad = "error" if required else "warning"
        ident = "sensor_" + role
        if state is None:
            rows.append(item(ident, bad, label, Msg("{0} was not found in Home Assistant.", entity),
                             "Choose the correct sensor in Card & appearance, or check the Deepal Alternative integration."))
        elif state.state in BAD_STATES:
            rows.append(item(ident, bad, label, Msg("{0} is {1}.", entity, state.state),
                             "Check that the vehicle is connected to Deepal Alternative."))
        elif role == "cloud" and state.state == "off":
            rows.append(item(ident, "warning", label, "The vehicle cloud connection is off, so readings may be out of date.",
                             "Wait for the car to reconnect, or check the Deepal Alternative integration."))
        elif role == "batt" and now - state.last_updated.timestamp() > STALE_SECONDS:
            rows.append(item(ident, "warning", label, "No new battery reading for over 6 hours.",
                             "This is normal when the car is parked for a long time. Otherwise check the vehicle connection."))
        else:
            rows.append(item(ident, "ok", label, entity))
    return rows


def is_fuel_entity(entry):
    """The translation key decides when there is one (it never contains the car's name); otherwise whole words of the id or name."""
    key = entry.get("translation_key")
    if key:
        return bool(FUEL_WORD.search(str(key).lower()))
    return any(FUEL_WORD.search(str(entry.get(k) or "").lower()) for k in ("entity_id", "name"))


def sensor_inventory(runtime, now):
    """Every Deepal Alternative entity of the car's device, plus mapped roles missing from it. Read-only.
    A used role outside the device list is looked up in the entity registry once, so a registered entity is never "missing".
    Status: missing (a used role with no state and no registry entry), unavailable (unavailable, unknown or not loaded),
    disabled (turned off in Home Assistant), not_used (a fuel entity on an electric-only car), ok."""
    fuel = getattr(runtime, "has_fuel", lambda: True)()
    roles = {}
    for role, entity in runtime.entities.items():
        if entity:
            roles.setdefault(entity, role)
    device = {e["entity_id"]: e for e in (getattr(runtime, "device_entities", None) or []) if e.get("entity_id")}
    rows = []
    for entity in sorted(set(device) | set(roles)):
        entry, role = device.get(entity), roles.get(entity)
        state = runtime.hass.states.get(entity)
        if entry is None and role in FUEL_ROLES and (not fuel or (role == "volume" and state is None)):
            continue  # same rule as sensor_checks: no fuel sensors on an electric-only car, fuel volume is optional
        attrs = getattr(state, "attributes", None) or {}
        name = attrs.get("friendly_name") or (entry or {}).get("name")
        fuel_entity = role in FUEL_ROLES or (entry is not None and is_fuel_entity({**entry, "name": name}))
        if not fuel and fuel_entity:
            status = "not_used"
        elif entry is not None and entry.get("disabled_by"):
            status = "disabled"
        elif state is None and entry is None:
            known = getattr(runtime, "registry_entry", lambda _entity: None)(entity)
            status = "missing" if known is None else "disabled" if getattr(known, "disabled_by", None) else "unavailable"
        elif state is None:
            status = "unavailable"
        elif state.state in BAD_STATES:
            status = "unavailable"
        else:
            status = "ok"
        updated = state.last_updated.timestamp() if state is not None and getattr(state, "last_updated", None) else None
        rows.append({"entity": entity, "role": role, "name": name, "label": name or LABELS.get(role) or entity,
                     "state": state.state if state is not None else None, "unit": attrs.get("unit_of_measurement"),
                     "status": status, "last_updated": int(updated) if updated else None,
                     "disabled": status == "disabled"})
    rows.sort(key=lambda r: (INVENTORY_ORDER[r["status"]], r["role"] is None, str(r["label"]).lower()))
    counts = {s: sum(1 for r in rows if r["status"] == s) for s in INVENTORY_ORDER}
    return {"counts": counts, "rows": rows}


def backend_checks(runtime):
    worker = runtime.worker
    if runtime.engine is None or worker is None or worker.done():
        return [item("archive", "error", "Charging recorder", "The recorder is not running, so charging sessions are not saved.",
                     "Reload the integration or restart Home Assistant, then check the Home Assistant log.")]
    backlog = runtime.queue.qsize()
    if backlog > BACKLOG_LIMIT:
        return [item("archive", "warning", "Charging recorder", Msg("{0} readings are waiting to be saved.", backlog),
                     "The recorder is running behind. Check disk speed and the Home Assistant log.")]
    return [item("archive", "ok", "Charging recorder", Msg("Running, {0} readings waiting.", backlog))]


def storage_checks(stats, schema):
    rows = [item("schema", "ok", "Database", Msg("Schema version {0}.", schema))]
    if stats.get("wal_bytes", 0) > WAL_LIMIT:
        rows.append(item("wal", "warning", "Database journal", "The journal file is unusually large.",
                         "Restart Home Assistant so the database can tidy itself."))
    else:
        rows.append(item("wal", "ok", "Database journal", "Normal size."))
    return rows


def notification_checks(engine, recipients):
    if engine is None:
        return []
    rules = [r for r in engine.config.get("rules", []) if r.get("enabled", True)]
    if not engine.config.get("enabled") or not rules:
        return [item("notifications", "ok", "Notifications", "No active alerts.")]
    rows = []
    reachable = {r["svc"] for r in recipients}
    missing = [r for r in rules if not r.get("devices") or not any(d in reachable for d in r["devices"])]
    if not recipients:
        rows.append(item("recipients", "warning", "Notification devices", "No Mobile App device is available to receive alerts.",
                         "Install the Home Assistant app on a phone and sign in."))
    elif missing:
        rows.append(item("recipients", "warning", "Notification devices", Msg("{0} active alert(s) have no available device.", len(missing)),
                         "Open Notifications and choose a device for each alert."))
    else:
        rows.append(item("recipients", "ok", "Notification devices", Msg("{0} device(s) available.", len(recipients))))
    last = max((h for h in engine.history if h.get("status") not in {"test", "test_ended"}), key=lambda h: h.get("time", 0), default=None)
    if last and last.get("status") == "error":
        rows.append(item("delivery", "warning", "Last notification", "The most recent alert could not be delivered.",
                         "Open Notifications, Recent activity, for the device and reason.",
                         dismiss="{0}|{1}".format(last.get("time", ""), last.get("id", ""))))
    elif last:
        rows.append(item("delivery", "ok", "Last notification", Msg("Last alert status: {0}.", last.get("status"))))
    return rows


def pricing_checks(costs):
    unpriced = [p.get("name", p.get("id")) for p in costs.get("profiles", [])
                if not p.get("free") and p.get("price") is None]
    if unpriced:
        return [item("pricing", "warning", "Charging prices", Msg("No price set for: {0}.", ", ".join(sorted(map(str, unpriced))[:5])),
                     "Open Charging and enter a price per kWh.")]
    return [item("pricing", "ok", "Charging prices", "Every paid profile has a price.")]


def refuel_checks(runtime):
    """Petrol refuelling of a plug-in hybrid: a chosen fuel sensor that is missing, a tank size out of range, or no sensor to read."""
    if not getattr(runtime, "has_fuel", lambda: False)():
        return []  # an electric car has no refuelling to check
    config = getattr(runtime, "config", None) or {}
    if config.get("refuel_detection") is False:
        return [item("refuel", "ok", "Refuelling", Msg("Refuelling detection is off. Saved refuellings are kept."))]
    fix = "Open Card & appearance, Charging, and choose the fuel sensor and tank size."
    _source, _key, entity, _reader, _record = runtime._refuel_source()
    if not entity:
        return [item("refuel", "warning", "Refuelling", Msg("No fuel sensor is chosen, so refuelling cannot be detected."), fix)]
    if runtime.hass.states.get(entity) is None:
        return [item("refuel", "warning", "Refuelling", Msg("{0} was not found in Home Assistant.", entity), fix)]
    tank = config.get("fuel_tank_l")
    low, high = TANK_RANGE
    if tank is not None:
        try:
            tank_ok = low <= float(tank) <= high
        except (TypeError, ValueError):
            tank_ok = False
        if not tank_ok:
            return [item("refuel", "warning", "Refuelling",
                         Msg("The fuel tank size is outside {0}–{1} L, so the default size is used.", low, high), fix)]
    return [item("refuel", "ok", "Refuelling", Msg("Refuelling detection is ready."))]


def precondition_checks(pc):
    """Read-only view of the preconditioning state: a failed or unconfirmed start or stop is shown here, not on the page header."""
    state = getattr(pc, "state", None) or {}
    status, error = state.get("status"), str(state.get("last_error") or "")
    fix = "Open Preconditioning, Diagnostics, for the history."
    # The fingerprint names this one event, so a later failure (new time or reason) shows again after a dismissal. The operation
    # and session are part of it: a restart or the 15-minute limit sets UNKNOWN without a new last_failure.
    failure = state.get("last_failure") if isinstance(state.get("last_failure"), dict) else {}
    event = "{0}|{1}|{2}|{3}|{4}|{5}".format(status, failure.get("time", ""), state.get("op_id") or "", state.get("last_command") or "",
                                             state.get("session_id") or "", error)
    if status == "FAILED":
        return [item("preconditioning", "error", "Preconditioning", Msg("The last start or stop failed: {0}", error or "unknown reason"), fix, dismiss=event)]
    if status == "UNKNOWN":
        return [item("preconditioning", "warning", "Preconditioning", Msg("The car did not confirm the climate state: {0}", error or "no answer"), fix, dismiss=event)]
    return [item("preconditioning", "ok", "Preconditioning", "No failed or unconfirmed start or stop.")]


def charger_limit_checks(cl):
    """The charger limit is only listed when the owner turned it on. A failed stop or a missing charger entity is shown here."""
    cfg = getattr(cl, "config", None) or {}
    if not cfg.get("mode") or cfg.get("mode") == "off":
        return []
    fix = "Open Charging, Charger limit, and check the charger."
    phase = cl.phase()
    if phase == "failed":
        reason = cl.state.get("failed_reason")
        if isinstance(reason, dict) and reason.get("key"):  # the reason with its values, so the panel can translate it
            return [item("charger_limit", "error", "Charger limit", Msg(reason["key"], *(reason.get("args") or [])), fix)]
        return [item("charger_limit", "error", "Charger limit", Msg("The charger could not be stopped: {0}", str(cl.state.get("failed") or "unknown reason")), fix)]
    if cl.state.get("release_pending"):
        return [item("charger_limit", "warning", "Charger limit", "The charger could not be released", fix)]
    if cl.plug_unknown_long():
        return [item("charger_limit", "warning", "Charger limit", "The car's plug sensor has not answered for a while, so the limit cannot tell when the car is plugged in.",
                     "Check that the plug sensor of the car is available in Home Assistant.")]
    if phase == "unavailable":
        if not cl.state.get("engaged") and cl.plugged() is not True:
            # a portable charger that is away or switched off: nothing to stop, so not a warning
            row = item("charger_limit", "ok", "Charger limit", "The charger is offline. The limit works again when it is back.")
            row["chip"] = "Not connected"  # shown in place of OK; it is still not a problem
        else:
            row = item("charger_limit", "warning", "Charger limit", "The charger control is unavailable, so the limit cannot work.", fix)
        # One outage may be acknowledged (it stays in Health). The key names this outage and its severity, so the next outage,
        # or a worse one, shows again. A stop that failed is never hidden.
        since = cl.state.get("unavailable_since")
        if since is not None and not cl.state.get("failed"):
            row.update(dismiss_key="unavailable|{0}|{1}|{2}".format(cfg.get("control"), int(since), row["status"]), occurrence=True)
            if row["status"] == "ok":
                row["attention"] = True
        return [row]
    if phase == "no_target":
        if cl.target() >= 100:
            return [item("charger_limit", "warning", "Charger limit", "A limit at 100% does nothing, choose a lower target.", "Set a lower charging target in Settings, Charger setup.")]
        return [item("charger_limit", "warning", "Charger limit", "No charging target is set on the card, so the limit has nothing to stop at.", "Set the charging target in Settings, Charger setup.")]
    battery = cl.battery()
    if cl.plugged() is True and cl.charging() and battery["soc"] is not None and not battery["fresh"]:
        fix = "Check that sensor.last_updated of the car is available and updates while it charges."
        if battery["age"] is None:
            return [item("charger_limit", "warning", "Charger limit", "The time of the car's last report is unknown, so the limit waits and will not stop the charge.", fix)]
        return [item("charger_limit", "warning", "Charger limit", Msg("The car's last report is {0} minutes old, so the limit waits and will not stop the charge.", max(0, int(battery["age"] // 60))), fix)]
    if cl.command(cfg):
        if not (cfg.get("stop_option") and cfg.get("start_option")) and cfg["control"].startswith("select."):
            return [item("charger_limit", "warning", "Charger limit", "The charger's stop or start option could not be identified.", fix)]
        if cfg["control"].startswith("button.") and not cfg.get("start_button"):
            return [item("charger_limit", "warning", "Charger limit", "The charger's start button could not be identified.", fix)]
        if cl.command_charging() is None:
            return [item("charger_limit", "warning", "Charger limit", "The charger has no power or status sensor, so a stop cannot be confirmed.", fix)]
        if not cfg.get("power"):
            return [item("charger_limit", "warning", "Charger limit", "The charger has no power sensor, so a stop is confirmed by its status only.", fix)]
    # The energy sensor: a verified per-session counter passes (Home Assistant's TOTAL_INCREASING can be a counter that
    # restarts on every charge), a confirmed running total is reported, and an unproven one is reported as unproven
    # rather than as a problem it may not have.
    semantics = cl.energy_semantics()
    if semantics == "cumulative":
        return [item("charger_limit", "warning", "Charger limit", "The energy sensor counts a running total, so the kWh shown for a charge would be wrong.",
                     "Open Charging, Charger limit, and choose a sensor that counts one charge, or none.")]
    if semantics == "unknown":
        return [item("charger_limit", "warning", "Charger limit",
                     "Nothing shows whether the energy sensor starts again for each charge. If it counts a running total, the kWh shown for a charge would be wrong.",
                     "Choose a sensor that counts one charge, or check that this one starts again from 0 for each charge.")]
    return [item("charger_limit", "ok", "Charger limit", "The charger limit is ready." if cfg["mode"] == "live" else "The charger limit is in dry run: it only tells you what it would do.")]


def maintenance_checks(mt, today=None, mileage=None):
    """Maintenance set-up, read from the saved maintenance data with the maintenance module's own calculation (no new
    rules, nothing written). One row; `outcome` names the case: valid, disabled, setup_required, invalid, unavailable_data
    or not_applicable. A service that is due or overdue is not a fault of the set-up: it is reported by Maintenance itself."""
    fix = "Open Maintenance and record the last service (date and odometer)."
    def row(status, outcome, detail, fix_text=""):
        out = item("maintenance", status, "Maintenance", detail, fix_text)
        out["outcome"] = outcome
        return out
    if mt is None:
        return [row("warning", "unavailable_data", Msg("Maintenance could not be loaded. See the Home Assistant log."), "Restart Home Assistant; if it stays, see the log.")]
    config = getattr(mt, "config", None) or {}
    if config.get("enabled") is False:
        return [row("ok", "disabled", Msg("Maintenance tracking is off."))]
    today = mt.today() if today is None else today
    mileage = mt.mileage() if mileage is None else mileage
    rows = mt.rows(today, mileage)
    active = [r for r in rows if r.get("enabled")]
    if not rows:
        return [row("ok", "not_applicable", Msg("No maintenance item applies to this vehicle."))]
    if not active:
        return [row("ok", "not_applicable", Msg("Every maintenance item is turned off."))]
    # invalid: saved data the calculation cannot trust (a service dated after today, or more kilometres than the odometer shows)
    iso = today.isoformat()
    future = [r for r in getattr(mt, "records", []) or [] if str(r.get("date", ""))[:10] > iso]
    initial = config.get("initial") or {}
    if initial.get("date") and str(initial["date"])[:10] > iso:
        future.append(initial)
    if future:
        return [row("warning", "invalid", Msg("{0} service entries are dated after today and are not used.", len(future)), "Open Maintenance and correct the service dates.")]
    over = [r for r in active if r.get("base") and r["base"].get("km") is not None and mileage is not None and float(r["base"]["km"]) > float(mileage) + 1]
    if over:
        return [row("warning", "invalid", Msg("The recorded service odometer is higher than the car's odometer ({0}).", ", ".join(str(r["name"]) for r in over[:3])), "Open Maintenance and correct the odometer of the last service.")]
    missing = [r for r in active if r.get("status") == "setup_required"]
    if missing:
        return [row("warning", "setup_required", Msg("{0} of {1} items have no last service yet, so no deadline can be worked out.", len(missing), len(active)), fix)]
    blind = [r for r in active if r.get("mileage_unavailable")]
    if blind:
        return [row("warning", "unavailable_data", Msg("The odometer is not available, so kilometre deadlines cannot be checked ({0} items).", len(blind)), "Check the odometer sensor of the vehicle.")]
    return [row("ok", "valid", Msg("{0} items are tracked with a last service and a deadline.", len(active)))]


SHUTDOWN_EVENTS = 20  # interrupted shutdowns kept in detail per vehicle; older ones are only counted


def shutdown_history(marker):
    """The stored interrupted-shutdown record as {"events": [...oldest first], "dropped": n}.

    Version 2 keeps a list (and repeats the latest "at"/"write" on top, which older versions of Companion read). The
    single marker of earlier versions is one event. Anything unreadable still counts as one event: never "no event"."""
    if marker is None:
        return {"events": [], "dropped": 0}
    if isinstance(marker, dict) and marker.get("version") == 2 and isinstance(marker.get("events"), list):
        events = [event for event in marker["events"] if isinstance(event, dict)]
        dropped = marker.get("dropped") if type(marker.get("dropped")) is int else 0
        if events:
            return {"events": events, "dropped": dropped}
    if isinstance(marker, dict):
        return {"events": [{"id": "legacy-{0}".format(marker.get("at")), "at": marker.get("at"), "write": marker.get("write", "")}], "dropped": 0}
    return {"events": [{"id": "unreadable", "at": None, "write": "unreadable"}], "dropped": 0}


def shutdown_key(event):
    """What an acknowledgement remembers: the same form the single marker used, so an earlier one stays valid."""
    return "{0}|{1}".format(event.get("at"), event.get("write", ""))


def clean_seconds(value):
    """A stored time as a number, None for a damaged one."""
    try:
        datetime.fromtimestamp(float(value), timezone.utc)
        return float(value)
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def local_text(runtime, seconds):
    """A stored time in Home Assistant's own time zone; "?" for a damaged value, so no time is invented."""
    try:
        zone = ZoneInfo(runtime.hass.config.time_zone)
    except Exception:  # noqa: BLE001
        zone = timezone.utc
    try:
        return datetime.fromtimestamp(float(seconds), zone).strftime("%Y-%m-%d %H:%M")
    except (TypeError, ValueError, OverflowError, OSError):
        return "?"


async def build_health(runtime):
    """Collect every check. A failing check is reported, never raised, so one broken part cannot hide the rest."""
    from .const import VERSION
    hub, vehicle = runtime.hub, runtime.vehicle
    now = time.time()
    checks = []

    async def section(name, produce):
        try:
            checks.extend(await produce())
        except Exception:  # noqa: BLE001 - a broken check must not break the page
            checks.append(item(name, "warning", name.capitalize(), "This check could not run.", "See the Home Assistant log."))

    async def sensors():
        return sensor_checks(runtime, now)

    async def backend():
        rows = backend_checks(runtime)
        history = shutdown_history(getattr(runtime, "interrupted_shutdown", None))
        events = history["events"]
        if events:
            # SQLite integrity and a successful current write say nothing about the readings of the interrupted runs.
            # There is no reconciliation that can prove those were saved, so the uncertainty stays visible; the owner
            # can acknowledge what is listed, and a later interruption shows again.
            total = len(events) + history["dropped"]
            if total == 1:
                detail = Msg("Home Assistant stopped before Companion finished saving at {0}, so readings from that time may be missing.",
                             When(runtime, events[0].get("at")))
            else:
                try:
                    seen = (await hub.db("get", vehicle, DISMISS_KEY, {})).get("interrupted_shutdown")
                except Exception:  # noqa: BLE001
                    seen = None
                keys = [shutdown_key(event) for event in events]
                new = len(events) - 1 - keys.index(seen) if seen in keys else total
                latest = When(runtime, *(event.get("at") for event in reversed(events[-5:])), more=total > 5)
                detail = Msg("Home Assistant stopped before Companion finished saving {0} times ({1} not yet acknowledged), so readings from those times may be missing. Latest: {2}",
                             total, new, latest)
            rows.append(item(
                "interrupted_shutdown", "warning", "Archive completeness", detail,
                "Check the archive; this warning is not cleared automatically and a later restart does not prove recovery.",
                dismiss=shutdown_key(events[-1])))
        return rows

    async def storage():
        rows = storage_checks(await hub.db("storage_stats"), await hub.db("schema_version"))
        read = getattr(hub, "read_history", None)  # a bounded read that does not hold the archive write lock
        damage = await read(lambda snap: snap.damaged_blocks(vehicle)) if read else None
        if damage:
            # Readable blocks do not make the archive complete: the damaged hours stay reported while they exist.
            rows.append(item(
                "history_blocks", "warning", "Saved history",
                Msg("{0} stored hours of history are damaged ({1} to {2}) and are left out.", damage["count"],
                    When(runtime, damage["first"]), When(runtime, damage["last"])),
                "Restore the database from a backup made before the damage. Companion leaves the damaged data unchanged.",
                dismiss="{0}|{1}|{2}".format(damage["count"], damage["first"], damage["last"])))
        return rows

    async def notifications():
        engine = getattr(runtime, "notifications", None)
        return notification_checks(engine, engine.recipients() if engine else [])

    async def pricing():
        return pricing_checks(await hub.db("get", vehicle, "costs", {}))

    async def plan():
        from .plan_health import plan_checks, plan_info
        return plan_checks(plan_info(runtime))

    async def preconditioning():
        pc = getattr(runtime, "preconditioning", None)
        return precondition_checks(pc) if pc is not None else []

    async def charger_limit():
        cl = getattr(runtime, "charger_limit", None)
        return charger_limit_checks(cl) if cl is not None else []

    async def refuel():
        return refuel_checks(runtime)

    async def maintenance():
        if not hasattr(runtime, "maintenance"):
            return []   # a runtime without the maintenance part (older start, tests): nothing to report
        return maintenance_checks(runtime.maintenance)

    for name, produce in (("sensors", sensors), ("recorder", backend), ("storage", storage),
                          ("notifications", notifications), ("pricing", pricing), ("plan", plan),
                          ("preconditioning", preconditioning), ("charger_limit", charger_limit),
                          ("refuel", refuel), ("maintenance", maintenance)):
        await section(name, produce)
    try:
        apply_dismissed(checks, await hub.db("get", vehicle, DISMISS_KEY, {}))
    except Exception:  # noqa: BLE001 - without the saved dismissals every warning is simply shown
        pass
    status = max((c["status"] for c in checks), key=RANK.get, default="ok")
    try:
        inventory = sensor_inventory(runtime, now)
    except Exception:  # noqa: BLE001 - the sensor list is extra information and must not break the checks
        inventory = None
    return {"status": status, "version": VERSION, "checked": int(now),
            "counts": {s: sum(1 for c in checks if c["status"] == s) for s in RANK}, "checks": checks, "sensors": inventory}

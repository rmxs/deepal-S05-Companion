"""Authenticated Companion websocket API."""
from __future__ import annotations

import json
import logging
import math
import re
import time

import voluptuous as vol
from homeassistant.auth.permissions.const import POLICY_CONTROL, POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.core import callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.util import dt as dt_util

from .const import (CARD_RANGES, CAR_LOG_SIGNAL, CARD_PANEL_URL, CHARGE_TARGET_FINE_FROM, CHARGE_TARGET_FINE_STEP, CHARGE_TARGET_MAX,
                    CHARGE_TARGET_MIN, CHARGE_TARGET_STEP, DEFAULT_PROFILES, DOMAIN, PLAN_SIGNAL, RANGES, SETTING_CONSTRAINTS,
                    SHARED_KEYS, SIGNAL, legacy_charge_target, valid_charge_target)
from .database import UNDO_DAYS
from .pricing import charge_day_totals, efficiency_suggestions, expense_summary, refuel_day_totals

_LOGGER = logging.getLogger(__name__)
ENTITY = re.compile(r"^[a-z_]+\.[a-z0-9_]+$")
SOURCES = {"battery", "total", "session", "power"}


def ha_zone(hass):
    """The Home Assistant time zone (Settings → System → General), for calendar-day totals; UTC when it is not valid."""
    from datetime import timezone
    from zoneinfo import ZoneInfo
    name = getattr(getattr(hass, "config", None), "time_zone", None)
    try:
        return ZoneInfo(name) if isinstance(name, str) and name else timezone.utc
    except (ValueError, KeyError, OSError):
        return timezone.utc


def timestamp(value, fallback):
    if value is None:
        return fallback
    if isinstance(value, bool):
        raise ValueError("Expected a timestamp, not a boolean")
    if isinstance(value, (int, float)) and math.isfinite(value):
        return float(value)
    parsed = dt_util.parse_datetime(value) if isinstance(value, str) else None
    if parsed is None or parsed.tzinfo is None:
        raise ValueError("Expected an ISO timestamp including timezone")
    return parsed.timestamp()


EXPORT_LIMIT_BYTES = 25_000_000


def check_json(value, max_bytes=2_000_000):
    if len(json.dumps(value, allow_nan=False).encode()) > max_bytes:
        raise ValueError("Payload is too large")


def validate_costs(data):
    if not isinstance(data, dict) or not isinstance(data.get("profiles"), list) or not isinstance(data.get("sessions"), dict):
        raise ValueError("Expected profiles and session assignments")
    if not 0 <= len(data["profiles"]) <= 12:
        raise ValueError("Use at most 12 charging profiles")
    ids = set()
    def profile(p):
        if not isinstance(p, dict) or not isinstance(p.get("id"), str) or not 1 <= len(p["id"]) <= 100:
            raise ValueError("Invalid profile identity")
        if not isinstance(p.get("name", ""), str) or len(p.get("name", "")) > 100:
            raise ValueError("Profile name is too long")
        if p.get("source") not in SOURCES:
            raise ValueError("Unknown charger energy source")
        if p.get("source") != "battery" and not ENTITY.fullmatch(p.get("entity", "")):
            raise ValueError("Choose an energy or power sensor")
        if not isinstance(p.get("free"), bool):
            raise ValueError("Free must be true or false")
        if "default" in p and not isinstance(p["default"], bool):
            raise ValueError("Default must be true or false")
        n = p.get("efficiency")
        if isinstance(n, bool) or not isinstance(n, (int, float)) or not 1 <= n <= 100:
            raise ValueError("Efficiency must be between 1 and 100")
        for key in ("price",):
            value = p.get(key)
            if value is not None and (isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not 0 <= value <= 10000):
                raise ValueError("Invalid tariff")
    for p in data["profiles"]:
        profile(p)
        if p["id"] in ids:
            raise ValueError("Duplicate location identity")
        ids.add(p["id"])
    if sum(1 for p in data["profiles"] if p.get("default")) > 1:
        raise ValueError("Only one charging profile can be suggested for new charges")
    for key, record in data["sessions"].items():
        if not key.isdigit() or not 0 <= int(key) <= time.time() + 86400:
            raise ValueError("Invalid charging session timestamp")
        if not isinstance(record, dict):
            raise ValueError("Invalid session assignment")
        profile(record.get("profile"))
        for field in ("energy", "total", "capacity"):
            value = record.get(field)
            maximum = {"energy": 1000000, "total": 1000000000, "capacity": 500}[field]
            if value is not None and (isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not 0 <= value <= maximum):
                raise ValueError("Invalid receipt value")
        if record["profile"].get("free") and (record.get("total") or 0) > 0:
            raise ValueError("A free charge cannot have a nonzero total paid")
    check_json(data)
    return data


def validate_import_rows(rows):
    """Check every recovered session row before anything is written. Pure: no Home Assistant or database access."""
    for row in rows:
        if not isinstance(row, dict) or row.get("live") or row.get("gap"):
            raise ValueError("Only completed, continuous sessions can be archived")
        for key, maximum in (("s", (time.time()+60)*1000), ("e", (time.time()+60)*1000), ("from", 100), ("to", 100), ("kwh", 500), ("capacity", 500)):
            n = row.get(key)
            if type(n) not in (int, float) or not math.isfinite(n) or not 0 <= n <= maximum:
                raise ValueError("Invalid recovered session " + key)
        if row["e"] <= row["s"] or row["to"] <= row["from"]:
            raise ValueError("Invalid charging interval")
        hours = (row["e"] - row["s"]) / 3600000
        if hours > 7 * 24:
            raise ValueError("A charging session cannot last more than 7 days")
        if row["kwh"] > 400 * hours + 1:
            raise ValueError("Charged energy is not plausible for the session length")
        curve = row.get("curve", {})
        if not isinstance(curve, dict) or set(curve) - {"ac", "dc", "battery"}:
            raise ValueError("Invalid charging curve")
        for samples in curve.values():
            if not isinstance(samples, list) or len(samples) > 10000:
                raise ValueError("Charging curve is too large")
            last_time = None
            for point in samples:
                if not isinstance(point, list) or len(point) != 2 or type(point[0]) not in (int,float) or not math.isfinite(point[0]) or not row["s"]-86400000 <= point[0] <= row["e"]:
                    raise ValueError("Invalid charging curve timestamp")
                if last_time is not None and point[0] < last_time:
                    raise ValueError("Charging curve readings must be in time order")
                last_time = point[0]
                if point[1] is not None and (type(point[1]) not in (int,float) or not math.isfinite(point[1]) or not 0 <= point[1] <= 100000):
                    raise ValueError("Invalid charging curve reading")
        pricing = row.get("pricing", {})
        if not isinstance(pricing, dict):
            raise ValueError("Invalid recovered pricing")
        for key in ("energy", "cost"):
            n = pricing.get(key)
            if n is not None and (type(n) not in (int,float) or not math.isfinite(n) or not 0 <= n <= 1000000000):
                raise ValueError("Invalid recovered " + key)



async def _reload_vehicle_config(runtime):
    """Shared settings changed but the entity mapping did not: read the vehicle settings again without a full refresh."""
    try:
        runtime.config = (await runtime.hub.db("config", runtime.vehicle))["config"]
        runtime._summary_revision += 1
        if getattr(runtime, "phone", None) is not None:
            runtime.phone.configure()
    except Exception:
        _LOGGER.warning("Saved, but Companion could not reload the vehicle settings yet; they apply on the next update", exc_info=True)


async def _refresh_after_write(runtime):
    """The write is already committed; a failed refresh must not be reported to the user as a failed save."""
    try:
        await runtime.refresh()
    except Exception:
        _LOGGER.warning("Saved, but Companion could not reload the vehicle settings yet; they apply on the next update", exc_info=True)


def authorize(connection, runtime):
    # Every sensor the vehicle's data is built from must be readable, not only the battery sensor.
    anchor = getattr(runtime, "entities", {}).get("batt") or runtime.entry.options.get("battery_entity", runtime.entry.data["battery_entity"])
    states = getattr(getattr(runtime, "hass", None), "states", None)
    # Optional sensors that do not exist in Home Assistant are skipped, so they cannot lock a user out of the vehicle.
    # Trade-off: an optional sensor that is registered but has no state yet (for example, not loaded after a restart) is
    # also skipped, so its permission is not checked until the state exists. The anchor sensor is always checked.
    optional = {*getattr(runtime, "entities", {}).values(), *getattr(runtime, "live_entities", {}).values(),
                *getattr(runtime, "charger_entities", set())}
    optional = {e for e in optional if e and e != anchor and (states is None or states.get(e) is not None)}
    if not all(connection.user.permissions.check_entity(entity, POLICY_READ) for entity in {anchor, *optional}):
        raise PermissionError("You do not have access to this vehicle")


def _has_fuel(runtime):
    try:
        return bool(runtime.has_fuel())
    except Exception:  # noqa: BLE001 - a runtime still starting has no fuel answer yet
        return False


def _add_capability(result, runtime):
    """Put the one backend capability answer and the canonical setting constraints into a config response, so the
    card, the Control Center and the settings all read the same facts. Never persisted: a config write sends a patch."""
    if not isinstance(result, dict) or not isinstance(result.get("config"), dict):
        return
    try:
        result["config"]["capability"] = runtime.capability()
    except Exception:  # noqa: BLE001 - a runtime still starting has no capability answer yet
        result["config"]["capability"] = {"has_fuel": _has_fuel(runtime), "configured": "auto", "source": "unknown",
                                        "powertrain": "phev" if _has_fuel(runtime) else "ev", "entities": {},
                                        "registered": {}, "available": {},
                                        "auto_capacity_kwh": 18.4 if _has_fuel(runtime) else 68.8}
    result["config"]["capability"]["vehicle"] = getattr(runtime, "vehicle", "")  # which car position tracker is this car's
    result["config"]["constraints"] = SETTING_CONSTRAINTS
    result["config"]["charge_target_legacy"] = legacy_charge_target(result["config"].get("charge_target"))


def maintenance_card(runtime):
    """The Next Service result for the card, calculated here; None while maintenance is not loaded."""
    manager = getattr(runtime, "maintenance", None)
    try:
        return manager.card() if manager is not None else None
    except Exception:  # noqa: BLE001 - a maintenance problem must never stop the card from loading
        _LOGGER.exception("Maintenance summary failed")
        return None


async def refuel_prompt(runtime):
    """Detected refuellings still waiting for a cost, for the card strip; None for an electric car or with detection off."""
    enabled = getattr(runtime, "refuel_enabled", None)
    if not callable(enabled) or not enabled():
        return None
    pending = await runtime.hub.db("pending_refuels", runtime.vehicle)
    return pending if pending["count"] else None


async def refuel_request(hass, runtime, vehicle, op, data):
    """Petrol refuellings of a plug-in hybrid. Reads are open to every user of the vehicle; changes need an administrator
    (checked by the caller, like charging costs). An electric car has no refuellings and accepts no changes."""
    hub = hass.data[DOMAIN]
    if not _has_fuel(runtime):
        if op == "refuel_list":
            return {"rows": [], "summary": None, "total": None, "available": False}
        raise ValueError("Refuelling is only available for a plug-in hybrid")
    currency = getattr(getattr(hass, "config", None), "currency", None) or "EUR"  # the Home Assistant currency at saving time
    ident = data.get("id")
    if op in {"refuel_save", "refuel_remove"} and (not isinstance(ident, str) or not 1 <= len(ident) <= 80):
        raise ValueError("Choose a refuelling")
    if op == "refuel_list":
        end = timestamp(data.get("end_time"), time.time() + 86400)
        start = timestamp(data.get("start_time"), end - 400 * 86400)
        if end < start or end - start > 3700 * 86400:
            raise ValueError("Invalid refuelling period")
        odometer = getattr(runtime, "entities", {}).get("odo")
        def load(snap):
            rows = snap.refuels(vehicle, start, end)
            return {"rows": rows, "summary": _summary(rows, currency), "total": snap.refuel_summary(vehicle, 0, time.time() + 86400),
                    "pending": snap.pending_refuels(vehicle)["count"], "average": snap.fuel_average(vehicle, odometer, missing=missing)}
        missing, names = [], getattr(runtime, "names", None)
        if names is not None:
            await names.ready()
        result = await hub.read_db(load)
        if names is not None and result["average"] is None and missing:  # refuelled before the archive began: Home Assistant's own statistics
            from .odometer import values_at
            measured = await values_at(runtime, missing)
            if len(measured) == len(set(missing)):
                result["average"] = await hub.read_db(lambda snap: snap.fuel_average(vehicle, odometer, measured=measured))
        enabled = getattr(runtime, "refuel_enabled", None)
        result.update(available=True, detection=bool(callable(enabled) and enabled()), currency=currency)
        # the Per day amounts of the Energy sheet: added up here, never in the browser
        result["day_totals"] = refuel_day_totals(result.get("rows"), ha_zone(hass), currency)
        return result
    if op == "refuel_pending":
        # Kept as a supported read although no card calls it (R-18): refuel_list and config_get carry the same count,
        # and an outside script may use this small direct query.
        return await hub.db("pending_refuels", vehicle)
    if op == "refuel_save":
        changes = data.get("changes")
        if not isinstance(changes, dict) or not changes or set(changes) - {"litres", "total", "t"}:
            raise ValueError("Expected litres, total paid or a time")
        return {"row": await hub.db("save_refuel", vehicle, ident, changes, data.get("revision"), currency)}
    if op == "refuel_create":
        return await hub.db("create_refuel", vehicle, data.get("t"), data.get("litres"), data.get("total"), currency, data.get("force") is True)
    if op == "refuel_remove":
        if data.get("action") not in {"dismiss", "delete", "restore"}:
            raise ValueError("Unknown refuelling action")
        return {"row": await hub.db("remove_refuel", vehicle, ident, data["action"], data.get("revision"))}
    raise ValueError("Unknown Companion operation")


# The widest period one backend read serves: the same one year the canonical custom date range allows
# (MAX_DAYS in date_range.py). Two hours are added as slack: a range of 366 calendar days is not 366 * 86400
# seconds when it crosses a DST change (by an hour, or by two in a zone that shifts that far), while a 367th
# day is at least 367 * 86400 - 3600 seconds and so stays refused. The calendar layer refuses it first.
MAX_PERIOD_DAYS = 366
MAX_PERIOD_SLACK = 2 * 3600


async def expenses_request(hass, runtime, vehicle, data):
    """The recorded expenses of a period (electricity, fuel and the total, the daily amounts and the average prices), the one
    place these figures are computed; the cards only format and draw them. Reads are open to every user of the vehicle.
    The optional previous_start_time/previous_end_time give the same figures for the period to compare with (no daily list).
    With distance: true the total also carries the odometer distance and the cost per km."""
    hub = hass.data[DOMAIN]
    zone, currency = ha_zone(hass), getattr(getattr(hass, "config", None), "currency", None) or "EUR"
    has_fuel = _has_fuel(runtime)

    async def period(start, end, daily):
        if end < start or end - start > MAX_PERIOD_DAYS * 86400 + MAX_PERIOD_SLACK:
            raise ValueError("Choose a period of up to 366 days")
        dashboard = await runtime.charging_dashboard(start, end)
        rows = await hub.read_db(lambda snap: snap.refuels(vehicle, start, end)) if has_fuel else []
        distance = await runtime.odometer_distance(start, end) if daily and data.get("distance") is True else None
        out = expense_summary(dashboard["period"], dashboard["chart_rows"], rows, start * 1000, end * 1000, zone, currency, has_fuel, distance)
        if not daily:
            out.pop("days")
        return out
    end = timestamp(data.get("end_time"), time.time())
    start = timestamp(data.get("start_time"), end - 30 * 86400)
    result = await period(start, end, True)
    if "previous_start_time" in data or "previous_end_time" in data:
        prev_end = timestamp(data.get("previous_end_time"), start)
        result["previous"] = await period(timestamp(data.get("previous_start_time"), prev_end - (end - start)), prev_end, False)
    return result


async def trips_request(hass, runtime, user, op, data):
    """The trips of the car, worked out from the archived readings (trips.py). Reads are open to every user of the vehicle; a
    line on the map also needs read access to the car's tracker, and the position switch an administrator (checked by the
    caller). Times are epoch seconds, distances kilometres; None means the car did not report it."""
    manager = getattr(runtime, "trips", None)
    if manager is None:
        raise ValueError("Companion is still starting. Try again in a moment.")
    from .trips import day_totals, totals
    zone, available = ha_zone(hass), manager.available()
    if op == "trips_list":
        end = timestamp(data.get("end_time"), time.time())
        start = timestamp(data.get("start_time"), end - 7 * 86400)
        if end < start or end - start > MAX_PERIOD_DAYS * 86400 + MAX_PERIOD_SLACK:
            raise ValueError("Choose a period of up to 366 days")
        rows = await manager.period(start, end)
        known = available or bool(rows)
        return {"available": known, "has_fuel": _has_fuel(runtime), "start": start, "end": end, "rows": await manager.with_lines(rows, user),
                "totals": totals(rows) if known else {"trips": None, "km": None}, "day_totals": day_totals(rows, zone)}
    if op == "trips_get":
        trip = await manager.find(data.get("id"))
        if trip is None:
            raise ValueError("This trip was not found")
        line = await manager.line(trip, user)  # first: it also saves the last points of a trip that is still running
        return {"trip": (await manager.with_lines([trip], user))[0], "has_fuel": _has_fuel(runtime), "line": line}
    if op == "trips_today":
        found = await manager.today(zone)
        rows, last = found.pop("rows"), found["last"]
        known = available or last is not None
        found["last"] = (await manager.with_lines([last], user))[0] if last else None
        return {"available": known, "has_fuel": _has_fuel(runtime), **found, **(totals(rows) if known else {"trips": None, "km": None}),
                "running": bool(last and last["running"])}
    if op == "trips_positions_get":
        return await manager.positions.view(user.is_admin)
    if op == "trips_positions_set":
        await manager.positions.switch(data.get("on"))
        return await manager.positions.view(user.is_admin)
    if op == "trips_positions_delete":
        deleted = await manager.positions.delete()
        return {**await manager.positions.view(user.is_admin), "deleted": deleted}
    raise ValueError("Unknown Companion operation")


def _summary(rows, currency=""):
    from .refuel import summarise
    return summarise(rows, currency)


LAYOUT_ID = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
LAYOUT_WIDGETS = 40


def layout_order(order):
    """One responsive order: stable widget ids only, duplicates removed, bounded. The widget set itself belongs to the
    frontend, which ignores ids it no longer knows and adds widgets it has not seen before."""
    if not isinstance(order, list) or len(order) > LAYOUT_WIDGETS:
        raise ValueError("Invalid dashboard layout")
    names = []
    for name in order:
        if not isinstance(name, str) or not LAYOUT_ID.fullmatch(name):
            raise ValueError("Invalid dashboard layout")
        if name not in names:
            names.append(name)
    return names


def layout_value(value):
    """A saved dashboard layout: both responsive orders, each validated on its own."""
    if not isinstance(value, dict) or value.get("schema_version") != 1:
        raise ValueError("Invalid dashboard layout")
    out = {"schema_version": 1}
    for key in ("mobile_order", "desktop_order"):
        out[key] = layout_order(value.get(key))
    return out


@websocket_api.websocket_command({
    vol.Required("type"): DOMAIN + "/request",
    vol.Required("op"): str,
    vol.Optional("vehicle_id"): str,
    vol.Optional("view_id"): str,
    vol.Optional("data", default={}): dict,
})
@websocket_api.async_response
async def request(hass, connection, msg):
    hub = hass.data[DOMAIN]
    op, vehicle, data = msg["op"], msg.get("vehicle_id"), msg.get("data", {})
    try:
        check_json(data)
        if op == "list":
            result = []
            for item in await hub.read_db(lambda snap: snap.list_vehicles()):
                runtime = hub.vehicles.get(item["id"])
                if runtime:
                    try:
                        authorize(connection, runtime)
                        result.append(item)
                    except PermissionError:
                        pass
            connection.send_result(msg["id"], result)
            return
        if op in {"user_hint_get", "user_hint_dismiss"}:
            if data.get("hint", "start") != "start":
                raise ValueError("Unknown hint")
            user = str(connection.user.id)
            if op == "user_hint_dismiss":
                await hub.db("set_user_flag", user, "hint_start")
            connection.send_result(msg["id"], {"dismissed": bool(await hub.db("user_flag", user, "hint_start"))})
            return
        if op == "settings_get":
            # One read for a whole page: the profile and vehicle (when a vehicle is chosen) plus the integration settings.
            from .phone_text import language_choice
            profile = vehicle_settings = None
            if vehicle:
                runtime = hub.vehicles.get(vehicle)
                if runtime is None:
                    raise ValueError("Vehicle is not loaded")
                authorize(connection, runtime)
                def load(snap):
                    listed = next((item for item in snap.list_vehicles() if item["id"] == vehicle), None)
                    if listed is None:
                        raise ValueError("Vehicle is not loaded")
                    return snap.config(vehicle, msg.get("view_id")), listed
                profile, listed = await hub.read_db(load)  # one snapshot: the profile and the vehicle list agree
                profile["charge_prompt"] = await hub.db("charge_prompt", vehicle, str(connection.user.id))
                profile["refuel_prompt"] = await refuel_prompt(runtime)
                vehicle_settings = {"id": listed["id"], "name": listed["name"], "views": listed["views"],
                                    "config": {k: v for k, v in listed["config"].items() if not k.startswith("_") and k != "battery_entity"}}
            connection.send_result(msg["id"], {
                "profile": profile, "vehicle": vehicle_settings,
                "integration": {
                    "update_rate": hub.update_rate, "language": language_choice(hass),
                    # Everyone may read the card page settings; only an administrator may change them (card_panel op).
                    "card_panel": {"sidebar": hub.card_panel_in_sidebar, "url": "/" + CARD_PANEL_URL, **hub.card_panel_pin,
                                   "can_edit": bool(connection.user.is_admin)},
                    "can_edit": bool(connection.user.is_admin),
                },
            })
            return
        if op in {"notification_language_get", "notification_language_set"}:
            from .phone_text import language_choice
            if op == "notification_language_set":
                if not connection.user.is_admin:
                    raise PermissionError("Administrator access is required to change the notification language")
                await hub.set_language(data.get("language"))
            connection.send_result(msg["id"], {"language": language_choice(hass)})
            return
        if op in {"update_rate_get", "update_rate_set"}:
            if op == "update_rate_set":
                if not connection.user.is_admin:
                    raise PermissionError("Administrator access is required to change the data update rate")
                await hub.set_update_rate(data.get("seconds"))
            connection.send_result(msg["id"], {"seconds": hub.update_rate})
            return
        if op == "date_range":
            # One canonical custom period: two local calendar days in the Home Assistant zone, both inclusive. Every
            # consumer (energy history, costs, expenses, sessions) queries the window this op returns, so the same
            # selection gives the same result everywhere. No vehicle is needed: the answer depends on the zone only.
            from .date_range import RangeError, resolve as resolve_range
            try:
                result = resolve_range(data.get("from"), data.get("to"), hass.config.time_zone)
            except RangeError as err:
                raise ValueError(str(err)) from None
            connection.send_result(msg["id"], result)
            return
        runtime = hub.vehicles.get(vehicle)
        if runtime is None:
            raise ValueError("Vehicle is not loaded")
        authorize(connection, runtime)
        if op in {"layout_get", "layout_set"}:
            # Personal dashboard arrangement: owned by the authenticated user (never a user id in the request), readable and
            # writable by every user of the vehicle, and it grants no vehicle permission.
            user = str(connection.user.id)
            if op == "layout_get":
                connection.send_result(msg["id"], {"layout": await hub.db("user_layout", vehicle, user)})
            elif data.get("category") in ("mobile", "desktop"):
                # One responsive order per save, merged into the stored layout by the database: a session that still holds
                # an older copy of the other order can never overwrite an order saved after it.
                saved = await hub.db("merge_user_layout", vehicle, user, data["category"], layout_order(data.get("order")))
                connection.send_result(msg["id"], {"layout": saved})
            else:
                saved = layout_value(data.get("value"))
                await hub.db("set_user_layout", vehicle, user, saved)
                connection.send_result(msg["id"], {"layout": saved})
            return
        if op in {"config_patch", "view", "costs_set", "costs_reprice", "backup", "charge_profile_assign", "sessions_import",
                  "session_delete", "session_restore", "sessions_deleted", "session_mode", "curve_exclude",
                  "refuel_save", "refuel_create", "refuel_remove", "trips_positions_set", "trips_positions_delete",
                  "valet_settings"} and not connection.user.is_admin:
            raise PermissionError("Administrator access is required to change shared Companion data")
        if op == "notifications_unread":
            # Every user of the vehicle reads only their own unread count. Templates, devices and activity
            # history stay administrator-only in the block below.
            engine = getattr(runtime, "notifications", None)
            if engine is None:
                raise ValueError("Companion is still starting. Try again in a moment.")
            connection.send_result(msg["id"], await engine.unread(str(connection.user.id), data.get("mark") is True))
            return
        if op.startswith("notifications_"):
            if not connection.user.is_admin:
                raise PermissionError("Administrator access is required for notification templates and devices")
            from .notifications import validate
            engine = getattr(runtime, "notifications", None)
            if engine is None:  # the vehicle is still starting: the card asks again on its next refresh
                raise ValueError("Companion is still starting. Try again in a moment.")
            if op == "notifications_get":
                from .live_charging import supported
                activity = engine.history_page()
                result = {"value": engine.config, "history": activity["rows"], "activity": activity, "state": engine.state, "recipients": engine.recipients(),
                          "live_supported": supported(), "live_test_active": bool(engine.live.state.get("test_devices")),
                          "live_status_test_active": {kind: bool(engine.live_status.state.get(kind, {}).get("test_devices")) for kind in ("climate", "open")}}
            elif op == "notifications_history":
                result = engine.history_page(data.get("limit", 5), data.get("before"))
            elif op == "notifications_history_delete":
                if data.get("all") is True and "id" not in data:
                    await engine.delete_history()
                elif set(data) == {"id"} and isinstance(data["id"], str):
                    await engine.delete_history(data["id"])
                else:
                    raise ValueError("Choose an activity entry or delete all")
                result = engine.history_page()
            elif op == "notifications_set":
                merged = await engine.save(data.get("value"), data.get("expected"))
                result = {"value": engine.config, "merged": merged}
            elif op in {"notifications_live_test", "notifications_live_stop_test"}:
                result = await engine.live.test(data.get("value", {}), stop=op == "notifications_live_stop_test")
            elif op in {"notifications_live_status_test", "notifications_live_status_stop_test"}:
                if not isinstance(data.get("kind"), str):
                    raise ValueError("Choose a live notification")
                result = await engine.live_status.test(data["kind"], data.get("value", {}), stop=op == "notifications_live_status_stop_test")
            elif op == "notifications_explain":
                if set(data) != {"rule_id"} or not isinstance(data["rule_id"], str):
                    raise ValueError("Choose an alert")
                result = await engine.explain(data["rule_id"])
            elif op in {"notifications_preview", "notifications_test"}:
                rule = validate({"enabled": False, "rules": [data.get("rule")]})["rules"][0]
                if op == "notifications_test" and not rule["devices"]:
                    raise ValueError("Choose a test device")
                samples = data.get("samples", {})
                if not isinstance(samples, dict) or len(samples) > 8 or any(not isinstance(k, str) or not isinstance(v, str) or len(v) > 200 for k, v in samples.items()):
                    raise ValueError("Invalid example values")
                result = await (engine.test(rule, samples) if op == "notifications_test" else engine.preview(rule, samples=samples))
            else:
                raise ValueError("Unknown notification operation")
        elif op.startswith("precondition_"):
            ctl = getattr(runtime, "preconditioning", None)
            if ctl is None:
                raise ValueError("Companion is still starting. Try again in a moment.")
            if op == "precondition_get":
                result = ctl.snapshot()
            elif op in ("precondition_start", "precondition_stop", "precondition_refresh", "precondition_comfort") and not connection.user.permissions.check_entity(ctl.entity("climate.cabin_climate"), POLICY_CONTROL):
                raise PermissionError("You do not have permission to control this vehicle's climate")
            elif op == "precondition_refresh":
                result = await ctl.refresh_now(user=connection.user)
            elif op == "precondition_start":
                result = await ctl.request_start(data.get("temperature"), data.get("duration"), source="manual", comfort=data.get("comfort"),
                                                 user=connection.user, context=connection.context(msg))
            elif op == "precondition_comfort":
                result = await ctl.set_comfort(data.get("area"), data.get("kind"), data.get("value"), user=connection.user, context=connection.context(msg))
            elif op == "precondition_stop":
                result = await ctl.request_stop(source="manual", user=connection.user, context=connection.context(msg))
            elif op == "precondition_test":
                if not connection.user.is_admin:
                    raise PermissionError("Administrator access is required to send a test notification")
                result = await ctl.test_notification()
            elif op == "precondition_clear_history":
                if not connection.user.is_admin:
                    raise PermissionError("Administrator access is required to clear the session history")
                result = await ctl.clear_history()
            elif op == "precondition_set":
                if not connection.user.is_admin:
                    raise PermissionError("Administrator access is required to change preconditioning settings")
                result = await ctl.save(data.get("value", {}))
            else:
                raise ValueError("Unknown preconditioning operation")
            if connection.user.is_admin and getattr(runtime, "notifications", None) is not None:
                # every answer carries the phone list, so the page never loses it after a save or command
                result["recipients"] = [{"svc": r["svc"], "name": r["name"]} for r in runtime.notifications.recipients()]
        elif op.startswith("charger_limit_"):
            ctl = getattr(runtime, "charger_limit", None)
            if ctl is None:
                raise ValueError("Companion is still starting. Try again in a moment.")
            if op == "charger_limit_get":
                result = ctl.snapshot()
                if connection.user.is_admin:
                    result["devices"] = ctl.devices()
                    result.update(ctl.choices())
                    if ctl.config["device_id"]:
                        result["entities"] = ctl.entities_of(ctl.config["device_id"])
            elif not connection.user.is_admin:
                raise PermissionError("Administrator access is required to change the charger limit")
            elif op == "charger_limit_set":
                result = await ctl.save(data.get("value", {}))
                result["devices"] = ctl.devices()
                result.update(ctl.choices())
                if ctl.config["device_id"]:
                    result["entities"] = ctl.entities_of(ctl.config["device_id"])
            elif op == "charger_limit_resume":
                result = await ctl.resume()
            elif op == "charger_limit_test":
                result = ctl.start_test()
            else:
                raise ValueError("Unknown charger limit operation")
        elif op == "health_get":
            from .health import build_health
            result = await build_health(runtime)
            result["can_dismiss"] = bool(connection.user.is_admin)
        elif op == "health_dismiss":
            # Hides one past event (a dismiss_key row) until a new one happens. Nothing else changes; no vehicle command.
            from .health import build_health
            if not connection.user.is_admin:
                raise PermissionError("Administrator access is required to dismiss a health alert")
            ident, key = data.get("id"), data.get("key")
            if not isinstance(ident, str) or not isinstance(key, str) or not key or len(ident) > 80 or len(key) > 500:
                raise ValueError("Choose a health alert")
            current = await build_health(runtime)
            if not any(c["id"] == ident and c.get("dismiss_key") == key and (c["status"] != "ok" or (c.get("attention") and not c.get("dismissed"))) for c in current["checks"]):
                raise ValueError("This alert has changed. Check the list again.")
            await hub.db("dismiss_health", vehicle, ident, key)
            result = await build_health(runtime)
            result["can_dismiss"] = True
        elif op == "car_log_get":
            from .car_log import view as car_log_view
            result = await car_log_view(runtime, data)
        elif op == "plan_debug_get":
            from .plan_health import debug_view, plan_access
            result = debug_view(runtime)
            result["access"] = plan_access(runtime, connection.user)
        elif op == "plan_read":
            # An opened plan window: the same view, after the car's plan list was read. Reading only, so whoever may see the vehicle may ask.
            from .plan_health import plan_access, read_view
            result = await read_view(runtime)
            result["access"] = plan_access(runtime, connection.user)
        elif op == "plan_access":
            from .plan_health import plan_access
            result = plan_access(runtime, connection.user)
        elif op == "plan_set":
            # The same authorization for the vehicle card and the Control Center: entity control permission, checked here.
            from .plan_health import set_plan
            departure = getattr(runtime, "departure", None)
            save = lambda: set_plan(hass, runtime, connection.user, data, connection.context(msg))  # noqa: E731
            result = await (save() if departure is None else departure.person_plan(save))  # a plan a person saves always stays
        elif op.startswith("departure_"):
            from .departure import request as departure_request
            result = await departure_request(runtime, op, data, connection.user, connection.context(msg))
        elif op.startswith("valet_"):
            from .valet import request as valet_request
            result = await valet_request(runtime, op, data, connection.user, connection.context(msg))
        elif op == "config_get":
            result = await hub.read_db(lambda snap: snap.config(vehicle, msg.get("view_id")))
            _add_capability(result, runtime)
            result["charge_prompt"] = await hub.db("charge_prompt", vehicle, str(connection.user.id))
            result["refuel_prompt"] = await refuel_prompt(runtime)
            result["maintenance"] = maintenance_card(runtime)
        elif op.startswith("maintenance_"):
            from .maintenance import request as maintenance_request
            result = await maintenance_request(runtime, hass, op, data, bool(connection.user.is_admin))
        elif op.startswith("refuel_"):
            result = await refuel_request(hass, runtime, vehicle, op, data)
        elif op.startswith("trips_"):
            result = await trips_request(hass, runtime, connection.user, op, data)
        elif op == "charge_prompt_dismiss":
            session = data.get("session_id")
            if not isinstance(session, str):
                raise ValueError("Expected a charging session ID")
            await hub.db("dismiss_charge_prompt", vehicle, str(connection.user.id), session)
            result = {}
        elif op == "charge_profile_assign":
            session, profile = data.get("session_id"), data.get("profile_id")
            if not isinstance(session, str) or not isinstance(profile, str):
                raise ValueError("Expected charging session and profile IDs")
            await hub.db("assign_charge_profile", vehicle, session, profile)
            await _refresh_after_write(runtime)
            result = {}
        elif op == "config_patch":
            patch = data.get("patch", {})
            if not isinstance(patch, dict) or set(patch) - hub.setting_keys:
                raise ValueError("Unknown card setting")
            for k in ("battery_kwh",):
                if k in patch and (isinstance(patch[k], bool) or not isinstance(patch[k], (int, float)) or not 0 <= patch[k] <= 500):
                    raise ValueError("Invalid capacity")
            for key, (low, high) in {**RANGES, **CARD_RANGES}.items():
                if key in patch and (isinstance(patch[key], bool) or not isinstance(patch[key], (int, float)) or not low <= patch[key] <= high):
                    raise ValueError("%s must be between %s and %s" % (key.replace("_", " "), low, high))
            if "charge_target" in patch and not valid_charge_target(patch["charge_target"]):
                raise ValueError("The charge target must be 0 (off), or %d to %d: steps of %d up to %d, then steps of %d" % (
                    CHARGE_TARGET_MIN, CHARGE_TARGET_MAX, CHARGE_TARGET_STEP, CHARGE_TARGET_FINE_FROM, CHARGE_TARGET_FINE_STEP))
            for key, domains in (("phone_car_sensor", ("sensor.", "binary_sensor.")), ("phone_tracker", ("device_tracker.",))):
                if key in patch and patch[key] != "" and not (isinstance(patch[key], str) and ENTITY.fullmatch(patch[key]) and patch[key].startswith(domains)):
                    raise ValueError("Invalid entity mapping")
            if "phone_car_value" in patch and not (isinstance(patch["phone_car_value"], str) and len(patch["phone_car_value"]) <= 100):
                raise ValueError("Invalid entity mapping")
            if "refuel_detection" in patch and not isinstance(patch["refuel_detection"], bool):
                raise ValueError("Refuelling detection must be on or off")
            if "refuel_source" in patch and patch["refuel_source"] not in ("level", "volume"):
                raise ValueError("Choose the fuel level or the fuel volume")
            for key in patch:
                if key.startswith("notify_") and key.endswith("_level") and patch[key] not in ("red", "orange", "yellow", "green"):
                    raise ValueError("Choose red, orange, yellow or green")
            for key, label in (("card_padding", "Card margins"), ("popup_padding", "Popup margins")):
                if key in patch and patch[key] not in ("none", "half", "normal"):
                    raise ValueError("%s must be none, half or normal" % label)
            expected_revision = data.get("expected_revision")
            if not isinstance(expected_revision, list) or len(expected_revision) != 2 or any(isinstance(n, bool) or not isinstance(n, int) for n in expected_revision):
                raise ValueError("Settings revision missing. Reload before saving.")
            # "cockpit" is no longer offered; a page or backup from before 2.1.4 may still send it, and the card shows the profile layout
            if "companion_design" in patch and patch["companion_design"] not in ("", "mobile", "tablet", "energy", "minimal", "cockpit", "ultra"):
                raise ValueError("Invalid card design")
            if "companion_width" in patch:
                width = patch["companion_width"]
                if isinstance(width, bool) or not isinstance(width, (int, float)) or not (width == 0 or 280 <= width <= 1600):
                    raise ValueError("Card width must be 0 (automatic) or 280–1600 pixels")
            if "prefix" in patch and not re.fullmatch("[a-z0-9_]+", patch["prefix"]):
                raise ValueError("Invalid entity prefix")
            if "entities" in patch and (not isinstance(patch["entities"], dict) or any(not ENTITY.fullmatch(v) for v in patch["entities"].values())):
                raise ValueError("Invalid entity mapping")
            result = await hub.db("patch_config", vehicle, msg.get("view_id"), patch, expected_revision)
            _add_capability(result, runtime)
            shared = set(patch) & SHARED_KEYS
            if shared & {"prefix", "entities"}:
                await _refresh_after_write(runtime)  # the entity mapping may have changed: rebuild it
            elif shared:
                await _reload_vehicle_config(runtime)  # shared settings only: read them again, no registry scan
                limiter = getattr(runtime, "charger_limit", None)
                if "charge_target" in shared and limiter is not None:
                    limiter._spawn(limiter.evaluate())  # the new target counts now, not at the next 15 s check
                if shared & {"refuel_detection", "refuel_source"} and hasattr(runtime, "_start_refuel_recovery"):
                    runtime._start_refuel_recovery()  # turned on later: look back once, like at startup
            # a profile's own look settings never reach the runtime, so nothing to reload
        elif op == "view":
            name = str(data.get("name", ""))[:100].strip()
            result = await hub.db("view", vehicle, data.get("action"), msg.get("view_id"), name, data.get("source"))
        elif op == "costs_get" and data.get("efficiency") is True:  # only what the receipts show, for the open profile editor
            result = {"efficiency": await hub.read_db(lambda store: efficiency_suggestions(
                store.get(vehicle, "costs", {}), store.sessions(vehicle)))}
        elif op == "costs_get":
            result = {"value": await hub.db("get", vehicle, "costs", {})}
        elif op == "costs_set":
            if "changes" in data:
                changes = data["changes"]
                if not isinstance(changes, dict) or not changes or set(changes)-{"profiles", "sessions"}:
                    raise ValueError("Expected changed charging profiles or receipts")
                validate_costs({"profiles": changes.get("profiles", DEFAULT_PROFILES),
                                "sessions": changes.get("sessions", {})})
                await hub.db("patch_costs", vehicle, changes, data.get("expected_changes"), validate_costs)
            else:
                value = validate_costs(data.get("value"))
                await hub.db("save_costs", vehicle, value, data.get("expected"))
            await _refresh_after_write(runtime)
            result = {}
        elif op == "costs_reprice":
            profile_id, since = data.get("profile_id"), data.get("since")
            if not isinstance(profile_id, str) or not 1 <= len(profile_id) <= 100:
                raise ValueError("Choose a charging profile")
            if type(since) not in (int, float) or not math.isfinite(since) or not 0 <= since <= (time.time() + 86400) * 1000:
                raise ValueError("Choose a start date")
            if not isinstance(data.get("expected_profile"), dict):
                raise ValueError("Reload charging settings before saving")
            result = {"updated": await hub.db("reprice_sessions", vehicle, profile_id, since, data["expected_profile"])}
            if result["updated"]:
                await _refresh_after_write(runtime)
        elif op == "history":
            ids = data.get("entity_ids", [])
            if not isinstance(ids, list) or len(ids) > 100 or any(not isinstance(e, str) or not ENTITY.fullmatch(e) for e in ids):
                raise ValueError("Invalid history entity list")
            ids = [e for e in ids if connection.user.permissions.check_entity(e, POLICY_READ)]
            end = timestamp(data.get("end_time"), time.time())
            start = timestamp(data.get("start_time"), end - 31*86400)
            if end < start:
                raise ValueError("Invalid history period")
            if end - start > 366*86400:
                raise ValueError("Request at most 366 days of readings per query")
            # One read snapshot on its own connection: a long history read never holds the archive write lock.
            mapped, names = getattr(runtime, "entities", {}), getattr(runtime, "names", None)
            if names is not None and mapped.get("odo") in ids:
                await names.ready()
            shown = {e: hass.states.get(e) for e in ids if e == mapped.get("odo") or e == mapped.get("fuel_range")}
            units = {e: state.attributes.get("unit_of_measurement") for e, state in shown.items() if state}
            paired = (mapped["odo"], mapped["batt"]) if {mapped.get("odo"), mapped.get("batt")} <= set(ids) else None
            result = await hub.read_history(lambda snap: snap.history(vehicle, ids, start, end, units=units, paired=paired))
        elif op == "sessions_import":
            rows = data.get("rows")
            if not isinstance(rows, list) or len(rows) > 500:
                raise ValueError("Import up to 500 completed sessions at a time")
            await hass.async_add_executor_job(validate_import_rows, rows)  # a 500-row check must not block the event loop
            mapping = getattr(runtime, "entities", {})
            result = {"imported": await hub.db("import_sessions", vehicle, rows,
                                               {key: mapping.get(role) for key, role in (("ac","ac"),("dc","dc"),("battery","batt"))})}
            if data.get("sync_complete") is True:
                await hub.db("put", vehicle, "recorder_sessions_synced", time.time())
                if data.get("curve_version") == 1:
                    await hub.db("put", vehicle, "recorder_curves_synced", 1)
            runtime._summary_revision += 1
        elif op == "session_curve":
            if not isinstance(data.get("session_id"), str):
                raise ValueError("Choose a charging session")
            result = await hub.db("session_curve", vehicle, data["session_id"],
                                  {key: runtime.entities.get(role) for key, role in (("ac","ac"),("dc","dc"),("battery","batt"))})
        elif op in {"session_delete", "session_restore", "session_mode"}:
            if not isinstance(data.get("session_id"), str):
                raise ValueError("Choose a charging session")
            if op == "session_delete":
                await hub.db("delete_session", vehicle, data["session_id"])
                result = {}
            elif op == "session_restore":
                await hub.db("restore_session", vehicle, data["session_id"])
                result = {}
            else:
                if not isinstance(data.get("dc"), bool):
                    raise ValueError("Choose AC or DC")
                result = await hub.db("set_session_mode", vehicle, data["session_id"], data["dc"])
            await _refresh_after_write(runtime)
        elif op == "sessions_deleted":
            result = {"rows": await hub.db("deleted_sessions", vehicle), "undo_days": UNDO_DAYS}
        elif op == "curve_exclude":
            start, end = data.get("start"), data.get("end")
            if any(type(n) not in (int, float) or not math.isfinite(n) for n in (start, end)) or end <= start or end - start > 7 * 86400000:
                raise ValueError("Choose a time range inside the charge")
            if start > (time.time() + 60) * 1000:
                raise ValueError("Choose a time range inside the charge")
            entities = [runtime.entities.get(role) for role in ("ac", "dc")]
            await hub.db("exclude_readings", vehicle, entities, start / 1000, end / 1000)
            await _refresh_after_write(runtime)
            result = {}
        elif op == "sessions_page":
            before, limit = data.get("before"), data.get("limit", 5)
            sort = data.get("sort", "newest")
            if sort not in {"newest", "oldest", "highest", "lowest"}:
                raise ValueError("Invalid session sort order")
            location = data.get("location", "")
            if not isinstance(location, str) or len(location) > 100:
                raise ValueError("Invalid location filter")
            if before is not None:
                def valid_number(value):
                    return type(value) in (int,float) and math.isfinite(value) and value >= 0
                if sort in {"highest", "lowest"}:
                    if not isinstance(before, dict) or set(before) != {"start", "cost"} or not valid_number(before["start"]) or (before["cost"] is not None and not valid_number(before["cost"])):
                        raise ValueError("Invalid cost cursor")
                elif not valid_number(before):
                    raise ValueError("Invalid session cursor")
            if type(limit) is not int or not 1 <= limit <= 25:
                raise ValueError("Request 1–25 sessions per page")
            result = await runtime.session_page(before, limit, location, sort)
            result["sort"] = sort
            result["recorder_synced"] = await hub.db("get", vehicle, "recorder_sessions_synced", 0)
            result["curves_synced"] = await hub.db("get", vehicle, "recorder_curves_synced", 0)
        elif op == "charging_dashboard":
            if "start_time" in data or "end_time" in data:
                start, end = timestamp(data.get("start_time"), 0), timestamp(data.get("end_time"), time.time())
                if end < start or end-start > MAX_PERIOD_DAYS*86400+MAX_PERIOD_SLACK:
                    raise ValueError("Choose a period of up to 366 days")
                result = await runtime.charging_dashboard(start, end)
            else:
                result = await runtime.charging_dashboard()
        elif op == "expenses_get":
            result = await expenses_request(hass, runtime, vehicle, data)
        elif op == "sessions":
            start, end = timestamp(data.get("start_time"), 0), timestamp(data.get("end_time"), time.time())
            result = await runtime.priced_sessions(start, end)
            if data.get("day_totals") is True:  # the Energy sheet's Per day charging cost, added up here, never in the browser
                result = {"rows": result, "day_totals": charge_day_totals(result, ha_zone(hass))}
        elif op == "export":
            result = await hub.db("export", vehicle)
            if not connection.user.is_admin:
                result.pop("notifications", None)
                result.pop("notification_history", None)
            # Measure the JSON that will be sent; the browser cannot take an unbounded response.
            if len(json.dumps(result, allow_nan=False).encode()) > EXPORT_LIMIT_BYTES:
                raise ValueError("This export is too large for the browser. Use Database backup, which saves a complete file.")
        elif op == "summary":
            result = await hub.read_db(lambda snap: snap.summary(vehicle))
        elif op == "backup":
            target = hass.config.path(".storage", "deepal_companion.backup.sqlite")
            await hub.db("backup", target)
            result = {"file": ".storage/deepal_companion.backup.sqlite"}
        else:
            raise ValueError("Unknown Companion operation")
        connection.send_result(msg["id"], result)
        if op in {"config_patch", "view", "costs_set", "costs_reprice", "charge_prompt_dismiss", "charge_profile_assign",
                  "session_delete", "session_restore", "session_mode", "curve_exclude",
                  "refuel_save", "refuel_create", "refuel_remove", "trips_positions_set", "trips_positions_delete",
                  "departure_prepare", "departure_cancel", "departure_restore",
                  "valet_start", "valet_end", "valet_settings"}:
            hub.changed(vehicle)
    except PermissionError as err:
        connection.send_error(msg["id"], "unauthorized", str(err))
    except KeyError as err:
        connection.send_error(msg["id"], "invalid_format", "Missing value: " + str(err.args[0] if err.args else "unknown"))
    except (ValueError, TypeError) as err:
        connection.send_error(msg["id"], "invalid_format", str(err))
    except Exception:  # storage or other unexpected failure: log it, answer with a fixed message that carries no data
        _LOGGER.exception("Companion request %s failed", op)
        connection.send_error(msg["id"], "unknown_error", "The request could not be completed")


@websocket_api.websocket_command({vol.Required("type"): DOMAIN + "/subscribe"})
@callback
def subscribe(hass, connection, msg):
    @callback
    def changed(vehicle):
        runtime = hass.data[DOMAIN].vehicles.get(vehicle)
        if runtime:
            try:
                authorize(connection, runtime)
                connection.send_event(msg["id"], {"vehicle_id": vehicle, "revision": getattr(runtime, "signal_revision", 0)})
            except PermissionError:
                pass
    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL, changed)
    connection.send_result(msg["id"])


@websocket_api.websocket_command({
    vol.Required("type"): DOMAIN + "/card_panel", vol.Optional("sidebar"): bool,
    vol.Optional("vehicle_id"): vol.All(str, vol.Length(max=64)), vol.Optional("view_id"): vol.All(str, vol.Length(max=64)),
    vol.Optional("design"): vol.In(("", "mobile", "tablet", "energy", "minimal", "cockpit", "ultra")),
})
@websocket_api.async_response
async def card_panel(hass, connection, msg):
    """Read or change the card-only page: sidebar entry and the fixed profile and design (changing needs an admin)."""
    hub = hass.data[DOMAIN]
    changing = any(k in msg for k in ("sidebar", "vehicle_id", "view_id", "design"))
    if changing and not connection.user.is_admin:
        connection.send_error(msg["id"], "unauthorized", "Only an administrator can change this")
        return
    if "sidebar" in msg:
        await hub.set_card_panel(msg["sidebar"])
    pin = {k: msg[k] for k in ("vehicle_id", "view_id", "design") if k in msg}
    if "view_id" in pin and not pin["view_id"]:
        pin["vehicle_id"] = ""
    if pin:
        await hub.set_card_panel_pin(pin)
    connection.send_result(msg["id"], {"sidebar": hub.card_panel_in_sidebar, "url": "/" + CARD_PANEL_URL, **hub.card_panel_pin})


@websocket_api.websocket_command({vol.Required("type"): DOMAIN + "/subscribe_plan"})
@callback
def subscribe_plan(hass, connection, msg):
    """Push a message whenever a vehicle's charge plan or its plan activity changes."""
    @callback
    def changed(vehicle):
        runtime = hass.data[DOMAIN].vehicles.get(vehicle)
        if runtime:
            try:
                authorize(connection, runtime)
                connection.send_event(msg["id"], {"vehicle_id": vehicle})
            except PermissionError:
                pass
    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, PLAN_SIGNAL, changed)
    connection.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): DOMAIN + "/subscribe_car_log"})
@callback
def subscribe_car_log(hass, connection, msg):
    """Push a message whenever a vehicle's car log changes."""
    @callback
    def changed(vehicle):
        runtime = hass.data[DOMAIN].vehicles.get(vehicle)
        if runtime:
            try:
                authorize(connection, runtime)
                connection.send_event(msg["id"], {"vehicle_id": vehicle})
            except PermissionError:
                pass
    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, CAR_LOG_SIGNAL, changed)
    connection.send_result(msg["id"])


def register(hass):
    websocket_api.async_register_command(hass, request)
    websocket_api.async_register_command(hass, card_panel)
    websocket_api.async_register_command(hass, subscribe)
    websocket_api.async_register_command(hass, subscribe_plan)
    websocket_api.async_register_command(hass, subscribe_car_log)

"""Deterministic fixed-tariff accounting; receipts take precedence over estimates."""
from __future__ import annotations

from datetime import datetime, timezone
import math

from .charging import number


# The units the integration converts by itself, as charger_limit.py lists them. An exact spelling wins, so "MW" is
# megawatt and "mW" milliwatt; other spellings are matched lower case. A unit that is not listed is never guessed.
POWER_UNITS = {"mw": .000001, "MW": 1000.0, "w": .001, "kw": 1.0}  # -> kW
ENERGY_UNITS = {"wh": .001, "kwh": 1.0, "mwh": .000001, "MWh": 1000.0}  # -> kWh; an exact spelling wins, so "MWh" is megawatt-hour and "mWh" milliwatt-hour


def unit_factor(unit, power):
    """The multiplier that turns a reading into kW (power) or kWh (energy); None for a unit that is not listed."""
    units = POWER_UNITS if power else ENERGY_UNITS
    text = str(unit or "").strip()
    return units.get(text, units.get(text.lower()))


def nonnegative(value):
    if value in (None, ""):
        return None
    n = number(value)
    return n if n is not None and n >= 0 else None


def calculate(session, record=None, readings=None, unit=""):
    if not record:
        return {"energy": None, "cost": None, "source": "unassigned", "estimated": True}
    profile = record["profile"]
    energy = nonnegative(record.get("energy"))
    source, estimated = "receipt", False
    kind = profile.get("source", "battery")
    if energy is None and kind != "battery":
        power = kind == "power"
        factor = unit_factor(unit, power)
        rows = [(t, n) for t, v in (readings or []) if (n := nonnegative(v)) is not None and t <= session["e"]]
        before = [r for r in rows if r[0] <= session["s"]]
        if factor is not None and before and session["s"] - before[-1][0] <= 20 * 60e3:
            previous, value, valid = before[-1], 0.0, True
            for row in (r for r in rows if r[0] > session["s"]):
                if row[0] - previous[0] > 20 * 60e3:
                    valid = False
                    break
                if power:
                    value += previous[1] * (row[0] - max(session["s"], previous[0])) / 36e5
                elif row[1] >= previous[1]:
                    value += row[1] - previous[1]
                else:
                    valid = False
                    break
                previous = row
            valid = valid and session["e"] - previous[0] <= 20 * 60e3
            if valid and power:
                value += previous[1] * (session["e"] - max(session["s"], previous[0])) / 36e5
            measured = nonnegative(value * factor)
            if valid and measured is not None and 0 < measured <= 1000000:
                energy, source, estimated = measured, "power" if power else "meter", power
    if energy is None:
        efficiency = number(profile.get("efficiency"))
        stored = session.get("kwh")
        if record.get("capacity") and session.get("to") is not None and session.get("from") is not None:
            stored = max(0, session["to"] - session["from"]) * record["capacity"] / 100
        energy = stored / (efficiency / 100) if stored and efficiency and 0 < efficiency <= 100 else None
        source, estimated = ("battery" if kind == "battery" else "fallback"), True
    total, price = nonnegative(record.get("total")), nonnegative(profile.get("price"))
    cost = total if total is not None else 0 if profile.get("free") else nonnegative(energy * price) if energy is not None and price is not None else None
    return {"energy": energy, "cost": cost, "source": source, "estimated": estimated,
            "cost_estimated": total is None and not profile.get("free") and estimated,
            "free": bool(profile.get("free")) and total is None}


def local_day(ms, zone):
    """The Home Assistant calendar day (YYYY-MM-DD) of a time in milliseconds; None for a missing or invalid time."""
    if type(ms) not in (int, float) or not math.isfinite(ms):
        return None
    try:
        return datetime.fromtimestamp(ms / 1000, timezone.utc).astimezone(zone or timezone.utc).date().isoformat()
    except (OverflowError, OSError, ValueError):
        return None


def charge_day_totals(rows, zone):
    """Charging cost per Home Assistant calendar day, from the backend pricing of each session (by its start).
    cost sums only the priced sessions; sessions/priced let the card mark a day with unpriced charges. Nothing is
    guessed: a day without any priced session has cost None."""
    days = {}
    for row in rows or []:
        key = local_day(row.get("s"), zone)
        if key is None:
            continue
        day = days.setdefault(key, {"cost": None, "sessions": 0, "priced": 0, "free": True, "estimated": False})
        day["sessions"] += 1
        pricing = row.get("pricing") if isinstance(row.get("pricing"), dict) else {}
        cost = pricing.get("cost")
        if type(cost) not in (int, float) or not math.isfinite(cost):
            continue
        day["priced"] += 1
        day["cost"] = (day["cost"] or 0) + cost
        day["free"] = day["free"] and pricing.get("free") is True
        day["estimated"] = day["estimated"] or bool(pricing.get("cost_estimated"))
    for day in days.values():
        if day["cost"] is None:
            day["free"] = False
        else:
            day["cost"] = round(day["cost"], 4)
    return days


def refuel_day_totals(rows, zone, currency=""):
    """Amount paid for petrol per Home Assistant calendar day, keyed YYYY-MM-DD, with its currency. A day is left out
    when one of its refuellings has no total or the refuellings were paid in different currencies (never a partial sum)."""
    days, broken = {}, set()
    for row in rows or []:
        litres = row.get("litres")
        if type(litres) not in (int, float) or not litres > 0:
            continue
        key = local_day(row.get("t"), zone)
        if key is None or key in broken:
            continue
        total, cur = row.get("total"), row.get("currency") or currency or ""
        day = days.get(key)
        if type(total) not in (int, float) or not math.isfinite(total) or (day is not None and day["currency"] != cur):
            broken.add(key)
            days.pop(key, None)
            continue
        if day is None:
            days[key] = {"total": total, "currency": cur}
        else:
            day["total"] += total
    return {key: {"total": round(day["total"], 4), "currency": day["currency"]} for key, day in days.items()}

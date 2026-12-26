"""Deterministic fixed-tariff accounting; receipts take precedence over estimates."""
from __future__ import annotations

from datetime import date, datetime, time as clock, timedelta, timezone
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


ENERGY_CLASSES = ("charger_measured", "battery_side", "charger_estimated", "battery_estimated", "unknown")


def energy_class(pricing, kwh=None):
    """The measurement basis and certainty of one session's energy, kept apart (BF-22L).

    charger_measured: a charger energy meter or a receipt (direct, charger side).
    charger_estimated: integrated from a charger power sensor (charger side, estimated).
    battery_estimated: charger-side energy estimated from the battery gain and the profile's efficiency.
    battery_side: no charger-side figure; the energy the car reported added to the battery.
    unknown: no energy figure at all.
    Returns (class, kWh) where kWh is the amount the dashboard already adds to its totals."""
    pricing = pricing if isinstance(pricing, dict) else {}
    energy = pricing.get("energy")
    if type(energy) in (int, float) and math.isfinite(energy):
        source = pricing.get("source")
        if source in ("receipt", "meter"):
            return "charger_measured", energy
        if source == "power":
            return "charger_estimated", energy
        return "battery_estimated", energy
    if type(kwh) in (int, float) and math.isfinite(kwh) and kwh > 0:
        return "battery_side", kwh
    return "unknown", 0


def energy_sources(rows):
    """Energy and session count per energy_class for (pricing, kwh) pairs; every session lands in exactly one class."""
    out = {name: {"energy": 0, "sessions": 0} for name in ENERGY_CLASSES}
    for pricing, kwh in rows:
        name, amount = energy_class(pricing, kwh)
        out[name]["energy"] += amount
        out[name]["sessions"] += 1
    for item in out.values():
        item["energy"] = round(item["energy"], 4)
    return out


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
    guessed: a day without any priced session has cost None. energy is the charger side of the whole day, None as soon as
    one of its charges has none; energy_estimated marks a day where any of it is worked out rather than measured."""
    days = {}
    for row in rows or []:
        key = local_day(row.get("s"), zone)
        if key is None:
            continue
        day = days.setdefault(key, {"cost": None, "sessions": 0, "priced": 0, "free": True, "estimated": False,
                                    "energy": 0, "energy_estimated": False})
        day["sessions"] += 1
        pricing = row.get("pricing") if isinstance(row.get("pricing"), dict) else {}
        energy = pricing.get("energy")
        if type(energy) not in (int, float) or not math.isfinite(energy):
            day["energy"] = None
        elif day["energy"] is not None:
            day["energy"] += energy
            day["energy_estimated"] = day["energy_estimated"] or bool(pricing.get("estimated"))
        cost = pricing.get("cost")
        if type(cost) not in (int, float) or not math.isfinite(cost):
            continue
        day["priced"] += 1
        day["cost"] = (day["cost"] or 0) + cost
        day["free"] = day["free"] and pricing.get("free") is True
        day["estimated"] = day["estimated"] or bool(pricing.get("cost_estimated"))
    for day in days.values():
        if day["energy"] is None:
            day["energy_estimated"] = False
        else:
            day["energy"] = round(day["energy"], 4)
        if day["cost"] is None:
            day["free"] = False
        else:
            day["cost"] = round(day["cost"], 4)
    return days


EFFICIENCY_MIN_KWH = 5  # one percent of battery level is a large share of a smaller charge
EFFICIENCY_MIN_RECEIPTS = 3


def efficiency_suggestions(settings, sessions):
    """The charging efficiency the owner's own receipts show: battery kWh divided by the receipt's charger kWh.

    Returns {profile id: {"percent", "receipts", "own"}}. A profile with EFFICIENCY_MIN_RECEIPTS receipts uses only those
    (own); a paid profile with fewer uses all paid charges together, when those are enough. A free profile never takes over
    the losses of paid chargers. Small charges, charges with a data gap and impossible ratios are left out. This is only
    a suggestion: nothing is stored or priced with it."""
    settings = settings if isinstance(settings, dict) else {}
    profiles, records = settings.get("profiles") or [], settings.get("sessions") or {}
    known = {str(int(row["s"] / 1000 + .5)): row for row in sessions or [] if _finite(row.get("s"))}
    own, paid = {}, []
    for key, record in records.items():
        row, energy = known.get(key), nonnegative(record.get("energy"))
        if row is None or not energy or row.get("live") or row.get("gap"):
            continue
        battery = row.get("kwh")
        if record.get("capacity") and _finite(row.get("from")) and _finite(row.get("to")):
            battery = (row["to"] - row["from"]) * record["capacity"] / 100  # the same battery side calculate() prices
        if not _finite(battery) or battery < EFFICIENCY_MIN_KWH or not .5 <= battery / energy <= 1:
            continue
        profile = record.get("profile") or {}
        own.setdefault(profile.get("id"), []).append((battery, energy))
        if not profile.get("free"):
            paid.append((battery, energy))
    out = {}
    for profile in profiles:
        mine = own.get(profile.get("id"), [])
        is_own = len(mine) >= EFFICIENCY_MIN_RECEIPTS
        used = mine if is_own else [] if profile.get("free") else paid
        if len(used) >= EFFICIENCY_MIN_RECEIPTS:
            percent = int(sum(b for b, _ in used) / sum(e for _, e in used) * 100 + .5)
            out[profile["id"]] = {"percent": percent, "receipts": len(used), "own": is_own}
    return out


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


def _finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def calendar_days(start_ms, end_ms, zone):
    """Every Home Assistant calendar day from start to end inclusive as (YYYY-MM-DD, local midnight in ms).
    Whole calendar days of the HA zone, so a daylight-saving day or 29 February is one day; at most 400 days."""
    first, last = local_day(start_ms, zone), local_day(end_ms, zone)
    if first is None or last is None:
        return []
    day, stop, out = date.fromisoformat(first), date.fromisoformat(last), []
    while day <= stop and len(out) < 400:
        midnight = datetime.combine(day, clock.min, tzinfo=zone or timezone.utc)
        out.append((day.isoformat(), int(midnight.timestamp() * 1000)))
        day += timedelta(days=1)
    return out


def odometer_distance(readings, start, end):
    """Kilometres driven between two moments (seconds): the last known odometer reading at the end minus the one at the
    start, or the first reading of the period when nothing is known before it. None with fewer than two readings or when the
    odometer runs backwards; 0 is a real answer (the car did not move). `readings` are (seconds, kilometres)."""
    known = sorted((t, km) for t, km in readings if _finite(t) and _finite(km) and t <= end)
    if len(known) < 2:
        return None
    first = next((km for t, km in reversed(known) if t <= start), known[0][1])
    distance = known[-1][1] - first
    return round(distance, 3) if distance >= 0 else None


MIN_COST_KM = 1  # a cost per km needs at least one driven kilometre
KM_PER_MILE = 1.609344


def expense_summary(period, chart_rows, fuel_rows, start_ms, end_ms, zone, currency, has_fuel, distance_km=None):
    """The recorded expenses of one period, in one place: electricity (from the priced charges), fuel (from the recorded
    refuellings, a plug-in hybrid only) and their total. The frontend only formats and draws this.

    Rules (never relaxed): a free charge is a confirmed zero; an unpriced charge or refuelling is unknown and is never
    counted as zero; litres and kWh are never added; two currencies are never added; a deleted or dismissed refuelling is not
    counted; days are Home Assistant calendar days. period and chart_rows come from the charging dashboard of the same window,
    fuel_rows are the refuelling rows (time in ms). Returns electricity, fuel (None without fuel), total and the daily list.
    distance_km is the odometer distance of the period, when it was asked for: total.cost_per_km is the total divided by it,
    and stays None while the total is unknown, incomplete or in two currencies, or the car drove less than MIN_COST_KM.
    total.cost_per_mi is the same for a car that counts miles.
    """
    from .refuel import summarise
    period = period if isinstance(period, dict) else {}
    charge = {key: period.get(key) or 0 for key in ("sessions", "paid_sessions", "free_sessions", "unpriced", "energy", "paid_energy", "free_energy", "cost")}
    paid_energy, paid_cost = charge["paid_energy"], charge["cost"] if _finite(charge["cost"]) else 0
    electricity = {**{key: charge[key] for key in ("sessions", "paid_sessions", "free_sessions", "unpriced")},
                   "energy": round(charge["energy"], 4), "paid_energy": round(paid_energy, 4), "free_energy": round(charge["free_energy"], 4),
                   "cost": round(paid_cost, 4), "cost_estimated": bool(period.get("cost_estimated")),
                   # the average paid price covers the paid charges with a known price only; free and unpriced ones are left out
                   "average_paid_price": paid_cost / paid_energy if charge["paid_sessions"] and paid_energy > 0 else None,
                   "currency": currency}
    kept = [row for row in fuel_rows or [] if isinstance(row, dict) and not row.get("deleted") and row.get("status") != "dismissed"
            and _finite(row.get("t")) and start_ms <= row["t"] <= end_ms] if has_fuel else []
    fuel = None
    fuel_mixed = False
    if has_fuel:
        summary = summarise(kept)
        currencies = {row.get("currency") or currency for row in kept if _finite(row.get("total"))}
        fuel_mixed = len(currencies) > 1
        # A fuel total is only meaningful in one currency. Several fuel currencies give no fuel amount at all;
        # each individual refuelling still keeps its own amount and currency in the refuelling list.
        fuel_cost = summary["cost"] if summary["count"] and not fuel_mixed else None
        fuel = {"count": summary["count"], "litres": summary["litres"], "cost": fuel_cost,
                "unpriced": summary["unpriced_count"], "priced_litres": summary["priced_litres"],
                "average_price": None if fuel_mixed else summary["average_price"],
                "currency": next(iter(currencies)) if len(currencies) == 1 else (currency if not currencies else None)}
    fuel_cost = fuel["cost"] if fuel and fuel["cost"] is not None and _finite(fuel["cost"]) else 0
    mixed = bool(fuel and (fuel_mixed or (fuel_cost and fuel["currency"] != currency)))
    unknown = electricity["unpriced"] + (fuel["unpriced"] if fuel else 0)
    # The response contract for a mixed period: amount is null (not a cross-currency sum) and currency is null.
    amount = None if mixed else round(paid_cost + fuel_cost, 4)
    state = ("mixed" if mixed else ("partial" if amount else "unknown") if unknown else "priced" if amount
             else "free" if electricity["sessions"] else "none")
    # one daily model for the Combined, Charging and Fuel charts: the priced amount, the record count and the unknown count per day
    days = {}
    def day(key, midnight):
        return days.setdefault(key, {"day": key, "s": midnight, "elec": 0, "fuel": 0, "n_elec": 0, "n_fuel": 0, "unknown_elec": 0, "unknown_fuel": 0, "foreign_fuel": 0, "estimated_elec": False})
    for key, midnight in calendar_days(start_ms, end_ms, zone):
        day(key, midnight)
    for row in chart_rows or []:
        key = local_day(row.get("s"), zone)
        if key is None:
            continue
        entry = day(key, row["s"])
        pricing = row.get("pricing") if isinstance(row.get("pricing"), dict) else {}
        unknown_sessions = row.get("unpriced_sessions")
        if unknown_sessions is None:  # an older dashboard: the unpriced energy of the day marks it
            unknown_sessions = 1 if (row.get("split") or {}).get("unpriced", 0) > 0 else 0
        entry["n_elec"] += row.get("sessions") or 1
        entry["unknown_elec"] += unknown_sessions
        entry["elec"] += pricing["cost"] if _finite(pricing.get("cost")) else 0
        entry["estimated_elec"] = entry["estimated_elec"] or bool(pricing.get("cost_estimated"))
    for row in kept:
        key = local_day(row["t"], zone)
        entry = day(key, row["t"])
        entry["n_fuel"] += 1
        if (row.get("currency") or currency) != currency:
            entry["foreign_fuel"] += 1  # shown as a foreign record, never added to the home-currency day total
        elif _finite(row.get("total")):
            entry["fuel"] += row["total"]
        else:
            entry["unknown_fuel"] += 1
    per_km = amount / distance_km if state in ("priced", "free") and _finite(distance_km) and distance_km >= MIN_COST_KM else None
    ordered = sorted(days.values(), key=lambda item: item["day"])
    for item in ordered:
        item["elec"], item["fuel"] = round(item["elec"], 4), round(item["fuel"], 4)
    return {"currency": currency, "electricity": electricity, "fuel": fuel,
            "total": {"amount": amount, "unknown": unknown, "complete": not unknown and not mixed, "state": state, "mixed": mixed,
                      "currency": None if mixed else currency, "distance_km": distance_km,
                      "cost_per_km": per_km, "cost_per_mi": None if per_km is None else per_km * KM_PER_MILE},
            "days": ordered}

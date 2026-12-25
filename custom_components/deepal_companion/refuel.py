"""Petrol refuelling of a plug-in hybrid: detection from one fuel source, records and their costs.

One source per car, chosen in the settings (refuel_source): the fuel level (%) times the tank capacity, or the
fuel volume sensor (litres, default). The other source is ignored, so one refuel is never counted from both.
Detection follows the refill rule of the Energy window (source/energy.js `model`): the fuel volume keeps a low-water
baseline; a rise of at least MIN_RISE litres above it is a refill only when another reading supports it (it stays within
SUPPORT_TOLERANCE of the risen value). A large drop is provisional until a second low reading confirms it (despiking).
Here the rule runs on each saved reading, so a refuel is known with the frontend closed. Several rises within
MERGE_WINDOW belong to one refuel. The estimate is the last high reading minus the baseline before the refuel.
Records live in the `refuels` table; they are never charging sessions and never enter electricity totals.
"""
from __future__ import annotations

from datetime import datetime
import math
import time

MIN_RISE = 5.0             # litres: smaller rises are sloshing, slope or sensor steps (energy.js uses the same 5 L)
SUPPORT_TOLERANCE = 2.0    # litres: a supporting reading may be this far below the risen value (energy.js: 2)
PROVISIONAL_DROP = 8.0     # litres: a larger drop waits for a second low reading (energy.js despike: 8)
MERGE_WINDOW = 45 * 60     # seconds: a further rise or a dip this soon after the last rise is the same refuel
HOLE_LEVEL = 2.0           # litres: a reading below this after a large drop is a sensor hole, not an empty tank
HOLE_TIME = 2 * 3600       # seconds a near-empty reading must last before it counts as the real level
MAX_LITRES = 250.0         # a reading or quantity above this is not a car tank
MAX_TOTAL = 100000.0       # highest accepted amount paid for one refuelling
RECOVERY_DAYS = 365        # the one-time history recovery looks back this far
SAME_LITRES = 0.005        # litres: the input shows two decimals, so a difference below this is not a correction
OVERLAP = 3 * 3600         # seconds: a manual refuelling this close to a detected one is probably the same refuel
LITRE_UNITS = {"", "l", "litre", "litres", "liter", "liters", "lt", "ltr"}  # source/energy.js LITRE_UNITS mirrors this set
AVERAGE_DAYS = 365         # the fuel average looks back this far
AVERAGE_MIN_KM = 50.0      # fewer kilometres between the first and the last refuelling give no average
AVERAGE_UNSURE = .05       # the part of the distance that may be uncertain when it comes from the hourly statistics
AVERAGE_MAX = 50.0         # L/100 km: a higher result means a missed refuelling or a bad odometer reading


def _number(value):
    if isinstance(value, bool):
        return None
    try:
        result = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return result if math.isfinite(result) else None


def litre_unit(unit):
    """True for a litre unit. An empty unit is accepted: the Deepal fuel volume sensor reports litres."""
    return str(unit or "").strip().lower() in LITRE_UNITS


def reading(state, unit=""):
    """Litres of one sensor state, or None for unavailable, unknown, non-numeric, negative or a non-litre unit."""
    value = _number(state)
    if value is None or value < 0 or value > MAX_LITRES or not litre_unit(unit):
        return None
    return value


DEFAULT_TANK_LITRES = 51.0  # fuel tank of the Deepal S05 plug-in hybrid; the user can change it (fuel_tank_l)
TANK_RANGE = (20, 120)      # litres accepted for the tank capacity setting
PERCENT = "fuel_percent"    # source of a refuel worked out from the fuel level (%) and the tank capacity
SOURCES = ("level", "volume")  # refuel_source setting: fuel level (%) x tank capacity, or the litre sensor (default)
HISTORY_FLAG = "refuel_history_v2"  # kv flag: the one-time history recovery of this car ran (with the source active then).
# v2 (2.0.1-b6): the v1 flag "refuel_history_done" was set after reading the archive only, so the recovery runs once more and
# also reads Home Assistant's recorder. Recovered records are idempotent by id, so nothing is duplicated.
PERCENT_UNITS = {"%", "", "percent"}


def tank_litres(config):
    """The tank capacity setting, or the default when it is missing or out of range."""
    value = _number((config or {}).get("fuel_tank_l"))
    return value if value is not None and TANK_RANGE[0] <= value <= TANK_RANGE[1] else DEFAULT_TANK_LITRES


def fuel_source(config):
    """The refuel source of a car: "volume" (litre sensor, the default) or "level" (fuel level % x tank capacity)."""
    return "level" if (config or {}).get("refuel_source") == "level" else "volume"


def percent_reading(state, unit, capacity):
    """Litres from a fuel level in % (0-100) and the tank capacity, or None. One % step is about half a litre, so the
    litre thresholds still hold."""
    value = _number(state)
    if value is None or not 0 <= value <= 100 or str(unit or "").strip().lower() not in PERCENT_UNITS or not capacity:
        return None
    return round(value / 100 * capacity, 3)


def as_percent(record):
    """A refuel found from the fuel level: its own id, so it never collides with a litre record of the same second."""
    return {**record, "id": "refuel-pct-" + record["id"].split("-", 1)[1]}


def event_id(start):
    """Stable id of a detected refuel: the time of its first rise, in whole seconds."""
    return "refuel-" + str(int(start))


def feed(state, t, value):
    """Feed one valid reading (seconds, litres) into a detector state dict; return records to upsert.

    The state is a plain dict so it can be saved with the charging engine state and survive a restart.
    A returned record carries id, t, volume_before, volume_after and litres_estimated.

    Confirmation rules (energy.js semantics, made safe for a running detector):
    - the first baseline needs two readings within SUPPORT_TOLERANCE of each other;
    - a rise needs a supporting reading; while a refuel is open, dips and further rises within MERGE_WINDOW stay one refuel;
    - a drop larger than PROVISIONAL_DROP is kept only when the next reading does not return to the old level,
      and a near-empty reading (a sensor hole) is never a baseline unless it lasts HOLE_TIME."""
    out = []
    if value is None:
        return out
    last = state.get("last_t")
    if last is not None and t <= last:
        return out  # duplicate or out-of-order telemetry: the archive keeps it, the detector has already moved on
    state["last_t"] = t
    base = state.get("base")
    if base is None:
        first = state.get("first")
        if first is not None and abs(value - first[0]) <= SUPPORT_TOLERANCE:
            state["base"], state["base_t"], state["first"] = min(value, first[0]), t, None
        else:
            state["first"] = [value, t]  # one reading alone is not a baseline
        return out
    event = state.get("event")
    if event and event.get("supported") and t - event["last_rise"] > MERGE_WINDOW:
        _close(state)
        event, base = None, state["base"]
    if event:
        event["last_v"] = value
        if value >= event["after"] - SUPPORT_TOLERANCE:
            grew = value > event["after"] + 0.05
            if value > event["after"]:
                event["after"], event["after_t"] = value, t
            if grew:
                event["last_rise"] = t
            if not event.get("supported") or grew:
                event["supported"] = True
                out.append(_record(event))
            return out
        if event.get("supported"):
            return out  # a dip while filling (pump pause, slope, sloshing): the refuel stays open until MERGE_WINDOW
        state["event"] = None  # a single high reading that the next one does not support: a spike
        base = state["base"]
    low = state.get("low")
    if low is not None:
        old = low[2] if len(low) > 2 else base
        if abs(value - old) <= SUPPORT_TOLERANCE:
            state["low"] = None  # back to the old level: the drop was a hole in the readings
            return out
        if value <= low[0] + SUPPORT_TOLERANCE:
            low[0] = min(low[0], value)
            if low[0] >= HOLE_LEVEL or t - low[1] >= HOLE_TIME:
                state["low"] = None
                state["base"], state["base_t"] = low[0], t  # a second low reading confirms a real drop
            return out
        state["low"] = None
        if low[0] >= HOLE_LEVEL:
            base = state["base"] = low[0]  # the next reading is elsewhere: like energy.js, the drop is real
            state["base_t"] = low[1]
    if value >= base + MIN_RISE:
        state["event"] = {"start": t, "before": base, "before_t": state.get("base_t"), "after": value, "after_t": t,
                          "last_rise": t, "supported": False, "last_v": value}
    elif value < base:
        if base - value > PROVISIONAL_DROP:
            state["low"] = [value, t, base]  # a hole in the readings (68 -> 0 -> 68) must not lower the baseline
        else:
            state["base"], state["base_t"] = value, t
    return out


def seed(state, readings):
    """Start an empty detector from archived readings [(seconds, litres), ...], oldest first: the last two, when they are
    within SUPPORT_TOLERANCE of each other, are a confirmed baseline. Then a refuel that is the first change after a
    start (an upgrade, or detection turned back on) is still found. Returns True when a baseline was set."""
    valid = [(t, v) for t, v in readings if v is not None][-2:]
    if state.get("base") is not None or len(valid) < 2 or abs(valid[0][1] - valid[1][1]) > SUPPORT_TOLERANCE:
        return False
    state.update(base=min(valid[0][1], valid[1][1]), base_t=valid[1][0], last_t=valid[1][0], first=None)
    return True


def _close(state):
    event = state.get("event")
    state["event"] = None
    if event and event.get("supported"):
        level = event.get("last_v", event["after"])
        # the level after the refuel: the last reading, unless it was a hole far below the filled level
        state["base"] = level if event["after"] - PROVISIONAL_DROP <= level <= event["after"] else event["after"]
        state["base_t"] = event["after_t"]


def _record(event):
    """before_t is the time of the level before the refuel: the refuel lies between before_t and t, so a record of the
    same refuel from the other source (saved before a source switch) is found and not counted twice."""
    return {"id": event_id(event["start"]), "t": event["start"], "before_t": event.get("before_t"),
            "volume_before": round(event["before"], 3), "volume_after": round(event["after"], 3),
            "litres_estimated": round(event["after"] - event["before"], 3)}


def rescale(state, capacity):
    """Keep a fuel-level detector in step with the tank capacity setting. Its saved values are litres at the capacity
    they were read with; after a change they are scaled by new/old, so an unchanged level never looks like a refuel.
    Saved records are never touched. A state from before the capacity was stored starts again."""
    old = state.get("capacity")
    if old == capacity:
        return state
    if not old:
        state.clear()
    else:
        factor = capacity / old
        for key in ("base",):
            if state.get(key) is not None:
                state[key] = round(state[key] * factor, 3)
        for key in ("first", "low"):
            if state.get(key):
                state[key] = [round(state[key][0] * factor, 3), *state[key][1:2],
                              *([round(state[key][2] * factor, 3)] if len(state[key]) > 2 else [])]
        event = state.get("event")
        if event:
            for key in ("before", "after", "last_v"):
                if event.get(key) is not None:
                    event[key] = round(event[key] * factor, 3)
    state["capacity"] = capacity
    return state


LIVE_QUALITIES = ("confirmed", "percent")


def states_series(pairs, unit="", capacity=None):
    """(seconds, litres) from (seconds, state) pairs of one entity: fuel level (%) x capacity when a capacity is given,
    else litres. Unavailable, unknown or invalid states are dropped (None values are kept out of the series)."""
    out = []
    for t, state in pairs:
        value = percent_reading(state, unit, capacity) if capacity else reading(state, unit)
        if value is not None:
            out.append((t, value))
    return out


def merge_series(*series):
    """One (seconds, litres) series from several sources (e.g. the recorder and the archive): None values dropped, oldest
    first, one reading per timestamp (the first source given wins)."""
    seen = {}
    for part in series:
        for t, value in part or ():
            if value is not None:
                seen.setdefault(t, value)
    return sorted(seen.items())


def history_records(series, percent=False):
    """Refuels of the one-time history recovery from (seconds, litres) readings of one source, oldest first; records
    from the fuel level (%) get their own ids. The runtime runs this in the executor between the snapshot read
    (fuel_volume_series / fuel_percent_series) and the short write (store_recovered_refuels)."""
    found = detect(series)
    return [as_percent(r) for r in found] if percent else found


def detect(series):
    """Every refuel in a list of (seconds, litres) readings, oldest first; for the one-time history recovery."""
    state, found = {}, {}
    for t, value in series:
        for record in feed(state, t, value):
            found[record["id"]] = record
    return list(found.values())


# ---- records -------------------------------------------------------------------------------------------------------

def effective_litres(row):
    corrected = row.get("litres_corrected")
    return corrected if corrected is not None else row.get("litres_estimated")


def public(row):
    """A stored row as the card and the dashboard see it; time values in milliseconds like charging sessions."""
    litres = effective_litres(row)
    total = row.get("total")
    price = total / litres if total is not None and litres else None
    return {
        "id": row["id"], "t": row["t"] * 1000, "detected": (row.get("detected") or row["t"]) * 1000,
        "volume_before": row.get("volume_before"), "volume_after": row.get("volume_after"),
        "litres_estimated": row.get("litres_estimated"), "litres_corrected": row.get("litres_corrected"),
        "litres": litres, "total": total, "price_per_litre": price, "currency": row.get("currency") or "",
        "quantity_source": "corrected" if row.get("litres_corrected") is not None and row.get("source") != "manual" else row.get("source"),  # sensor | fuel_percent | corrected | manual
        "cost_source": "receipt" if total is not None else None, "source": row.get("source"), "quality": row.get("quality"),
        "status": "dismissed" if row.get("dismissed") else "recorded" if total is not None else "pending",
        "deleted": row["deleted"] * 1000 if row.get("deleted") else None,
        "created": row.get("created", 0) * 1000, "updated": row.get("updated", 0) * 1000, "revision": row.get("revision", 0),
    }


def check_litres(value, field="Litres"):
    number = _number(value)
    if number is None or number <= 0 or number > MAX_LITRES:
        raise ValueError(field + " must be a number above 0 and up to %d" % MAX_LITRES)
    return round(number, 3)


def check_total(value):
    """None (cost not known), 0 (free) or a positive amount. Never invented: an empty value stays empty."""
    if value is None or value == "":
        return None
    number = _number(value)
    if number is None or number < 0 or number > MAX_TOTAL:
        raise ValueError("Total paid must be 0 or more")
    return round(number, 4)


def check_time(value, now=None):
    """Seconds since 1970 from milliseconds or an ISO time; never in the future."""
    now = time.time() if now is None else now
    if isinstance(value, bool):
        raise ValueError("Choose a valid date and time")
    if isinstance(value, (int, float)) and math.isfinite(value):
        seconds = value / 1000
    elif isinstance(value, str):
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError as err:
            raise ValueError("Choose a valid date and time") from err
        if parsed.tzinfo is None:
            raise ValueError("Choose a valid date and time")
        seconds = parsed.timestamp()
    else:
        raise ValueError("Choose a valid date and time")
    if seconds < 946684800 or seconds > now + 300:
        raise ValueError("Choose a valid date and time")
    return seconds


def summarise(rows, home_currency=""):
    """Totals of fuel purchased (never consumed). The average price uses priced refuellings only:
    sum(total) / sum(litres of priced refuellings). Unpriced litres stay unpriced, never zero.
    Refuellings in different currencies never give a cost or an average; each row keeps its own currency."""
    kept = [r for r in rows if not r.get("deleted") and r.get("status") != "dismissed"]
    priced = [r for r in kept if r.get("total") is not None and r.get("litres")]
    litres = sum(r.get("litres") or 0 for r in kept)
    priced_litres = sum(r["litres"] for r in priced)
    currencies = {r.get("currency") or home_currency for r in priced}
    mixed = len(currencies) > 1
    cost = sum(r["total"] for r in priced) if priced and not mixed else None
    unpriced = [r for r in kept if r.get("total") is None]
    corrected = sum(1 for r in kept if r.get("litres_corrected") is not None or r.get("source") == "manual")
    return {
        "count": len(kept), "litres": round(litres, 3), "cost": round(cost, 4) if cost is not None else None,
        "currency": next(iter(currencies)) if len(currencies) == 1 else None, "mixed": mixed,
        "priced_litres": round(priced_litres, 3), "priced_count": len(priced), "unpriced_count": len(unpriced),
        "unpriced_litres": round(sum(r.get("litres") or 0 for r in unpriced), 3),
        "average_price": cost / priced_litres if cost is not None and priced_litres else None,
        "cost_coverage": len(priced) / len(kept) if kept else None,
        "quantity_coverage": corrected / len(kept) if kept else None,
    }


def fuel_average(rows, odometer):
    """Average petrol use between refuellings: the litres bought after the first refuelling, divided by the odometer
    kilometres from the first to the last one (fill-to-fill). Plug-in hybrid kilometres driven electrically count too,
    so it is the car's average over that span, never a per-day value. `odometer(seconds)` returns km or None.
    None when there are fewer than two refuellings, too few kilometres, or the result is not plausible."""
    kept = sorted((r for r in rows if not r.get("deleted") and r.get("status") != "dismissed" and (r.get("litres") or 0) > 0),
                  key=lambda r: r["t"])
    if len(kept) < 2:
        return None
    first, last = odometer(kept[0]["t"] / 1000), odometer(kept[-1]["t"] / 1000)
    if first is None or last is None or last - first < AVERAGE_MIN_KM:
        return None
    litres = sum(r["litres"] for r in kept[1:])
    value = litres / (last - first) * 100
    if not 0 < value <= AVERAGE_MAX:
        return None
    return {"l_per_100km": round(value, 2), "litres": round(litres, 3), "km": round(last - first, 1),
            "start": kept[0]["t"], "end": kept[-1]["t"], "count": len(kept)}


class RefuelStorage:
    """Refuelling records in the archive database (Database mixin). Every method runs in the executor."""

    COLUMNS = ("id", "vehicle", "t", "detected", "volume_before", "volume_after", "litres_estimated", "litres_corrected",
               "total", "currency", "source", "quality", "dismissed", "deleted", "created", "updated", "revision")

    @staticmethod
    def _refuel_row(db, vehicle, ident):
        row = db.execute("SELECT * FROM refuels WHERE vehicle=? AND id=?", (vehicle, ident)).fetchone()
        if not row:
            raise ValueError("Refuelling was not found")
        return dict(row)

    @staticmethod
    def _near_refuel(db, vehicle, t, window, sources=None):
        rows = db.execute("SELECT * FROM refuels WHERE vehicle=? AND t>=? AND t<=? ORDER BY abs(t-?)",
                          (vehicle, t - window, t + window, t)).fetchall()
        return next((dict(r) for r in rows if sources is None or r["source"] in sources), None)

    @staticmethod
    def _other_source_refuel(db, vehicle, record, source):
        """True when this refuel is already recorded elsewhere, so it is not counted twice:
        - a detection of the other source (saved before a source switch) inside this rise: from its level before the
          refuel (before_t) to its first high reading, widened by MERGE_WINDOW + 1 h; handled or not, the user's choice stands;
        - a manual record that is kept (not deleted or dismissed) close to the rise itself: from OVERLAP before it to
          MERGE_WINDOW + 1 h after it, like the overlap check of create_refuel. A small top-up entered by hand days
          earlier, while the level stayed flat, never hides a later fill-up."""
        pad = MERGE_WINDOW + 3600
        start = record.get("before_t")
        start = min(start, record["t"]) if start is not None else record["t"]
        detected = tuple(s for s in ("sensor", PERCENT) if s != source)
        if db.execute("SELECT 1 FROM refuels WHERE vehicle=? AND source IN (%s) AND t>=? AND t<=? LIMIT 1" % ",".join("?" * len(detected)),
                      (vehicle, *detected, start - pad, record["t"] + pad)).fetchone():
            return True
        return db.execute("SELECT 1 FROM refuels WHERE vehicle=? AND source='manual' AND deleted IS NULL AND dismissed=0 "
                          "AND t>=? AND t<=? LIMIT 1", (vehicle, record["t"] - OVERLAP, record["t"] + pad)).fetchone() is not None

    def upsert_detected(self, db, vehicle, record, quality, now=None, source="sensor"):
        """Insert a detected refuel or update its estimate while it is still filling. A dismissed or deleted refuel is
        never brought back, and once a quantity is corrected or a cost is saved the estimate is frozen, so litres and
        price per litre never change quietly afterwards. One physical refuel gives one record: a later rise close to an
        open record of the same source extends it instead of adding another, and a refuel already recorded by the other
        source (before a source switch) or by hand is not added again. Returns True when a row changed."""
        now = time.time() if now is None else now
        existing = db.execute("SELECT * FROM refuels WHERE vehicle=? AND id=?", (vehicle, record["id"])).fetchone()
        if not existing:
            if self._other_source_refuel(db, vehicle, record, source):
                return False
            near = self._near_refuel(db, vehicle, record["t"], MERGE_WINDOW + 3600, {source})
            if near:
                if (near["t"] > record["t"] or near["dismissed"] or near["deleted"]
                        or near["volume_after"] is None or record["volume_after"] <= near["volume_after"]):
                    return False
                existing = near  # the same refuel seen again after the detector lost its state: extend it
                record = {**record, "volume_before": near["volume_before"],
                          "litres_estimated": round(record["volume_after"] - near["volume_before"], 3)}
            else:
                db.execute("INSERT INTO refuels(id,vehicle,t,detected,volume_before,volume_after,litres_estimated,litres_corrected,"
                           "total,currency,source,quality,dismissed,deleted,created,updated,revision) "
                           "VALUES(?,?,?,?,?,?,?,NULL,NULL,'',?,?,0,NULL,?,?,0)",
                           (record["id"], vehicle, record["t"], now, record["volume_before"], record["volume_after"],
                            record["litres_estimated"], source, quality, now, now))
                return True
        if existing["dismissed"] or existing["deleted"] or existing["total"] is not None or existing["litres_corrected"] is not None:
            return False
        # a live rise on a refuel first found in history makes it a live detection, so the card asks for its cost
        promote = quality in LIVE_QUALITIES and existing["quality"] == "recovered"
        if (not promote and existing["volume_after"] == record["volume_after"] and existing["volume_before"] == record["volume_before"]
                and existing["litres_estimated"] == record["litres_estimated"]):
            return False
        db.execute("UPDATE refuels SET volume_before=?,volume_after=?,litres_estimated=?,quality=?,updated=?,revision=revision+1 "
                   "WHERE vehicle=? AND id=?", (record["volume_before"], record["volume_after"], record["litres_estimated"],
                                                quality if promote else existing["quality"], now, vehicle, existing["id"]))
        return True

    def refuels(self, vehicle, start=None, end=None, include_removed=False, db=None):
        """Refuellings with start <= time < end (one month never overlaps the next)."""
        with self._use(db) as conn:
            sql = "SELECT * FROM refuels WHERE vehicle=? AND t>=? AND t<?"
            if not include_removed:
                sql += " AND deleted IS NULL AND dismissed=0"
            rows = conn.execute(sql + " ORDER BY t DESC", (vehicle, start if start is not None else 0,
                                                            end if end is not None else time.time() + 86400)).fetchall()
            return [public(dict(r)) for r in rows]

    def pending_refuels(self, vehicle, limit=10, db=None):
        """Refuels still waiting for a cost, oldest first, for the card: live detections and unpriced refuels recovered
        from history (so a past refuel can be completed). Not deleted, not dismissed, no total; only the sensor and the
        fuel-level sources. Priced refuels are never pending."""
        where = ("FROM refuels WHERE vehicle=? AND deleted IS NULL AND dismissed=0 AND total IS NULL "
                 "AND source IN ('sensor','fuel_percent') AND quality IN ('confirmed','percent','recovered')")
        with self._use(db) as conn:
            rows = conn.execute("SELECT * " + where + " ORDER BY t ASC, id ASC LIMIT ?", (vehicle, limit)).fetchall()
            count = conn.execute("SELECT count(*) " + where, (vehicle,)).fetchone()[0]
            return {"rows": [public(dict(r)) for r in rows], "count": count}

    def refuel_summary(self, vehicle, start, end, db=None):
        return summarise(self.refuels(vehicle, start, end, db=db))

    def fuel_average(self, vehicle, odometer_entity, now=None, db=None, missing=None, measured=None):
        """fuel_average over the refuellings of the last AVERAGE_DAYS, with the archived odometer readings. A list given as
        `missing` receives the moments without a reading; `measured` {t: (km, how uncertain)} answers them (odometer.values_at).
        An average that would rest on a distance uncertain by more than AVERAGE_UNSURE stays unknown."""
        from .storage import DamagedBlock
        from .trips import kilometres
        unsure = []
        now = time.time() if now is None else now
        if not odometer_entity:
            return None
        with self._use(db) as conn:
            names = self.entity_names(vehicle, odometer_entity, db=conn)

            def odometer(t):
                for row in reversed(self.named_rows(conn, vehicle, names, t - 3 * 86400, t, apply_exclusions=False)):
                    km = kilometres(row["state"], row["unit"])
                    if km:
                        return km
                if missing is not None:
                    missing.append(t)
                km, uncertain = (measured or {}).get(t, (None, 0))
                unsure.append(uncertain)
                return km
            try:
                found = fuel_average(self.refuels(vehicle, now - AVERAGE_DAYS * 86400, now + 86400, db=conn), odometer)
                return found if found and sum(unsure) <= AVERAGE_UNSURE * found["km"] else None
            except DamagedBlock:
                return None  # the average needs the odometer history complete: unknown, and the refuelling list still loads

    @staticmethod
    def _check_revision(row, expected_revision):
        if isinstance(expected_revision, bool) or not isinstance(expected_revision, int) or expected_revision != row["revision"]:
            raise ValueError("This refuelling changed elsewhere. Reload before saving.")

    def save_refuel(self, vehicle, ident, changes, expected_revision, currency="", now=None):
        """Save quantity and cost (and an optional corrected time) of one refuelling atomically.

        `changes` may hold litres (None restores the estimate), total (None = not known, 0 = free) and t (milliseconds).
        The revision guards against another dashboard that saved first."""
        now = time.time() if now is None else now
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = self._refuel_row(db, vehicle, ident)
            self._check_revision(row, expected_revision)
            if row["deleted"] or row["dismissed"]:
                raise ValueError("Restore this refuelling before editing it")
            updates = {}
            if "litres" in changes:
                litres = changes["litres"]
                if row["source"] == "manual":
                    updates["litres_estimated"] = check_litres(litres)
                elif litres is None:
                    updates["litres_corrected"] = None
                else:
                    litres = check_litres(litres)
                    # the sensor estimate is kept; the value shown for it (two decimals) is not a correction
                    same = row["litres_estimated"] is not None and abs(litres - row["litres_estimated"]) < SAME_LITRES
                    updates["litres_corrected"] = None if same else litres
            if "total" in changes:
                updates["total"] = check_total(changes["total"])
                if updates["total"] is not None and (row["total"] is None or not row["currency"]):
                    updates["currency"] = currency or ""  # the currency at the time of the receipt; never reinterpreted later
            if "t" in changes:
                updates["t"] = check_time(changes["t"], now)
            if not updates:
                return public(row)
            updates["updated"] = now
            db.execute("UPDATE refuels SET " + ",".join(k + "=?" for k in updates) + ",revision=revision+1 WHERE vehicle=? AND id=?",
                       (*updates.values(), vehicle, ident))
            return public(self._refuel_row(db, vehicle, ident))

    def create_refuel(self, vehicle, t, litres, total, currency="", force=False, now=None):
        """A refuelling entered by hand. When a detected refuel is close in time, its id is returned as `overlap` instead,
        so the user can complete that record rather than count one refuel twice (`force` adds it anyway)."""
        now = time.time() if now is None else now
        seconds, litres, total = check_time(t, now), check_litres(litres), check_total(total)
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            # The same entry sent twice (a slow answer, two taps) is one refuel, also when it is forced.
            same = db.execute("SELECT id FROM refuels WHERE vehicle=? AND source='manual' AND deleted IS NULL AND t=? "
                              "AND COALESCE(litres_corrected,litres_estimated)=? AND total IS ?", (vehicle, seconds, litres, total)).fetchone()
            if same:
                return {"row": public(self._refuel_row(db, vehicle, same["id"]))}
            near = self._near_refuel(db, vehicle, seconds, OVERLAP, {"sensor", PERCENT})
            if near and not force and not near["deleted"] and not near["dismissed"]:
                return {"overlap": public(near)}
            ident = "manual-" + str(int(seconds)) + "-" + str(int(now * 1000) % 100000)
            db.execute("INSERT INTO refuels(id,vehicle,t,detected,volume_before,volume_after,litres_estimated,litres_corrected,"
                       "total,currency,source,quality,dismissed,deleted,created,updated,revision) "
                       "VALUES(?,?,?,?,NULL,NULL,?,NULL,?,?,'manual','manual',0,NULL,?,?,0)",
                       (ident, vehicle, seconds, now, litres, total, currency if total is not None else "", now, now))
            return {"row": public(self._refuel_row(db, vehicle, ident))}

    def remove_refuel(self, vehicle, ident, action, expected_revision, now=None):
        """dismiss (a false detection), delete, or restore (undo either). Rows are kept, so a removed refuel is never
        detected again. The revision guards against acting on a record another dashboard just changed."""
        now = time.time() if now is None else now
        if action not in {"dismiss", "delete", "restore"}:
            raise ValueError("Unknown refuelling action")
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = self._refuel_row(db, vehicle, ident)
            self._check_revision(row, expected_revision)
            if action == "dismiss":
                db.execute("UPDATE refuels SET dismissed=1,updated=?,revision=revision+1 WHERE vehicle=? AND id=?", (now, vehicle, ident))
            elif action == "delete":
                db.execute("UPDATE refuels SET deleted=?,updated=?,revision=revision+1 WHERE vehicle=? AND id=?",
                           (row["deleted"] or now, now, vehicle, ident))
            else:
                db.execute("UPDATE refuels SET deleted=NULL,dismissed=0,updated=?,revision=revision+1 WHERE vehicle=? AND id=?",
                           (now, vehicle, ident))
            return public(self._refuel_row(db, vehicle, ident))

    def last_fuel_volumes(self, vehicle, entity, before, capacity=None, db=None):
        """The last two valid litre readings before a time (a short read for seeding the detector). With a tank
        capacity the entity is the fuel level (%), turned into litres."""
        with self._use(db) as conn:
            rows = self.named_rows(conn, vehicle, self.entity_names(vehicle, entity, db=conn), before - 30 * 86400, before - 1e-6, apply_exclusions=False)
        series = [(r["t"], percent_reading(r["state"], r["unit"], capacity) if capacity else reading(r["state"], r["unit"])) for r in rows]
        return [(t, v) for t, v in series if v is not None][-2:]

    def fuel_volume_series(self, vehicle, entity, now=None, db=None):
        """Valid litre readings of the last RECOVERY_DAYS, oldest first. A read only: the runtime runs it in a snapshot,
        so the long scan never holds the archive write lock."""
        now = time.time() if now is None else now
        with self._use(db) as conn:
            rows = self.named_rows(conn, vehicle, self.entity_names(vehicle, entity, db=conn), now - RECOVERY_DAYS * 86400, now, apply_exclusions=False)
        series = [(r["t"], reading(r["state"], r["unit"])) for r in rows]
        return [(t, v) for t, v in series if v is not None]

    def store_recovered_refuels(self, vehicle, records, done, now=None, source="sensor", flag=HISTORY_FLAG):
        """Write recovered refuels (a short write). Existing, dismissed, deleted or edited records are never changed.
        `done` marks the recovery as finished (`flag`); it stays unset while there is nothing to read yet."""
        now = time.time() if now is None else now
        added = 0
        with self.connect() as db:
            for record in records:
                if db.execute("SELECT 1 FROM refuels WHERE vehicle=? AND id=?", (vehicle, record["id"])).fetchone():
                    continue
                added += bool(self.upsert_detected(db, vehicle, record, "recovered", now, source))
            if done:
                db.execute("INSERT INTO kv VALUES(?,?,?) ON CONFLICT(vehicle,key) DO UPDATE SET value=excluded.value",
                           (vehicle, flag, "%d" % int(now)))
        return added

    def fuel_percent_series(self, vehicle, entity, capacity, now=None, db=None):
        """Fuel level readings (%) of the last RECOVERY_DAYS as litres, oldest first (a read only)."""
        now = time.time() if now is None else now
        with self._use(db) as conn:
            rows = self.named_rows(conn, vehicle, self.entity_names(vehicle, entity, db=conn), now - RECOVERY_DAYS * 86400, now, apply_exclusions=False)
        series = [(r["t"], percent_reading(r["state"], r["unit"], capacity)) for r in rows]
        return [(t, v) for t, v in series if v is not None]

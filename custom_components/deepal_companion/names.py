"""The names of a sensor: one lookup for everything that reads saved data.

The archive stores a reading under the entity id the sensor had at that moment, and a name can change. What stays is the key:
- a sensor of the car: its domain and the translation_key the integration gives it (in every language the same);
- any other registered sensor (a charger meter): its domain, integration and unique id;
- a sensor without a registry entry has only its name.

The table `entity_names` (vehicle, key, name, since) holds which name a key had from when on. It is compared with the registry
on every mapping refresh, so a rename made while Companion was not running is seen too. Saved readings are never rewritten.
Every archive read asks `entity_names()` and gets the present name with all its older ones. Another sensor chosen in the
settings has another key, so its readings are never joined.
"""
from __future__ import annotations

import asyncio
from bisect import bisect_right
import json
import logging
import math
import time

from .storage import DamagedBlock
from .trips import LATE, _plausible, kilometres, odometer_unit, switched

RENAME_KM = 25.0       # an odometer under an older name ended at most this far before the first reading under the next one
FAR = math.inf

_LOGGER = logging.getLogger(__name__)


def counts_like_an_odometer(readings, charges):
    """True when [(t, km)] only ever rises, and mainly while the car is not charging (a range rises then).
    `charges` are [(start, end)], oldest first."""
    starts, total, charging = [start for start, _ in charges], 0.0, 0.0
    for (_, before), (t, km) in zip(readings, readings[1:]):
        if km < before:
            return False
        if km > before:
            index = bisect_right(starts, t - LATE) - 1
            total += km - before
            charging += km - before if index >= 0 and t <= charges[index][1] + LATE else 0
    return total > 0 and charging <= total / 2


def same_unit(a, b):
    a, b = (str(unit or "").strip().casefold() for unit in (a, b))
    return not a or not b or a == b


def in_unit(state, unit, wanted):
    """`state` as text in the wanted unit: a distance is converted, equal or unknown units stay, None when it cannot be told."""
    if same_unit(unit, wanted):
        return state
    old, new = odometer_unit(unit), odometer_unit(wanted)
    if old and new:
        km = kilometres(state, unit)
        return state if km is None else str(round(km if new == "km" else km / kilometres(1, "mi"), 3))
    return None


def unit_spans(rows, wanted):
    """The runs of readings saved in another distance unit than `wanted`, as [before, first, last, after, factor]: the times of
    the run's own first and last reading, of the readings around it in the wanted unit (None: there is none) and what turns
    its numbers into the wanted unit. The recorder keeps no unit with a state, so this is how its rows are told apart."""
    new, spans, before = odometer_unit(wanted), [], None
    if not new:
        return spans
    for row in rows:
        unit = odometer_unit(row["unit"])
        if not unit:
            continue
        running = spans and spans[-1][3] is None
        if unit == new:
            if running:
                spans[-1][3] = row["t"]
            before = row["t"]
        elif running:
            spans[-1][2] = row["t"]
        else:
            spans.append([before, row["t"], row["t"], None, kilometres(1, unit) / kilometres(1, new)])
    return spans


class NameStorage:
    """The archive's side of the lookup (Database mixin). Every method runs in the executor."""

    def entity_names(self, vehicle, entity, at=None, db=None):
        """[(name, since, until)], newest first: the names of the sensor that is called `entity` now, or was so at the time
        `at` (seconds). A name nobody recorded, and an old name that is asked for by itself, stands alone."""
        alone = [(entity, -FAR, FAR)]
        if not entity:
            return []
        with self._use(db) as conn:
            rows = [tuple(row) for row in conn.execute(
                "SELECT key,name,since FROM entity_names WHERE vehicle=? AND key IN (SELECT key FROM entity_names WHERE vehicle=? AND name=?) "
                "ORDER BY since,rowid", (vehicle, vehicle, entity))]
            chains = {}
            for key, name, since in rows:
                chains.setdefault(key, []).append((name, since))
            found = None  # (since, key) of the latest sensor with this name
            for key, chain in chains.items():
                for index, (name, since) in enumerate(chain):
                    until = chain[index + 1][1] if index + 1 < len(chain) else FAR
                    if name == entity and (until == FAR if at is None else since <= at < until) and (found is None or since >= found[0]):
                        found = since, key
            if found is None or len(chains[found[1]]) == 1:
                return alone
            chain, out = chains[found[1]], []
            for index, (name, since) in enumerate(chain):
                # Readings of before the rename can be under the new name too (charges read back from the recorder). They are
                # this sensor's own unless the name belonged to another one, or to this one itself, before.
                used = any(name == older for older, _ in chain[:index]) or conn.execute(
                    "SELECT 1 FROM entity_names WHERE vehicle=? AND name=? AND key<>? AND since<? LIMIT 1", (vehicle, name, found[1], since)).fetchone()
                out.append((name, since if used and index else -FAR, chain[index + 1][1] if index + 1 < len(chain) else FAR))
        return out[::-1]

    def named_rows(self, conn, vehicle, names, start, end, apply_exclusions=True, damaged=None):
        """_history_rows() over every name of a sensor: the readings of (start, end], and the last one before. `names` is
        entity_names(). Each row says with "older" whether it was saved under an earlier name."""
        if len(names) == 1:
            return self._history_rows(conn, vehicle, names[0][0], start, end, apply_exclusions, damaged)
        rows, settled = {}, False  # settled: what held at the start is answered by a newer name, readable or not
        for index, (name, since, until) in enumerate(names):
            if since > end:
                continue
            last = math.nextafter(until, -FAR) if until < FAR else until
            if last <= start and settled:
                break
            found = self._history_rows(conn, vehicle, name, min(start, last), min(end, last), apply_exclusions, damaged)
            for row in found:
                if row["t"] >= since and not (row["t"] <= start and settled) and row["t"] not in rows:
                    rows[row["t"]] = {**row, "older": index > 0}
            settled = settled or self._begins_before(conn, vehicle, name, since, min(start, last))
        ordered = [rows[t] for t in sorted(rows)]
        first = max((i for i, row in enumerate(ordered) if row["t"] <= start), default=0)
        return ordered[first:]

    @staticmethod
    def _begins_before(conn, vehicle, name, since, t):
        since = max(since, -1e15)
        return any(conn.execute(f"SELECT 1 FROM {table} WHERE vehicle=? AND entity=? AND {column}<=? AND {column}>=? LIMIT 1",
                                (vehicle, name, t, since - extra)).fetchone()
                   for table, column, extra in (("readings", "t", 0), ("reading_blocks", "bucket", 3600)))

    def named_unit(self, conn, vehicle, names, end):
        """The last unit saved up to `end`, or ""."""
        for name, since, until in names:
            if since <= end:
                row = self._prior_reading(conn, vehicle, name, min(end, until), unit_only=True, damaged=[])
                if row and row["t"] >= since:
                    return row["unit"]
        return ""

    def _saved_names(self, vehicle):
        with self.connect() as db:
            return {row["key"]: row["name"] for row in db.execute("SELECT key,name FROM entity_names WHERE vehicle=? ORDER BY since,rowid", (vehicle,))}

    def save_names(self, vehicle, present, t, followed=(), other_form=None):
        """Remember the present name of each key, {key: name}. Returns {old: new} for the sensors that were renamed since.

        `other_form` {key: key} is the other way the same registry entry can be keyed (a car sensor is keyed by its unique id
        while two of the car have the same translation_key), so its history goes with it. A charging profile whose meter is one
        of `followed` names the new id from now on, in the same transaction; receipts keep the profile they were saved with."""
        from .database import encode
        moved = {}
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            for key, name in present.items():
                latest = "SELECT name,since FROM entity_names WHERE vehicle=? AND key=? ORDER BY since DESC,rowid DESC LIMIT 1"
                last = db.execute(latest, (vehicle, key)).fetchone()
                other = (other_form or {}).get(key)
                if last is None and other and (before := db.execute(latest, (vehicle, other)).fetchone()) and before["name"] == name:
                    db.execute("UPDATE entity_names SET key=? WHERE vehicle=? AND key=?", (key, vehicle, other))
                    continue
                if last is None or last["name"] != name:
                    since = 0 if last is None else max(t, last["since"] + .001)
                    db.execute("INSERT INTO entity_names(vehicle,key,name,since) VALUES(?,?,?,?)", (vehicle, key, name, since))
                    if last is not None:
                        moved[last["name"]] = name
            follow = {old: new for old, new in moved.items() if old in followed}
            row = follow and db.execute("SELECT value FROM kv WHERE vehicle=? AND key='costs'", (vehicle,)).fetchone()
            if row:
                costs, changed = json.loads(row["value"]), False
                for profile in costs.get("profiles", []):
                    if profile.get("entity") in follow and profile.get("source") != "battery":
                        profile["entity"], changed = follow[profile["entity"]], True
                if changed:
                    db.execute("UPDATE kv SET value=? WHERE vehicle=? AND key='costs'", (encode(costs), vehicle))
        return moved

    # ---- a rename from before this table: the odometer alone is found by its values, because only its readings show by
    # ---- themselves that one series continues another
    def older_odometers(self, vehicle, entity, alive, db=None):
        """([(name, end)], settled): the names the odometer had before the earliest one known, newest first, each with the time
        of the first reading under the next name. `alive(name)` says that Home Assistant still has a state for it: then it is
        another sensor. `settled` is False while the odometer has no reading yet: nothing can be compared, ask again."""
        out = []
        with self._use(db) as conn:
            names = self.entity_names(vehicle, entity, db=conn)
            seen, name = {name for name, _, _ in names}, names[-1][0]
            while True:
                first = self._first_kilometres(conn, vehicle, name)
                if first is None:
                    return out, len(names) > 1 or bool(out)
                older = self._older_odometer(conn, vehicle, entity, seen, first, alive)
                if older is None:
                    return out, True
                out.append((older, first[0]))
                seen.add(older)
                name = older

    def adopt_names(self, vehicle, entity, key, found):
        """Save what older_odometers() found, once: the lookup then knows these names like any other."""
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            for name, t in found:
                first = db.execute("SELECT rowid,since FROM entity_names WHERE vehicle=? AND key=? ORDER BY since,rowid LIMIT 1", (vehicle, key)).fetchone()
                if first is None:
                    db.execute("INSERT INTO entity_names(vehicle,key,name,since) VALUES(?,?,?,?)", (vehicle, key, entity, t))
                else:
                    db.execute("UPDATE entity_names SET since=? WHERE rowid=?", (t, first["rowid"]))
                db.execute("INSERT INTO entity_names(vehicle,key,name,since) VALUES(?,?,?,0)", (vehicle, key, name))

    def _first_kilometres(self, conn, vehicle, entity):
        """(t, km, unit) of the first real odometer reading of an entity, or None. Zero is a sensor that is not ready."""
        def usable(row):
            km, unit = kilometres(row["state"], row["unit"]), odometer_unit(row["unit"])
            return (row["t"], km, unit) if km and unit else None
        first = next(filter(None, map(usable, conn.execute(
            "SELECT t,state,unit FROM readings WHERE vehicle=? AND entity=? ORDER BY t", (vehicle, entity)))), None)
        for packed in conn.execute("SELECT bucket,data FROM reading_blocks WHERE vehicle=? AND entity=? ORDER BY bucket", (vehicle, entity)):
            if first and packed["bucket"] > first[0]:
                break
            try:
                stored = next(filter(None, map(usable, self._block(vehicle, entity, packed["bucket"], packed["data"]))), None)
            except DamagedBlock:  # the next hour is asked
                continue
            if stored:
                return min(first, stored) if first else stored
        return first

    def _older_odometer(self, conn, vehicle, entity, seen, first, alive):
        """The one archived entity of this vehicle whose readings continue in `first` = (t, km, unit), or None.

        It ended before that reading, counts in the same unit, stopped at most RENAME_KM before that value and no further than
        a car drives in the time between, and counts like an odometer. A name another key had, or that is still alive, is
        another sensor. Two such entities at the same time leave it open which one is right, so then none is taken."""
        names = set()
        for table in ("readings", "reading_blocks"):
            name = ""
            while (name := conn.execute(f"SELECT MIN(entity) FROM {table} WHERE vehicle=? AND entity>?", (vehicle, name)).fetchone()[0]) is not None:
                names.add(name)
        names -= {row["name"] for row in conn.execute(
            "SELECT name FROM entity_names WHERE vehicle=? AND key NOT IN (SELECT key FROM entity_names WHERE vehicle=? AND name=?)", (vehicle, vehicle, entity))}
        found = []
        for name in names - seen:
            last = self._last_kilometres(conn, vehicle, name)
            if last is None or last[0] >= first[0] or last[2] != first[2] or first[1] - last[1] > RENAME_KM or not _plausible(last, first) or alive(name):
                continue
            rows = self._history_rows(conn, vehicle, name, -1, last[0], apply_exclusions=False, damaged=[])
            readings = [(row["t"], km) for row in rows if (km := kilometres(row["state"], row["unit"]))]
            charges = sorted((row["s"] / 1000, FAR if row.get("live") else row["e"] / 1000)
                             for row in self.sessions(vehicle, readings[0][0], last[0], db=conn))
            if counts_like_an_odometer(readings, charges):
                found.append((last[0], readings[0][0], name))
        found.sort(reverse=True)
        return None if not found or any(end > found[0][1] for end, _, _ in found[1:]) else found[0][2]

    def _last_kilometres(self, conn, vehicle, entity):
        """(t, km, unit) of the last real reading, or None when the entity does not count kilometres or miles."""
        end = FAR
        for _ in range(50):  # a sensor that ended with many drop-outs in a row is left alone
            damaged = []
            row = self._prior_reading(conn, vehicle, entity, end, damaged=damaged)
            if row is None and damaged:
                end = math.nextafter(damaged[-1], -FAR)
                continue
            if row is None:
                return None
            km, unit = kilometres(row["state"], row["unit"]), odometer_unit(row["unit"])
            if km:
                return (row["t"], km, unit) if unit else None
            if km is None and switched(row["state"]) is not None:
                return None  # a text, or a number no odometer shows
            end = math.nextafter(row["t"], -FAR)
        return None


class EntityNames:
    """Home Assistant's side of the lookup for one vehicle: compares the names with the entity registry."""

    def __init__(self, runtime):
        self.runtime = runtime
        self.version = 0            # rises when a name changed, for results kept in memory
        self.renamed = set()        # ids Home Assistant reported as renamed since the last comparison
        self._keys = {}             # present name -> key
        self._saved = None          # {key: name} as the table holds them
        self._searched = None       # the odometer whose older names were looked for
        self._lock = asyncio.Lock()

    def _present(self, wanted):
        """({key: name}, {key: other form of the key}) of the wanted entities, and of every key the table already knows."""
        from homeassistant.helpers import entity_registry as er
        from .const import DEEPAL_PLATFORM
        registry, device = er.async_get(self.runtime.hass), getattr(self.runtime, "_device_id", None)
        own, twice = {}, set()
        for entry in er.async_entries_for_device(registry, device, include_disabled_entities=True) if device else []:
            if entry.translation_key and getattr(entry, "platform", DEEPAL_PLATFORM) == DEEPAL_PLATFORM:
                key = entry.entity_id.split(".", 1)[0] + "." + entry.translation_key
                twice |= {key} & set(own)
                own[key] = entry.entity_id
        car = {name: key for key, name in own.items()}

        def forms(entity):
            entry = registry.async_get(entity)
            if entry is None:
                return []
            unique, platform = getattr(entry, "unique_id", None), getattr(entry, "platform", None)
            outer = "|".join((entity.split(".", 1)[0], platform, str(unique))) if platform and unique else None
            tk = getattr(entry, "translation_key", None)
            key = entity.split(".", 1)[0] + "." + tk if tk and (entity in car or entity.split(".", 1)[0] + "." + tk in twice and entry.device_id == device) else None
            return [form for form in ((outer, key) if key in twice else (key, outer)) if form]
        present, other = {}, {}
        for entity in wanted:
            found = forms(entity) if entity else []
            if found:
                present[found[0]] = entity
                if len(found) > 1:
                    other[found[0]] = found[1]
        for key in self._saved:
            if key not in present and "|" in key:
                name = registry.async_get_entity_id(*key.split("|", 2))
                if name and forms(name)[:1] == [key]:
                    present[key] = name
            elif key in own and key not in twice:
                present.setdefault(key, own[key])
        return present, other

    async def sync(self, meters=(), now=None):
        """Compare the names with the registry; called on every mapping refresh. `meters` are the sensors of the charging
        profiles. Returns {old: new} of the sensors renamed since the last time, also while Companion was not running."""
        runtime = self.runtime
        now, reported, self.renamed = time.time() if now is None else now, self.renamed, set()
        try:
            if self._saved is None:
                self._saved = await runtime.hub.db("_saved_names", runtime.vehicle)
            from .const import ENERGY_KEYS, translation_key_of
            index = getattr(runtime, "_tk_index", {})  # the car's own sensor counts also while another one is chosen for its role
            own = [index.get((logical.split(".", 1)[0], translation_key_of(logical))) for logical in ENERGY_KEYS.values()]
            present, other = self._present([*own, *runtime.entities.values(), *meters])
            self._keys = {name: key for key, name in present.items()}
            if all(self._saved.get(key) == name for key, name in present.items()):
                return {}
            # A meter whose old id Home Assistant still knows is only followed when the rename was reported.
            followed = [meter for meter in meters if meter in reported or not runtime.known_entity(meter)]
            moved = await runtime.hub.db("save_names", runtime.vehicle, present, now, followed, other)
            self._saved = await runtime.hub.db("_saved_names", runtime.vehicle)
        except Exception:  # noqa: BLE001 - never block the vehicle; the next refresh compares again
            self.renamed |= reported
            _LOGGER.warning("The sensor names of %s could not be compared", runtime.vehicle, exc_info=True)
            return {}
        self._changed()
        return moved

    def _changed(self):
        self.version, self._searched = self.version + 1, None

    def _alive(self, entity):
        state = self.runtime.hass.states.get(entity)
        return state is not None and not state.attributes.get("restored")

    async def ready(self):
        """Before the first read that needs the odometer: look once for the names it had before this version."""
        entity, runtime = self.runtime.entities.get("odo"), self.runtime
        if not entity or self._searched == entity:
            return
        async with self._lock:
            if self._searched == entity:
                return
            version = self.version
            try:
                found, settled = await runtime.hub.read_history(lambda snap: snap.older_odometers(runtime.vehicle, entity, self._alive))
                if version != self.version:
                    return  # the mapping changed during the read: the next request looks again
                if found:
                    await runtime.hub.db("adopt_names", runtime.vehicle, entity, self._keys.get(entity) or "name:" + entity, found)
                    self._saved = None
                    self._changed()
            except Exception:  # noqa: BLE001 - without the older names the present one is still read
                _LOGGER.warning("The older odometer names of %s could not be read", runtime.vehicle, exc_info=True)
                return
            if settled:
                self._searched = entity

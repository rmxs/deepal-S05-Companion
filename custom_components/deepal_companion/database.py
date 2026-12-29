"""Versioned SQLite archive. All methods run on HA's executor, never its event loop."""
from __future__ import annotations

from contextlib import closing, contextmanager
from copy import deepcopy
import json
from pathlib import Path
import sqlite3
import time
from uuid import uuid4

from .const import DEFAULT_HIDDEN, DEFAULT_PROFILES, DEFAULT_PROMPT_MIN_GAIN, DEFAULT_PROMPT_RECENT, FLAG_SECTIONS, RANGES, SHARED_KEYS, VIEW_LOOK_KEYS
from .names import NameStorage, in_unit, same_unit, unit_spans
from .refuel import RefuelStorage
from .storage import HOUR, HistoryStorage
from .trips import TripStorage

UNDO_DAYS = 30  # a deleted charge can be restored for this long
HISTORY_POINT_BUDGET = 5000  # max points per entity returned by history(); longer windows are thinned


class NewerArchive(RuntimeError):
    """The archive was written by a later Companion version. It is never opened for writing."""


def encode(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def decode_config(text):
    """(config, damaged) for a stored config object. A damaged row reads as an empty object, so one bad value
    cannot block the vehicle page (DR-12). The stored row is never rewritten by a read."""
    if not text:
        return {}, True  # a stored config is always at least "{}": an empty row lost its value
    try:
        value = json.loads(text)
    except (TypeError, ValueError):
        return {}, True
    if not isinstance(value, dict):
        return {}, True
    return value, False



def thin_rows(rows, budget):
    """Keep at most about `budget` rows, always including the first and last so charts span the window."""
    if len(rows) <= budget:
        return rows
    stride = -(-len(rows) // budget)  # ceiling division
    kept = [r for i, r in enumerate(rows) if i % stride == 0]
    if kept[-1] is not rows[-1]:
        kept.append(rows[-1])
    return kept


class _Snapshot:
    """Read queries that share one connection and one SQLite read transaction (one WAL snapshot)."""

    def __init__(self, archive, db):
        self._archive, self._db = archive, db

    def sessions(self, vehicle, start=None, end=None, include_curve=False):
        return self._archive.sessions(vehicle, start, end, include_curve, db=self._db)

    def get(self, vehicle, key, default=None):
        return self._archive.get(vehicle, key, default, db=self._db)

    def pricing_inputs(self, vehicle, requests):
        return self._archive.pricing_inputs(vehicle, requests, db=self._db)

    def session_page(self, vehicle, before=None, limit=5, location="", sort="newest"):
        return self._archive.session_page(vehicle, before, limit, location, sort, db=self._db)

    def list_vehicles(self):
        return self._archive.list_vehicles(db=self._db)

    def config(self, vehicle, view=None):
        return self._archive.config(vehicle, view, db=self._db)

    def refuels(self, vehicle, start=None, end=None):
        return self._archive.refuels(vehicle, start, end, db=self._db)

    def pending_refuels(self, vehicle):
        return self._archive.pending_refuels(vehicle, db=self._db)

    def refuel_summary(self, vehicle, start, end):
        return self._archive.refuel_summary(vehicle, start, end, db=self._db)

    def fuel_average(self, vehicle, odometer_entity, missing=None, measured=None):
        return self._archive.fuel_average(vehicle, odometer_entity, db=self._db, missing=missing, measured=measured)

    def last_fuel_volumes(self, vehicle, entity, before, capacity=None):
        return self._archive.last_fuel_volumes(vehicle, entity, before, capacity, db=self._db)

    def fuel_percent_series(self, vehicle, entity, capacity):
        return self._archive.fuel_percent_series(vehicle, entity, capacity, db=self._db)

    def fuel_volume_series(self, vehicle, entity):
        return self._archive.fuel_volume_series(vehicle, entity, db=self._db)

    def history(self, vehicle, entities, start, end, units=None, paired=None):
        return self._archive.history(vehicle, entities, start, end, db=self._db, units=units, paired=paired)

    def odometer_rows(self, vehicle, names, start, end):
        return self._archive.odometer_rows(vehicle, names, start, end, db=self._db)

    def entity_names(self, vehicle, entity):
        return self._archive.entity_names(vehicle, entity, db=self._db)

    def older_odometers(self, vehicle, entity, alive):
        return self._archive.older_odometers(vehicle, entity, alive, db=self._db)

    def damaged_blocks(self, vehicle):
        return self._archive.damaged_blocks(vehicle, db=self._db)

    def trip_sources(self, vehicle, entities):
        return self._archive.trip_sources(vehicle, entities, db=self._db)

    def trip_readings(self, vehicle, sources, start, end):
        return self._archive.trip_readings(vehicle, sources, start, end, db=self._db)

    def line(self, vehicle, start, end):
        return self._archive.line(vehicle, start, end, db=self._db)

    def lines_in(self, vehicle, spans):
        return self._archive.lines_in(vehicle, spans, db=self._db)

    def summary(self, vehicle):
        return self._archive.summary(vehicle, db=self._db)


VIEW_SCHEMA = 2  # marker in a profile's config: its visibility lives in `hidden` only


def normalise_view(local):
    """Fold the three old visibility booleans into `hidden` (a union, so the card shows what it showed before)."""
    if local.get("_settings_schema") == VIEW_SCHEMA:
        return local
    local = dict(local)
    add = [section for flag, section in FLAG_SECTIONS if local.get(flag) is False]
    for flag, _ in FLAG_SECTIONS:
        local.pop(flag, None)
    if add:
        base = list(local.get("hidden", DEFAULT_HIDDEN))
        local["hidden"] = base + [section for section in add if section not in base]
    local["_settings_schema"] = VIEW_SCHEMA
    return local


class Database(RefuelStorage, TripStorage, NameStorage, HistoryStorage):
    """Connections are short-lived; the caller serializes operations with an async lock."""

    def __init__(self, path: str):
        self.path = path
        # User flags set before any vehicle row exists; written by the next ensure_vehicle (see set_user_flag).
        self._pending_user_flags = {}

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=30)
        db.row_factory = sqlite3.Row
        try:
            db.execute("PRAGMA foreign_keys=ON")
            with db:
                yield db
        finally:
            db.close()

    @contextmanager
    def _use(self, db=None):
        """Run on the caller's connection when one is given, so queries can share a snapshot."""
        if db is not None:
            yield db
        else:
            with self.connect() as own:
                yield own

    def read_snapshot(self, load):
        """Run load(snapshot) inside one read transaction on one connection.

        In WAL mode the reads see one committed state, and they neither wait for writers nor block them.
        The transaction always ends here, so the connection cannot stay open."""
        db = sqlite3.connect(self.path, timeout=30)
        db.row_factory = sqlite3.Row
        try:
            db.execute("PRAGMA query_only=ON")
            db.execute("BEGIN")
            return load(_Snapshot(self, db))
        finally:
            if db.in_transaction:
                db.execute("ROLLBACK")
            db.close()

    def initialize(self):
        Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            version = db.execute("PRAGMA user_version").fetchone()[0]
            if version > 4:  # before anything is written
                raise NewerArchive("Archive was created by a newer Companion version")
            if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table'").fetchone():
                db.execute("PRAGMA auto_vacuum=INCREMENTAL")
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript("""
                CREATE TABLE IF NOT EXISTS vehicles (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, config TEXT NOT NULL,
                    created REAL NOT NULL, revision INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS views (
                    id TEXT PRIMARY KEY, vehicle TEXT NOT NULL REFERENCES vehicles(id),
                    name TEXT NOT NULL, config TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS kv (
                    vehicle TEXT NOT NULL REFERENCES vehicles(id), key TEXT NOT NULL,
                    value TEXT NOT NULL, PRIMARY KEY(vehicle,key)
                );
                CREATE TABLE IF NOT EXISTS readings (
                    vehicle TEXT NOT NULL REFERENCES vehicles(id), entity TEXT NOT NULL,
                    t REAL NOT NULL, state TEXT NOT NULL, unit TEXT NOT NULL DEFAULT '',
                    PRIMARY KEY(vehicle,entity,t)
                );
                CREATE INDEX IF NOT EXISTS readings_time ON readings(vehicle,t);
                CREATE TABLE IF NOT EXISTS reading_blocks (
                    vehicle TEXT NOT NULL REFERENCES vehicles(id), entity TEXT NOT NULL,
                    bucket REAL NOT NULL, count INTEGER NOT NULL, data BLOB NOT NULL,
                    PRIMARY KEY(vehicle,entity,bucket)
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    id TEXT PRIMARY KEY, vehicle TEXT NOT NULL REFERENCES vehicles(id),
                    start REAL NOT NULL, end REAL NOT NULL, active INTEGER NOT NULL,
                    data TEXT NOT NULL, UNIQUE(vehicle,start)
                );
                CREATE INDEX IF NOT EXISTS sessions_time ON sessions(vehicle,start);
                CREATE TABLE IF NOT EXISTS session_costs (
                    vehicle TEXT NOT NULL REFERENCES vehicles(id),
                    session TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                    cost REAL, PRIMARY KEY(vehicle,session)
                );
                CREATE INDEX IF NOT EXISTS session_costs_order ON session_costs(vehicle,cost);
                CREATE TABLE IF NOT EXISTS reading_exclusions (
                    vehicle TEXT NOT NULL REFERENCES vehicles(id), entity TEXT NOT NULL,
                    start REAL NOT NULL, end REAL NOT NULL, created REAL NOT NULL
                );
                CREATE INDEX IF NOT EXISTS reading_exclusions_time ON reading_exclusions(vehicle,entity,start);
                -- version 3: petrol refuellings of a plug-in hybrid (refuel.py); older tables are untouched
                CREATE TABLE IF NOT EXISTS refuels (
                    id TEXT NOT NULL, vehicle TEXT NOT NULL REFERENCES vehicles(id), t REAL NOT NULL, detected REAL,
                    volume_before REAL, volume_after REAL, litres_estimated REAL, litres_corrected REAL,
                    total REAL, currency TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, quality TEXT NOT NULL,
                    dismissed INTEGER NOT NULL DEFAULT 0, deleted REAL,
                    created REAL NOT NULL, updated REAL NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY(vehicle,id)  -- ids come from the refuel time, so two cars can share one
                );
                CREATE INDEX IF NOT EXISTS refuels_time ON refuels(vehicle,t);
                -- version 4: positions of the car's own tracker while driving, only with the switch on (trips.py); private
                CREATE TABLE IF NOT EXISTS positions (
                    vehicle TEXT NOT NULL REFERENCES vehicles(id), t REAL NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
                    PRIMARY KEY(vehicle,t)
                ) WITHOUT ROWID;
                -- version 4: the names each sensor had, by its stable key (names.py)
                CREATE TABLE IF NOT EXISTS entity_names (
                    vehicle TEXT NOT NULL REFERENCES vehicles(id), key TEXT NOT NULL, name TEXT NOT NULL, since REAL NOT NULL,
                    PRIMARY KEY(vehicle,key,since)
                );
                PRAGMA user_version=4;
            """)
            if "deleted" not in {r["name"] for r in db.execute("PRAGMA table_info(sessions)")}:
                db.execute("ALTER TABLE sessions ADD COLUMN deleted REAL")  # when a user removed the charge; NULL = kept
            # Still version 4: a column that may be empty changes nothing for an older Companion, which can go on opening the archive.
            if "source" not in {r["name"] for r in db.execute("PRAGMA table_info(positions)")}:
                db.execute("ALTER TABLE positions ADD COLUMN source TEXT")  # "car" or "phone"; NULL = saved before it was known

    def ensure_vehicle(self, vehicle, name, config):
        config = {**config, "_configured_prefix": config["prefix"],
                  "_configured_battery": config["battery_entity"], "_sky_auto": True}
        # Setup appearance seeds profiles once; each profile stays independent.
        appearance = {key: config.pop(key) for key in ("car_color", "iso_wheels") if key in config}
        with self.connect() as db:
            exists = db.execute("SELECT id FROM vehicles WHERE id=?", (vehicle,)).fetchone()
            if not exists:
                db.execute("INSERT INTO vehicles(id,name,config,created) VALUES(?,?,?,?)",
                           (vehicle, name, encode(config), time.time()))
                for label in ("Mobile", "Tablet", "Energy"):
                    view_config = dict(appearance)
                    if label == "Energy":
                        view_config.update({"hidden": ["actions", "diagnostics", "charge", "costs"], "info": ["odometer", "fuel_level"]})
                    db.execute("INSERT INTO views(id,vehicle,name,config) VALUES(?,?,?,?)",
                               (uuid4().hex, vehicle, label, encode(view_config)))
                db.execute("INSERT INTO kv VALUES(?,?,?)",
                           (vehicle, "costs", encode({"profiles": deepcopy(DEFAULT_PROFILES), "sessions": {}})))
            else:
                # Options update the source entity, without overwriting appearance/settings.
                row = db.execute("SELECT config FROM vehicles WHERE id=?", (vehicle,)).fetchone()
                current, damaged = decode_config(row["config"])
                if damaged:  # the row may still be repaired by hand: only the name follows, the damaged text stays
                    db.execute("UPDATE vehicles SET name=? WHERE id=?", (name, vehicle))
                    self._flush_user_flags(db, vehicle)
                    return
                if current.get("_configured_prefix") != config["_configured_prefix"]:
                    current["prefix"] = config["prefix"]
                if current.get("_configured_battery") != config["_configured_battery"]:
                    current["battery_entity"] = config["battery_entity"]
                    current["entities"] = {**current.get("entities", {}), **config["entities"]}
                # A vehicle created before the type was stored takes the type confirmed in setup;
                # any stored choice, including an explicit "auto", is never overwritten.
                # Only an explicit Settings choice ("_powertrain_explicit") is kept; anything else,
                # including a default "auto" saved by an older version, takes the setup type.
                if not current.get("_powertrain_explicit") and config.get("powertrain") in {"auto", "phev", "ev"}:
                    current["powertrain"] = config["powertrain"]
                # The default background was black before it became Automatic: a vehicle from then that never chose one keeps black.
                if not current.get("_sky_auto"):
                    saved = db.execute("SELECT config FROM views WHERE vehicle=?", (vehicle,)).fetchall()
                    if "hero_sky" not in current and not any("hero_sky" in decode_config(r["config"])[0] for r in saved):
                        current["hero_sky"] = "off"
                    current["_sky_auto"] = True
                current["_configured_prefix"] = config["_configured_prefix"]
                current["_configured_battery"] = config["_configured_battery"]
                db.execute("UPDATE vehicles SET name=?, config=? WHERE id=?", (name, encode(current), vehicle))
            self._flush_user_flags(db, vehicle)

    def _flush_user_flags(self, db, vehicle):
        """Store flags a user set before any vehicle row existed. Read back by user, so any vehicle row holds them."""
        for key in list(self._pending_user_flags):
            db.execute("INSERT OR IGNORE INTO kv VALUES(?,?,?)", (vehicle, key, encode(True)))
            del self._pending_user_flags[key]

    def list_vehicles(self, db=None):
        with self._use(db) as db:
            views = {}  # one query for every vehicle's profiles, kept in rowid order per vehicle
            for v in db.execute("SELECT id, name, revision, vehicle FROM views ORDER BY rowid"):
                views.setdefault(v["vehicle"], []).append({"id": v["id"], "name": v["name"], "revision": v["revision"]})
            return [
                {"id": r["id"], "name": r["name"], "config": decode_config(r["config"])[0],
                 "views": views.get(r["id"], [])}
                for r in db.execute("SELECT * FROM vehicles ORDER BY created")
            ]

    def config(self, vehicle, view=None, db=None):
        with self._use(db) as db:
            car = db.execute("SELECT * FROM vehicles WHERE id=?", (vehicle,)).fetchone()
            if not car:
                raise ValueError("Unknown vehicle")
            v = db.execute("SELECT * FROM views WHERE vehicle=? AND id=?", (vehicle, view)).fetchone() if view else db.execute(
                "SELECT * FROM views WHERE vehicle=? ORDER BY rowid LIMIT 1", (vehicle,)).fetchone()
            if not v:
                raise ValueError("Unknown display profile")
            shared, damaged = decode_config(car["config"])
            # Internal source fields never reach the renderer's settings object.
            shared.pop("battery_entity", None)
            shared = {k: v for k, v in shared.items() if not k.startswith("_")}
            # Car colour and wheels became vehicle-wide: until one is saved at vehicle level, every profile
            # uses the value already chosen in the oldest profile that has one (nothing is overwritten).
            for key in (*VIEW_LOOK_KEYS, "charge_target"):  # the charging target is vehicle-wide too (the limiter reads it)
                if key not in shared:
                    for row in db.execute("SELECT config FROM views WHERE vehicle=? ORDER BY rowid", (vehicle,)):
                        local = decode_config(row["config"])[0]
                        if key in local:
                            shared[key] = local[key]
                            break
            saved_view, view_damaged = decode_config(v["config"])
            local = normalise_view(saved_view)
            local.pop("_settings_schema", None)
            result = {"vehicle_id": vehicle, "view_id": v["id"], "view_name": v["name"],
                      "revision": [car["revision"], v["revision"]],
                      "config": {**local, **shared}}
            if damaged or view_damaged:
                # Reported, not hidden: the page loads with defaults and the owner can see which part was lost.
                # The raw rows stay in the archive, so an export still has the original text.
                result["config_damaged"] = True
            return result

    def patch_config(self, vehicle, view, patch, expected_revision=None):
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            v = db.execute("SELECT * FROM views WHERE vehicle=? AND id=?", (vehicle, view)).fetchone()
            if not v:
                raise ValueError("Unknown display profile")
            car = db.execute("SELECT * FROM vehicles WHERE id=?", (vehicle,)).fetchone()
            if expected_revision is not None and [car["revision"], v["revision"]] != expected_revision:
                raise ValueError("Settings changed elsewhere. Reload before saving.")
            common = decode_config(car["config"])[0]
            original = decode_config(car["config"])[0]
            local = normalise_view(decode_config(v["config"])[0])
            for key, value in patch.items():
                if key in SHARED_KEYS:
                    common[key] = value
                    if key == "powertrain":
                        common["_powertrain_explicit"] = True
                elif key not in {"type", "vehicle_id", "view_id", "battery_entity"}:
                    local[key] = value
            if common != original:  # only shared settings invalidate every open card
                db.execute("UPDATE vehicles SET config=?,revision=revision+1 WHERE id=?", (encode(common), vehicle))
            db.execute("UPDATE views SET config=?,revision=revision+1 WHERE id=?", (encode(local), view))
        return self.config(vehicle, view)

    def view(self, vehicle, action, view=None, name="", source=None):
        with self.connect() as db:
            if not db.execute("SELECT 1 FROM vehicles WHERE id=?", (vehicle,)).fetchone():
                raise ValueError("Unknown vehicle")
            if action == "create":
                cfg = {}
                if source:
                    row = db.execute("SELECT config FROM views WHERE vehicle=? AND id=?", (vehicle, source)).fetchone()
                    if not row:
                        raise ValueError("Unknown source profile")
                    cfg = decode_config(row["config"])[0]
                view = uuid4().hex
                db.execute("INSERT INTO views(id,vehicle,name,config) VALUES(?,?,?,?)",
                           (view, vehicle, name or "New view", encode(cfg)))
            elif action == "rename":
                if not db.execute("UPDATE views SET name=? WHERE vehicle=? AND id=?", (name, vehicle, view)).rowcount:
                    raise ValueError("Unknown display profile")
            elif action == "delete":
                if db.execute("SELECT COUNT(*) FROM views WHERE vehicle=?", (vehicle,)).fetchone()[0] <= 1:
                    raise ValueError("Keep at least one display profile")
                if not db.execute("DELETE FROM views WHERE vehicle=? AND id=?", (vehicle, view)).rowcount:
                    raise ValueError("Unknown display profile")
            else:
                raise ValueError("Unknown profile action")
        return {"view_id": view}

    def get(self, vehicle, key, default=None, db=None):
        with self._use(db) as db:
            row = db.execute("SELECT value FROM kv WHERE vehicle=? AND key=?", (vehicle, key)).fetchone()
            return json.loads(row["value"]) if row else default

    def put(self, vehicle, key, value):
        with self.connect() as db:
            db.execute("INSERT INTO kv VALUES(?,?,?) ON CONFLICT(vehicle,key) DO UPDATE SET value=excluded.value",
                       (vehicle, key, encode(value)))

    def add_interrupted_shutdown(self, vehicle, event):
        """Append one interrupted shutdown to the vehicle's record, in one transaction. Writing the same event again
        (a late or repeated write) changes nothing. Kept in kv; no schema change."""
        from .health import SHUTDOWN_EVENTS, shutdown_history
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT value FROM kv WHERE vehicle=? AND key='archive_incomplete_shutdown'", (vehicle,)).fetchone()
            try:
                stored = json.loads(row["value"]) if row else None
            except ValueError:
                stored = "unreadable"
            history = shutdown_history(stored)
            if any(known.get("id") == event["id"] for known in history["events"]):
                return
            events = [*history["events"], event]
            record = {"version": 2, "at": event["at"], "write": event["write"], "events": events[-SHUTDOWN_EVENTS:],
                      "dropped": history["dropped"] + max(0, len(events) - SHUTDOWN_EVENTS)}
            db.execute("INSERT INTO kv VALUES(?,?,?) ON CONFLICT(vehicle,key) DO UPDATE SET value=excluded.value",
                       (vehicle, "archive_incomplete_shutdown", encode(record)))

    def dismiss_health(self, vehicle, ident, key):
        """Remember that the owner dismissed one health event (check id -> fingerprint). Stored in kv; no schema change."""
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT value FROM kv WHERE vehicle=? AND key='health_dismissed'", (vehicle,)).fetchone()
            current = json.loads(row["value"]) if row else {}
            if not isinstance(current, dict):
                current = {}
            current[str(ident)] = str(key)
            db.execute("INSERT INTO kv VALUES(?,?,?) ON CONFLICT(vehicle,key) DO UPDATE SET value=excluded.value",
                       (vehicle, "health_dismissed", encode(current)))
        return current

    def user_flag(self, user, name):
        """A small yes/no kept for one Home Assistant user (for example a dismissed hint). Stored in kv under a vehicle,
        read back by user and name alone."""
        with self.connect() as db:
            row = db.execute("SELECT value FROM kv WHERE key=? LIMIT 1", ("user_flag:" + name + ":" + user,)).fetchone()
            return bool(row and json.loads(row["value"]))

    def set_user_flag(self, user, name):
        """True when the flag is stored now. Before any vehicle row exists there is nothing to attach it to (kv needs
        one), so it is held in memory and written by the next ensure_vehicle instead of being lost."""
        key = "user_flag:" + name + ":" + user
        with self.connect() as db:
            if db.execute("SELECT 1 FROM kv WHERE key=? LIMIT 1", (key,)).fetchone():
                return True
            first = db.execute("SELECT id FROM vehicles ORDER BY id LIMIT 1").fetchone()
            if first:
                db.execute("INSERT INTO kv VALUES(?,?,?)", (first["id"], key, encode(True)))
                return True
        self._pending_user_flags[key] = True
        return False

    def user_layout(self, vehicle, user):
        """The Overview widget order saved by one Home Assistant user for this vehicle (None until it is saved).
        Stored per vehicle in kv, so two integration instances and two users never share a layout."""
        with self.connect() as db:
            row = db.execute("SELECT value FROM kv WHERE vehicle=? AND key=? LIMIT 1", (vehicle, "user_layout:" + user)).fetchone()
        if not row:
            return None
        try:
            value = json.loads(row["value"])
        except (ValueError, TypeError):
            return None  # an unreadable preference is treated as no preference, never as a failure
        return value if isinstance(value, dict) else None

    def set_user_layout(self, vehicle, user, value):
        with self.connect() as db:
            db.execute("INSERT INTO kv VALUES(?,?,?) ON CONFLICT(vehicle,key) DO UPDATE SET value=excluded.value",
                       (vehicle, "user_layout:" + user, encode(value)))

    def merge_user_layout(self, vehicle, user, category, order):
        """Save one responsive category of a dashboard layout, keeping the other category exactly as it is stored now.
        Layout writes are serialised by the hub's database lock (Hub.db), which holds across the read and the write, so a save
        made from a session that still holds an older copy of the other layout replaces only its own category and never rolls
        a newer saved order back."""
        key = "user_layout:" + user
        with self.connect() as db:
            row = db.execute("SELECT value FROM kv WHERE vehicle=? AND key=? LIMIT 1", (vehicle, key)).fetchone()
            current = None
            if row:
                try:
                    current = json.loads(row["value"])
                except (ValueError, TypeError):
                    current = None
            if not isinstance(current, dict) or current.get("schema_version") != 1:
                current = {"schema_version": 1, "mobile_order": [], "desktop_order": []}
            current[category + "_order"] = order
            db.execute("INSERT INTO kv VALUES(?,?,?) ON CONFLICT(vehicle,key) DO UPDATE SET value=excluded.value",
                       (vehicle, key, encode(current)))
            return current

    def sample(self, vehicle, entity, t, state, unit=""):
        with self.connect() as db:
            db.execute("INSERT OR REPLACE INTO readings VALUES(?,?,?,?,?)", (vehicle, entity, t, str(state), unit))

    def last_good_readings(self, vehicle, entities):
        """Last stored state per entity, skipping later 'unavailable' readings. Entities with no reading are left out."""
        result = {}
        with self.connect() as db:
            for entity in entities:
                for name, since, until in self.entity_names(vehicle, entity, db=db):
                    row = db.execute("SELECT state FROM readings WHERE vehicle=? AND entity=? AND state!='unavailable' AND t>=? AND t<? ORDER BY t DESC LIMIT 1",
                                     (vehicle, name, since, until)).fetchone()
                    if row:
                        result[entity] = row["state"]
                        break
        return result

    def save_costs(self, vehicle, value, expected=None):
        """Reject stale editors before they can replace another user's receipts."""
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT value FROM kv WHERE vehicle=? AND key='costs'", (vehicle,)).fetchone()
            current = json.loads(row["value"]) if row else {}
            if expected is not None and current != expected:
                raise ValueError("Charging settings changed elsewhere. Cancel changes and reload before saving.")
            db.execute("INSERT INTO kv VALUES(?,?,?) ON CONFLICT(vehicle,key) DO UPDATE SET value=excluded.value",
                       (vehicle, "costs", encode(value)))

    def record_update(self, vehicle, samples, sessions, engine, refuels=()):
        """Commit telemetry, sessions, detected refuels and restart state together, or none of them."""
        with self.connect() as db:
            for record in refuels:
                self.upsert_detected(db, vehicle, record, record.get("quality", "confirmed"), None, record.get("source", "sensor"))
            db.executemany("INSERT OR REPLACE INTO readings VALUES(?,?,?,?,?)",
                           [(vehicle, entity, t, str(state), unit) for entity, t, state, unit in samples])
            for data in sessions:
                db.execute("""INSERT INTO sessions(id,vehicle,start,end,active,data) VALUES(?,?,?,?,?,?)
                              ON CONFLICT(vehicle,start) DO UPDATE SET
                              end=excluded.end,active=excluded.active,data=excluded.data""",
                           (data["id"], vehicle, data["s"] / 1000, data["e"] / 1000, int(data["live"]), encode(data)))
                if not data["live"]:
                    self._queue_prompt(db, vehicle, data["id"])
            db.execute("INSERT INTO kv VALUES(?,?,?) ON CONFLICT(vehicle,key) DO UPDATE SET value=excluded.value",
                       (vehicle, "engine", encode(engine)))

    @staticmethod
    def _prompt_queue(db, vehicle):
        """Charges waiting for a profile, oldest first. It is kept apart from the session list so new charges never push an unanswered one out."""
        saved = db.execute("SELECT value FROM kv WHERE vehicle=? AND key='charge_prompt_queue'", (vehicle,)).fetchone()
        if saved:
            return list(json.loads(saved["value"]))
        # First use after an update: start from the latest charges, so older history does not suddenly ask.
        rows = db.execute("SELECT id FROM sessions WHERE vehicle=? AND active=0 ORDER BY start DESC LIMIT ?", (vehicle, DEFAULT_PROMPT_RECENT)).fetchall()
        return [row["id"] for row in reversed(rows)]

    @staticmethod
    def _store_prompt_queue(db, vehicle, queue):
        db.execute("INSERT INTO kv VALUES(?,?,?) ON CONFLICT(vehicle,key) DO UPDATE SET value=excluded.value",
                   (vehicle, "charge_prompt_queue", encode(queue)))  # unanswered charges are never dropped silently

    @staticmethod
    def _queue_prompt(db, vehicle, session):
        queue = Database._prompt_queue(db, vehicle)
        if session not in queue:
            Database._store_prompt_queue(db, vehicle, [*queue, session])
        elif not db.execute("SELECT 1 FROM kv WHERE vehicle=? AND key='charge_prompt_queue'", (vehicle,)).fetchone():
            Database._store_prompt_queue(db, vehicle, queue)

    def patch_costs(self, vehicle, changes, expected, validate=None):
        """Save only edited tariffs/receipts, with conflict checks scoped to those edits.

        `validate` checks the final merged state before it is written, in the same transaction."""
        if not isinstance(expected, dict) or set(expected) != set(changes):
            raise ValueError("Reload charging settings before saving")
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT value FROM kv WHERE vehicle=? AND key='costs'", (vehicle,)).fetchone()
            current = json.loads(row["value"]) if row else {"profiles": [], "sessions": {}}
            if "profiles" in changes:
                if expected["profiles"] != current["profiles"]:
                    raise ValueError("Charging profiles changed elsewhere. Reload before saving.")
                current["profiles"] = changes["profiles"]
            if "sessions" in changes:
                previous = expected["sessions"]
                if not isinstance(previous, dict) or set(previous) != set(changes["sessions"]):
                    raise ValueError("Reload charging receipts before saving")
                for ident, value in changes["sessions"].items():
                    if previous[ident] != current["sessions"].get(ident):
                        raise ValueError("This charging receipt changed elsewhere. Reload before saving.")
                    current["sessions"][ident] = value
            if validate is not None:
                current = validate(current)
            db.execute("INSERT INTO kv VALUES(?,?,?) ON CONFLICT(vehicle,key) DO UPDATE SET value=excluded.value",
                       (vehicle, "costs", encode(current)))

    def pricing_inputs(self, vehicle, requests, db=None):
        """Batch historical meter reads in one executor job/connection."""
        result = {}
        with self._use(db) as db:
            for key, entity, start, end in requests:
                end += 1e-6  # a charge ends in milliseconds: back in seconds it can round to just before its own last reading
                bad = []
                names = self.entity_names(vehicle, entity, db=db)  # an old receipt keeps the id it stored and is read by that alone
                rows = self.named_rows(db, vehicle, names, start, end, apply_exclusions=False, damaged=bad)  # billing ignores curve edits
                unit = self.named_unit(db, vehicle, names, end)
                # Part of a meter history is never integrated: the charge is priced as one without meter readings (estimated).
                # The same when a renamed meter also counts in another unit since.
                partly = bad or any(row.get("older") and not same_unit(row["unit"], unit) for row in rows)
                result[key] = {"readings": [] if partly else [[r["t"] * 1000, r["state"]] for r in rows], "unit": unit}
        return result

    def odometer_rows(self, vehicle, names, start, end, db=None):
        """[(t, state, unit)] of the odometer under all its names, with the reading before the start. Damaged hours are left out."""
        with self._use(db) as conn:
            return [(r["t"], r["state"], r["unit"]) for r in self.named_rows(conn, vehicle, names, start, end, damaged=[])]

    def _recorded_battery(self, conn, vehicle, battery, before, start, end):
        """True when the battery level was being recorded in the part of the window before `before`: it has a reading outside
        the charges, whose curves alone can come from the recorder."""
        end = min(end, before)
        charges = [(row["s"] / 1000 - 600, end if row.get("live") else row["e"] / 1000 + 600) for row in self.sessions(vehicle, start - 86400, end, db=conn)]
        rows = self.named_rows(conn, vehicle, self.entity_names(vehicle, battery, db=conn), start, end, damaged=[])
        return any(start < row["t"] < end and not any(s <= row["t"] <= e for s, e in charges) for row in rows)

    def history(self, vehicle, entities, start, end, db=None, budget=HISTORY_POINT_BUDGET, strict=False, units=None, paired=None, at=None):
        """Chart readings per entity, each with those saved under its earlier names. Hours that cannot be read are left out,
        each run of them marked with an "unavailable" point and listed under "_damaged"; strict (exports) raises DamagedBlock
        instead. `units` {entity: unit} is what the reader takes the values for: a distance saved in another unit is converted.
        `paired` (odometer, battery): kilometres under an earlier name are left out where the battery level was not recorded,
        because a day's consumption is worked out from both. `at`: see entity_names()."""
        result, damaged, spans = {}, [], {}
        with self._use(db) as conn:
            for entity in entities:
                bad = None if strict else []
                names = self.entity_names(vehicle, entity, at, db=conn)
                rows = self.named_rows(conn, vehicle, names, start, end, damaged=bad)
                if paired and entity == paired[0] and any(r.get("older") for r in rows):
                    changed = min((r["t"] for r in rows if not r.get("older")), default=end)
                    if not self._recorded_battery(conn, vehicle, paired[1], changed, start, end):
                        rows = [r for r in rows if not r.get("older")]
                wanted = (units or {}).get(entity) or (self.named_unit(conn, vehicle, names, end) if len(names) > 1 else "")
                if wanted:
                    other = unit_spans(rows, wanted)
                    if other:
                        spans[entity] = other
                    values = [(r, in_unit(r["state"], r["unit"], wanted)) for r in rows]
                    # A unit that cannot be converted: readings under the present name stay as they always were shown.
                    rows = [{**r, "state": r["state"] if state is None else state} for r, state in values if state is not None or not r.get("older")]
                gaps = []
                for hour in sorted(bad or ()):
                    if gaps and hour <= gaps[-1][1]:
                        gaps[-1][1] = hour + HOUR
                    else:
                        gaps.append([hour, hour + HOUR])
                known = {r["t"] for r in rows}
                markers = [{"lu": max(s, start), "s": "unavailable"} for s, _ in gaps if max(s, start) not in known]
                if budget:
                    rows = thin_rows(rows, max(2, budget - len(markers)))
                points = [{"lu": r["t"], "s": r["state"]} for r in rows]
                result[entity] = sorted(points + markers, key=lambda p: p["lu"]) if markers else points
                damaged += [{"entity_id": entity, "start": max(s, start), "end": min(e, end)} for s, e in gaps]
        if spans:
            result["_unit_spans"] = spans  # {entity: unit_spans()}: the reader converts the recorder's own rows of those times
        if damaged:
            result["_damaged"] = damaged  # not an entity id: readers of single entities are not affected
        return result

    def save_session(self, vehicle, data):
        with self.connect() as db:
            db.execute("""INSERT INTO sessions(id,vehicle,start,end,active,data) VALUES(?,?,?,?,?,?)
                          ON CONFLICT(vehicle,start) DO UPDATE SET
                          end=excluded.end,active=excluded.active,data=excluded.data""",
                       (data["id"], vehicle, data["s"] / 1000, data["e"] / 1000, int(data["live"]), encode(data)))
            if not data["live"]:
                self._queue_prompt(db, vehicle, data["id"])

    def import_sessions(self, vehicle, rows, entities=None):
        """Archive recovered completed charges without replacing canonical or overlapping sessions."""
        count = 0
        with self.connect() as db:
            for row in rows:
                start, end = row["s"] / 1000, row["e"] / 1000
                for role, samples in row.get("curve", {}).items():
                    entity = (entities or {}).get(role)
                    if entity and samples:
                        names = self.entity_names(vehicle, entity, db=db)
                        prior = {r["t"] for r in self.named_rows(db, vehicle, names, samples[0][0]/1000, samples[-1][0]/1000)}
                        # Use the unit the live sensor already reports, so pricing reads the curve in the same unit.
                        unit = self.named_unit(db, vehicle, names, samples[-1][0]/1000) or ("%" if role == "battery" else "A")
                        db.executemany("INSERT OR IGNORE INTO readings VALUES(?,?,?,?,?)",
                                       [(vehicle, entity, t/1000, str(value) if value is not None else "unavailable", unit) for t, value in samples if t/1000 not in prior])
                existing = db.execute("SELECT id,data FROM sessions WHERE vehicle=? AND start<=? AND end>=? LIMIT 1", (vehicle, end, start)).fetchone()
                if existing:
                    saved = json.loads(existing["data"])
                    if row.get("curve") and not saved.get("curve") and saved.get("origin") == "recorder":
                        saved["curve"] = row["curve"]
                        db.execute("UPDATE sessions SET data=? WHERE id=?", (encode(saved), existing["id"]))
                    continue
                data = {k: row[k] for k in ("s", "e", "from", "to", "kwh", "capacity")}
                # A price the browser worked out is never stored: the backend prices every session itself (pricing.calculate).
                data.update(id=uuid4().hex, live=False, origin="recorder", dc=bool(row.get("dc", False)), gap=False)
                if row.get("curve"):
                    data["curve"] = row["curve"]
                db.execute("INSERT INTO sessions(id,vehicle,start,end,active,data) VALUES(?,?,?,?,?,?)", (data["id"], vehicle, start, end, 0, encode(data)))
                count += 1
        return count

    # Charges a user removed stay in the table for UNDO_DAYS so they can be restored and so a recorder
    # import cannot bring them back; maintenance purges them afterwards.
    def _session_row(self, db, vehicle, ident):
        row = db.execute("SELECT id,data,deleted FROM sessions WHERE vehicle=? AND id=?", (vehicle, ident)).fetchone()
        if not row:
            raise ValueError("Charging session was not found")
        return row

    def delete_session(self, vehicle, ident, now=None):
        with self.connect() as db:
            row = self._session_row(db, vehicle, ident)
            if json.loads(row["data"]).get("live"):
                raise ValueError("A running charge cannot be deleted; wait until it ends")
            if row["deleted"] is None:
                db.execute("UPDATE sessions SET deleted=? WHERE vehicle=? AND id=?", (now if now is not None else time.time(), vehicle, ident))

    def restore_session(self, vehicle, ident):
        with self.connect() as db:
            self._session_row(db, vehicle, ident)
            db.execute("UPDATE sessions SET deleted=NULL WHERE vehicle=? AND id=?", (vehicle, ident))

    def deleted_sessions(self, vehicle):
        with self.connect() as db:
            rows = db.execute("SELECT data,deleted FROM sessions WHERE vehicle=? AND deleted IS NOT NULL ORDER BY deleted DESC", (vehicle,))
            result = []
            for r in rows:
                session = json.loads(r["data"])
                session.pop("curve", None)
                session["deleted"] = r["deleted"] * 1000
                result.append(session)
            return result

    def purge_deleted(self, vehicle, now=None):
        """Remove charges deleted more than UNDO_DAYS ago, with their costs index and receipts."""
        cutoff = (now if now is not None else time.time()) - UNDO_DAYS * 86400
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            rows = db.execute("SELECT id,data FROM sessions WHERE vehicle=? AND deleted IS NOT NULL AND deleted<?", (vehicle, cutoff)).fetchall()
            if not rows:
                return 0
            keys = {str(int(json.loads(r["data"])["s"] / 1000 + .5)) for r in rows}
            record = db.execute("SELECT value FROM kv WHERE vehicle=? AND key='costs'", (vehicle,)).fetchone()
            if record:
                costs = json.loads(record["value"])
                receipts = costs.get("sessions", {})
                if any(key in receipts for key in keys):
                    costs["sessions"] = {k: v for k, v in receipts.items() if k not in keys}
                    db.execute("UPDATE kv SET value=? WHERE vehicle=? AND key='costs'", (encode(costs), vehicle))
            ids = {r["id"] for r in rows}
            db.executemany("DELETE FROM session_costs WHERE vehicle=? AND session=?", [(vehicle, i) for i in ids])
            db.executemany("DELETE FROM sessions WHERE vehicle=? AND id=?", [(vehicle, i) for i in ids])
            self._store_prompt_queue(db, vehicle, [ident for ident in self._prompt_queue(db, vehicle) if ident not in ids])
            return len(rows)

    def set_session_mode(self, vehicle, ident, dc):
        """Correct a charge recorded with the wrong type (a false DC reading after an AC charge)."""
        with self.connect() as db:
            row = self._session_row(db, vehicle, ident)
            session = json.loads(row["data"])
            session["dc"] = bool(dc)
            db.execute("UPDATE sessions SET data=? WHERE vehicle=? AND id=?", (encode(session), vehicle, ident))
            session.pop("curve", None)
            return session

    def exclude_readings(self, vehicle, entities, start, end, now=None):
        """Hide current readings in a time range from every curve, under every name the sensors had and under those the charges
        in that range were recorded with. Battery readings are never excluded."""
        with self.connect() as db:
            wanted = [name for entity in entities if entity for name, _, _ in self.entity_names(vehicle, entity, db=db)]
            for session in self.sessions(vehicle, start, end, db=db):
                recorded = session.get("curve_entities") or {}
                wanted += [name for role in ("ac", "dc") if recorded.get(role)
                           for name, _, _ in self.entity_names(vehicle, recorded[role], session["s"] / 1000, db=db)]
            entities = list(dict.fromkeys(wanted))
            if not entities:
                raise ValueError("No charging current sensor to edit")
            created = now if now is not None else time.time()
            for entity in entities:
                db.execute("INSERT INTO reading_exclusions VALUES(?,?,?,?,?)", (vehicle, entity, start, end, created))  # raw readings are kept

    def session_curve(self, vehicle, ident, entities, db=None, budget=HISTORY_POINT_BUDGET, strict=False):
        with self._use(db) as conn:
            row = conn.execute("SELECT data FROM sessions WHERE vehicle=? AND id=?", (vehicle, ident)).fetchone()
            if not row:
                raise ValueError("Charging session was not found")
            session = json.loads(row["data"])
            series, damaged = {}, False
            for role, entity in session.get("curve_entities", entities).items():
                if entity:
                    # The charge keeps the id it started with; the sensor can have been renamed while it ran.
                    at = session["s"] / 1000 if "curve_entities" in session else None
                    found = self.history(vehicle, [entity], session["s"]/1000, session["e"]/1000, db=conn, budget=budget, strict=strict, at=at)
                    series[role], damaged = found.get(entity, []), damaged or "_damaged" in found
        for role, readings in session.get("curve", {}).items():
            if readings:
                series[role] = [{"lu": t/1000, "s": value} for t, value in readings]
        mode = ("DC" if session["dc"] else "AC") if isinstance(session.get("dc"), bool) else None
        return {"series": series, "start": session["s"], "end": session["e"], "session_id": session["id"], "mode": mode,
                **({"gap": True} if session.get("gap") else {}), **({"damaged": True} if damaged else {})}

    def reading_unit(self, vehicle, entity, end=None):
        with self.connect() as db:
            row = self._prior_reading(db, vehicle, entity, end if end is not None else time.time(), unit_only=True, damaged=[])
            return row["unit"] if row else ""

    def sessions(self, vehicle, start=None, end=None, include_curve=False, db=None):
        with self._use(db) as db:
            rows = db.execute("SELECT data FROM sessions WHERE vehicle=? AND deleted IS NULL AND end>=? AND start<=? ORDER BY start",
                              (vehicle, start if start is not None else 0, end if end is not None else time.time() + 86400))
            result = [json.loads(r["data"]) for r in rows]
            if not include_curve:
                for session in result:
                    session.pop("curve", None)  # Curve data is fetched only when opened.
            return result

    def index_session_costs(self, vehicle, rows):
        with self.connect() as db:
            db.execute("DELETE FROM session_costs WHERE vehicle=?", (vehicle,))
            db.executemany("INSERT INTO session_costs VALUES(?,?,?)", [(vehicle, row["id"], row["pricing"].get("cost")) for row in rows])

    def session_page(self, vehicle, before=None, limit=5, location="", sort="newest", db=None):
        with self._use(db) as db:
            record = db.execute("SELECT value FROM kv WHERE vehicle=? AND key='costs'", (vehicle,)).fetchone()
            settings = json.loads(record["value"]) if record else {}
            locations = {p["id"]: p.get("name") or p["id"] for p in settings.get("profiles", [])}
            assigned, matching = [], []
            for key, assignment in settings.get("sessions", {}).items():
                profile = assignment.get("profile", {})
                ident = profile.get("id")
                if not key.isdigit() or not ident:
                    continue
                assigned.append(int(key))
                locations.setdefault(ident, "Manual charge" if ident == "manual" else profile.get("name") or ident)
                if ident == location:
                    matching.append(int(key))
            where, params = "s.vehicle=? AND s.deleted IS NULL", [vehicle]
            if location:
                where += " AND CAST(s.start+0.5 AS INTEGER) " + ("NOT IN" if location == "__unset__" else "IN") + " (SELECT value FROM json_each(?))"
                params.append(encode(assigned if location == "__unset__" else matching))
            total = db.execute("SELECT COUNT(*) FROM sessions s WHERE " + where, params).fetchone()[0]
            cursor, cursor_params, join, extra = "", [], "", "NULL sort_cost"
            if sort in {"highest", "lowest"}:
                join = " LEFT JOIN session_costs c ON c.vehicle=s.vehicle AND c.session=s.id"
                extra = "c.cost sort_cost"
                order = "c.cost IS NULL,c.cost " + ("DESC" if sort == "highest" else "ASC") + ",s.start DESC"
                if before is not None:
                    if before["cost"] is None:
                        cursor, cursor_params = " AND c.cost IS NULL AND s.start<?", [before["start"] / 1000]
                    else:
                        op = "<" if sort == "highest" else ">"
                        cursor = " AND (c.cost IS NULL OR c.cost" + op + "? OR (c.cost=? AND s.start<?))"
                        cursor_params = [before["cost"], before["cost"], before["start"] / 1000]
            else:
                order = "s.start " + ("ASC" if sort == "oldest" else "DESC")
                if before is not None:
                    cursor = " AND s.start" + (">" if sort == "oldest" else "<") + "?"
                    cursor_params = [before / 1000]
            records = list(db.execute("SELECT s.data," + extra + " FROM sessions s" + join + " WHERE " + where + cursor + " ORDER BY " + order + " LIMIT ?", (*params, *cursor_params, limit+1)))
        rows = [json.loads(record["data"]) for record in records[:limit]]
        for session in rows:
            session.pop("curve", None)
        next_before = None
        if rows and len(records) > limit:
            next_before = {"start": rows[-1]["s"], "cost": records[limit-1]["sort_cost"]} if sort in {"highest","lowest"} else rows[-1]["s"]
        return {"rows": rows, "total": total, "has_more": len(records) > limit,
                "locations": [{"id": ident, "name": name} for ident, name in sorted(locations.items(), key=lambda item: item[1].casefold())],
                "next_before": next_before}

    def summary(self, vehicle, db=None):
        """Completed count and delivered energy without decoding the whole history.

        The count and the kWh sum stay in SQLite; only the few live sessions are decoded (the card shows the open one).
        The where-clause is the one sessions() uses, so the result is the same.
        """
        with self._use(db) as db:
            limit = time.time() + 86400
            completed, energy = db.execute(
                "SELECT COUNT(*), COALESCE(SUM(CAST(json_extract(data,'$.kwh') AS REAL)),0) FROM sessions "
                "WHERE vehicle=? AND deleted IS NULL AND end>=0 AND start<=? AND CAST(json_extract(data,'$.live') AS INTEGER)=0",
                (vehicle, limit)).fetchone()
            live = db.execute(
                "SELECT data FROM sessions WHERE vehicle=? AND deleted IS NULL AND end>=0 AND start<=? "
                "AND CAST(json_extract(data,'$.live') AS INTEGER)=1 ORDER BY start", (vehicle, limit))
            active = held = None
            for record in live:
                session = json.loads(record["data"])
                if session.get("held"):
                    if held is None:
                        held = session
                elif active is None:
                    active = session
                if active is not None and held is not None:
                    break
        return {"sessions": completed, "active": active, "held": held, "battery_kwh": round(energy or 0, 4)}

    @staticmethod
    def _dismissed_prompts(db, vehicle, user):
        saved = db.execute("SELECT value FROM kv WHERE vehicle=? AND key=?", (vehicle, "charge_prompt_dismissed:" + user)).fetchone()
        value = json.loads(saved["value"]) if saved else []
        return list(value) if isinstance(value, list) else [value]  # older versions stored one id

    @staticmethod
    def _charge_prompt(db, vehicle, user):
        """The oldest recent charge that still needs a profile; the rest follow once it is answered."""
        car = db.execute("SELECT config FROM vehicles WHERE id=?", (vehicle,)).fetchone()
        settings = json.loads(car["config"]) if car else {}
        def setting(key, default):
            value = settings.get(key)
            low, high = RANGES[key]
            return value if not isinstance(value, bool) and isinstance(value, (int, float)) and low <= value <= high else default
        minimum = setting("charge_prompt_min_gain", DEFAULT_PROMPT_MIN_GAIN)
        recent = int(setting("charge_prompt_recent", DEFAULT_PROMPT_RECENT))
        queue = Database._prompt_queue(db, vehicle)
        rows = [db.execute("SELECT data FROM sessions WHERE vehicle=? AND id=? AND deleted IS NULL", (vehicle, ident)).fetchone() for ident in queue]
        rows = [row for row in rows if row]
        if not rows:
            return None
        dismissed = set(Database._dismissed_prompts(db, vehicle, user))
        costs = db.execute("SELECT value FROM kv WHERE vehicle=? AND key='costs'", (vehicle,)).fetchone()
        value = json.loads(costs["value"]) if costs else {}
        pending = []
        for row in rows:  # oldest first, as queued
            session = json.loads(row["data"])
            before, after = session.get("from"), session.get("to")
            if (session.get("gap") or session.get("live") or not isinstance(before, (int, float)) or not isinstance(after, (int, float))
                    or not 0 <= before < after <= 100 or after - before < minimum):
                continue
            if session["id"] in dismissed:
                continue
            assignment = value.get("sessions", {}).get(str(int(session["s"] / 1000 + .5)), {})
            if assignment.get("profile", {}).get("id"):
                continue
            pending.append(session)
        pending = pending[:recent]  # the setting limits how many wait in line; the rest stay queued
        if not pending:
            return None
        session = pending[0]
        return {**{key: session.get(key) for key in ("id", "s", "e", "from", "to", "kwh", "live")},
                "gain": session["to"] - session["from"], "more": len(pending) - 1,
                "profiles": [{key: profile.get(key) for key in ("id", "name", "free", "price", "default")}
                             for profile in value.get("profiles", [])]}

    def schema_version(self):
        with self.connect() as db:
            return db.execute("PRAGMA user_version").fetchone()[0]

    def charge_prompt(self, vehicle, user):
        with self.connect() as db:
            return self._charge_prompt(db, vehicle, user)

    def dismiss_charge_prompt(self, vehicle, user, session):
        with self.connect() as db:
            prompt = self._charge_prompt(db, vehicle, user)
            if not prompt or prompt["id"] != session:
                return
            # Keep a dismissal for as long as its charge is still queued, so it can never reappear.
            queued = set(self._prompt_queue(db, vehicle))
            dismissed = list(dict.fromkeys(s for s in [*self._dismissed_prompts(db, vehicle, user), session] if s in queued))
            db.execute("INSERT INTO kv VALUES(?,?,?) ON CONFLICT(vehicle,key) DO UPDATE SET value=excluded.value",
                       (vehicle, "charge_prompt_dismissed:" + user, encode(dismissed)))

    def assign_charge_profile(self, vehicle, session, profile):
        """Snapshot one profile atomically without replacing other assignments."""
        with self.connect() as db:
            row = db.execute("SELECT data FROM sessions WHERE vehicle=? AND id=?", (vehicle, session)).fetchone()
            costs = db.execute("SELECT value FROM kv WHERE vehicle=? AND key='costs'", (vehicle,)).fetchone()
            value = json.loads(costs["value"]) if costs else {}
            selected = next((p for p in value.get("profiles", []) if p.get("id") == profile), None)
            if not row or selected is None:
                raise ValueError("Charging session or profile was not found")
            charge = json.loads(row["data"])
            key = str(int(charge["s"] / 1000 + .5))
            if value.get("sessions", {}).get(key, {}).get("profile", {}).get("id"):
                raise ValueError("This charging session already has a profile. Refresh to see its saved cost.")
            value.setdefault("sessions", {})[key] = {"start": charge["s"], "capacity": charge.get("capacity"),
                                                    "profile": deepcopy(selected), "energy": None, "total": None}
            db.execute("INSERT INTO kv VALUES(?,?,?) ON CONFLICT(vehicle,key) DO UPDATE SET value=excluded.value",
                       (vehicle, "costs", encode(value)))
            self._store_prompt_queue(db, vehicle, [i for i in self._prompt_queue(db, vehicle) if i != session])

    def reprice_sessions(self, vehicle, profile_id, since, expected_profile):
        """Give past charges of one profile its current price and Free setting (the "Apply to past charges" action).

        Each assignment keeps a copy of its profile, so a later tariff change never re-prices old charges by itself.
        This sets price and free in that copy for the charges of `profile_id` that started at or after `since` (milliseconds).
        A charge with a total paid typed in by hand, or a manual charge, is left untouched. `expected_profile` is the
        profile as the editor saw it: when another dashboard changed it since, nothing is written. Returns the count."""
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT value FROM kv WHERE vehicle=? AND key='costs'", (vehicle,)).fetchone()
            value = json.loads(row["value"]) if row else {"profiles": [], "sessions": {}}
            current = next((p for p in value.get("profiles", []) if p.get("id") == profile_id), None)
            if current is None or profile_id == "manual":
                raise ValueError("Charging session or profile was not found")
            if expected_profile != current:
                raise ValueError("Charging profiles changed elsewhere. Reload before saving.")
            # Only the price and Free change: a charge keeps the sensor, source and efficiency it was measured with.
            # The selection is the one the editor counts and asks about (energy.js repriceList), so the confirmed count
            # is the updated count.
            price, free = current.get("price"), bool(current.get("free"))
            count = 0
            for key, record in value.get("sessions", {}).items():
                copy = record.get("profile") or {}
                if copy.get("id") != profile_id or record.get("total") is not None:
                    continue
                if int(key) * 1000 < since:  # the key is the charge start in seconds
                    continue
                if bool(copy.get("free")) != free or copy.get("price") != price:
                    copy["price"], copy["free"] = price, free
                    count += 1
            if count:
                db.execute("INSERT INTO kv VALUES(?,?,?) ON CONFLICT(vehicle,key) DO UPDATE SET value=excluded.value",
                           (vehicle, "costs", encode(value)))
            return count

    def export(self, vehicle):
        cars = [v for v in self.list_vehicles() if v["id"] == vehicle]
        if not cars:
            raise ValueError("Unknown vehicle")
        with self.connect() as db:  # one connection for the whole export, so curves are read from one snapshot
            views = [{"id": r["id"], "name": r["name"], "config": json.loads(r["config"])}
                     for r in db.execute("SELECT * FROM views WHERE vehicle=?", (vehicle,))]
            sessions = self.sessions(vehicle, include_curve=True, db=db)
            for session in sessions:
                if session.get("curve_entities"):
                    saved = self.session_curve(vehicle, session["id"], {}, db=db, budget=None, strict=True)  # exports keep every point
                    session["curve"] = {role: [[point["lu"]*1000, point["s"]] for point in series]
                                        for role, series in saved["series"].items()}
            # Fuel refuellings, as the card's history shows them (not deleted, not dismissed). Version 1 stays: an older
            # import ignores the key, and a file without it still imports.
            refuels = self.refuels(vehicle, 0, time.time() + 86400, include_removed=False, db=db)
        return {"format": "deepal_companion", "version": 1, "exported": time.time(),
                "vehicle": cars[0], "views": views, "costs": self.get(vehicle, "costs", {}),
                "sessions": sessions, "refuels": refuels,
                "notifications": self.get(vehicle, "local_notifications", {"enabled": False, "rules": []}),
                "notification_history": self.get(vehicle, "local_notification_history", [])}

    def backup(self, target):
        """SQLite backup includes committed WAL data and produces a consistent snapshot."""
        with self.connect() as db:
            with closing(sqlite3.connect(target)) as destination:
                db.backup(destination)

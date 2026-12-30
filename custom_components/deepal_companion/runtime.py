"""HA state subscriptions, entity resolution and serialized archive writes."""
from __future__ import annotations

import asyncio
from copy import deepcopy
from datetime import timedelta
import json
import logging
import sqlite3
import time
from uuid import uuid4

from homeassistant.core import callback
from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_track_state_change_event, async_track_time_interval
from homeassistant.util import dt as dt_util

from .charging import ChargingEngine, OFFLINE_LIMIT, number
from .const import CAR_LOG_SIGNAL, DEEPAL_PLATFORM, DEFAULT_SPIKE_JUMP, ENERGY_KEYS, RANGES, SIGNAL, expected_entity, translation_key_of, update_floor, vehicle_entity
from .names import EntityNames
from .pricing import calculate
from . import refuel as refuel_mod
from .health import BACKLOG_LIMIT

_LOGGER = logging.getLogger(__name__)

QUEUE_SOFT_LIMIT = 2000   # above this, heartbeats and readings the charging engine does not use are dropped
QUEUE_HARD_LIMIT = 20000  # absolute ceiling for the archive queue
WRITE_ATTEMPTS = 4        # a failing archive write is tried this many times when the error looks temporary
WRITE_RETRY_DELAY = 0.5   # seconds before the first retry; doubles each time
NO_VALUE = {"unavailable", "unknown", "none", ""}
TRANSIENT_WRITE_ERRORS = (sqlite3.OperationalError, OSError)  # locked or busy database, disk hiccups
ENGINE_ROLES = ("batt", "ac", "dc", "charging", "cloud")  # readings the charging engine decides on


def usable(value):
    return value is not None and str(value).strip().lower() not in NO_VALUE


class BoundedQueue(asyncio.Queue):
    """Archive queue with a ceiling. When it is full, heartbeats and readings of sensors the charging engine
    does not use are dropped first; charging-relevant readings are dropped only at the hard limit."""

    def __init__(self, soft, hard, critical):
        super().__init__()
        self.soft, self.hard, self.critical, self.dropped = soft, hard, critical, 0

    def _put(self, item):
        size = len(self._queue)
        if size >= self.soft:
            critical = self.critical()
            victim = next((i for i, queued in enumerate(self._queue)
                           if queued is not None and (queued[1] is None or queued[1] not in critical)), None)
            if victim is None and size >= self.hard:
                victim = next((i for i, queued in enumerate(self._queue) if queued is not None), None)
            if victim is not None:
                del self._queue[victim]
                self._unfinished_tasks -= 1
                self.dropped += 1
        self._queue.append(item)


class VehicleRuntime:
    def __init__(self, hub, entry):
        self.hub, self.hass, self.entry = hub, hub.hass, entry
        self.vehicle = entry.unique_id
        self.unsubs = []
        self.queue = BoundedQueue(QUEUE_SOFT_LIMIT, QUEUE_HARD_LIMIT, self._critical_entities)
        self._reported_drops = 0
        self._seen = {}  # role -> last state a sensor reported; lets a good value survive a temporary 'unavailable'
        self._lost = {}  # role -> time its sensor became unavailable; a carried-over value expires after OFFLINE_LIMIT
        self._expired_since = None  # start of the outage when a carried-over value has expired
        self.worker = None
        self.stop_timeout = 4  # seconds the archive worker gets to finish before unload cancels it
        self.engine = None
        self.entities = {}
        self.last_states = {}
        self.charger_entities = set()
        self.price_cache = {}
        self._pricing_lock = asyncio.Lock()
        self._summary_revision = 0
        self.signal_revision = 0  # bumped by every change a card has to fetch (settings, costs, a finished charge); plain recordings do not bump it
        self._refresh_lock = asyncio.Lock()
        self._summary_cache = None
        self._summary_flight = None  # the one summary calculation that may be running
        self._priced_flights = {}
        self._summary_failure_logged = False
        self._last_signal = 0
        self._next_maintenance = 0
        self._stopped = False
        self._worker_failures = 0
        self._tick_pending = False  # one heartbeat tick may wait in the queue at a time
        self._backlog_high = False
        self._refresh_task = None
        self._device_id = None
        self._tk_index = {}  # (domain, translation_key) -> entity id on the vehicle's device, rebuilt on every refresh
        self.device_entities = []  # Deepal Alternative entities of the vehicle's device, for the Health sensor list
        self.names = EntityNames(self)  # the names each sensor had, for every read of saved data
        self._resolved = {}  # logical id -> registry match ("" for none), cleared on every refresh
        self.refresh_delay = 2  # seconds of registry quiet time before mappings are rebuilt
        self.degraded_reason = None
        self.interrupted_shutdown = None  # the marker of a previous run that did not drain: kept, never cleared automatically
        self._inflight = None  # the archive write currently running in the executor, if any
        self.incomplete_wait = 8  # extra seconds, after an incomplete drain, for that write to finish (proposed; owner to confirm)
        self.marker_timeout = 4  # seconds allowed for the interrupted-shutdown marker; it bypasses hub.db's lock on purpose
        self._refuel_recovery = None  # the one-time refuel history recovery, started once per run when detection is on

    async def start(self) -> None:
        opts = {**self.entry.data, **self.entry.options}
        registry = er.async_get(self.hass)
        anchor = registry.async_get(opts["battery_entity"]) or next(
            (e for e in registry.entities.values() if e.id == self.entry.unique_id), None)
        battery = anchor.entity_id if anchor else opts["battery_entity"]
        config = {"prefix": opts["prefix"], "battery_entity": battery,
                  "entities": {"sensor.battery_level": battery}}
        for key in ("powertrain", "drive", "car_color", "iso_wheels"):
            if key in opts:
                config[key] = opts[key]
        await self.hub.db("ensure_vehicle", self.vehicle, opts["name"], config)
        self.engine = ChargingEngine(await self.hub.db("get", self.vehicle, "engine"))
        for event in list(self._unsaved_shutdowns()):  # a record that could not be written before a reload
            try:
                await self.hub.db("add_interrupted_shutdown", self.vehicle, event)
                self._forget_shutdown(event)
            except Exception:  # noqa: BLE001 - kept for the next start; it never stops this one
                _LOGGER.warning("Companion for %s still cannot record an interrupted shutdown", self.vehicle, exc_info=True)
        try:
            marker = await self.hub.db("get", self.vehicle, "archive_incomplete_shutdown")
        except ValueError:
            marker = "unreadable"
        self.interrupted_shutdown = marker
        if self.interrupted_shutdown is not None:
            # Kept and surfaced in Health; it is never cleared automatically, because a later clean start or a
            # structural check cannot prove that the readings written before the interruption were all saved.
            _LOGGER.warning("Companion for %s found a record of an interrupted shutdown; Health reports the archive as unverified",
                            self.vehicle)
        await self.refresh()
        self.worker = self.hass.async_create_background_task(self._work(), "Deepal Companion archive " + self.vehicle)
        self.unsubs.append(async_track_time_interval(self.hass, self._tick, timedelta(minutes=1)))
        self.unsubs.append(self.hass.bus.async_listen(er.EVENT_ENTITY_REGISTRY_UPDATED, self._registry_event))
        self._stop_unsub = self.hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP, self._shutdown)
        self.unsubs.append(self._stop_unsub)
        self._tick(dt_util.utcnow())
        from .plan_health import PlanLog
        self.plan_log = PlanLog(self)
        await self.plan_log.start()
        from .car_log import CarLog
        self.car_log = CarLog(self)
        try:
            await self.car_log.start()
        except Exception:  # the log must never block the vehicle
            _LOGGER.exception("Car log for %s could not start", self.vehicle)
        from .trips import Trips
        from .phone_position import PhonePosition
        self.phone = PhonePosition(self)  # before the trips: their lines follow its tracker
        self.trips = Trips(self)
        try:
            await self.trips.start()
        except Exception:  # trips must never block the vehicle
            _LOGGER.exception("Trips for %s could not start", self.vehicle)
        from .notifications import NotificationEngine
        self.notifications = NotificationEngine(self)
        await self.notifications.start()
        from .maintenance import Maintenance
        self.maintenance = Maintenance(self)
        try:
            await self.maintenance.start()
        except Exception:  # maintenance must never block the vehicle
            _LOGGER.exception("Maintenance for %s could not start", self.vehicle)
            self.maintenance = None
        from .preconditioning import Preconditioning
        self.preconditioning = Preconditioning(self)
        try:
            await self.preconditioning.start()
        except Exception:  # never block the vehicle when preconditioning data cannot load
            _LOGGER.exception("Preconditioning for %s could not start", self.vehicle)
        from .charger_limit import ChargerLimit
        self.charger_limit = ChargerLimit(self)
        try:
            await self.charger_limit.start()
        except Exception:  # never block the vehicle when the charger limit cannot start
            _LOGGER.exception("Charger limit for %s could not start", self.vehicle)
        from .departure import Departure
        self.departure = Departure(self)  # after the cabin and the charger limit: it uses both
        try:
            await self.departure.start()
        except Exception:  # never block the vehicle when a saved departure cannot load
            _LOGGER.exception("Departure for %s could not start", self.vehicle)
            self.departure = None
        from .valet import Valet
        self.valet = Valet(self)  # after the notifications: it sends through the existing engine
        try:
            await self.valet.start()
        except Exception:  # never block the vehicle when a saved Valet session cannot load
            _LOGGER.exception("Valet for %s could not start", self.vehicle)
            self.valet = None

    async def _shutdown(self, _event):
        # A fired listen_once listener is already removed by Home Assistant; unsubscribing it again logs an error.
        stop_unsub = getattr(self, "_stop_unsub", None)
        if stop_unsub in self.unsubs:
            self.unsubs.remove(stop_unsub)
        await self.stop()

    async def refresh(self) -> None:
        # One refresh at a time: a slower earlier call can no longer finish after a newer one and overwrite its mapping.
        async with self._refresh_lock:
            await self._refresh_unlocked()

    async def _refresh_unlocked(self) -> None:
        self._summary_revision += 1
        cfg = (await self.hub.db("config", self.vehicle))["config"]
        if self._stopped:
            return
        self.config = cfg
        registry = er.async_get(self.hass)
        anchor = registry.async_get(self.entities.get("batt", self.entry.options.get("battery_entity", self.entry.data["battery_entity"]))) or next(
            (e for e in registry.entities.values() if e.id == self.entry.unique_id), None)
        # After a rename the saved anchor id is gone: keep the vehicle device found on the last refresh.
        device_id = anchor.device_id if anchor and anchor.device_id else self._device_id
        candidates = er.async_entries_for_device(registry, device_id, include_disabled_entities=True) if device_id else []
        self._device_id = device_id
        index, device_entities = {}, []
        for e in candidates:
            if getattr(e, "platform", DEEPAL_PLATFORM) != DEEPAL_PLATFORM:
                continue
            disabled = getattr(e, "disabled_by", None)
            device_entities.append({"entity_id": e.entity_id, "translation_key": getattr(e, "translation_key", None),
                                    "disabled_by": getattr(disabled, "value", disabled) if disabled else None,
                                    "name": getattr(e, "name", None) or getattr(e, "original_name", None)})
            if e.translation_key:
                index.setdefault((e.entity_id.split(".", 1)[0], e.translation_key), e.entity_id)
        self.device_entities = device_entities
        since = time.time()  # taken before the new names are in use: every reading under them is later
        self._tk_index, self._resolved = index, {}
        self.entities = {role: self.resolve_entity(key) for role, key in ENERGY_KEYS.items()}
        # Petrol range is archived only for plug-in hybrids; electric cars keep the same entity set as before.
        if self.has_fuel():
            self.entities["fuel_range"] = self.resolve_entity("sensor.fuel_range")
        # Optional live timer follows the same vehicle and user entity mappings.
        remaining_suffixes = ("remaining_charge_time_h_mm", "remaining_charge_time_hhmm", "remaining_charge_time_formatted", "remaining_charge_time")
        mapped = next((cfg.get("entities", {}).get("sensor." + suffix) for suffix in remaining_suffixes
                       if self.known_entity(cfg.get("entities", {}).get("sensor." + suffix))), None)
        direct = next((entity for entity in (expected_entity(cfg, "sensor." + suffix) for suffix in remaining_suffixes) if self.hass.states.get(entity)), None)
        match = next((index[("sensor", suffix)] for suffix in remaining_suffixes if ("sensor", suffix) in index), None)
        self.live_entities = {"remaining": mapped or direct or match}
        costs = await self.hub.db("get", self.vehicle, "costs", {})
        if self._stopped:
            return
        meters = [p["entity"] for p in costs.get("profiles", []) if p.get("entity") and p.get("source") != "battery"]
        moved = await self.names.sync(meters, since)
        if self._stopped:
            return
        if moved.keys() & set(meters):  # the charging profiles follow a renamed meter; receipts keep the id they stored
            costs = await self.hub.db("get", self.vehicle, "costs", {})
            self.signal_revision += 1
            async_dispatcher_send(self.hass, SIGNAL, self.vehicle)
        profiles = list(costs.get("profiles", [])) + [r.get("profile", {}) for r in costs.get("sessions", {}).values()]
        self.charger_entities = {p["entity"] for p in profiles if p.get("entity") and p.get("source") != "battery"}
        if hasattr(self, "state_unsub"):
            self.state_unsub()
        ids = list(set(self.entities.values()) | self.charger_entities)
        self.state_unsub = async_track_state_change_event(self.hass, ids, self._event)
        if getattr(self, "plan_log", None) is not None:
            self.plan_log.refresh()
        if getattr(self, "car_log", None) is not None:
            self.car_log.refresh()
        if getattr(self, "valet", None) is not None:
            self.valet.refresh()
        if getattr(self, "trips", None) is not None:
            self.trips.refresh()
        if getattr(self, "phone", None) is not None:
            self.phone.configure()
        try:
            good = await self.hub.db("last_good_readings", self.vehicle, [e for e in self.entities.values() if e])
            if self._stopped:
                return
            for role, entity in self.entities.items():
                if usable(good.get(entity)):
                    self._seen.setdefault(role, good[entity])
        except Exception:  # seeding is a convenience; the live readings still work without it
            _LOGGER.debug("Could not restore last good readings for %s", self.vehicle, exc_info=True)
        self._start_refuel_recovery()

    REFUEL_KEYS = {"level": "refuel_pct", "volume": "refuel"}  # engine state key of each source's detector

    def _refuel_source(self):
        """(source, state key, entity, reader, record source) of the one refuel detector of this car: the fuel level (%)
        times the tank capacity, or the fuel volume sensor in litres (the default) (setting refuel_source)."""
        source = refuel_mod.fuel_source(self.config)
        if source == "volume":
            return source, "refuel", self.entities.get("volume"), refuel_mod.reading, "sensor"
        capacity = refuel_mod.tank_litres(self.config)
        return (source, "refuel_pct", self.entities.get("fuel"),
                lambda value, unit: refuel_mod.percent_reading(value, unit, capacity), refuel_mod.PERCENT)

    def refuel_enabled(self):
        """Refuelling detection runs for a plug-in hybrid with an entity for the chosen fuel source, unless the user
        turned it off."""
        return bool(self._refuel_source()[2]) and self.config.get("refuel_detection") is not False and self.has_fuel()

    def _start_refuel_recovery(self):
        """Once per vehicle: look for refuels in the archived readings of the chosen fuel source (last twelve months)."""
        if self._refuel_recovery is not None or self._stopped or not self.refuel_enabled():
            return
        self._refuel_recovery = self.hass.async_create_background_task(self._recover_refuels(), "Deepal Companion refuel history " + self.vehicle)

    async def _recover_refuels(self):
        """One pass per car (flag HISTORY_FLAG), with the source chosen at that time. A later source switch never
        reads the history again. The archive and Home Assistant's recorder are merged. Archive reads run in a snapshot
        (no archive lock), detection in the executor, then a short write."""
        try:
            if await self.hub.db("get", self.vehicle, refuel_mod.HISTORY_FLAG) is not None:
                return
            source, _, entity, _, record_source = self._refuel_source()
            capacity = None if source == "volume" else refuel_mod.tank_litres(self.config)
            if source == "volume":
                archived = await self.hub.read_db(lambda snap: snap.fuel_volume_series(self.vehicle, entity))
                mapped = bool(self.config.get("entities", {}).get("sensor.fuel_volume")) or self.hass.states.get(entity) is not None
            else:
                archived = await self.hub.read_db(lambda snap: snap.fuel_percent_series(self.vehicle, entity, capacity))
                mapped = self.hass.states.get(entity) is not None
            recorded = await self._recorder_series(entity, capacity)
            series = refuel_mod.merge_series(recorded, archived)
            records = await self.hass.async_add_executor_job(refuel_mod.history_records, series, source == "level")
            added = await self.hub.db("store_recovered_refuels", self.vehicle, records, bool(series) or mapped, None, record_source)
            if added:
                self.signal_revision += 1
                async_dispatcher_send(self.hass, SIGNAL, self.vehicle)
        except Exception:  # recovery is a convenience; live detection never waits for it
            _LOGGER.warning("Refuel history for %s could not be read", self.vehicle, exc_info=True)

    async def _recorder_series(self, entity, capacity):
        """Home Assistant's own history of the fuel entity over RECOVERY_DAYS as (seconds, litres). A read only, in the
        recorder's executor. A missing or failing recorder gives an empty series: the archive alone is still recovered."""
        try:
            now = time.time()
            state = self.hass.states.get(entity)
            unit = state.attributes.get("unit_of_measurement") if state else None
            if unit is None:
                unit = "%" if capacity else ""
            from .odometer import layered
            names, start = await self.hub.read_db(lambda snap: snap.entity_names(self.vehicle, entity)), now - refuel_mod.RECOVERY_DAYS * 86400
            series = {name: await self._recorder_states(name, start, min(now, until)) for name, _, until in names if until > start}
            return refuel_mod.states_series(layered(names, series), unit, capacity)
        except Exception:  # noqa: BLE001 - no recorder or a failed read: the archive is still used
            _LOGGER.debug("The recorder history of %s could not be read for refuels", entity, exc_info=True)
            return []

    async def _recorder_states(self, entity, start, end, units=False):
        """(seconds, state) of one entity from Home Assistant's recorder, read in the recorder's executor; with `units` also the
        unit each state had."""
        from homeassistant.components.recorder import get_instance, history

        def read():
            return history.get_significant_states(self.hass, dt_util.utc_from_timestamp(start), dt_util.utc_from_timestamp(end), [entity],
                                                  include_start_time_state=True, significant_changes_only=False, no_attributes=not units)
        found = await get_instance(self.hass).async_add_executor_job(read)
        return [(item.last_changed.timestamp(), item.state, *((item.attributes.get("unit_of_measurement", ""),) if units else ()))
                for item in (found or {}).get(entity, []) if getattr(item, "last_changed", None)]

    async def odometer_distance(self, start, end):
        """Kilometres driven in a period, or None (odometer.py)."""
        from .odometer import distance
        return await distance(self, start, end)

    def _sync_refuel_source(self):
        """Keep only the detector of the chosen source. After a switch the old detector state is dropped and the new one
        starts from its own last archived readings (seeding); saved records are never touched. A state saved before the
        source was stored (an upgrade) keeps the detector of the chosen source."""
        source, state = refuel_mod.fuel_source(self.config), self.engine.state
        if state.get("refuel_src") == source:
            return
        upgrade = "refuel_src" not in state
        for key in self.REFUEL_KEYS.values():
            if not (upgrade and key == self.REFUEL_KEYS[source]):
                state.pop(key, None)
        state["refuel_src"] = source
        self.__dict__.pop("_refuel_seeds_tried", None)  # the new source is seeded once from the archive

    async def _seed_refuel_detector(self, samples):
        """A detector without saved state starts from its last two archived readings (a snapshot read, no write lock),
        so a refuel that is the first change after the start (or a source switch) is still found. Tried once per start."""
        if not self.refuel_enabled():
            return
        self._sync_refuel_source()
        _, key, entity, _, record_source = self._refuel_source()
        tried = self.__dict__.setdefault("_refuel_seeds_tried", set())
        if not entity or key in self.engine.state or key in tried or not any(sample[0] == entity for sample in samples):
            return
        tried.add(key)
        first = min(sample[1] for sample in samples if sample[0] == entity)
        capacity = refuel_mod.tank_litres(self.config) if record_source == refuel_mod.PERCENT else None
        try:
            readings = await self.hub.read_db(lambda snap: snap.last_fuel_volumes(self.vehicle, entity, first, capacity))
        except Exception:  # seeding is a convenience; detection still starts from live readings
            _LOGGER.debug("Could not seed the refuel detector for %s", self.vehicle, exc_info=True)
            return
        state = {"capacity": capacity} if capacity else {}
        if refuel_mod.seed(state, readings):
            self.engine.state[key] = state

    def _detect_refuels(self, samples):
        """Feed saved readings of the chosen fuel source into its refuel detector, in time order; the other source is
        ignored. The detector state is saved with the charging engine."""
        _, key, entity, read, record_source = self._refuel_source()
        if not self.refuel_enabled():
            for k in (*self.REFUEL_KEYS.values(), "refuel_src"):
                self.engine.state.pop(k, None)  # detection is off: nothing is kept, so turning it on starts fresh
            self.__dict__.pop("_refuel_seeds_tried", None)  # turned on again later: seed once more from the archive
            return []
        if not entity or not any(sample[0] == entity for sample in samples):
            return []
        self._sync_refuel_source()
        state = self.engine.state.setdefault(key, {})
        if record_source == refuel_mod.PERCENT:
            refuel_mod.rescale(state, refuel_mod.tank_litres(self.config))
        found = {}
        for sample_entity, t, value, unit in sorted(samples, key=lambda sample: sample[1]):
            if sample_entity != entity:
                continue
            for record in refuel_mod.feed(state, t, read(value, unit)):
                if record_source == refuel_mod.PERCENT:
                    record = {**refuel_mod.as_percent(record), "source": refuel_mod.PERCENT, "quality": "percent"}
                found[record["id"]] = record
        return list(found.values())

    def registry_entry(self, entity):
        """The entity registry entry of an entity id, or None. Used by the Health sensor list for a used sensor outside the car's device."""
        return er.async_get(self.hass).async_get(entity) if entity else None

    def known_entity(self, entity):
        """True while Home Assistant knows this entity id (a state or a registry entry). A saved id that was renamed
        or removed is not known any more, so it must not hide the car's entity found by translation_key."""
        return bool(entity) and (self.hass.states.get(entity) is not None or er.async_get(self.hass).async_get(entity) is not None)

    def resolve_entity(self, logical):
        """The car's entity for a logical id such as "climate.cabin_climate", for every backend module.
        Order: the user's mapping while it is still known; the English id when it exists; the entity of the vehicle's
        device with the same translation_key (Home Assistant in another language, or a renamed sensor); else the saved
        mapping, else the English id."""
        config = getattr(self, "config", None) or {}
        mapped = config.get("entities", {}).get(logical)
        if mapped and self.known_entity(mapped):
            return mapped
        expected = expected_entity(config, logical)
        if self.hass.states.get(expected):
            return expected
        found = self._resolved.get(logical)
        if found is None:
            found = self._tk_index.get((logical.split(".", 1)[0], translation_key_of(logical)), "")
            self._resolved[logical] = found
        return found or mapped or expected

    @callback
    def _event(self, event):
        if self._stopped:
            return
        state = event.data.get("new_state")
        if state:
            old = event.data.get("old_state")
            if old and old.state == state.state and old.attributes.get("unit_of_measurement", "") == state.attributes.get("unit_of_measurement", ""):
                return
            self.queue.put_nowait((dt_util.utcnow().timestamp(), state.entity_id, state.state,
                                   state.attributes.get("unit_of_measurement", ""), self.snapshot()))

    @callback
    def _tick(self, _now):
        if self._stopped or self._tick_pending:
            return
        self._tick_pending = True
        self.queue.put_nowait((dt_util.utcnow().timestamp(), None, None, "", self.snapshot()))

    @callback
    def _registry_event(self, event):
        if self._stopped:
            return
        data = event.data
        known = {e for e in (*self.entities.values(), *self.charger_entities, self.config.get("battery_entity")) if e}
        touched = {e for e in (data.get("entity_id"), data.get("old_entity_id")) if e}
        old, new = data.get("old_entity_id"), data.get("entity_id")
        if old and new and old != new:  # renamed in Home Assistant: saved references follow the new id
            self.names.renamed.add(old)  # the refresh below compares the names; saved readings stay under the old one
            for engine in (getattr(self, "notifications", None), getattr(self, "charger_limit", None)):
                if engine is not None:
                    self.hass.async_create_task(engine.rename_entity(old, new))
        if touched & known or self._same_device(data.get("entity_id")):
            self._schedule_refresh()

    def _same_device(self, entity_id):
        if not entity_id or self._device_id is None:
            return False
        entry = er.async_get(self.hass).async_get(entity_id)
        return entry is not None and entry.device_id == self._device_id

    @callback
    def _schedule_refresh(self):
        if self._refresh_task and not self._refresh_task.done():
            return  # one pending refresh covers all registry changes in the quiet period
        self._refresh_task = self.hass.async_create_task(self._refresh_later())

    async def _refresh_later(self):
        await asyncio.sleep(self.refresh_delay)
        if not self._stopped:
            await self.refresh()

    def _critical_entities(self):
        return {self.entities.get(role) for role in ENGINE_ROLES} | self.charger_entities

    def snapshot(self, now=None) -> dict:
        now = time.time() if now is None else now
        values, expired = {}, []
        for role, entity in self.entities.items():
            state = self.hass.states.get(entity)
            raw = state.state if state and not state.attributes.get("restored") else None
            previous = self._seen.get(role)
            if raw == "unavailable" and usable(previous):
                # A sensor that was fine and became unavailable (for example after a restart, until the car wakes up)
                # keeps its last good value, but only for OFFLINE_LIMIT. After that the outage is reported as it is, so
                # a charge cannot stay live for as long as the car stays unreachable.
                lost = self._lost.setdefault(role, now)
                if now - lost < OFFLINE_LIMIT:
                    values[role] = previous
                else:
                    values[role] = raw
                    if role in ENGINE_ROLES:  # only readings the charging engine decides on can end a charge
                        expired.append(lost)
                continue
            self._lost.pop(role, None)
            values[role] = raw
            if raw is not None:
                self._seen[role] = raw
        self._expired_since = min(expired) if expired else None
        return values

    def spike_jump(self):
        value = number(self.config.get("charge_spike_jump"))
        low, high = RANGES["charge_spike_jump"]
        return value if value is not None and low <= value <= high else DEFAULT_SPIKE_JUMP

    def capacity(self):
        explicit = number(self.config.get("battery_kwh"))
        if explicit and explicit > 0:
            return explicit
        return 18.4 if self.has_fuel() else 68.8

    def capability(self):
        """The one answer to "does this car burn fuel", and the capacity that follows it.

        Order: the configured vehicle type, then a registered entity, then valid telemetry. A temporarily
        unavailable or disabled fuel entity never turns a plug-in hybrid into an electric car: the entity registry
        still remembers it. Every surface reads this result (the card through config_get), never its own guess.
        """
        mode = self.config.get("powertrain", "auto")
        try:
            registry = er.async_get(self.hass)
        except Exception:  # noqa: BLE001 - a runtime built without the entity registry still answers from states
            registry = None
        roles = {"fuel": self.entities.get("fuel"), "volume": self.entities.get("volume"),
                 "fuel_range": vehicle_entity(self, "sensor.fuel_range")}
        states = {key: (self.hass.states.get(entity) if entity else None) for key, entity in roles.items()}
        registered = {key: bool(entity and (state is not None or (registry is not None and registry.async_get(entity))))
                      for key, (entity, state) in ((key, (roles[key], states[key])) for key in roles)}
        unavailable = {"unavailable", "unknown", "none", "None", ""}
        telemetry = {key: bool(state is not None and str(state.state) not in unavailable) for key, state in states.items()}
        if mode == "ev":
            has_fuel, source = False, "configured"
        elif mode == "phev":
            has_fuel, source = True, "configured"
        elif any(telemetry.values()):
            has_fuel, source = True, "telemetry"
        elif any(registered.values()):
            has_fuel, source = True, "registered"
        else:
            has_fuel, source = False, "none"
        return {"powertrain": "phev" if has_fuel else "ev", "configured": mode, "has_fuel": has_fuel,
                "source": source, "entities": roles, "registered": registered, "available": telemetry,
                "auto_capacity_kwh": 18.4 if has_fuel else 68.8}

    def has_fuel(self):
        """True for a plug-in hybrid; one canonical capability model for every consumer."""
        return self.capability()["has_fuel"]

    def _refuel_heartbeat_entities(self):
        """The fuel sensors that get a heartbeat while the refuel detector is on (none otherwise)."""
        if not self.refuel_enabled():
            return set()
        return {self.entities.get("fuel"), self.entities.get("volume")} - {None}

    def _sample(self, entity, now, state, unit, samples, pending):
        previous = self.last_states.get(entity)
        # State changes suffice for vehicle history. Charger readings also keep a
        # five-minute heartbeat so constant power/energy can be integrated safely.
        changed = previous is None or previous[:2] != (str(state), unit)
        # "Data update rate": with 5 or 10 minutes a reading is saved at most that often. A change that has to wait is not lost:
        # it is still different from the saved one, so the next one-minute pass saves it once the time has passed.
        floor = update_floor(self)
        if changed and floor and previous is not None and now - previous[2] < floor:
            changed = False
        # The refuel detector needs two readings within a tolerance to set its baseline. A parked car changes its fuel
        # reading rarely, so while detection is on its fuel sensors get the same five-minute heartbeat as the chargers.
        beats = self.charger_entities | self._refuel_heartbeat_entities()
        heartbeat = entity in beats and (previous is None or now - previous[2] >= max(300, floor))
        if changed or heartbeat:
            samples.append((entity, now, state, unit))
            pending[entity] = (str(state), unit, now)

    async def _write(self, samples, sessions, refuels=()):
        """Save one batch. A temporary database error is retried with a growing delay; the write is idempotent."""
        delay = WRITE_RETRY_DELAY
        extra = (list(refuels),) if refuels else ()  # detected refuels are saved in the same transaction
        for attempt in range(1, WRITE_ATTEMPTS + 1):
            # Run the write as its own task: cancelling the worker must not lose track of a write that is still in the executor.
            write = self.hass.async_create_task(
                self.hub.db("record_update", self.vehicle, samples, sessions, self.engine.state, *extra))
            self._inflight = write
            write.add_done_callback(self._write_finished)
            try:
                await asyncio.shield(write)
                return
            except asyncio.CancelledError:
                raise
            except TRANSIENT_WRITE_ERRORS as err:
                if attempt == WRITE_ATTEMPTS:
                    raise
                _LOGGER.warning("Companion archive write for %s failed (%s); retry %s of %s", self.vehicle, err, attempt, WRITE_ATTEMPTS - 1)
                await asyncio.sleep(delay)
                delay *= 2

    def _log_backlog(self):
        if self.queue.dropped != self._reported_drops:
            self._reported_drops = self.queue.dropped
            _LOGGER.warning("Companion for %s skipped %s redundant readings while the archive was slow", self.vehicle, self._reported_drops)
        backlog = self.queue.qsize()
        if backlog > BACKLOG_LIMIT and not self._backlog_high:
            self._backlog_high = True
            _LOGGER.warning("Companion for %s has %s readings waiting to be saved", self.vehicle, backlog)
        elif backlog <= BACKLOG_LIMIT and self._backlog_high:
            self._backlog_high = False
            _LOGGER.info("Companion for %s caught up with its backlog", self.vehicle)

    async def _work(self):
        while True:
            item = await self.queue.get()
            if item is not None and item[1] is None:
                self._tick_pending = False  # cleared when taken, so a failing tick cannot block later ticks
            self._log_backlog()
            previous_engine = None
            try:
                if item is None:
                    return
                previous_engine = deepcopy(self.engine.state)
                now, entity, state, unit, values = item
                samples, pending = [], {}
                if entity:
                    self._sample(entity, now, state, unit, samples, pending)
                else:
                    # Heartbeats preserve known constant readings and prevent false history gaps.
                    for eid in set(self.entities.values()) | self.charger_entities:
                        obj = self.hass.states.get(eid)
                        if obj:
                            self._sample(eid, now, obj.state, obj.attributes.get("unit_of_measurement", ""), samples, pending)
                ac, dc = number(values.get("ac")), number(values.get("dc"))
                # Some cars report a false DC current (400 A) at the moment an AC charge ends. A DC reading that
                # starts within 10 minutes of AC current is ignored unless the battery then rises.
                guard, ac_flow, dc_flow = self.engine.state, ac is not None and ac > .5, dc is not None and dc > .5
                if ac_flow:
                    guard["ac_last"] = now
                if not dc_flow:
                    guard.pop("dc_false", None)
                elif not guard.get("dc_on") and not ac_flow and now - guard.get("ac_last", 0) <= 600:
                    guard["dc_false"], guard["dc_base"] = True, number(values.get("batt"))
                guard["dc_on"] = dc_flow
                if guard.get("dc_false"):
                    level, base = number(values.get("batt")), guard.get("dc_base")
                    if level is not None and base is not None and level > base:
                        guard.pop("dc_false", None)
                    else:
                        dc = 0.0
                currents = [v for v in (ac, dc) if v is not None]
                charging = any(v > .5 for v in currents) if currents else (
                    True if values.get("charging") == "on" else False if values.get("charging") == "off" else None)
                if values.get("cloud") in {"off", "unknown", "unavailable"}:
                    charging = None
                if charging is None and self._expired_since is not None and self.engine.state.get("session"):
                    # The outage has already lasted OFFLINE_LIMIT: let the engine close the open charge now,
                    # instead of starting its own unreachable timer again.
                    self.engine.state.setdefault("unknown_since", self._expired_since)
                plugged = {"on": True, "off": False}.get(values.get("plug"))
                sessions = self.engine.feed(now, values.get("batt"), charging, self.capacity(), dc is not None and dc > .5,
                                            jump=self.spike_jump(), plugged=plugged)
                curve_entities = {key: self.entities.get(role) for key, role in (("ac", "ac"), ("dc", "dc"), ("battery", "batt"))}
                for session in sessions:
                    session.setdefault("curve_entities", curve_entities)
                if self.engine.state.get("session"):
                    self.engine.state["session"].setdefault("curve_entities", curve_entities)
                await self._seed_refuel_detector(samples)
                refuels = self._detect_refuels(samples)
                await self._write(samples, sessions, refuels)
                self.last_states.update(pending)
                closed = any(not session["live"] for session in sessions) or bool(refuels)
                if refuels:
                    async_dispatcher_send(self.hass, CAR_LOG_SIGNAL, self.vehicle)
                if closed:
                    self._summary_revision += 1
                    self.signal_revision += 1
                clock = time.monotonic()
                if closed or clock - self._last_signal >= 1:
                    self._last_signal = clock
                    async_dispatcher_send(self.hass, SIGNAL, self.vehicle)
                self._worker_failures = 0
                self.degraded_reason = None
            except asyncio.CancelledError:
                raise
            except Exception:
                # The failed item is not recorded; restore the engine so memory matches the last committed state.
                if previous_engine is not None:
                    self.engine.state = previous_engine
                self._worker_failures += 1
                _LOGGER.exception("Could not record Companion data for %s", self.vehicle)
                if self._worker_failures >= 3 and self.degraded_reason is None:
                    self.degraded_reason = "Repeated recording failures; the item was not saved. Check the Home Assistant log."
                    _LOGGER.error("Companion recorder for %s is degraded after %s consecutive failures", self.vehicle, self._worker_failures)
            finally:
                self.queue.task_done()
            if item is not None and item[1] is None:
                await self._maintain_storage()

    def _write_finished(self, task):
        if self._inflight is task:
            self._inflight = None
        if task.cancelled():
            return
        if task.exception() is not None and self._stopped:
            _LOGGER.error("Companion archive write for %s failed after shutdown began", self.vehicle)

    async def _record_interrupted_shutdown(self):
        """A batch may still be writing, so the engine is not saved from memory.
        The last committed checkpoint stays in place and a separate marker records the interruption."""
        pending = self._inflight
        outcome = "not running"
        if pending is not None and not pending.done():
            done, _ = await asyncio.wait({pending}, timeout=self.incomplete_wait)
            outcome = "finished" if done else "still running"
        _LOGGER.warning("Companion shutdown for %s did not drain the queue; the write was %s, engine checkpoint not updated",
                        self.vehicle, outcome)
        # Written straight to the archive executor: hub.db's lock is held by the in-flight write, so waiting for it could hang stop().
        # SQLite serialises the two writes; a record that times out may still commit later. The event has its own id, so
        # writing it again (below, or at the next start of this Home Assistant run) cannot count it twice.
        event = {"id": uuid4().hex, "at": time.time(), "write": outcome}
        self._unsaved_shutdowns().append(event)
        job = asyncio.ensure_future(self.hass.async_add_executor_job(self.hub.archive.add_interrupted_shutdown, self.vehicle, event))

        def done(finished):
            if not finished.cancelled() and finished.exception() is None:
                self._forget_shutdown(event)

        job.add_done_callback(done)
        try:
            await asyncio.wait_for(asyncio.shield(job), self.marker_timeout)
        except asyncio.TimeoutError:
            _LOGGER.error("Companion could not confirm the interrupted-shutdown record for %s within %s s",
                          self.vehicle, self.marker_timeout)
        except Exception:  # noqa: BLE001 - stopping must complete
            _LOGGER.error("Companion could not record the interrupted shutdown of %s", self.vehicle, exc_info=True)

    def _unsaved_shutdowns(self):
        return self.hub.__dict__.setdefault("pending_shutdowns", {}).setdefault(self.vehicle, [])

    def _forget_shutdown(self, event):
        if event in self._unsaved_shutdowns():
            self._unsaved_shutdowns().remove(event)

    async def _maintain_storage(self):
        """Keep maintenance bounded and separate from committed charging state."""
        clock = time.monotonic()
        if clock < self._next_maintenance:
            return
        self._next_maintenance = clock + 3600
        try:
            await self.hub.db("purge_deleted", self.vehicle)  # charges removed more than UNDO_DAYS ago
            await self.hub.db("purge_positions", self.vehicle)  # trip lines older than POSITION_DAYS
            result = await self.hub.db("maintain_storage", self.vehicle)
            if result["more"]:
                self._next_maintenance = clock + 60
        except Exception:
            _LOGGER.exception("Companion storage maintenance could not complete")

    async def stop(self) -> None:
        if self._stopped:
            return
        self._stopped = True
        if self._refresh_task and not self._refresh_task.done():
            self._refresh_task.cancel()
        self._refresh_task = None
        if self._refuel_recovery is not None and not self._refuel_recovery.done():
            self._refuel_recovery.cancel()
        for name in ("departure", "valet", "plan_log", "car_log", "phone", "trips"):  # the departure first: it commands the others
            if getattr(self, name, None) is not None:
                try:
                    await asyncio.wait_for(getattr(self, name).stop(), self.stop_timeout)
                except Exception:  # noqa: BLE001
                    _LOGGER.warning("The %s state for %s could not be stopped cleanly", name, self.vehicle)
        if hasattr(self, "preconditioning"):
            try:
                await asyncio.wait_for(self.preconditioning.stop(), self.stop_timeout)
            except Exception:  # noqa: BLE001
                _LOGGER.warning("Preconditioning state for %s could not be saved", self.vehicle)
        if hasattr(self, "charger_limit"):
            try:
                await asyncio.wait_for(self.charger_limit.stop(), self.stop_timeout)
            except Exception:  # noqa: BLE001
                _LOGGER.warning("Charger limit state for %s could not be saved", self.vehicle)
        if hasattr(self, "notifications"):
            # The notification store takes the hub lock, which a stuck archive write may hold; bound it so shutdown cannot hang here.
            try:
                await asyncio.wait_for(self.notifications.stop(), self.stop_timeout)
            except asyncio.TimeoutError:
                _LOGGER.warning("Companion notification state for %s could not be saved within %s s", self.vehicle, self.stop_timeout)
        for unsubscribe in self.unsubs:
            unsubscribe()
        self.unsubs.clear()
        if hasattr(self, "state_unsub"):
            self.state_unsub()
            del self.state_unsub
        drained = False
        if self.worker:
            try:
                await asyncio.wait_for(self.queue.join(), self.stop_timeout)
                self.queue.put_nowait(None)
                await asyncio.wait_for(self.worker, self.stop_timeout)
                drained = True
            except Exception:  # a stuck or failed worker must not block unload or shutdown
                _LOGGER.warning("Companion archive worker for %s did not stop cleanly; cancelling it", self.vehicle, exc_info=True)
                self.worker.cancel()
                await asyncio.gather(self.worker, return_exceptions=True)
            self.worker = None
        if self.engine:
            if drained:
                await self.hub.db("put", self.vehicle, "engine", self.engine.state)
            else:
                await self._record_interrupted_shutdown()
        self.price_cache.clear()
        self.last_states.clear()
        self._summary_cache = self._dashboard_cache = None

    async def priced_sessions(self, start=None, end=None):
        """Priced rows for a period. Concurrent calls for the same period share one snapshot read and pricing pass."""
        return await self._shared_priced(("period", start, end), start, end)

    async def _shared_priced(self, key, start, end):
        """Concurrent callers with the same key and revision share one pricing pass. A joining caller receives its own
        copy, so no caller can change what another one sees. Summaries and dashboards use different keys, so a slow
        summary read never holds up a dashboard request."""
        revision = self._summary_revision
        shared = self._priced_flights.get(key)
        if shared is not None and shared["revision"] == revision and not shared["task"].done():
            shared["joined"] = True
            await asyncio.shield(shared["task"])
            return deepcopy(shared["pristine"])
        holder = {"revision": revision, "task": None, "joined": False, "pristine": None}
        holder["task"] = asyncio.ensure_future(self._priced_period(holder, start, end))
        self._priced_flights[key] = holder
        holder["task"].add_done_callback(lambda task: self._forget_priced(key, holder, task))
        return await asyncio.shield(holder["task"])

    async def _priced_period(self, holder, start, end):
        _, rows = await self._priced(lambda store: (None, store.sessions(self.vehicle, start, end)))
        if holder["joined"]:  # taken before this task finishes, so no caller has changed the rows yet
            holder["pristine"] = deepcopy(rows)
        return rows

    def _forget_priced(self, key, holder, task):
        if self._priced_flights.get(key) is holder:
            del self._priced_flights[key]
        if not task.cancelled():
            task.exception()  # reading it marks a failure as handled

    async def session_page(self, before=None, limit=5, location="", sort="newest"):
        if sort in {"highest", "lowest"}:
            # Every cost, setting or session change bumps the revision, so the whole archive is only re-priced
            # when something changed, or at most every 15 minutes for readings that arrive late.
            # The lock only stops two index rebuilds from overlapping; page reads never wait for it.
            async with self._pricing_lock:
                key = (self._summary_revision, int(time.time() // 900))
                if getattr(self, "_cost_index_key", None) != key:
                    rows = await self.priced_sessions()
                    await self.hub.db("index_session_costs", self.vehicle, rows)
                    self._cost_index_key = key

        def fetch(store):
            result = store.session_page(self.vehicle, before, limit, location, sort)
            return result, result["rows"]

        result, _ = await self._priced(fetch)
        return result

    @staticmethod
    def _in_dashboard_window(row, start, end):
        """Without a period the dashboard shows the last 31 days (by local day); a period narrows it further."""
        from datetime import datetime, timezone
        if start is not None and row["s"] < start * 1000:
            return False
        if end is not None and row["s"] > end * 1000:
            return False
        if start is None:
            day = dt_util.as_local(datetime.fromtimestamp(row["s"] / 1000, timezone.utc)).replace(hour=0, minute=0, second=0, microsecond=0).timestamp() * 1000
            return time.time() * 1000 - day <= 31 * 86400000
        return True

    async def charging_dashboard(self, start=None, end=None):
        key = (self._summary_revision, int(time.time() // 60), start, end)
        if getattr(self, "_dashboard_cache", None) and self._dashboard_cache[0] == key:
            return deepcopy(self._dashboard_cache[1])
        # Header totals cover every completed charge ("All time"); the period figures and the chart use the chosen window.
        completed = [row for row in await self.priced_sessions() if not row["live"]]
        rows = [row for row in completed if self._in_dashboard_window(row, start, end)]
        priced = [row for row in completed if row["pricing"].get("cost") is not None]
        from datetime import datetime, timezone
        buckets = {}
        period = {"sessions": 0, "energy": 0, "cost": 0, "unpriced": 0, "paid_sessions": 0, "paid_energy": 0, "free_sessions": 0, "free_energy": 0, "battery_estimated": 0,
                  "charger_energy": 0, "battery_energy": 0, "energy_mixed": False, "cost_estimated": False}
        for row in rows:
            day = dt_util.as_local(datetime.fromtimestamp(row["s"] / 1000, timezone.utc)).replace(hour=0, minute=0, second=0, microsecond=0).timestamp() * 1000
            bucket = buckets.setdefault(day, {"s": day, "live": False, "pricing": {"energy": 0, "cost": 0, "cost_estimated": False, "charger_energy": 0, "battery_energy": 0, "energy_mixed": False}, "split": {"free": 0, "paid": 0, "unpriced": 0}, "sessions": 0, "unpriced_sessions": 0})
            bucket["sessions"] += 1
            bucket["unpriced_sessions"] += 1 if row["pricing"].get("cost") is None else 0
            energy = row["pricing"].get("energy")
            amount = energy if energy is not None else row.get("kwh") or 0
            # Charger-side and battery-side energy stay apart (no loss is invented, neither is converted to the other).
            side = "charger_energy" if energy is not None else "battery_energy"
            bucket["pricing"]["energy"] += amount
            bucket["pricing"][side] += amount
            bucket["pricing"]["energy_mixed"] = bool(bucket["pricing"]["charger_energy"] and bucket["pricing"]["battery_energy"])
            split_cost = row["pricing"].get("cost")
            is_free = bool(row["pricing"].get("free"))
            split_state = "unpriced" if split_cost is None else ("free" if is_free else "paid")
            bucket["split"][split_state] += amount
            cost = row["pricing"].get("cost")
            period["sessions"] += 1
            if row["pricing"].get("source") in ("battery", "fallback") and energy is not None:
                period["battery_estimated"] += 1
            period["energy"] += amount
            period[side] += amount
            period["energy_mixed"] = bool(period["charger_energy"] and period["battery_energy"])
            if cost is None:
                period["unpriced"] += 1
            elif is_free:
                period["free_sessions"] += 1
                period["free_energy"] += amount
            else:
                period["paid_sessions"] += 1
                period["paid_energy"] += amount
                period["cost"] += cost
                period["cost_estimated"] = period["cost_estimated"] or bool(row["pricing"].get("cost_estimated"))
            if row["pricing"].get("cost") is not None:
                bucket["pricing"]["cost"] += row["pricing"]["cost"]
                bucket["pricing"]["cost_estimated"] = bucket["pricing"]["cost_estimated"] or bool(row["pricing"].get("cost_estimated"))
        charger_rows = [row for row in completed if row["pricing"].get("energy") is not None]
        battery_rows = [row for row in completed if row["pricing"].get("energy") is None]
        charger_energy = sum(row["pricing"]["energy"] for row in charger_rows)
        battery_energy = sum(row.get("kwh") or 0 for row in battery_rows)
        result = {"total": len(completed), "priced": len(priced), "unpriced": len(completed)-len(priced),
                  "charger_energy": charger_energy, "battery_energy": battery_energy,
                  "energy_mixed": bool(charger_rows and battery_rows),
                  "cost": sum(row["pricing"]["cost"] for row in priced),
                  "energy": sum(row["pricing"].get("energy") if row["pricing"].get("energy") is not None else row.get("kwh") or 0 for row in completed),
                  "battery_estimated": sum(1 for row in completed if row["pricing"].get("source") in ("battery", "fallback") and row["pricing"].get("energy") is not None),
                  "period": period,
                  "chart_rows": list(buckets.values())}
        # BF-22L: "charger_energy" is charger-side energy, measured or estimated from the battery with the profile's
        # efficiency; it never meant "measured by the charger". energy_sources splits basis and certainty per session.
        from .pricing import energy_sources
        result["cost_estimated"] = any(row["pricing"].get("cost_estimated") for row in priced)  # totals are marked like their rows
        result["energy_sources"] = energy_sources((row["pricing"], row.get("kwh")) for row in completed)
        period["energy_sources"] = energy_sources((row["pricing"], row.get("kwh")) for row in rows)
        self._dashboard_cache = (key, deepcopy(result))
        return result

    async def _priced(self, fetch):
        """Read rows, cost settings and meter readings from one SQLite snapshot, then price them on the event loop.

        fetch(store) returns (result, rows). Nothing is held while the snapshot is read, so archive writes and other
        readers are not delayed. Planning runs in the executor against a copy of the price cache, so the readings it
        asks for match the prices applied afterwards."""
        cache = dict(self.price_cache)

        def load(store):
            result, rows = fetch(store)
            settings = store.get(self.vehicle, "costs", {})
            pending, requests = self._plan(rows, settings, cache)
            inputs = store.pricing_inputs(self.vehicle, requests) if requests else {}
            return result, rows, pending, inputs

        result, rows, pending, inputs = await self.hub.read_db(load)
        self._apply(rows, pending, inputs)
        return result, rows

    @staticmethod
    def _plan(rows, settings, cache):
        """Pure step: sets the markers and cached prices, and lists rows that still need calculating and their readings."""
        assignments = settings.get("sessions", {})
        pending, requests = [], []
        for row in rows:
            record = assignments.get(str(int(row["s"] / 1000 + .5)))
            profile_id = (record.get("profile") or {}).get("id") if record else None
            row["profile_removed"] = bool(profile_id and profile_id != "manual" and
                                          not any(p.get("id") == profile_id for p in settings.get("profiles", [])))
            # Older versions stored a price the browser worked out for recovered charges; it is ignored and the backend
            # prices the charge itself, so the saved session stays untouched (no migration) and the cost is always its own.
            row.pop("recovered_pricing", None)
            row.pop("recovered_assignment", None)
            fingerprint = json.dumps([row, record], sort_keys=True)
            cached = cache.get(row["id"])
            if not row["live"] and cached and cached[0] == fingerprint:
                row["pricing"], row["assignment"] = cached[1], record
                continue
            profile = record.get("profile", {}) if record else {}
            entity = profile.get("entity") if record and profile.get("source") != "battery" and record.get("energy") is None else None
            pending.append((row, record, fingerprint, entity))
            if entity:
                requests.append((row["id"], entity, row["s"] / 1000 - 1200, row["e"] / 1000))
        return pending, requests

    def _apply(self, rows, pending, inputs):
        cache_ids = {row["id"] for row in rows[-1000:]}
        for row, record, fingerprint, entity in pending:
            data = inputs.get(row["id"], {})
            readings, unit = data.get("readings", []), data.get("unit", "")
            if entity and not unit:
                state = self.hass.states.get(entity)
                unit = state.attributes.get("unit_of_measurement", "") if state else ""
            row["pricing"] = calculate(row, record, readings, unit)
            row["assignment"] = record
            if not row["live"] and row["id"] in cache_ids:
                self.price_cache[row["id"]] = (fingerprint, row["pricing"])
                if len(self.price_cache) > 1000:
                    del self.price_cache[next(iter(self.price_cache))]

    async def summary_values(self) -> dict:
        """The four sensors share one calculation per completed-data revision.

        Callers join the single calculation in flight. A caller that is cancelled or times out only stops waiting:
        the calculation keeps running, and a second one never starts while it is active.
        """
        while True:
            revision = self._summary_revision
            if self._summary_cache and self._summary_cache[0] == revision:
                return dict(self._summary_cache[1])
            flight = self._summary_flight
            if flight is None or flight.done():
                flight = asyncio.ensure_future(self._calculate_summary())
                flight.add_done_callback(self._summary_flight_done)
                self._summary_flight = flight
            # shield: cancelling this caller must not cancel the shared calculation.
            calculated_for, values = await asyncio.shield(flight)
            if calculated_for == self._summary_revision:
                return dict(values)
            # Completed data changed while the calculation ran; wait for it to finish, then calculate again.

    async def _calculate_summary(self):
        revision = self._summary_revision
        rows = [row for row in await self._shared_priced(("summary",), None, None) if not row["live"]]
        values = {"sessions": len(rows), "battery_kwh": round(sum(row.get("kwh") or 0 for row in rows), 4),
                  "cost": round(sum(row["pricing"]["cost"] for row in rows if row["pricing"]["cost"] is not None), 4),
                  "unpriced": sum(row["pricing"]["cost"] is None for row in rows)}
        if revision == self._summary_revision:  # only a successful, current calculation is cached
            self._summary_cache = (revision, values)
        return revision, values

    def _summary_flight_done(self, flight):
        if self._summary_flight is flight:
            self._summary_flight = None
        if flight.cancelled():
            return
        error = flight.exception()  # reading it marks the failure as handled, so asyncio does not report it again
        if error is None:
            self._summary_failure_logged = False
        elif not self._summary_failure_logged:
            self._summary_failure_logged = True
            _LOGGER.error("Companion summary for %s could not be calculated: %s", self.vehicle, error)

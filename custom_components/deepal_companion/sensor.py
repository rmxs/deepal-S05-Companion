"""Archive summary entities, backed by Companion's database."""
from __future__ import annotations

import asyncio
import logging
from datetime import timedelta

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.const import EntityCategory
from homeassistant.core import callback
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from .const import DOMAIN, SIGNAL
from .health import BACKLOG_LIMIT

SCAN_INTERVAL = timedelta(seconds=60)  # only used by the archive status sensor, which reads runtime flags
_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    runtime = entry.runtime_data
    async_add_entities([CompanionSensor(runtime, key) for key in ("sessions", "battery_kwh", "cost", "unpriced")]  # async_added_to_hass loads the first value
                       + [ArchiveStatusSensor(runtime)])


class CompanionSensor(SensorEntity):
    _attr_has_entity_name = True
    _attr_should_poll = False
    SUMMARY_TIMEOUT = 60  # seconds one update waits for the shared summary; tests shorten it on the instance

    def __init__(self, runtime, key):
        self.runtime, self.key = runtime, key
        self._attr_unique_id = runtime.vehicle + "_" + key
        self._attr_translation_key = key
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, runtime.vehicle)},
            name=runtime.entry.title,
            manufacturer="Deepal Companion",
            model="Vehicle companion",
            configuration_url="homeassistant://deepal-companion",
        )
        units = {"battery_kwh": "kWh"}
        if key == "cost":  # cost is in the Home Assistant currency; EUR only if none is configured
            units["cost"] = runtime.hass.config.currency or "EUR"
        self._attr_native_unit_of_measurement = units.get(key)
        if key == "battery_kwh":
            self._attr_device_class = SensorDeviceClass.ENERGY
            self._attr_state_class = SensorStateClass.TOTAL
        elif key == "cost":
            self._attr_device_class = SensorDeviceClass.MONETARY
            self._attr_state_class = SensorStateClass.TOTAL
        self._refreshing = False
        self._queued = False
        self._update_task = None
        self._removed = False
        self._stall_logged = False

    async def async_added_to_hass(self):
        self._removed = False
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL, self._changed))
        try:
            await asyncio.wait_for(self.async_update(), self.SUMMARY_TIMEOUT)
        except asyncio.TimeoutError:
            # Do not block platform setup on a locked archive: the sensor is added now and fills in once the database responds.
            if not self._stall_logged:
                self._stall_logged = True
                _LOGGER.warning("Companion summary %s for %s is stalled waiting for the database; "
                                "it will update when the database responds", self.key, getattr(self.runtime.entry, "title", None) or self.runtime.vehicle)
            self._update_task = self.hass.async_create_task(self._update())

    async def async_will_remove_from_hass(self):
        self._removed = True
        self._queued = False
        if self._update_task:
            self._update_task.cancel()
            try:
                await self._update_task
            except asyncio.CancelledError:
                pass
            self._update_task = None

    @callback
    def _changed(self, vehicle):
        if vehicle == self.runtime.vehicle and not self._removed:
            if self._update_task and not self._update_task.done():
                self._queued = True
                return
            self._update_task = self.hass.async_create_task(self._update())

    async def _update(self):
        self._refreshing = True
        try:
            while not self._removed:
                self._queued = False
                try:
                    await asyncio.wait_for(self.async_update(), self.SUMMARY_TIMEOUT)
                except asyncio.TimeoutError:
                    # Stop waiting only: the shared calculation keeps running and is not restarted here.
                    if not self._stall_logged:
                        self._stall_logged = True
                        _LOGGER.warning("Companion summary %s for %s is stalled waiting for the database; "
                                        "it will update when the database responds", self.key, getattr(self.runtime.entry, "title", None) or self.runtime.vehicle)
                    if self._queued and not self._removed:
                        continue  # a change arrived while waiting: retry, one timeout window per attempt
                    break  # the next change or minute tick starts a new update
                self._stall_logged = False
                if not self._removed:
                    self.async_write_ha_state()
                if not self._queued:
                    break
        finally:
            self._refreshing = False

    async def async_update(self) -> None:
        values = await self.runtime.summary_values()
        unpriced = values["unpriced"]
        value = values[self.key]
        if self.key == "cost" and values.get("sessions") and unpriced >= values["sessions"]:
            value = None  # sessions exist but none is priced: unknown, not 0
        self._attr_native_value = value
        self._attr_extra_state_attributes = {
            "archive": "Companion SQLite", "unpriced_sessions": unpriced,
            "cost_is_partial": bool(unpriced),
        }
        if self.key == "battery_kwh":
            self._attr_extra_state_attributes["energy_basis"] = "Estimated energy added to the battery"


class ArchiveStatusSensor(SensorEntity):
    """Diagnostic: shows whether the charging archive is running, degraded or stopped."""
    _attr_has_entity_name = True
    _attr_should_poll = True
    _attr_entity_category = EntityCategory.DIAGNOSTIC
    _attr_device_class = SensorDeviceClass.ENUM
    _attr_options = ["ok", "degraded", "stopped"]

    def __init__(self, runtime):
        self.runtime = runtime
        self._attr_unique_id = runtime.vehicle + "_archive_status"
        self._attr_translation_key = "archive_status"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, runtime.vehicle)},
            name=runtime.entry.title,
            manufacturer="Deepal Companion",
            model="Vehicle companion",
            configuration_url="homeassistant://deepal-companion",
        )

    async def async_update(self) -> None:
        runtime = self.runtime
        backlog = runtime.queue.qsize() if runtime.queue else 0
        if runtime.engine is None or runtime.worker is None or runtime.worker.done():
            state = "stopped"
        elif runtime.degraded_reason or backlog > BACKLOG_LIMIT:
            state = "degraded"
        else:
            state = "ok"
        self._attr_native_value = state
        self._attr_extra_state_attributes = {
            "queued_readings": backlog,
            "problem": runtime.degraded_reason,
        }

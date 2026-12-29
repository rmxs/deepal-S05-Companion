"""The car's position taken from the phone inside it (phone_position.py)."""
from __future__ import annotations

from homeassistant.components import device_tracker
from homeassistant.components.device_tracker import SourceType
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.restore_state import RestoreEntity

from .const import DOMAIN

# Older Home Assistant has the class only in config_entry, newer ones warn about using it from there.
TrackerEntity = getattr(device_tracker, "TrackerEntity", None) or device_tracker.config_entry.TrackerEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    runtime = entry.runtime_data

    def add():
        entity = CarPosition(runtime)
        async_add_entities([entity])
        return entity

    runtime.phone.attach(add)  # the entity exists only while the three phone settings are chosen


class CarPosition(TrackerEntity, RestoreEntity):
    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_translation_key = "car_position"

    def __init__(self, runtime):
        self.runtime = runtime
        self._attr_unique_id = runtime.vehicle + "_car_position"
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, runtime.vehicle)}, name=runtime.entry.title,
                                            manufacturer="Deepal Companion", model="Vehicle companion")

    @property
    def source_type(self):
        return SourceType.GPS

    @property
    def latitude(self):
        spot = self.runtime.phone.spot
        return spot and spot["latitude"]

    @property
    def longitude(self):
        spot = self.runtime.phone.spot
        return spot and spot["longitude"]

    @property
    def location_accuracy(self):
        spot = self.runtime.phone.spot
        return spot["accuracy"] if spot else 0

    @property
    def extra_state_attributes(self):
        return self.runtime.phone.attributes()

    async def async_added_to_hass(self):
        await super().async_added_to_hass()
        last = await self.async_get_last_state()
        if last is not None:
            self.runtime.phone.restore(last.attributes)
        # Home Assistant can run this before add() has returned the entity, so the trips would not see it yet.
        self.runtime.phone.entity = self
        self.runtime.trips.refresh()  # the trip lines follow this tracker from now on

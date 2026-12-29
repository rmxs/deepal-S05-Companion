"""Where the car is, from the phone that sits in it, while the car's own tracker gives no place.

Off until all three settings are chosen: a sensor of the phone, the value that means "in the car" (an audio output of
CarPlay, a connected device) and the phone's tracker. The result is one tracker of the car (device_tracker.py):

- the car's own tracker always wins while it gives a place;
- the phone counts only for this car: CarPlay or Android Auto of another car shows the same value, so the car's own
  odometer has to have moved within the last GAP seconds and the car must not be switched off;
- otherwise the phone is copied while the sensor shows that value, and once more for the fix that arrives just after the
  car is switched off or the sensor stops showing the value (the parking spot);
- then nothing is copied, also when the phone keeps saying it is in the car: the marker never follows the person;
- a phone often says late that it is in the car. Its fixes since the drive began wait in memory and are used only once it
  does; switching the car off forgets them.

The position is private: no log line or error text may carry it."""
from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
import time

from .trips import GAP, LATE, STALE, _moment, _plausible, kilometres, odometer_unit, place, switched

KEYS = ("phone_car_sensor", "phone_car_value", "phone_tracker")
EARLY_FIXES = 20  # fixes kept while the car drives and the phone does not say yet that it is inside
EXIT_GRACE = 30  # seconds after leaving the car in which one fix of the phone still says where it was parked
NOTHING = ("unavailable", "unknown", "none", "")


def chosen(config):
    """(sensor, value, tracker) when all three are set, else None."""
    sensor, value, tracker = (str((config or {}).get(key) or "").strip() for key in KEYS)
    if not (sensor.startswith(("sensor.", "binary_sensor.")) and value and tracker.startswith("device_tracker.")):
        return None
    return sensor, value, tracker


def in_car(state, value):
    """True or False, or None while the sensor says nothing. An iPhone joins several audio outputs with a comma. A sensor
    that lists what is connected (the Bluetooth devices of an Android phone) counts when one of its entries holds the
    value, such as the car's name or address; its "paired_devices" list names devices that are not connected."""
    text = "" if state is None else str(state.state).strip().casefold()
    if text in NOTHING:
        return None
    wanted = value.casefold()
    listed = (item for key, items in getattr(state, "attributes", {}).items()
              if key != "paired_devices" and isinstance(items, (list, tuple)) for item in items)
    return wanted == text or wanted in text.split(", ") or any(wanted in str(item).casefold() for item in listed)


class PhonePosition:
    def __init__(self, runtime):
        self.runtime = runtime
        self.spot = None  # {"latitude", "longitude", "accuracy", "from": "car" or "phone", "at": epoch seconds or None}
        self.entity = None  # the tracker entity, once Home Assistant added it
        self._add = None
        self._listen = None
        self._followed = ()
        self._forget()

    def _forget(self):
        self.inside, self.left = False, None  # what the sensor says; when the drive ended
        self.on, self.off = None, None  # the power status (None: the car does not say); when it was switched off
        self.odometer, self.unit, self.back, self.moved = None, None, False, None  # the last (time, km), its unit, it just ran backwards
        self.early = deque(maxlen=EARLY_FIXES)

    @property
    def entity_id(self):
        return getattr(self.entity, "entity_id", None) or ""

    def attach(self, add):
        """The platform is ready: `add()` creates the entity."""
        self._add = add
        self.configure()

    def configure(self):
        """Read the three settings and the car's tracker again."""
        want = chosen(getattr(self.runtime, "config", None))
        if want is None:
            self._remove()
            return
        if self.entity is None:
            if self._add is None:
                return  # the platform is not set up yet; attach() comes back
            self.entity = self._add()
        sensor, value, tracker = want
        followed = (self.runtime.trips.positions.car_tracker(), sensor, value, tracker,
                    self.runtime.entities.get("odo") or "", self.runtime.entities.get("pow") or "")
        if followed == self._followed:
            return
        self._unfollow()
        self._followed = followed
        self._forget()
        from homeassistant.core import callback
        from homeassistant.helpers.event import async_track_state_change_event
        hass = self.runtime.hass
        self._listen = async_track_state_change_event(
            hass, [entity for entity in (followed[0], sensor, tracker, *followed[4:]) if entity],
            callback(lambda event: self.handle(event.data.get("entity_id"), event.data.get("new_state"))))
        for entity in (followed[5], followed[4], followed[0], sensor):  # what holds now, without waiting for a change
            if entity:
                self.handle(entity, hass.states.get(entity))

    def handle(self, entity, state, now=None):
        if not self._followed:
            return
        now = time.time() if now is None else now
        car, sensor, value, tracker, odometer, power = self._followed
        if car and entity == car:
            self._take(state, "car")
        elif entity == sensor:
            inside = in_car(state, value)
            if inside:
                if not self.inside:
                    self.inside, self.left = True, None
                    if self.ours(now):
                        self._catch_up(now)
            else:
                if inside is False:
                    self._leave(now)
                    if self.on is None:
                        self.moved = None  # no power status: this car has to move again before a phone counts
                self.inside = False
        elif entity == tracker:
            if self.inside and self.ours(now):
                self._from_phone(state)
            elif self.left is not None and now - self.left <= EXIT_GRACE:
                if self._from_phone(state):
                    self.left = None
            elif self.on or (self.moved is not None and self.ours(now)):
                self.early.append(state)
        elif power and entity == power:
            on = None if state is None else switched(state.state)
            if on is False and self.on is not False:
                self._leave(now)
                self.off, self.moved = now, None
                self.early.clear()
            if on is not None:
                self.on = on
        elif odometer and entity == odometer and state is not None:
            self._drove(state, now)

    def ours(self, now):
        """This car is driving, so a phone that is in a car is in this one. A car without an odometer cannot tell."""
        if self.on is False:
            return False
        return not self._followed[4] or (self.moved is not None and now - self.moved <= GAP)

    def _drove(self, state, now):
        given = state.attributes.get("unit_of_measurement")
        km, unit = kilometres(state.state, given), odometer_unit(given)
        if not km:
            return
        before, known, back = self.odometer, self.unit, self.back
        self.odometer, self.unit = (now, km), unit
        self.back = before is not None and km < before[1]
        # Another unit, a value that comes back after it ran backwards, or a jump no car can make is not driving.
        if before is None or unit != known or back or km <= before[1] or not _plausible(before, self.odometer):
            return
        if self.on is False:
            if now - self.off <= LATE:
                return  # the last metres of the drive that just ended, reported late
            self.on = None  # it keeps moving, whatever the power status says
        started = not self.ours(now)
        self.moved = now
        if started:
            while self.early and self._age(self.early[0], now) > LATE:
                self.early.popleft()  # from before the drive
            if self.inside:
                self._catch_up(now)

    def _leave(self, now):
        """The drive ended: the next fix still says where the car stands."""
        if self.inside and self.ours(now):
            self.left = now

    @staticmethod
    def _age(state, now):
        moment = getattr(state, "last_updated", None)
        return 0 if moment is None else now - moment.timestamp()

    def _catch_up(self, now):
        """The phone is in this car: what it reported since the drive began, oldest first, then where it is now."""
        fixes, latest = list(self.early), self.runtime.hass.states.get(self._followed[3])
        self.early.clear()
        for state in [state for state in fixes if state is not latest] + [latest]:
            if self._age(state, now) <= STALE:
                self._from_phone(state)

    def _car_has_place(self):
        car = self._followed[0]
        return bool(car) and place(self.runtime.hass.states.get(car)) is not None

    def _from_phone(self, state):
        return False if self._car_has_place() else self._take(state, "phone")

    def _take(self, state, source):
        where = place(state)
        if where is None:
            return False
        accuracy, updated = state.attributes.get("gps_accuracy"), getattr(state, "last_updated", None)
        seen = _moment(state.attributes.get("last_seen")) or (updated.timestamp() if updated is not None else None)
        spot = {"latitude": where[0], "longitude": where[1], "accuracy": accuracy if isinstance(accuracy, (int, float)) else 0, "from": source,
                "at": seen}
        if spot != self.spot:
            self.spot = spot
            self._write()
        return True

    def attributes(self):
        """`last_seen` keeps the age of the position true after a restart."""
        if not self.spot:
            return {}
        at = self.spot["at"]
        return {"position_from": self.spot["from"], **({"last_seen": datetime.fromtimestamp(at, timezone.utc).isoformat()} if at else {})}

    def restore(self, attributes):
        """The place from before a restart, unless a newer one is known already."""
        if self.spot is not None:
            return
        lat, lon = attributes.get("latitude"), attributes.get("longitude")
        if isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
            self.spot = {"latitude": lat, "longitude": lon, "accuracy": attributes.get("gps_accuracy") or 0,
                         "from": attributes.get("position_from") or "phone", "at": _moment(attributes.get("last_seen"))}

    def _write(self):
        if self.entity is not None and getattr(self.entity, "hass", None) is not None:
            self.entity.async_write_ha_state()

    def _remove(self):
        """The settings were cleared: the entity and its saved place go."""
        self._unfollow()
        entity, self.entity, self.spot = self.entity, None, None
        if entity is None:
            return
        from homeassistant.helpers import entity_registry as er
        registry = er.async_get(self.runtime.hass)
        if getattr(entity, "entity_id", None) and registry.async_get(entity.entity_id):
            registry.async_remove(entity.entity_id)
        self.runtime.trips.refresh()

    async def stop(self):
        self._unfollow()

    def _unfollow(self):
        if self._listen is not None:
            self._listen()
        self._listen, self._followed = None, ()

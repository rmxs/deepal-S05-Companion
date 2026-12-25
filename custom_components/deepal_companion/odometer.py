"""Kilometres driven in a period, from everything that was measured.

Three sources, each read under every name the odometer had (names.py):
1. the archive of Companion, 2. the recorder's states, 3. Home Assistant's hourly long-term statistics, which are kept for ever
and often begin before the archive. The statistics are asked only for a stretch around the start or the end of the period that
the other two do not answer, and never replace a reading. A distance is a difference of two odometer values, so no hour can
count twice. What nobody measured stays unknown.
"""
from __future__ import annotations

import logging
import time

from .pricing import odometer_distance
from .storage import HOUR
from .trips import kilometres, odometer_unit

EDGE = 60                      # seconds: a period can end a moment before the hour whose value closes it
LOOK_BACK = (3 * 86400, 366 * 86400)  # how far before a period its last known value is looked for, the nearest first

_LOGGER = logging.getLogger(__name__)


def own_rows(rows, since, older):
    """The rows [(t, ...)] of a name that can be this sensor's. Home Assistant moves everything saved to the new name when a
    sensor is renamed, but not when that name was in use before: then what it holds of earlier belongs to that other sensor."""
    return [row for row in rows if row[0] >= since] if older and since > float("-inf") else rows


def layered(names, series):
    """One series from the same sensor under several names. `series` is {name: [(t, ...)]}; a newer name adds only what lies
    outside the stretch an older one covers: after a normal rename everything is under it, otherwise both hold a part."""
    out = []
    for name, since, until in reversed(names):
        rows = own_rows(sorted(row for row in series.get(name, ()) if row[0] < until), since, out)
        out = sorted([*(row for row in rows if not out or not out[0][0] <= row[0] <= out[-1][0]), *out])
    return out


def hourly(names, rows):
    """[(t, km)] of the statistics `rows` {name: [(hour start, hour end, km)]}. The value is the one at the end of its hour, and
    each hour counts once: the name of that time first; in the hour of a rename the newer name, whose value is the later one."""
    found = {}
    for name, since, until in reversed(names):
        for start, end, km in own_rows(rows.get(name, ()), since, found):
            if start < until and (end not in found or found[end][1] < end):
                found[end] = km, until
    out = sorted((end, km) for end, (km, _) in found.items())
    return [row for row in out if row[1] > 0]  # zero is a sensor that dropped out


def gaps(known, start, end, now):
    """[(since or None, until)]: where the value at the start or the end of the period is not known from the readings."""
    before = next((row for row in reversed(known) if row[0] <= start), None)
    after = next((row for row in known if row[0] > start), None)
    last = known[-1] if known else None
    out = []
    if before is None or (start - before[0] > HOUR and (after is None or after[1] != before[1])):
        out.append((before and before[0], after[0] if after else end))
    if last and end - last[0] > HOUR and now - end > HOUR and (last[0], end) not in out:
        out.append((last[0], end))
    return out


def filled(known, statistics, end):
    """The readings with the statistics between them. A value that does not fit between its two neighbours is left out."""
    out, index = list(known), 0
    for t, km in statistics:
        while index < len(known) and known[index][0] < t:
            index += 1
        below, above = known[index - 1] if index else None, known[index] if index < len(known) else None
        if (above and above[0] == t) or (below and km < below[1]) or (below and above and km > above[1]):
            continue
        out.append((min(t, end) if t - end <= EDGE else t, km))
    return sorted(out)


async def statistics(runtime, names, start, end):
    """[(t, km)] from Home Assistant's hourly statistics, read in the recorder's executor. Without a recorder or without
    statistics of this sensor the list is empty."""
    from homeassistant.util import dt as dt_util
    wanted = {name for name, _, _ in names}

    def read():
        from homeassistant.components.recorder.statistics import get_metadata, statistics_during_period
        known = get_metadata(runtime.hass, statistic_ids=wanted)
        usable = {name for name, (_, about) in known.items() if odometer_unit(about.get("unit_of_measurement"))}
        if not usable:
            return {}
        # Home Assistant converts from the unit each row was saved in.
        found = statistics_during_period(runtime.hass, dt_util.utc_from_timestamp(start), dt_util.utc_from_timestamp(end),
                                         usable, "hour", {"distance": "km"}, {"state"})
        return {name: [(row["start"], row["end"], row["state"]) for row in rows if row.get("state") is not None] for name, rows in found.items()}
    try:
        from homeassistant.components.recorder import get_instance
        return hourly(names, await get_instance(runtime.hass).async_add_executor_job(read))
    except Exception:  # noqa: BLE001 - no recorder or a failed read: the readings alone are used
        _LOGGER.debug("The statistics of the odometer could not be read", exc_info=True)
        return []


async def distance(runtime, start, end):
    """Kilometres driven between two moments (seconds), or None when too little was measured."""
    entity = runtime.entities.get("odo")
    if not entity:
        return None
    await runtime.names.ready()
    names, known = [(entity, float("-inf"), float("inf"))], {}
    state = runtime.hass.states.get(entity)
    unit = (state.attributes if state else {}).get("unit_of_measurement", "")
    try:
        names = await runtime.hub.read_db(lambda snap: snap.entity_names(runtime.vehicle, entity))
        known.update(await recorded(runtime, names, start, end, unit))
    except Exception:  # noqa: BLE001 - no recorder or a failed read: the archive is still used
        _LOGGER.debug("The recorder history of %s could not be read for the distance", entity, exc_info=True)
    try:
        archived = await runtime.hub.read_history(lambda snap: snap.odometer_rows(runtime.vehicle, names, start, end))
        known.update((t, kilometres(value, given or unit)) for t, value, given in archived)
    except Exception:  # noqa: BLE001 - a distance is an extra figure: without it the costs are still shown
        _LOGGER.debug("The archived readings of %s could not be read for the distance", entity, exc_info=True)
    readings, now = sorted((t, km) for t, km in known.items() if km is not None), time.time()
    extra = {}
    for since, until in gaps(readings, start, end, now):
        if since is not None:
            extra.update(await statistics(runtime, names, since, until))
            continue
        extra.update(await statistics(runtime, names, start - LOOK_BACK[0], until))
        if not any(t <= start for t in extra):
            extra.update((await statistics(runtime, names, start - LOOK_BACK[1], start - LOOK_BACK[0]))[-1:])
    return odometer_distance(filled(readings, sorted(extra.items()), end), start, end)


async def recorded(runtime, names, start, end, unit):
    """{t: km} of the recorder's states under every name."""
    series = {name: await runtime._recorder_states(name, start, min(end, until), units=True) for name, _, until in names if until > start}
    return {t: kilometres(value, given or unit) for t, value, given in layered(names, series)}


async def values_at(runtime, moments):
    """{t: (km, how uncertain in km)} from the statistics, for moments without a reading. A moment inside an hour lies between
    the values at both ends of that hour."""
    entity, out = runtime.entities.get("odo"), {}
    if not entity or not moments:
        return out
    names = await runtime.hub.read_db(lambda snap: snap.entity_names(runtime.vehicle, entity))
    for t in moments:
        rows = await statistics(runtime, names, t - LOOK_BACK[0], t)
        before = next((km for end, km in reversed(rows) if end <= t), None)
        after = next((km for end, km in rows if end > t), before)
        if before is not None and after >= before:
            out[t] = (before + after) / 2, (after - before) / 2
    return out

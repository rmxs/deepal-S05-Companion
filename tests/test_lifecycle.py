"""Integration lifecycle/flow tests against explicit HA API doubles, not a live HA core."""
import asyncio
import json
import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone
import importlib
import importlib.util
from pathlib import Path
import sys
import tempfile
import types
import unittest

from test_api import module, identity, ROOT

clock = [datetime.now(timezone.utc)]
listeners = []
module("homeassistant.const", Platform=types.SimpleNamespace(SENSOR="sensor", DEVICE_TRACKER="device_tracker"), EVENT_HOMEASSISTANT_STOP="stop",
       EVENT_CALL_SERVICE="call_service",
       EntityCategory=types.SimpleNamespace(DIAGNOSTIC="diagnostic"))
def remove_panel(hass, url_path, warn_if_unknown=True):
    hass.panels[:] = [p for p in hass.panels if p["frontend_url_path"] != url_path]
module("homeassistant.components.frontend", add_extra_js_url=lambda hass, url: hass.urls.append(url), async_remove_panel=remove_panel)
module("homeassistant.components.http", StaticPathConfig=lambda *args: args)
class SensorEntity:
    def async_write_ha_state(self):
        pass
module("homeassistant.components.sensor", SensorEntity=SensorEntity,
       SensorDeviceClass=types.SimpleNamespace(ENERGY="energy", MONETARY="monetary", ENUM="enum"),
       SensorStateClass=types.SimpleNamespace(TOTAL="total"))
async def register_panel(hass, **kwargs):
    hass.panels.append(kwargs)
module("homeassistant.components.panel_custom", async_register_panel=register_panel)
module("homeassistant.components.lovelace")
module("homeassistant.components.lovelace.const", LOVELACE_DATA="lovelace")
module("homeassistant.helpers.entity_registry", async_get=lambda hass: hass.registry, EVENT_ENTITY_REGISTRY_UPDATED="entity_registry_updated",
       async_entries_for_device=lambda registry, device_id, include_disabled_entities=False: [e for e in registry.entities.values() if e.device_id == device_id])
module("homeassistant.helpers.issue_registry", IssueSeverity=types.SimpleNamespace(ERROR="error"), async_create_issue=lambda *args, **values: None, async_delete_issue=lambda *args: None)
module("homeassistant.helpers.config_validation", config_entry_only_config_schema=lambda domain: {"config_entry_only": domain})
module("homeassistant.helpers.device_registry", DeviceInfo=lambda **kwargs: kwargs, async_get=lambda hass: getattr(
    hass, "device_registry", types.SimpleNamespace(async_get=lambda ident: None)))
module("homeassistant.helpers.event", async_track_state_change_event=lambda *args: lambda: None, async_call_later=lambda *args: lambda: None,
       async_track_time_interval=lambda *args: lambda: None)
module("homeassistant.util.dt", utcnow=lambda: clock[0], as_local=lambda value: value, parse_datetime=lambda s: datetime.fromisoformat(s.replace("Z", "+00:00")))
sys.modules["homeassistant.util"].dt = sys.modules["homeassistant.util.dt"]
def connect(hass, signal, fn):
    listeners.append(fn)
    return lambda: listeners.remove(fn) if fn in listeners else None
def send(hass, signal, vehicle):
    for listener in listeners[:]:
        listener(vehicle)
sys.modules["homeassistant.helpers.dispatcher"].async_dispatcher_connect = connect
sys.modules["homeassistant.helpers.dispatcher"].async_dispatcher_send = send
sys.modules["homeassistant.components.websocket_api"].async_register_command = lambda hass, fn: hass.commands.append(fn)


class Flow:
    def __init_subclass__(cls, **kwargs):
        pass
    async def async_set_unique_id(self, ident):
        self.unique_id = ident
    def _abort_if_unique_id_configured(self):
        pass
    def async_show_form(self, **kwargs):
        return {"type": "form", **kwargs}
    def async_create_entry(self, **kwargs):
        return {"type": "create_entry", **kwargs}
    def async_abort(self, **kwargs):
        return {"type": "abort", **kwargs}
module("homeassistant.config_entries", ConfigFlow=Flow, OptionsFlow=Flow)
class Store:
    """In-memory stand-in for homeassistant.helpers.storage.Store (load/save only)."""
    saved = {}
    def __init__(self, hass, version, key):
        self.key = key
    async def async_load(self):
        return Store.saved.get(self.key)
    async def async_save(self, data):
        Store.saved[self.key] = json.loads(json.dumps(data))
    def async_delay_save(self, producer, delay=0):
        """Delayed saves are not run in tests; the real Store schedules them."""
module("homeassistant.helpers.storage", Store=Store)
module("homeassistant.helpers.selector", EntitySelectorConfig=lambda **kwargs: kwargs,
       EntitySelector=lambda cfg: str, SelectSelectorConfig=lambda **kwargs: kwargs,
       SelectSelector=lambda cfg: __import__("voluptuous").In(cfg["options"]))

spec = importlib.util.spec_from_file_location("companion_lifecycle",
    ROOT / "custom_components" / "deepal_companion" / "__init__.py",
    submodule_search_locations=[str(ROOT / "custom_components" / "deepal_companion")])
integration = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = integration
spec.loader.exec_module(integration)
flow_module = importlib.import_module("companion_lifecycle.config_flow")
refuel_mod = importlib.import_module("companion_lifecycle.refuel")


class Resources:
    def __init__(self):
        self.items = []
    async def async_get_info(self):
        return {}
    def async_items(self):
        return self.items
    async def async_create_item(self, item):
        self.items.append({"id": str(len(self.items)), **item})
    async def async_update_item(self, ident, value):
        next(r for r in self.items if r["id"] == ident).update(value)


class Hass:
    def __init__(self, directory):
        self.config = types.SimpleNamespace(path=lambda *parts: str(Path(directory).joinpath(*parts)))
        self.data = {"lovelace": types.SimpleNamespace(resources=Resources())}
        self.commands, self.urls, self.panels = [], [], []
        self.values = {
            "sensor.s05_battery_level": self.state("sensor.s05_battery_level", "20", "%"),
            "sensor.s05_ac_charge_current": self.state("sensor.s05_ac_charge_current", "8", "A"),
            "sensor.s05_dc_charge_current": self.state("sensor.s05_dc_charge_current", "0", "A"),
            "sensor.s05_fuel_level": self.state("sensor.s05_fuel_level", "53", "%"),
        }
        self.states = types.SimpleNamespace(get=lambda entity: self.values.get(entity))
        self.registry = types.SimpleNamespace(async_get=lambda entity: None, entities={})
        async def register(paths):
            self.static_paths = paths
        self.http = types.SimpleNamespace(async_register_static_paths=register)
        self.bus = types.SimpleNamespace(async_listen_once=lambda *args: lambda: None, async_listen=lambda *args: lambda: None)
        async def forward(entry, platforms):
            self.platforms = platforms
        async def unload(entry, platforms):
            return True
        self.config_entries = types.SimpleNamespace(async_forward_entry_setups=forward,
                                                    async_unload_platforms=unload)
    @staticmethod
    def state(entity, value, unit):
        return types.SimpleNamespace(entity_id=entity, state=value, attributes={"unit_of_measurement": unit})
    async def async_add_executor_job(self, fn, *args):
        return await asyncio.to_thread(fn, *args)
    def async_create_task(self, task, name=None):
        return asyncio.create_task(task, name=name)
    def async_create_background_task(self, task, name=None):
        return asyncio.create_task(task, name=name)


class LifecycleTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        listeners.clear()
        self.tmp = tempfile.TemporaryDirectory()
        self.hass = Hass(self.tmp.name)
        self.entry = types.SimpleNamespace(
            unique_id="vehicle", title="Car", data={"name": "Car", "prefix": "s05", "battery_entity": "sensor.s05_battery_level"},
            options={}, async_on_unload=lambda fn: None, add_update_listener=lambda fn: lambda: None)
        self.runtime = None
    async def asyncTearDown(self):
        if self.runtime:
            await self.runtime.stop()
        self.tmp.cleanup()
    async def test_spike_tolerance_follows_the_saved_setting(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        self.runtime.config = {**self.runtime.config, "charge_spike_jump": 35}
        self.assertEqual(self.runtime.spike_jump(), 35)
        for bad in (4, 51, "x", None):
            self.runtime.config["charge_spike_jump"] = bad
            self.assertEqual(self.runtime.spike_jump(), 20)

    async def test_trip_lines_follow_the_switch_a_restart_and_the_removal_of_the_vehicle(self):
        """The real runtime: nothing is saved by default, a drive with the switch on is, and removing the vehicle removes it."""
        def entry(entity, key, ident=""):
            return types.SimpleNamespace(id=ident, entity_id=entity, domain=entity.split(".")[0], device_id="car", platform="deepal", translation_key=key,
                                         unique_id="deepal_x_" + key, disabled_by=None, hidden_by=None, name=None, original_name=None)
        odometer, tracker = "sensor.s05_total_odometer", "device_tracker.s05_location"
        entries = {e.entity_id: e for e in (entry("sensor.s05_battery_level", "battery_level", "vehicle"), entry(odometer, "total_odometer"), entry(tracker, "location"))}
        self.hass.registry = types.SimpleNamespace(entities=entries, async_get=entries.get)
        self.hass.values[odometer] = self.hass.state(odometer, "1000.0", "km")
        event_module, followed = sys.modules["homeassistant.helpers.event"], []
        original = event_module.async_track_state_change_event
        event_module.async_track_state_change_event = lambda hass, ids, action: followed.append((set(ids), action)) or (lambda: None)
        try:
            self.assertTrue(await integration.async_setup(self.hass, {}))
            self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
            self.runtime = self.entry.runtime_data
            hub, positions = self.hass.data["deepal_companion"], self.runtime.trips.positions
            self.assertEqual((positions.on, positions.find()), (False, tracker))
            self.assertFalse([ids for ids, _ in followed if tracker in ids], "the tracker is not even listened to while the switch is off")
            await positions.switch(True)
            report = [action for ids, action in followed if tracker in ids][-1]

            def tell(entity, value, **attributes):
                state = self.hass.state(entity, value, "km")
                state.attributes.update(attributes)
                report(types.SimpleNamespace(data={"entity_id": entity, "new_state": state}))
            for i in range(1, 4):
                tell(odometer, str(1000 + i * .3))
                tell(tracker, "not_home", latitude=41 + i * .003, longitude=23.5, gps_updated=(datetime.now(timezone.utc) - timedelta(seconds=40 - i * 10)).isoformat())
            await self.runtime.refresh()  # a new entity mapping keeps the drive in progress
            self.assertTrue(await integration.async_unload_entry(self.hass, self.entry))
            self.runtime = None
            self.assertTrue(await hub.db("has_positions", "vehicle"), "unloading saved what was still in memory")
            self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
            self.assertTrue(self.entry.runtime_data.trips.positions.on, "the switch survives a restart")
            self.assertTrue(await integration.async_unload_entry(self.hass, self.entry))
            await integration.async_remove_entry(self.hass, self.entry)
            self.assertFalse(await hub.db("has_positions", "vehicle"))
            self.assertFalse((await hub.db("position_switch", "vehicle"))["on"])
            self.assertEqual(len(await hub.db("list_vehicles")), 1, "the archive of the vehicle stays, as before")
            await hub.db("put", "vehicle", "trip_positions", {"on": True})
            await hub.db("add_positions", "vehicle", [(1.0, 41.0, 23.5, "car")])
            self.hass.data.pop("deepal_companion")
            await integration.async_remove_entry(self.hass, self.entry)  # removed while it was not loaded
            self.assertFalse(await hub.db("has_positions", "vehicle"))
        finally:
            event_module.async_track_state_change_event = original

    async def test_an_archive_that_cannot_be_opened_is_reported_and_left_alone(self):
        """Damaged, from a newer version or in use: a clear reason, an entry in Repairs, no change to the file, and a normal start afterwards."""
        class NotReady(Exception):
            def __init__(self, text, **values):
                super().__init__(text)
                self.values = values
        class Refused(NotReady):
            pass
        issues = {}
        module("homeassistant.exceptions", ConfigEntryNotReady=NotReady, ConfigEntryError=Refused)
        registry = types.SimpleNamespace(IssueSeverity=types.SimpleNamespace(ERROR="error"),
                                         async_create_issue=lambda hass, domain, key, **values: issues.update({key: values}),
                                         async_delete_issue=lambda hass, domain, key: issues.pop(key, None))
        helpers = sys.modules["homeassistant.helpers"]
        self.addCleanup(setattr, helpers, "issue_registry", sys.modules["homeassistant.helpers.issue_registry"])
        helpers.issue_registry = registry
        exceptions = sys.modules["homeassistant.exceptions"]
        texts = json.loads((ROOT / "custom_components/deepal_companion/strings.json").read_text(encoding="utf-8"))
        path = Path(self.hass.config.path(".storage", "deepal_companion.sqlite"))
        path.parent.mkdir(parents=True)
        for fault, kind in (("archive_damaged", exceptions.ConfigEntryError), ("archive_newer", exceptions.ConfigEntryError), ("archive_busy", exceptions.ConfigEntryNotReady)):
            with self.subTest(fault=fault), self.assertLogs("companion_lifecycle", "ERROR"):
                path.unlink(missing_ok=True)
                self.hass.data.pop("deepal_companion", None)
                if fault == "archive_damaged":
                    path.write_bytes(b"This is not a database. " * 200)
                elif fault == "archive_newer":
                    db = sqlite3.connect(path)
                    db.execute("CREATE TABLE later (x)")
                    db.execute("PRAGMA user_version=99")
                    db.commit()
                    db.close()
                before = path.read_bytes() if path.exists() else None
                self.assertTrue(await integration.async_setup(self.hass, {}), "the panel still opens and can say why")
                hub = self.hass.data["deepal_companion"]
                if fault == "archive_busy":
                    opened, hub.archive_opened = hub.archive.initialize, False
                    def locked():
                        raise sqlite3.OperationalError("database is locked")
                    hub.archive.initialize = locked
                with self.assertRaises(kind) as caught:
                    await integration.async_setup_entry(self.hass, self.entry)
                self.assertEqual(caught.exception.values["translation_key"], fault)
                self.assertEqual(list(issues), [fault])
                self.assertTrue(texts["issues"][fault]["description"] and texts["exceptions"][fault]["message"])
                for use in (hub.db("list_vehicles"), hub.read_db(lambda db: db.list_vehicles())):
                    with self.assertRaises(RuntimeError):
                        await use
                if before is not None:
                    self.assertEqual(path.read_bytes(), before, "the file is not changed")
        hub.archive.initialize = opened
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        self.assertEqual((issues, hub.archive_fault), ({}, None), "it starts again and the entry in Repairs is gone")
        hub.archive.initialize = locked
        with self.assertLogs("companion_lifecycle", "ERROR"):
            self.assertEqual(await hub.open_archive(), "archive_busy")
        self.assertEqual(len(await hub.db("list_vehicles")), 1, "a short lock does not stop a vehicle that already runs")

    async def test_removing_a_vehicle_that_never_had_an_archive_does_nothing(self):
        await integration.async_remove_entry(self.hass, self.entry)
        self.assertFalse(Path(self.hass.config.path(".storage", "deepal_companion.sqlite")).exists())

    async def test_frontend_files_are_registered_with_cache_headers(self):
        """Versioned frontend URLs may be cached; the static path must ask Home Assistant for the cache header."""
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertEqual(len(self.hass.static_paths), 1)
        self.assertIs(self.hass.static_paths[0][2], True, "cache_headers is enabled for the versioned frontend path")

    async def test_r19_summary_sensor_survives_a_storage_failure(self):
        """R-19: a failed archive read must not escape setup or the update task, and the last value stays."""
        sensor_module = importlib.import_module("companion_lifecycle.sensor")
        class Runtime:
            vehicle = "car"
            entry = types.SimpleNamespace(title="Car")
            hass = self.hass
            def __init__(self):
                self.fail = True
                self.calls = 0
            async def summary_values(self):
                self.calls += 1
                if self.fail:
                    raise OSError("storage read failed")
                return {"sessions": 2, "battery_kwh": 10.0, "cost": 5.0, "unpriced": 0}
        runtime = Runtime()
        sensor = sensor_module.CompanionSensor(runtime, "sessions")
        sensor.hass = self.hass
        sensor.async_on_remove = lambda fn: None
        await sensor.async_added_to_hass()  # a storage failure at setup must not stop the platform
        await asyncio.sleep(0.05)
        self.assertIsNone(getattr(sensor, "_attr_native_value", None))
        sensor._attr_native_value = 7
        await sensor._update()  # a failure during an update must not escape the task
        self.assertEqual(sensor._attr_native_value, 7, "the last good value is kept")
        runtime.fail = False
        await sensor._update()
        self.assertEqual(sensor._attr_native_value, 2, "the next update recovers")

    async def test_registered_fuel_sensor_without_a_state_still_means_plug_in_hybrid(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        self.runtime.config = {**self.runtime.config, "powertrain": "auto", "battery_kwh": 0}
        fuel = self.runtime.entities["fuel"]
        missing = {fuel, "sensor." + self.runtime.config["prefix"] + "_fuel_range"}
        states = self.hass.states.get
        self.hass.states.get = lambda entity: None if entity in missing else states(entity)
        try:
            self.assertEqual(self.runtime.capacity(), 68.8, "no fuel sensor at all: electric")
            self.hass.registry.async_get = lambda entity: object() if entity == fuel else None
            self.assertEqual(self.runtime.capacity(), 18.4, "registered but not loaded yet: plug-in hybrid")
        finally:
            self.hass.states.get = states

    async def test_phev_archive_selects_fuel_range(self):
        """A plug-in hybrid archives its petrol range through the existing entity selection."""
        self.hass.values["sensor.s05_fuel_range"] = self.hass.state("sensor.s05_fuel_range", "401", "km")
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        self.assertTrue(self.runtime.has_fuel())
        self.assertEqual(self.runtime.entities.get("fuel_range"), "sensor.s05_fuel_range")

    async def test_bev_archive_does_not_select_fuel_range(self):
        """An electric car does not archive petrol-range data."""
        self.hass.values["sensor.s05_fuel_range"] = self.hass.state("sensor.s05_fuel_range", "401", "km")
        self.entry.options = {"powertrain": "ev"}
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        self.assertFalse(self.runtime.has_fuel())
        self.assertNotIn("fuel_range", self.runtime.entities)

    async def feed_volume(self, readings):
        entity = self.runtime.entities["volume"]
        for t, value in readings:
            self.runtime.queue.put_nowait((t, entity, value, "L", self.runtime.snapshot()))
        await self.runtime.queue.join()
        return await self.hass.data[integration.DOMAIN].db("refuels", "vehicle", None, None, True)

    async def start_car(self, **settings):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        if settings:  # saved like the card does: a vehicle setting, so it survives a restart
            hub = self.hass.data[integration.DOMAIN]
            view = (await hub.db("list_vehicles"))[0]["views"][0]["id"]
            await hub.db("patch_config", "vehicle", view, settings)
            self.runtime.config = {**self.runtime.config, **settings}
        if self.runtime._refuel_recovery is not None:
            await self.runtime._refuel_recovery

    async def test_a_hybrid_refuel_is_detected_saved_once_and_survives_a_restart(self):
        await self.start_car(refuel_source="volume")
        self.assertTrue(self.runtime.refuel_enabled())
        t0 = 1_780_000_000
        rows = await self.feed_volume([(t0, "12.4"), (t0 + 60, "12.3"), (t0 + 3600, "43.8")])
        self.assertEqual(rows, [], "one high reading is only a candidate")
        await self.runtime.stop()
        self.assertIn("refuel", await self.hass.data[integration.DOMAIN].db("get", "vehicle", "engine"))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        rows = await self.feed_volume([(t0 + 3700, "43.7"), (t0 + 3800, "43.7")])
        self.assertEqual([(r["litres_estimated"], r["status"]) for r in rows], [(31.5, "pending")])

    async def test_a_fresh_detector_is_seeded_from_the_archive(self):
        await self.start_car(refuel_source="volume")
        t0 = 1_780_000_000
        entity = self.runtime.entities["volume"]
        hub = self.hass.data[integration.DOMAIN]
        await hub.db("record_update", "vehicle", [(entity, t0 - 7200, "12.5", "L"), (entity, t0 - 3600, "12.4", "L")], [], {})
        self.runtime.engine.state.pop("refuel", None)  # as after the upgrade: no saved detector state
        self.runtime.__dict__.pop("_refuel_seeds_tried", None)
        rows = await self.feed_volume([(t0, "43.8"), (t0 + 60, "43.6")])
        self.assertEqual([(r["litres_estimated"], r["quality"]) for r in rows], [(31.4, "confirmed")])

    async def feed_level(self, readings):
        entity = self.runtime.entities["fuel"]
        for t, value in readings:
            self.runtime.queue.put_nowait((t, entity, value, "%", self.runtime.snapshot()))
        await self.runtime.queue.join()
        return await self.hass.data[integration.DOMAIN].db("refuels", "vehicle", None, None, True)

    async def test_level_mode_ignores_litres(self):
        await self.start_car(refuel_source="level")
        self.assertTrue(self.runtime.refuel_enabled())
        t0 = time.time() + 60  # after the start-up heartbeat reading, which the detector has already seen
        rows = await self.feed_volume([(t0, "12.4"), (t0 + 60, "12.3"), (t0 + 3600, "43.8"), (t0 + 3660, "43.7")])
        self.assertEqual(rows, [], "the litre sensor is not the chosen source")
        rows = await self.feed_level([(t0 + 9000, "25"), (t0 + 9060, "26"), (t0 + 12600, "79"), (t0 + 12660, "81")])
        self.assertEqual([(r["source"], r["quality"], round(r["litres"], 2)) for r in rows], [("fuel_percent", "percent", 28.56)])
        self.assertEqual((await self.hass.data[integration.DOMAIN].db("pending_refuels", "vehicle"))["count"], 1)
        self.assertNotIn("refuel", self.runtime.engine.state)

    async def test_litre_mode_uses_only_litres(self):
        await self.start_car(refuel_source="volume")
        t0 = time.time() + 60
        rows = await self.feed_level([(t0, "25"), (t0 + 60, "26"), (t0 + 3600, "79"), (t0 + 3660, "81")])
        self.assertEqual(rows, [], "the fuel level is not the chosen source")
        rows = await self.feed_volume([(t0 + 9000, "12.4"), (t0 + 9060, "12.3"), (t0 + 12600, "43.8"), (t0 + 12660, "43.7")])
        self.assertEqual([(r["source"], r["quality"], r["litres"]) for r in rows], [("sensor", "confirmed", 31.5)])
        self.assertNotIn("refuel_pct", self.runtime.engine.state)

    async def test_a_tank_capacity_change_never_looks_like_a_refuel(self):
        await self.start_car(refuel_source="level")
        t0 = time.time() + 60
        self.runtime.config = {**self.runtime.config, "fuel_tank_l": 51}
        await self.feed_level([(t0, "50"), (t0 + 60, "50.5")])
        self.runtime.config = {**self.runtime.config, "fuel_tank_l": 65}  # the user raises the tank capacity
        rows = await self.feed_level([(t0 + 120, "50"), (t0 + 180, "49.5")])
        self.assertEqual(rows, [], "an unchanged level after a capacity change is not a refuel")
        self.assertEqual(self.runtime.engine.state["refuel_pct"]["capacity"], 65)

    async def test_a_switch_to_litres_keeps_records_and_counts_one_refuel_once(self):
        await self.start_car(refuel_source="level")
        hub, volume, t0 = self.hass.data[integration.DOMAIN], self.runtime.entities["volume"], time.time() + 60
        await hub.db("record_update", "vehicle", [(volume, t0 - 600, "12.8", "L"), (volume, t0 - 540, "12.7", "L")], [], {})
        rows = await self.feed_level([(t0, "25"), (t0 + 60, "26"), (t0 + 3600, "79"), (t0 + 3660, "81")])
        self.assertEqual([r["source"] for r in rows], ["fuel_percent"])
        self.runtime.config = {**self.runtime.config, "refuel_source": "volume"}  # the owner switches to litres
        # the litre detector starts from its last archived readings (before the refuel) and sees the same rise: not added
        rows = await self.feed_volume([(t0 + 4000, "41.3"), (t0 + 4060, "41.2")])
        self.assertEqual([r["source"] for r in rows], ["fuel_percent"])
        self.assertEqual((self.runtime.engine.state["refuel_src"], "refuel_pct" in self.runtime.engine.state), ("volume", False))
        self.assertTrue(self.runtime.engine.state["refuel"]["event"]["supported"], "the litre detector did see the rise")
        # the next refuel comes from litres (records are listed up to one day ahead); the fuel-level record stays
        rows = await self.feed_volume([(t0 + 20000, "20"), (t0 + 20060, "20.2"), (t0 + 23600, "50"), (t0 + 23660, "49.8")])
        self.assertEqual(sorted((r["source"], r["litres"]) for r in rows), [("fuel_percent", 28.56), ("sensor", 30.0)])
        # fuel level readings are ignored now
        rows = await self.feed_level([(t0 + 40000, "30"), (t0 + 40060, "31"), (t0 + 43600, "95"), (t0 + 43660, "94")])
        self.assertEqual(len(rows), 2)

    async def test_the_history_recovery_runs_once_with_the_active_source(self):
        await self.start_car(refuel_source="level")
        hub, level, volume, now = self.hass.data[integration.DOMAIN], self.runtime.entities["fuel"], self.runtime.entities["volume"], time.time()
        await hub.db("put", "vehicle", "refuel_recovered", 1)  # an install where the old litre pass already ran
        await hub.db("put", "vehicle", "refuel_history_done", 1)  # the v1 flag (archive only) must not block the v2 rerun
        with hub.archive.connect() as db:
            db.execute("DELETE FROM kv WHERE vehicle='vehicle' AND key=?", (refuel_mod.HISTORY_FLAG,))
        await hub.db("record_update", "vehicle", [(level, now - 9000, "20", "%"), (level, now - 8940, "20.5", "%"),
                                                  (level, now - 5000, "85", "%"), (level, now - 4940, "84.5", "%"),
                                                  (volume, now - 9000, "10", "L"), (volume, now - 8940, "10.1", "L"),
                                                  (volume, now - 5000, "43", "L"), (volume, now - 4940, "43.1", "L")], [], {})
        await self.runtime._recover_refuels()
        rows = await hub.db("refuels", "vehicle", None, None, True)
        self.assertEqual([(r["source"], r["quality"]) for r in rows], [("fuel_percent", "recovered")])
        self.assertIsNotNone(await hub.db("get", "vehicle", refuel_mod.HISTORY_FLAG))
        # never again, also not for litres after a switch
        self.runtime.config = {**self.runtime.config, "refuel_source": "volume"}
        await self.runtime._recover_refuels()
        self.assertEqual(len(await hub.db("refuels", "vehicle", None, None, True)), 1)

    async def test_an_electric_car_ignores_the_fuel_level(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        self.runtime.config = {**self.runtime.config, "powertrain": "ev"}
        rows = await self.feed_level([(1_780_000_000, "20"), (1_780_000_060, "21"), (1_780_003_600, "90"), (1_780_003_660, "89")])
        self.assertEqual(rows, [])
        self.assertNotIn("refuel_pct", self.runtime.engine.state)

    async def test_an_electric_car_or_detection_off_never_detects(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        t0 = 1_780_000_000
        for config in ({"powertrain": "ev"}, {"powertrain": "phev", "refuel_detection": False}):
            self.runtime.config = {**self.runtime.config, **config}
            self.assertFalse(self.runtime.refuel_enabled())
            rows = await self.feed_volume([(t0, "12.4"), (t0 + 60, "12.3"), (t0 + 3600, "43.8"), (t0 + 3700, "43.7")])
            self.assertEqual(rows, [])
            self.assertFalse({"refuel", "refuel_pct", "refuel_src"} & set(self.runtime.engine.state))
            t0 += 86400

    async def test_stop_does_not_hang_when_the_worker_never_finishes(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        self.runtime.stop_timeout = .1
        self.runtime.queue._unfinished_tasks += 1
        self.runtime.queue._finished.clear()  # put_nowait() would clear it; the forced count must too
        await asyncio.wait_for(self.runtime.stop(), 3)
        self.assertIsNone(self.runtime.worker)
        self.runtime = None

    async def test_refresh_blocked_by_stop_adds_no_listeners(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        runtime = self.runtime
        subscribed, refreshed = [], []
        module_ = importlib.import_module("companion_lifecycle.runtime")
        original_track = module_.async_track_state_change_event
        module_.async_track_state_change_event = lambda *a, **k: subscribed.append(a) or (lambda: None)
        runtime.plan_log = types.SimpleNamespace(refresh=lambda: refreshed.append("plan"), stop=lambda: asyncio.sleep(0))
        runtime.car_log = types.SimpleNamespace(refresh=lambda: refreshed.append("car"), stop=lambda: asyncio.sleep(0))
        runtime.valet = types.SimpleNamespace(refresh=lambda: refreshed.append("valet"), stop=lambda: asyncio.sleep(0))
        gate = asyncio.Event()
        real_db = runtime.hub.db
        async def blocked(*args):
            if args[0] == "get" and "costs" in args:
                await gate.wait()
            return await real_db(*args)
        runtime.hub.db = blocked
        try:
            task = asyncio.ensure_future(runtime.refresh())
            await asyncio.sleep(0.05)
            self.assertFalse(task.done())
            await runtime.stop()
            gate.set()
            await asyncio.wait_for(task, 3)
        finally:
            module_.async_track_state_change_event = original_track
            runtime.hub.db = real_db
        self.assertEqual(subscribed, [])
        self.assertEqual(refreshed, [])
        self.assertFalse(hasattr(runtime, "state_unsub"))
        self.runtime = None

    async def test_valet_is_created_refreshed_and_stopped_before_car_log(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        runtime = self.runtime
        self.assertIsNotNone(runtime.valet, "the Valet manager starts with the vehicle")
        refreshed, stopped = [], []
        runtime.plan_log = types.SimpleNamespace(refresh=lambda: refreshed.append("plan"), stop=lambda: stopped.append("plan") or asyncio.sleep(0))
        runtime.car_log = types.SimpleNamespace(refresh=lambda: refreshed.append("car"), stop=lambda: stopped.append("car") or asyncio.sleep(0))
        runtime.valet = types.SimpleNamespace(refresh=lambda: refreshed.append("valet"), stop=lambda: stopped.append("valet") or asyncio.sleep(0))
        runtime.departure = types.SimpleNamespace(stop=lambda: stopped.append("departure") or asyncio.sleep(0))
        runtime.trips = types.SimpleNamespace(refresh=lambda: refreshed.append("trips"), stop=lambda: stopped.append("trips") or asyncio.sleep(0))
        runtime.phone = types.SimpleNamespace(configure=lambda: None, stop=lambda: stopped.append("phone") or asyncio.sleep(0))
        await runtime.refresh()
        await runtime.queue.join()
        self.assertIn("valet", refreshed)
        self.assertLess(refreshed.index("car"), refreshed.index("valet"))
        await runtime.stop()
        self.runtime = None
        self.assertEqual(stopped, ["departure", "valet", "plan", "car", "phone", "trips"])

    async def test_tick_queue_is_coalesced_while_writes_stall(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        hub = self.hass.data[integration.DOMAIN]
        release = threading.Event()
        real_record = hub.archive.record_update
        def stalled(*args):
            release.wait(5)
            return real_record(*args)
        hub.archive.record_update = stalled
        try:
            self.runtime._tick(None)
            for _ in range(50):
                self.runtime._tick(None)
            await asyncio.sleep(0.05)  # the worker takes the first tick, then blocks in the write
            ticks = [item for item in self.runtime.queue._queue if item is not None and item[1] is None]
            self.assertLessEqual(len(ticks), 1)
        finally:
            release.set()
            hub.archive.record_update = real_record
            await asyncio.sleep(0.1)
            await asyncio.wait_for(self.runtime.stop(), 3)
        self.runtime = None

    async def test_tick_flag_resets_even_when_that_tick_fails(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        runtime_module = sys.modules["companion_lifecycle.runtime"]
        real_deepcopy = runtime_module.deepcopy
        calls = {"n": 0}
        def failing_once(value):
            calls["n"] += 1
            if calls["n"] == 1:
                raise RuntimeError("tick failed once")
            return real_deepcopy(value)
        runtime_module.deepcopy = failing_once
        try:
            self.runtime._tick(None)
            await asyncio.wait_for(self.runtime.queue.join(), 3)
        finally:
            runtime_module.deepcopy = real_deepcopy
        self.assertFalse(self.runtime._tick_pending)
        self.runtime._tick(None)
        self.assertTrue(self.runtime._tick_pending)
        await asyncio.wait_for(self.runtime.queue.join(), 3)
        await asyncio.wait_for(self.runtime.stop(), 3)
        self.runtime = None

    async def settle_refresh(self):
        """Wait for the debounced registry refresh itself (not wall time); a no-op when none is pending."""
        task = self.runtime._refresh_task
        if task is not None:
            await asyncio.wait_for(asyncio.shield(task), 5)

    async def test_registry_events_refresh_only_related_sensors_once(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        self.runtime.refresh_delay = .05
        calls = []
        real_refresh = self.runtime.refresh
        async def counting_refresh():
            calls.append(1)
            await real_refresh()
        self.runtime.refresh = counting_refresh
        self.runtime._registry_event(types.SimpleNamespace(data={"action": "create", "entity_id": "sensor.unrelated"}))
        self.assertIsNone(self.runtime._refresh_task)  # nothing was scheduled
        await self.settle_refresh()
        self.assertEqual(calls, [])  # unrelated entities are ignored
        known = next(iter(self.runtime.entities.values()))
        renamed = types.SimpleNamespace(data={"action": "update", "entity_id": "sensor.renamed", "old_entity_id": known})
        self.runtime._registry_event(renamed)
        self.runtime._registry_event(renamed)  # a second event in the same quiet period adds no refresh
        await self.settle_refresh()
        self.assertEqual(len(calls), 1)
        self.assertEqual(self.runtime.names.renamed, set())  # the refresh compared the names
        await asyncio.wait_for(self.runtime.stop(), 3)
        self.runtime = None

    async def test_archive_status_reports_ok_degraded_and_stopped(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        status = importlib.import_module("companion_lifecycle.sensor").ArchiveStatusSensor(self.runtime)
        await status.async_update()
        self.assertEqual(status._attr_native_value, "ok")
        self.runtime.degraded_reason = "Repeated recording failures"
        await status.async_update()
        self.assertEqual(status._attr_native_value, "degraded")
        self.assertEqual(status._attr_extra_state_attributes["problem"], "Repeated recording failures")
        self.runtime.degraded_reason = None
        await asyncio.wait_for(self.runtime.stop(), 3)
        await status.async_update()
        self.assertEqual(status._attr_native_value, "stopped")
        self.runtime = None

    async def test_entity_removal_and_recreation_refresh_once_with_one_listener(self):
        registrations = []
        def record(event, fn):
            entry = (event, fn)
            registrations.append(entry)
            return lambda: registrations.remove(entry)
        self.hass.bus.async_listen = record
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        self.assertEqual(len([e for e in registrations if e[0] == "entity_registry_updated"]), 1)
        self.runtime.refresh_delay = .05
        calls = []
        real_refresh = self.runtime.refresh
        async def counting_refresh():
            calls.append(1)
            await real_refresh()
        self.runtime.refresh = counting_refresh
        known = next(iter(self.runtime.entities.values()))
        self.runtime._registry_event(types.SimpleNamespace(data={"action": "remove", "entity_id": known}))
        await self.settle_refresh()
        self.assertEqual(len(calls), 1)  # removing a known sensor refreshes once
        self.runtime._registry_event(types.SimpleNamespace(data={"action": "create", "entity_id": known}))
        await self.settle_refresh()
        self.assertEqual(len(calls), 2)  # recreating it refreshes once more
        await asyncio.wait_for(self.runtime.stop(), 3)
        self.assertEqual([e for e in registrations if e[0] == "entity_registry_updated"], [])  # no leaked listener
        self.runtime = None

    async def test_failed_setup_clears_hub_entry_even_when_cleanup_also_fails(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        hub = self.hass.data[integration.DOMAIN]
        runtime_cls = integration.VehicleRuntime
        original_start, original_stop = runtime_cls.start, runtime_cls.stop
        async def failing_start(runtime):
            raise RuntimeError("startup failed")
        async def failing_stop(runtime):
            raise RuntimeError("cleanup failed")
        runtime_cls.start, runtime_cls.stop = failing_start, failing_stop
        try:
            with self.assertRaisesRegex(RuntimeError, "startup failed"):
                await integration.async_setup_entry(self.hass, self.entry)
        finally:
            runtime_cls.start, runtime_cls.stop = original_start, original_stop
        self.assertNotIn(self.entry.unique_id, hub.vehicles)
        self.assertIsNone(self.entry.runtime_data)

    async def test_transient_engine_copy_failure_keeps_the_worker_running(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        runtime_module = sys.modules["companion_lifecycle.runtime"]
        real_deepcopy = runtime_module.deepcopy
        calls = {"n": 0}
        def flaky_deepcopy(value):
            calls["n"] += 1
            if calls["n"] == 1:
                raise RuntimeError("copy failed once")
            return real_deepcopy(value)
        runtime_module.deepcopy = flaky_deepcopy
        try:
            now = clock[0].timestamp()
            self.runtime.queue.put_nowait((now, None, None, "", {}))
            self.runtime.queue.put_nowait((now, None, None, "", {}))
            await asyncio.wait_for(self.runtime.queue.join(), 3)
        finally:
            runtime_module.deepcopy = real_deepcopy
        self.assertFalse(self.runtime.worker.done())
        self.assertEqual(self.runtime._worker_failures, 0)
        self.assertIsNone(self.runtime.degraded_reason)

    async def test_incomplete_shutdown_keeps_last_checkpoint_and_writes_marker(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        hub = self.hass.data[integration.DOMAIN]
        vehicle = self.entry.unique_id
        before = hub.archive.get(vehicle, "engine")
        self.runtime.engine.state["unsaved_in_memory"] = True
        self.runtime.stop_timeout = .1
        self.runtime.incomplete_wait = .1
        self.runtime.queue._unfinished_tasks += 1
        self.runtime.queue._finished.clear()  # put_nowait() would clear it; the forced count must too
        await asyncio.wait_for(self.runtime.stop(), 3)
        self.assertEqual(hub.archive.get(vehicle, "engine"), before)
        marker = hub.archive.get(vehicle, "archive_incomplete_shutdown")
        self.assertIsNotNone(marker)
        self.runtime = None

    async def test_every_frontend_module_import_carries_the_cache_revision(self):
        """An import without it keeps the browser's old copy of that module next to the new page."""
        import re
        from pathlib import Path
        front = Path(__file__).resolve().parents[1] / "custom_components" / "deepal_companion" / "frontend"
        bare = [f"{path.name}: {found}" for path in front.glob("*.js")
                for found in re.findall(r"""(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']((?:\./|/deepal_companion/)[^"'?]+\.js)["']""", path.read_text(encoding="utf-8"))]
        self.assertEqual(bare, [])

    async def test_interrupted_shutdown_marker_survives_restart(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        self.runtime.stop_timeout = .1
        self.runtime.incomplete_wait = .1
        self.runtime.queue._unfinished_tasks += 1
        self.runtime.queue._finished.clear()  # put_nowait() would clear it; the forced count must too
        await asyncio.wait_for(self.runtime.stop(), 3)
        self.runtime = None
        hub = self.hass.data[integration.DOMAIN]
        vehicle = self.entry.unique_id
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        self.assertIsNotNone(hub.archive.get(vehicle, "archive_incomplete_shutdown"))
        self.assertIsNotNone(self.runtime.interrupted_shutdown, "the marker is kept and exposed for Health")

    async def test_late_commit_after_shutdown_keeps_batch_and_checkpoint_consistent(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        hub = self.hass.data[integration.DOMAIN]
        vehicle = self.entry.unique_id
        release = threading.Event()
        real_record = hub.archive.record_update
        def slow_record(*args):
            release.wait(5)  # the write is still running in the executor when shutdown gives up
            return real_record(*args)
        hub.archive.record_update = slow_record
        self.runtime.stop_timeout = .1
        self.runtime.incomplete_wait = .1
        self.runtime.marker_timeout = 1
        self.runtime.queue.put_nowait((clock[0].timestamp(), None, None, "", {}))
        for _ in range(200):
            if self.runtime._inflight is not None:
                break
            await asyncio.sleep(.01)
        self.assertIsNotNone(self.runtime._inflight)
        self.runtime.queue._unfinished_tasks += 1
        self.runtime.queue._finished.clear()  # put_nowait() would clear it; the forced count must too
        started = time.monotonic()
        try:
            await asyncio.wait_for(self.runtime.stop(), 5)
        finally:
            release.set()
            await asyncio.sleep(0.3)
        elapsed = time.monotonic() - started
        self.assertLess(elapsed, 3)  # shutdown stays bounded while the write is still running
        self.assertIsNotNone(hub.archive.get(vehicle, "archive_incomplete_shutdown"))
        expected = json.loads(json.dumps(self.runtime.engine.state))
        release.set()
        for _ in range(300):  # wait for the late commit to finish
            if self.runtime._inflight is None:
                break
            await asyncio.sleep(.01)
        await asyncio.sleep(.1)
        hub.archive.record_update = real_record
        self.assertEqual(json.loads(json.dumps(hub.archive.get(vehicle, "engine"))), expected)
        self.runtime = None

    async def test_marker_write_timeout_does_not_block_shutdown(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        hub = self.hass.data[integration.DOMAIN]
        release = threading.Event()
        real_add = hub.archive.add_interrupted_shutdown
        def stuck_add(*args):
            release.wait(5)
            return real_add(*args)
        hub.archive.add_interrupted_shutdown = stuck_add
        vehicle = self.entry.unique_id
        self.runtime.stop_timeout = .1
        self.runtime.incomplete_wait = .1
        self.runtime.marker_timeout = .2
        self.runtime.queue._unfinished_tasks += 1
        self.runtime.queue._finished.clear()  # put_nowait() would clear it; the forced count must too
        started = time.monotonic()
        try:
            await asyncio.wait_for(self.runtime.stop(), 5)
        finally:
            release.set()
            await asyncio.sleep(0.3)
        elapsed = time.monotonic() - started
        hub.archive.add_interrupted_shutdown = real_add
        self.assertLess(elapsed, 3)  # a stuck marker write is abandoned after marker_timeout
        self.runtime = None
        record = hub.archive.get(vehicle, "archive_incomplete_shutdown")
        self.assertEqual(len(record["events"]), 1, "it completed late, once")
        self.assertEqual(hub.pending_shutdowns[vehicle], [])
        hub.archive.add_interrupted_shutdown(vehicle, record["events"][0])
        self.assertEqual(hub.archive.get(vehicle, "archive_incomplete_shutdown"), record, "writing it again changes nothing")

    async def test_a_record_that_could_not_be_written_is_added_at_the_next_start(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        hub = self.hass.data[integration.DOMAIN]
        vehicle = self.entry.unique_id
        real_add = hub.archive.add_interrupted_shutdown
        def broken(*args):
            raise OSError("disk full")
        hub.archive.add_interrupted_shutdown = broken
        self.runtime.stop_timeout = self.runtime.incomplete_wait = .1
        self.runtime.queue._unfinished_tasks += 1
        self.runtime.queue._finished.clear()
        await asyncio.wait_for(self.runtime.stop(), 5)
        self.runtime = None
        self.assertIsNone(hub.archive.get(vehicle, "archive_incomplete_shutdown"))
        hub.archive.add_interrupted_shutdown = real_add
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        self.assertEqual(len(self.runtime.interrupted_shutdown["events"]), 1)
        self.assertEqual(hub.pending_shutdowns[vehicle], [])

    async def test_card_page_sidebar_switch_keeps_page_registered(self):
        await integration.async_setup(self.hass, {})
        hub = self.hass.data["deepal_companion"]
        card = lambda: [p for p in self.hass.panels if p["frontend_url_path"] == "deepal-companion-card"]
        self.assertIsNone(card()[0]["sidebar_title"])  # default off
        await hub.set_card_panel(False)
        self.assertEqual(len(card()), 1)
        self.assertIsNone(card()[0]["sidebar_title"])
        self.assertEqual(len(self.hass.panels), 2)
        await hub.set_card_panel(True)
        self.assertEqual(card()[0]["sidebar_title"], "Deepal Card")

    async def test_three_older_settings_stores_are_imported_once_into_one(self):
        # Other test modules replace the storage module with their own stand-in, so seed through the
        # Store the integration actually imports, not through this file's class.
        import sys
        store = sys.modules["homeassistant.helpers.storage"].Store
        await store(self.hass, 1, "deepal_companion.settings").async_save(None)  # not saved yet: the import runs
        await store(self.hass, 1, "deepal_companion.card_panel").async_save({"sidebar": True, "vehicle_id": "v1", "view_id": "profile-a", "design": "wide"})
        await store(self.hass, 1, "deepal_companion.language").async_save({"language": "el"})
        await store(self.hass, 1, "deepal_companion.update_rate").async_save({"seconds": 300})
        await integration.async_setup(self.hass, {})
        hub = self.hass.data["deepal_companion"]
        self.assertTrue(hub.card_panel_in_sidebar)
        self.assertEqual(hub.card_panel_pin, {"vehicle_id": "v1", "view_id": "profile-a", "design": "wide"})
        self.assertEqual((hub.language, hub.update_rate), ("el", 300))
        self.assertEqual(await store(self.hass, 1, "deepal_companion.settings").async_load(), {
            "sidebar": True, "vehicle_id": "v1", "view_id": "profile-a", "design": "wide", "language": "el", "update_rate": 300})
        await hub.set_update_rate(600)
        await hub.set_language("es")
        self.assertEqual((await store(self.hass, 1, "deepal_companion.settings").async_load())["update_rate"], 600)
        self.assertEqual((await store(self.hass, 1, "deepal_companion.settings").async_load())["language"], "es")
        self.assertEqual((await store(self.hass, 1, "deepal_companion.settings").async_load())["vehicle_id"], "v1")  # a save never drops the other settings
        self.assertEqual(await store(self.hass, 1, "deepal_companion.update_rate").async_load(), {"seconds": 300})  # the old store is left untouched

    async def test_lovelace_resources_follow_the_revision(self):
        """An older URL of Companion's own loader or card is brought to the current query (2.1.1, the published 2.1.2 with its
        doubled revision, a direct card entry); nothing is removed and no other resource is touched; a second run writes nothing."""
        const = importlib.import_module("companion_lifecycle.const")
        query, base = const.FRONTEND_QUERY, "/deepal_companion/frontend/"
        self.assertEqual(query, "?v=%s&rev=%s" % (const.VERSION, const.FRONTEND_REVISION))
        resources = self.hass.data["lovelace"].resources
        resources.items = [
            {"id": "a", "res_type": "module", "url": base + "loader.js?v=2.1.1"},
            {"id": "b", "res_type": "module", "url": base + "loader.js?v=2.1.2&rev=20261213-02&rev=20261213-02"},
            {"id": "c", "res_type": "module", "url": base + "companion-card.js?v=2.1.1"},
            {"id": "d", "res_type": "module", "url": "/local/other-card.js?v=1"},
            {"id": "e", "res_type": "module", "url": "/hacsfiles/deepal-s05-card/deepal-s05-card.js"},
        ]
        await integration._update_lovelace_resources(self.hass)
        urls = {item["id"]: item["url"] for item in resources.items}
        for ident, name in (("a", "loader.js"), ("b", "loader.js"), ("c", "companion-card.js")):
            self.assertEqual(urls[ident], base + name + query)
        self.assertEqual(urls["d"], "/local/other-card.js?v=1")
        self.assertEqual(urls["e"], "/hacsfiles/deepal-s05-card/deepal-s05-card.js")
        self.assertEqual(len(resources.items), 5, "nothing is added when a loader exists and nothing is removed")
        before = [dict(item) for item in resources.items]
        await integration._update_lovelace_resources(self.hass)
        self.assertEqual(resources.items, before, "a second run is a no-op")
        resources.items = [{"id": "x", "res_type": "module", "url": "/local/other-card.js"}]
        await integration._update_lovelace_resources(self.hass)
        self.assertEqual([item["url"] for item in resources.items], ["/local/other-card.js", base + "loader.js" + query],
                         "a missing loader is added after the owner's own entries")
        yaml = types.SimpleNamespace(async_get_info=resources.async_get_info, async_items=lambda: [{"id": "y", "url": base + "loader.js?v=2.1.1"}])
        self.hass.data["lovelace"].resources = yaml
        await integration._update_lovelace_resources(self.hass)  # YAML resources are read-only: no error, no write

    async def test_setup_resources_and_backend_start_stop(self):
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertEqual(len(self.hass.commands), 5)  # request, card panel, live updates, charge plan, car log
        self.assertEqual(len(self.hass.panels), 2)
        self.assertEqual(self.hass.panels[1]["frontend_url_path"], "deepal-companion-card")
        self.assertEqual(len(self.hass.data["lovelace"].resources.items), 1)
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        summary = await self.hass.data["deepal_companion"].db("summary", "vehicle")
        self.assertIsNotNone(summary["active"])
        active = summary["active"]
        self.hass.values["sensor.s05_battery_level"].state = "70"
        self.runtime._tick(clock[0])
        await self.runtime.queue.join()
        self.runtime._tick(clock[0])  # a large jump counts once the next reading confirms it
        await self.runtime.queue.join()
        updated = (await self.hass.data["deepal_companion"].db("summary", "vehicle"))["active"]
        self.assertEqual(updated["id"], active["id"])
        self.assertAlmostEqual(updated["kwh"], 9.2)
        await self.runtime.stop()
        self.runtime = None
        # A new runtime recovers the same in-progress session from SQLite.
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        recovered = (await self.hass.data["deepal_companion"].db("summary", "vehicle"))["active"]
        self.assertEqual(recovered["id"], active["id"])
        self.assertEqual(recovered["from"], 20)

    async def test_entry_setup_recreates_empty_archive_after_global_setup(self):
        await integration.async_setup(self.hass, {})
        hub = self.hass.data["deepal_companion"]
        # Simulate the reported zero-byte replacement after the global schema
        # initialization, before the config-entry setup/reload.
        Path(hub.archive.path).write_bytes(b"")
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        cars = await hub.db("list_vehicles")
        self.assertEqual(len(cars), 1)
        self.assertEqual(len(cars[0]["views"]), 3)

    async def test_entry_schema_recheck_preserves_existing_settings_and_ids(self):
        await integration.async_setup(self.hass, {})
        await integration.async_setup_entry(self.hass, self.entry)
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        hub = self.hass.data["deepal_companion"]
        original = (await hub.db("list_vehicles"))[0]["views"]
        view = original[0]["id"]
        await hub.db("patch_config", "vehicle", view, {"car_color": "white"})
        original = (await hub.db("list_vehicles"))[0]["views"]
        await integration.async_unload_entry(self.hass, self.entry)
        self.runtime = None
        await integration.async_setup_entry(self.hass, self.entry)
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        self.assertEqual((await hub.db("list_vehicles"))[0]["views"], original)
        self.assertEqual((await hub.db("config", "vehicle", view))["config"]["car_color"], "white")

    async def test_setup_confirms_vehicle_and_name(self):
        self.add_battery("sensor.s05_battery_level")
        flow = flow_module.CompanionConfigFlow()
        flow.hass = self.hass
        result = await flow.async_step_user()
        self.assertEqual(result["type"], "form")
        self.assertEqual(result["step_id"], "confirm")
        self.assertEqual([key.schema for key in result["data_schema"].schema],
                         ["name", "powertrain", "drive", "car_color", "iso_wheels"])
        result = await flow.async_step_confirm({"name": " "})
        self.assertEqual(result["errors"]["name"], "name_required")
        result = await flow.async_step_confirm({"name": "My car"})
        self.assertEqual(result["type"], "create_entry")
        self.assertEqual(result["data"]["battery_entity"], "sensor.s05_battery_level")
        self.assertEqual(result["data"]["prefix"], "s05")
        self.assertEqual(result["data"]["name"], "My car")

    async def test_options_form_keeps_complete_app_link(self):
        flow = flow_module.CompanionOptionsFlow()
        flow.hass, flow.config_entry = self.hass, self.entry
        result = await flow.async_step_init()
        self.assertEqual(result["description_placeholders"]["panel_url"], "/deepal-companion")

    def fuel_entity(self, battery, ident="sensor.renamed_petrol", key="fuel_range"):
        fuel = self.add_battery(ident, key=key)
        fuel.device_id = battery.device_id
        return fuel

    async def test_hybrid_detected_from_renamed_owned_sensor_requires_confirmation(self):
        battery = self.add_battery("sensor.s05_battery_level")
        fuel = self.fuel_entity(battery)
        self.hass.values[fuel.entity_id].state = "unavailable"
        flow = flow_module.CompanionConfigFlow()
        flow.hass = self.hass
        result = await flow.async_step_user()
        self.assertEqual(result["type"], "form")
        defaults = {key.schema: key.default() for key in result["data_schema"].schema}
        self.assertEqual(defaults["powertrain"], "phev")
        # Discovery of a plug-in hybrid preselects the 18-inch Pro wheels.
        self.assertEqual(defaults["iso_wheels"], "pro")
        self.assertNotIn("fuel_max", defaults)
        self.assertNotIn("fuel_tank_liters", defaults)
        result = await flow.async_step_confirm({"name": "Car", "powertrain": "ev",
                                               "car_color": "white", "iso_wheels": "pro"})
        self.assertEqual(result["data"]["powertrain"], "ev")
        self.assertEqual(result["data"]["car_color"], "white")
        self.assertEqual(result["data"]["iso_wheels"], "pro")

    def test_type_detection_ignores_other_cars_and_handles_empty_tank(self):
        battery = self.add_battery("sensor.first_battery_level")
        other = self.add_battery("sensor.second_battery_level")
        self.fuel_entity(other)
        self.assertEqual(flow_module.detect_powertrain(self.hass, battery), "ev")
        fuel = self.fuel_entity(battery, "sensor.first_fuel_level", key=None)
        self.hass.values[fuel.entity_id].state = "0"
        self.assertEqual(flow_module.detect_powertrain(self.hass, battery), "phev")
        battery.device_id = None
        self.assertEqual(flow_module.detect_powertrain(self.hass, battery), "auto")

    async def test_invalid_setup_selection_keeps_form_values(self):
        self.add_battery("sensor.s05_battery_level")
        flow = flow_module.CompanionConfigFlow()
        flow.hass = self.hass
        await flow.async_step_user()
        result = await flow.async_step_confirm({"name": "My car", "powertrain": "diesel"})
        self.assertEqual(result["errors"]["powertrain"], "invalid_selection")
        defaults = {key.schema: key.default() for key in result["data_schema"].schema}
        self.assertEqual(defaults["name"], "My car")

    async def test_setup_choices_seed_views_and_survive_reload_without_overwrite(self):
        self.entry.data.update(powertrain="phev", car_color="white", iso_wheels="pro")
        await integration.async_setup(self.hass, {})
        await integration.async_setup_entry(self.hass, self.entry)
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        hub = self.hass.data["deepal_companion"]
        views = (await hub.db("list_vehicles"))[0]["views"]
        for view in views:
            config = (await hub.db("config", "vehicle", view["id"]))["config"]
            self.assertEqual(config["powertrain"], "phev")
            self.assertEqual(config["car_color"], "white")
            self.assertEqual(config["iso_wheels"], "pro")
        first, second = views[0]["id"], views[1]["id"]
        await hub.db("patch_config", "vehicle", first, {"car_color": "blue", "powertrain": "ev", "hero_style": "photo"})
        await self.runtime.stop()
        await integration.async_setup_entry(self.hass, self.entry)
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        # The car's look and powertrain are shared by every display profile and survive the reload...
        for view in (first, second):
            config = (await hub.db("config", "vehicle", view))["config"]
            self.assertEqual((config["car_color"], config["powertrain"]), ("blue", "ev"))
        # Picture style is part of the physical car look too, so every profile shows the same one.
        for view in (first, second):
            self.assertEqual((await hub.db("config", "vehicle", view))["config"]["hero_style"], "photo")

    def add_battery(self, ident, platform="deepal", key="battery_level", disabled=None):
        entry = types.SimpleNamespace(id=ident+"_registry", entity_id=ident, platform=platform,
            translation_key=key, unique_id="vehicle_"+str(key), config_entry_id="source",
            device_id=ident+"_device", disabled_by=disabled)
        self.hass.registry.entities[ident] = entry
        self.hass.registry.async_get = lambda ident: self.hass.registry.entities.get(ident)
        self.hass.values[ident] = self.hass.state(ident, "79", "%")
        return entry

    async def test_other_language_entities_are_found_by_translation_key(self):
        """Home Assistant in Spanish: entity ids follow the translated names, the translation_key stays fixed."""
        const = importlib.import_module("companion_lifecycle.const")
        battery = self.add_battery("sensor.s05_battery_level")
        def car(ident, key, platform="deepal", value="on"):
            self.hass.registry.entities[ident] = types.SimpleNamespace(
                id=ident + "_registry", entity_id=ident, platform=platform, translation_key=key, unique_id="vehicle_" + key,
                config_entry_id="source", device_id=battery.device_id, disabled_by=None)
            self.hass.values[ident] = self.hass.state(ident, value, "")
        car("climate.s05_climatizacion", "cabin_climate", value="off")
        car("sensor.s05_temperatura_interior", "inside_temperature", value="21")
        car("binary_sensor.s05_conexion_a_la_nube", "connected")
        car("binary_sensor.s05_ventana_delantera_izquierda", "window_open_front_left", value="off")
        car("sensor.otro_temperatura_exterior", "outside_temperature", platform="other", value="9")
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        resolve = self.runtime.resolve_entity
        self.assertEqual(resolve("climate.cabin_climate"), "climate.s05_climatizacion")
        self.assertEqual(resolve("sensor.inside_temperature"), "sensor.s05_temperatura_interior")
        self.assertEqual(resolve("binary_sensor.front_left_window_open"), "binary_sensor.s05_ventana_delantera_izquierda")
        self.assertEqual(self.runtime.entities["cloud"], "binary_sensor.s05_conexion_a_la_nube")
        # Matching English ids are unchanged; another integration's entity is never taken; nothing found keeps the English id.
        self.assertEqual(resolve("sensor.battery_level"), "sensor.s05_battery_level")
        self.assertEqual(resolve("sensor.outside_temperature"), "sensor.s05_outside_temperature")
        # Preconditioning and Live status use the same resolver.
        self.assertEqual(self.runtime.preconditioning.entity("climate.cabin_climate"), "climate.s05_climatizacion")
        self.assertEqual(const.vehicle_entity(self.runtime, "sensor.inside_temperature"), "sensor.s05_temperatura_interior")
        # The user's own mapping wins while Home Assistant still knows that entity...
        self.hass.values["climate.my_car"] = self.hass.state("climate.my_car", "off", "")
        self.runtime.config = {**self.runtime.config, "entities": {"climate.cabin_climate": "climate.my_car"}}
        self.assertEqual(resolve("climate.cabin_climate"), "climate.my_car")
        self.assertEqual(self.runtime.preconditioning.entity("climate.cabin_climate"), "climate.my_car")
        # ...and stops winning once it is gone (renamed or removed): the car's own entity is used instead.
        del self.hass.values["climate.my_car"]
        self.assertEqual(resolve("climate.cabin_climate"), "climate.s05_climatizacion")

    async def test_renamed_sensor_is_found_after_its_saved_id_goes_stale(self):
        """Settings saved before a rename keep the old entity id. The car's entity is still found by translation_key."""
        battery = self.add_battery("sensor.s05_battery_level")
        # The "engine" sensor was renamed by the user: its translation_key stays "engine".
        self.hass.registry.entities["binary_sensor.s05_vehicle_powered_on"] = types.SimpleNamespace(
            id="engine_registry", entity_id="binary_sensor.s05_vehicle_powered_on", platform="deepal", translation_key="engine",
            unique_id="vehicle_engine", config_entry_id="source", device_id=battery.device_id, disabled_by=None)
        self.hass.values["binary_sensor.s05_vehicle_powered_on"] = self.hass.state("binary_sensor.s05_vehicle_powered_on", "on", "")
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        self.runtime.config = {**self.runtime.config, "entities": {
            "binary_sensor.engine": "binary_sensor.s05_engine",  # saved before the rename: no longer exists
            "sensor.battery_level": "sensor.s05_battery_level_old",  # saved before a rename: no longer exists
        }}
        self.assertEqual(self.runtime.resolve_entity("binary_sensor.engine"), "binary_sensor.s05_vehicle_powered_on")
        self.assertEqual(self.runtime.resolve_entity("sensor.battery_level"), "sensor.s05_battery_level")

    async def test_runtime_entities_follow_a_rename_while_running(self):
        """Renamed in Home Assistant while running: the battery id is re-resolved without a restart and health sees it."""
        health = importlib.import_module("companion_lifecycle.health")
        battery = self.add_battery("sensor.s05_battery_level")
        self.assertTrue(await integration.async_setup(self.hass, {}))
        self.assertTrue(await integration.async_setup_entry(self.hass, self.entry))
        self.runtime = self.entry.runtime_data
        await self.runtime.queue.join()
        self.runtime.refresh_delay = .05
        self.assertEqual(self.runtime.entities["batt"], "sensor.s05_battery_level")
        # Home Assistant renames the battery entity: the registry entry and the state move to the new id.
        new_id = "sensor.s05_battery_renamed"
        del self.hass.registry.entities["sensor.s05_battery_level"]
        self.hass.values.pop("sensor.s05_battery_level")
        self.hass.registry.entities[new_id] = types.SimpleNamespace(**{**vars(battery), "id": new_id + "_registry", "entity_id": new_id,
                                                                        "domain": "sensor"})
        self.hass.values[new_id] = types.SimpleNamespace(entity_id=new_id, state="79", attributes={"unit_of_measurement": "%"},
                                                         last_updated=clock[0])
        self.runtime._registry_event(types.SimpleNamespace(data={"action": "update", "entity_id": new_id,
                                                                  "old_entity_id": "sensor.s05_battery_level"}))
        await self.settle_refresh()
        self.assertEqual(self.runtime.entities["batt"], new_id)
        batt = next(row for row in health.sensor_checks(self.runtime, clock[0].timestamp()) if row["id"] == "sensor_batt")
        self.assertEqual(batt["status"], "ok")
        await asyncio.wait_for(self.runtime.stop(), 3)
        self.runtime = None

    async def test_translation_keys_match_the_card_table(self):
        const = importlib.import_module("companion_lifecycle.const")
        self.assertEqual(const.translation_key_of("binary_sensor.cloud_connection"), "connected")
        self.assertEqual(const.translation_key_of("sensor.rear_right_window_opening"), "window_opening_rear_right")
        self.assertEqual(const.translation_key_of("binary_sensor.front_left_door"), "door_front_left")
        self.assertEqual(const.translation_key_of("climate.cabin_climate"), "cabin_climate")
        runtime = types.SimpleNamespace(config={"prefix": "car", "entities": {"lock.doors": "lock.mine"}})
        self.assertEqual(const.vehicle_entity(runtime, "lock.doors"), "lock.mine")
        self.assertEqual(const.vehicle_entity(runtime, "sensor.power_status"), "sensor.car_power_status")

    async def test_single_vehicle_hides_technical_fields(self):
        self.add_battery("sensor.mycar_battery_level")
        self.hass.device_registry = types.SimpleNamespace(async_get=lambda ident: types.SimpleNamespace(
            name_by_user="My S05", name="Deepal"))
        flow = flow_module.CompanionConfigFlow()
        flow.hass = self.hass
        result = await flow.async_step_user()
        defaults = {key.schema: key.default() for key in result["data_schema"].schema}
        self.assertEqual(result["step_id"], "confirm")
        self.assertNotIn("battery_entity", defaults)
        self.assertNotIn("prefix", defaults)
        self.assertEqual(defaults["name"], "My S05")
        result = await flow.async_step_confirm({"name": "My S05"})
        self.assertEqual(result["data"]["battery_entity"], "sensor.mycar_battery_level")
        self.assertEqual(result["data"]["prefix"], "mycar")

    async def test_multiple_vehicles_are_not_silently_chosen(self):
        self.add_battery("sensor.first_battery_level")
        self.add_battery("sensor.second_battery_level")
        flow = flow_module.CompanionConfigFlow()
        flow.hass = self.hass
        result = await flow.async_step_user()
        self.assertEqual(result["step_id"], "user")
        marker = next(k for k in result["data_schema"].schema if k.schema == "vehicle")
        import voluptuous as vol
        self.assertIs(marker.default, vol.UNDEFINED)
        self.assertEqual(len(flow_module.discover_batteries(self.hass)), 2)

    async def test_multiple_vehicle_selection_resolves_correct_battery(self):
        first = self.add_battery("sensor.first_battery_level")
        second = self.add_battery("sensor.second_battery_level")
        flow = flow_module.CompanionConfigFlow()
        flow.hass = self.hass
        result = await flow.async_step_user({"vehicle": second.device_id})
        self.assertEqual(result["step_id"], "confirm")
        result = await flow.async_step_confirm({"name": "Second car"})
        self.assertEqual(result["data"]["battery_entity"], second.entity_id)
        self.assertEqual(result["data"]["prefix"], "second")
        self.assertEqual(flow.unique_id, second.id)

    async def test_no_deepal_vehicle_is_explained(self):
        flow = flow_module.CompanionConfigFlow()
        flow.hass = self.hass
        result = await flow.async_step_user()
        self.assertEqual(result["reason"], "no_deepal_vehicle")

    async def test_invalid_vehicle_choice_does_not_expose_sensors(self):
        self.add_battery("sensor.first_battery_level")
        self.add_battery("sensor.second_battery_level")
        flow = flow_module.CompanionConfigFlow()
        flow.hass = self.hass
        result = await flow.async_step_user({"vehicle": "unknown-device"})
        self.assertEqual(result["errors"]["vehicle"], "vehicle_missing")
        self.assertEqual([key.schema for key in result["data_schema"].schema], ["vehicle"])

    async def test_vehicle_removed_before_confirmation(self):
        self.add_battery("sensor.s05_battery_level")
        flow = flow_module.CompanionConfigFlow()
        flow.hass = self.hass
        await flow.async_step_user()
        self.hass.registry.entities.clear()
        result = await flow.async_step_confirm({"name": "Car"})
        self.assertEqual(result["reason"], "vehicle_unavailable")

    async def test_options_only_show_vehicle_name(self):
        flow = flow_module.CompanionOptionsFlow()
        flow.hass, flow.config_entry = self.hass, self.entry
        result = await flow.async_step_init()
        self.assertEqual([key.schema for key in result["data_schema"].schema], ["name"])
        result = await flow.async_step_init({"name": "Renamed car"})
        self.assertEqual(result["data"]["battery_entity"], "sensor.s05_battery_level")
        self.assertEqual(result["data"]["prefix"], "s05")

    async def test_other_integrations_and_fuel_percent_are_not_candidates(self):
        self.add_battery("sensor.s05_battery_level")
        self.add_battery("sensor.solar_battery_level", platform="solar")
        self.add_battery("sensor.s05_fuel_level", key="fuel_level")
        self.assertEqual([e.entity_id for e in flow_module.discover_batteries(self.hass)],
                         ["sensor.s05_battery_level"])

    async def test_renamed_sensor_uses_stable_translation_key(self):
        self.add_battery("sensor.car_energy_percent")
        self.assertEqual(flow_module.discover_batteries(self.hass)[0].entity_id,
                         "sensor.car_energy_percent")

    async def test_disabled_and_configured_vehicles_are_excluded(self):
        registered = self.add_battery("sensor.s05_battery_level")
        self.add_battery("sensor.disabled_battery_level", disabled="user")
        self.hass.config_entries.async_entries = lambda domain: [types.SimpleNamespace(unique_id=registered.id)]
        self.assertEqual(flow_module.discover_batteries(self.hass, exclude_configured=True), [])
        self.assertEqual(len(flow_module.discover_batteries(self.hass)), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)

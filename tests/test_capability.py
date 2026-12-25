"""The one vehicle capability answer: configured type, registered entity, valid telemetry.

A temporarily unavailable or disabled fuel entity never turns a plug-in hybrid into an electric car.
Everything is an explicit double; nothing reads a live Home Assistant.
"""
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from test_recorder_resilience import make_runtime, module


def registry(ids):
    return SimpleNamespace(async_get=lambda entity: object() if entity in ids else None)


def capability(mode="auto", states=None, registered=(), battery_kwh=None):
    runtime, _ = make_runtime(states or {})
    runtime.config = {"powertrain": mode, **({"battery_kwh": battery_kwh} if battery_kwh is not None else {})}
    runtime.entities = {"fuel": "sensor.fuel", "volume": "sensor.volume"}
    with patch.object(module, "er", SimpleNamespace(async_get=lambda hass: registry(set(registered)))):
        return runtime


class Capability(unittest.TestCase):
    def view(self, **kwargs):
        runtime = capability(**kwargs)
        with patch.object(module, "er", SimpleNamespace(async_get=lambda hass: registry(set(kwargs.get("registered", ()))))):
            return runtime.capability()

    def test_explicit_type_wins_over_every_sensor(self):
        self.assertTrue(self.view(mode="phev")["has_fuel"])
        self.assertEqual(self.view(mode="phev")["source"], "configured")
        self.assertFalse(self.view(mode="ev", states={"sensor.fuel": "55"})["has_fuel"])

    def test_auto_uses_valid_telemetry(self):
        view = self.view(states={"sensor.fuel": "55"})
        self.assertTrue(view["has_fuel"])
        self.assertEqual(view["source"], "telemetry")

    def test_unavailable_fuel_telemetry_does_not_make_a_bev(self):
        # The entity is registered (disabled, renamed or not loaded yet) but has no usable state.
        view = self.view(states={"sensor.fuel": "unavailable"}, registered={"sensor.fuel"})
        self.assertTrue(view["has_fuel"], "a registered fuel entity still means a plug-in hybrid")
        self.assertEqual(view["source"], "registered")
        self.assertTrue(view["registered"]["fuel"])
        self.assertFalse(view["available"]["fuel"])

    def test_unavailable_entity_that_is_not_registered_keeps_the_type_through_another_sensor(self):
        view = self.view(states={"sensor.volume": "unknown"}, registered={"sensor.volume"})
        self.assertTrue(view["has_fuel"])
        self.assertEqual(view["auto_capacity_kwh"], 18.4)

    def test_missing_optional_entities_on_an_electric_car(self):
        view = self.view()
        self.assertFalse(view["has_fuel"])
        self.assertEqual(view["auto_capacity_kwh"], 68.8)
        self.assertEqual(view["source"], "none")

    def test_multiple_sensors_are_reported_one_by_one(self):
        view = self.view(states={"sensor.fuel": "40", "sensor.volume": "unavailable"}, registered={"sensor.volume"})
        self.assertTrue(view["available"]["fuel"])
        self.assertFalse(view["available"]["volume"])
        self.assertTrue(view["registered"]["volume"])

    def test_automatic_capacity_follows_the_capability_and_an_explicit_value_wins(self):
        phev = capability(mode="phev")
        with patch.object(module, "er", SimpleNamespace(async_get=lambda hass: registry(set()))):
            self.assertEqual(phev.capacity(), 18.4)
        explicit = capability(mode="phev", battery_kwh=60)
        with patch.object(module, "er", SimpleNamespace(async_get=lambda hass: registry(set()))):
            self.assertEqual(explicit.capacity(), 60)

    def test_a_range_extender_keeps_its_fuel_and_its_own_larger_battery(self):
        # There is no separate type for it: found by its fuel sensor, with the battery size written in Settings.
        entities = {"registered": {"sensor.fuel"}, "battery_kwh": 27.28}
        for states in ({"sensor.fuel": "60"}, {"sensor.fuel": "unavailable"}):
            with self.subTest(states=states):
                self.assertTrue(self.view(states=states, **entities)["has_fuel"])
                car = capability(states=states, **entities)
                with patch.object(module, "er", SimpleNamespace(async_get=lambda hass: registry({"sensor.fuel"}))):
                    self.assertEqual((car.has_fuel(), car.capacity()), (True, 27.28))

    def test_a_runtime_without_an_entity_registry_still_answers_from_telemetry(self):
        # A very early or synthetic runtime may not have Home Assistant's registry yet. The answer must not fail.
        runtime, _ = make_runtime({"sensor.fuel": "55"})
        runtime.config = {"powertrain": "auto"}
        runtime.entities = {"fuel": "sensor.fuel", "volume": "sensor.volume"}
        del runtime.hass.registry
        def missing(hass):
            raise RuntimeError("entity registry is not ready")
        with patch.object(module, "er", SimpleNamespace(async_get=missing)):
            view = runtime.capability()
        self.assertTrue(view["has_fuel"])
        self.assertEqual(view["source"], "telemetry")
        self.assertFalse(view["registered"]["volume"])

    def test_has_fuel_is_the_same_answer_as_the_capability(self):
        runtime = capability(mode="phev")
        with patch.object(module, "er", SimpleNamespace(async_get=lambda hass: registry(set()))):
            self.assertTrue(runtime.has_fuel())
            self.assertEqual(runtime.has_fuel(), runtime.capability()["has_fuel"])


if __name__ == "__main__":
    unittest.main()

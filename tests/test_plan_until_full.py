"""Charge plan: Until full reading, requested-vs-reported comparison and the one permission rule for changing the plan.
Everything is mocked; nothing is sent to a vehicle."""
import asyncio
import sys
import types
import unittest
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_plan_health import plan_health  # noqa: E402  (the module with its Home Assistant stubs)

PLAN = {"id": "7", "active": True, "start": "23:00", "end": "07:00", "placeholder": False, "source": "home_assistant", "index": 0, "followed": True}
NOEND = {**PLAN, "end": ""}


def describe(switch="on", start="23:00", end="07:00", full=None, plans=None, supported=False):
    return plan_health.describe_plan(switch, start, end, full, plans, supported)


class DescribePlan(unittest.TestCase):
    def test_disabled_plan(self):
        self.assertEqual(describe("off", "23:00", "07:00")["kind"], "disabled")
        self.assertEqual(describe("off", "23:00", None, "on", None, True)["kind"], "disabled")

    def test_fixed_and_overnight_windows(self):
        self.assertEqual(describe(start="01:00", end="05:00")["kind"], "fixed")
        view = describe(start="23:00", end="07:00")
        self.assertEqual((view["kind"], view["start"], view["end"]), ("overnight", "23:00", "07:00"))

    def test_until_full_from_the_switch_never_invents_an_end(self):
        view = describe("on", "23:00", "07:00", "on", None, True)
        self.assertEqual((view["kind"], view["until_full"], view["until_full_source"], view["end"]), ("until_full", True, "switch", None))
        self.assertTrue(view["full_supported"] and view["full_available"])

    def test_switch_off_means_a_fixed_plan_even_when_the_car_list_is_missing(self):
        view = describe("on", "23:00", "07:00", "off", None, True)
        self.assertEqual((view["kind"], view["until_full"]), ("overnight", False))

    def test_start_without_end_on_a_car_without_the_capability_is_not_until_full(self):
        view = describe("on", "23:00", None, None, [NOEND], False)
        self.assertEqual((view["kind"], view["until_full"], view["end"], view["full_supported"]), ("start_only", None, None, False))

    def test_unavailable_switch_falls_back_to_the_car_plan_list(self):
        view = describe("on", "23:00", None, "unavailable", [NOEND], True)
        self.assertEqual((view["kind"], view["until_full"], view["until_full_source"], view["full_available"]), ("until_full", True, "car", False))
        view = describe("on", "23:00", None, "unavailable", [PLAN], True)
        self.assertEqual((view["kind"], view["until_full"]), ("overnight", False))

    def test_unknown_when_nothing_is_reported(self):
        view = describe(None, None, None, None, None, False)
        self.assertEqual((view["kind"], view["enabled"], view["until_full"]), ("unknown", None, None))

    def test_the_car_plan_list_wins_over_a_stale_time_entity(self):
        view = describe("on", "01:00", "02:00", None, [PLAN], False)
        self.assertEqual((view["start"], view["end"]), ("23:00", "07:00"))

    def test_no_battery_percentage_is_involved(self):
        self.assertFalse({"limit", "percent", "target"} & set(describe("on", "23:00", None, "on", None, True)))


class Registry(unittest.TestCase):
    def test_the_full_switch_is_found_by_unique_id_in_any_language(self):
        entries = [SimpleNamespace(device_id="d", platform="deepal", entity_id="switch.s05_zeitplan_bis_voll", unique_id="deepal_car_charge_schedule_full"),
                   SimpleNamespace(device_id="d", platform="deepal", entity_id="switch.s05_zeitplan", unique_id="deepal_car_charge_schedule"),
                   SimpleNamespace(device_id="other", platform="deepal", entity_id="switch.other_charge_schedule_full", unique_id="deepal_x_charge_schedule_full")]
        registry = SimpleNamespace(entities=SimpleNamespace(values=lambda: entries))
        with patch.object(plan_health, "er", SimpleNamespace(async_get=lambda hass: registry)):
            found = plan_health.plan_entities(object(), "d")
        self.assertEqual(found, {"switch": "switch.s05_zeitplan", "full": "switch.s05_zeitplan_bis_voll"})

    def test_a_car_without_the_switch_has_no_full_entity(self):
        entries = [SimpleNamespace(device_id="d", platform="deepal", entity_id="switch.s05_x", unique_id="deepal_car_charge_schedule")]
        with patch.object(plan_health, "er", SimpleNamespace(async_get=lambda hass: SimpleNamespace(entities=SimpleNamespace(values=lambda: entries)))):
            self.assertNotIn("full", plan_health.plan_entities(object(), "d"))

    def test_the_logical_id_maps_to_the_real_translation_key(self):
        const = importlib_util_load("const")
        self.assertEqual(const.translation_key_of("switch.charge_schedule_to_full"), "charge_schedule_full")


def importlib_util_load(name):
    import importlib.util
    path = Path(__file__).resolve().parents[1] / "custom_components/deepal_companion" / (name + ".py")
    spec = importlib.util.spec_from_file_location("dcplan_const_probe", path)
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
    except ImportError:
        raise unittest.SkipTest("const.py needs Home Assistant")
    return module


class RequestedVsReported(unittest.TestCase):
    def rows(self, schedule, full=None, age=600):
        now = 10_000
        out = [{"time": now - age, "event": "service", "service": "deepal.set_charge_schedule", "data": schedule}]
        if full is not None:
            out.append({"time": now - age + 1, "event": "service", "service": "switch.turn_on" if full else "switch.turn_off", "entities": ["switch.full"], "data": {}})
        return sorted(out, key=lambda r: r["time"], reverse=True), now

    def test_requested_until_full_but_car_reports_an_end(self):
        rows, now = self.rows({"start_time": "23:00", "end_time": "07:00", "enabled": True}, full=True)
        asked = plan_health.requested_plan(rows, {"full": "switch.full"})
        self.assertEqual((asked["until_full"], asked["start"]), (True, "23:00"))
        reported = describe("on", "23:00", "07:00", "off", None, True)
        self.assertEqual(plan_health.compare_requested(asked, reported, now), ["until_full"])

    def test_matching_report_and_young_request_are_not_differences(self):
        rows, now = self.rows({"start_time": "23:00", "end_time": "07:00", "enabled": True})
        asked = plan_health.requested_plan(rows, {})
        self.assertEqual(plan_health.compare_requested(asked, describe(start="23:00", end="07:00"), now), [])
        rows, now = self.rows({"start_time": "22:00", "end_time": "07:00", "enabled": True}, age=30)
        self.assertEqual(plan_health.compare_requested(plan_health.requested_plan(rows, {}), describe(), now), [])

    def test_enabled_start_and_end_differences(self):
        rows, now = self.rows({"start_time": "22:00", "end_time": "06:00", "enabled": False})
        asked = plan_health.requested_plan(rows, {})
        self.assertEqual(plan_health.compare_requested(asked, describe("on", "23:00", "07:00"), now), ["enabled", "start", "end"])

    def test_nothing_requested(self):
        self.assertIsNone(plan_health.requested_plan([], {}))
        self.assertEqual(plan_health.compare_requested(None, describe(), 1), [])


class Health(unittest.TestCase):
    def test_until_full_switch_disagreeing_with_the_car_list_is_a_warning(self):
        plans = [PLAN]
        info = {"plans": plans, "switch": "on", "facts": plan_health.analyse(plans, "on"),
                "plan": describe("on", "23:00", "07:00", "on", plans, True)}
        row = plan_health.plan_checks(info)[0]
        self.assertEqual(row["status"], "warning")
        self.assertIn("Until full", str(row["detail"]))

    def test_agreeing_until_full_is_ok(self):
        plans = [NOEND]
        info = {"plans": plans, "switch": "on", "facts": plan_health.analyse(plans, "on"), "plan": describe("on", "23:00", None, "on", plans, True)}
        row = plan_health.plan_checks(info)[0]
        self.assertEqual(row["status"], "ok")
        self.assertIn("until full", str(row["detail"]))


class FakeUser:
    def __init__(self, admin, allowed):
        self.is_admin = admin
        self.permissions = SimpleNamespace(check_entity=lambda entity, rule: allowed(entity) if callable(allowed) else allowed)


class FakeServices:
    def __init__(self):
        self.calls = []

    async def async_call(self, domain, service, data, blocking=False, context=None):
        self.calls.append((domain, service, data))


def make_hass(states):
    return SimpleNamespace(services=FakeServices(), states=SimpleNamespace(get=lambda entity: states.get(entity)))


ENTITIES = {"switch": "switch.plan", "start": "time.start", "end": "time.end", "full": "switch.full"}
OK_STATES = {"switch.plan": SimpleNamespace(state="on", attributes={}), "time.start": SimpleNamespace(state="23:00:00", attributes={}),
             "time.end": SimpleNamespace(state="07:00:00", attributes={}), "switch.full": SimpleNamespace(state="off", attributes={})}
DATA = {"start_time": "23:00", "end_time": "07:00", "enabled": True}


def run_set(user, data=None, states=None, entities=None):
    hass = make_hass(states if states is not None else OK_STATES)
    info = {"entities": ENTITIES if entities is None else entities}
    with patch.object(plan_health, "plan_info", return_value=info):
        try:
            result = asyncio.run(plan_health.set_plan(hass, object(), user, dict(DATA if data is None else data)))
        except Exception as error:  # noqa: BLE001 - the tests look at the error type
            return error, hass.services.calls
    return result, hass.services.calls


class Permissions(unittest.TestCase):
    """Matrix: administrator, authorized non-admin, unauthorized non-admin, direct request, missing and unavailable entities."""

    def setUp(self):
        names = ("homeassistant", "homeassistant.auth", "homeassistant.auth.permissions", "homeassistant.auth.permissions.const")
        self._saved = {name: sys.modules.get(name) for name in names}
        for name in names:
            sys.modules[name] = sys.modules.get(name) or ModuleType(name)
        sys.modules["homeassistant.auth.permissions.const"].POLICY_CONTROL = "control"

    def tearDown(self):
        for name, old in self._saved.items():
            if old is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = old

    def test_administrator_sends_the_same_two_commands_as_before(self):
        result, calls = run_set(FakeUser(True, True), {**DATA, "until_full": True})
        self.assertEqual(result, {"ok": True})
        self.assertEqual(calls, [("deepal", "set_charge_schedule", {"start_time": "23:00", "end_time": "07:00", "enabled": True}),
                                 ("switch", "turn_on", {"entity_id": "switch.full"})])

    def test_authorized_non_admin_is_allowed_exactly_like_an_administrator(self):
        result, calls = run_set(FakeUser(False, True))
        self.assertEqual(result, {"ok": True})
        self.assertEqual(calls, [("deepal", "set_charge_schedule", {"start_time": "23:00", "end_time": "07:00", "enabled": True})])

    def test_unauthorized_non_admin_sends_nothing(self):
        error, calls = run_set(FakeUser(False, False))
        self.assertIsInstance(error, PermissionError)
        self.assertEqual(calls, [])

    def test_missing_permission_on_one_entity_only_is_refused(self):
        error, calls = run_set(FakeUser(False, lambda entity: entity != "time.end"))
        self.assertIsInstance(error, PermissionError)
        self.assertEqual(calls, [])

    def test_until_full_needs_permission_on_the_full_switch_too(self):
        error, calls = run_set(FakeUser(False, lambda entity: entity != "switch.full"), {**DATA, "until_full": False})
        self.assertIsInstance(error, PermissionError)
        self.assertEqual(calls, [])

    def test_missing_entities_and_unsupported_until_full(self):
        for entities in ({}, {"switch": "switch.plan"}):
            error, calls = run_set(FakeUser(True, True), entities=entities)
            self.assertIsInstance(error, ValueError)
            self.assertEqual(calls, [])
        error, calls = run_set(FakeUser(True, True), {**DATA, "until_full": True}, entities={k: v for k, v in ENTITIES.items() if k != "full"})
        self.assertIsInstance(error, ValueError)
        self.assertEqual(calls, [])

    def test_unavailable_entity_and_locked_plan_send_nothing(self):
        states = {**OK_STATES, "time.end": SimpleNamespace(state="unavailable", attributes={})}
        error, calls = run_set(FakeUser(True, True), states=states)
        self.assertIsInstance(error, ValueError)
        self.assertEqual(calls, [])
        locked = {**OK_STATES, "switch.plan": SimpleNamespace(state="on", attributes={"controllable": False})}
        error, calls = run_set(FakeUser(True, True), states=locked)
        self.assertIsInstance(error, ValueError)
        self.assertEqual(calls, [])

    def test_invalid_input_sends_nothing(self):
        for data in ({**DATA, "start_time": "25:00"}, {**DATA, "end_time": "23:10"}, {**DATA, "enabled": "yes"}, {**DATA, "until_full": "x"}):
            error, calls = run_set(FakeUser(True, True), data)
            self.assertIsInstance(error, ValueError, data)
            self.assertEqual(calls, [])

    def _no_end(self, data, entities=None, module=True):
        """Run a no-end save on an EV (no Until full switch) with a stand-in for Deepal Alternative's schedule function."""
        sent, logged = [], []

        async def fake_set(coordinator, vehicle, start, end, enabled, tz, **kw):
            sent.append((vehicle.car_id, start, end, enabled, tz))
        names = ("custom_components", "custom_components.deepal", "custom_components.deepal.charge_schedule")
        saved = {name: sys.modules.get(name) for name in names}
        for name in names:
            sys.modules[name] = ModuleType(name)
        if module:
            sys.modules[names[2]].async_set_charge_schedule = fake_set
            sys.modules[names[2]].ha_gmt_offset = lambda hass: "GMT+01:00"
        else:
            sys.modules.pop(names[2])
        ev = {k: v for k, v in ENTITIES.items() if k != "full"} if entities is None else entities
        coordinator = SimpleNamespace(vehicles=[SimpleNamespace(car_id="other"), SimpleNamespace(car_id="car")])
        info = {"entities": ev, "coordinator": coordinator, "car_id": "car"}
        runtime = SimpleNamespace(plan_log=SimpleNamespace(add=lambda event, **f: logged.append((event, f))))
        hass = make_hass(OK_STATES)
        try:
            with patch.object(plan_health, "plan_info", return_value=info):
                try:
                    result = asyncio.run(plan_health.set_plan(hass, runtime, FakeUser(True, True), data))
                except Exception as error:  # noqa: BLE001 - the tests look at the error type
                    result = error
        finally:
            for name, old in saved.items():
                if old is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = old
        return result, hass.services.calls, sent, logged

    def test_ev_saves_a_plan_with_only_a_start_time(self):
        result, calls, sent, logged = self._no_end({"start_time": "00:10", "enabled": True, "no_end": True})
        self.assertEqual(result, {"ok": True})
        self.assertEqual(calls, [])
        self.assertEqual(sent, [("car", "0010", None, True, "GMT+01:00")])
        self.assertEqual(logged, [("service", {"service": "deepal.set_charge_schedule", "entities": [], "data": {"enabled": True, "start_time": "00:10", "end_time": ""}})])

    def test_ev_no_end_ignores_an_end_time_that_is_too_close(self):
        result, calls, sent, _ = self._no_end({"start_time": "00:10", "end_time": "00:20", "enabled": True, "no_end": True})
        self.assertEqual((result, calls, len(sent)), ({"ok": True}, [], 1))

    def test_ev_switching_an_endless_plan_off_uses_the_schedule_service(self):
        result, calls, sent, _ = self._no_end({"start_time": "23:00", "enabled": False, "no_end": True})
        self.assertEqual(result, {"ok": True})
        self.assertEqual(calls, [("deepal", "set_charge_schedule", {"start_time": "23:00", "end_time": "07:00", "enabled": False})])
        self.assertEqual(sent, [])

    def test_no_end_is_refused_on_a_car_with_the_until_full_switch(self):
        result, calls, sent, _ = self._no_end({"start_time": "23:00", "enabled": True, "no_end": True}, entities=ENTITIES)
        self.assertIsInstance(result, ValueError)
        self.assertEqual((calls, sent), ([], []))

    def test_no_end_needs_a_start_time_and_a_deepal_that_supports_it(self):
        result, calls, sent, _ = self._no_end({"start_time": "", "enabled": True, "no_end": True})
        self.assertIsInstance(result, ValueError)
        self.assertEqual((calls, sent), ([], []))
        result, calls, sent, _ = self._no_end({"start_time": "23:00", "enabled": True, "no_end": True}, module=False)
        self.assertIsInstance(result, ValueError)
        self.assertIn("Deepal Alternative", str(result))

    def test_plan_access_reports_the_rule_for_the_buttons(self):
        info = {"entities": ENTITIES}
        with patch.object(plan_health, "plan_info", return_value=info):
            self.assertTrue(plan_health.plan_access(object(), FakeUser(False, True))["can_control"])
            denied = plan_health.plan_access(object(), FakeUser(False, False))
            self.assertEqual((denied["can_control"], denied["reason"], denied["admin"]), (False, "permission", False))
        with patch.object(plan_health, "plan_info", return_value=None):
            self.assertIsNone(plan_health.plan_access(object(), FakeUser(True, True))["can_control"])
        with patch.object(plan_health, "plan_info", return_value={"entities": {"switch": "switch.plan"}}):
            self.assertEqual(plan_health.plan_access(object(), FakeUser(True, True))["reason"], "entities")


if __name__ == "__main__":
    unittest.main()

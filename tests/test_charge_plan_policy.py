"""The one Companion Charge Plan policy at the execution boundary (plan_health.set_plan).

All vehicle services are mocked; nothing is sent to a car.
"""
import asyncio
import sys
import types
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from test_plan_health import plan_health

# The permission constant set_plan imports lazily, as Home Assistant provides it.
for name in ("homeassistant.auth", "homeassistant.auth.permissions", "homeassistant.auth.permissions.const"):
    sys.modules.setdefault(name, types.ModuleType(name))
sys.modules["homeassistant.auth.permissions.const"].POLICY_CONTROL = "control"

INFO = {"entities": {"switch": "switch.plan", "start": "time.plan_start", "end": "time.plan_end",
                     "full": "switch.plan_full"},
        "times": {"start": "07:00", "end": "07:20"}, "plan": {}, "coordinator": None, "car_id": None}


class Permissions:
    def __init__(self, allow=True):
        self.allow = allow

    def check_entity(self, entity, policy):
        return self.allow


class User:
    is_admin = False

    def __init__(self, allow=True):
        self.permissions = Permissions(allow)


def doubles(allow=True):
    calls, state = [], SimpleNamespace(state="on", attributes={})

    async def call(domain, service, data, blocking=True, context=None):
        calls.append((domain, service, data))

    hass = SimpleNamespace(states=SimpleNamespace(get=lambda entity: state), services=SimpleNamespace(async_call=call))
    return hass, User(allow), calls


async def save(data, allow=True, info=None):
    hass, user, calls = doubles(allow)
    runtime = SimpleNamespace(plan_log=None)
    with patch.object(plan_health, "plan_info", lambda runtime: info or INFO):
        await plan_health.set_plan(hass, runtime, user, data, None)
    return calls


class PlanPolicy(unittest.IsolatedAsyncioTestCase):
    async def test_a_stored_window_shorter_than_the_policy_can_always_be_switched_off(self):
        info = {**INFO, "times": {"start": "07:00", "end": "07:03"}}
        calls = await save({"start_time": "07:00", "end_time": "07:03", "enabled": False}, info=info)
        self.assertEqual(calls, [("deepal", "set_charge_schedule",
                                  {"start_time": "07:00", "end_time": "07:03", "enabled": False})])

    async def test_until_full_plan_uses_the_transport_end_only(self):
        # The service needs an end; the car keeps its Until full switch. Start + 8 h is never a user value.
        calls = await save({"start_time": "07:00", "enabled": False, "until_full": True})
        self.assertEqual(calls, [("deepal", "set_charge_schedule", {"start_time": "07:00", "end_time": "15:00", "enabled": False})],
                         "turning the switch on would enable the plan the user just switched off")

    async def test_until_full_with_an_empty_end_and_other_start_times(self):
        for start in ("14:00", "00:00", "23:30"):
            with self.subTest(start=start):
                calls = await save({"start_time": start, "end_time": "", "enabled": True, "until_full": True})
                self.assertEqual(calls, [("time", "set_value", {"entity_id": "time.plan_start", "time": start + ":00"})],
                                 "no schedule service and no end time: nothing may write a fixed window")

    async def test_leaving_until_full_never_turns_the_switch_off(self):
        # Deepal Alternative's switch off writes an 08:00 end over the chosen one; the service with an end is enough.
        calls = await save({"start_time": "14:00", "end_time": "18:00", "enabled": True, "until_full": False})
        self.assertEqual(calls, [("deepal", "set_charge_schedule", {"start_time": "14:00", "end_time": "18:00", "enabled": True})])

    async def test_missing_start_or_fixed_end_sends_nothing(self):
        for data, text in (({"start_time": "", "enabled": True, "until_full": True}, "Choose a start time."),
                           ({"start_time": "14:00", "end_time": "", "enabled": True}, "Choose a start and end time")):
            with self.assertRaises(ValueError) as raised:
                await save(data)
            self.assertEqual(str(raised.exception), text)

    async def test_start_only_disable_uses_the_transport_end_only(self):
        info = {**INFO, "entities": {key: value for key, value in INFO["entities"].items() if key != "full"}}
        calls = await save({"start_time": "23:30", "enabled": False, "no_end": True}, info=info)
        self.assertEqual(calls, [("deepal", "set_charge_schedule",
                                  {"start_time": "23:30", "end_time": "07:30", "enabled": False})])

    async def test_valid_windows_are_sent_as_chosen(self):
        """A fixed window never uses the fallback end, whatever its length or side of midnight."""
        for name, start, end in (("inside one day", "07:00", "09:00"), ("overnight", "23:50", "00:20"), ("the longest, 1435 minutes", "00:00", "23:55")):
            with self.subTest(name):
                calls = await save({"start_time": start, "end_time": end, "enabled": True})
                self.assertEqual(calls[0][2]["end_time"], end)

    async def test_a_thirty_minute_plan_is_valid(self):
        calls = await save({"start_time": "23:45", "end_time": "00:15", "enabled": True})
        self.assertEqual(calls[0][2], {"start_time": "23:45", "end_time": "00:15", "enabled": True})

    async def test_refused_windows_have_their_own_message(self):
        """The Deepal app and Deepal Alternative refuse them too, so nothing is sent."""
        for name, start, end, message in (("29 minutes", "07:00", "07:29", "at least 30 minutes"), ("equal times", "07:00", "07:00", "different from the start time"),
                                          ("1436 minutes", "00:00", "23:56", "at most 1435 minutes")):
            with self.subTest(name):
                with self.assertRaises(ValueError) as raised:
                    await save({"start_time": start, "end_time": end, "enabled": True})
                self.assertIn(message, str(raised.exception))

    async def test_until_full_needs_no_end_and_no_duration_check(self):
        calls = await save({"start_time": "07:00", "end_time": "07:01", "enabled": True, "until_full": True})
        self.assertEqual(calls, [("time", "set_value", {"entity_id": "time.plan_start", "time": "07:00:00"})])

    async def test_disabling_an_endless_plan_sends_the_transport_end(self):
        info = {**INFO, "entities": {k: v for k, v in INFO["entities"].items() if k != "full"}}
        calls = await save({"start_time": "07:00", "end_time": "", "enabled": False, "no_end": True}, info=info)
        self.assertEqual(calls, [("deepal", "set_charge_schedule",
                                  {"start_time": "07:00", "end_time": "15:00", "enabled": False})])

    async def test_entity_control_permission_is_still_enforced(self):
        with self.assertRaises(PermissionError):
            await save({"start_time": "07:00", "end_time": "08:00", "enabled": True}, allow=False)


class ClockText(unittest.TestCase):
    """DR-10: only HH:MM gets a gap, whichever caller asks."""

    def test_malformed_clock_text_has_no_gap(self):
        for start, end in (("24:00", "01:00"), ("7:00", "08:00"), ("07:60", "08:00"),
                           ("", "08:00"), (None, "08:00"), (700, "08:00"), ("07:00", None)):
            with self.subTest(start=start, end=end):
                self.assertIsNone(plan_health.plan_gap(start, end))
                self.assertEqual(plan_health.plan_window_error(start, end), "Choose a start and end time")

    def test_real_times_still_work(self):
        self.assertEqual(plan_health.plan_gap("23:50", "00:20"), 30)
        self.assertEqual(plan_health.plan_gap("07:00", "07:05"), 5)
        self.assertEqual(plan_health.plan_window_error("07:00", "07:30"), "")

    def test_the_transport_end_is_never_a_shown_end(self):
        described = plan_health.describe_plan("on", "07:00", None, "on", [], True)
        self.assertIsNone(described["end"], "Until full shows no end, so start + 8 h cannot appear as one")


if __name__ == "__main__":
    unittest.main()

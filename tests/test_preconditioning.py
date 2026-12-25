"""Remote climate preconditioning controller, schedules and battery protection. Vehicle and phones are mocked:
no test sends a real command or notification."""
import asyncio
from datetime import datetime, timezone
import importlib
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from zoneinfo import ZoneInfo

# The permission constants the notification action handler reads lazily, as the real Home Assistant provides them.
# The shared set is additive, so another module cannot remove them (DR-11).
from ha_fixtures import install_defaults  # noqa: E402

install_defaults()

package = ModuleType("dcpkg")
package.__path__ = [str(Path(__file__).resolve().parents[1] / "custom_components/deepal_companion")]
sys.modules.setdefault("dcpkg", package)
pc = importlib.import_module("dcpkg.preconditioning")
phone_text = importlib.import_module("dcpkg.phone_text")

T0 = datetime(2026, 11, 16, 7, 0, tzinfo=timezone.utc).timestamp()


def st(value, attrs=None, changed=None):
    """A Home Assistant state; `changed` (seconds) is its last_changed, as Home Assistant always provides one."""
    stamp = None if changed is None else datetime.fromtimestamp(changed, timezone.utc)
    return SimpleNamespace(state=value, attributes=attrs or {}, last_reported=None, last_updated=None, last_changed=stamp)


class FakeCar:
    """Simulated vehicle: commands change the reported state after `delay` seconds with a fresh report time."""

    def __setattr__(self, name, value):
        # Home Assistant moves last_changed only when the state text changes; the SOC keeps the time it last changed
        if name == "soc" and getattr(self, "soc", object()) != value:
            object.__setattr__(self, "soc_changed", self.t.now)
        object.__setattr__(self, name, value)

    def __init__(self, test):
        self.t, self.on, self.report, self.soc, self.charging = test, False, T0 - 60, 60.0, False
        self.fail, self.ignore, self.delay, self.calls, self.blind = [], 0, 10, [], False
        self.modes = ["off", "heat_cool"]
        self.contexts = []  # (service, entity, context) of every climate command

    async def call(self, domain, service, data, context=None):
        if domain == "button":  # "Refresh vehicle data": a new report arrives
            self.refreshes = getattr(self, "refreshes", 0) + 1
            self.report = self.t.now
            return
        self.calls.append((service, data))
        self.contexts.append((service, data["entity_id"], context))
        if self.fail:
            error = self.fail.pop(0)
            if error:
                raise error
        if self.ignore:
            self.ignore -= 1
            return
        if service == "set_temperature" and not self.on and "hvac_mode" not in data:
            return  # Deepal Alternative 1.10.0 and newer: a temperature alone is stored, the A/C stays off
        self.pending = (self.t.now + self.delay, not (service == "set_hvac_mode" or data.get("hvac_mode") == "off"))

    def advance(self):
        pending = getattr(self, "pending", None)
        if pending and self.t.now >= pending[0]:
            self.on, self.report, self.pending = pending[1], self.t.now, None


class States:
    def __init__(self, car):
        self.car = car

    def get(self, entity):
        c = self.car
        c.advance()
        if c.blind and entity in ("binary_sensor.s05_climate_on", "climate.s05_cabin_climate"):
            return st("unknown") if entity.startswith("binary") else st("unavailable")
        return {
            "binary_sensor.s05_climate_on": st("on" if c.on else "off"),
            "climate.s05_cabin_climate": st("heat_cool" if c.on else "off", {"temperature": 22, **({"hvac_modes": c.modes} if c.modes else {})}),
            "sensor.s05_last_updated": st(datetime.fromtimestamp(c.report, timezone.utc).isoformat()),
            "sensor.s05_battery_level": st("unavailable" if c.soc is None else str(c.soc), changed=c.soc_changed),
            "binary_sensor.s05_charging": st("on" if c.charging else "off"),
            "button.s05_refresh_vehicle_data": st("unknown"),
        }.get(entity)


class Base(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.now = T0
        self.car = FakeCar(self)
        self.store, self.sent, self.tasks = {}, [], []

        async def db(method, vehicle, key, value=None):
            if method == "put":
                self.store[key] = value
            return self.store.get(key, value)

        async def sleep(seconds):
            self.now += seconds
            await asyncio.sleep(0)

        async def notifier(device, payload):
            self.sent.append(payload)

        def create_task(coro):
            task = asyncio.ensure_future(coro)
            self.tasks.append(task)
            return task

        self.users = {"user": SimpleNamespace(is_admin=True, system_generated=False,
                                               permissions=SimpleNamespace(check_entity=lambda entity, rule: True))}
        async def get_user(user_id):
            return self.users.get(user_id)
        self.hass = SimpleNamespace(states=States(self.car), config=SimpleNamespace(time_zone="Europe/Athens"), async_create_task=create_task,
                                    auth=SimpleNamespace(async_get_user=get_user))
        runtime = SimpleNamespace(hass=self.hass, vehicle="v1", config={"prefix": "s05"}, hub=SimpleNamespace(db=db))
        self.ctl = pc.Preconditioning(runtime, clock=lambda: self.now, sleep=sleep, call=self.car.call, notifier=notifier)
        self.ctl.config = pc.validate({"verify_timeout": 60, "retry_delay": 20, "scheduling_enabled": True,
                                       "notify": {"enabled": True, "devices": ["notify.mobile_app_phone"]}})

    async def settle(self):
        while self.tasks:
            await self.tasks.pop(0)

    async def run_to(self, ts, step=15):
        while self.now < ts:
            self.now += step
            await self.ctl.tick()
            await self.settle()

    def kinds(self):
        return [h["kind"] for h in self.ctl.history]


class CommandTests(Base):
    async def test_start_success_needs_fresh_vehicle_report(self):
        result = await self.ctl.request_start(22, 15)
        self.assertTrue(result["accepted"])
        await self.settle()
        s = self.ctl.state
        self.assertEqual(s["status"], "ACTIVE")
        self.assertEqual(self.car.calls, [("set_temperature", {"entity_id": "climate.s05_cabin_climate", "temperature": 22.0, "hvac_mode": "heat_cool"})])
        self.assertEqual(s["deadline"] - s["session_start"], 900)
        self.assertGreater(self.ctl.state["last_report"], s["last_command"] - 1)

    async def test_the_start_asks_for_a_mode_only_when_the_entity_has_it(self):
        for modes, sent in ((["off", "heat_cool"], "heat_cool"), (None, "heat_cool"), (["off", "cool"], None)):
            self.car.modes = modes
            self.assertEqual(self.ctl._start_data(22).get("hvac_mode"), sent, modes)

    async def test_http_success_alone_is_not_confirmation(self):
        self.car.ignore = 3  # gateway accepts, vehicle never reports ON
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "UNKNOWN")
        self.assertEqual(len(self.car.calls), 3)  # bounded: max 3 attempts

    async def test_retry_then_success(self):
        self.car.fail = [RuntimeError("timeout talking to gateway")]
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        self.assertEqual(self.ctl.state["last_retries"], 1)

    async def test_retry_exhaustion_fails(self):
        self.car.fail = [RuntimeError("x"), RuntimeError("x"), RuntimeError("x")]
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "FAILED")
        self.assertEqual(len(self.car.calls), 3)
        self.assertTrue(any(p["title"].endswith("failed") for p in self.sent))

    async def test_auth_failure_is_not_retried(self):
        self.car.fail = [RuntimeError("Authentication failed: token expired")]
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "FAILED")
        self.assertEqual(len(self.car.calls), 1)

    async def test_rejected_authorization_is_not_reported_as_expired_sign_in(self):
        for text in ("Authentication failed: token expired", "Invalid credentials", "401 Unauthorized"):
            message, retry, in_use = pc.explain(text)
            self.assertIn("sign-in has expired", message, text)
            self.assertEqual((retry, in_use), (False, False), text)  # signing in again is the only fix
        for text in ("403 Forbidden: not authorized to control this vehicle", "Permission denied for this account"):
            message, retry, in_use = pc.explain(text)
            self.assertNotIn("expired", message.lower(), text)
            self.assertIn("not allowed for this account", message, text)
            self.assertEqual((retry, in_use), (True, False), text)  # the normal attempt limit still applies

    async def test_rate_limit_respects_delay_and_limit(self):
        self.car.fail = [RuntimeError("rate limited"), RuntimeError("rate limited"), RuntimeError("rate limited")]
        start = self.now
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(len(self.car.calls), 3)
        self.assertGreaterEqual(self.now - start, 2 * 20)  # retry delay between every attempt

    async def test_the_wait_before_a_retry_ends_when_the_command_is_replaced_or_companion_stops(self):
        for on, ask in ((False, lambda: self.ctl.request_start(22, 15)), (True, lambda: self.ctl.request_stop())):
            for end in (lambda: setattr(self.ctl, "gen", self.ctl.gen + 1), lambda: setattr(self.ctl, "stopped", True)):
                self.ctl.stopped, self.car.on, self.car.calls, self.car.fail = False, on, [], [RuntimeError("timeout")]
                self.ctl.state.update(status="ACTIVE" if on else "INACTIVE", owner="companion" if on else None, last_command=self.now)
                self.ctl.config["retry_delay"] = 300
                real, waits = self.ctl.sleep, []

                async def sleep(seconds):
                    await real(seconds)
                    if self.car.calls:
                        waits.append(seconds)
                        end()
                self.ctl.sleep = sleep
                await ask()
                await self.settle()
                self.ctl.sleep = real
                self.assertEqual(len(self.car.calls), 1)
                self.assertLessEqual(sum(waits), pc.POLL, "it ends within one short step, not after the whole delay")

    async def test_retry_rechecks_state_and_does_not_resend(self):
        self.car.delay = 70  # confirmation arrives after the verification window
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        self.assertEqual(len(self.car.calls), 1)  # second attempt saw it ON and sent nothing

    async def test_unreadable_state_blocks_retry(self):
        self.car.ignore = 1
        self.car.blind = True
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertIn(self.ctl.state["status"], ("FAILED", "UNKNOWN"))
        self.assertLessEqual(len(self.car.calls), 1)

    async def test_duplicate_start_is_ignored(self):
        await self.ctl.request_start(22, 15)
        second = await self.ctl.request_start(22, 15)
        self.assertFalse(second["accepted"])
        await self.settle()
        self.assertEqual(len(self.car.calls), 1)

    async def test_stop_success(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        await self.ctl.request_stop()
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertEqual(self.car.calls[-1][0], "set_hvac_mode")

    async def test_stop_failure(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.car.fail = [RuntimeError("x")] * 3
        await self.ctl.request_stop()
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "FAILED")

    async def test_stop_supersedes_start_and_delayed_start_cannot_overwrite(self):
        self.car.delay = 30
        await self.ctl.request_start(22, 15)
        await asyncio.sleep(0)
        await self.ctl.request_stop()
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertIn("superseded", self.kinds())
        self.assertFalse(self.car.on)

    async def test_invalid_temperature_and_duration(self):
        with self.assertRaises(ValueError):
            await self.ctl.request_start(40, 10)
        with self.assertRaises(ValueError):
            await self.ctl.request_start(22, 20)

    async def test_external_climate_not_owned_or_stopped(self):
        self.car.on, self.car.report = True, self.now
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.car.calls, [])
        await self.run_to(self.now + 1800)
        self.assertEqual(self.car.calls, [])  # never stopped automatically


class SessionTests(Base):
    async def start(self, duration=15):
        await self.ctl.request_start(22, duration)
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")

    async def test_second_start_while_active_changes_nothing_even_if_state_unreadable(self):
        await self.start()
        before = {k: self.ctl.state.get(k) for k in ("deadline", "op_id", "status", "temperature")}
        sent = len(self.car.calls)
        self.car.blind = True  # the car's state cannot be read right now
        result = await self.ctl.request_start(25, 15)
        await self.settle()
        self.assertFalse(result["accepted"], result)
        self.assertEqual(len(self.car.calls), sent, "no second climate command")
        after = {k: self.ctl.state.get(k) for k in before}
        self.assertEqual(before, after, "deadline, session and status stay as they were")
        self.assertEqual(result["reason"], "already_active")
        self.assertEqual(self.ctl.state["status"], "ACTIVE")

    async def test_early_vehicle_shutdown_reconciled_without_stop(self):
        await self.start()
        self.car.on, self.car.report = False, self.now + 400
        await self.run_to(self.now + 420)
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertIn("auto_shutdown", self.kinds())
        self.assertEqual([c[0] for c in self.car.calls], ["set_temperature"])

    async def test_still_on_at_deadline_gets_stop(self):
        await self.start()
        await self.run_to(self.ctl.state["deadline"] + 120)
        self.assertEqual(self.car.calls[-1][0], "set_hvac_mode")
        self.assertEqual(self.ctl.state["status"], "INACTIVE")

    async def test_unknown_after_deadline(self):
        await self.start()
        deadline = self.ctl.state["deadline"]
        self.car.blind = True
        self.car.fail = [RuntimeError("x")] * 3
        await self.run_to(deadline + 300)
        self.assertIn(self.ctl.state["status"], ("UNKNOWN", "FAILED"))

    async def test_shorter_duration_stops_early(self):
        await self.start(5)
        start = self.ctl.state["session_start"]
        await self.run_to(start + 5 * 60 + 60)
        self.assertEqual(self.car.calls[-1][0], "set_hvac_mode")
        self.assertLess(self.now, start + 900)

    async def test_no_automatic_extension(self):
        await self.start()
        await self.run_to(self.now + 3600)
        self.assertEqual([c[0] for c in self.car.calls].count("set_temperature"), 1)

    async def test_restart_during_active_session_keeps_deadline(self):
        await self.start(5)
        stored = dict(self.store)
        fresh = pc.Preconditioning(self.ctl.runtime, clock=lambda: self.now, sleep=self.ctl.sleep, call=self.car.call, notifier=self.ctl.notifier)
        fresh.config, fresh.state = self.ctl.config, {**fresh.blank_state(), **stored["precondition_state"]}
        self.ctl = fresh
        await fresh.recover()
        await self.settle()
        self.assertEqual(fresh.state["status"], "ACTIVE")
        await self.run_to(fresh.state["stop_at"] + 60)
        self.assertEqual(self.car.calls[-1][0], "set_hvac_mode")
        self.assertEqual([c[0] for c in self.car.calls].count("set_temperature"), 1)

    async def test_restart_mid_start_never_replays_start(self):
        self.ctl.state.update(status="STARTING", last_command=self.now - 30, op_id="x", pending_duration=15)
        await self.ctl.recover()
        await self.settle()
        self.assertEqual(self.car.calls, [])


class ScheduleTests(Base):
    @property
    def tz(self):  # built when a test runs, so a missing tzdata fails those tests only, not the whole module
        return ZoneInfo("Europe/Athens")

    def sched(self, **kw):
        base = {"repeat": "daily", "time": "09:05", "duration": 10, "temperature": 21, "created": 1, "updated": 1}
        return pc.validate_schedule({**base, **kw})

    def test_one_time_and_ready_by(self):
        s = self.sched(repeat="once", date="2026-11-16", mode="ready_by")
        runs = pc.occurrences(s, self.tz, T0 - 86400, T0 + 86400)
        self.assertEqual(len(runs), 1)
        self.assertEqual(datetime.fromtimestamp(runs[0][0], self.tz).strftime("%H:%M"), "08:55")

    def test_next_run_keeps_a_one_time_schedule_far_ahead(self):
        s = self.sched(repeat="once", date="2026-12-31")
        now = datetime(2026, 11, 16, 7, 0, tzinfo=self.tz).timestamp()
        run = pc.next_run(s, self.tz, now)
        self.assertIsNotNone(run, "a one-time schedule 45 days ahead still shows its next run")
        self.assertEqual(datetime.fromtimestamp(run[0], self.tz).date().isoformat(), "2026-12-31")

    def test_next_run_ready_by_far_ahead_moves_the_start_earlier(self):
        s = self.sched(repeat="once", date="2026-12-31", mode="ready_by")
        run = pc.next_run(s, self.tz, T0)
        local = datetime.fromtimestamp(run[0], self.tz)
        self.assertEqual((local.date().isoformat(), local.strftime("%H:%M")), ("2026-12-31", "08:55"))

    def test_next_run_has_none_for_a_past_or_disabled_one_time_schedule(self):
        self.assertIsNone(pc.next_run(self.sched(repeat="once", date="2026-11-01"), self.tz, T0))
        self.assertIsNone(pc.next_run(self.sched(enabled=False), self.tz, T0))

    def test_overnight_ready_by_starts_previous_day(self):
        s = self.sched(time="00:05", mode="ready_by", repeat="custom", days=[1])  # ready Tuesday 00:05
        start = pc.occurrences(s, self.tz, T0, T0 + 7 * 86400)[0][0]
        local = datetime.fromtimestamp(start, self.tz)
        self.assertEqual((local.weekday(), local.strftime("%H:%M")), (0, "23:55"))

    def test_weekdays_and_custom(self):
        week = pc.occurrences(self.sched(repeat="weekdays"), self.tz, T0, T0 + 7 * 86400)
        self.assertEqual(sorted({datetime.fromtimestamp(r[0], self.tz).weekday() for r in week}), [0, 1, 2, 3, 4])
        custom = pc.occurrences(self.sched(repeat="custom", days=[5, 6]), self.tz, T0, T0 + 7 * 86400)
        self.assertEqual(len(custom), 2)

    def test_dst_transitions(self):
        spring = datetime(2027, 3, 28, 0, 0, tzinfo=timezone.utc).timestamp()  # 03:00 → 04:00 local
        s = self.sched(time="03:30")
        run = pc.occurrences(s, self.tz, spring, spring + 86400)[0][0]
        self.assertEqual(datetime.fromtimestamp(run, self.tz).strftime("%H:%M"), "04:30")
        autumn = datetime(2026, 10, 25, 0, 0, tzinfo=timezone.utc).timestamp()
        runs = pc.occurrences(self.sched(time="03:30"), self.tz, autumn, autumn + 86400)
        self.assertEqual(len(runs), 1)  # ambiguous hour runs once

    def test_invalid_schedules(self):
        for bad in ({"time": "25:00"}, {"duration": 16}, {"repeat": "custom", "days": []}, {"repeat": "once", "date": ""}):
            with self.assertRaises(ValueError):
                self.sched(**bad)

    async def test_schedule_executes_once_without_ui(self):
        due = pc.occurrences(self.sched(), self.tz, T0, T0 + 86400)[0][0]
        self.ctl.config["schedules"] = [self.sched()]
        self.now = due - 30
        await self.run_to(due + 120)
        self.assertEqual([c[0] for c in self.car.calls].count("set_temperature"), 1)
        self.assertEqual(self.ctl.state["schedule_id"], self.ctl.config["schedules"][0]["id"])

    async def test_missed_start_is_not_run_late(self):
        s = self.sched()
        due = pc.occurrences(s, self.tz, T0, T0 + 86400)[0][0]
        self.ctl.config["schedules"] = [s]
        self.now = due + 1800
        await self.ctl.tick()
        await self.settle()
        self.assertEqual(self.car.calls, [])
        self.assertIn("schedule_missed", self.kinds())

    async def test_missed_stop_runs_on_recovery(self):
        self.car.on, self.car.report = True, self.now
        self.ctl.state.update(status="STOPPING", owner="companion", session_start=self.now - 600, deadline=self.now + 300,
                              last_command=self.now - 5, op_id="x")
        await self.ctl.recover()
        await self.settle()
        self.assertEqual(self.car.calls[-1][0], "set_hvac_mode")
        self.assertEqual(self.ctl.state["status"], "INACTIVE")

    async def test_overlapping_schedules_start_once(self):
        a, b = self.sched(), self.sched(time="09:07")
        self.ctl.config["schedules"] = [a, b]
        due = pc.occurrences(a, self.tz, T0, T0 + 86400)[0][0]
        self.now = due - 15
        await self.run_to(due + 300)
        self.assertEqual([c[0] for c in self.car.calls].count("set_temperature"), 1)
        self.assertIn("schedule_skipped", self.kinds())

    async def test_disabled_schedule_and_manual_stop_not_restarted(self):
        s = self.sched()
        due = pc.occurrences(s, self.tz, T0, T0 + 86400)[0][0]
        self.ctl.config["schedules"] = [{**s, "enabled": False}]
        self.now = due - 15
        await self.run_to(due + 60)
        self.assertEqual(self.car.calls, [])
        self.ctl.config["schedules"] = [s]
        await self.run_to(due + 120)  # within grace: runs
        await self.ctl.request_stop()
        await self.settle()
        n = len(self.car.calls)
        await self.run_to(due + 600)
        self.assertEqual(len(self.car.calls), n)  # stale schedule cannot restart after manual STOP

    async def test_already_on_before_schedule_skips(self):
        s = self.sched()
        due = pc.occurrences(s, self.tz, T0, T0 + 86400)[0][0]
        self.ctl.config["schedules"] = [s]
        self.now = due - 15
        self.car.on, self.car.report = True, self.now
        await self.run_to(due + 30)
        self.assertEqual(self.car.calls, [])

    async def test_restart_does_not_duplicate_schedule(self):
        s = self.sched()
        due = pc.occurrences(s, self.tz, T0, T0 + 86400)[0][0]
        self.ctl.config["schedules"] = [s]
        self.now = due + 10
        await self.ctl.tick()
        await self.settle()
        fired = dict(self.ctl.state["fired"])
        self.ctl.state = {**self.ctl.blank_state(), "fired": fired}
        await self.ctl.tick()
        await self.settle()
        self.assertEqual([c[0] for c in self.car.calls].count("set_temperature"), 1)


class BatteryTests(Base):
    async def asyncSetUp(self):
        await super().asyncSetUp()
        self.ctl.config["battery"].update(enabled=True, min_soc=20)
        self.car.report = self.now - 60

    async def test_above_threshold_starts(self):
        self.car.soc = 21
        self.assertTrue((await self.ctl.request_start(22, 15))["accepted"])

    async def test_equal_and_below_block(self):
        for soc in (20, 15):
            self.car.soc = soc
            result = await self.ctl.request_start(22, 15)
            self.assertEqual(result["reason"], "battery_low")
        self.assertEqual(self.car.calls, [])
        self.assertTrue(any(p["title"] == "Preconditioning not started" for p in self.sent))

    async def test_stale_reading_is_refreshed_before_deciding(self):
        self.car.report = self.now - 4000  # car asleep for an hour
        original = self.car.call
        async def refresh(domain, service, data, context=None):
            result = await original(domain, service, data, context)
            if domain == "button":
                self.car.soc = 59.0  # the refresh brings a newly measured SOC (F-02: an unchanged value is not evidence)
            return result
        self.ctl.call = refresh
        self.assertTrue((await self.ctl.request_start(22, 15))["accepted"])  # not blocked yet
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")  # the refresh brought a fresh reading

    async def test_still_stale_after_refresh_blocks(self):
        self.car.report = self.now - 4000
        original = self.car.call
        async def no_refresh(domain, service, data):
            if domain == "button":
                return  # the car stays asleep: no new report
            return await original(domain, service, data)
        self.ctl.call = no_refresh
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["battery_block"]["reason"], "battery_stale")
        self.assertEqual(self.car.calls, [])

    async def test_unavailable_blocks_after_refresh(self):
        self.car.soc = None
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["battery_block"]["reason"], "battery_unavailable")
        self.assertEqual(self.car.calls, [])

    async def test_test_notification(self):
        result = await self.ctl.test_notification()
        self.assertEqual(result["deliveries"][0]["status"], "accepted")
        self.assertEqual(self.sent[-1]["title"], "Preconditioning on")

    async def test_crossing_threshold_stops_and_verifies(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.car.soc = 19
        await self.run_to(self.now + 30)
        self.assertEqual(self.car.calls[-1][0], "set_hvac_mode")
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertIn("battery_stop", self.kinds())
        self.assertTrue(any(p["title"] == "Climate stopped by battery protection" for p in self.sent))

    async def test_battery_stop_failure_reported(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.car.soc, self.car.fail = 10, [RuntimeError("x")] * 3
        await self.run_to(self.now + 30)
        self.assertEqual(self.ctl.state["status"], "FAILED")

    async def test_retry_blocked_when_soc_drops_during_verification(self):
        self.car.ignore = 1
        await self.ctl.request_start(22, 15)
        self.car.soc = 18
        await self.settle()
        self.assertEqual(self.car.calls, [])  # the refreshed reading is checked before any command
        self.assertEqual(self.ctl.state["battery_block"]["source"], "refresh")

    async def test_scheduled_start_skipped_and_not_started_later(self):
        tz = ZoneInfo("Europe/Athens")
        s = pc.validate_schedule({"repeat": "daily", "time": "09:05", "duration": 10, "temperature": 21, "created": 1, "updated": 1})
        self.ctl.config["schedules"] = [s]
        due = pc.occurrences(s, tz, T0, T0 + 86400)[0][0]
        self.now, self.car.soc = due - 15, 10
        self.car.report = due - 60
        await self.run_to(due + 30)
        self.car.soc = 80
        self.car.report = self.now
        await self.run_to(due + 280)
        self.assertEqual(self.car.calls, [])
        self.assertTrue(any(h.get("reason") == "battery_low" for h in self.ctl.history))

    async def test_charging_option(self):
        self.car.soc, self.car.charging = 10, True
        self.assertEqual((await self.ctl.request_start(22, 15))["reason"], "battery_low")  # conservative default
        self.ctl.config["battery"]["while_charging"] = False
        self.assertTrue((await self.ctl.request_start(22, 15))["accepted"])

    async def test_restart_during_battery_stop(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.ctl.state.update(status="STOPPING", stop_reason="battery")
        await self.ctl.recover()
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertEqual(self.car.calls[-1][0], "set_hvac_mode")


class NotificationTests(Base):
    async def test_disabled_master_sends_nothing_but_still_verifies(self):
        self.ctl.config["notify"]["enabled"] = False
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.sent, [])
        self.assertEqual(self.ctl.state["status"], "ACTIVE")

    async def test_stable_tag_and_stop_action(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        tags = {p["data"]["tag"] for p in self.sent}
        self.assertEqual(tags, {"deepal_companion_v1_precondition_status"})
        self.assertEqual(self.sent[-1]["data"]["actions"][0]["action"], self.ctl.stop_token())
        self.assertTrue(self.ctl.stop_token().startswith(pc.ACTION_STOP + "_"))
        self.assertNotIn("sticky", self.sent[-1]["data"])

    async def test_global_switch_off(self):
        self.ctl.runtime.notifications = SimpleNamespace(config={"enabled": False})
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.sent, [])

    async def test_delivery_failure_does_not_break_command(self):
        async def broken(device, payload):
            raise RuntimeError("phone gone")
        self.ctl.notifier = broken
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        self.assertIn("notify_error", self.kinds())

    async def test_one_preference_shared_by_all_menus(self):
        self.ctl.runtime.hub.db = self.ctl.runtime.hub.db
        await self.ctl.save({"notify": {**self.ctl.config["notify"], "enabled": False}})
        self.assertFalse(self.store["precondition_config"]["notify"]["enabled"])
        self.assertFalse(self.ctl.snapshot()["config"]["notify"]["enabled"])

    async def test_notification_action_stops(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        await self.ctl._action_event(SimpleNamespace(data={"action": self.ctl.stop_token()},
                                                     context=SimpleNamespace(user_id="user")))
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")

    async def test_a_stop_tap_from_a_previous_session_is_refused(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        old = self.ctl.stop_token()
        self.assertIn(str(self.ctl.state["session_id"]), old)
        await self.ctl._action_event(SimpleNamespace(data={"action": old}, context=SimpleNamespace(user_id="user")))
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")  # the current session's own token stops it
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        sent = len(self.car.calls)
        await self.ctl._action_event(SimpleNamespace(data={"action": old}, context=SimpleNamespace(user_id="user")))
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE", "a delayed tap from the finished session must not stop a new one")
        self.assertEqual(len(self.car.calls), sent, "no command was sent")

    async def test_a_stop_button_left_over_after_notifications_are_switched_off_does_nothing(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        event = SimpleNamespace(data={"action": self.ctl.stop_token()}, context=SimpleNamespace(user_id="user"))
        self.ctl.config["notify"]["enabled"] = False
        await self.ctl._action_event(event)
        self.ctl.config["notify"]["enabled"] = True
        self.ctl.runtime.notifications = SimpleNamespace(config={"enabled": False})
        await self.ctl._action_event(event)
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")

    async def test_a_session_that_changes_while_the_user_is_looked_up_is_not_stopped(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        event = SimpleNamespace(data={"action": self.ctl.stop_token()}, context=SimpleNamespace(user_id="user"))
        lookup = self.ctl.hass.auth.async_get_user
        async def slow(user_id):
            self.ctl.state["session_id"] = "a-newer-session"
            return await lookup(user_id)
        self.ctl.hass.auth.async_get_user = slow
        sent = len(self.car.calls)
        await self.ctl._action_event(event)
        await self.settle()
        self.assertEqual((self.ctl.state["status"], len(self.car.calls)), ("ACTIVE", sent))

    async def test_notification_action_needs_context_permission_and_this_vehicles_token(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        await self.ctl._action_event(SimpleNamespace(data={"action": self.ctl.stop_token()}))
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE", "a missing user context stops nothing")
        await self.ctl._action_event(SimpleNamespace(data={"action": pc.ACTION_STOP + "_othervehicle"},
                                                     context=SimpleNamespace(user_id="user")))
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE", "another vehicle's token never matches")
        own = self.ctl.runtime.vehicle
        self.ctl.runtime.vehicle = "another-car"
        foreign = self.ctl.stop_token()  # what the other car's notification carries, even with the same session id
        self.ctl.runtime.vehicle = own
        await self.ctl._action_event(SimpleNamespace(data={"action": foreign}, context=SimpleNamespace(user_id="user")))
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE", "the other car's real token never matches")
        self.users["limited"] = SimpleNamespace(is_admin=False, system_generated=False,
                                                permissions=SimpleNamespace(check_entity=lambda entity, rule: False))
        await self.ctl._action_event(SimpleNamespace(data={"action": self.ctl.stop_token()},
                                                     context=SimpleNamespace(user_id="limited")))
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE", "no control permission stops nothing")


if __name__ == "__main__":
    unittest.main()


class RefreshAndSharingTests(Base):
    async def test_refresh_before_start(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.car.refreshes, 2)  # before the start and after it is confirmed
        self.assertIn("refreshed", self.kinds())
        self.assertEqual(self.ctl.state["status"], "ACTIVE")

    async def test_already_on_changes_nothing(self):
        self.car.on, self.car.report = True, self.now
        result = await self.ctl.request_start(22, 15)
        self.assertEqual(result["reason"], "already_on")
        self.assertEqual(self.car.calls, [])
        self.assertFalse(getattr(self.car, "refreshes", 0))

    def test_scheduling_off_by_default(self):
        self.assertFalse(pc.validate({})["scheduling_enabled"])

    async def test_phones_shared_with_live_climate(self):
        saved = []

        class Engine:
            config = {"enabled": True, "live_climate": {"enabled": False, "devices": ["notify.mobile_app_old"]}}

            async def save(self, value, expected=None):
                saved.append(value)
                Engine.config = value

        self.ctl.runtime.notifications = Engine()
        self.assertEqual(self.ctl.snapshot()["config"]["notify"]["devices"], ["notify.mobile_app_old"])
        await self.ctl.save({"notify_devices": ["notify.mobile_app_new"]})
        self.assertEqual(saved[-1]["live_climate"]["devices"], ["notify.mobile_app_new"])
        self.assertEqual(self.ctl.devices(), ["notify.mobile_app_new"])


class SilentVehicleTests(Base):
    """The vehicle only sends a new report when asked (the normal update interval is longer than the verify time)."""

    async def asyncSetUp(self):
        await super().asyncSetUp()
        car = self.car
        car.advance = lambda: None
        original = car.call

        async def call(domain, service, data):
            await original(domain, service, data)
            if domain == "button" and getattr(car, "pending", None):
                car.on, car.report, car.pending = car.pending[1], self.now, None
        car.call = call
        self.ctl.call = call

    async def test_start_is_confirmed_by_asking_for_a_fresh_report(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        self.assertEqual(len(self.car.calls), 1)  # confirmed without a second command

    async def test_stop_is_confirmed_without_retry_or_second_command(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.car.calls.clear()
        await self.ctl.request_stop()
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertEqual(len(self.car.calls), 1)
        self.assertEqual(self.ctl.state["last_retries"], 0)


class LanguageAndTimeTests(Base):
    async def test_message_language_setting_overrides_home_assistant_language(self):
        self.hass.config.language = "el"
        phone_text.set_language(self.hass, "auto")
        self.assertEqual(self.ctl.tx("Preconditioning test notification"), "Δοκιμαστική ειδοποίηση προκλιματισμού")
        phone_text.set_language(self.hass, "en")
        self.assertEqual(self.ctl.tx("Preconditioning test notification"), "Preconditioning test notification")
        phone_text.set_language(self.hass, "auto")

    async def test_start_notification_shows_the_chosen_duration_not_the_car_limit(self):
        sent = []
        original = self.ctl.notify

        async def spy(event, title, message, *args, **kw):
            sent.append((event, args))
            return await original(event, title, message, *args, **kw)
        self.ctl.notify = spy
        await self.ctl.request_start(22, 5)
        await self.settle()
        shown = next(a for e, a in sent if e == "start_confirmed")[1]
        begin = self.ctl.state["session_start"]
        self.assertEqual(shown, self.ctl.hm(begin + 5 * 60))


class HistoryTests(Base):
    async def test_rotation_removes_entries_older_than_30_days(self):
        self.ctl.history = [{"id": "old", "time": self.now - 31 * 86400, "kind": "start_sent"}, {"id": "new", "time": self.now - 29 * 86400, "kind": "stop_sent"}]
        await self.ctl.persist()
        self.assertEqual([h["id"] for h in self.ctl.history], ["new"])
        self.assertEqual([h["id"] for h in self.store["precondition_history"]], ["new"])

    async def test_clear_history_empties_the_list_and_storage(self):
        self.ctl.log("start_sent")
        snap = await self.ctl.clear_history()
        self.assertEqual(snap["history"], [])
        self.assertEqual(self.store["precondition_history"], [])


class ActivityTests(Base):
    async def test_actions_go_to_recent_activity_with_deliveries(self):
        rows = []

        class Engine:
            config = {"enabled": True, "live_climate": {"devices": ["notify.mobile_app_phone"]}}

            async def record(self, rule, status, **details):
                rows.append((rule["id"], status, details))

            async def persist(self):
                pass

        self.ctl.runtime.notifications = Engine()
        await self.ctl.request_start(22, 15)
        await self.settle()
        titles = [r[2]["title"] for r in rows]
        self.assertIn("Preconditioning start requested", titles)
        self.assertIn("Preconditioning on", titles)
        confirmed = next(r for r in rows if r[2]["title"] == "Preconditioning on")
        self.assertEqual(confirmed[1], "sent")
        self.assertEqual(confirmed[2]["deliveries"][0]["status"], "accepted")
        self.assertTrue(all(r[0] == "preconditioning" for r in rows))

    async def test_failure_is_an_error_entry_even_without_notifications(self):
        rows = []

        class Engine:
            config = {"enabled": True, "live_climate": {"devices": []}}

            async def record(self, rule, status, **details):
                rows.append((status, details["title"]))

            async def persist(self):
                pass

        self.ctl.runtime.notifications = Engine()
        self.car.fail = [RuntimeError("Authentication failed")]
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertIn(("error", "Preconditioning start failed"), rows)


class InUseTests(Base):
    async def test_code_1036_on_stop_hands_over_without_retry(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.car.fail = [RuntimeError("Deepal command failed with result code 1036: Operation failed. The engine status does not support remote start.")]
        await self.ctl.request_stop()
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertIn("handed_over", self.kinds())
        self.assertEqual([c[0] for c in self.car.calls].count("set_hvac_mode"), 1)

    async def test_1036_on_start_explains_and_does_not_retry(self):
        self.car.fail = [RuntimeError("Deepal command failed with result code 1036: engine status")]
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(len(self.car.calls), 1)
        self.assertIn("parked and switched off", self.ctl.state["last_error"])

    async def test_driving_ends_session_without_command(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        odo = {"v": 1000.0}
        original = self.hass.states.get
        self.hass.states.get = lambda e: st(str(odo["v"])) if e == "sensor.s05_total_odometer" else original(e)
        await self.ctl.tick()
        odo["v"] = 1002.0
        await self.ctl.tick()
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertIn("handed_over", self.kinds())
        self.assertNotIn("set_hvac_mode", [c[0] for c in self.car.calls])

    async def test_refresh_before_stop_and_after_actions(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        before = self.car.refreshes
        await self.ctl.request_stop()
        await self.settle()
        self.assertGreaterEqual(self.car.refreshes - before, 2)  # before the stop and after it


class ApnsTagTests(Base):
    async def test_tags_fit_apns_with_a_real_vehicle_id(self):
        self.ctl.runtime.vehicle = "2054180183556608003-with-a-long-entry-id-01KX17Y153WBNYX2K6PHRR9W2T"
        await self.ctl.request_start(22, 15)
        await self.settle()
        await self.ctl.test_notification()
        self.assertTrue(self.sent)
        for payload in self.sent:
            self.assertLessEqual(len(payload["data"]["tag"].encode("utf-8")), 64, payload["data"]["tag"])


class TranslationTests(Base):
    async def test_phone_messages_follow_the_home_assistant_language(self):
        self.hass.config.language = "el"
        await self.ctl.test_notification()
        self.assertEqual(self.sent[-1]["title"], "Προκλιματισμός ενεργός")
        self.assertIn("22", self.sent[-1]["message"])
        self.assertNotIn("{0}", self.sent[-1]["message"])

    async def test_every_backend_text_is_translated_in_all_languages(self):
        import ast, json, re
        from pathlib import Path
        folder = Path(pc.__file__).parent
        source = (folder / "preconditioning.py").read_text(encoding="utf-8")
        keys = set(re.findall(r'(?:notify\("[a-z_]+", |_unknown\(gen, |_fail\(gen, |self\.tx\()"([^"]+)"', source))
        keys |= {title for title, _, _ in ast.literal_eval(re.search(r"ACTIVITY = (\{.*?\n\})", source, re.S).group(1)).values()}
        for lang in ("de", "el", "es", "it"):
            texts = json.loads((folder / "phone_text" / (lang + ".json")).read_text(encoding="utf-8"))
            self.assertEqual([k for k in sorted(keys) if k not in texts], [], lang)


class RobustnessTests(Base):
    async def test_status_survives_stored_state_without_an_end_time(self):
        self.ctl.state.update(owner="companion", session_start=self.now - 60, deadline=None, stop_at=None)
        snapshot = self.ctl.snapshot()
        self.assertIsNone(snapshot["estimated_remaining"])

    async def test_stop_cancels_background_tasks(self):
        task = self.ctl._spawn(asyncio.sleep(100))
        self.tasks.clear()
        await self.ctl.stop()
        await asyncio.sleep(0)
        self.assertTrue(task.cancelled())
        self.ctl._refresh_later()
        self.assertEqual(self.tasks, [], "no refresh is started after stop")

    async def test_deliveries_belong_to_their_own_event(self):
        self.ctl.log("start_confirmed", op_id="a")
        self.ctl.log("schedule_missed", schedule_id="s1")
        await self.ctl.notify("start_confirmed", "Preconditioning on", "")
        first, second = self.ctl._activity
        self.assertEqual(first["kind"], "start_confirmed")
        self.assertEqual(first["deliveries"][0]["status"], "accepted")
        self.assertEqual(second["deliveries"], [])

    async def test_manual_refresh_asks_the_car_once_and_waits_for_the_report(self):
        before = getattr(self.car, "refreshes", 0)
        first = await self.ctl.refresh_now()
        self.assertTrue(first["fresh"] and not first["throttled"])
        self.assertEqual(self.car.refreshes, before + 1)
        again = await self.ctl.refresh_now()
        self.assertTrue(again["throttled"] and not again["fresh"])
        self.assertEqual(self.car.refreshes, before + 1, "a second press right away does not ask the car again")
        self.assertNotIn("climate", [call[0] for call in self.car.calls], "refreshing never touches the climate")


class ComfortBase(Base):
    """A car with seat and steering wheel entities; no tests of its own."""

    async def asyncSetUp(self):
        await super().asyncSetUp()
        self.extra = {"switch.s05_steering_wheel_heating": st("off"),
                      "number.s05_front_left_seat_heating_level": st("0", {"max": 3}),
                      "number.s05_front_left_seat_ventilation_level": st("2", {"max": 3}),
                      "number.s05_front_right_seat_heating_level": st("0", {"max": 3})}
        base_get, self.comfort_calls, self.comfort_fail = self.hass.states.get, [], []
        self.hass.states.get = lambda entity: self.extra.get(entity) or base_get(entity)
        car_call = self.car.call

        self.comfort_contexts = []
        async def call(domain, service, data, context=None):
            if domain in ("switch", "number"):
                self.comfort_calls.append((domain, service, data))
                self.comfort_contexts.append((service, data["entity_id"], context))
                if self.comfort_fail:
                    error = self.comfort_fail.pop(0)
                    if error:
                        raise error
                entity = data.get("entity_id")  # the car keeps what was just set, like a real one
                if entity in self.extra:
                    if domain == "switch":
                        self.extra[entity] = st("on" if service == "turn_on" else "off", self.extra[entity].attributes)
                    else:
                        self.extra[entity] = st(str(data.get("value", 0)), self.extra[entity].attributes)
                return
            await car_call(domain, service, data, context)
        self.ctl.call = call


class ComfortTests(ComfortBase):
    """Seats and steering wheel of a scheduled plan: stored with "no change" by default, sent only after the climate
    start is confirmed, missing entities skipped, failures retried once quietly and shown in the plan's last run."""

    def plan(self, comfort=None):
        item = {"repeat": "daily", "time": "09:05", "duration": 10, "temperature": 21, "created": 1, "updated": 1}
        if comfort is not None:
            item["comfort"] = comfort
        return pc.validate_schedule(item)

    async def run_plan(self, comfort):
        plan = self.plan(comfort)
        self.ctl.config["schedules"] = [plan]
        due = pc.occurrences(plan, ZoneInfo("Europe/Athens"), T0, T0 + 86400)[0][0]
        self.now = due - 30
        await self.run_to(due + 120)
        return plan

    def test_old_plans_get_no_change(self):
        stored = {"schedules": [{"id": "old1", "name": "", "enabled": True, "repeat": "daily", "date": "", "days": [0], "time": "07:00",
                                 "mode": "start", "duration": 10, "temperature": 21.0, "created": 1, "updated": 1}]}
        self.assertEqual(pc.validate(stored)["schedules"][0]["comfort"], {})
        self.assertEqual(self.plan({"steering_wheel": "", "driver_seat": None})["comfort"], {})
        for bad in ({"steering_wheel": "max"}, {"driver_seat": "heat4"}, {"rear_seat": "off"}, ["on"]):
            with self.assertRaises(ValueError):
                self.plan(bad)

    async def test_saving_from_an_older_page_keeps_the_plan_settings(self):
        plan = self.plan({"steering_wheel": "on"})
        self.ctl.config["schedules"] = [plan]
        older = {k: v for k, v in plan.items() if k != "comfort"}
        await self.ctl.save({"schedules": [{**older, "enabled": False}]})
        self.assertEqual(self.ctl.config["schedules"][0]["comfort"], {"steering_wheel": "on"})

    async def test_plan_without_settings_sends_nothing_extra(self):
        await self.run_plan(None)
        self.assertEqual(self.comfort_calls, [])
        self.assertNotIn("comfort_result", self.kinds())

    async def test_applied_after_confirmed_start_and_missing_entities_skipped(self):
        plan = await self.run_plan({"steering_wheel": "on", "driver_seat": "heat2", "passenger_seat": "vent1"})
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        self.assertLess(self.kinds().index("comfort_result"), self.kinds().index("start_confirmed"), "sent after the start is confirmed")
        self.assertEqual(self.comfort_calls, [
            ("switch", "turn_on", {"entity_id": "switch.s05_steering_wheel_heating"}),
            ("number", "set_value", {"entity_id": "number.s05_front_left_seat_ventilation_level", "value": 0}),  # was on: switched off first
            ("number", "set_value", {"entity_id": "number.s05_front_left_seat_heating_level", "value": 2}),
        ])  # the passenger has no ventilation entity: skipped, its heating (already 0) untouched
        result = next(h for h in self.ctl.history if h["kind"] == "comfort_result")
        self.assertEqual(result["applied"], ["driver_seat", "steering_wheel"])
        self.assertEqual(result["skipped"], [{"item": "passenger_seat", "reason": "missing"}])
        self.assertEqual(self.ctl.snapshot()["upcoming"][0]["comfort"]["session_id"], self.ctl.state["session_id"])
        self.assertEqual(plan["id"], result["schedule_id"])

    async def test_failure_is_retried_quietly_and_never_blocks_the_climate(self):
        self.comfort_fail = [RuntimeError("timeout"), RuntimeError("timeout again")]
        sent_before = len(self.sent)
        await self.run_plan({"steering_wheel": "on"})
        self.assertEqual(len(self.comfort_calls), 2, "one quiet retry")
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        result = next(h for h in self.ctl.history if h["kind"] == "comfort_result")
        self.assertEqual(result["failed"][0]["item"], "steering_wheel")
        titles = [p["title"] for p in self.sent[sent_before:]]
        self.assertFalse(any("Retry" in t for t in titles), "no retry message")

    async def test_a_seat_retry_does_not_hold_the_next_function(self):
        """retry_delay is the climate's; a seat retry waits a few seconds, so the next seat is not held up for it."""
        waits, inner = [], self.ctl.sleep

        async def spy(seconds):
            waits.append(seconds)
            await inner(seconds)

        self.ctl.sleep = spy
        self.comfort_fail = [RuntimeError("timeout"), None]
        await self.ctl.request_start(22, 10, comfort={"driver_seat": "heat2", "passenger_seat": "heat1"})
        await self.settle()
        self.assertIn(5, waits, "the seat retry waits five seconds")
        self.assertNotIn(self.ctl.config["retry_delay"], waits, "not the climate's retry delay")
        self.assertEqual(self.comfort_calls[-1][2]["entity_id"], "number.s05_front_right_seat_heating_level",
                         "the passenger seat was sent right after the retry")

    async def test_manual_start_without_a_choice_never_touches_seats(self):
        self.ctl.config["schedules"] = [self.plan({"steering_wheel": "on"})]
        await self.ctl.request_start(22, 10)
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        self.assertEqual(self.comfort_calls, [])

    async def test_manual_start_with_a_choice_applies_it_after_the_confirmed_start(self):
        """One move: Start carries the seats and wheel; they are sent once the climate is confirmed on."""
        await self.ctl.request_start(22, 10, comfort={"steering_wheel": "on", "driver_seat": "heat3"})
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        self.assertLess(self.kinds().index("comfort_result"), self.kinds().index("start_confirmed"))
        self.assertEqual(self.comfort_calls, [
            ("switch", "turn_on", {"entity_id": "switch.s05_steering_wheel_heating"}),
            ("number", "set_value", {"entity_id": "number.s05_front_left_seat_ventilation_level", "value": 0}),  # exclusive: off first
            ("number", "set_value", {"entity_id": "number.s05_front_left_seat_heating_level", "value": 3}),
        ])
        result = next(h for h in self.ctl.history if h["kind"] == "comfort_result")
        self.assertIsNone(result["schedule_id"])
        self.assertEqual(result["applied"], ["driver_seat", "steering_wheel"])
        with self.assertRaises(ValueError):
            await self.ctl.request_start(22, 10, comfort={"driver_seat": "heat9"})

    async def test_last_manual_choice_is_remembered(self):
        await self.ctl.save({"manual_comfort": {"passenger_seat": "heat1", "steering_wheel": ""}})
        self.assertEqual(self.ctl.config["manual_comfort"], {"passenger_seat": "heat1"})
        self.assertEqual(pc.validate({})["manual_comfort"], {}, "older saved settings get no choice")
        with self.assertRaises(ValueError):
            await self.ctl.save({"manual_comfort": {"steering_wheel": "max"}})

    def offs(self, start):
        return [c for c in self.comfort_calls[start:]]

    async def test_stop_button_turns_off_only_what_the_session_switched_on(self):
        await self.ctl.request_start(22, 15, comfort={"steering_wheel": "on", "driver_seat": "heat2"})
        await self.settle()
        before = len(self.comfort_calls)
        await self.ctl.request_stop()
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertEqual(sorted(self.offs(before), key=str), sorted([
            ("switch", "turn_off", {"entity_id": "switch.s05_steering_wheel_heating"}),
            ("number", "set_value", {"entity_id": "number.s05_front_left_seat_heating_level", "value": 0}),
        ], key=str), "the ventilation it only set to 0 and the passenger it never touched stay as they are")
        off = next(h for h in self.ctl.history if h["kind"] == "comfort_off")
        self.assertEqual((off["reason"], off["off"], off["failed"]), ("manual", ["driver_seat", "steering_wheel"], []))
        self.assertNotIn("comfort_set", self.ctl.state)

    async def test_time_up_turns_off_a_plans_seats_with_a_quiet_retry(self):
        plan = await self.run_plan({"passenger_seat": "heat1"})
        before = len(self.comfort_calls)
        self.comfort_fail = [RuntimeError("busy"), None]
        await self.run_to(self.now + 11 * 60)  # the plan runs 10 minutes
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertEqual(self.offs(before), [("number", "set_value", {"entity_id": "number.s05_front_right_seat_heating_level", "value": 0})] * 2)
        off = next(h for h in self.ctl.history if h["kind"] == "comfort_off")
        self.assertEqual((off["reason"], off["off"], off["schedule_id"]), ("duration", ["passenger_seat"], plan["id"]))

    async def test_car_ending_the_climate_turns_the_seats_off(self):
        await self.ctl.request_start(22, 15, comfort={"steering_wheel": "on"})
        await self.settle()
        before = len(self.comfort_calls)
        self.car.on, self.car.report = False, self.now + 400
        await self.run_to(self.now + 420)
        self.assertIn("auto_shutdown", self.kinds())
        self.assertEqual(self.offs(before), [("switch", "turn_off", {"entity_id": "switch.s05_steering_wheel_heating"})])
        self.assertEqual(next(h for h in self.ctl.history if h["kind"] == "comfort_off")["reason"], "auto_shutdown")

    async def test_nothing_switched_on_means_nothing_switched_off(self):
        self.comfort_fail = [RuntimeError("x"), RuntimeError("y")]  # the wheel never came on
        await self.ctl.request_start(22, 15, comfort={"steering_wheel": "on"})
        await self.settle()
        before = len(self.comfort_calls)
        await self.ctl.request_stop()
        await self.settle()
        self.assertEqual(self.offs(before), [])
        self.assertNotIn("comfort_off", self.kinds())

    async def test_a_level_already_set_before_the_session_is_left_alone(self):
        """Only what this session switched on is switched off again: a seat or wheel already at that level is not touched."""
        self.extra["switch.s05_steering_wheel_heating"] = st("on")
        self.extra["number.s05_front_left_seat_heating_level"] = st("2", {"max": 3})
        self.extra["number.s05_front_left_seat_ventilation_level"] = st("0", {"max": 3})
        await self.ctl.request_start(22, 15, comfort={"steering_wheel": "on", "driver_seat": "heat2"})
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        self.assertEqual(self.comfort_calls, [], "nothing to send: the car already reads that")
        before = len(self.comfort_calls)
        await self.ctl.request_stop()
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertEqual(self.offs(before), [], "left exactly as they were")
        self.assertNotIn("comfort_off", self.kinds())

    async def test_abandoned_session_turns_the_seats_off(self):
        """A session that could never be verified still switches off what it switched on when it is given up."""
        await self.ctl.request_start(22, 15, comfort={"driver_seat": "heat1"})
        await self.settle()
        before = len(self.comfort_calls)
        self.car.on, self.car.report = None, self.now
        self.ctl.state["deadline"] = self.now - 3601
        self.ctl.state["stop_at"] = None
        await self.ctl.tick()
        await self.settle()
        self.assertIn("session_abandoned", self.kinds())
        self.assertEqual(self.offs(before), [("number", "set_value", {"entity_id": "number.s05_front_left_seat_heating_level", "value": 0})])

    async def test_a_seat_changed_while_the_session_runs_goes_to_the_car_at_once(self):
        """The buttons stay usable during a session: a tap changes the car now and stays part of the session."""
        await self.ctl.request_start(22, 15, comfort={"driver_seat": "heat1"})
        await self.settle()
        before = len(self.comfort_calls)
        snapshot = await self.ctl.set_comfort("driver_seat", "vent", 2)
        self.assertEqual(self.comfort_calls[before:], [
            ("number", "set_value", {"entity_id": "number.s05_front_left_seat_heating_level", "value": 0}),
            ("number", "set_value", {"entity_id": "number.s05_front_left_seat_ventilation_level", "value": 2}),
        ], "the other function goes off first, then the chosen level")
        self.assertEqual(snapshot["state"]["comfort"]["driver_seat"], "vent2")
        self.assertEqual([e["logical"] for e in snapshot["state"]["comfort_set"]],
                         ["number.front_left_seat_ventilation_level"], "the heat it switched off is no longer booked")
        await self.ctl.request_stop()
        await self.settle()
        self.assertEqual(self.comfort_calls[before + 2:], [
            ("number", "set_value", {"entity_id": "number.s05_front_left_seat_ventilation_level", "value": 0}),
        ], "only what the session switched on is switched off")
        with self.assertRaises(ValueError):
            await self.ctl.set_comfort("driver_seat", "vent", 1)

    def test_editor_offers_only_existing_entities(self):
        options = self.ctl.comfort_options()
        self.assertEqual(options, {"steering_wheel": True, "driver_seat": {"heat": 3, "vent": 3}, "passenger_seat": {"heat": 3, "vent": 0}})
        self.extra.clear()
        self.assertEqual(self.ctl.comfort_options()["steering_wheel"], False)

    def test_snapshot_has_no_live_levels_any_more(self):
        self.assertNotIn("comfort_now", self.ctl.snapshot(), "the popup no longer controls the seats live")


health = importlib.import_module("dcpkg.health")


class AutoResolveTests(Base):
    """An UNKNOWN status without an owned session is settled by a newer report of the car itself; never by a command."""

    def calls(self):
        return (list(self.car.calls), getattr(self.car, "refreshes", 0))

    async def unconfirmed_external_stop(self):
        self.car.on, self.car.report = True, self.now  # climate switched on outside Companion: no owned session
        self.car.ignore = 3  # the gateway accepts the STOP, the car never reports OFF
        await self.ctl.request_stop()
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "UNKNOWN")
        self.assertFalse(self.ctl.state.get("owner"))
        self.assertEqual(self.ctl.state["op_kind"], "stop")

    async def test_off_after_stop_resolves(self):
        await self.unconfirmed_external_stop()
        before = self.calls()
        self.now += 30
        self.car.on, self.car.report = False, self.now  # the car itself reports OFF after the command
        await self.ctl.tick()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertEqual(self.ctl.state["confirmed"], "off")
        entry = self.ctl.history[0]
        self.assertEqual((entry["kind"], entry["command"], entry["observed"], entry["report"]), ("auto_resolved", "stop", "off", self.now))
        self.assertEqual(health.precondition_checks(self.ctl)[0]["status"], "ok")
        self.assertEqual(self.calls(), before, "no command and no refresh")

    async def test_on_after_unowned_start_resolves_as_external(self):
        self.ctl.state.update(status="UNKNOWN", op_kind=None, requested=None, owner=None, session_start=None,
                              unknown_kind="start", last_command=self.now - 4000, last_error="x")
        self.car.on, self.car.report = True, self.now
        sent = len(self.sent)
        await self.ctl.tick()
        s = self.ctl.state
        self.assertEqual((s["status"], s["confirmed"], s.get("owner")), ("INACTIVE", "on", None))
        self.assertEqual((self.ctl.history[0]["kind"], self.ctl.history[0]["owner"]), ("auto_resolved", "external"))
        self.assertEqual(len(self.sent), sent, "a plain resolution sends no phone notification")
        await self.run_to(self.now + 1800)
        self.assertEqual(self.car.calls, [], "external climate is never stopped")

    async def test_on_after_stop_is_an_error_and_not_cleared(self):
        await self.unconfirmed_external_stop()
        before_row = health.precondition_checks(self.ctl)[0]
        self.assertEqual(before_row["status"], "warning")
        before = self.calls()
        self.now += 30
        self.car.report = self.now  # newer car report: still ON
        await self.run_to(self.now + 900)
        s = self.ctl.state
        self.assertEqual(s["status"], "FAILED")
        self.assertEqual(s["last_error"], "Climate is still on – the stop did not work")
        row = health.precondition_checks(self.ctl)[0]
        self.assertEqual(row["status"], "error")
        self.assertNotEqual(row["dismiss_key"], before_row["dismiss_key"], "an earlier dismissal does not hide it")
        self.assertEqual(sum(p["title"] == "Preconditioning stop failed" for p in self.sent), 1, "notified once")
        self.assertEqual(self.calls(), before, "no automatic STOP")

    async def test_fallback_report_time_does_not_resolve(self):
        await self.unconfirmed_external_stop()
        real = self.hass.states.get
        self.car.on = False

        def get(entity):
            if entity == "sensor.s05_last_updated":
                return st("unknown")
            value = real(entity)
            if entity in ("binary_sensor.s05_climate_on", "climate.s05_cabin_climate"):
                value.last_updated = datetime.fromtimestamp(self.now, timezone.utc)  # only HA's write time is new
            return value
        self.hass.states.get = get
        await self.run_to(self.now + 120)
        self.assertEqual(self.ctl.state["status"], "UNKNOWN")
        self.assertNotIn("auto_resolved", self.kinds())

    async def test_report_older_than_the_command_does_not_resolve(self):
        await self.unconfirmed_external_stop()
        self.car.on, self.car.report = False, self.ctl.state["last_command"] - 5
        await self.ctl.tick()
        self.assertEqual(self.ctl.state["status"], "UNKNOWN")
        self.car.on, self.car.report = True, self.ctl.state["last_command"] - 5
        await self.ctl.tick()
        self.assertEqual(self.ctl.state["status"], "UNKNOWN")

    async def test_restart_before_any_command_resolves(self):
        self.ctl.state.update(status="STARTING", op_id="x", op_kind="start", requested="on", pending_duration=15)
        await self.ctl.recover()
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertIn("auto_resolved", self.kinds())
        self.assertEqual(self.car.calls, [])

    async def test_restart_during_unowned_stop_resolves_when_car_reports_off(self):
        self.ctl.state.update(status="STOPPING", op_id="x", op_kind="stop", requested="off", last_command=self.now - 30)
        self.car.report = self.now
        await self.ctl.recover()
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertEqual(self.ctl.history[0]["kind"], "auto_resolved")
        self.assertEqual(self.car.calls, [])

    async def test_abandoned_session_resolves_later(self):
        self.ctl.state.update(status="ACTIVE", owner="companion", session_start=self.now - 5000, deadline=self.now - 4000,
                              op_kind="start", requested="on", last_command=self.now - 5000, session_id="s")
        self.car.blind = True
        await self.ctl.tick()
        self.assertEqual(self.ctl.state["status"], "UNKNOWN")
        self.assertIn("session_abandoned", self.kinds())
        self.car.blind, self.car.on, self.car.report = False, False, self.now
        await self.ctl.tick()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertEqual(self.car.calls, [])

    async def test_owned_session_stop_still_on_is_an_error_and_waits_before_the_next_stop(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual((self.ctl.state["status"], self.ctl.state["owner"]), ("ACTIVE", "companion"))
        self.ctl.state["schedule_id"] = "plan1"  # a scheduled session: still only one phone message
        self.car.ignore = 3  # STOP accepted by the gateway, the car stays ON
        await self.ctl.request_stop()
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "UNKNOWN")
        stops = [c[0] for c in self.car.calls].count("set_hvac_mode")
        sent = len(self.sent)
        self.now += 15
        self.car.report = self.now  # newer car report: still ON
        await self.ctl.tick()
        await self.settle()
        s = self.ctl.state
        self.assertEqual((s["status"], s["owner"]), ("FAILED", "companion"), "not shown as a normal ACTIVE session")
        self.assertEqual(s["last_error"], "Climate is still on – the stop did not work")
        self.assertEqual([p["title"] for p in self.sent[sent:]], ["Preconditioning stop failed"], "one message, no schedule message")
        failed_at = s["last_failure"]["time"]
        s["deadline"] = self.now + 30  # the 15-minute limit arrives within the 5-minute pause
        await self.run_to(failed_at + 285)
        self.assertEqual([c[0] for c in self.car.calls].count("set_hvac_mode"), stops, "no STOP during the 5-minute pause")
        await self.run_to(failed_at + 330)
        self.assertEqual([c[0] for c in self.car.calls].count("set_hvac_mode"), stops + 1, "the existing limit stop runs once after the pause")
        self.assertEqual(self.ctl.state["status"], "INACTIVE")


class EntityPermissionTests(ComfortBase):
    """A user's Start, Stop and seat buttons act only on entities that user may control, under that user's context."""
    CLIMATE, WHEEL, LEFT_HEAT = "climate.s05_cabin_climate", "switch.s05_steering_wheel_heating", "number.s05_front_left_seat_heating_level"
    RIGHT_HEAT, LEFT_VENT = "number.s05_front_right_seat_heating_level", "number.s05_front_left_seat_ventilation_level"

    def person(self, name, *allowed, active=True):
        grants = set(allowed)
        user = SimpleNamespace(is_admin=False, system_generated=False, is_active=active, grants=grants,
                               permissions=SimpleNamespace(check_entity=lambda entity, rule: rule == "read" or entity in grants))
        self.users[name] = user
        return user, SimpleNamespace(user_id=name)

    async def start_as(self, user, context, comfort=None):
        result = await self.ctl.request_start(22, 15, comfort=comfort, user=user, context=context)
        await self.settle()
        return result

    async def refused(self, coro):
        sent = (len(self.car.calls), len(self.comfort_calls))
        with self.assertRaises(PermissionError):
            await coro
        await self.settle()
        self.assertEqual((len(self.car.calls), len(self.comfort_calls)), sent, "nothing was sent")

    async def test_a_start_with_one_entity_not_permitted_sends_nothing(self):
        for allowed, comfort in (((self.CLIMATE,), {"steering_wheel": "on"}), ((self.CLIMATE,), {"driver_seat": "heat2"}),
                                 ((self.CLIMATE, self.LEFT_HEAT, self.LEFT_VENT), {"driver_seat": "heat2", "passenger_seat": "heat1"}),
                                 ((self.WHEEL,), {"steering_wheel": "on"}), ((), None)):
            user, context = self.person("limited", *allowed)
            await self.refused(self.ctl.request_start(22, 15, comfort=comfort, user=user, context=context))
        self.assertEqual(self.ctl.state["status"], "IDLE")

    async def test_a_permitted_user_starts_and_stops_under_their_own_context(self):
        user, context = self.person("driver", self.CLIMATE, self.WHEEL, self.LEFT_HEAT, self.LEFT_VENT)
        await self.start_as(user, context, {"steering_wheel": "on", "driver_seat": "heat2"})
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        await self.ctl.request_stop(user=user, context=context)
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "INACTIVE")
        self.assertTrue(all(used is context for _, _, used in self.car.contexts), self.car.contexts)
        self.assertEqual(len(self.comfort_contexts), 5, "vent off, heat on, wheel on, then both off")
        self.assertTrue(all(used is context for _, _, used in self.comfort_contexts), self.comfort_contexts)

    async def test_a_stop_by_a_climate_only_user_still_clears_the_session_seats_as_companion(self):
        await self.ctl.request_start(22, 15, comfort={"steering_wheel": "on"})
        await self.settle()
        user, context = self.person("climate-only", self.CLIMATE)
        await self.ctl.request_stop(user=user, context=context)
        await self.settle()
        self.assertEqual(self.car.contexts[-1], ("set_hvac_mode", self.CLIMATE, context))
        self.assertEqual(self.comfort_contexts[-1], ("turn_off", self.WHEEL, None), "never under a user who may not control it")

    async def test_permission_revoked_or_user_disabled_after_the_request_is_respected(self):
        for change in (lambda user: user.grants.clear(), lambda user: setattr(user, "is_active", False)):
            user, context = self.person("driver", self.CLIMATE)
            sent = len(self.car.calls)
            await self.ctl.request_start(22, 15, user=user, context=context)
            change(user)
            await self.settle()
            self.assertEqual((self.ctl.state["status"], len(self.car.calls)), ("FAILED", sent))

    async def test_a_revoked_stop_is_reported_failed_and_the_safety_stop_still_works(self):
        user, context = self.person("driver", self.CLIMATE)
        await self.start_as(user, context)
        sent = len(self.car.calls)
        await self.ctl.request_stop(user=user, context=context)
        user.grants.clear()
        await self.settle()
        self.assertEqual((self.ctl.state["status"], len(self.car.calls)), ("FAILED", sent))
        self.now += 400
        await self.run_to(self.now + 900)  # the duration limit: Companion's own stop, with no user
        self.assertEqual(self.car.contexts[-1], ("set_hvac_mode", self.CLIMATE, None))
        self.assertEqual(self.ctl.state["status"], "INACTIVE")

    async def test_a_seat_permission_lost_before_the_start_confirms_is_reported_not_sent(self):
        user, context = self.person("driver", self.CLIMATE, self.WHEEL)
        await self.ctl.request_start(22, 15, comfort={"steering_wheel": "on"}, user=user, context=context)
        user.grants.discard(self.WHEEL)
        await self.settle()
        self.assertEqual((self.ctl.state["status"], self.comfort_calls), ("ACTIVE", []))
        result = next(row for row in self.ctl.history if row["kind"] == "comfort_result")
        self.assertEqual((result["applied"], [row["item"] for row in result["failed"]]), ([], ["steering_wheel"]))

    async def test_seat_buttons_check_each_target_and_follow_a_renamed_entity(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        user, context = self.person("left-only", self.CLIMATE, self.LEFT_HEAT)
        await self.refused(self.ctl.set_comfort("passenger_seat", "heat", 1, user=user, context=context))
        await self.refused(self.ctl.set_comfort("driver_seat", "heat", 1, user=user, context=context))  # the vent goes off first
        user.grants.add(self.LEFT_VENT)
        await self.ctl.set_comfort("driver_seat", "heat", 1, user=user, context=context)
        self.assertTrue(all(used is context for _, _, used in self.comfort_contexts[-2:]))
        original = self.ctl.entity
        self.ctl.entity = lambda logical: "number.other" if logical == "number.front_left_seat_heating_level" else original(logical)
        self.extra["number.other"] = st("1", {"max": 3})
        await self.refused(self.ctl.set_comfort("driver_seat", "heat", 3, user=user, context=context))

    async def test_a_schedule_needs_no_user(self):
        await self.ctl.request_start(22, 15, source="schedule", schedule_id="s1", comfort={"steering_wheel": "on"})
        await self.settle()
        self.assertEqual(self.comfort_contexts, [("turn_on", self.WHEEL, None)])
        self.assertEqual(self.car.contexts, [("set_temperature", self.CLIMATE, None)])

    async def test_a_notification_stop_carries_the_tapping_context_and_a_failure_is_not_retried_blindly(self):
        await self.ctl.request_start(22, 15)
        await self.settle()
        context = SimpleNamespace(user_id="user")
        self.car.fail = [RuntimeError("offline")] * 5
        sent = len(self.car.calls)
        await self.ctl._action_event(SimpleNamespace(data={"action": self.ctl.stop_token()}, context=context))
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "FAILED")
        self.assertLessEqual(len(self.car.calls) - sent, self.ctl.config["max_attempts"])
        self.assertTrue(all(used is context for _, _, used in self.car.contexts[sent:]))

    async def test_refresh_needs_the_refresh_button(self):
        user, _ = self.person("climate-only", self.CLIMATE)
        with self.assertRaises(PermissionError):
            await self.ctl.refresh_now(user=user)
        self.assertEqual(getattr(self.car, "refreshes", 0), 0)


class IntelligentTests(Base):
    """Intelligent Climate: one canonical decision, validation, freshness and the scheduler. Everything is mocked."""

    CASES = None

    @property
    def tz(self):
        return ZoneInfo("Europe/Athens")

    def sched(self, **kw):
        base = {"repeat": "daily", "time": "09:05", "duration": 10, "temperature": 21, "created": 1, "updated": 1}
        return pc.validate_schedule({**base, **kw})

    def intel(self, **kw):
        return {"enabled": True, "strategy": "auto", "target": 22.0, "heat_below": 18.0, "cool_above": 26.0, **kw}

    def cabin(self, value, unit="°C", report=None, changed=None):
        """Teach the fake car a cabin sensor whose value changed now (or at `changed`), as Home Assistant records it."""
        original = self.hass.states.get
        changed = self.now if changed is None else changed
        reading = st(str(value), {"unit_of_measurement": unit}, changed) if value is not None else st("unavailable")
        self.hass.states.get = lambda entity: reading if entity == "sensor.s05_inside_temperature" else original(entity)

    async def due_run(self, intel, cabin=None, **kw):
        s = self.sched(intelligent=intel, **kw)
        self.ctl.config["schedules"] = [s]
        due = pc.occurrences(s, self.tz, T0, T0 + 86400)[0][0]
        self.now = due - 15
        self.car.report = self.now - 30
        if cabin is not None:
            self.cabin(cabin)
        await self.run_to(due + 120)
        return s

    # -- the canonical decision, with the cases the card's preview is checked against too
    def test_shared_decision_cases(self):
        import json
        cases = json.loads((Path(__file__).parent / "intelligent_cases.json").read_text(encoding="utf-8"))
        self.assertGreater(len(cases), 30)
        for case in cases:
            cfg = {k: case[k] for k in ("strategy", "heat_below", "cool_above", "target")}
            got = pc.decide_intelligent(cfg, case["cabin"], case["status"])
            self.assertEqual({k: got[k] for k in ("activate", "mode", "reason")}, case["expect"], case)

    def test_validation(self):
        v = pc.validate_intelligent
        self.assertEqual(v({}), pc.INTEL_DEFAULT)
        self.assertFalse(v({})["enabled"])
        for bad in ({"enabled": 1}, {"strategy": "warm"}, {"target": 17.5}, {"target": 32.5}, {"target": 22.25}, {"target": True},
                    {"target": float("nan")}, {"heat_below": 4.5}, {"cool_above": 40.5}, {"unknown": 1}, {"enabled": True, "heat_below": 26, "cool_above": 26},
                    {"enabled": True, "heat_below": 23}, {"enabled": True, "cool_above": 21},
                    {"enabled": True, "strategy": "heat", "heat_below": 23}, {"enabled": True, "strategy": "cool", "cool_above": 21}):
            with self.assertRaises(ValueError, msg=str(bad)):
                v(bad)
        self.assertEqual(v({"enabled": True, "strategy": "heat", "heat_below": 20, "target": 20})["target"], 20.0)
        # a disabled setting keeps its values and is only range-checked, so switching off never loses them
        kept = v({"enabled": False, "heat_below": 23, "cool_above": 21})
        self.assertEqual((kept["heat_below"], kept["cool_above"]), (23.0, 21.0))
        with self.assertRaises(ValueError):
            v("auto")

    def test_existing_schedules_stay_exactly_as_before(self):
        plain = self.sched()
        self.assertNotIn("intelligent", plain)
        self.assertEqual(self.sched(intelligent={"enabled": False})["intelligent"], pc.INTEL_DEFAULT)

    async def test_save_keeps_intelligent_when_a_page_without_it_saves(self):
        s = self.sched(intelligent=self.intel(strategy="heat"))
        await self.ctl.save({"schedules": [s]})
        page = {k: v for k, v in self.ctl.config["schedules"][0].items() if k != "intelligent"}
        saved = await self.ctl.save({"schedules": [{**page, "name": "x"}]})
        self.assertEqual(saved["config"]["schedules"][0]["intelligent"]["strategy"], "heat")

    def test_celsius_conversion(self):
        self.assertEqual(pc.to_celsius("21.5", "°C"), 21.5)
        self.assertAlmostEqual(pc.to_celsius("68", "°F"), 20.0)
        self.assertAlmostEqual(pc.to_celsius("293.15", "K"), 20.0)
        for bad in ("unknown", "nan", "inf", None, "x"):
            self.assertIsNone(pc.to_celsius(bad, "°C"))
        self.assertIsNone(pc.to_celsius("20", "bar"))

    # -- freshness
    async def test_a_recent_car_report_alone_does_not_make_an_old_cabin_value_current(self):
        """F-02 (2026-12-17 07:22): Deepal Alternative keeps a field's previous value in a report that does not carry it,
        so the car's report time moving says nothing about the cabin. The value itself must have been measured recently.
        (Replaces the earlier expectation that an unchanged value stays current while the car keeps reporting.)"""
        self.car.report = self.now - 60  # the car reported a minute ago
        self.cabin(12.0, changed=self.now - 5000)  # but the cabin value is from long before
        self.assertEqual(self.ctl.cabin()["status"], "stale")
        self.cabin(12.5, changed=self.now - 120)  # a cabin value that changed two minutes ago was measured then
        self.assertEqual((self.ctl.cabin()["status"], round(self.ctl.cabin()["age"])), ("ok", 120))

    async def test_old_report_is_stale_and_invalid_values_are_unavailable(self):
        self.cabin(12.0)
        self.car.report = self.now - pc.CABIN_MAX_AGE - 5
        self.assertEqual(self.ctl.cabin()["status"], "stale")
        for raw in ("unknown", "unavailable", "", "nan", "500"):
            self.car.report = self.now
            self.cabin(raw)
            self.assertEqual(self.ctl.cabin()["status"], "unavailable", raw)
        self.hass.states.get = lambda e: None
        self.assertEqual(self.ctl.cabin()["status"], "unavailable")

    async def test_fahrenheit_reading_is_converted(self):
        self.car.report = self.now
        self.cabin(50, "°F")
        self.assertEqual(self.ctl.cabin()["temperature"], 10.0)

    # -- the scheduler
    async def test_cold_cabin_activates_towards_the_cabin_target(self):
        await self.due_run(self.intel(target=23.0), 12.0)
        starts = [c for c in self.car.calls if c[0] == "set_temperature"]
        self.assertEqual([c[1]["temperature"] for c in starts], [23.0])
        entry = next(h for h in self.ctl.history if h["kind"] == "intelligent_activated")
        self.assertEqual((entry["mode"], entry["cabin"], entry["target"], entry["reason"]), ("heat", 12.0, 23.0, "heating_needed"))

    async def test_hot_cabin_activates_and_comfortable_cabin_skips_without_failure(self):
        await self.due_run(self.intel(), 31.0)
        self.assertEqual([c[0] for c in self.car.calls].count("set_temperature"), 1)
        self.assertEqual(next(h for h in self.ctl.history if h["kind"] == "intelligent_activated")["mode"], "cool")

    async def test_comfortable_cabin_skips_and_the_schedule_stays_on(self):
        s = await self.due_run(self.intel(), 22.0)
        self.assertEqual(self.car.calls, [])
        skipped = next(h for h in self.ctl.history if h["kind"] == "intelligent_skipped")
        self.assertEqual(skipped["reason"], "within_comfort_interval")
        self.assertNotIn("start_failed", self.kinds())
        self.assertNotIn("start_requested", self.kinds())
        self.assertTrue(self.ctl.config["schedules"][0]["enabled"])
        self.assertEqual(self.ctl.state["status"], "IDLE")
        self.assertEqual([m for m in self.sent if "missed" not in m["title"]], [])  # an expected skip sends no phone message
        self.assertIsNotNone(pc.next_run(s, self.tz, self.now))

    async def test_a_skipped_run_is_never_retried_or_started_later(self):
        await self.due_run(self.intel(), 22.0)
        self.cabin(5.0)  # the cabin gets cold afterwards
        await self.run_to(self.now + 600)
        self.assertEqual(self.car.calls, [])
        self.assertEqual(self.kinds().count("intelligent_skipped"), 1)

    async def test_a_strategy_skips_the_side_it_does_not_serve(self):
        for strategy, cabin, reason in (("heat", 27.0, "heating_not_needed"), ("cool", 5.0, "cooling_not_needed")):
            with self.subTest(strategy):
                self.ctl.history.clear()
                self.ctl.state["fired"] = {}
                await self.due_run(self.intel(strategy=strategy), cabin)
                self.assertEqual(self.car.calls, [])
                self.assertEqual(next(h for h in self.ctl.history if h["kind"] == "intelligent_skipped")["reason"], reason)

    async def test_boundary_values_skip(self):
        for value in (18.0, 26.0):
            self.ctl.history.clear()
            self.ctl.state["fired"] = {}
            await self.due_run(self.intel(), value)
            self.assertEqual(self.car.calls, [], value)

    async def test_missing_temperature_skips_after_one_bounded_refresh(self):
        await self.due_run(self.intel(), None)
        self.assertEqual(self.car.calls, [])
        entry = next(h for h in self.ctl.history if h["kind"] == "intelligent_skipped")
        self.assertEqual((entry["reason"], entry["cabin"]), ("temperature_unavailable", None))
        self.assertEqual(self.car.refreshes, 1)

    async def test_stale_temperature_is_refreshed_once_and_then_used_when_fresh(self):
        s = self.sched(intelligent=self.intel())
        self.ctl.config["schedules"] = [s]
        due = pc.occurrences(s, self.tz, T0, T0 + 86400)[0][0]
        self.now = due - 15
        self.car.report = self.now - 5000  # the car's last report is old: the reading is stale
        self.cabin(12.0, changed=self.now - 5000)
        original = self.ctl.call
        async def refresh(domain, service, data, context=None):
            result = await original(domain, service, data, context)
            if domain == "button" and not self.kinds().count("intelligent_activated"):
                self.cabin(11.0, changed=self.now + 3)  # the car's answer carries the cabin temperature
            return result
        self.ctl.call = refresh
        await self.run_to(due + 120)
        self.assertEqual(self.car.refreshes >= 1, True)
        self.assertEqual(self.kinds().count("intelligent_activated"), 1)

    async def test_a_reading_that_stays_stale_skips_with_a_reason(self):
        s = self.sched(intelligent=self.intel())
        self.ctl.config["schedules"] = [s]
        due = pc.occurrences(s, self.tz, T0, T0 + 86400)[0][0]
        self.now = due - 15
        self.car.report = self.now - 5000
        self.cabin(12.0)
        original = self.car.call

        async def silent(domain, service, data, context=None):
            if domain == "button":
                return  # the car never answers the refresh
            return await original(domain, service, data, context)
        self.ctl.call = silent
        await self.run_to(due + 200)
        self.assertEqual(self.car.calls, [])
        self.assertEqual(next(h for h in self.ctl.history if h["kind"] == "intelligent_skipped")["reason"], "temperature_stale")

    async def test_standard_schedule_and_disabled_intelligent_run_as_before(self):
        await self.due_run(self.intel(enabled=False, target=30.0), 22.0)
        starts = [c for c in self.car.calls if c[0] == "set_temperature"]
        self.assertEqual([c[1]["temperature"] for c in starts], [21.0])  # the schedule's own temperature, no decision
        self.assertNotIn("intelligent_skipped", self.kinds())
        self.assertNotIn("intelligent_activated", self.kinds())

    async def test_battery_protection_still_blocks_an_intelligent_activation(self):
        self.ctl.config["battery"].update(enabled=True, min_soc=30)
        self.car.soc = 25.0
        await self.due_run(self.intel(), 5.0)
        self.assertEqual(self.car.calls, [])
        self.assertNotIn("intelligent_activated", self.kinds())  # the protection answered first
        self.assertIn("schedule_skipped", self.kinds())

    async def test_one_time_ready_by_and_overlap(self):
        s = self.sched(intelligent=self.intel(), repeat="once", date="2026-11-16", mode="ready_by")
        other = self.sched(time="09:07", intelligent=self.intel())
        self.ctl.config["schedules"] = [s, other]
        due = pc.occurrences(s, self.tz, T0 - 3600, T0 + 86400)[0][0]
        self.now = due - 15
        self.car.report = self.now - 30
        self.cabin(10.0)
        await self.run_to(due + 200)
        self.assertEqual([c[0] for c in self.car.calls].count("set_temperature"), 1)  # overlap protection unchanged
        self.assertFalse(self.ctl.config["schedules"][0]["enabled"])  # a one-time run is consumed

    async def test_restart_does_not_evaluate_twice(self):
        s = await self.due_run(self.intel(), 22.0)
        fired = dict(self.ctl.state["fired"])
        self.ctl.state = {**self.ctl.blank_state(), "fired": fired}
        self.cabin(5.0)
        await self.ctl.tick()
        await self.settle()
        self.assertEqual(self.car.calls, [])
        self.assertEqual(self.kinds().count("intelligent_skipped"), 1)
        self.assertIsNotNone(s)

    async def test_manual_start_ignores_intelligent_conditions(self):
        self.ctl.config["schedules"] = [self.sched(intelligent=self.intel())]
        self.cabin(22.0)
        result = await self.ctl.request_start(24.0, 5)
        await self.settle()
        self.assertTrue(result["accepted"])
        self.assertNotIn("intelligent_skipped", self.kinds())

    def test_system_temperature_conversion(self):
        self.assertEqual(pc.system_temperature(22.0, "°C"), 22.0)
        self.assertEqual(pc.system_temperature(22.0, "°F"), 71.6)
        self.assertEqual(pc.system_temperature(18.0, "°F"), 64.4)
        self.assertEqual(pc.system_temperature(32.0, "°F"), 89.6)
        self.assertEqual(pc.system_temperature(21.5, None), 21.5)

    async def test_fahrenheit_installation_sends_the_same_physical_target(self):
        """HA converts the service value from its system unit, so a Fahrenheit system must receive 71.6 for 22 degrees C
        (manual and intelligent starts share this one path)."""
        self.hass.config.units = SimpleNamespace(temperature_unit="°F")
        await self.ctl.request_start(22.0, 5)
        await self.settle()
        self.assertEqual([c[1]["temperature"] for c in self.car.calls if c[0] == "set_temperature"], [71.6])
        self.assertEqual(self.ctl.state["temperature"], 22.0)  # the stored and shown target stays degrees C

    async def test_the_climate_line_is_celsius_whatever_the_home_shows(self):
        """The page writes both readings with one unit: a Fahrenheit sensor and a Fahrenheit climate entity are converted first."""
        def reading(value, unit):
            return SimpleNamespace(state=value, attributes={"unit_of_measurement": unit})
        original = self.ctl.get
        main = self.ctl.get("climate.cabin_climate")
        for home, sensor, target in (("°F", reading("68", "°F"), 71.6), ("°F", reading("20", "°C"), 71.6), ("°C", reading("20", "°C"), 22)):
            with self.subTest(home=home, sensor=sensor.attributes):
                self.hass.config.units = SimpleNamespace(temperature_unit=home)
                shown = SimpleNamespace(state="auto", attributes={**(main.attributes or {}), "temperature": target})
                self.ctl.get = lambda key: sensor if key == "sensor.inside_temperature" else shown if key == "climate.cabin_climate" else original(key)
                view = self.ctl.climate()
                self.assertEqual((view["current"], view["target"]), (20.0, 22.0))
        sensor = reading("unavailable", "°F")
        self.assertIsNone(self.ctl.climate()["current"], "a missing reading stays missing")

    async def test_celsius_installation_sends_the_target_unchanged(self):
        self.hass.config.units = SimpleNamespace(temperature_unit="°C")
        await self.ctl.request_start(22.5, 5)
        await self.settle()
        self.assertEqual([c[1]["temperature"] for c in self.car.calls if c[0] == "set_temperature"], [22.5])

    async def test_snapshot_reports_the_cabin_reading_and_limits(self):
        self.car.report = self.now
        self.cabin(19.5)
        snap = self.ctl.snapshot()
        self.assertEqual((snap["cabin"]["temperature"], snap["cabin"]["status"]), (19.5, "ok"))
        self.assertEqual(snap["intelligent_limits"]["target"], [18.0, 32.0])


class MeasurementFreshness(Base):
    """F-02: the decision uses a value the car measured recently, not one carried forward into a newer report."""

    tz = IntelligentTests.tz
    sched, intel, cabin = IntelligentTests.sched, IntelligentTests.intel, IntelligentTests.cabin

    def staged_cabin(self, old, new, delay, old_changed):
        """The cabin sensor reads `old` until `delay` seconds after the refresh press, then `new` (None: never changes)."""
        press = {}
        original_call, original_get = self.ctl.call, self.hass.states.get
        async def call(domain, service, data, context=None):
            if domain == "button":
                press.setdefault("at", self.now)
            return await original_call(domain, service, data, context)
        def get(entity):
            if entity != "sensor.s05_inside_temperature":
                return original_get(entity)
            at = press.get("at")
            if new is not None and at is not None and self.now >= at + delay:
                return st(str(new), {"unit_of_measurement": "°C"}, at + delay)
            return st(str(old), {"unit_of_measurement": "°C"}, old_changed)
        self.ctl.call, self.hass.states.get = call, get
        return press

    async def due(self, intel):
        s = self.sched(intelligent=intel)
        self.ctl.config["schedules"] = [s]
        due = pc.occurrences(s, self.tz, T0, T0 + 86400)[0][0]
        self.now = due - 15
        return due

    def presses_before(self, kind):
        """Refresh presses made before the first log entry of `kind` (START's own refresh and the one after an action are
        existing behaviour and come later)."""
        seen, original = {}, self.ctl.log
        def log(entry_kind, **details):
            if entry_kind == kind:
                seen.setdefault("presses", getattr(self.car, "refreshes", 0))
            return original(entry_kind, **details)
        self.ctl.log = log
        return seen

    def entry(self):
        return next(h for h in self.ctl.history if h["kind"] in ("intelligent_activated", "intelligent_skipped"))

    async def test_replay_17_december_report_before_the_cabin_value(self):
        """07:22:11 the car's report time moved (a report without the cabin); 12.5 °C was from the night; the measured
        8.0 °C arrived 5 s later. With a 10 °C heating threshold the night value would skip, the measured one heats."""
        due = await self.due(self.intel(heat_below=10.0))
        self.car.report = self.now - 9 * 3600  # 2026-12-16 22:09Z: the car's last report before the run
        self.staged_cabin(12.5, 8.0, 5, old_changed=self.now - 9 * 3600)
        seen = self.presses_before("intelligent_activated")
        await self.run_to(due + 120)
        entry = self.entry()
        self.assertEqual((entry["kind"], entry["cabin"], entry["cabin_status"], entry["refreshed"]), ("intelligent_activated", 8.0, "ok", True))
        self.assertLessEqual(entry["cabin_age"], 5)
        self.assertEqual(seen["presses"], 1, "one refresh before the decision, no extra polling")

    async def test_a_first_report_without_the_cabin_temperature_does_not_decide(self):
        """The car answers the refresh with a report that omits vehicleTemperature (its report time advances and Deepal
        Alternative writes the cached 12.0 again, so last_reported moves); the report carrying the cabin follows 8 s later
        with 20.0. The decision waits for it: the old value (heating below 18) is never used, the new one is in comfort.
        (Owner decision 2026-12-18 replaces the earlier expectation that an unchanged value after a refresh skips.)"""
        due = await self.due(self.intel())
        self.car.report = self.now - 5000
        self.staged_cabin(12.0, 20.0, 8, old_changed=self.now - 5000)
        seen = self.presses_before("intelligent_skipped")
        await self.run_to(due + 120)
        entry = self.entry()
        self.assertEqual((entry["kind"], entry["reason"], entry["cabin"], entry["cabin_status"], entry["refreshed"]),
                         ("intelligent_skipped", "within_comfort_interval", 20.0, "ok", True))
        self.assertEqual(seen["presses"], 1, "one refresh before the decision")
        self.assertEqual(self.car.calls, [], "the omitted-field value never started heating")

    async def test_a_reload_then_a_refresh_does_not_make_the_restored_value_new(self):
        """A reload restores the cached cabin value (new last_changed, same value); a refresh then advances the car's report
        time without carrying the cabin. The restored value must stay stale."""
        self.car.report = self.now - 5000
        self.cabin(12.0, changed=self.now - 5000)
        self.assertEqual(self.ctl.cabin()["status"], "stale")  # observed before the reload
        self.cabin(12.0, changed=self.now)                      # the reload writes it again
        self.car.report = self.now                               # a later report without the cabin
        self.assertEqual(self.ctl.cabin()["status"], "stale")
        self.cabin(11.5, changed=self.now + 5)                   # a real new measurement
        self.now += 6
        self.assertEqual(self.ctl.cabin()["status"], "ok")

    async def test_the_wait_never_exceeds_the_existing_bound(self):
        due = await self.due(self.intel())
        self.car.report = self.now - 5000
        self.staged_cabin(12.0, None, 0, old_changed=self.now - 5000)
        start = {}
        original = self.ctl._refresh
        async def timed(gen, wait_for=()):
            start["t"] = self.now
            result = await original(gen, wait_for)
            start.setdefault("waited", self.now - start["t"])
            return result
        self.ctl._refresh = timed
        await self.run_to(due + 120)
        self.assertLessEqual(start["waited"], pc.REFRESH_WAIT + pc.POLL)

    async def test_a_value_restored_by_a_reload_is_not_a_new_measurement(self):
        """A reload writes the cached value again: last_changed is new, the car's report time is the old one."""
        self.car.report = self.now - 5000
        self.cabin(12.0, changed=self.now)
        self.assertEqual(self.ctl.cabin()["status"], "stale")

    async def test_no_answer_to_the_refresh_skips_and_never_runs_later(self):
        due = await self.due(self.intel())
        self.car.report = self.now - 5000
        self.cabin(12.0, changed=self.now - 5000)
        original = self.ctl.call
        async def silent(domain, service, data, context=None):
            if domain == "button":
                return  # the car never answers
            return await original(domain, service, data, context)
        self.ctl.call = silent
        await self.run_to(due + 900)
        self.assertEqual((self.entry()["kind"], self.entry()["reason"]), ("intelligent_skipped", "temperature_stale"))
        self.assertEqual(self.car.calls, [])

    async def test_cabin_unavailable_after_the_refresh_skips(self):
        due = await self.due(self.intel())
        self.car.report = self.now - 5000
        self.cabin(None)
        await self.run_to(due + 120)
        self.assertEqual(self.entry()["reason"], "temperature_unavailable")
        self.assertEqual(self.car.calls, [])

    async def test_exact_thresholds_with_a_fresh_value(self):
        for value, kind in ((18.0, "intelligent_skipped"), (17.9, "intelligent_activated"), (26.0, "intelligent_skipped"), (26.1, "intelligent_activated")):
            self.ctl.history.clear()
            self.ctl.state["fired"] = {}
            self.car.calls.clear()
            due = await self.due(self.intel())
            self.car.report = self.now - 30
            self.cabin(value, changed=self.now - 60)
            await self.run_to(due + 120)
            self.assertEqual(self.entry()["kind"], kind, value)
            await self.ctl.request_stop() if self.ctl.state.get("status") in ("ACTIVE", "STARTING") else None
            await self.settle()
            self.ctl.state.update(status="IDLE", owner=None, session_start=None)

    async def test_fahrenheit_value_measured_recently(self):
        self.car.report = self.now - 30
        self.cabin(50, "°F", changed=self.now - 60)
        self.assertEqual((self.ctl.cabin()["temperature"], self.ctl.cabin()["status"]), (10.0, "ok"))

    # -- battery protection (START gate)
    async def battery_gate(self, soc, soc_changed):
        self.ctl.config["battery"].update(enabled=True, min_soc=20)
        self.car.report = self.now - 60
        self.car.soc = soc
        self.car.soc_changed = soc_changed

    async def test_a_soc_unchanged_after_a_complete_refresh_is_accepted(self):
        """Owner decision 2026-12-18: 85 % before and 85 % after a complete refresh (newer car report + settling time) is a
        valid measurement, so START proceeds. Before the refresh the old unchanged SOC is not verified; the automatic
        stop keeps the report time, so its protection is not weakened."""
        await self.battery_gate(85.0, self.now - 4 * 3600)
        self.assertFalse(self.ctl.battery()["measured_fresh"])
        self.assertTrue(self.ctl.battery()["fresh"], "the report time alone still counts for the automatic stop")
        press = {}
        original = self.ctl.call
        async def timed(domain, service, data, context=None):
            if domain == "button":
                press.setdefault("at", self.now)
            return await original(domain, service, data, context)
        self.ctl.call = timed
        self.assertTrue((await self.ctl.request_start(22, 15))["accepted"])
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        self.assertNotIn("start_blocked", self.kinds())
        self.assertEqual(self.kinds().count("refreshed"), 1, "the one existing START refresh, no extra polling")
        self.assertGreaterEqual(self.car.calls and self.ctl.state["last_command"] - press["at"], pc.REFRESH_SETTLE,
                                "the unchanged SOC was accepted only after the settling time")

    async def test_after_a_home_assistant_restart_restored_values_are_not_measurements(self):
        """A restart writes every entity again (new last_changed) with the restored car report time; nothing was measured."""
        fresh = pc.Preconditioning(self.ctl.runtime, clock=lambda: self.now, sleep=self.ctl.sleep, call=self.car.call, notifier=self.ctl.notifier)
        fresh.config = self.ctl.config
        self.car.report = self.now - 5000                       # restored report time
        self.cabin(12.0, changed=self.now)                       # restored cabin, new last_changed
        self.car.soc, self.car.soc_changed = 60.0, self.now      # restored SOC, new last_changed
        fresh.config["battery"].update(enabled=True, min_soc=20)
        self.assertEqual(fresh.cabin()["status"], "stale")
        self.assertFalse(fresh.battery()["measured_fresh"])

    async def test_a_stable_soc_below_the_threshold_after_a_complete_refresh_blocks_as_low(self):
        await self.battery_gate(15.0, self.now - 4 * 3600)
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["battery_block"]["reason"], "battery_low", "verified by the refresh, and below the threshold")
        self.assertEqual(self.car.calls, [])

    async def test_the_automatic_stop_still_acts_on_a_flat_low_soc(self):
        """Pre-start eligibility and the automatic stop are separate: during a session the stop keeps the report time, so
        a low SOC the car keeps reporting without change still stops the climate."""
        await self.battery_gate(60.0, self.now - 60)
        self.assertTrue((await self.ctl.request_start(22, 15))["accepted"])
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        self.car.soc = 19.0
        self.car.soc_changed = self.now - 4 * 3600  # reads as unchanged for hours, while the car keeps reporting
        self.car.report = self.now
        await self.run_to(self.now + 30)
        self.assertIn("battery_stop", self.kinds())

    async def test_a_soc_that_changes_after_the_refresh_starts(self):
        await self.battery_gate(60.0, self.now - 4 * 3600)
        original = self.car.call
        async def refresh_then_new(domain, service, data, context=None):
            result = await original(domain, service, data, context)
            if domain == "button":
                self.car.soc = 59.0  # the car's answer carries the SOC
            return result
        self.ctl.call = refresh_then_new
        self.assertTrue((await self.ctl.request_start(22, 15))["accepted"])
        await self.settle()
        self.assertEqual(self.ctl.state["status"], "ACTIVE")
        self.assertEqual(self.kinds().count("refreshed"), 1, "the one existing START refresh, no extra polling")

    async def test_a_stale_soc_the_car_does_not_confirm_blocks(self):
        await self.battery_gate(60.0, self.now - 4 * 3600)
        original = self.car.call
        async def no_refresh(domain, service, data, context=None):
            if domain == "button":
                return
            return await original(domain, service, data, context)
        self.ctl.call = no_refresh
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["battery_block"]["reason"], "battery_stale")
        self.assertEqual(self.car.calls, [])

    async def test_a_soc_measured_after_the_refresh_is_the_one_that_decides(self):
        await self.battery_gate(60.0, self.now - 4 * 3600)
        original = self.car.call
        async def refresh_then_low(domain, service, data, context=None):
            result = await original(domain, service, data, context)
            if domain == "button":
                self.car.soc = 15.0  # the measured SOC is lower than the old one: written right after the report
            return result
        self.ctl.call = refresh_then_low
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["battery_block"]["reason"], "battery_low")
        self.assertEqual(self.car.calls, [])

    async def test_cabin_and_soc_are_both_checked_within_the_deadline(self):
        self.ctl.config["battery"].update(enabled=True, min_soc=20)
        self.car.soc, self.car.soc_changed = 60.0, self.now - 4 * 3600
        due = await self.due(self.intel(heat_below=10.0))
        self.car.report = self.now - 9 * 3600
        self.staged_cabin(12.5, 8.0, 5, old_changed=self.now - 9 * 3600)
        original = self.ctl.call
        async def soc_with_start_refresh(domain, service, data, context=None):
            result = await original(domain, service, data, context)
            if domain == "button" and self.ctl.state.get("status") == "STARTING":
                self.car.soc = 58.0  # the START refresh carries a new SOC
            return result
        self.ctl.call = soc_with_start_refresh
        await self.run_to(due + 180)
        self.assertEqual(self.entry()["cabin"], 8.0)
        self.assertEqual([c[0] for c in self.car.calls].count("set_temperature"), 1, "cabin and SOC each measured after their refresh: starts")

    async def test_cabin_measured_and_an_unchanged_soc_verified_by_the_start_refresh(self):
        """Each needed value is checked on its own: the cabin by the Intelligent refresh (8.0 arrives 5 s late), the
        unchanged SOC by START's existing refresh and its settling time."""
        self.ctl.config["battery"].update(enabled=True, min_soc=20)
        self.car.soc, self.car.soc_changed = 60.0, self.now - 4 * 3600
        due = await self.due(self.intel(heat_below=10.0))
        self.car.report = self.now - 9 * 3600
        self.staged_cabin(12.5, 8.0, 5, old_changed=self.now - 9 * 3600)
        await self.run_to(due + 180)
        self.assertEqual(self.entry()["cabin"], 8.0)
        self.assertNotIn("start_blocked", self.kinds())
        self.assertEqual([c[0] for c in self.car.calls].count("set_temperature"), 1)

    async def test_a_soc_that_never_becomes_available_still_blocks(self):
        await self.battery_gate(None, None)
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["battery_block"]["reason"], "battery_unavailable")
        self.assertEqual(self.car.calls, [])

    # -- owner decision 2026-12-18: a complete refresh verifies an unchanged value
    def decision_time(self):
        seen, original = {}, self.ctl.log
        def log(kind, **details):
            if kind in ("intelligent_activated", "intelligent_skipped"):
                seen.setdefault("at", self.now)
            return original(kind, **details)
        self.ctl.log = log
        return seen

    async def test_complete_refresh_with_an_unchanged_cabin_is_accepted(self):
        """12 °C before and 12 °C after: the newer car report plus the settling time make it a measurement; heating runs."""
        due = await self.due(self.intel())
        self.car.report = self.now - 5000
        press = self.staged_cabin(12.0, None, 0, old_changed=self.now - 5000)
        seen, when = self.presses_before("intelligent_activated"), self.decision_time()
        await self.run_to(due + 120)
        entry = self.entry()
        self.assertEqual((entry["kind"], entry["cabin"], entry["cabin_status"], entry["mode"], entry["refreshed"]),
                         ("intelligent_activated", 12.0, "ok", "heat", True))
        self.assertEqual(seen["presses"], 1)
        self.assertGreaterEqual(when["at"] - press["at"], pc.REFRESH_SETTLE, "not decided on the first newer report")
        self.assertLessEqual(when["at"] - press["at"], pc.REFRESH_WAIT)

    async def test_complete_refresh_with_a_changed_cabin_decides_at_once(self):
        due = await self.due(self.intel())
        self.car.report = self.now - 5000
        press = self.staged_cabin(12.0, 8.0, 0, old_changed=self.now - 5000)
        when = self.decision_time()
        await self.run_to(due + 120)
        self.assertEqual((self.entry()["kind"], self.entry()["cabin"]), ("intelligent_activated", 8.0))
        self.assertLess(when["at"] - press["at"], pc.REFRESH_SETTLE, "a change is its own proof: no settling wait")

    async def test_an_unrelated_partial_report_before_the_refresh_confirms_nothing(self):
        """A live report a minute ago (without the cabin) made the car's report time recent; the cabin value is from hours
        ago. That report confirms nothing: Companion refreshes once, and with no newer report the run skips."""
        due = await self.due(self.intel())
        self.car.report = self.now - 60
        self.cabin(12.0, changed=self.now - 5000)
        original = self.ctl.call
        async def silent(domain, service, data, context=None):
            if domain == "button":
                self.car.refreshes = getattr(self.car, "refreshes", 0) + 1
                return  # pressed, but no newer report arrives
            return await original(domain, service, data, context)
        self.ctl.call = silent
        await self.run_to(due + 900)
        self.assertEqual((self.entry()["kind"], self.entry()["reason"]), ("intelligent_skipped", "temperature_stale"))
        self.assertEqual(self.car.refreshes, 1)
        self.assertEqual(self.car.calls, [], "no execution after the skip, not even later")

    async def test_a_newer_report_too_late_to_settle_skips(self):
        """The car's newer report arrives 40 s after the press: the settling time cannot end inside the 45 s bound, so an
        unchanged cabin stays unverified and the run skips (and never runs later)."""
        due = await self.due(self.intel())
        self.car.report = self.now - 5000
        self.cabin(12.0, changed=self.now - 5000)
        press, original = {}, self.ctl.call
        async def late(domain, service, data, context=None):
            if domain == "button":
                press.setdefault("at", self.now)
                return
            return await original(domain, service, data, context)
        self.ctl.call = late
        real_get = self.hass.states.get
        def get(entity):
            if entity == "sensor.s05_last_updated" and press and self.now >= press["at"] + 40:
                return st(datetime.fromtimestamp(press["at"] + 40, timezone.utc).isoformat())
            return real_get(entity)
        self.hass.states.get = get
        await self.run_to(due + 900)
        self.assertEqual((self.entry()["kind"], self.entry()["reason"]), ("intelligent_skipped", "temperature_stale"))
        self.assertEqual(self.car.calls, [])

    async def test_a_soc_written_after_a_report_without_it_decides(self):
        """START's refresh: the first newer report omits the SOC (the old 60 % is carried forward), the report with 15 %
        follows 8 s later. The gate uses 15 %, never the carried 60 %."""
        await self.battery_gate(60.0, self.now - 4 * 3600)
        press, real_get = {}, self.hass.states.get
        original = self.ctl.call
        async def timed(domain, service, data, context=None):
            if domain == "button":
                press.setdefault("at", self.now)
            return await original(domain, service, data, context)
        self.ctl.call = timed
        def get(entity):
            if entity == "sensor.s05_battery_level" and press and self.now >= press["at"] + 8:
                return st("15.0", changed=press["at"] + 8)
            return real_get(entity)
        self.hass.states.get = get
        await self.ctl.request_start(22, 15)
        await self.settle()
        self.assertEqual(self.ctl.state["battery_block"]["reason"], "battery_low")
        self.assertEqual(self.car.calls, [])

    async def test_a_verified_value_needs_no_second_refresh_within_30_minutes(self):
        self.car.report = self.now - 5000
        self.staged_cabin(12.0, None, 0, old_changed=self.now - 5000)
        await self.ctl._refresh(self.ctl.gen, wait_for=("sensor.inside_temperature",))
        self.assertEqual(self.car.refreshes, 1)
        self.assertEqual(self.ctl.cabin()["status"], "ok")
        self.now += 20 * 60
        self.assertEqual(self.ctl.cabin()["status"], "ok", "still within 30 minutes: no refresh is needed")
        self.now += 11 * 60
        self.assertEqual(self.ctl.cabin()["status"], "stale", "older than 30 minutes")

    async def test_a_restored_value_stays_unverified_until_a_complete_refresh(self):
        """After a reload restores 12.0 (new last_changed, old report), neither the restore nor a later report makes it
        new; only Companion's own complete refresh does."""
        self.car.report = self.now - 5000
        self.cabin(12.0, changed=self.now - 5000)
        self.assertEqual(self.ctl.cabin()["status"], "stale")
        self.cabin(12.0, changed=self.now)  # reload restore
        self.car.report = self.now
        self.assertEqual(self.ctl.cabin()["status"], "stale")
        self.now += 60  # a minute later Companion refreshes: the answer is a newer report than the one after the reload
        await self.ctl._refresh(self.ctl.gen, wait_for=("sensor.inside_temperature",))
        self.assertEqual(self.ctl.cabin()["status"], "ok")

    async def test_verification_stays_with_its_own_vehicle(self):
        """Each vehicle has its own controller: a refresh verified on one never makes another vehicle's value current."""
        other = pc.Preconditioning(self.ctl.runtime, clock=lambda: self.now, sleep=self.ctl.sleep, call=self.car.call, notifier=self.ctl.notifier)
        other.config = self.ctl.config
        self.car.report = self.now - 5000
        self.staged_cabin(12.0, None, 0, old_changed=self.now - 5000)
        await self.ctl._refresh(self.ctl.gen, wait_for=("sensor.inside_temperature",))
        self.assertEqual(self.ctl.cabin()["status"], "ok")
        self.assertEqual(other.cabin()["status"], "stale")

    async def test_an_unavailable_cabin_after_a_complete_refresh_is_not_verified(self):
        due = await self.due(self.intel())
        self.car.report = self.now - 5000
        self.cabin("unknown")
        await self.run_to(due + 120)
        self.assertEqual((self.entry()["kind"], self.entry()["reason"]), ("intelligent_skipped", "temperature_unavailable"))
        self.assertEqual(self.car.calls, [])

"""Departure, one time, through the WebSocket operations and the real archive. The car and the phones are simulated."""
import asyncio
import importlib
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import test_departure as base  # the simulated car, cabin, clock and phones
import test_api as harness

api, Database, Connection = harness.api, harness.Database, harness.Connection
at, clock, NIGHT = base.at, base.clock, base.NIGHT


class Saved:
    """The saved values as text, read from the archive file itself."""

    def __init__(self, test):
        self.t = test

    def __getitem__(self, key):
        return json.dumps(self.t.db.get("v1", key))


class Backend(base.Base):
    async def asyncSetUp(self):
        await super().asyncSetUp()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = str(Path(tmp.name) / "archive.sqlite")
        self.db = Database(self.path)
        self.db.initialize()
        self.db.ensure_vehicle("v1", "Car", {"prefix": "s05", "battery_entity": "sensor.s05_battery_level", "entities": {}})
        self.store, self.changes = Saved(self), []

        async def db(method, *args):
            return getattr(self.db, method)(*args)

        async def read(load):
            return self.db.read_snapshot(load)
        self.runtime.hub = SimpleNamespace(db=db, read_db=read, read_history=read, vehicles={"v1": self.runtime}, setting_keys=set(), changed=self.changes.append)
        self.runtime.entry = SimpleNamespace(data={"battery_entity": "sensor.s05_battery_level"}, options={}, unique_id="v1")
        self.hass.data = {"deepal_companion": self.runtime.hub}
        self.hass.async_add_executor_job = lambda fn, *args: asyncio.get_running_loop().run_in_executor(None, fn, *args)
        # imported here, not at the top: the module keeps the storage double that is installed when it is first imported
        started = patch.object(importlib.import_module("companion_api_test.plan_health"), "plan_info", self.world.info)
        started.start()
        self.addCleanup(started.stop)
        await self.restart()

    async def call(self, op, data=None, allowed=None):
        connection = Connection(admin=False)
        if allowed is not None:
            connection.user.permissions.check_entity = lambda entity, rule: rule == "read" or allowed(entity)
        await api.request(self.hass, connection, {"id": 1, "op": op, "vehicle_id": "v1", "data": data or {}})
        return connection

    async def result(self, op, data=None, allowed=None):
        answer = await self.call(op, data, allowed)
        self.assertFalse(answer.errors, answer.errors)
        json.dumps(answer.results[0], allow_nan=False)
        return answer.results[0]

    def charge(self, start, minutes_a_point, low=50, high=90):
        rows = [(start + 30 + (level - low) * minutes_a_point * 60, level) for level in range(low, high + 1)]
        end = rows[-1][0] + 30
        self.db.save_session("v1", {"id": str(int(start)), "s": int(start * 1000), "e": int(end * 1000), "from": low, "to": high, "kwh": 24, "capacity": 60,
                                    "live": False, "dc": False, "gap": False, "active_ms": int((end - start) * 1000),
                                    "curve_entities": {"battery": "sensor.s05_battery_level"}})
        with self.db.connect() as db:
            db.executemany("INSERT OR REPLACE INTO readings VALUES('v1','sensor.s05_battery_level',?,?,'%')", [(t, str(level)) for t, level in rows])


class OperationTests(Backend):
    async def test_from_preview_to_the_normal_plan_as_a_user_who_is_no_administrator(self):
        self.charge(self.now - 3 * 86400, 10)
        wanted = {"time": "07:30", "charge": {"on": True, "target": 90}, "cabin": {"on": True, "temperature": 21}, "seat": {"on": False}}
        view = await self.result("departure_preview", wanted)
        self.assertEqual((view["ok"], view["charge"]["estimate"]["basis"], view["charge"]["estimate"]["minutes"], clock(view["charge"]["ready"])),
                         (True, "history", 330, "17 04:30"), "from the readings of the archive")
        self.assertEqual((self.world.calls, self.db.get("v1", "departure_state")), ([], None))
        answer = await self.result("departure_prepare", {**wanted, "revision": view["revision"], "departure": view["departure"]})
        self.assertEqual((answer["accepted"], answer["revision"], answer["charge"]["plan_status"]), (True, 1, "planned"))
        await self.settle()
        self.assertEqual((self.world.sent(), self.world.saved[0]["charge"]["plan_status"]), ([self.TEMP], "sending"))
        await self.pass_by(60)
        got = await self.result("departure_get")
        self.assertEqual((got["status"], got["restore"]["plan"], got["live"]["holds"]), ("plan_confirmed", NIGHT, "temporary"))
        cancelled = await self.result("departure_cancel", {"revision": got["revision"]})
        self.assertEqual((cancelled["accepted"], cancelled["status"]), (True, "cancelled"))
        await self.settle()
        await self.pass_by(60)
        self.assertEqual((self.world.plan, (await self.result("departure_get"))["restore"]["status"]), (NIGHT, "done"))
        self.assertEqual(self.changes, ["v1", "v1"], "the other open pages are told about Prepare and Cancel")

    async def test_errors_have_the_codes_of_the_other_operations(self):
        data = {"time": "07:30", "revision": 0}
        plan = set(base.PLAN_IDS.values())
        for wanted, allowed, code in (({**data}, lambda entity: entity not in plan, "unauthorized"), ({**data}, lambda entity: not entity.startswith("climate."), "unauthorized"),
                                      ({**data, "time": "25:00"}, None, "invalid_format"), ({"time": "07:30"}, None, "invalid_format"),
                                      ({**data, "charge": {"target": "much"}}, None, "invalid_format")):
            answer = await self.call("departure_prepare", wanted, allowed)
            self.assertEqual(([row[0] for row in answer.errors], answer.results), ([code], []), wanted)
        self.assertEqual([row[0] for row in (await self.call("departure_everything")).errors], ["invalid_format"])
        self.runtime.departure = None
        self.assertEqual([row[0] for row in (await self.call("departure_get")).errors], ["invalid_format"])
        self.assertEqual((self.world.calls, self.car.calls, self.tasks), ([], [], []))

    async def test_a_plan_saved_with_plan_set_is_the_persons_and_stays(self):
        await self.result("departure_prepare", {"time": "07:30", "revision": 0, "cabin": {"on": False}})
        await self.settle()
        await self.pass_by(60)
        self.assertEqual(await self.result("plan_set", {"start_time": "21:00", "end_time": "05:00", "enabled": True}), {"ok": True})
        got = await self.result("departure_get")
        self.assertEqual((got["charge"]["plan_status"], got["restore"]["status"], got["restore"]["reason"]), ("yours", "skipped", "changed_by_person"))
        await self.go("2026-11-17 09:00", 60)
        self.assertEqual((self.world.plan["start"], len(self.world.calls)), ("21:00", 2))

    async def test_plan_set_works_as_before_without_a_departure(self):
        plan = {"start_time": "21:00", "end_time": "05:00", "enabled": True}
        self.assertEqual(await self.result("plan_set", plan), {"ok": True})
        self.assertIsNone(self.db.get("v1", "departure_state"), "nothing to save")
        self.runtime.departure = None
        self.assertEqual(await self.result("plan_set", plan), {"ok": True})
        self.assertEqual(self.world.calls, [("deepal", "set_charge_schedule", plan)] * 2)
        refused = await self.call("plan_set", plan, lambda entity: False)
        self.assertEqual([row[0] for row in refused.errors], ["unauthorized"])


class ArchiveTests(Backend):
    async def test_the_departure_survives_in_the_archive_and_touches_no_other_setting(self):
        self.charge(self.now - 3 * 86400, 10)
        self.db.put("v1", "costs", {"profiles": [{"id": "home"}]})
        self.db.put("v1", "precondition_config", {"default_temperature": 23})
        await self.result("departure_prepare", {"time": "07:30", "revision": 0, "cabin": {"on": False}})
        await self.settle()
        self.db = Database(self.path)  # Home Assistant starts again on the same file
        self.db.initialize()
        await self.restart()
        self.assertEqual((self.dep.state["version"], self.dep.state["charge"]["plan_status"], self.dep.state["restore"]["plan"]), (1, "sent", NIGHT))
        await self.go("2026-11-17 07:40", 60)
        self.assertEqual((self.world.sent(), self.world.plan), ([self.TEMP, self.BACK], NIGHT))
        self.assertEqual(self.db.get("v1", "costs"), {"profiles": [{"id": "home"}]})
        self.assertEqual(self.db.get("v1", "precondition_config"), {"default_temperature": 23})

    async def test_an_archive_from_before_this_feature(self):
        got = await self.result("departure_get")
        self.assertEqual((got["revision"], got["status"], got["active"], got["restore"]["status"], got["problem"]), (0, "none", False, "none", None))
        self.assertIsNone(self.db.get("v1", "departure_state"))


if __name__ == "__main__":
    unittest.main()

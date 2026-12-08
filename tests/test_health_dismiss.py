"""Health alerts about a past event can be dismissed; a new event shows again; the dismissal survives a restart."""
import importlib.util
from pathlib import Path
import sys
import tempfile
import types
import unittest

from test_archive import Database

spec = importlib.util.spec_from_file_location("health_dismiss_test", Path(__file__).resolve().parents[1] / "custom_components/deepal_companion/health.py")
health = importlib.util.module_from_spec(spec)
spec.loader.exec_module(health)


def precondition(status, error, at):
    return types.SimpleNamespace(state={"status": status, "last_error": error,
                                        "last_failure": {"time": at, "kind": "stop", "error": error} if at else None})


class Fingerprint(unittest.TestCase):
    def test_past_events_carry_a_dismiss_key_and_live_problems_do_not(self):
        row = health.precondition_checks(precondition("UNKNOWN", "Climate OFF could not be confirmed", 100))[0]
        self.assertTrue(row["dismiss_key"])
        self.assertNotIn("dismiss_key", health.precondition_checks(precondition("IDLE", None, None))[0])
        self.assertNotIn("dismiss_key", health.pricing_checks({"profiles": [{"id": "p", "price": None}]})[0])

    def test_a_new_failure_has_a_new_fingerprint(self):
        first = health.precondition_checks(precondition("UNKNOWN", "no answer", 100))[0]["dismiss_key"]
        self.assertNotEqual(first, health.precondition_checks(precondition("UNKNOWN", "no answer", 200))[0]["dismiss_key"])
        self.assertNotEqual(first, health.precondition_checks(precondition("FAILED", "no answer", 100))[0]["dismiss_key"])
        self.assertNotEqual(first, health.precondition_checks(precondition("UNKNOWN", "other", 100))[0]["dismiss_key"])

    def test_unknown_without_a_new_failure_time_still_has_its_own_fingerprint(self):
        """A restart or the 15-minute limit sets UNKNOWN but keeps the old last_failure: the operation tells them apart."""
        def state(status, error, **extra):
            return types.SimpleNamespace(state={"status": status, "last_error": error, "last_failure": {"time": 100, "kind": "start", "error": "old"},
                                                **extra})
        restart = "Interrupted by a restart; checking the vehicle"
        first = health.precondition_checks(state("UNKNOWN", restart, op_id="a", last_command=500))[0]["dismiss_key"]
        again = health.precondition_checks(state("UNKNOWN", restart, op_id="a", last_command=500))[0]["dismiss_key"]
        second = health.precondition_checks(state("UNKNOWN", restart, op_id="b", last_command=900))[0]["dismiss_key"]
        self.assertEqual(first, again, "the same event keeps its fingerprint")
        self.assertNotEqual(first, second)
        limit = "Climate state cannot be confirmed after the 15-minute limit"
        one = health.precondition_checks(state("UNKNOWN", limit, op_id="a", last_command=500, session_id="s1"))[0]["dismiss_key"]
        two = health.precondition_checks(state("UNKNOWN", limit, op_id="c", last_command=2000, session_id="s2"))[0]["dismiss_key"]
        self.assertNotEqual(one, two)

    def test_undelivered_notification_is_dismissable(self):
        engine = types.SimpleNamespace(config={"enabled": True, "rules": [{"enabled": True, "devices": ["a"]}]},
                                       history=[{"status": "error", "time": 5, "id": "h1"}])
        rows = {r["id"]: r for r in health.notification_checks(engine, [{"svc": "a"}])}
        self.assertEqual(rows["delivery"]["dismiss_key"], "5|h1")
        self.assertNotIn("dismiss_key", rows["recipients"])


class Apply(unittest.TestCase):
    def test_only_the_matching_event_is_hidden(self):
        rows = health.precondition_checks(precondition("UNKNOWN", "no answer", 100))
        key = rows[0]["dismiss_key"]
        health.apply_dismissed(rows, {"preconditioning": key})
        self.assertEqual((rows[0]["status"], rows[0]["dismissed"]), ("ok", "warning"))
        newer = health.precondition_checks(precondition("UNKNOWN", "no answer", 300))
        health.apply_dismissed(newer, {"preconditioning": key})
        self.assertEqual(newer[0]["status"], "warning")
        self.assertNotIn("dismissed", newer[0])

    def test_bad_saved_value_shows_everything(self):
        rows = health.precondition_checks(precondition("FAILED", "x", 1))
        health.apply_dismissed(rows, ["junk"])
        self.assertEqual(rows[0]["status"], "error")


class Persisted(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = str(Path(self.tmp.name) / "health.sqlite")
        self.db = Database(self.path)
        self.db.initialize()
        self.db.ensure_vehicle("car", "Car", {"prefix": "s05", "battery_entity": "sensor.battery", "entities": {}})

    def tearDown(self):
        self.tmp.cleanup()

    async def build(self, db, pc):
        async def call(method, *args):
            return getattr(db, method)(*args)
        rt = types.SimpleNamespace(entities={}, hass=types.SimpleNamespace(states=types.SimpleNamespace(get=lambda _e: None)),
                                   worker=types.SimpleNamespace(done=lambda: False), queue=types.SimpleNamespace(qsize=lambda: 0),
                                   engine=object(), hub=types.SimpleNamespace(db=call), vehicle="car", notifications=None,
                                   preconditioning=pc)
        const = types.ModuleType("deepal_companion.const")
        const.VERSION = "0"
        package = types.ModuleType("deepal_companion")
        package.__path__ = []
        health.__package__ = "deepal_companion"
        sys.modules.update({"deepal_companion": package, "deepal_companion.const": const})
        try:
            result = await health.build_health(rt)
        finally:
            for name in ("deepal_companion", "deepal_companion.const"):
                sys.modules.pop(name, None)
        return result, next(c for c in result["checks"] if c["id"] == "preconditioning")

    async def test_dismissal_is_saved_survives_a_restart_and_a_new_failure_shows_again(self):
        pc = precondition("UNKNOWN", "Climate OFF could not be confirmed by the vehicle", 100)
        before = dict(pc.state)
        _, row = await self.build(self.db, pc)
        self.assertEqual(row["status"], "warning")
        self.db.dismiss_health("car", "preconditioning", row["dismiss_key"])
        reopened = Database(self.path)  # a restart reads the same file
        _, row = await self.build(reopened, pc)
        self.assertEqual((row["status"], row["dismissed"]), ("ok", "warning"))
        self.assertEqual(pc.state, before)  # the preconditioning state itself is never changed
        pc.state["last_failure"] = {"time": 900, "kind": "stop", "error": "again"}
        _, row = await self.build(reopened, pc)
        self.assertEqual(row["status"], "warning")

    def test_dismissals_are_per_vehicle_and_keep_other_checks(self):
        self.db.ensure_vehicle("other", "Other", {"prefix": "x", "battery_entity": "sensor.b2", "entities": {}})
        self.db.dismiss_health("car", "delivery", "1|a")
        self.db.dismiss_health("car", "preconditioning", "k")
        self.assertEqual(self.db.get("car", "health_dismissed"), {"delivery": "1|a", "preconditioning": "k"})
        self.assertIsNone(self.db.get("other", "health_dismissed"))


class DismissApi(unittest.IsolatedAsyncioTestCase):
    """The health_get and health_dismiss websocket operations in api.py, with the real build_health and a real database."""

    async def asyncSetUp(self):
        import test_api  # reuses its lightweight Home Assistant doubles, the api module and the Connection fake
        self.api, self.Connection = test_api.api, test_api.Connection
        self.tmp = tempfile.TemporaryDirectory()
        self.db = Database(str(Path(self.tmp.name) / "health_api.sqlite"))
        self.db.initialize()
        self.db.ensure_vehicle("car", "Car", {"prefix": "s05", "battery_entity": "sensor.battery", "entities": {}})
        self.view = self.db.list_vehicles()[0]["views"][0]["id"]
        self.pc = precondition("UNKNOWN", "Climate OFF could not be confirmed by the vehicle", 100)

        async def db(method, *args):
            return getattr(self.db, method)(*args)

        async def read_db(load):
            return load(self.db)

        runtime = types.SimpleNamespace(entities={}, hass=types.SimpleNamespace(states=types.SimpleNamespace(get=lambda _e: None)),
                                        worker=types.SimpleNamespace(done=lambda: False), queue=types.SimpleNamespace(qsize=lambda: 0),
                                        engine=object(), notifications=None, preconditioning=self.pc, vehicle="car",
                                        entry=types.SimpleNamespace(data={"battery_entity": "sensor.battery"}, options={}))
        self.hub = types.SimpleNamespace(db=db, read_db=read_db, vehicles={"car": runtime})
        runtime.hub = self.hub
        self.hass = types.SimpleNamespace(data={"deepal_companion": self.hub})

    async def asyncTearDown(self):
        self.tmp.cleanup()

    async def call(self, op, data=None, admin=True):
        connection = self.Connection(admin=admin)
        await self.api.request(self.hass, connection, {"id": 1, "type": "deepal_companion/request", "op": op, "vehicle_id": "car",
                                                       "view_id": self.view, "data": data or {}})
        return connection

    async def live_key(self):
        """The fingerprint the card would send for the open preconditioning alert, read through health_get."""
        health = (await self.call("health_get")).results[0]
        return next(c for c in health["checks"] if c["id"] == "preconditioning")["dismiss_key"]

    async def test_health_get_reports_can_dismiss_only_for_an_administrator(self):
        admin = await self.call("health_get", admin=True)
        plain = await self.call("health_get", admin=False)
        self.assertFalse(admin.errors)
        self.assertFalse(plain.errors)
        self.assertIs(admin.results[0]["can_dismiss"], True)
        self.assertIs(plain.results[0]["can_dismiss"], False)

    async def test_non_administrator_is_refused_and_nothing_is_saved(self):
        key = await self.live_key()
        refused = await self.call("health_dismiss", {"id": "preconditioning", "key": key}, admin=False)
        self.assertEqual(refused.errors[0][0], "unauthorized")
        self.assertFalse(refused.results)
        self.assertIsNone(self.db.get("car", "health_dismissed"))

    async def test_invalid_input_is_refused_and_nothing_is_saved(self):
        key = await self.live_key()
        cases = {
            "id not a string": {"id": 5, "key": key},
            "key not a string": {"id": "preconditioning", "key": 5},
            "empty key": {"id": "preconditioning", "key": ""},
            "missing key": {"id": "preconditioning"},
            "missing id": {"key": key},
            "id too long": {"id": "x" * 81, "key": key},
            "key too long": {"id": "preconditioning", "key": "k" * 501},
        }
        for name, data in cases.items():
            with self.subTest(name):
                refused = await self.call("health_dismiss", data)
                self.assertEqual(refused.errors[0][1], "Choose a health alert")
                self.assertFalse(refused.results)
                self.assertIsNone(self.db.get("car", "health_dismissed"))

    async def test_stale_key_is_refused_and_nothing_is_saved(self):
        key = await self.live_key()
        wrong_key = await self.call("health_dismiss", {"id": "preconditioning", "key": key + "-old"})
        self.assertEqual(wrong_key.errors[0][1], "This alert has changed. Check the list again.")
        unknown_id = await self.call("health_dismiss", {"id": "no_such_check", "key": key})
        self.assertEqual(unknown_id.errors[0][1], "This alert has changed. Check the list again.")
        self.assertFalse(wrong_key.results or unknown_id.results)
        self.assertIsNone(self.db.get("car", "health_dismissed"))
        self.pc.state.update(status="IDLE", last_error=None, last_failure=None)  # the alert is gone: the old key is stale now
        gone = await self.call("health_dismiss", {"id": "preconditioning", "key": key})
        self.assertEqual(gone.errors[0][1], "This alert has changed. Check the list again.")
        self.assertIsNone(self.db.get("car", "health_dismissed"))

    async def test_administrator_dismiss_saves_and_returns_refreshed_health(self):
        key = await self.live_key()
        before = dict(self.pc.state)
        done = await self.call("health_dismiss", {"id": "preconditioning", "key": key})
        self.assertFalse(done.errors)
        self.assertIs(done.results[0]["can_dismiss"], True)
        row = next(c for c in done.results[0]["checks"] if c["id"] == "preconditioning")
        self.assertEqual((row["status"], row["dismissed"]), ("ok", "warning"))
        self.assertEqual(self.db.get("car", "health_dismissed"), {"preconditioning": key})
        self.assertEqual(self.pc.state, before, "the preconditioning state itself is never changed")
        again = await self.call("health_dismiss", {"id": "preconditioning", "key": key})
        self.assertEqual(again.errors[0][1], "This alert has changed. Check the list again.", "a dismissed alert is no longer open")

    async def test_an_offline_charger_notice_is_acknowledged_once_and_changes_nothing_else(self):
        state = {"unavailable_since": 100, "engaged": False}
        charger = types.SimpleNamespace(config={"mode": "live", "control": "switch.wallbox"}, state=state, phase=lambda: "unavailable",
                                        plugged=lambda: False, plug_unknown_long=lambda: False)
        self.hub.vehicles["car"].charger_limit = charger
        before = dict(state)
        health = (await self.call("health_get")).results[0]
        row = next(c for c in health["checks"] if c["id"] == "charger_limit")
        done = await self.call("health_dismiss", {"id": "charger_limit", "key": row["dismiss_key"]})
        self.assertFalse(done.errors)
        row = next(c for c in done.results[0]["checks"] if c["id"] == "charger_limit")
        self.assertEqual((row["status"], row["dismissed"]), ("ok", "ok"))
        self.assertEqual(state, before)
        again = await self.call("health_dismiss", {"id": "charger_limit", "key": row["dismiss_key"]})
        self.assertTrue(again.errors)


if __name__ == "__main__":
    unittest.main()

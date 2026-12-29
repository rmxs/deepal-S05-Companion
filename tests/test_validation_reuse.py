"""Tests for the validation result reuse (scripts/validate.py: ledger, reusable_results, record_passes, levels, --status).

They read the real registry and the real tree and never change them: the "earlier pass" is a synthetic ledger, and every
execution test uses a temporary output folder and a mocked runner.
Run: python -m unittest discover -s tests -p test_validation_reuse.py
"""
import contextlib
import importlib.util
import io
import json
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("deepal_validate_reuse", ROOT / "scripts" / "validate.py")
V = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(V)
REGISTRY = V.load_registry(ROOT)
TESTS = V.by_id(REGISTRY)
TREE = V.scanned_files(ROOT, REGISTRY)


def ledger_for(ids, tree=None, env=None):
    tree = dict(TREE if tree is None else tree)
    sid = V.files_id(tree)
    return {"version": 1, "snapshots": {sid: tree},
            "passed": {tid: {"snap": sid, "def": V.definition_hash(TESTS[tid]), "env": env or V.environment_key(ROOT, REGISTRY),
                             "run_id": "earlier", "duration_ms": 1234, "count": 3, "at": "2026-12-14T00:00:00"} for tid in ids}}


def entries(*ids):
    return [TESTS[i] for i in ids]


class Reuse(unittest.TestCase):
    PY, BROWSER = "py:test_storage", "browser_CONTROL_CENTER_ONLY"

    def test_an_unchanged_tree_reuses_every_earlier_pass(self):
        reusable, why = V.reusable_results(ROOT, REGISTRY, entries(self.PY, self.BROWSER), ledger_for([self.PY, self.BROWSER]), dict(TREE))
        self.assertEqual(sorted(reusable), sorted([self.PY, self.BROWSER]))
        self.assertEqual(why, {})

    def test_a_changed_frontend_file_invalidates_the_browser_check_but_not_an_unrelated_python_module(self):
        changed = dict(TREE)
        changed["custom_components/deepal_companion/frontend/companion-control-center.js"] = "0" * 64
        reusable, why = V.reusable_results(ROOT, REGISTRY, entries(self.PY, self.BROWSER), ledger_for([self.PY, self.BROWSER]), changed)
        self.assertIn(self.BROWSER, why, why)
        self.assertIn("changed", why[self.BROWSER])
        self.assertIn(self.PY, reusable, "a Control Center edit cannot change a storage test")

    def test_a_changed_backend_module_invalidates_the_python_checks_that_use_it(self):
        changed = dict(TREE)
        changed["custom_components/deepal_companion/storage.py"] = "0" * 64
        ids = ["py:test_storage", "py_unittest", self.BROWSER]
        reusable, why = V.reusable_results(ROOT, REGISTRY, entries(*ids), ledger_for(ids), changed)
        self.assertIn("py:test_storage", why)
        self.assertIn("py_unittest", why, "the whole Python suite includes the module")

    def test_a_changed_test_file_invalidates_its_own_check(self):
        changed = dict(TREE)
        changed["tests/test_storage.py"] = "0" * 64
        reusable, why = V.reusable_results(ROOT, REGISTRY, entries(self.PY), ledger_for([self.PY]), changed)
        self.assertIn(self.PY, why)

    def test_a_new_or_deleted_file_is_a_change(self):
        added = dict(TREE)
        added["custom_components/deepal_companion/brand_new_module.py"] = "1" * 64
        _, why = V.reusable_results(ROOT, REGISTRY, entries("py_unittest"), ledger_for(["py_unittest"]), added)
        self.assertIn("py_unittest", why)
        deleted = dict(TREE)
        deleted.pop("custom_components/deepal_companion/storage.py")
        _, why = V.reusable_results(ROOT, REGISTRY, entries("py_unittest"), ledger_for(["py_unittest"]), deleted)
        self.assertIn("py_unittest", why)

    def test_a_registry_only_edit_does_not_cascade_into_the_application_suites(self):
        changed = dict(TREE)
        changed[V.REGISTRY_REL] = "0" * 64
        ids = ["py:test_storage", "py_backend", self.BROWSER, "browser_default", "py:test_validation_runner"]
        reusable, why = V.reusable_results(ROOT, REGISTRY, entries(*ids), ledger_for(ids), changed)
        self.assertIn("py:test_validation_runner", why, "a check that reads the registry is invalidated")
        for tid in ("py:test_storage", "py_backend", self.BROWSER, "browser_default"):
            self.assertIn(tid, reusable, f"{tid} must survive a registry-only edit: {why.get(tid)}")

    def test_only_the_entry_whose_definition_changed_is_invalidated(self):
        edited = dict(TESTS[self.PY], timeout_s=TESTS[self.PY]["timeout_s"] + 1)
        reusable, why = V.reusable_results(ROOT, REGISTRY, [edited, TESTS[self.BROWSER]], ledger_for([self.PY, self.BROWSER]), dict(TREE))
        self.assertEqual(sorted(why), [self.PY])
        self.assertIn(self.BROWSER, reusable)

    def test_screenshots_written_by_direct_runs_are_not_inputs(self):
        self.assertIn("screenshots/", REGISTRY["not_scanned"])
        self.assertFalse([p for p in TREE if p.startswith("screenshots/")], "test output must never make an earlier pass stale")

    def test_a_changed_definition_or_toolchain_is_never_reused(self):
        edited = dict(TESTS[self.PY], timeout_s=TESTS[self.PY]["timeout_s"] + 1)
        _, why = V.reusable_results(ROOT, REGISTRY, [edited], ledger_for([self.PY]), dict(TREE))
        self.assertIn("definition", why[self.PY])
        _, why = V.reusable_results(ROOT, REGISTRY, entries(self.PY), ledger_for([self.PY], env="py0|node0|other"), dict(TREE))
        self.assertIn("toolchain", why[self.PY])

    def test_no_record_no_reuse_and_cheap_internal_checks_always_run(self):
        reusable, why = V.reusable_results(ROOT, REGISTRY, entries(self.PY, "registry_check", "build"), ledger_for([]), dict(TREE))
        self.assertEqual(reusable, {})
        self.assertEqual(list(why), [self.PY], "internal and build checks are outside the ledger")

    def test_a_new_revision_number_alone_invalidates_only_the_revision_check(self):
        rel = "custom_components/deepal_companion/frontend/companion-control-center.js"
        earlier, ids = dict(TREE, **{rel: "0" * 64}), [self.BROWSER, "test_asset_revision"]
        ledger = ledger_for(ids, tree=earlier)
        ledger["neutral"] = {V.files_id(earlier): V.neutral_hashes(ROOT, [rel])}
        reusable, why = V.reusable_results(ROOT, REGISTRY, entries(*ids), ledger, dict(TREE))
        self.assertEqual((sorted(reusable), sorted(why)), ([self.BROWSER], ["test_asset_revision"]))
        ledger["neutral"][V.files_id(earlier)][rel] = "1" * 64  # any other difference is a real change
        self.assertIn(self.BROWSER, V.reusable_results(ROOT, REGISTRY, entries(*ids), ledger, dict(TREE))[1])

    def test_the_stamp_is_neutral_and_other_text_is_not(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo, rel = pathlib.Path(tmp), V.FRONT_REL + "/a.js"
            (repo / rel).parent.mkdir(parents=True)
            seen = []
            for text in ('import "./b.js?v=2.1.5&rev=20261227-30"', 'import "./b.js?v=2.1.5&rev=20261227-31"', 'import "./c.js?v=2.1.5&rev=20261227-31"'):
                (repo / rel).write_text(text, encoding="utf-8")
                seen.append(V.neutral_hashes(repo, [rel])[rel])
            self.assertEqual(seen[0], seen[1])
            self.assertNotEqual(seen[1], seen[2])

    def test_a_frontend_change_reruns_the_python_tests_that_read_it_not_the_whole_suite(self):
        changed = dict(TREE, **{"custom_components/deepal_companion/frontend/companion-control-center.js": "0" * 64})
        ids = ["py_backend", "py:test_currency_symbol"]
        reusable, why = V.reusable_results(ROOT, REGISTRY, entries(*ids), ledger_for(ids), changed)
        self.assertIn("py:test_currency_symbol", why)
        self.assertIn("py:test_currency_symbol", reusable["py_backend"]["rerun"])

    def test_an_unclear_selection_is_never_evidence(self):
        changed = dict(TREE)
        changed["custom_components/deepal_companion/frontend/companion-control-center.js"] = "0" * 64
        original = V.select
        V.select = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("boom"))
        try:
            reusable, why = V.reusable_results(ROOT, REGISTRY, entries(self.PY), ledger_for([self.PY]), changed)
        finally:
            V.select = original
        self.assertEqual(reusable, {})
        self.assertIn("could not run", why[self.PY])


class Recording(unittest.TestCase):
    def test_only_real_passes_are_stored_and_a_failure_retires_an_old_pass(self):
        ledger = ledger_for(["py:test_api"])
        results = [{"id": "py:test_storage", "status": "PASSED", "duration_ms": 500, "count": 2},
                   {"id": "py:test_api", "status": "FAILED"},
                   {"id": "py:test_health", "status": "PASSED", "reused": True},
                   {"id": "registry_check", "status": "PASSED"}]
        note = V.record_passes(ROOT, REGISTRY, [], results, ledger, dict(TREE), dict(TREE), "run-1")
        self.assertIsNone(note)
        self.assertEqual(sorted(ledger["passed"]), ["py:test_storage"])
        self.assertEqual(ledger["passed"]["py:test_storage"]["run_id"], "run-1")
        V.record_passes(ROOT, REGISTRY, [], [{"id": "py:test_storage", "status": "PENDING"}], ledger, dict(TREE), dict(TREE), "run-2")
        self.assertIn("py:test_storage", ledger["passed"], "a check that was put off did not fail")

    def test_a_tree_that_moved_during_the_run_stores_nothing(self):
        moved = dict(TREE, **{"tests/test_storage.py": "9" * 64})
        ledger = {"version": 1, "snapshots": {}, "passed": {}}
        note = V.record_passes(ROOT, REGISTRY, [], [{"id": "py:test_storage", "status": "PASSED"}], ledger, dict(TREE), moved, "run-2")
        self.assertIn("changed while the run was going", note)
        self.assertEqual(ledger["passed"], {})

    def test_a_git_ignored_file_a_test_rewrites_is_an_output_not_an_input(self):
        ignored = "SETTINGS_VALIDATION.json"  # written by the browser tests, listed in .gitignore
        self.assertIn(ignored, V.git_ignored(ROOT, [ignored, "tests/test_storage.py"]))
        self.assertNotIn("tests/test_storage.py", V.git_ignored(ROOT, [ignored, "tests/test_storage.py"]))
        ledger = {"version": 1, "snapshots": {}, "passed": {}, "outputs": []}
        end = dict(TREE, **{ignored: "7" * 64})
        note = V.record_passes(ROOT, REGISTRY, [], [{"id": "py:test_storage", "status": "PASSED"}], ledger, dict(TREE), end, "run-3")
        self.assertIn("left out of the fingerprints", note)
        self.assertEqual(ledger["outputs"], [ignored])
        self.assertIn("py:test_storage", ledger["passed"], "the pass is stored once the output is excluded")
        # a changed SOURCE file in the same run still blocks storing
        ledger2 = {"version": 1, "snapshots": {}, "passed": {}, "outputs": []}
        end2 = dict(TREE, **{ignored: "7" * 64, "tests/test_storage.py": "8" * 64})
        self.assertIn("changed while the run", V.record_passes(ROOT, REGISTRY, [], [{"id": "py:test_storage", "status": "PASSED"}], ledger2, dict(TREE), end2, "run-4"))

    def test_the_ledger_survives_a_round_trip_and_a_damaged_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp)
            self.assertEqual(V.load_ledger(out)["passed"], {})
            V.save_ledger(out, ledger_for(["py:test_storage"]))
            self.assertIn("py:test_storage", V.load_ledger(out)["passed"])
            (out / V.LEDGER_NAME).write_text("{not json", encoding="utf-8")
            self.assertEqual(V.load_ledger(out)["passed"], {}, "a damaged ledger means nothing is reused")


class EndToEnd(unittest.TestCase):
    """A real run of two cheap checks with a mocked runner: the second run reuses, a failing check is still caught."""

    def run_main(self, args, outcome):
        calls = []

        def runner(cmd, cwd, env, timeout, log):
            calls.append(cmd)
            text = "Ran 3 tests\n\nOK\n" if outcome == "pass" else "FAIL: boom\nFAILED (failures=1)\n"
            log.write_text(text, encoding="utf-8")
            return {"rc": 0 if outcome == "pass" else 1, "ms": 5, "output": text}

        out, err = io.StringIO(), io.StringIO()
        # The lock belongs to the run that is running this test (validate.py --focused holds it): use a private one.
        with tempfile.TemporaryDirectory() as lock, mock.patch.object(V, "lock_dir", lambda repo: pathlib.Path(lock)), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = V.main(args, runner=runner)
        return code, out.getvalue(), calls

    def test_second_run_reuses_then_a_failure_is_detected_and_retires_the_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            args = ["--tests", "py:test_storage", "--output-dir", tmp]
            code, text, calls = self.run_main(args, "pass")
            self.assertEqual(code, 0, text)
            self.assertTrue(any("test_storage" in " ".join(c) for c in calls))
            code, text, calls = self.run_main(args, "pass")
            self.assertEqual(code, 0, text)
            self.assertFalse(any("test_storage" in " ".join(c) for c in calls), "unchanged: nothing runs again")
            self.assertIn("REUSED: 1", text)
            code, text, calls = self.run_main(args + ["--no-reuse"], "fail")
            self.assertNotEqual(code, 0, "a deliberately failing check is still detected")
            self.assertEqual(V.load_ledger(pathlib.Path(tmp))["passed"].get("py:test_storage"), None, "and the old pass is gone")
            code, text, calls = self.run_main(args, "pass")
            self.assertTrue(any("test_storage" in " ".join(c) for c in calls), "after a failure the check runs again")

    def test_release_and_full_never_read_the_ledger(self):
        with tempfile.TemporaryDirectory() as tmp:
            V.save_ledger(pathlib.Path(tmp), ledger_for(["py:test_storage"]))
            plan = V.Plan("release")
            self.assertIn("release", V.NO_REUSE_MODES)
            self.assertIn("full", V.NO_REUSE_MODES)

    def test_status_prints_a_short_summary(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.run_main(["--tests", "py:test_storage", "--output-dir", tmp], "pass")
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                code = V.main(["--status", "--output-dir", tmp])
            self.assertEqual(code, 0)
            self.assertIn("newly executed 2, reused 0", out.getvalue())
            self.assertLess(len(out.getvalue().splitlines()), 8)


class GroupRetry(unittest.TestCase):
    def test_a_failed_control_center_group_retries_only_that_group(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = pathlib.Path(tmp) / "cc.log"
            log.write_text("AssertionError [ERR_ASSERTION]: [cc-group:charge] Off sits on its own stop\n", encoding="utf-8")
            previous = {"results": [{"id": "browser_CONTROL_CENTER_ONLY", "status": "FAILED", "log": str(log)}]}
            ids, notes = V.narrow_failed(["browser_CONTROL_CENTER_ONLY"], previous, ROOT, REGISTRY)
            self.assertEqual(ids, ["browser_CONTROL_CENTER_GROUP_charge"])
            self.assertIn("only its failed group", notes[0])
            self.assertNotIn("browser_default", ids, "no unrelated group runs again")

    def test_a_failure_without_a_group_reruns_the_whole_module(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = pathlib.Path(tmp) / "cc.log"
            log.write_text("AssertionError: something else\n", encoding="utf-8")
            previous = {"results": [{"id": "browser_CONTROL_CENTER_ONLY", "status": "FAILED", "log": str(log)}]}
            ids, _ = V.narrow_failed(["browser_CONTROL_CENTER_ONLY"], previous, ROOT, REGISTRY)
            self.assertEqual(ids, ["browser_CONTROL_CENTER_ONLY"])

    def test_the_group_entry_is_dropped_when_its_parent_runs(self):
        plan = V.Plan("tests")
        plan.add("browser_CONTROL_CENTER_ONLY", "x")
        plan.add("browser_CONTROL_CENTER_GROUP_charge", "x")
        ids = [e["id"] for e in V.finalise(REGISTRY, plan)]
        self.assertIn("browser_CONTROL_CENTER_ONLY", ids)
        self.assertNotIn("browser_CONTROL_CENTER_GROUP_charge", ids, "the group never repeats what its parent already ran")


if __name__ == "__main__":
    unittest.main()

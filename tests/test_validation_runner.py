"""Tests for scripts/validate.py and scripts/test-registry.json (the validation runner).

Selection tests read the real repository; they never change it. Git and snapshot tests use temporary repositories, and
execution tests use small temporary registries whose commands are short Python one-liners or a mocked runner.
Run: python -m unittest discover -s tests -p test_validation_runner.py
"""
import hashlib
import contextlib
import importlib.util
import io
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("deepal_validate", ROOT / "scripts" / "validate.py")
V = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(V)
REGISTRY = V.load_registry(ROOT)
GIT = shutil.which("git")
PY = sys.executable


def plan_for(*paths):
    plan = V.Plan("affected")
    V.select(ROOT, REGISTRY, [{"path": p, "change": "modified", "source": "test"} for p in paths], plan)
    return plan, [e["id"] for e in V.finalise(REGISTRY, plan)]


def run_main(args, runner=None):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = V.main(args, runner=runner) if runner else V.main(args)
    return code, out.getvalue(), err.getvalue()


def authorized(args, **kwargs):
    """The same command with the authorization code that its plan prints."""
    _, out, _ = run_main([*args, "--plan"], **kwargs)
    found = re.search(r"^AUTHORIZATION_CODE: (\S+)$", out, re.M)
    return [*args, "--authorize", found.group(1)] if found else args


def never_run(*_args, **_kwargs):
    raise AssertionError("plan mode must not run any command")


class RegistryTests(unittest.TestCase):
    def test_real_registry_is_complete(self):
        self.assertEqual(V.check_registry(ROOT, REGISTRY), [])

    def test_ids_are_unique_and_fields_present(self):
        ids = [t["id"] for t in REGISTRY["tests"]]
        self.assertEqual(len(ids), len(set(ids)))
        for t in REGISTRY["tests"]:
            for field in V.REQUIRED_FIELDS:
                self.assertIn(field, t, t["id"])

    def test_build_regression_test_is_registered(self):
        entry = V.by_id(REGISTRY)["build_incremental"]
        self.assertEqual(entry["cmd"][1:], ["tests/test_build_incremental.cjs"])
        self.assertTrue(entry["mandatory"])
        self.assertIn("py:test_validation_runner", V.by_id(REGISTRY))

    def test_helpers_and_fixtures_are_never_commands(self):
        commands = {a for t in REGISTRY["tests"] for a in (t.get("cmd") or [])}
        for rel in list(REGISTRY["helpers"]) + list(REGISTRY["fixtures"]):
            self.assertNotIn(rel, commands)
        _, routes = V.harness_scan(ROOT, REGISTRY)
        exported = [p for p in (ROOT / "tests").glob("test_*.cjs") if "module.exports" in p.read_text(encoding="utf-8")]
        for path in exported:
            self.assertNotIn("tests/" + path.name, commands, f"{path.name} only runs inside the harness")
            self.assertIn(path.name, routes, f"{path.name} has no harness route")

    def test_harness_modes_run_through_the_harness(self):
        modes, _ = V.harness_scan(ROOT, REGISTRY)
        entries = [t for t in REGISTRY["tests"] if t["kind"] == "browser_mode"]
        self.assertEqual({t["mode"] for t in entries}, modes)
        for t in entries:
            self.assertEqual(t["cmd"][1:], ["tests/test_browser.cjs"])
            self.assertEqual({k: v for k, v in t["env"].items() if k != "CC_GROUP"}, {t["mode"]: "1"})  # CC_GROUP only narrows a Control Center group

    def _copy(self):
        tmp = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp, True)
        for rel in ("tests", "scripts", ".github", "package.json"):
            src = ROOT / rel
            (shutil.copytree(src, tmp / rel, ignore=shutil.ignore_patterns("__pycache__")) if src.is_dir() else shutil.copy2(src, tmp / rel))
        return tmp, json.loads((tmp / V.REGISTRY_REL).read_text(encoding="utf-8"))

    def test_unknown_executable_test_is_reported(self):
        tmp, reg = self._copy()
        (tmp / "tests" / "test_brand_new.cjs").write_text("console.log('x')\n", encoding="utf-8")
        (tmp / "tests" / "test_brand_new.py").write_text("import unittest\n", encoding="utf-8")
        problems = V.check_registry(tmp, reg)
        self.assertTrue(any("tests/test_brand_new.cjs" in p for p in problems), problems)
        self.assertTrue(any("tests/test_brand_new.py" in p for p in problems), problems)

    def test_invalid_and_duplicate_entries_are_reported(self):
        tmp, reg = self._copy()
        reg["tests"].append(dict(reg["tests"][1]))
        reg["tests"].append({"id": "broken", "kind": "node"})
        reg["tests"].append({**reg["tests"][1], "id": "weird", "kind": "rocket"})
        problems = V.check_registry(tmp, reg)
        self.assertTrue(any(p.startswith("duplicate test id") for p in problems), problems)
        self.assertTrue(any(p.startswith("broken: missing fields") for p in problems), problems)
        self.assertTrue(any("unknown kind rocket" in p for p in problems), problems)

    def test_missing_mandatory_entry_is_reported(self):
        tmp, reg = self._copy()
        reg["tests"] = [t for t in reg["tests"] if t["id"] not in ("browser_STALE_ONLY", "test_turn")]
        problems = V.check_registry(tmp, reg)
        self.assertTrue(any("STALE_ONLY" in p for p in problems), problems)
        self.assertTrue(any("test_turn_drl.cjs" in p or "test:turn" in p for p in problems), problems)

    def test_every_ci_command_must_be_mapped(self):
        tmp, reg = self._copy()
        workflow = tmp / ".github" / "workflows" / "validate.yml"
        text = workflow.read_text(encoding="utf-8")
        text = text.replace("      - run: npm run test:curve\n", "      - run: npm run test:curve\n      - run: node scripts/new-check.cjs\n"
                            "      - name: Backend messages\n        run: |\n          python scripts/list-backend-messages.py --check\n"
                            "      - uses: someone/new-action@v1\n", 1)
        workflow.write_text(text, encoding="utf-8")
        problems = V.check_registry(tmp, reg)
        self.assertTrue(any("node scripts/new-check.cjs" in p for p in problems), problems)
        self.assertTrue(any("list-backend-messages.py" in p for p in problems), problems)
        self.assertTrue(any("someone/new-action" in p for p in problems), problems)
        pkg = json.loads((tmp / "package.json").read_text(encoding="utf-8"))
        pkg["scripts"]["test:plan"] += " && node tests/test_curve_math.cjs && node tests/test_unregistered.cjs"
        (tmp / "package.json").write_text(json.dumps(pkg), encoding="utf-8")
        self.assertTrue(any("test_unregistered.cjs" in p for p in V.check_registry(tmp, reg)))

    def test_coverage_mistakes_are_reported(self):
        """The faults found in the 2026-12-25 review of the tests cannot come back unseen."""
        tmp, reg = self._copy()
        write = lambda name, text: (tmp / "tests" / name).write_text(text, encoding="utf-8")
        V.by_id(reg)["test_next_service"].update(covered_by="browser_default", mandatory=False)
        reg["groups"]["frontend_all"].remove("test_trips_window")
        case = "    def test_x(self): pass\n"
        write("test_car_log.py", "import unittest\nclass A(unittest.TestCase):\n" + case + "class A(unittest.TestCase):\n" + case
              + "class B(unittest.TestCase):\n" + case + "class C(B):\n    pass\n")
        write("test_curve_math.cjs", "ok(rows.length >= 0);\nok(found || true, 'x');\nok(rows.length >= 0.5);\n")
        write("new_data.json", "{}")
        write("new_notes.txt", "x")
        problems = V.check_registry(tmp, reg)
        for text in ("test_next_service says browser_default runs it, but that run never starts tests/test_next_service.cjs",
                     "test_trips_window is mandatory but not in the group frontend_all", "class A is defined 2 times",
                     "class C inherits the tests of B", "tests/test_curve_math.cjs:1: this condition can never fail",
                     "tests/test_curve_math.cjs:2: this condition can never fail", "harness module, helper or fixture): tests/new_data.json",
                     "no area rule names tests/new_notes.txt"):
            with self.subTest(text):
                self.assertTrue(any(text in p for p in problems), problems)
        self.assertFalse(any("test_curve_math.cjs:3" in p for p in problems), problems)

    def test_deleted_python_test_file_is_reported(self):
        tmp, reg = self._copy()
        (tmp / "tests" / "test_car_log.py").unlink()
        self.assertIn("py:test_car_log: its test file is missing", V.check_registry(tmp, reg))

    def test_helper_registered_as_command_is_reported(self):
        tmp, reg = self._copy()
        reg["tests"].append({**V.by_id(reg)["test_curve"], "id": "bad_helper", "cmd": ["{node}", "tests/settings_menus.cjs"], "npm_script": None})
        self.assertTrue(any("helper or fixture registered as a command" in p for p in V.check_registry(tmp, reg)))

    def test_full_and_release_cover_every_ci_check(self):
        full = set(V.mode_ids(REGISTRY, "full"))
        ci_local = {t["id"] for t in REGISTRY["tests"] if t["ci"] and t["scope"] == "local"}
        self.assertLessEqual(ci_local, full)
        self.assertIn("build_incremental", full)
        self.assertIn("registry_check", full)
        release = set(V.mode_ids(REGISTRY, "release"))
        self.assertLessEqual(full, release)
        self.assertEqual(release - full, {t["id"] for t in REGISTRY["tests"] if t["scope"] == "ci-only"})
        plan = V.Plan("full")
        plan.ids |= full
        entries = [e["id"] for e in V.finalise(REGISTRY, plan)]
        self.assertLessEqual(ci_local, set(entries))
        self.assertLess(entries.index("gz_precheck"), entries.index("build"))
        self.assertLess(entries.index("build"), entries.index("generated_unchanged"))
        self.assertLess(entries.index("build"), entries.index("browser_default"))


def focused_for(*paths):
    plan = V.Plan("affected")
    plan.level = "focused"
    V.select(ROOT, REGISTRY, [{"path": p, "change": "modified", "source": "test"} for p in paths], plan)
    return plan, [e["id"] for e in V.finalise(REGISTRY, plan)]


FE = "custom_components/deepal_companion/frontend/"


class FocusedTests(unittest.TestCase):
    """--focused is targeted; --affected keeps its broad rules."""

    def test_a_high_risk_backend_module_selects_the_tests_that_load_it_not_the_whole_suite(self):
        plan, ids = focused_for("custom_components/deepal_companion/preconditioning.py")
        self.assertIn("py:test_preconditioning", ids)
        self.assertNotIn("py_backend", ids)
        self.assertEqual(plan.escalations, [])
        self.assertLessEqual(len([i for i in ids if i.startswith("py:")]), 3, ids)
        _, wide = plan_for("custom_components/deepal_companion/preconditioning.py")
        self.assertIn("py_backend", wide, "--affected keeps the whole Python suite")

    def test_the_integration_level_still_runs_the_whole_suites(self):
        code, out, _ = run_main(["--plan", "--integration", "--files", "custom_components/deepal_companion/preconditioning.py"])
        self.assertEqual(code, 0)
        self.assertIn("py_backend", out)

    def test_a_registry_edit_selects_its_own_check_not_the_tooling_tests(self):
        plan, ids = focused_for("scripts/test-registry.json")
        self.assertEqual(ids, ["registry_check"])
        self.assertTrue(plan.registry_changed)
        _, wide = plan_for("scripts/test-registry.json")
        self.assertIn("py:test_validation_runner", wide)

    def test_a_file_with_declared_focus_groups_selects_them_instead_of_the_default_suite(self):
        plan, ids = focused_for(FE + "precondition-controls.js")
        for want in ("browser_PRECOND_UI_ONLY", "browser_CONTROL_CENTER_GROUP_precondition", "browser_CONTROL_CENTER_GROUP_intelligent"):
            self.assertIn(want, ids)
        for unwanted in ("browser_default", "browser_CONTROL_CENTER_ONLY", "browser_SECTIONS_ONLY", "browser_NOTIFY_RESTORE_ONLY", "py_backend"):
            self.assertNotIn(unwanted, ids)
        self.assertEqual(plan.escalations, [])

    def test_the_shared_harness_helpers_select_a_mode_only_when_they_name_the_changed_file(self):
        _, ids = focused_for(FE + "companion-control-center.js")
        _, wide = plan_for(FE + "companion-control-center.js")
        self.assertIn("browser_CONTROL_CENTER_ONLY", ids)
        self.assertLess(len(ids), len(wide) + 1)

    def test_every_focus_group_exists_and_is_covered_by_a_parent_or_runs_alone(self):
        tests = V.by_id(REGISTRY)
        for path, groups in REGISTRY["focus_groups"].items():
            self.assertTrue((ROOT / path).exists(), path)
            for gid in groups:
                self.assertIn(gid, tests)
        for tid in REGISTRY["groups"]["preconditioning"]:
            self.assertIn(tid, tests)

    def test_an_unmapped_file_needs_an_explicit_escalation(self):
        code, _, err = run_main(["--focused", "--files", "totally_unmapped_file.xyz"], runner=never_run)
        self.assertEqual(code, 2)
        self.assertIn("ESCALATION_REQUIRED", err)
        code, out, _ = run_main(["--plan", "--focused", "--escalate", "new file type, needs the broad selection", "--files", "totally_unmapped_file.xyz"])
        self.assertEqual(code, 0)

    def test_a_registry_group_can_be_run_directly_and_plans_its_checks(self):
        code, out, _ = run_main(["--plan", "--group", "preconditioning"], runner=never_run)
        self.assertEqual(code, 0)
        for tid in ("py:test_preconditioning", "browser_CONTROL_CENTER_GROUP_intelligent"):
            self.assertIn(tid, out)
        code, _, err = run_main(["--plan", "--group", "nonsense"], runner=never_run)
        self.assertEqual(code, 2)


class SelectionTests(unittest.TestCase):
    def test_documentation_only(self):
        plan, ids = plan_for("docs/USAGE.md", "README.md", "CHANGELOG.md")
        self.assertEqual(ids, [])
        self.assertEqual(plan.risk, "low")

    def test_frontend_revision_bump_alone_is_not_a_full_run(self):
        rel = "custom_components/deepal_companion/const.py"
        base = "VERSION = '1.0'" + chr(10) + "FRONTEND_REVISION = '20260101-01'" + chr(10) + "OTHER = 1" + chr(10)
        with tempfile.TemporaryDirectory() as tmp:
            repo = pathlib.Path(tmp)
            (repo / rel).parent.mkdir(parents=True)
            original = V.git
            V.git = lambda *_a: base.encode()
            try:
                (repo / rel).write_text(base.replace("20260101-01", "20260102-01"), encoding="utf-8")
                self.assertTrue(V.revision_only_change(repo, rel))
                (repo / rel).write_text(base.replace("20260101-01", "20260102-01").replace("OTHER = 1", "OTHER = 2"), encoding="utf-8")
                self.assertFalse(V.revision_only_change(repo, rel), "any other constant change stays a broad run")
                (repo / rel).write_text(base, encoding="utf-8")
                self.assertFalse(V.revision_only_change(repo, rel), "no change at all is not a revision bump")
            finally:
                V.git = original
        self.assertFalse(V.revision_only_change(ROOT, "custom_components/deepal_companion/manifest.json"))

    def test_constants_that_already_passed_everything_do_not_run_it_all_again(self):
        """const.py differs from git for a whole development round; what counts is what the last passes saw."""
        rel, now = V.CONST_REL, V.current_constants(ROOT)
        everything = [t["id"] for t in REGISTRY["tests"] if t["mandatory"] and t["scope"] == "local" and t["kind"] not in V.NEVER_REUSED]
        ledger = lambda ids, const: {"passed": {i: {"const": const} for i in ids}}
        self.assertTrue(V.constants_validated(ROOT, REGISTRY, ledger(everything, now)))
        everyday = ["py_backend" if i == "py_unittest" else i for i in everything]
        self.assertTrue(V.constants_validated(ROOT, REGISTRY, ledger(everyday, now)))
        self.assertFalse(V.constants_validated(ROOT, REGISTRY, ledger(everything[:-1], now)), "one check has not seen these constants")
        self.assertFalse(V.constants_validated(ROOT, REGISTRY, ledger(everything, "older")), "another constant changed since")
        self.assertFalse(V.constants_validated(ROOT, REGISTRY, {"passed": {i: {} for i in everything}}), "an old record proves nothing")
        one, two = "VERSION = '1'\nFRONTEND_REVISION = 'a'\n", "VERSION = '1'\nFRONTEND_REVISION = 'b'\n"
        self.assertEqual(V.constants_id(one), V.constants_id(two))
        self.assertNotEqual(V.constants_id(one), V.constants_id(two.replace("VERSION = '1'", "VERSION = '2'")), "a version change stays broad")
        with mock.patch.object(V, "revision_only_change", return_value=False):
            for seen, change, broad in ((True, "modified", False), (False, "modified", True), (True, "deleted", True)):
                plan = V.Plan("affected")
                plan.constants_validated = seen
                V.select(ROOT, REGISTRY, [{"path": rel, "change": change, "source": "test"}], plan)
                with self.subTest(seen=seen, change=change):
                    self.assertEqual("browser_CONTROL_CENTER_ONLY" in plan.ids and "py_backend" in plan.ids, broad, sorted(plan.ids))
                    self.assertIn("browser_default", plan.ids)
            plan = V.Plan("affected")
            plan.constants_validated = True
            V.select(ROOT, REGISTRY, [{"path": "custom_components/deepal_companion/manifest.json", "change": "modified", "source": "test"}], plan)
            self.assertIn("py_backend", plan.ids, "the manifest is never narrowed")

    def test_isolated_backend_module(self):
        plan, ids = plan_for("custom_components/deepal_companion/maintenance.py")
        self.assertIn("py:test_maintenance", ids)
        self.assertNotIn("py_unittest", ids)
        self.assertFalse([i for i in ids if i.startswith("browser") or i == "build"], ids)
        self.assertEqual(plan.risk, "medium")

    def test_isolated_frontend_module(self):
        plan, ids = plan_for("custom_components/deepal_companion/frontend/companion-precondition.js")
        for tid in ("gz_precheck", "build", "generated_unchanged", "revision_check", "browser_default"):
            self.assertIn(tid, ids)
        self.assertNotIn("py_unittest", ids)
        self.assertLess(ids.index("gz_precheck"), ids.index("build"))

    def test_translation_change(self):
        plan, ids = plan_for("custom_components/deepal_companion/frontend/lang/de.js")
        for tid in ("test_language", "browser_LANG_ONLY", "build"):
            self.assertIn(tid, ids)
        plan, ids = plan_for("custom_components/deepal_companion/frontend/lang/el.js")
        self.assertNotIn("browser_ENERGY_COST_ONLY", ids, "el.js must not match inside companion-panel.js")

    def test_build_tooling_change(self):
        plan, ids = plan_for("scripts/build-cost-design.cjs")
        self.assertEqual(plan.risk, "high")
        for tid in ("build_incremental", "build", "browser_default", "test_turn"):
            self.assertIn(tid, ids)

    def test_shared_frontend_escalates(self):
        plan, ids = plan_for("source/companion-ui.js")
        self.assertEqual(plan.risk, "high")
        self.assertLessEqual(set(REGISTRY["groups"]["frontend_all"]) - {"browser_default"}, set(ids) | {"browser_default"})

    def test_high_risk_backend_runs_all_python(self):
        plan, ids = plan_for("custom_components/deepal_companion/charger_limit.py")
        self.assertEqual(plan.risk, "high")
        self.assertIn("py_backend", ids)
        self.assertNotIn("py_unittest", ids, "--affected leaves the local tooling tests out")
        self.assertFalse([i for i in ids if i.startswith("py:")], "the full suite replaces single modules")

    def test_affected_suite_replaces_single_backend_modules_but_not_tooling_tests(self):
        plan, ids = plan_for("custom_components/deepal_companion/charger_limit.py", "custom_components/deepal_companion/car_log.py",
                             "scripts/validate.py")
        self.assertIn("py_backend", ids)
        self.assertNotIn("py:test_car_log", ids, "py_backend already runs it")
        tooling = {"py:" + n for n in REGISTRY["python_tooling_tests"]}
        self.assertEqual({i for i in ids if i.startswith("py:")} - tooling, set(), ids)
        self.assertIn("py:test_task_workflow", ids, "tooling tests are not part of py_backend")
        self.assertIn("py:test_validation_runner", ids)
        _, ids = plan_for("custom_components/deepal_companion/maintenance.py")
        self.assertIn("py:test_maintenance", ids, "without py_backend single modules still run")

    def test_changed_generated_config_asks_for_a_new_affected_run(self):
        repo = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, repo, True)
        backend = repo / "custom_components" / "deepal_companion"
        backend.mkdir(parents=True)
        (backend / "defaults.json").write_text("{}\n", encoding="utf-8")
        reg = {**REGISTRY, "tests": [{"id": "build", "name": "b", "kind": "build", "scope": "local", "requires_build": False,
                                      "cmd": [PY, "-c", "open(r'%s','w').write('{\"a\":1}')" % (backend / "defaults.json")],
                                      "env": {}, "cwd": ".", "timeout_s": 60, "contract": "exit_code", "evidence": None,
                                      "count_regex": None},
                                     {"id": "generated_unchanged", "name": "g", "kind": "internal", "internal": "generated_unchanged",
                                      "scope": "local", "requires_build": True}]}
        run_dir = repo / "run"
        run_dir.mkdir()
        results = V.execute(repo, reg, reg["tests"], run_dir)
        check = next(r for r in results if r["id"] == "generated_unchanged")
        self.assertEqual(check["status"], "FAILED")
        self.assertIn("run --affected again, not --failed", (run_dir / "generated_unchanged.log").read_text(encoding="utf-8"))

    def test_affected_python_suite_skips_only_the_tooling_tests(self):
        entry = V.by_id(REGISTRY)["py_backend"]
        self.assertEqual(entry["cmd"][1:], ["scripts/run_python_tests.py", "--skip-tooling", "--plain-asyncio"])
        full = V.by_id(REGISTRY)["py_unittest"]
        self.assertNotIn("--plain-asyncio", full["cmd"], "--full, --release and CI keep asyncio debug mode")
        self.assertTrue(full["mandatory"] and full["ci"])
        self.assertEqual(entry["covered_by"], "py_unittest", "--full and --release run every module once")
        self.assertEqual(REGISTRY["affected_python_suite"], "py_backend")
        self.assertEqual(set(REGISTRY["python_tooling_tests"]),
                         {"test_task_workflow", "test_release_engine", "test_validation_runner", "test_validation_reuse", "test_deploy_sync"})
        spec = importlib.util.spec_from_file_location("deepal_run_python_tests", ROOT / "scripts" / "run_python_tests.py")
        runner = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(runner)
        self.assertEqual(runner.tooling_modules(ROOT), REGISTRY["python_tooling_tests"])
        repo = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, repo, True)
        (repo / "tests").mkdir()
        (repo / "tests" / "test_kept_one.py").write_text("import unittest\nclass T(unittest.TestCase):\n    def test_a(self): pass\n", encoding="utf-8")
        (repo / "tests" / "test_tool_one.py").write_text("raise ImportError('never imported')\n", encoding="utf-8")
        suite, names = runner.build_suite(repo, {"test_tool_one"})
        self.assertEqual((names, suite.countTestCases()), (["test_kept_one"], 1))
        # Everyday runs: async tests without debug mode, same tests and same verdict (in a process of its own).
        (repo / "scripts").mkdir()
        (repo / "scripts" / "test-registry.json").write_text(json.dumps({"python_tooling_tests": ["test_tool_one"]}), encoding="utf-8")
        (repo / "tests" / "test_kept_one.py").write_text(
            "import asyncio, unittest\nclass T(unittest.IsolatedAsyncioTestCase):\n"
            "    async def test_mode(self): print('DEBUG', asyncio.get_running_loop().get_debug())\n"
            "    async def test_fails(self): self.fail('still a failure')\n", encoding="utf-8")
        for extra, debug in ((["--plain-asyncio"], "DEBUG False"), ([], "DEBUG True")):
            done = subprocess.run([PY, str(ROOT / "scripts" / "run_python_tests.py"), "--skip-tooling", *extra, "--repo", str(repo)],
                                  capture_output=True, text=True, timeout=120)
            with self.subTest(debug):
                self.assertIn(debug, done.stdout)
                self.assertIn("Ran 2 tests", done.stderr)
                self.assertEqual(done.returncode, 1, "a failing async test still fails the run")
        for path, expected in (("scripts/validate.py", "py:test_task_workflow"), (".claude/release.py", "py:test_release_engine"),
                               (".claude/sync_ha.py", "py:test_deploy_sync"), (".claude/task.py", "py:test_task_workflow"),
                               ("scripts/run_python_tests.py", "py:test_validation_runner")):
            with self.subTest(path):
                self.assertIn(expected, plan_for(path)[1])
        for path in ("source/card.js", "source/energy.js", "custom_components/deepal_companion/runtime.py",
                     "custom_components/deepal_companion/frontend/lang/de.js"):
            with self.subTest(path):
                ids = plan_for(path)[1]
                self.assertFalse({"py:" + n for n in REGISTRY["python_tooling_tests"]} & set(ids), ids)
                self.assertNotIn("py_unittest", ids)

    def test_unknown_application_file_falls_back_to_full(self):
        plan, ids = plan_for("custom_components/deepal_companion/brand_new_file.yaml")
        self.assertEqual(plan.risk, "high")
        self.assertTrue(plan.fallback)
        self.assertLessEqual(set(V.full_ids(REGISTRY)) - {"py_unittest"}, set(ids))
        self.assertIn("py_backend", ids, "every backend test; the tests of the unchanged development tools stay out")
        self.assertNotIn("py_unittest", ids)
        self.assertIn("py_unittest", plan_for("custom_components/deepal_companion/brand_new_file.yaml", "scripts/validate.py")[1],
                      "a changed development tool brings its tests back")
        self.assertIn("py_unittest", plan_for("package.json")[1])

    def test_test_data_and_helpers_select_the_tests_that_use_them(self):
        for path, wanted, unwanted in (
                ("tests/intelligent_cases.json", {"py:test_preconditioning", "browser_CONTROL_CENTER_ONLY"}, {"browser_default", "py_unittest", "py_backend"}),
                ("tests/ha_fixtures.py", {"py:test_api", "py:test_notifications", "py:test_preconditioning"}, {"browser_default", "py_unittest"}),
                ("tests/sheet_page.cjs", {"test_ensheet", "test_nfpopup", "test_range", "test_turn"}, {"browser_default", "py_unittest"}),
                ("scripts/check-colours.cjs", {"check_colours"}, {"browser_default", "py_unittest"})):
            with self.subTest(path):
                plan, ids = plan_for(path)
                self.assertFalse(plan.fallback)
                self.assertLessEqual(wanted, set(ids))
                self.assertFalse(unwanted & set(ids), ids)
        plan, ids = plan_for("tests/brand_new_data.json")
        self.assertIn("browser_default", ids, "a data file no test names runs every check")
        self.assertIn("py_backend", ids)

    def test_tests_that_share_a_helper_are_selected_for_the_card(self):
        ids = set(plan_for("source/card.js")[1])
        self.assertLessEqual({"test_ensheet", "test_nfpopup", "test_range", "test_turn"}, ids)
        texts = V.test_file_texts(ROOT, tuple(REGISTRY["reference_scan_exclude"]))
        self.assertEqual({"test_ensheet", "test_nfpopup", "test_range", "test_turn"},
                         set(V.naming_test_ids("tests/sheet_page.cjs", REGISTRY, V.harness_scan(ROOT, REGISTRY)[1], texts)))

    def test_every_mandatory_frontend_check_follows_a_shared_change(self):
        frontend = {t["id"] for t in REGISTRY["tests"] if t["mandatory"] and t["scope"] == "local"
                    and t["kind"] in ("node", "browser_harness", "browser_mode", "browser_standalone")} - {"test_runner_exit", "build_incremental"}
        for path in ("source/companion-ui.js", "source/styles/card-base.css", "source/colour-tokens.json"):
            with self.subTest(path):
                self.assertLessEqual(frontend, set(plan_for(path)[1]))

    def test_the_preconditioning_page_keeps_its_own_run(self):
        """The default run no longer repeats this page, so every change that can affect it must select its own mode."""
        for path in ("custom_components/deepal_companion/frontend/companion-precondition.js",
                     "custom_components/deepal_companion/frontend/precondition-controls.js",
                     "custom_components/deepal_companion/frontend/companion-panel.js", "source/companion-ui.js", "source/card.js",
                     "tests/test_preconditioning_ui.cjs", "tests/test_browser.cjs"):
            with self.subTest(path):
                self.assertIn("browser_PRECOND_UI_ONLY", plan_for(path)[1])

    def test_multiple_files_union_and_highest_risk(self):
        plan, ids = plan_for("docs/USAGE.md", "custom_components/deepal_companion/car_log.py",
                             "custom_components/deepal_companion/frontend/lang/de.js", "custom_components/deepal_companion/runtime.py")
        self.assertEqual(plan.risk, "high")
        for tid in ("py_backend", "test_language", "build"):
            self.assertIn(tid, ids)

    def test_python_test_change_selects_dependent_tests(self):
        plan, ids = plan_for("tests/test_archive.py")
        for tid in ("py:test_archive", "py:test_storage", "py:test_session_curves"):
            self.assertIn(tid, ids)

    def test_harness_module_change_uses_its_route(self):
        plan, ids = plan_for("tests/test_stale_last_update.cjs")
        self.assertIn("browser_STALE_ONLY", ids)
        self.assertNotIn("tests/test_stale_last_update.cjs", [a for e in ids for a in V.by_id(REGISTRY)[e].get("cmd") or []])

    def test_python_test_reading_a_frontend_file_is_selected(self):
        plan, ids = plan_for("custom_components/deepal_companion/frontend/notification-rules.js")
        self.assertIn("py:test_rule_templates", ids)

    def test_unparsable_backend_file_escalates_to_all_python_tests(self):
        repo = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, repo, True)
        scaffold(repo)
        backend = repo / "custom_components" / "deepal_companion"
        (backend / "car_log.py").write_text("X = 1\n", encoding="utf-8")
        (backend / "half_written.py").write_text("def broken(:\n", encoding="utf-8")
        plan = V.select(repo, REGISTRY, [{"path": "custom_components/deepal_companion/car_log.py", "change": "modified", "source": "test"}],
                        V.Plan("affected"))
        self.assertIn("py_backend", plan.ids)
        self.assertEqual(plan.risk, "high")
        self.assertIn("could not be parsed", plan.areas[0]["escalated"])

    def test_panel_loaded_modules_select_the_modes_that_test_them(self):
        # The panel and the Control Center import these modules on demand; the modes that name the panel test them too.
        _, ids = plan_for("custom_components/deepal_companion/frontend/companion-alert-center.js")
        for tid in ("browser_NOTIFY_FEATURES_ONLY", "browser_NOTIFY_RECOMMENDED_ONLY", "browser_PRECOND_NOTIFY_LINK_ONLY", "browser_default"):
            self.assertIn(tid, ids)
        _, ids = plan_for("custom_components/deepal_companion/frontend/companion-precondition.js")
        self.assertIn("browser_PRECOND_NOTIFY_LINK_ONLY", ids)

    def test_backend_data_files_select_the_tests_of_their_readers(self):
        plan, ids = plan_for("custom_components/deepal_companion/phone_text/de.json")
        self.assertIn("py_backend", ids, "phone_text.py reads phone_text/*.json and is a shared module")
        self.assertIn("phone_text", plan.areas[0]["read_by"])
        plan, ids = plan_for("custom_components/deepal_companion/defaults.json")
        self.assertIn("py_backend", ids)
        _, ids = plan_for("source/card.js", "custom_components/deepal_companion/defaults.json")
        self.assertIn("py_backend", ids, "defaults.json is generated from source/card.js and read by the backend")

    def test_card_source_selects_backend_only_when_the_generated_config_changed(self):
        # The change list is complete (snapshot, --base): unchanged defaults/setting keys mean unchanged backend input; the
        # build and generated_unchanged in the same run prove they stay unchanged.
        plan, ids = plan_for("source/card.js")
        self.assertFalse({"py_backend", "py_unittest"} & set(ids), ids)
        for tid in ("py:test_currency_symbol", "build", "generated_unchanged", "browser_default"):
            self.assertIn(tid, ids)
        self.assertTrue(plan.build_required)
        for config in REGISTRY["generated_config"]:
            with self.subTest(config):
                self.assertIn("py_backend", plan_for("source/card.js", config)[1])
        self.assertIn("py:test_currency_symbol", plan_for("source/energy.js")[1], "it scans source/*.js by glob")

    @unittest.skipUnless(GIT, "git is not installed")
    def test_task_file_runs_ask_git_about_the_unnamed_generated_config(self):
        repo = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, repo, True)
        scaffold(repo)
        backend = repo / "custom_components" / "deepal_companion"
        (backend / "storage.py").write_text("SETTINGS = 'defaults.json'\n", encoding="utf-8")
        (backend / "defaults.json").write_text("{}\n", encoding="utf-8")
        (backend / "setting_keys.json").write_text("[]\n", encoding="utf-8")
        (repo / "source").mkdir(exist_ok=True)
        (repo / "source" / "card.js").write_text("// card\n", encoding="utf-8")
        env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.invalid", "GIT_COMMITTER_NAME": "t",
               "GIT_COMMITTER_EMAIL": "t@example.invalid"}
        git = lambda *a: subprocess.run(["git", *a], cwd=repo, env=env, check=True, capture_output=True)
        git("init", "-q")
        git("config", "core.autocrlf", "false")
        git("add", "-A")
        git("commit", "-q", "-m", "base")

        def ids(source):
            plan = V.select(repo, REGISTRY, [{"path": "source/card.js", "change": "modified", "source": source}], V.Plan("affected"))
            return plan.ids
        self.assertNotIn("py_backend", ids("task files"), "config matches HEAD")
        (backend / "defaults.json").write_text('{"a": 1}\n', encoding="utf-8")
        self.assertIn("py_backend", ids("task files"), "--files named only card.js, but the built defaults changed")
        self.assertNotIn("py_backend", ids("snapshot"), "a snapshot change list is complete: defaults.json would be listed")

    def test_shared_test_helpers_are_followed_all_the_way(self):
        _, ids = plan_for("tests/test_api.py")
        for tid in ("py:test_api", "py:test_lifecycle", "py:test_capacity_rule", "py:test_update_rate", "py:test_summary_snapshot"):
            self.assertIn(tid, ids)

    def test_empty_scope(self):
        plan = V.select(ROOT, REGISTRY, [], V.Plan("affected"))
        entries = V.finalise(REGISTRY, plan)
        self.assertEqual(entries, [])
        self.assertEqual(V.summarise(plan, entries, [], None, 0.0, "affected")["STATUS"], "NO_CHANGES")

    def test_paths_are_normalised_and_checked(self):
        self.assertEqual(V.normalise(ROOT, "docs\\My File ü.md"), "docs/My File ü.md")
        self.assertEqual(V.normalise(ROOT, str(ROOT / "docs" / "USAGE.md")), "docs/USAGE.md")
        if os.name == "nt":
            git_bash = "/" + str(ROOT)[0].lower() + str(ROOT)[2:].replace("\\", "/") + "/docs/USAGE.md"
            self.assertEqual(V.normalise(ROOT, git_bash), "docs/USAGE.md")
        for bad in ("../outside.py", "", "C:/Windows/system.ini" if os.name == "nt" else "/etc/hosts"):
            with self.assertRaises(V.UsageError):
                V.normalise(ROOT, bad)

    def test_plan_mode_runs_nothing(self):
        out = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, out, True)
        code, text, _ = run_main(["--full", "--plan", "--output-dir", str(out)], runner=never_run)
        self.assertEqual(code, 0)
        self.assertIn("STATUS: PLAN", text)
        self.assertFalse((out / "runs").exists())
        code, text, _ = run_main(["--affected", "--plan", "--files", "docs/USAGE.md", "--output-dir", str(out)], runner=never_run)
        self.assertEqual(code, 0)

    def test_conflicting_arguments_are_rejected(self):
        for args in (["--full", "--backend"], ["--full", "--files", "a.py"], ["--affected", "--files", "a", "--base", "HEAD"], ["--list", "--plan"]):
            with self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
                V.main(args)


@unittest.skipUnless(GIT, "git is not installed")
class GitAndSnapshotTests(unittest.TestCase):
    def setUp(self):
        self.repo = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.repo, True)
        env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.invalid", "GIT_COMMITTER_NAME": "t",
               "GIT_COMMITTER_EMAIL": "t@example.invalid"}
        self.git = lambda *a: subprocess.run(["git", *a], cwd=self.repo, env=env, check=True, capture_output=True)
        self.git("init", "-q")
        self.git("config", "core.autocrlf", "false")
        (self.repo / ".gitignore").write_text("CLAUDE.md\n", encoding="utf-8")
        for rel in ("docs/a.md", "docs/b.md", "custom_components/deepal_companion/car_log.py", "keep.txt"):
            self.write(rel, rel)
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "base")
        self.base = self.git("rev-parse", "HEAD").stdout.decode().strip()

    def write(self, rel, text):
        path = self.repo / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def changes(self, base=None):
        return {(c["path"], c["source"], c["change"].split(" ")[0]) for c in V.git_changes(self.repo, REGISTRY, base)}

    def test_staged_unstaged_untracked_deleted_renamed_and_unicode(self):
        self.write("docs/a.md", "changed")                      # unstaged
        self.write("docs/staged file.md", "new")               # staged, name with a space
        self.git("add", "docs/staged file.md")
        self.git("mv", "docs/b.md", "docs/renamed ü.md")      # staged rename, Unicode name
        (self.repo / "keep.txt").unlink()                      # unstaged delete
        self.write("docs/new ü file.md", "x")                  # untracked
        self.write("CLAUDE.md", "ignored tooling")             # ignored, tracked by the registry
        found = self.changes()
        self.assertIn(("docs/a.md", "unstaged", "modified"), found)
        self.assertIn(("docs/staged file.md", "staged", "added"), found)
        self.assertIn(("docs/renamed ü.md", "staged", "renamed"), found)
        self.assertIn(("docs/b.md", "staged", "deleted"), found)
        self.assertIn(("keep.txt", "unstaged", "deleted"), found)
        self.assertIn(("docs/new ü file.md", "untracked", "added"), found)
        self.assertIn(("CLAUDE.md", "ignored", "ignored"), found)

    def test_committed_changes_since_base(self):
        self.write("docs/a.md", "committed change")
        self.git("commit", "-q", "-am", "next")
        self.assertIn(("docs/a.md", "committed", "modified"), self.changes(self.base))
        self.assertNotIn(("docs/a.md", "committed", "modified"), self.changes())

    def test_invalid_base_and_missing_repository(self):
        with self.assertRaises(V.UsageError):
            V.git_changes(self.repo, REGISTRY, "no-such-branch")
        plain = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, plain, True)
        with self.assertRaises(V.UsageError):
            V.git_changes(plain, REGISTRY, None)

    def test_snapshot_detects_task_changes_including_ignored_files(self):
        out = self.repo / "out-of-tree"
        reg = {**REGISTRY, "not_scanned": REGISTRY["not_scanned"] + ["out-of-tree/"]}
        self.write("CLAUDE.md", "before")
        self.write("docs/revert.md", "same")
        V.snapshot_create(self.repo, reg, out, "task1")
        self.write("docs/a.md", "edited")
        self.write("docs/revert.md", "temporary")
        self.write("docs/revert.md", "same")
        self.write("CLAUDE.md", "after")
        self.write("docs/added.md", "new")
        (self.repo / "keep.txt").unlink()
        os.rename(self.repo / "docs" / "b.md", self.repo / "docs" / "moved b.md")
        found = {(c["path"], c["change"].split(" ")[0]) for c in V.snapshot_changes(self.repo, reg, out, "task1")}
        self.assertIn(("docs/a.md", "modified"), found)
        self.assertIn(("CLAUDE.md", "modified"), found)
        self.assertIn(("docs/added.md", "added"), found)
        self.assertIn(("keep.txt", "deleted"), found)
        self.assertIn(("docs/moved b.md", "renamed"), found)
        self.assertNotIn("docs/revert.md", {p for p, _ in found})
        with self.assertRaises(V.UsageError):
            V.snapshot_changes(self.repo, reg, out, "missing")
        with self.assertRaises(V.UsageError):
            V.snapshot_path(out, "../escape")

    def test_task_files_report_other_outstanding_changes(self):
        scaffold(self.repo)
        self.write("docs/a.md", "task change")
        self.write("custom_components/deepal_companion/car_log.py", "someone else's change")
        code, text, _ = run_main(["--repo", str(self.repo), "--affected", "--plan", "--files", "docs/a.md", "--output-dir",
                                  str(self.repo / "out")], runner=never_run)
        self.assertEqual(code, 0)
        self.assertIn("other outstanding change", text)
        self.assertIn("TESTS_SELECTED: 0", text)

    def test_task_files_use_the_real_kind_of_change(self):
        """An edited tracked file may use the checks of its own component; a new or renamed one stays broad."""
        scaffold(self.repo)
        self.write("docs/a.md", "edited")
        self.write("docs/new.md", "new")
        self.git("mv", "docs/b.md", "docs/moved.md")
        seen = {}

        def select(_repo, _registry, changes, plan):
            seen.update({c["path"]: c["change"] for c in changes})
            return plan

        with mock.patch.object(V, "select", select):
            run_main(["--repo", str(self.repo), "--affected", "--plan", "--files", "docs/a.md", "docs/new.md", "docs/moved.md", "keep.txt",
                      "--output-dir", str(self.repo / "out")], runner=never_run)
        self.assertEqual(seen, {"docs/a.md": "modified", "docs/new.md": "named by the task", "docs/moved.md": "named by the task",
                                "keep.txt": "named by the task"})


def scaffold(repo: pathlib.Path, registry: dict | None = None):
    """Minimal tree the runner needs to plan: registry, harness file and backend folder."""
    (repo / "scripts").mkdir(exist_ok=True)
    (repo / "tests").mkdir(exist_ok=True)
    (repo / "custom_components" / "deepal_companion").mkdir(parents=True, exist_ok=True)
    (repo / V.REGISTRY_REL).write_text(json.dumps(registry or REGISTRY), encoding="utf-8")
    shutil.copy2(ROOT / "tests" / "test_browser.cjs", repo / "tests" / "test_browser.cjs")


def fixture_registry(tests):
    base = {"name": "", "cmd": None, "env": {}, "cwd": ".", "requires_build": False, "mandatory": True, "ci": False, "scope": "local",
            "covered_by": None, "npm_script": None, "evidence": None, "contract": "exit_code", "count_regex": None, "timeout_s": 60,
            "measured_ms": 1, "groups": [], "category": "x", "order": 50}
    entries = [{**base, **t} for t in tests]
    return {**REGISTRY, "tests": entries, "groups": {"build_pipeline": [t["id"] for t in entries if t["kind"] == "build"]}}


class ExecutionTests(unittest.TestCase):
    def setUp(self):
        self.repo = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.repo, True)
        self.out = self.repo / "out"

    def entries(self, reg, ids):
        plan = V.Plan("tests")
        for tid in ids:
            plan.add(tid, "test")
        return V.finalise(reg, plan)

    def run_entries(self, reg, ids, runner=V.subprocess_runner):
        run_dir = self.out / "run"
        run_dir.mkdir(parents=True, exist_ok=True)
        return {r["id"]: r for r in V.execute(self.repo, reg, self.entries(reg, ids), run_dir, runner)}

    def test_build_runs_first_and_its_failure_blocks_dependent_tests(self):
        reg = fixture_registry([
            {"id": "build", "kind": "build", "order": 30, "cmd": [PY, "-c", "import sys; sys.exit(3)"]},
            {"id": "needs_build", "kind": "node", "order": 60, "requires_build": True, "cmd": [PY, "-c", "print('ran')"]},
            {"id": "plain", "kind": "node", "order": 10, "cmd": [PY, "-c", "print('ran')"]}])
        entries = [e["id"] for e in self.entries(reg, ["needs_build", "plain"])]
        self.assertEqual(entries, ["plain", "build", "needs_build"])
        results = self.run_entries(reg, ["needs_build", "plain"])
        self.assertEqual(results["build"]["status"], "FAILED")
        self.assertEqual(results["needs_build"]["status"], "BLOCKED")
        self.assertIsNone(results["needs_build"]["exit_code"])
        self.assertEqual((results["plain"]["status"], results["plain"]["exit_code"]), ("NOT_EXECUTED", None), "nothing else starts after a failed build")

    def test_failure_timeout_missing_program_and_missing_evidence(self):
        reg = fixture_registry([
            {"id": "fails", "kind": "node", "cmd": [PY, "-c", "import sys; print('AssertionError: boom'); sys.exit(1)"]},
            {"id": "slow", "kind": "node", "timeout_s": 1, "cmd": [PY, "-c", "import time; time.sleep(10)"]},
            {"id": "missing", "kind": "node", "cmd": ["no-such-program-deepal-xyz"]},
            {"id": "silent", "kind": "node", "contract": "evidence", "evidence": "PASS:", "cmd": [PY, "-c", "print('done')"]},
            {"id": "counted", "kind": "node", "contract": "evidence", "evidence": "PASS", "count_regex": r"\((\d+) checks\)",
             "cmd": [PY, "-c", "print('PASS (7 checks)')"]}])
        results = self.run_entries(reg, ["fails", "slow", "missing", "silent", "counted"])
        self.assertEqual(results["fails"]["status"], "FAILED")
        self.assertIn("AssertionError: boom", results["fails"]["detail"])
        self.assertEqual(results["slow"]["status"], "FAILED")
        self.assertIn("timed out", results["slow"]["detail"])
        self.assertEqual(results["missing"]["status"], "BLOCKED")
        self.assertEqual(results["silent"]["status"], "UNVERIFIED")
        self.assertEqual((results["counted"]["status"], results["counted"]["count"]), ("PASSED", 7))

    def test_ci_only_checks_are_pending_not_passed(self):
        reg = fixture_registry([{"id": "ci_x", "kind": "ci_only", "scope": "ci-only", "mandatory": False, "ci": True},
                                {"id": "ok", "kind": "node", "cmd": [PY, "-c", "print(1)"]}])
        results = self.run_entries(reg, ["ci_x", "ok"])
        self.assertEqual(results["ci_x"]["status"], "PENDING_CI")
        plan = V.Plan("release")
        summary = V.summarise(plan, self.entries(reg, ["ci_x", "ok"]), list(results.values()), "r", 0.0, "release")
        self.assertTrue(summary["STATUS"].startswith("PASS (LOCAL VALIDATION ONLY"))
        self.assertEqual(summary["PENDING_CI"], 1)

    def test_only_ci_checks_selected_is_not_a_local_pass(self):
        # main() locks the real working tree; use a private lock folder so a run that holds validate.lock does not block this check.
        from unittest import mock
        with mock.patch.object(V, "lock_dir", lambda repo: self.out / "lock"):
            code, text, _ = run_main(["--affected", "--files", "hacs.json", "--output-dir", str(self.out)], runner=never_run)
        self.assertEqual(code, 3)
        self.assertIn("STATUS: PENDING_CI_ONLY", text)

    def test_timeout_stops_child_processes_too(self):
        # The parent starts a child that keeps the output pipe open; the run must still end soon after the timeout.
        child = "import subprocess, sys, time; subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)']); time.sleep(60)"
        reg = fixture_registry([{"id": "tree", "kind": "node", "timeout_s": 2, "cmd": [PY, "-c", child]}])
        import time as _time
        start = _time.perf_counter()
        results = self.run_entries(reg, ["tree"])
        self.assertEqual(results["tree"]["status"], "FAILED")
        self.assertIn("timed out", results["tree"]["detail"])
        self.assertLess(_time.perf_counter() - start, 45)

    def test_report_is_written_and_failed_tests_can_be_rerun(self):
        reg = fixture_registry([{"id": "good", "kind": "node", "cmd": [PY, "-c", "print(1)"]},
                                {"id": "flaky", "kind": "node", "cmd": [PY, "-c", "import sys; sys.exit(1)"]}])
        scaffold(self.repo, reg)
        code, text, _ = run_main(["--repo", str(self.repo), "--tests", "good", "flaky", "--output-dir", str(self.out)])
        self.assertEqual(code, 1)
        self.assertIn("FAILED: flaky", text)
        latest = json.loads((self.out / "latest.json").read_text(encoding="utf-8"))["report"]
        report = json.loads(pathlib.Path(latest).read_text(encoding="utf-8"))
        for key in ("STATUS", "MODE", "RISK", "TESTS_SELECTED", "PASSED", "FAILED", "PENDING_CI", "REPORT_PATH"):
            self.assertIn(key, report["summary"])
        self.assertEqual({r["id"]: r["status"] for r in report["results"]}, {"good": "PASSED", "flaky": "FAILED"})
        calls = []

        def passing(args, cwd, env, timeout, log):
            calls.append(args)
            log.write_text("ok", encoding="utf-8")
            return {"rc": 0, "output": "ok", "error": None, "ms": 1}

        code, text, _ = run_main(["--repo", str(self.repo), "--failed", "--output-dir", str(self.out)], runner=passing)
        self.assertEqual(code, 0)
        self.assertEqual(len(calls), 1, "only the failed test is rerun")
        self.assertIn("covers only 1", text)
        rerun = json.loads(pathlib.Path(json.loads((self.out / "latest.json").read_text(encoding="utf-8"))["report"]).read_text(encoding="utf-8"))
        self.assertEqual(rerun["previous"]["not_rerun"], ["good"])
        self.assertEqual(rerun["previous"]["summary"]["STATUS"], "FAIL")
        broken = json.loads(pathlib.Path(latest).read_text(encoding="utf-8"))
        next(r for r in broken["results"] if r["id"] == "flaky")["id"] = "gone"
        pathlib.Path(latest).write_text(json.dumps(broken), encoding="utf-8")
        code, _, err = run_main(["--repo", str(self.repo), "--failed", "--report", latest, "--output-dir", str(self.out)], runner=passing)
        self.assertEqual(code, 2)
        self.assertIn("no longer exist", err)


def dead_pid():
    proc = subprocess.Popen([PY, "-c", "pass"])
    proc.wait()
    return proc.pid


class AuthorizationTests(unittest.TestCase):
    """An expensive run starts only with the code of its own operation, tree and turn; nothing else is started or recorded."""

    def setUp(self):
        self.repo, self.out = pathlib.Path(tempfile.mkdtemp()), pathlib.Path(tempfile.mkdtemp())
        for folder in (self.repo, self.out, V.lock_dir(self.repo)):
            self.addCleanup(shutil.rmtree, folder, True)
        scaffold(self.repo, fixture_registry([
            {"id": "good", "kind": "node", "cmd": [PY, "good"]}, {"id": "bad", "kind": "node", "cmd": [PY, "bad"]},
            {"id": "suite", "kind": "browser_harness", "cmd": [PY, "suite"]},
            {"id": "slow", "kind": "node", "measured_ms": 200000, "cmd": [PY, "slow"]}]))
        self.calls = []

    def go(self, *args):
        def runner(cmd, cwd, env, timeout, log):
            self.calls.append(cmd[-1])
            log.write_text("ok", encoding="utf-8")
            return {"rc": 1 if cmd[-1] == "bad" else 0, "output": "ok", "error": None, "ms": 1}
        return run_main(["--repo", str(self.repo), "--output-dir", str(self.out), *args], runner=runner)

    def refused(self, *args):
        before = list(self.calls)
        code, _, err = self.go(*args)
        self.assertEqual((code, self.calls), (2, before), err)
        self.assertIn("AUTHORIZATION_REQUIRED", err)
        return re.search(r"--authorize (\S+)", err).group(1)

    def test_a_code_is_good_for_one_operation_one_tree_and_one_run(self):
        self.assertEqual(self.go("--tests", "good")[0], 0, "a small targeted run stays free")
        suite, slow = self.refused("--tests", "suite"), self.refused("--tests", "slow")
        self.refused("--tests", "suite", "--authorize", slow)
        self.refused("--full", "--authorize", suite)
        (self.repo / "custom_components" / "deepal_companion" / "new.py").write_text("x = 1\n", encoding="utf-8")
        self.refused("--tests", "suite", "--authorize", suite)  # the files changed since the code was printed
        suite = self.refused("--tests", "suite")
        self.assertEqual(self.go("--tests", "suite", "--authorize", suite)[0], 0)
        self.assertEqual(self.calls, ["good", "suite"])
        self.refused("--tests", "suite", "--no-reuse", "--authorize", suite)  # used

    def test_every_broad_mode_needs_a_code_and_ci_uses_none_of_them(self):
        small = [{"id": "x", "kind": "node", "scope": "local", "measured_ms": 1}]
        for mode in ("affected", "integration", "backend", "frontend", "full", "release"):
            self.assertIn("broad run", V.authorization_reason(mode, small, {}, {}, False))
        self.assertIn("--escalate", V.authorization_reason("focused", small, {}, {}, True))
        self.assertIsNone(V.authorization_reason("focused", small, {}, {}, False))
        workflow = (ROOT / ".github/workflows/validate.yml").read_text(encoding="utf-8")
        self.assertEqual(re.findall(r"validate\.py (.*)", workflow), ["--check-registry"], "CI starts its suites directly")

    def test_status_shows_what_is_owed_and_an_interrupted_run(self):
        self.go("--tests", "good", "bad")
        code, text, _ = self.go("--status")
        self.assertEqual(code, 1)
        self.assertIn("owed, FAILED (1): bad", text)
        latest = pathlib.Path(json.loads((self.out / "latest.json").read_text(encoding="utf-8"))["report"])
        latest.write_text(json.dumps({**json.loads(latest.read_text(encoding="utf-8")), "partial": True}), encoding="utf-8")
        code, text, _ = self.go("--status")
        self.assertEqual(code, 1)
        self.assertIn("STATUS: INTERRUPTED", text)


class BudgetTests(unittest.TestCase):
    """--focused runs what fits the time budget of the change and lists the rest as PENDING, never as passed."""

    def fit(self, path, failures=(), ledger=None):
        plan = V.Plan("affected")
        plan.level = "focused"
        V.select(ROOT, REGISTRY, [{"path": path, "change": "modified", "source": "test"}], plan)
        for tid in failures:
            plan.add(tid, "failed before")
            plan.known_failures.add(tid)
        wanted, budget = set(plan.ids), V.budget_of(plan)
        entries = V.finalise(REGISTRY, plan)
        run, late = V.fit_budget(REGISTRY, plan, wanted, entries, {}, ledger or {}, budget)
        self.assertEqual({e["id"] for e in entries} - {e["id"] for e in run + late}, set(), "every selected check runs or is PENDING")
        self.assertLessEqual(sum(V.estimate_ms(e, ledger) for e in run), budget[2] * 1000)
        self.assertEqual([e["id"] for e in run if e["kind"] in V.WHOLE_SUITES], [])
        return plan, budget, {e["id"]: e["kind"] for e in run}, {e["id"] for e in late}

    def test_a_css_change_runs_no_python_suite_and_keeps_the_rest_pending(self):
        plan, budget, run, late = self.fit("source/styles/card-tiles.css")
        self.assertEqual((budget, plan.escalations), (("style", 60, 120), []))
        self.assertIn("build", run)
        self.assertIn("browser_default", late)
        _, wide = plan_for("source/styles/card-tiles.css")
        self.assertIn("browser_default", wide, "--affected still selects it")

    def test_a_translation_runs_no_unrelated_browser_check(self):
        _, budget, run, _ = self.fit(FE + "lang/el.js")
        self.assertEqual(budget[1:], (30, 60))
        self.assertIn("test_language", run)
        self.assertEqual([i for i, kind in run.items() if kind.startswith("browser")], ["browser_LANG_ONLY"])

    def test_a_backend_change_runs_its_own_tests_and_no_browser_check(self):
        _, budget, run, _ = self.fit("custom_components/deepal_companion/refuel.py")
        self.assertEqual(budget[1:], (180, 180))
        self.assertIn("py:test_refuelling", run)
        self.assertEqual([i for i, kind in run.items() if kind.startswith("browser")], [])

    def test_a_known_failure_runs_before_the_nearest_checks(self):
        _, _, run, _ = self.fit("source/styles/card-tiles.css", ["browser_CONTROL_CENTER_GROUP_charge"])
        self.assertIn("browser_CONTROL_CENTER_GROUP_charge", run)

    def test_a_recorded_duration_replaces_the_registry_figure(self):
        test = {"id": "x", "kind": "node", "measured_ms": 9000}
        self.assertEqual((V.estimate_ms(test), V.estimate_ms(test, {"passed": {"x": {"duration_ms": 40}}})), (9000, 40))

    def test_a_run_with_pending_checks_is_partial_and_never_a_pass(self):
        tests = V.by_id(REGISTRY)
        done = {"id": "test_language", "status": "PASSED", "duration_ms": 1}
        results = [done, *V.pending_rows([tests["browser_default"]], ("style", 60, 120))]
        summary = V.summarise(V.Plan("affected"), [tests["test_language"]], results, "r", 0.0, "affected")
        self.assertEqual((summary["STATUS"], summary["PASSED"], summary["PENDING"]), ("PARTIAL", 1, 1))

    def test_restamped_and_built_files_select_only_the_revision_check(self):
        plan = V.Plan("affected")
        plan.level = "focused"
        changes = [{"path": FE + "companion-panel.js", "change": "modified", "revision_only": True},
                   {"path": "source/styles/card-tiles.css", "change": "modified"},
                   {"path": FE + "companion-card.js", "change": "modified"}, {"path": FE + "companion-card.js.gz", "change": "modified"}]
        self.assertEqual([c["path"] for c in V.iteration_inputs(changes, plan)], ["source/styles/card-tiles.css"])
        self.assertIn("test_asset_revision", plan.ids)
        self.assertTrue(plan.build_required)

    def test_what_is_owed_ends_only_with_a_real_pass(self):
        ledger = {}
        update = lambda trusted, *rows: V.update_open(REGISTRY, ledger, [{"id": i, "status": s} for i, s in rows], "r", trusted)
        update(True, ("browser_CONTROL_CENTER_GROUP_charge", "PENDING"), ("test_language", "FAILED"), ("test_curve", "NOT_EXECUTED"))
        update(True, ("test_language", "PENDING"))
        self.assertEqual({t: o["status"] for t, o in ledger["open"].items()},
                         {"browser_CONTROL_CENTER_GROUP_charge": "PENDING", "test_language": "FAILED", "test_curve": "NOT_EXECUTED"})
        update(False, ("test_language", "PASSED"))
        self.assertIn("test_language", ledger["open"], "files moved during the run: its pass proves nothing")
        update(True, ("test_language", "PASSED"), ("browser_CONTROL_CENTER_ONLY", "PASSED"))
        self.assertEqual(sorted(ledger["open"]), ["test_curve"], "the whole module contains its group")


class SideBySideTests(unittest.TestCase):
    """After the build every check runs beside others, the long ones in parts; a failure counts only when it repeats alone."""
    WAIT = ("import pathlib, sys, time\n"
            "me, other = map(pathlib.Path, sys.argv[1:3])\nme.write_text('here')\nuntil = time.time() + 20\n"
            "while not other.exists():\n    time.sleep(0.05)\n    assert time.time() < until, 'the other check never ran'\n")

    setUp, entries = ExecutionTests.setUp, ExecutionTests.entries

    def go(self, reg, ids, runner=V.subprocess_runner, jobs=3, **more):
        run_dir = self.out / "run"
        run_dir.mkdir(parents=True, exist_ok=True)
        return V.execute(self.repo, reg, self.entries(reg, ids), run_dir, runner, jobs=jobs, **more)

    def recorder(self, fail=lambda name, go: False):
        """A runner that notes the order and how many checks were alive; `fail(name, go)` says which attempt fails."""
        self.ran, self.limits, self.alive, self.most, guard = [], {}, 0, 0, threading.Lock()

        def runner(args, cwd, env, timeout, log):
            name = args[-1] + ("." + env["X_PART"] if env.get("X_PART") else "")
            with guard:
                self.ran.append(name)
                attempt = self.ran.count(name)
                self.limits[name, attempt] = timeout
                self.alive += 1
                self.most = max(self.most, self.alive)
            time.sleep(0.15)
            with guard:
                self.alive -= 1
            bad = fail(name, attempt)
            log.write_text(f"{name} {attempt}", encoding="utf-8")
            return {"rc": 1 if bad else 0, "output": "AssertionError" if bad else "ok", "error": None, "ms": 150}
        return runner

    def rows(self, *names, **extra):
        return [{"id": n, "kind": "node", "order": 50 + i, "cmd": [PY, n], **extra.get(n, {})} for i, n in enumerate(names)]

    def test_checks_really_run_at_the_same_time(self):
        a, b = str(self.repo / "a"), str(self.repo / "b")
        reg = fixture_registry([{"id": "long", "kind": "node", "cmd": [PY, "-c", self.WAIT, a, b]},
                                {"id": "short", "kind": "node", "cmd": [PY, "-c", self.WAIT, b, a]}])
        self.assertEqual({r["id"]: r["status"] for r in self.go(reg, ["long", "short"])}, {"long": "PASSED", "short": "PASSED"})

    def test_never_more_than_the_given_number_and_the_longest_first(self):
        rows = self.rows("a", "b", "c", "d", a={"measured_ms": 1}, b={"measured_ms": 9}, c={"measured_ms": 5}, d={"measured_ms": 7})
        for jobs, most in ((2, 2), (1, 1)):
            with self.subTest(jobs=jobs):
                self.assertEqual(len(self.go(fixture_registry(rows), ["a", "b", "c", "d"], self.recorder(), jobs)), 4)
                self.assertEqual(self.most, most)
                self.assertEqual(self.ran[:1] if jobs == 2 else self.ran, ["b"] if jobs == 2 else ["a", "b", "c", "d"])

    PARTS = {"parts": {"env": "X_PART", "each": {"one": 3000, "two": 2000, "three": 1000}}}

    def test_a_check_in_parts_is_one_check_with_one_result(self):
        reg = fixture_registry(self.rows("s1", "a", s1=self.PARTS))
        results = {r["id"]: r for r in self.go(reg, ["s1", "a"], self.recorder())}
        self.assertEqual(sorted(self.ran), ["a", "s1.one", "s1.three", "s1.two"])
        self.assertEqual((len(results), results["s1"]["status"], results["s1"]["duration_ms"]), (2, "PASSED", 450))
        self.assertEqual(list(results["s1"]["parts"]), ["one", "two", "three"])
        text = pathlib.Path(results["s1"]["log"]).read_text(encoding="utf-8")
        self.assertTrue(all(f"===== part {name}: PASSED" in text for name in ("one", "two", "three")))

    def test_only_the_failed_part_is_repeated_and_one_failed_part_fails_the_check(self):
        for real in (False, True):
            with self.subTest(real=real):
                reg = fixture_registry(self.rows("s1", "a", s1=self.PARTS))
                rec = {r["id"]: r for r in self.go(reg, ["s1", "a"], self.recorder(lambda n, go: n == "s1.two" and (real or go == 1)))}["s1"]
                self.assertEqual((rec["status"], rec["repeated"]), ("FAILED" if real else "PASSED", True))
                self.assertEqual({n: self.ran.count(n) for n in self.ran}, {"s1.one": 1, "s1.two": 2, "s1.three": 1, "a": 1})
                self.assertIn("part two" if real else "s1.two", rec["detail"])

    def test_every_part_must_show_its_own_proof(self):
        parts = {"parts": {**self.PARTS["parts"], "evidence": "done {part}"}, "contract": "evidence", "evidence": "all done"}

        def runner(args, cwd, env, timeout, log):
            part = env.get("X_PART", "")
            return {"rc": 0, "output": "all done" if part == "two" else f"done {part}", "error": None, "ms": 1}
        rec = self.go(fixture_registry(self.rows("s1", s1=parts)), ["s1"], runner)[0]
        self.assertEqual((rec["status"], rec["parts"]["two"]["status"], rec["parts"]["one"]["status"]), ("UNVERIFIED", "UNVERIFIED", "PASSED"))

    def test_one_at_a_time_runs_the_whole_check_without_parts(self):
        self.go(fixture_registry(self.rows("s1", "a", s1=self.PARTS)), ["s1", "a"], self.recorder(), jobs=1)
        self.assertEqual(self.ran, ["s1", "a"])

    def test_the_build_ends_before_anything_runs_beside_it(self):
        reg = fixture_registry(self.rows("s1", "build", "a", build={"kind": "build"}))
        self.go(reg, ["s1", "a", "build"], self.recorder())
        self.assertEqual(self.ran[0], "build")

    def test_a_failed_build_starts_nothing_else(self):
        reg = fixture_registry(self.rows("s1", "build", "a", build={"kind": "build"}, s1={"requires_build": True}))
        results = {r["id"]: r["status"] for r in self.go(reg, ["s1", "a", "build"], self.recorder(lambda n, go: n == "build"))}
        self.assertEqual(results, {"build": "FAILED", "s1": "BLOCKED", "a": "NOT_EXECUTED"})
        self.assertEqual(self.ran, ["build"], "nothing starts after a failed build")

    def test_a_check_that_only_fails_beside_others_passes_alone_and_says_so(self):
        for name in ("s1", "a"):
            with self.subTest(name):
                results = self.go(fixture_registry(self.rows("s1", "a")), ["s1", "a"], self.recorder(lambda n, go: n == name and go == 1))
                rec = {r["id"]: r for r in results}[name]
                self.assertEqual((rec["status"], rec["repeated"], len(results)), ("PASSED", True, 2))
                self.assertIn("passed alone", rec["detail"])
                self.assertEqual((self.out / "run" / f"{name}.beside.log").read_text(encoding="utf-8"), f"{name} 1")
                self.assertEqual(self.limits[name, 1], 2 * self.limits[name, 2], "more time beside others, the normal limit alone")

    def test_a_failed_quick_check_stops_the_run_before_the_long_checks(self):
        extra = {"q": {"kind": "internal", "internal": "registry"}, "r": {"kind": "internal", "internal": "revision"}}
        reg = fixture_registry(self.rows("s1", "a", "q", "r", **extra))
        with mock.patch.object(V, "check_registry", lambda *a: ["a test is not registered"]), mock.patch.object(V, "revision_mismatches", lambda *a: []):
            results = {r["id"]: r for r in self.go(reg, ["s1", "a", "q", "r"], self.recorder())}
        self.assertEqual({k: r["status"] for k, r in results.items()}, {"q": "FAILED", "r": "PASSED", "s1": "NOT_EXECUTED", "a": "NOT_EXECUTED"})
        self.assertIn("q failed first", results["a"]["detail"])
        self.assertEqual(self.ran, [], "every quick check reports, no long one starts")

    def test_nothing_is_repeated_once_a_check_has_failed_on_its_own(self):
        rows = self.rows("s1", "a", "b")
        results = {r["id"]: r for r in self.go(fixture_registry(rows), ["s1", "a", "b"], self.recorder(lambda n, go: n in ("s1", "a")))}
        self.assertEqual(sorted(self.ran.count(n) for n in ("s1", "a")), [1, 2], "the first repeat fails alone, so the second is left out")
        self.assertEqual((results["s1"]["status"], results["a"]["status"], results["b"]["status"]), ("FAILED", "FAILED", "PASSED"))
        self.assertTrue(any("not repeated" in (results[n]["detail"] or "") for n in ("s1", "a")))

    def test_a_long_check_is_not_repeated_automatically(self):
        reg = fixture_registry(self.rows("s1", "a", s1={"measured_ms": 200000}))
        results = {r["id"]: r for r in self.go(reg, ["s1", "a"], self.recorder(lambda n, go: n == "s1" and go == 1))}
        self.assertEqual((results["s1"]["status"], self.ran.count("s1")), ("FAILED", 1), "its first failure stands; --failed retries its smallest part")
        self.assertIn("too long to repeat", results["s1"]["detail"])

    def test_a_real_failure_stays_a_failure(self):
        results = {r["id"]: r for r in self.go(fixture_registry(self.rows("s1", "a")), ["s1", "a"], self.recorder(lambda n, go: n == "s1"))}
        self.assertEqual((results["s1"]["status"], results["s1"]["repeated"], self.ran.count("s1")), ("FAILED", True, 2))
        self.assertEqual((results["a"]["status"], self.ran.count("a")), ("PASSED", 1))

    def test_the_number_at_the_same_time_follows_processors_memory_and_the_option(self):
        gb = V.PARALLEL_MEMORY_GB
        for free, cpus, wanted, expected in ((None, 16, None, 1), (0.5, 16, None, 1), (2 * gb, 16, None, 2), (64, 16, None, V.PARALLEL_MOST),
                                             (64, 4, None, 4), (64, None, None, 1), (64, 16, 3, 3), (gb, 16, 3, 1), (64, 2, 8, 8)):
            with self.subTest(free=free, cpus=cpus, wanted=wanted), mock.patch.object(V, "free_memory_gb", lambda: free), mock.patch.object(V.os, "cpu_count", lambda: cpus):
                self.assertEqual(V.jobs_for(wanted), expected)

    def test_a_check_alone_has_its_normal_limit_and_a_reused_one_does_not_start(self):
        self.go(fixture_registry(self.rows("s1")), ["s1"], self.recorder())
        self.assertEqual((self.ran, self.limits["s1", 1]), (["s1"], 60))
        self.go(fixture_registry(self.rows("s1", "a")), ["s1", "a"], self.recorder(), reuse={"s1": {"run_id": "r", "at": "t"}})
        self.assertEqual(self.ran, ["a"])

    def test_a_crash_inside_the_thread_is_a_failure_not_a_lost_check(self):
        def runner(args, cwd, env, timeout, log):
            if args[-1] == "s1":
                raise RuntimeError("no result")
            log.write_text("ok", encoding="utf-8")
            return {"rc": 0, "output": "ok", "error": None, "ms": 1}
        with self.assertRaises(RuntimeError):  # it crashes alone as well: the run stops, as it always did
            self.go(fixture_registry(self.rows("s1", "a")), ["s1", "a"], runner)

    def test_an_interruption_stops_every_running_check(self):
        lock = self.repo / "x.lock"
        reg = fixture_registry([{"id": n, "kind": "node", "cmd": [PY, "-c", "import time; time.sleep(60)", n]} for n in ("s1", "s2", "a")])
        pids = []

        def runner(args, cwd, env, timeout, log):
            if args[-1] != "a":
                return V.subprocess_runner(args, cwd, env, timeout, log)
            until = time.time() + 20
            while len(pids) < 2 and time.time() < until:
                pids[:] = [json.loads(p.read_text(encoding="utf-8") or "{}").get("pid") for p in self.repo.glob("x.lock.*" + V.CHILD_SUFFIX)]
                time.sleep(0.05)
            raise KeyboardInterrupt

        with mock.patch.dict(os.environ, {V.CHILD_ENV: str(lock) + V.CHILD_SUFFIX}), self.assertRaises(KeyboardInterrupt):
            self.go(reg, ["s1", "s2", "a"], runner)
        self.assertEqual(len(set(pids)), 2, "each check keeps its own record")
        self.assertFalse(any(V.pid_alive(pid) for pid in pids))
        self.assertEqual(list(self.repo.glob("x.lock*")), [])

    def test_a_killed_run_leaves_records_for_every_check(self):
        lock, kids = self.repo / "x.lock", [subprocess.Popen([PY, "-c", "import time; time.sleep(60)"]) for _ in range(2)]
        for number, kid in enumerate(kids):
            self.addCleanup(lambda k=kid: (k.poll() is None and k.kill(), k.wait(30)))
            lock.with_name(f"x.lock.s{number}" + V.CHILD_SUFFIX).write_text(json.dumps({"pid": kid.pid, "pid_created": V.process_start_time(kid.pid)}), encoding="utf-8")
        self.assertIn(V.stop_orphan_child(lock), [k.pid for k in kids])
        for kid in kids:
            kid.wait(30)
        self.assertEqual(list(self.repo.glob("x.lock*")), [])

    def test_free_memory_is_read_on_this_computer(self):
        self.assertGreater(V.free_memory_gb(), 0)

    def test_every_mode_runs_side_by_side_except_with_the_option(self):
        seen = []

        def fake(*args, **kwargs):
            seen.append(kwargs["jobs"])
            raise V.UsageError("stop here")
        for extra in (["--full"], ["--release"], ["--tests", "test_language"], ["--release", "--one-at-a-time"], ["--full", "--jobs", "2"]):
            with mock.patch.object(V, "execute", fake), mock.patch.object(V, "lock_dir", lambda repo: self.out / "lock"), \
                    mock.patch.object(V, "free_memory_gb", lambda: 64.0), mock.patch.object(V.os, "cpu_count", lambda: 4):
                run_main(authorized(["--output-dir", str(self.out), *extra]))
        self.assertEqual(seen, [4, 4, 4, 1, 2])

    def test_a_part_that_nobody_runs_is_reported(self):
        def problems(change):
            reg = json.loads(json.dumps(REGISTRY))
            change(reg, V.by_id(reg))
            return " ".join(V.part_problems(ROOT, reg) + V.check_ci(ROOT, reg))
        self.assertEqual(problems(lambda reg, t: None), "")
        self.assertIn("browser_default: the parts", problems(lambda reg, t: t["browser_default"]["parts"]["each"].pop("miles")))
        self.assertIn("CI runs the parts", problems(lambda reg, t: t["browser_default"]["parts"]["each"].pop("miles")))
        self.assertIn("browser_CONTROL_CENTER_ONLY: the parts", problems(lambda reg, t: t["browser_CONTROL_CENTER_ONLY"]["parts"]["each"].pop("ios")))
        self.assertIn("py_unittest: the parts", problems(lambda reg, t: t["py_unittest"]["parts"]["each"].pop("rest")))
        self.assertIn("names test_departure twice", problems(lambda reg, t: reg["python_parts"]["release"].append("test_departure")))
        self.assertIn("test_gone, which has no test file", problems(lambda reg, t: reg["python_parts"]["slow"].append("test_gone")))

    def test_the_python_parts_together_are_the_whole_suite(self):
        spec = importlib.util.spec_from_file_location("deepal_run_python_parts", ROOT / "scripts" / "run_python_tests.py")
        R = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(R)
        every = {path.stem for path in (ROOT / "tests").glob("test_*.py")}
        runs = [every - R.modules_outside(ROOT, part) for part in (*REGISTRY["python_parts"], "rest")]
        self.assertEqual((set().union(*runs), sum(map(len, runs))), (every, len(every)))
        with self.assertRaises(SystemExit):
            R.modules_outside(ROOT, "typo")


class VisualClassificationTests(unittest.TestCase):
    """A reduced (VISUAL) selection only for a change proven to touch static style text; everything else stays full."""

    BASE = ("const DEFAULTS = { a: 1 };\n"
            "const CSS = `\n.tile { color: red; }\n.pt.en .pr { width: 10px; }\n.x { top: ${GAP}px; }\n`;\n"
            "const SETTINGS_CSS = `\n.s { margin: 0; }\n`;\n"
            "function render() { return `<b>${DEFAULTS.a}</b>`; }\n")

    def setUp(self):
        self.repo = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.repo, True)
        (self.repo / "source").mkdir()
        self.reg = json.loads((ROOT / "scripts" / "test-registry.json").read_text(encoding="utf-8"))

    def classify(self, new, base=BASE, snapshot_text=True):
        import hashlib
        path = self.repo / "source" / "card.js"
        path.write_bytes(new.encode())
        snap = {"files": {"source/card.js": hashlib.sha256(base.encode()).hexdigest()}}
        if snapshot_text:
            snap["texts"] = {"source/card.js": base}
        new_hashes = {"source/card.js": hashlib.sha256(new.encode()).hexdigest()}
        change = {"path": "source/card.js", "change": "modified", "source": "snapshot"}
        return V.visual_change(self.repo, self.reg, snap, snap["files"], new_hashes, change)

    def plan_ids(self, classification):
        plan = V.Plan("affected")
        change = {"path": "source/card.js", "change": "modified", "source": "snapshot"}
        if classification:
            change["classification"] = classification
        V.select(ROOT, self.reg, [change], plan)
        return [e["id"] for e in V.finalise(self.reg, plan)]

    def test_energy_tile_style_change_is_visual(self):
        self.assertTrue(str(self.classify(self.BASE.replace("width: 10px", "width: 12px"))).startswith("VISUAL"))
        self.assertTrue(self.classify(self.BASE.replace(".s { margin: 0; }", ".s { margin: 0; }\n.s b { opacity: .8; }")))

    def test_anything_beyond_static_style_text_is_not_visual(self):
        cases = {
            "logic outside the literal": self.BASE.replace("a: 1", "a: 2"),
            "mixed style and logic": self.BASE.replace("width: 10px", "width: 12px").replace("a: 1", "a: 2"),
            "changed interpolation": self.BASE.replace("${GAP}", "${GAP * 2}"),
            "new interpolation": self.BASE.replace("color: red", "color: ${c}"),
            "duplicated interpolation line": self.BASE.replace(".x { top: ${GAP}px; }", ".x { top: ${GAP}px; }\n.x { top: ${GAP}px; }"),
            "literal closed early": self.BASE.replace("color: red; }", "color: red; }`; doSomething(); const Z = `"),
            "markup in a style literal": self.BASE.replace("color: red;", "color: red; } </style><script>x()</script><style> .q {"),
            "markup template change": self.BASE.replace("<b>", "<i>"),
        }
        for name, new in cases.items():
            with self.subTest(name):
                self.assertIsNone(self.classify(new))

    def test_no_baseline_text_or_wrong_baseline_is_not_visual(self):
        new = self.BASE.replace("width: 10px", "width: 12px")
        self.assertIsNone(self.classify(new, snapshot_text=False), "--files / --base runs have no baseline text")
        self.assertIsNone(self.classify(new, base=self.BASE + "\n"), "baseline text must match the snapshot hash")

    def test_visual_drops_only_the_backend_group(self):
        full, visual = self.plan_ids(None), self.plan_ids("VISUAL: test")
        self.assertEqual(self.reg["visual_classification"]["files"]["source/card.js"]["drop_when_visual"], ["generated_config"])
        self.assertFalse({"py_unittest", "py_backend"} & set(full + visual), "unchanged generated config: no backend tests")
        self.assertLessEqual(set(full) - set(visual), {"py_backend"}, "build, frontend and browser checks all stay")
        self.assertIn("build", visual)

    def test_release_and_full_keep_every_check(self):
        for mode in ("--full", "--release"):
            with self.subTest(mode):
                code, text, _ = run_main(["--repo", str(ROOT), mode, "--plan"], runner=never_run)
                self.assertEqual(code, 0, text)
                self.assertIn("py_unittest", text)


STATS = "source/companion-stats.js"
BUNDLE = "custom_components/deepal_companion/frontend/companion-card.js"
STATS_CSS = "source/styles/statistics.css"


class ComponentSelectionTests(unittest.TestCase):
    """Component-aware development selection: narrow only for proven component-local changes; everything else stays broad."""

    def ids(self, changes, registry=REGISTRY, mode="affected"):
        plan = V.Plan(mode)
        V.select(ROOT, registry, [dict({"change": "modified", "source": "test"}, **c) for c in changes], plan)
        return plan, [e["id"] for e in V.finalise(registry, plan)]

    def broad(self, *paths):
        return set(plan_for(*paths)[1])

    def test_statistics_only_selects_its_tests_and_the_build(self):
        plan, ids = self.ids([{"path": STATS}])
        self.assertEqual(plan.components, ["statistics"])
        comp = REGISTRY["components"]["statistics"]
        self.assertTrue(set(comp["tests"] + comp["integration"]) <= set(ids))
        self.assertTrue(set(REGISTRY["groups"]["build_pipeline"]) <= set(ids))
        self.assertIn("registry_check", ids)
        self.assertLess(len(ids), 12)
        for unrelated in ("browser_default", "browser_CHARGE_TARGET_ONLY", "browser_NOTIFY_FEATURES_ONLY", "test_curve", "py_unittest"):
            self.assertNotIn(unrelated, ids)

    def test_proven_generated_bundle_keeps_the_component_scope(self):
        label = "GENERATED: built from statistics"
        _, ids = self.ids([{"path": STATS}, {"path": BUNDLE, "classification": label}, {"path": BUNDLE + ".gz", "classification": label}])
        self.assertEqual(set(ids), set(self.ids([{"path": STATS}])[1]))

    def test_unproven_or_foreign_generated_bundle_escalates(self):
        for name, extra in {"manual edit (no proof)": {"path": BUNDLE},
                            "proof for another component": {"path": BUNDLE, "classification": "GENERATED: built from refuel"},
                            "generated only": None}.items():
            with self.subTest(name):
                changes = [{"path": BUNDLE}] if extra is None else [{"path": STATS}, extra]
                plan, ids = self.ids(changes)
                self.assertEqual(plan.components, [])
                self.assertIn("browser_default", ids)

    def test_shared_card_ui_or_backend_change_escalates(self):
        for other in ("source/card.js", "source/companion-ui.js", "custom_components/deepal_companion/pricing.py", "scripts/build.cjs",
                      "custom_components/deepal_companion/frontend/lang/de.js", "weird/unknown.xyz"):
            with self.subTest(other):
                plan, ids = self.ids([{"path": STATS}, {"path": other}])
                self.assertEqual(plan.components, [])
                self.assertTrue(self.broad(STATS, other) <= set(ids), "the existing broad selection for both files is kept")

    def test_unmapped_component_sources_stay_conservative(self):
        for rel in ("source/companion-charge-curve.js", "source/energy.js"):
            with self.subTest(rel):
                plan, ids = self.ids([{"path": rel}])
                self.assertEqual(plan.components, [])
                self.assertIn("browser_default", ids)

    def test_feature_components_narrow_to_their_own_scope(self):
        for rel, component in (("source/companion-refuel.js", "refuelling"), ("source/companion-charge-prompt.js", "charge-prompt"),
                               ("source/companion-charge-cost.js", "charging-costs"), ("source/companion-info-tiles.js", "information-tiles"),
                               ("source/companion-notification-card.js", "notification-card"),
                               ("source/companion-climate.js", "climate"),
                               ("source/companion-vehicle-view.js", "vehicle-view")):
            with self.subTest(rel):
                plan, ids = self.ids([{"path": rel}])
                self.assertEqual(plan.components, [component])
                self.assertNotIn("browser_default", ids)

    def test_added_or_deleted_component_source_is_not_narrowed(self):
        for change in ("added", "deleted"):
            with self.subTest(change):
                self.assertEqual(self.ids([{"path": STATS, "change": change}])[0].components, [])

    def test_several_components_select_the_union_once(self):
        reg = json.loads(json.dumps(REGISTRY))
        reg["components"]["curve-test"] = {"sources": ["source/companion-charge-curve.js"], "tests": ["test_range", "browser_MEMORY_ONLY"],
                                           "requires_build": True}
        plan, ids = self.ids([{"path": STATS}, {"path": "source/companion-charge-curve.js"}], registry=reg)
        self.assertEqual(plan.components, ["curve-test", "statistics"])
        self.assertIn("browser_MEMORY_ONLY", ids)
        self.assertEqual(len(ids), len(set(ids)))

    def test_invalid_map_never_narrows_and_is_reported(self):
        bad = {
            "unknown test id": {"tests": ["no_such_test"]},
            "missing source": {"sources": ["source/missing.js"]},
            "shared file owned": {"sources": ["source/card.js"]},
            "empty tests": {"tests": []},
            "wrong type": {"sources": "source/companion-stats.js"},
            "unknown key": {"skip_everything": True},
            "missing dependency": {"backend": ["custom_components/deepal_companion/nothing.py"]},
        }
        for name, patch in bad.items():
            with self.subTest(name):
                reg = json.loads(json.dumps(REGISTRY))
                reg["components"]["statistics"].update(patch)
                self.assertTrue(V.component_problems(ROOT, reg))
                plan, ids = self.ids([{"path": STATS}], registry=reg)
                self.assertEqual(plan.components, [])
                self.assertIn("browser_default", ids)
        reg = json.loads(json.dumps(REGISTRY))
        reg["components"]["twin"] = dict(reg["components"]["statistics"])
        self.assertTrue(any("already owned" in p for p in V.component_problems(ROOT, reg)), "ambiguous ownership")

    def test_charging_controls_only_selects_its_tests(self):
        cc, label = "source/companion-charging-controls.js", "GENERATED: built from charging-controls"
        plan, ids = self.ids([{"path": cc}, {"path": BUNDLE, "classification": label}, {"path": BUNDLE + ".gz", "classification": label}])
        self.assertEqual(plan.components, ["charging-controls"])
        comp = REGISTRY["components"]["charging-controls"]
        self.assertTrue(set(comp["tests"] + comp["integration"]) <= set(ids))
        self.assertNotIn("browser_default", ids)
        self.assertNotIn("browser_STAT_ONLY", ids, "statistics tests are not selected for a charging change")
        for other in ("source/card.js", "source/companion-design.js", "custom_components/deepal_companion/charger_limit.py"):
            with self.subTest(other):
                self.assertEqual(self.ids([{"path": cc}, {"path": other}])[0].components, [])
        both = self.ids([{"path": cc}, {"path": STATS}])
        self.assertEqual(both[0].components, ["charging-controls", "statistics"])
        self.assertIn("browser_STAT_ONLY", both[1])

    def test_energy_tile_only_selects_its_tests(self):
        et, label = "source/companion-energy-tile.js", "GENERATED: built from energy-tile"
        plan, ids = self.ids([{"path": et}, {"path": BUNDLE, "classification": label}, {"path": BUNDLE + ".gz", "classification": label}])
        self.assertEqual(plan.components, ["energy-tile"])
        comp = REGISTRY["components"]["energy-tile"]
        self.assertTrue(set(comp["tests"] + comp["integration"]) <= set(ids))
        self.assertNotIn("browser_default", ids)
        for other in ("source/card.js", "source/companion-design.js"):
            with self.subTest(other):
                self.assertEqual(self.ids([{"path": et}, {"path": other}])[0].components, [], "shared edits escalate")
        both = self.ids([{"path": et}, {"path": "source/companion-charging-controls.js"}])
        self.assertEqual(both[0].components, ["charging-controls", "energy-tile"], "two mapped components: the union of their checks")
        self.assertIn("browser_CHARGER_CARD_ONLY", both[1])

    def test_real_map_is_valid(self):
        self.assertEqual(V.component_problems(ROOT, REGISTRY), [])

    def test_full_and_release_ignore_components(self):
        for mode in ("--full", "--release"):
            with self.subTest(mode):
                code, text, _ = run_main(["--repo", str(ROOT), mode, "--plan"], runner=never_run)
                self.assertEqual(code, 0, text)
                self.assertIn("COMPONENT_SCOPE: none", text)
                self.assertIn("browser_default", text)
                self.assertIn("py_unittest", text)

    def test_backend_selection_is_unchanged_by_components(self):
        reg = {k: v for k, v in REGISTRY.items() if k != "components"}
        for rel in ("custom_components/deepal_companion/pricing.py", "custom_components/deepal_companion/car_log.py"):
            with self.subTest(rel):
                self.assertEqual(self.ids([{"path": rel}])[1], self.ids([{"path": rel}], registry=reg)[1])


class StyleFragmentSelectionTests(unittest.TestCase):
    """Card source fragments (source/styles, source/core, source/ui): only component-owned style files narrow; shared styles,
    JavaScript fragments, mixed or unproven changes and invalid maps keep the broad selection."""

    OWNED = {"source/styles/statistics.css": "statistics", "source/styles/info-tiles.css": "information-tiles",
             "source/styles/settings.css": "settings", "source/styles/card-trips.css": "trips", "source/styles/card-departure.css": "departure", "source/styles/card-xmas.css": "xmas", "source/styles/card-costumes.css": "xmas"}

    def ids(self, changes, registry=REGISTRY):
        return ComponentSelectionTests.ids(self, changes, registry)

    def fragments(self, folder, ext):
        return sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / "source" / folder).glob("*" + ext))

    def test_component_owned_style_fragments_narrow(self):
        for rel, component in self.OWNED.items():
            with self.subTest(rel):
                plan, ids = self.ids([{"path": rel}])
                self.assertEqual(plan.components, [component])
                comp = REGISTRY["components"][component]
                self.assertTrue(set(comp["tests"] + comp["integration"]) <= set(ids))
                self.assertTrue(set(REGISTRY["groups"]["build_pipeline"]) <= set(ids))
                for unrelated in ("browser_default", "py_unittest", "vehicle_view"):
                    self.assertNotIn(unrelated, ids)
        self.assertIn("charge_plan_full", self.ids([{"path": "source/styles/info-tiles.css"}])[1], "Cockpit/Ultra tiles")

    def test_shared_and_geometry_style_fragments_stay_broad(self):
        shared = [r for r in self.fragments("styles", ".css") if r not in self.OWNED]
        self.assertIn("source/styles/card-vehicle.css", shared)
        for rel in shared:
            with self.subTest(rel):
                plan, ids = self.ids([{"path": rel}])
                self.assertEqual(plan.components, [])
                self.assertEqual(plan.risk, "high")
                self.assertTrue(set(REGISTRY["groups"]["frontend_all"]) <= set(ids))
                self.assertIn("vehicle_view", ids, "vehicle geometry and layer regression")
                self.assertNotIn("py_unittest", ids, "static CSS never feeds defaults or the backend")

    def test_owned_style_plus_other_change_escalates(self):
        for other in ("source/styles/card-dialogs.css", "source/card.js", "source/ui/icons.js", "source/energy.js",
                      "source/companion-ui.js", BUNDLE):
            with self.subTest(other):
                plan, ids = self.ids([{"path": STATS_CSS}, {"path": other}])
                self.assertEqual(plan.components, [])
                self.assertIn("browser_default", ids)

    def test_new_or_unowned_style_file_is_not_narrowed(self):
        for change in ({"path": "source/styles/new-part.css", "change": "added"}, {"path": STATS_CSS, "change": "added"}):
            with self.subTest(change["path"]):
                plan, ids = self.ids([change])
                self.assertEqual(plan.components, [])
                self.assertTrue(set(REGISTRY["groups"]["frontend_all"]) <= set(ids))

    def test_invalid_style_ownership_never_narrows(self):
        for name, patch in {"shared fragment owned": ["source/styles/card-dialogs.css"],
                            "JavaScript fragment owned": ["source/core/defaults.js"],
                            "missing fragment": ["source/styles/missing.css"]}.items():
            with self.subTest(name):
                reg = json.loads(json.dumps(REGISTRY))
                reg["components"]["statistics"]["sources"] = reg["components"]["statistics"]["sources"] + patch
                self.assertTrue(V.component_problems(ROOT, reg))
                self.assertEqual(self.ids([{"path": STATS_CSS}], registry=reg)[0].components, [])
        reg = json.loads(json.dumps(REGISTRY))
        reg["components"]["settings"]["sources"].append(STATS_CSS)
        self.assertTrue(any("already owned" in p for p in V.component_problems(ROOT, reg)), "one owner per fragment")

    def test_javascript_fragments_select_like_card_js(self):
        card = set(self.ids([{"path": "source/card.js"}])[1])
        self.assertIn("py:test_currency_symbol", card)
        self.assertIn("build", card)
        for rel in self.fragments("core", ".js") + self.fragments("ui", ".js"):
            with self.subTest(rel):
                plan, ids = self.ids([{"path": rel}])
                self.assertEqual(plan.components, [])
                self.assertTrue(card <= set(ids), "defaults, definitions, icons and formatters validate like card.js")


class ComponentProvenanceTests(unittest.TestCase):
    """The generated bundle counts as component output only when the snapshot proves it."""

    SRC = "class CompanionStats { a() { return 1; } }\n"
    OTHER = "const SHARED = 1;\n"
    CSS = ".stpanel { gap:12px; }\n"  # source/styles/statistics.css: put back verbatim inside the card stylesheet

    def setUp(self):
        self.repo = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.repo, True)
        self.reg = json.loads(json.dumps(REGISTRY))
        self.reg["not_scanned"] = list(self.reg["not_scanned"]) + ["out/"]
        self.reg["components"] = {"statistics": self.reg["components"]["statistics"]}  # the fixture tree holds only its files
        self.write(STATS, self.SRC.replace("\n", "\r\n"))
        self.write(STATS_CSS, self.CSS)
        self.write("source/card.js", self.OTHER)
        self.write("scripts/build.cjs", "// build")  # a declared dependency: an invalid map would refuse any attribution
        self.write_bundle(self.OTHER + "const CSS = `" + self.CSS + "`;\n" + self.SRC)
        V.snapshot_create(self.repo, self.reg, self.repo / "out", "t")

    def bundle_with(self, css=None, src=None, other=None):
        return (other or self.OTHER) + "const CSS = `" + (css or self.CSS) + "`;\n" + (src or self.SRC)

    def write(self, rel, text):
        path = self.repo / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode("utf-8"))

    def write_bundle(self, text, gz=None):
        import gzip
        self.write(BUNDLE, text)
        (self.repo / (BUNDLE + ".gz")).write_bytes(gzip.compress((gz if gz is not None else text).encode("utf-8")))

    def labels(self):
        changes = V.snapshot_changes(self.repo, self.reg, self.repo / "out", "t")
        return {c["path"]: c.get("classification") for c in changes}, V.component_scope(self.reg, changes)

    def test_rebuilt_bundle_is_attributed_to_the_component(self):
        new = self.SRC.replace("1", "2")
        self.write(STATS, new)
        self.write_bundle(self.bundle_with(src=new))
        labels, scope = self.labels()
        self.assertEqual(labels[BUNDLE], "GENERATED: built from statistics")
        self.assertEqual(labels[BUNDLE + ".gz"], "GENERATED: built from statistics")
        self.assertEqual(scope, ["statistics"])

    def test_manual_or_foreign_bundle_edits_are_not_attributed(self):
        new = self.SRC.replace("1", "2")
        cases = {"manual edit elsewhere": (self.bundle_with(other=self.OTHER.replace("1", "9"), src=new), None),
                 "bundle not rebuilt from the source": (self.bundle_with(src=self.SRC.replace("1", "3")), None),
                 "gz differs": (self.bundle_with(src=new), "stale")}
        for name, (bundle, gz) in cases.items():
            with self.subTest(name):
                self.setUp()
                self.write(STATS, new)
                self.write_bundle(bundle, gz)
                labels, scope = self.labels()
                if name == "gz differs":
                    self.assertIsNone(labels[BUNDLE + ".gz"])
                else:
                    self.assertIsNone(labels[BUNDLE])
                self.assertIsNone(scope)

    def test_style_fragment_rebuild_is_attributed_to_its_component(self):
        css = self.CSS.replace("12px", "14px")
        self.write(STATS_CSS, css)
        self.write_bundle(self.bundle_with(css=css))
        labels, scope = self.labels()
        self.assertEqual(labels[BUNDLE], "GENERATED: built from statistics")
        self.assertEqual(scope, ["statistics"])

    def test_style_fragment_with_other_bundle_or_source_change_is_not_narrowed(self):
        css = self.CSS.replace("12px", "14px")
        cases = {"unexpected bundle edit": (self.bundle_with(css=css, other=self.OTHER.replace("1", "9")), None),
                 "bundle not rebuilt from the fragment": (self.bundle_with(css=self.CSS.replace("12px", "16px")), None),
                 "plus a shared JavaScript edit": (self.bundle_with(css=css), self.OTHER + "// other\n")}
        for name, (bundle, card) in cases.items():
            with self.subTest(name):
                self.setUp()
                self.write(STATS_CSS, css)
                if card:
                    self.write("source/card.js", card)
                self.write_bundle(bundle)
                labels, scope = self.labels()
                self.assertIsNone(scope)
                if not card:
                    self.assertIsNone(labels[BUNDLE])

    def test_outstanding_changes_before_the_snapshot_are_not_in_scope(self):
        # card.js was already changed by other work before the snapshot; only the component edit is new.
        self.write("source/card.js", self.OTHER + "// someone else\n")
        V.snapshot_create(self.repo, self.reg, self.repo / "out", "t")
        self.write(STATS, self.SRC.replace("1", "2"))
        labels, scope = self.labels()
        self.assertEqual(set(labels), {STATS})
        self.assertEqual(scope, ["statistics"])

    def test_component_evidence_cannot_stand_in_for_a_broader_request(self):
        spec = importlib.util.spec_from_file_location("deepal_task", ROOT / ".claude" / "task.py")
        if not (ROOT / ".claude" / "task.py").exists():
            self.skipTest("task.py is local only")
        task = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(task)
        narrow = {"fingerprint": "f", "ids": ["build", "test_range"], "mode": "affected", "status": "PASS"}
        self.assertIsNone(task.newest_evidence({"evidence": [narrow]}, "f", ["build", "test_range", "browser_default"]))
        self.assertIs(task.newest_evidence({"evidence": [narrow]}, "f", ["test_range"]), narrow)


class ToolingIsolationTests(unittest.TestCase):
    """An application change selects application checks; development-tooling tests stay with their own files."""

    TOOLING = {"py:test_validation_runner", "py:test_validation_reuse", "py:test_task_workflow", "py:test_release_engine", "py:test_deploy_sync"}

    def test_application_changes_never_select_tooling_tests(self):
        for path in ("custom_components/deepal_companion/car_log.py",
                     "custom_components/deepal_companion/frontend/lang/de.js",
                     "source/card.js",
                     "tests/test_charger_page.cjs",
                     "custom_components/deepal_companion/frontend/companion-health.js",
                     "custom_components/deepal_companion/frontend/companion-panel.js"):
            plan, ids = plan_for(path)
            self.assertFalse(set(ids) & self.TOOLING, f"{path} must not run tooling tests: {sorted(set(ids) & self.TOOLING)}")

    def test_tooling_files_select_their_own_tests(self):
        self.assertIn("py:test_validation_runner", plan_for("scripts/validate.py")[1])
        self.assertIn("py:test_task_workflow", plan_for(".claude/task.py")[1])
        self.assertIn("py:test_release_engine", plan_for(".claude/release.py")[1])


class FailedRetryTests(unittest.TestCase):
    """--failed runs only what failed, narrows a failed browser group to the modules that failed, reuses an unchanged
    build, and keeps the checks that finished when a run is interrupted."""

    def setUp(self):
        self.repo, self.out = pathlib.Path(tempfile.mkdtemp()), pathlib.Path(tempfile.mkdtemp())  # reports stay outside the scanned tree
        self.addCleanup(shutil.rmtree, self.repo, True)
        self.addCleanup(shutil.rmtree, self.out, True)
        reg = json.loads((ROOT / V.REGISTRY_REL).read_text(encoding="utf-8"))
        for test in reg["tests"]:
            test["requires_build"] = False  # these fixtures never build; the build has its own test below
        # The fixture tree holds no package.json or workflow: the registry check has its own tests in RegistryTests.
        reg["tests"] = [t for t in reg["tests"] if t["id"] != "registry_check"]
        self.reg = reg
        scaffold(self.repo, reg)
        self.calls, self.envs, self.parts = [], [], []

    def runner(self, args, cwd, env, timeout, log):
        self.calls.append(args)
        self.envs.append({k: v for k, v in env.items() if k.endswith("_ONLY")})
        self.parts.append(env.get("BROWSER_PART"))
        output = f"ok\nPASS: part {env.get('BROWSER_PART')} of the default run"  # browser_default is an evidence check, not only an exit code
        log.write_text(output, encoding="utf-8")
        return {"rc": 0, "output": output, "error": None, "ms": 1}

    def previous(self, rows, logs=None, run_id="prev-run"):
        run = self.out / "runs" / run_id
        run.mkdir(parents=True, exist_ok=True)
        results = []
        for row in rows:
            rec = {"id": row["id"], "name": row["id"], "kind": "browser_harness", "command": None, "exit_code": 1,
                   "duration_ms": 1000, "status": "FAILED", "count": None, "detail": None, "log": None}
            rec.update(row)
            if rec["id"] in (logs or {}):
                (run / (rec["id"] + ".log")).write_text(logs[rec["id"]], encoding="utf-8")
                rec["log"] = str(run / (rec["id"] + ".log"))
            results.append(rec)
        report = {"run_id": run_id, "summary": {"STATUS": "FAIL", "TESTS_SELECTED": len(results)}, "results": results}
        (run / "report.json").write_text(json.dumps(report), encoding="utf-8")
        (self.out / "latest.json").write_text(json.dumps({"report": str(run / "report.json")}), encoding="utf-8")
        return run

    def retry(self, *extra, approved=False):
        args = ["--repo", str(self.repo), "--failed", "--output-dir", str(self.out), *extra]
        with mock.patch.object(V, "lock_dir", lambda repo: self.out / "lock"):
            return run_main(authorized(args) if approved else args, runner=self.runner)

    def test_one_failed_browser_module_retries_only_its_own_entry(self):
        self.previous([{"id": "browser_default"}],
                      logs={"browser_default": "AssertionError [test_charger_page.cjs]: expected 5 menus, got 4\n"})
        code, text, err = self.retry()
        self.assertEqual(code, 0, err)
        self.assertEqual(self.envs, [{"CHARGER_PAGE_ONLY": "1"}], "the module that failed runs, the whole group does not")
        self.assertIn("retrying browser_CHARGER_PAGE_ONLY only", text)

    def test_several_failed_modules_are_retried_together(self):
        self.previous([{"id": "browser_default"}],
                      logs={"browser_default": "AssertionError [test_charger_page.cjs]: menus\n    at tests/test_first_run.cjs:12:3\n"})
        code, text, err = self.retry()
        self.assertEqual(code, 0, err)
        self.assertEqual(sorted(self.envs, key=str), [{"CHARGER_PAGE_ONLY": "1"}, {"FIRST_RUN_ONLY": "1"}],
                         "each module runs in the smallest group that contains it")

    def test_a_module_without_a_narrower_entry_keeps_the_whole_group(self):
        self.previous([{"id": "browser_default"}], logs={"browser_default": "AssertionError [settings_menus.cjs]: menu order\n"})
        self.assertEqual((self.retry()[0], self.envs), (2, []), "a whole suite does not start again without an authorization")
        code, text, err = self.retry(approved=True)
        self.assertEqual(code, 0, err)
        self.assertEqual((self.envs, sorted(self.parts)), ([{}] * 9, sorted(V.by_id(self.reg)["browser_default"]["parts"]["each"])),
                         "the harness runs in its default mode, every part of it")
        self.assertIn("the whole group runs again", text)

    def test_a_failure_without_a_named_module_keeps_the_whole_group(self):
        self.previous([{"id": "browser_default"}], logs={"browser_default": "Error: page crashed\n"})
        code, text, _ = self.retry(approved=True)
        self.assertEqual(code, 0)
        self.assertEqual((self.envs, len(set(self.parts))), ([{}] * 9, 9))
        self.assertIn("names no test module", text)

    def test_unchanged_build_is_reused_and_changed_source_runs_it_again(self):
        reg = fixture_registry([{"id": "build", "kind": "build", "order": 30, "cmd": [PY, "-c", "print('built')"]},
                                {"id": "generated_unchanged", "kind": "internal", "internal": "generated_unchanged",
                                 "order": 31, "cmd": [PY, "-c", "print(1)"]},
                                {"id": "browser", "kind": "node", "order": 60, "requires_build": True,
                                 "cmd": [PY, "-c", "print('ui')"]}])
        (self.repo / "source").mkdir()
        (self.repo / "source" / "card.js").write_text("A", encoding="utf-8")
        front = self.repo / V.FRONT_REL
        front.mkdir(parents=True)
        (front / "companion-card.js").write_text("B", encoding="utf-8")
        plan = V.Plan("tests")
        for tid in ("build", "generated_unchanged", "browser"):
            plan.add(tid, "test")
        entries = V.finalise(reg, plan)
        prior = {"id": "build", "status": "PASSED", "build_inputs": V.build_inputs_hash(self.repo),
                 "build_outputs": V.build_outputs_hash(self.repo), "run_id": "prev-run"}
        ran = []

        def runner(args, cwd, env, timeout, log):
            ran.append(args[-1])
            log.write_text("ok", encoding="utf-8")
            return {"rc": 0, "output": "ok", "error": None, "ms": 1}

        run_dir = self.out / "reuse"
        run_dir.mkdir(parents=True)
        results = {r["id"]: r for r in V.execute(self.repo, reg, entries, run_dir, runner, prior_build=prior)}
        self.assertTrue(results["build"]["reused"], "an unchanged build is not run again")
        self.assertEqual(results["build"]["status"], "PASSED")
        self.assertTrue(results["generated_unchanged"]["reused"])
        self.assertEqual(ran, ["print('ui')"], "only the browser check ran")
        (self.repo / "source" / "card.js").write_text("A2", encoding="utf-8")
        ran.clear()
        results = {r["id"]: r for r in V.execute(self.repo, reg, entries, run_dir, runner, prior_build=prior)}
        self.assertFalse(results["build"].get("reused"), "changed source invalidates the reused build")
        self.assertEqual(ran, ["print('built')", "print('ui')"])

    def test_interrupted_run_keeps_its_completed_checks_for_the_retry(self):
        reg = fixture_registry([{"id": "one", "kind": "node", "order": 1, "cmd": [PY, "-c", "print(1)"]},
                                {"id": "two", "kind": "node", "order": 2, "cmd": [PY, "-c", "print(2)"]}])
        scaffold(self.repo, reg)

        def runner(args, cwd, env, timeout, log):
            if args[-1] == "print(2)":  # the stop comes once the first check has ended, whichever of the two started first
                until = time.monotonic() + 30
                while not (self.out / "one-ended").exists() and time.monotonic() < until:
                    time.sleep(0.01)
                for thread in threading.enumerate():
                    if thread.name == "check-one":
                        thread.join(30)
                raise KeyboardInterrupt
            log.write_text("ok", encoding="utf-8")
            (self.out / "one-ended").write_text("", encoding="utf-8")
            return {"rc": 0, "output": "ok", "error": None, "ms": 1}

        with mock.patch.object(V, "lock_dir", lambda repo: self.out / "lock"):
            code, _, err = run_main(["--repo", str(self.repo), "--tests", "one", "two", "--output-dir", str(self.out)],
                                    runner=runner)
        self.assertEqual(code, 130)
        self.assertIn("continue them with --failed", err)
        latest = json.loads((self.out / "latest.json").read_text(encoding="utf-8"))["report"]
        report = json.loads(pathlib.Path(latest).read_text(encoding="utf-8"))
        self.assertTrue(report.get("partial"))
        self.assertEqual({r["id"]: r["status"] for r in report["results"]}, {"one": "PASSED", "two": "NOT_EXECUTED"})
        self.calls.clear()
        code, text, _ = self.retry()
        self.assertEqual(code, 0, text)
        self.assertEqual([args[-1] for args in self.calls], ["print(2)"], "only the check that never ran runs again")

    def test_stale_lock_stops_the_test_process_the_interrupted_run_left_behind(self):
        lockdir = self.out / "lock"
        lockdir.mkdir(parents=True)
        child = subprocess.Popen([PY, "-c", "import time; time.sleep(60)"])
        self.addCleanup(lambda: (child.poll() is None and child.kill(), child.wait(30)))
        created = V.process_start_time(child.pid)
        self.assertIsNotNone(created)
        (lockdir / V.LOCK_NAME).write_text(json.dumps({"pid": dead_pid(), "run_id": "killed-run"}), encoding="utf-8")
        (lockdir / (V.LOCK_NAME + V.CHILD_SUFFIX)).write_text(json.dumps({"pid": child.pid, "pid_created": created}), encoding="utf-8")
        note = V.acquire_lock(lockdir, "next", [])
        self.assertIn("stopped the test process", note)
        child.wait(30)
        self.assertFalse(V.pid_alive(child.pid), "the leftover test process is stopped with the stale lock")
        self.assertFalse((lockdir / (V.LOCK_NAME + V.CHILD_SUFFIX)).exists())

    def test_leftover_process_is_handled_before_the_lock_name_is_free(self):
        """Measured before the fix: a run that starts the moment a stale lock is removed records its own test process, and the
        reclaimer then stopped that live process. The clean-up must therefore finish while the old lock is still in place."""
        lockdir = self.out / "lock"
        lockdir.mkdir(parents=True)
        lock = lockdir / V.LOCK_NAME
        real, blocked = V.stop_orphan_child, []

        def another_run_starts_first(path):
            with self.assertRaises(V.UsageError):
                V.acquire_lock(lockdir, "C", [])
            blocked.append(json.loads(lock.read_text(encoding="utf-8"))["run_id"])
            return real(path)
        for start in ("run", "manual"):
            lock.write_text(json.dumps({"pid": dead_pid(), "run_id": "killed-run"}), encoding="utf-8")
            with mock.patch.object(V, "stop_orphan_child", another_run_starts_first):
                if start == "run":
                    V.acquire_lock(lockdir, "A", [])
                    V.release_lock(lockdir, "A")
                else:
                    with contextlib.redirect_stdout(io.StringIO()):
                        self.assertEqual(V.lock_command(lock, True), 0)
            self.assertFalse(lock.exists())
        self.assertEqual(blocked, ["killed-run", "killed-run"], "nobody can take the lock before the clean-up is done")

    def test_release_removes_the_child_record_before_the_lock(self):
        lockdir = self.out / "lock"
        V.acquire_lock(lockdir, "A", [])
        (lockdir / (V.LOCK_NAME + V.CHILD_SUFFIX)).write_text("{}", encoding="utf-8")
        removed, real = [], pathlib.Path.unlink

        def unlink(path, *a, **k):
            removed.append(path.name)
            return real(path, *a, **k)
        with mock.patch.object(pathlib.Path, "unlink", unlink):
            self.assertTrue(V.release_lock(lockdir, "A"))
        self.assertEqual(removed, [V.LOCK_NAME + V.CHILD_SUFFIX, V.LOCK_NAME])

    def test_a_reused_child_pid_is_never_stopped(self):
        lockdir = self.out / "lock"
        lockdir.mkdir(parents=True)
        child = subprocess.Popen([PY, "-c", "import time; time.sleep(60)"])
        self.addCleanup(lambda: (child.poll() is None and child.kill(), child.wait(30)))
        (lockdir / V.LOCK_NAME).write_text(json.dumps({"pid": dead_pid(), "run_id": "killed-run"}), encoding="utf-8")
        (lockdir / (V.LOCK_NAME + V.CHILD_SUFFIX)).write_text(json.dumps({"pid": child.pid, "pid_created": "bogus:0"}), encoding="utf-8")
        note = V.acquire_lock(lockdir, "next", [])
        self.assertNotIn("stopped the test process", note)
        self.assertTrue(V.pid_alive(child.pid), "a pid whose creation time does not match is left alone")


class LockTests(unittest.TestCase):
    """One build-and-test run at a time per working tree (any --output-dir); a stale lock is reclaimed; the run id names the run folder."""

    def setUp(self):
        self.repo = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.repo, True)
        self.out = self.repo / "out"
        self.lockdir = V.lock_dir(self.repo)  # per working tree, independent of --output-dir
        self.addCleanup(shutil.rmtree, self.lockdir, True)
        self.reg = fixture_registry([{"id": "good", "kind": "node", "cmd": [PY, "-c", "print(1)"]}])
        scaffold(self.repo, self.reg)
        self.calls = []

    def runner(self, args, cwd, env, timeout, log):
        self.calls.append(args)
        self.assertTrue((self.lockdir / V.LOCK_NAME).exists(), "the lock is held while tests run")
        log.write_text("ok", encoding="utf-8")
        return {"rc": 0, "output": "ok", "error": None, "ms": 1}

    def lock(self, pid, run_id="other-run"):
        self.lockdir.mkdir(parents=True, exist_ok=True)
        (self.lockdir / V.LOCK_NAME).write_text(json.dumps({"pid": pid, "run_id": run_id, "started": "s", "argv": []}), encoding="utf-8")

    def go(self, *extra):
        return run_main(["--repo", str(self.repo), "--tests", "good", "--output-dir", str(self.out), *extra], runner=self.runner)

    def test_pid_alive_never_signals(self):
        self.assertTrue(V.pid_alive(os.getpid()))
        self.assertFalse(V.pid_alive(dead_pid()))
        for bad in (None, 0, -1, "x"):
            self.assertFalse(V.pid_alive(bad))

    def test_run_id_names_the_run_and_the_lock_is_released(self):
        code, text, _ = self.go("--run-id", "my-run.1")
        self.assertEqual(code, 0, text)
        self.assertIn("RUN_ID: my-run.1", text)
        report = json.loads((self.out / "runs" / "my-run.1" / "report.json").read_text(encoding="utf-8"))
        self.assertEqual(report["run_id"], "my-run.1")
        self.assertFalse((self.lockdir / V.LOCK_NAME).exists())
        code, _, err = self.go("--run-id", "my-run.1")
        self.assertEqual(code, 2, "a run id is never reused")
        self.assertIn("already exists", err)

    def test_concurrent_run_is_blocked(self):
        self.lock(os.getpid(), "first-run")
        code, text, err = self.go()
        self.assertEqual(code, 2)
        self.assertIn("STATUS: BLOCKED", err)
        self.assertIn("first-run", err)
        self.assertEqual(self.calls, [], "nothing runs while another run holds the lock")
        self.assertTrue((self.lockdir / V.LOCK_NAME).exists(), "the holder's lock is left alone")
        self.assertFalse((self.out / "runs").exists())

    def test_stale_lock_is_reclaimed(self):
        self.lock(dead_pid(), "crashed-run")
        code, text, _ = self.go()
        self.assertEqual(code, 0, text)
        self.assertIn("reclaimed a stale validation lock from run_id crashed-run", text)
        self.assertEqual(len(self.calls), 1)
        self.assertFalse((self.lockdir / V.LOCK_NAME).exists())

    def test_lock_is_released_when_the_run_crashes(self):
        def boom(*_a, **_k):
            raise RuntimeError("runner crashed")
        with self.assertRaises(RuntimeError), contextlib.redirect_stdout(io.StringIO()):
            V.main(["--repo", str(self.repo), "--tests", "good", "--output-dir", str(self.out)], runner=boom)
        self.assertFalse((self.lockdir / V.LOCK_NAME).exists())

    def test_another_output_dir_cannot_bypass_the_lock(self):
        self.lock(os.getpid(), "first-run")
        other = self.repo / "elsewhere"
        code, _, err = run_main(["--repo", str(self.repo), "--tests", "good", "--output-dir", str(other)], runner=self.runner)
        self.assertEqual(code, 2, err)
        self.assertIn("first-run", err)
        self.assertEqual(self.calls, [])
        self.assertEqual(V.lock_dir(self.repo), V.lock_dir(pathlib.Path(str(self.repo).upper())) if os.name == "nt" else V.lock_dir(self.repo),
                         "one identity per working tree, whatever the path spelling")

    def test_simultaneous_start_has_one_winner(self):
        self.assertIsNone(V.acquire_lock(self.lockdir, "a", []))
        with self.assertRaises(V.UsageError):
            V.acquire_lock(self.lockdir, "b", [])
        V.release_lock(self.lockdir, "a")
        self.assertFalse((self.lockdir / V.LOCK_NAME).exists())

    def test_reclaim_never_removes_a_lock_taken_after_the_stale_read(self):
        """Caller B read the stale lock; before B reclaims it, caller A reclaims it and takes a fresh lock. B must not
        delete or even move A's lock (the name must never be free while A holds it): it gives up."""
        self.lock(dead_pid(), "crashed-run")
        path = self.lockdir / V.LOCK_NAME
        judged = V.classify_lock(path)
        self.assertEqual(judged[0], "STALE")
        self.assertEqual(V.reclaim_lock(path, judged[2], "A"), "reclaimed")
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)  # A has created its lock and not written it yet
        moves = []
        try:
            with mock.patch.object(V.os, "replace", lambda *a: moves.append(a)), mock.patch.object(V.os, "rename", lambda *a: moves.append(a)):
                self.assertEqual(V.reclaim_lock(path, judged[2], "B"), "lost")
        finally:
            os.close(fd)
        self.assertEqual(moves, [], "B never moves a lock aside, so no third run can take the free name")
        self.assertTrue(path.exists(), "A keeps its lock")

    def test_plan_takes_no_lock(self):
        self.lock(os.getpid())
        code, _, _ = run_main(["--repo", str(self.repo), "--tests", "good", "--plan", "--output-dir", str(self.out)], runner=never_run)
        self.assertEqual(code, 0)


class LockIdentityTests(unittest.TestCase):
    """Lock classification (AVAILABLE, ACTIVE, STALE, UNKNOWN) by pid plus process creation time, --lock-status,
    --reclaim-stale-lock, handled cancellation and abrupt termination. Isolated folders; no sleeps."""

    def setUp(self):
        self.repo = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.repo, True)
        self.out = self.repo / "out"
        self.dir = self.repo / "lk"
        self.lockdir = V.lock_dir(self.repo)
        self.addCleanup(shutil.rmtree, self.lockdir, True)
        self.reg = fixture_registry([{"id": "good", "kind": "node", "cmd": [PY, "-c", "print(1)"]}])
        scaffold(self.repo, self.reg)
        self.me = V.process_start_time(os.getpid())

    def path(self, folder=None):
        return (folder or self.dir) / V.LOCK_NAME

    def put(self, holder, folder=None):
        p = self.path(folder)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(holder if isinstance(holder, str) else json.dumps(holder), encoding="utf-8")
        return p

    def state(self, folder=None, **kw):
        return V.classify_lock(self.path(folder), **kw)[0]

    def cli(self, *flags, runner=never_run):
        return run_main(["--repo", str(self.repo), *flags], runner=runner)

    def go(self, runner):
        return run_main(["--repo", str(self.repo), "--tests", "good", "--output-dir", str(self.out)], runner=runner)

    def test_identity_is_readable_for_this_process(self):
        self.assertTrue(self.me, "process creation time is readable on this platform")
        self.assertEqual(self.me, V.process_start_time(os.getpid()), "stable for one process")
        self.assertIsNone(V.process_start_time(dead_pid()))
        for bad in (None, 0, -1, "x"):
            self.assertIsNone(V.process_start_time(bad))

    def test_normal_acquire_records_identity_and_release_frees(self):
        self.assertEqual(self.state(), "AVAILABLE")
        self.assertIsNone(V.acquire_lock(self.dir, "r1", ["x"]))
        holder = json.loads(self.path().read_text(encoding="utf-8"))
        self.assertEqual((holder["pid"], holder["pid_created"], holder["run_id"]), (os.getpid(), self.me, "r1"))
        self.assertEqual(self.state(), "ACTIVE")
        V.release_lock(self.dir, "other-run")
        self.assertEqual(self.state(), "ACTIVE", "release removes only its own lock")
        V.release_lock(self.dir, "r1")
        self.assertEqual(self.state(), "AVAILABLE")

    def test_dead_owner_is_stale_with_or_without_identity(self):
        pid = dead_pid()
        for holder in ({"pid": pid, "run_id": "old"}, {"pid": pid, "pid_created": "win:1", "run_id": "new"}):
            self.put(holder)
            self.assertEqual(self.state(), "STALE", holder)

    def test_pid_reuse_is_stale_and_reclaimed(self):
        self.put({"pid": os.getpid(), "pid_created": "not-this-process", "run_id": "ghost", "started": "s", "argv": []})
        state, _, _, reason = V.classify_lock(self.path())
        self.assertEqual(state, "STALE")
        self.assertIn("pid reused", reason)
        note = V.acquire_lock(self.dir, "fresh", [])
        self.assertIn("run_id ghost", note)
        self.assertEqual(json.loads(self.path().read_text(encoding="utf-8"))["run_id"], "fresh")

    def test_unconfirmable_identity_fails_closed(self):
        cases = ({"pid": os.getpid(), "run_id": "legacy"}, {"pid": os.getpid(), "pid_created": self.me, "run_id": "noread"})
        for holder, identity in zip(cases, (V.process_start_time, lambda pid: None)):
            with self.subTest(holder["run_id"]):
                p = self.put(holder)
                before = p.read_bytes()
                self.assertEqual(self.state(identity=identity), "UNKNOWN")
                with self.assertRaises(V.UsageError) as caught:
                    V.acquire_lock(self.dir, "b", [], identity=identity)
                self.assertIn("LOCK_STATUS: UNKNOWN", str(caught.exception))
                self.assertIn("ask the owner", str(caught.exception))
                self.assertEqual(p.read_bytes(), before, "an UNKNOWN lock is never touched")

    def test_malformed_lock_is_unknown_while_young_then_stale(self):
        for text in ("{", "[]", "{\"run_id\": \"x\"}"):
            with self.subTest(text):
                p = self.put(text)
                self.assertEqual(self.state(), "UNKNOWN")
                with self.assertRaises(V.UsageError):
                    V.acquire_lock(self.dir, "b", [])
                old = p.stat().st_mtime - V.LOCK_GRACE_S - 5
                os.utime(p, (old, old))
                self.assertEqual(self.state(), "STALE")
                self.assertIsNotNone(V.acquire_lock(self.dir, "b", []))
                V.release_lock(self.dir, "b")

    def test_live_owner_is_protected_and_blocked_at_once(self):
        V.acquire_lock(self.lockdir, "live-run-task-abc", ["validate.py"])
        self.addCleanup(V.release_lock, self.lockdir, "live-run-task-abc")
        before = self.path(self.lockdir).read_bytes()

        def no_wait(*_a):
            raise AssertionError("a blocked caller must never sleep or poll")
        calls = []
        with mock.patch.object(V.time, "sleep", no_wait):
            code, _, err = self.go(lambda *a, **k: calls.append(a))
            status = self.cli("--lock-status")
            reclaim = self.cli("--reclaim-stale-lock")
        self.assertEqual((code, calls), (2, []))
        self.assertIn("STATUS: BLOCKED", err)
        self.assertIn("LOCK_STATUS: ACTIVE", err)
        self.assertIn("python .claude/task.py result abc", err, "the next command names the owning task")
        self.assertEqual((status[0], reclaim[0]), (2, 2))
        self.assertIn("LOCK_STATUS: ACTIVE", status[1])
        self.assertIn("RECLAIM: NOT DONE", reclaim[1])
        self.assertEqual(self.path(self.lockdir).read_bytes(), before, "the live lock is unchanged")

    def test_lock_status_and_reclaim_commands(self):
        code, out, _ = self.cli("--lock-status")
        self.assertEqual(code, 0)
        self.assertIn("LOCK_STATUS: AVAILABLE", out)
        self.put({"pid": dead_pid(), "pid_created": "x", "run_id": "crashed", "started": "s", "argv": ["validate.py", "--full"]}, self.lockdir)
        code, out, _ = self.cli("--lock-status")
        self.assertEqual(code, 0)
        self.assertIn("LOCK_STATUS: STALE", out)
        self.assertIn("run_id crashed", out)
        self.assertIn("--reclaim-stale-lock", out)
        self.assertTrue(self.path(self.lockdir).exists(), "--lock-status never changes the lock")
        code, out, _ = self.cli("--reclaim-stale-lock")
        self.assertEqual(code, 0, out)
        self.assertIn("RECLAIM: RECLAIMED", out)
        self.assertFalse(self.path(self.lockdir).exists())
        with self.assertRaises(SystemExit) as caught, contextlib.redirect_stderr(io.StringIO()):
            V.main(["--repo", str(self.repo), "--lock-status", "--plan"])
        self.assertEqual(caught.exception.code, 2, "--plan does not combine with the lock commands")

    def test_reclaim_leaves_reports_and_evidence_untouched(self):
        folder = self.lockdir
        files = {"runs/r1/report.json": "{\"summary\": {}}", "latest.json": "{\"report\": \"r1\"}",
                 "tasks/t.json": "{\"id\": \"t\"}", "tasks/t.run.json": "{\"state\": \"passed\"}"}
        for rel, text in files.items():
            (folder / rel).parent.mkdir(parents=True, exist_ok=True)
            (folder / rel).write_text(text, encoding="utf-8")
        self.put({"pid": dead_pid(), "run_id": "crashed"}, folder)
        code, out, _ = self.cli("--reclaim-stale-lock")
        self.assertEqual(code, 0, out)
        left = sorted(str(p.relative_to(folder)).replace("\\", "/") for p in folder.rglob("*") if p.is_file())
        left = [x for x in left if not x.endswith(V.GUARD_SUFFIX)]  # the empty guard file is the only thing a reclaim leaves
        self.assertEqual(left, sorted(files), "only the lock file was removed")
        for rel, text in files.items():
            self.assertEqual((folder / rel).read_text(encoding="utf-8"), text)

    def test_concurrent_acquisition_has_exactly_one_winner(self):
        import threading
        n = 8
        gate = threading.Barrier(n)
        won, lost = [], []

        def contender(i):
            gate.wait(10)
            try:
                V.acquire_lock(self.dir, f"c{i}", [])
                won.append(i)
            except V.UsageError:
                lost.append(i)
        threads = [threading.Thread(target=contender, args=(i,)) for i in range(n)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(30)
        self.assertEqual((len(won), len(lost)), (1, n - 1))
        self.assertEqual(json.loads(self.path().read_text(encoding="utf-8"))["run_id"], f"c{won[0]}")

    def test_three_runs_over_one_stale_lock_have_one_winner_in_every_interleaving(self):
        """Measured before the guard: three processes racing for a stale lock gave two winners in about 2 of 25 rounds (the
        loser moved A's fresh lock aside, C took the free name, both ran). The reclaim steps are now serialised and re-checked,
        so after any ordering of A's and B's steps exactly one live lock exists."""
        for order in ("A_then_B", "B_then_A"):
            self.put({"pid": dead_pid(), "run_id": "crashed"})
            judged_a, judged_b = V.classify_lock(self.path()), V.classify_lock(self.path())
            first, second = ((judged_a, "A"), (judged_b, "B")) if order == "A_then_B" else ((judged_b, "B"), (judged_a, "A"))
            self.assertEqual(V.reclaim_lock(self.path(), first[0][2], first[1]), "reclaimed")
            V.acquire_lock(self.dir, "C", [])
            self.assertEqual(V.reclaim_lock(self.path(), second[0][2], second[1]), "lost")
            self.assertEqual(json.loads(self.path().read_text(encoding="utf-8"))["run_id"], "C", order)
            self.path().unlink()

    def test_reclaim_gives_up_at_once_while_another_reclaimer_is_active(self):
        self.put({"pid": dead_pid(), "run_id": "crashed"})
        judged = V.classify_lock(self.path())
        guard = V._take_guard(self.path())
        self.assertIsNotNone(guard)
        try:
            self.assertIsNone(V._take_guard(self.path()), "the guard is taken by one reclaimer at a time and never waited for")
            self.assertEqual(V.reclaim_lock(self.path(), judged[2], "B"), "lost")
            self.assertTrue(self.path().exists())
        finally:
            V._drop_guard(guard)
        self.assertEqual(V.reclaim_lock(self.path(), judged[2], "B"), "reclaimed", "the guard is free again")

    def test_lock_changed_between_judgement_and_removal_is_kept(self):
        self.put({"pid": dead_pid(), "run_id": "crashed"})
        judged = V.classify_lock(self.path())
        self.path().unlink()
        self.put({"pid": os.getpid(), "pid_created": V.process_start_time(os.getpid()), "run_id": "A"})
        self.assertEqual(V.reclaim_lock(self.path(), judged[2], "B"), "lost")
        self.assertEqual(json.loads(self.path().read_text(encoding="utf-8"))["run_id"], "A")

    def test_two_reclaimers_one_wins_and_the_new_lock_survives(self):
        self.put({"pid": dead_pid(), "run_id": "crashed"})
        a = V.classify_lock(self.path())
        b = V.classify_lock(self.path())
        self.assertEqual((a[0], b[0]), ("STALE", "STALE"))
        self.assertEqual(V.reclaim_lock(self.path(), a[2], "A"), "reclaimed")
        self.assertIsNone(V.acquire_lock(self.dir, "A", []))
        live = self.path().read_bytes()
        self.assertEqual(V.reclaim_lock(self.path(), b[2], "B"), "lost", "B read the old stale text: it must give up")
        self.assertEqual(self.path().read_bytes(), live, "A's live lock is back in place")
        self.assertEqual(self.state(), "ACTIVE")
        self.assertEqual([p.name for p in self.dir.iterdir() if not p.name.endswith(V.GUARD_SUFFIX)], [V.LOCK_NAME], "nothing else left behind")

    def test_empty_stale_lock_is_compared_by_file_identity_not_text(self):
        p = self.put("")
        old = p.stat().st_mtime - V.LOCK_GRACE_S - 5
        os.utime(p, (old, old))
        a, b = V.classify_lock(p), V.classify_lock(p)
        self.assertEqual((a[0], b[0], a[2], b[2]), ("STALE", "STALE", "", ""))
        self.assertEqual(V.reclaim_lock(p, a[2], "A"), "reclaimed")
        p.write_text("", encoding="utf-8")  # A's new lock, still empty: same text, different file
        self.assertEqual(V.reclaim_lock(p, b[2], "B"), "lost", "B must not delete A's fresh, still-empty lock")
        self.assertTrue(p.exists())
        self.assertEqual([x.name for x in self.dir.iterdir() if not x.name.endswith(V.GUARD_SUFFIX)], [V.LOCK_NAME])

    def test_second_stop_signal_during_release_cannot_leave_the_lock(self):
        import signal
        sig = getattr(signal, "SIGBREAK", None) or signal.SIGTERM
        before = signal.getsignal(sig)
        real_release = V.release_lock

        def release_hit_by_second_signal(*a, **k):
            signal.raise_signal(sig)  # ignored while the lock is being released
            return real_release(*a, **k)

        def stopped(*_a, **_k):
            signal.raise_signal(sig)
            raise AssertionError("the stop signal must interrupt the run")
        with mock.patch.object(V, "release_lock", release_hit_by_second_signal):
            code, _, err = self.go(stopped)
        self.assertEqual(code, 130, err)
        self.assertIn("the lock was released", err)
        self.assertFalse(self.path(self.lockdir).exists())
        self.assertEqual(signal.getsignal(sig), before, "the previous handler is restored")

    def test_lock_in_use_on_windows_is_a_clean_block(self):
        self.put({"pid": dead_pid(), "run_id": "crashed"})
        before = self.path().read_bytes()

        def denied(*_a, **_k):
            raise PermissionError(13, "in use")
        with mock.patch.object(pathlib.Path, "unlink", denied):
            with self.assertRaises(V.UsageError) as caught:
                V.acquire_lock(self.dir, "B", [])
        self.assertIn("same moment", str(caught.exception))
        self.assertEqual(self.path().read_bytes(), before)

    def test_signal_right_after_acquire_still_releases_and_says_so(self):
        real = V.acquire_lock

        def acquire_then_interrupt(*a, **k):
            real(*a, **k)
            raise KeyboardInterrupt  # a stop signal lands between acquiring and the rest of the run
        with mock.patch.object(V, "acquire_lock", acquire_then_interrupt):
            code, _, err = self.go(never_run)
        self.assertEqual(code, 130)
        self.assertIn("the lock was released", err)
        self.assertFalse(self.path(self.lockdir).exists())

    def test_interrupt_before_the_lock_is_taken_is_not_reported_as_released(self):
        def interrupted(*_a, **_k):
            raise KeyboardInterrupt
        with mock.patch.object(V, "acquire_lock", interrupted):
            code, _, err = self.go(never_run)
        self.assertEqual(code, 130)
        self.assertNotIn("was released", err)
        self.assertIn("--lock-status", err)

    def test_keyboard_interrupt_stops_and_releases(self):
        def interrupted(*_a, **_k):
            self.assertEqual(self.state(self.lockdir), "ACTIVE")
            raise KeyboardInterrupt
        code, _, err = self.go(interrupted)
        self.assertEqual(code, 130)
        self.assertIn("STATUS: INTERRUPTED", err)
        self.assertFalse(self.path(self.lockdir).exists())

    def test_stop_signal_reaches_the_finally_and_handlers_are_restored(self):
        import signal
        sig = getattr(signal, "SIGBREAK", None) or signal.SIGTERM
        before = signal.getsignal(sig)

        def stopped(*_a, **_k):
            signal.raise_signal(sig)
            raise AssertionError("the stop signal must interrupt the run")
        code, _, err = self.go(stopped)
        self.assertEqual(code, 130, err)
        self.assertFalse(self.path(self.lockdir).exists())
        self.assertEqual(signal.getsignal(sig), before)

    def test_interrupt_stops_the_running_test_process(self):
        killed = []

        class Proc:
            pid = 4242
            returncode = None

            def communicate(self, timeout=None):
                raise KeyboardInterrupt
        log = self.repo / "t.log"
        with mock.patch.object(V.subprocess, "Popen", lambda *a, **k: Proc()), mock.patch.object(V, "kill_tree", killed.append):
            with self.assertRaises(KeyboardInterrupt):
                V.subprocess_runner(["x"], self.repo, {}, 60, log)
        self.assertEqual(len(killed), 1, "the child process tree is stopped before unwinding")

    def test_hard_killed_holder_leaves_a_stale_lock_the_next_run_reclaims(self):
        script = ("import importlib.util, pathlib, sys\n"
                  f"s = importlib.util.spec_from_file_location('v', {str(ROOT / 'scripts' / 'validate.py')!r})\n"
                  "v = importlib.util.module_from_spec(s); s.loader.exec_module(v)\n"
                  f"v.acquire_lock(pathlib.Path({str(self.dir)!r}), 'killed-run', [])\n"
                  "print('LOCKED', flush=True)\n"
                  "sys.stdin.read()\n")
        proc = subprocess.Popen([PY, "-c", script], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        try:
            self.assertEqual(proc.stdout.readline().strip(), "LOCKED")
            self.assertEqual(self.state(), "ACTIVE", "another live process holds it")
            with self.assertRaises(V.UsageError):
                V.acquire_lock(self.dir, "next", [])
        finally:
            proc.kill()
            proc.wait(30)
            proc.stdin.close()
            proc.stdout.close()
        self.assertEqual(self.state(), "STALE", "a hard kill skips cleanup; the lock is recognised as stale")
        note = V.acquire_lock(self.dir, "next", [])
        self.assertIn("run_id killed-run", note)
        self.assertEqual(self.state(), "ACTIVE")


class FileCacheTests(unittest.TestCase):
    """The stat-keyed content cache must never decide evidence: a same-size rewrite that restores the modification
    time is invisible to the cheap planning path, while the verified scan (snapshot baselines, change detection and the
    task fingerprint) still detects it."""

    def setUp(self):
        self.tmp = pathlib.Path(tempfile.mkdtemp(prefix="validate-cache-"))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.repo = self.tmp / "repo"
        self.repo.mkdir()
        self.registry = {"not_scanned": []}
        self.file = self.repo / "a.txt"
        self.file.write_text("AAAA\n", encoding="utf-8")

    def rewrite(self, text):
        st = self.file.stat()
        self.file.write_text(text, encoding="utf-8")          # same length, different bytes
        os.utime(self.file, ns=(st.st_atime_ns, st.st_mtime_ns))  # the modification time is restored

    def test_verified_scan_detects_a_same_size_rewrite_with_the_old_time(self):
        before = V.scanned_files(self.repo, self.registry)["a.txt"]           # first scan: hashed, then cached by stamp
        self.rewrite("BBBB\n")
        # The cheap path may or may not notice: on Windows st_ctime is the creation time and stays the same, on Linux
        # and macOS it is the inode change time and moves with the rewrite. Only the verified scan is guaranteed.
        self.assertIn(V.scanned_files(self.repo, self.registry)["a.txt"], (before, hashlib.sha256(b"BBBB\n").hexdigest()))
        self.assertNotEqual(V.scanned_files(self.repo, self.registry, verify=True)["a.txt"], before)
        self.assertEqual(V.scanned_files(self.repo, self.registry)["a.txt"],
                         V.scanned_files(self.repo, self.registry, verify=True)["a.txt"])

    def test_snapshot_baseline_and_change_detection_use_the_verified_scan(self):
        output = self.tmp / "out"
        self.assertEqual(V.snapshot_create(self.repo, self.registry, output, "cache")["files"], 1)
        self.rewrite("CCCC\n")
        V.scanned_files(self.repo, self.registry)  # the planning scan caches the old stamp
        changes = V.snapshot_changes(self.repo, self.registry, output, "cache")
        self.assertEqual([(c["path"], c["change"]) for c in changes], [("a.txt", "modified")])


class HardKillRecoveryTests(unittest.TestCase):
    """The real lock and recovery code (scripts/validate.py) in an isolated temporary repository: a hard-killed run
    keeps the checks that finished, leaves the rest NOT_EXECUTED, leaves a STALE lock and the test process it started,
    and only the stale-lock recovery removes them. Nothing of the real repository is used or touched."""

    def setUp(self):
        self.tmp = pathlib.Path(tempfile.mkdtemp(prefix="validate-hardkill-"))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.repo = self.tmp / "repo"
        (self.repo / "scripts").mkdir(parents=True)
        shutil.copy2(ROOT / "scripts" / "validate.py", self.repo / "scripts" / "validate.py")
        (self.repo / "tests").mkdir()
        (self.repo / "tests" / "harness.cjs").write_text("", encoding="utf-8")
        (self.repo / "package.json").write_text('{"scripts": {}}', encoding="utf-8")
        (self.repo / "frontend").mkdir()
        (self.repo / "sleep.py").write_text("import time\ntime.sleep(120)\n", encoding="utf-8")
        registry = {"harness": "tests/harness.cjs", "tests": [
            {"id": "quick", "name": "Quick internal check", "kind": "internal", "internal": "gz_match",
             "category": "internal", "order": 10, "mandatory": True, "ci": False, "scope": "local",
             "requires_build": False, "timeout_s": 60, "contract": "exit"},
            {"id": "sleeper", "name": "Slow check (the process a hard kill leaves behind)", "kind": "python_module",
             "cmd": ["{python}", "sleep.py"], "category": "python", "order": 20, "mandatory": True, "ci": False,
             "scope": "local", "requires_build": False, "timeout_s": 300, "contract": "exit"}]}
        (self.repo / V.REGISTRY_REL).write_text(json.dumps(registry), encoding="utf-8")
        self.lad = self.tmp / "localappdata"
        self.env = dict(os.environ, LOCALAPPDATA=str(self.lad), PYTHONIOENCODING="utf-8")
        self.env.pop("DEEPAL_VALIDATE_CHILD_FILE", None)
        with mock.patch.dict(os.environ, {"LOCALAPPDATA": str(self.lad)}):
            self.lockdir = V.lock_dir(self.repo)
        self.lock = self.lockdir / V.LOCK_NAME
        self.child_file = self.lock.with_name(self.lock.name + V.CHILD_SUFFIX)
        self.proc, self.child = None, None

    def tearDown(self):
        if self.proc is not None:
            if self.proc.poll() is None:
                self.proc.kill()
                self.proc.wait(30)
            self.proc.stdout.close()
        if self.child_file.exists():  # a failed assertion must not leave the test process running
            try:
                V.stop_orphan_child(self.lock)
            except OSError:
                pass

    def run_validate(self, *args):
        cp = subprocess.run([PY, str(self.repo / "scripts" / "validate.py"), *args], cwd=self.repo, env=self.env,
                            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
        return cp.returncode, cp.stdout + cp.stderr

    def wait_for_child(self, seconds=60):
        """Wait until the second check's process is recorded: the first check has finished by then."""
        deadline = time.time() + seconds
        while time.time() < deadline:
            if self.child_file.exists():
                try:
                    self.child = json.loads(self.child_file.read_text(encoding="utf-8"))
                except ValueError:
                    self.child = None
                if self.child and self.child.get("pid") and V.pid_alive(self.child["pid"]):
                    return self.child["pid"]
            time.sleep(0.05)
        return None

    def test_hard_kill_keeps_completed_checks_leaves_a_stale_lock_and_recovery_stops_only_the_child(self):
        self.proc = subprocess.Popen([PY, str(self.repo / "scripts" / "validate.py"), "--tests", "quick", "sleeper"],
                                     cwd=self.repo, env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                     text=True, encoding="utf-8", errors="replace")
        child_pid = self.wait_for_child()
        self.assertIsNotNone(child_pid, "the isolated validation run started its second check")
        self.proc.kill()  # hard kill: no signal handler, no finally, no lock release, no child cleanup
        self.proc.wait(30)
        self.assertNotEqual(self.proc.returncode, 0)
        self.assertTrue(V.pid_alive(child_pid), "the killed run left its test process behind")
        pointer = json.loads((self.lockdir / "latest.json").read_text(encoding="utf-8"))
        report = json.loads(pathlib.Path(pointer["report"]).read_text(encoding="utf-8"))
        results = {r["id"]: r["status"] for r in report["results"]}
        self.assertEqual(results["quick"], "PASSED", "completed results are preserved")
        self.assertEqual(results["sleeper"], "NOT_EXECUTED", "unfinished coverage stays NOT_EXECUTED")
        self.assertNotEqual(report["summary"]["STATUS"].split(" ")[0], "PASS", "no false complete PASS")
        code, out = self.run_validate("--lock-status")
        self.assertEqual(code, 0, out)
        self.assertIn("LOCK_STATUS: STALE", out)
        code, out = self.run_validate("--reclaim-stale-lock")
        self.assertEqual(code, 0, out)
        self.assertIn("RECLAIM: RECLAIMED", out)
        self.assertFalse(self.lock.exists())
        self.assertFalse(self.child_file.exists())
        deadline = time.time() + 30
        while V.pid_alive(child_pid) and time.time() < deadline:
            time.sleep(0.05)
        self.assertFalse(V.pid_alive(child_pid), "the recorded test process was stopped")
        self.child = None
        code, out = self.run_validate("--failed", "--plan", "--report", pointer["report"])
        self.assertEqual(code, 0, out)
        self.assertIn("sleeper", out, "the interrupted coverage is picked up, not dropped")
        code, out = self.run_validate("--tests", "quick")
        self.assertEqual(code, 0, out)
        self.assertIn("STATUS: PASS", out)

    def test_a_recycled_pid_is_never_stopped_by_recovery(self):
        other = subprocess.Popen([PY, "-c", "import time; time.sleep(120)"])
        self.addCleanup(lambda: (other.poll() is None and other.kill(), other.wait(30)))
        lock = self.tmp / "reuse" / V.LOCK_NAME
        lock.parent.mkdir(parents=True, exist_ok=True)
        lock.write_text('{"pid": 1, "run_id": "x"}', encoding="utf-8")
        info = lock.with_name(lock.name + V.CHILD_SUFFIX)
        info.write_text(json.dumps({"pid": other.pid, "pid_created": "win:1"}), encoding="utf-8")
        self.assertIsNone(V.stop_orphan_child(lock), "a recycled pid must never be signalled")
        self.assertIsNone(other.poll())
        info.write_text(json.dumps({"pid": other.pid, "pid_created": V.process_start_time(other.pid)}), encoding="utf-8")
        self.assertEqual(V.stop_orphan_child(lock), other.pid)
        other.wait(30)
        self.assertIsNotNone(other.poll())


if __name__ == "__main__":
    unittest.main()

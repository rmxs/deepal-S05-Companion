"""Tests for scripts/validate.py and scripts/test-registry.json (the validation runner).

Selection tests read the real repository; they never change it. Git and snapshot tests use temporary repositories, and
execution tests use small temporary registries whose commands are short Python one-liners or a mocked runner.
Run: python -m unittest discover -s tests -p test_validation_runner.py
"""
import contextlib
import importlib.util
import io
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest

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
            self.assertEqual(t["env"], {t["mode"]: "1"})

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


class SelectionTests(unittest.TestCase):
    def test_documentation_only(self):
        plan, ids = plan_for("docs/USAGE.md", "README.md", "CHANGELOG.md")
        self.assertEqual(ids, [])
        self.assertEqual(plan.risk, "low")

    def test_isolated_backend_module(self):
        plan, ids = plan_for("custom_components/deepal_companion/car_log.py")
        self.assertIn("py:test_car_log", ids)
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
        for tid in ("test_language", "browser_LANG_ONLY", "session_strings", "build"):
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
        self.assertIn("py_unittest", ids)
        self.assertFalse([i for i in ids if i.startswith("py:")], "the full suite replaces single modules")

    def test_unknown_application_file_falls_back_to_full(self):
        plan, ids = plan_for("custom_components/deepal_companion/brand_new_file.yaml")
        self.assertEqual(plan.risk, "high")
        self.assertTrue(plan.fallback)
        self.assertLessEqual(set(V.full_ids(REGISTRY)), set(ids))

    def test_multiple_files_union_and_highest_risk(self):
        plan, ids = plan_for("docs/USAGE.md", "custom_components/deepal_companion/car_log.py",
                             "custom_components/deepal_companion/frontend/lang/de.js", "custom_components/deepal_companion/runtime.py")
        self.assertEqual(plan.risk, "high")
        for tid in ("py_unittest", "test_language", "build"):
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
        self.assertIn("py_unittest", plan.ids)
        self.assertEqual(plan.risk, "high")
        self.assertIn("could not be parsed", plan.areas[0]["escalated"])

    def test_panel_loaded_modules_select_the_modes_that_test_them(self):
        # companion-panel.js imports these modules on demand; tests that name the panel test them too.
        _, ids = plan_for("custom_components/deepal_companion/frontend/companion-notifications.js")
        for tid in ("browser_NOTIFY_FEATURES_ONLY", "browser_NOTIFY_RECOMMENDED_ONLY", "browser_PRECOND_NOTIFY_LINK_ONLY", "browser_default"):
            self.assertIn(tid, ids)
        _, ids = plan_for("custom_components/deepal_companion/frontend/companion-precondition.js")
        self.assertIn("browser_PRECOND_NOTIFY_LINK_ONLY", ids)

    def test_backend_data_files_select_the_tests_of_their_readers(self):
        plan, ids = plan_for("custom_components/deepal_companion/phone_text/de.json")
        self.assertIn("py_unittest", ids, "phone_text.py reads phone_text/*.json and is a shared module")
        self.assertIn("phone_text", plan.areas[0]["read_by"])
        plan, ids = plan_for("custom_components/deepal_companion/defaults.json")
        self.assertIn("py_unittest", ids)
        _, ids = plan_for("source/card.js")
        self.assertIn("py_unittest", ids, "defaults.json is generated from source/card.js and read by the backend")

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
        self.assertEqual(results["plain"]["status"], "PASSED")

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
        self.assertIn("py_unittest", full)
        self.assertNotIn("py_unittest", visual)
        self.assertEqual(set(full) - set(visual), {"py_unittest"}, "build, frontend and browser checks all stay")
        self.assertIn("build", visual)

    def test_release_and_full_keep_every_check(self):
        for mode in ("--full", "--release"):
            with self.subTest(mode):
                code, text, _ = run_main(["--repo", str(ROOT), mode, "--plan"], runner=never_run)
                self.assertEqual(code, 0, text)
                self.assertIn("py_unittest", text)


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
        delete A's lock: it puts it back and gives up."""
        self.lock(dead_pid(), "crashed-run")
        path = self.lockdir / V.LOCK_NAME
        real_replace = V.os.replace

        def racing_replace(src, dst):
            if pathlib.Path(src) == path:  # A wins between B's read and B's move
                pathlib.Path(src).write_text(json.dumps({"pid": os.getpid(), "run_id": "A", "started": "s", "argv": []}), encoding="utf-8")
                V.os.replace = real_replace
            return real_replace(src, dst)

        V.os.replace = racing_replace
        try:
            with self.assertRaises(V.UsageError):
                V.acquire_lock(self.lockdir, "B", [])
        finally:
            V.os.replace = real_replace
        self.assertEqual(json.loads(path.read_text(encoding="utf-8"))["run_id"], "A", "A keeps its lock")

    def test_plan_takes_no_lock(self):
        self.lock(os.getpid())
        code, _, _ = run_main(["--repo", str(self.repo), "--tests", "good", "--plan", "--output-dir", str(self.out)], runner=never_run)
        self.assertEqual(code, 0)


if __name__ == "__main__":
    unittest.main()

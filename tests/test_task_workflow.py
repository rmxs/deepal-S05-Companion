"""Task workflow helper (.claude/task.py) and its hook, on a temporary copy of the repository.

Validation runs are faked (no test suite is executed): the fake writes a validate.py-shaped report.
.claude/ is git-ignored, so the helper is absent in CI and these tests skip there.
"""
import contextlib
import hashlib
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
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
TASK = ROOT / ".claude" / "task.py"
HOOK = ROOT / ".claude" / "hooks" / "task_hook.py"
COPY = ["custom_components", "source", "scripts", "tests", "docs", "package.json", "PROJECT_MAP.md", "CHANGELOG.md", "graphify-out/manifest.json"]


def dead_pid():
    proc = subprocess.Popen([sys.executable, "-c", "pass"])
    proc.wait()
    return proc.pid


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@unittest.skipUnless(TASK.is_file() and HOOK.is_file(), "task helper not present (.claude/ is git-ignored)")
class TaskWorkflowTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.T = load(TASK, "task_under_test")
        cls.H = load(HOOK, "task_hook_under_test")
        cls.tmp = pathlib.Path(tempfile.mkdtemp(prefix="task_wf_"))
        cls.repo = cls.tmp / "repo"
        skip = shutil.ignore_patterns("*.png", "*.webp", "*.jpg", "__pycache__", "*.gz")
        for rel in COPY:
            src, dst = ROOT / rel, cls.repo / rel
            if src.is_dir():
                shutil.copytree(src, dst, ignore=skip)
            elif src.exists():
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)
        # the copy holds only part of the tree: keep the graph manifest entries for the files that were copied
        manifest_path = cls.repo / "graphify-out" / "manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest = {k: v for k, v in manifest.items() if (cls.repo / k).is_file()}
        for rel in manifest:  # copy2 keeps mtimes; re-stamp so the copy starts current even if the real graph is stale
            p = cls.repo / rel
            manifest[rel] = {"mtime": p.stat().st_mtime, "ast_hash": hashlib.md5(p.read_bytes()).hexdigest(), "semantic_hash": ""}
        manifest_path.write_text(json.dumps(manifest), encoding="utf-8")

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        self.out = pathlib.Path(tempfile.mkdtemp(dir=self.tmp, prefix="out_"))
        self.restore = {}
        self.runs = []

    def tearDown(self):
        for path, data in self.restore.items():
            if data is None:
                path.unlink(missing_ok=True)
            else:
                path.write_bytes(data)

    # helpers
    def ctx(self):
        return self.T.Ctx(self.repo, self.out)

    def run_cmd(self, *argv):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
            rc = self.T.main(["--repo", str(self.repo), "--output-dir", str(self.out), *argv])
        return rc, buf.getvalue()

    def edit(self, rel, text="\n# task workflow test\n"):
        path = self.repo / rel
        self.restore.setdefault(path, path.read_bytes() if path.exists() else None)
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "a", encoding="utf-8") as f:
            f.write(text)

    def status(self, tid="t"):
        ctx = self.ctx()
        return self.T.assess(ctx, self.T.load_task(ctx, tid))

    def write_report(self, run_dir, status, mode="affected", previous=None, failing=()):
        run_dir.mkdir(parents=True, exist_ok=True)
        results = [{"id": tid, "status": "FAILED" if status == "FAIL" and (tid in failing or not failing) else "PASSED"}
                   for tid in self.plan_ids()]
        if previous:  # a --failed rerun reports only the tests it reran
            results = [r for r in results if r["id"] not in previous["not_rerun"]]
        report = {"summary": {"STATUS": status, "MODE": mode}, "results": results, "previous": previous,
                  "created": f"run {len(self.runs)}", "python": "py", "node": "node", "run_id": run_dir.name}
        (run_dir / "report.json").write_text(json.dumps(report), encoding="utf-8")
        return run_dir / "report.json"

    def fake_validate(self, status="PASS", rc=None, write=True, failing=()):
        """Writes a report into the run folder named by --run-id, like validate.py. latest.json is pointed at a decoy
        report from another run on purpose: task.py must never read it."""
        def runner(cmd, on_start):
            self.runs.append(cmd)
            on_start(os.getpid())
            run_id = cmd[cmd.index("--run-id") + 1]
            decoy = self.write_report(self.out / "runs" / f"decoy{len(self.runs)}", "FAIL" if status == "PASS" else "PASS")
            (self.out / "latest.json").write_text(json.dumps({"report": str(decoy)}), encoding="utf-8")
            if write:
                previous = None
                if "--failed" in cmd:
                    prior = json.loads(pathlib.Path(cmd[cmd.index("--report") + 1]).read_text(encoding="utf-8"))
                    previous = {"report": cmd[cmd.index("--report") + 1], "summary": prior["summary"],
                                "not_rerun": [r["id"] for r in prior["results"] if r["status"] == "PASSED"]}
                self.write_report(self.out / "runs" / run_id, status, "failed" if previous else "affected", previous, failing)
            return rc if rc is not None else (0 if status == "PASS" else 1)
        return runner

    def validate(self, *extra, status="PASS", rc=None, write=True, failing=()):
        args = self.T.argparse.Namespace(id=None, fresh="--fresh" in extra, retry_failed="--retry-failed" in extra)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = self.T.cmd_validate(self.ctx(), args, runner=self.fake_validate(status, rc, write, failing))
        return rc, buf.getvalue()

    def run_record(self, tid="t"):
        return json.loads((self.out / "tasks" / f"{tid}.run.json").read_text(encoding="utf-8"))

    def fake_running(self, pid, report_status=None, tid="t"):
        """A run record left as running, as if task.py lost its terminal (or died) while validate.py ran."""
        ctx = self.ctx()
        task = self.T.load_task(ctx, tid)
        run_id = f"lost-{len(self.runs)}"
        rec = {"task": tid, "run_id": run_id, "fingerprint": self.T.fingerprint(ctx),
               "scope": {"mode": "affected", "ids": self.T.plan_for(ctx, task)[2]}, "pid": pid, "owner_pid": pid,
               "state": "running", "report": str(self.out / "runs" / run_id / "report.json"), "exit_code": None,
               "started": "s", "finished": None}
        self.T.write_json(self.T.run_path(ctx, tid), rec)
        if report_status:
            self.write_report(self.out / "runs" / run_id, report_status)
        return rec

    def plan_ids(self):
        ctx = self.ctx()
        return self.T.plan_for(ctx, self.T.load_task(ctx, "t"))[2]

    def mark_graph_updated(self, *rels):
        manifest_path = self.repo / "graphify-out" / "manifest.json"
        self.restore.setdefault(manifest_path, manifest_path.read_bytes())
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        for rel in rels:
            p = self.repo / rel
            manifest[rel] = {"mtime": p.stat().st_mtime, "ast_hash": hashlib.md5(p.read_bytes()).hexdigest(), "semantic_hash": ""}
        manifest_path.write_text(json.dumps(manifest), encoding="utf-8")

    # scenarios
    def test_documentation_only_change(self):
        self.run_cmd("start", "t")
        self.edit("docs/USAGE.md", "\nMore words.\n")
        a = self.status()
        self.assertEqual(a["AREAS"], "documentation")
        self.assertEqual(a["TESTS_PLANNED"], 0)
        self.assertTrue(a["VALIDATION"].startswith("not needed"))
        self.assertEqual(a["BUILD"], "not needed")
        self.assertEqual(a["DOCS"], "documentation-only change")
        self.assertEqual(a["CHANGELOG"], "not needed")
        self.assertIn("UPDATE REQUIRED", a["GRAPHIFY"], "docs/USAGE.md is part of the graph")

    def test_metadata_outside_graph_needs_no_graph_update(self):
        self.run_cmd("start", "t")
        self.edit(".claude/notes.md", "handover style note\n")
        a = self.status()
        self.assertEqual(a["GRAPHIFY"], "current")
        self.assertEqual(a["TESTS_PLANNED"], 0)

    def test_small_python_change(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        a = self.status()
        self.assertGreater(a["TESTS_PLANNED"], 0)
        self.assertTrue(a["VALIDATION"].startswith("REQUIRED"))
        self.assertEqual(a["BUILD"], "not needed")
        self.assertEqual(a["LOCALIZATION"], "not affected")
        self.assertEqual(a["CHANGELOG"], "entry needed")
        self.assertIn("UPDATE REQUIRED", a["GRAPHIFY"])
        self.assertIn("validation", a["_open"])

    def test_frontend_source_change_needs_build(self):
        self.run_cmd("start", "t")
        self.edit("source/energy.js", "\n// task workflow test\n")
        a = self.status()
        self.assertTrue(a["BUILD"].startswith("in plan"), a["BUILD"])
        self.assertNotIn("WARNING", a["BUILD"])
        self.assertTrue(a["LOCALIZATION"].startswith("only if"))

    def test_generated_edit_without_source_is_flagged(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/frontend/companion-card.js", "\n// hand edit\n")
        self.assertIn("WARNING generated files edited", self.status()["BUILD"])

    def test_translation_change(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/frontend/lang/de.js", "\n// test\n")
        a = self.status()
        self.assertTrue(a["LOCALIZATION"].startswith("language files changed"))
        self.assertGreater(a["TESTS_PLANNED"], 0)

    def test_shared_dependency_selects_more(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        narrow = len(self.plan_ids())
        self.edit("package.json", "\n")
        a = self.status()
        self.assertEqual(a["RISK"], "HIGH")
        self.assertGreater(a["TESTS_PLANNED"], narrow)

    def test_identical_inputs_reuse_evidence(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        rc, out = self.validate()
        self.assertEqual((rc, len(self.runs)), (0, 1), out)
        rc, out = self.validate()
        self.assertEqual((rc, len(self.runs)), (0, 1), out)
        self.assertIn("VALIDATION: REUSED PASS", out)
        self.assertTrue(self.status()["VALIDATION"].startswith("CURRENT"))
        # a documentation edit is not a test input: still reusable
        self.edit("docs/USAGE.md", "\nnote\n")
        self.validate()
        self.assertEqual(len(self.runs), 1)
        # --fresh always runs
        self.validate("--fresh")
        self.assertEqual(len(self.runs), 2)

    def test_input_change_invalidates_evidence(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        self.validate()
        self.edit("custom_components/deepal_companion/pricing.py", "\n# second edit\n")
        self.assertTrue(self.status()["VALIDATION"].startswith("REQUIRED"))
        rc, out = self.validate()
        self.assertEqual(len(self.runs), 2, out)
        self.assertNotIn("REUSED", out)

    def test_failed_run_is_never_reused_and_is_preserved(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        rc, out = self.validate(status="FAIL")
        self.assertEqual(rc, 1, out)
        self.assertIsNone(self.T.reusable_evidence(self.T.load_task(self.ctx(), "t"), self.T.fingerprint(self.ctx()), self.plan_ids()))
        rc, out = self.validate()
        self.assertEqual((rc, len(self.runs)), (1, 1), "same inputs: the failure is reported again, nothing reruns")
        self.assertIn("VALIDATION: PRESERVED FAIL", out)
        self.assertTrue(self.status()["VALIDATION"].startswith("REQUIRED: newest run"))
        rc, out = self.validate("--fresh")
        self.assertEqual((rc, len(self.runs)), (0, 2), out)

    def test_newer_fail_beats_older_pass(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        self.validate()
        rc, _ = self.validate("--fresh", status="FAIL")
        self.assertEqual(rc, 1)
        rc, out = self.validate()
        self.assertEqual((rc, len(self.runs)), (1, 2), out)
        self.assertIn("PRESERVED FAIL", out)
        self.assertNotIn("REUSED", out)
        self.assertFalse(self.status()["VALIDATION"].startswith("CURRENT"))

    def test_retry_failed_reruns_only_failures_and_keeps_history(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        ids = self.plan_ids()
        self.assertGreater(len(ids), 1)
        self.validate(status="FAIL", failing=(ids[0],))
        failed_report = self.run_record()["report"]
        rc, out = self.validate("--retry-failed")
        self.assertEqual(rc, 0, out)
        cmd = self.runs[-1]
        self.assertIn("--failed", cmd)
        self.assertEqual(cmd[cmd.index("--report") + 1], failed_report)
        task = self.T.load_task(self.ctx(), "t")
        self.assertEqual([e["status"] for e in task["evidence"]], ["FAIL", "PASS"], "the old failure stays in history")
        self.assertEqual(set(task["evidence"][-1]["ids"]), set(ids), "the rerun plus the earlier passes cover the plan")
        rc, out = self.validate()
        self.assertEqual((rc, len(self.runs)), (0, 2), out)
        self.assertIn("REUSED PASS", out)

    def test_run_record_and_evidence_use_the_runs_own_report(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        rc, out = self.validate()
        self.assertEqual(rc, 0, out)
        rec = self.run_record()
        self.assertEqual(rec["state"], "passed")
        self.assertEqual(rec["exit_code"], 0)
        self.assertEqual(pathlib.Path(rec["report"]).parent.name, rec["run_id"])
        self.assertEqual(rec["pid"], os.getpid())
        self.assertEqual(rec["scope"], {"mode": "affected", "ids": self.plan_ids()})
        ev = self.T.load_task(self.ctx(), "t")["evidence"][-1]
        self.assertEqual(ev["status"], "PASS", "latest.json pointed at a decoy FAIL and was ignored")
        self.assertEqual((ev["run_id"], ev["exit_code"], ev["report"]), (rec["run_id"], 0, rec["report"]))
        self.assertTrue(ev["started"] and ev["finished"])
        cmd = self.runs[0]
        self.assertEqual(cmd[cmd.index("--run-id") + 1], rec["run_id"])

    def test_nonzero_exit_code_is_propagated(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        rc, out = self.validate(status="FAIL", rc=5)
        self.assertEqual(rc, 5, out)
        self.assertEqual(self.run_record()["state"], "failed")
        self.assertEqual(self.run_cmd("result")[0], 1)

    def test_zero_exit_without_a_pass_report_is_unverified(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        rc, out = self.validate(rc=0, write=False)
        self.assertEqual(rc, 1, out)
        self.assertEqual(self.run_record()["state"], "unverified")
        self.assertIn("EVIDENCE: none", out)
        rc, out = self.validate("--fresh", status="FAIL", rc=0)
        self.assertEqual(rc, 1, out)
        self.assertEqual(self.run_record()["state"], "unverified")

    def test_success_recovered_via_result_after_output_is_lost(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        rc, out = self.run_cmd("result")
        self.assertEqual(rc, 4, out)
        self.assertIn("STATE: none", out)
        rec = self.fake_running(dead_pid(), report_status="PASS")
        rc, out = self.run_cmd("result")
        self.assertEqual(rc, 0, out)
        for key in ("STATE: passed", f"RUN_ID: {rec['run_id']}", "EXIT_CODE: 0", f"REPORT_PATH: {rec['report']}", "STARTED:",
                    "FINISHED:", f"FINGERPRINT: {rec['fingerprint'][:12]}", "TESTS:"):
            self.assertIn(key, out)
        rc, out = self.validate()
        self.assertEqual((rc, len(self.runs)), (0, 1), "a pass whose exit code was only derived is never reused: it runs again")
        self.assertNotIn("REUSED", out)
        rc, out = self.validate()
        self.assertEqual((rc, len(self.runs)), (0, 1), "the new run's real exit code 0 makes it reusable")
        self.assertIn("REUSED PASS", out)

    def test_failure_recovered_via_result(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        self.fake_running(dead_pid(), report_status="FAIL")
        rc, out = self.run_cmd("result")
        self.assertEqual(rc, 1, out)
        self.assertIn("STATE: failed", out)
        self.assertIn("not passed:", out)
        rc, out = self.validate()
        self.assertEqual((rc, len(self.runs)), (1, 0), out)

    def test_second_validate_while_running_starts_nothing(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        rec = self.fake_running(os.getpid())
        for extra in ((), ("--fresh",)):
            rc, out = self.validate(*extra)
            self.assertEqual((rc, len(self.runs)), (3, 0), out)
            self.assertIn(f"ALREADY RUNNING run_id {rec['run_id']}", out)
        rc, out = self.run_cmd("result")
        self.assertEqual(rc, 3, out)
        self.assertIn("STATE: running", out)
        self.assertEqual(self.run_record()["state"], "running")

    def test_interrupted_run_is_never_passed(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        self.fake_running(dead_pid())
        rc, out = self.run_cmd("result")
        self.assertEqual(rc, 4, out)
        self.assertIn("STATE: interrupted", out)
        self.assertEqual(self.T.load_task(self.ctx(), "t")["evidence"], [])
        rc, out = self.validate()
        self.assertEqual((rc, len(self.runs)), (0, 1), "an interrupted run proves nothing: validate runs")

    def test_ctrl_c_marks_the_run_interrupted(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")

        def interrupted(cmd, on_start):
            on_start(os.getpid())
            raise KeyboardInterrupt
        args = self.T.argparse.Namespace(id=None, fresh=False, retry_failed=False)
        with self.assertRaises(KeyboardInterrupt), contextlib.redirect_stdout(io.StringIO()):
            self.T.cmd_validate(self.ctx(), args, runner=interrupted)
        self.assertEqual(self.run_record()["state"], "interrupted")

    def test_failed_evidence_after_input_change_runs_again(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        self.validate(status="FAIL")
        self.edit("custom_components/deepal_companion/pricing.py", "\n# the fix\n")
        rc, out = self.validate()
        self.assertEqual((rc, len(self.runs)), (0, 2), out)

    def test_evidence_does_not_cross_tasks(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        self.validate()
        self.run_cmd("start", "t2")
        self.edit("custom_components/deepal_companion/api.py")
        self.validate()
        self.assertEqual(len(self.runs), 2)

    def test_graph_update_required_then_current(self):
        self.run_cmd("start", "t")
        rel = "custom_components/deepal_companion/pricing.py"
        self.edit(rel)
        ok, why = self.T.graph_status(self.ctx())
        self.assertFalse(ok)
        self.assertIn(f"{rel} (changed)", why)
        self.mark_graph_updated(rel)
        self.assertEqual(self.T.graph_status(self.ctx()), (True, []))

    def test_new_file_needs_graph_and_project_map(self):
        self.run_cmd("start", "t")
        self.edit("source/brand-new-module.js", "export const x = 1;\n")
        a = self.status()
        self.assertIn("new, not in graph", a["GRAPHIFY"])
        self.assertIn("UPDATE REQUIRED", a["PROJECT_MAP"])

    def test_interrupted_task_continues(self):
        self.run_cmd("start", "t", "--scope", "pricing fix")
        self.edit("custom_components/deepal_companion/pricing.py")
        self.validate()
        # a new session: new process, nothing in memory, same state on disk
        ctx = self.ctx()
        self.assertEqual(self.T.current_id(ctx), "t")
        rc, out = self.run_cmd("start", "t")
        self.assertIn("already exists", out)
        a = self.status()
        self.assertEqual(a["SCOPE"], "pricing fix")
        self.assertTrue(a["VALIDATION"].startswith("CURRENT"))

    def test_finish_blocks_until_required_work_is_done(self):
        self.run_cmd("start", "t")
        rel = "custom_components/deepal_companion/pricing.py"
        self.edit(rel)
        rc, out = self.run_cmd("finish")
        self.assertEqual(rc, 1)
        self.assertIn("still required: validation, graphify", out)
        self.validate()
        self.mark_graph_updated(rel)
        rc, out = self.run_cmd("finish")
        self.assertEqual(rc, 0, out)
        self.assertIn("HANDOVER_LINE:", out)
        self.assertIsNone(self.T.current_id(self.ctx()))

    def test_hook_patterns(self):
        run = self.H.VALIDATE_RUN
        self.assertTrue(run.search("python scripts/validate.py --affected --since-snapshot t"))
        self.assertTrue(run.search("python scripts\\validate.py --tests py:x"))
        for cmd in ("python scripts/validate.py --plan --affected", "python scripts/validate.py --release",
                    "python scripts/validate.py --snapshot-create t", "git status"):
            self.assertIsNone(run.search(cmd), cmd)
        gen = self.H.GENERATED
        self.assertTrue(gen.search("custom_components/deepal_companion/frontend/companion-card.js"))
        self.assertTrue(gen.search("custom_components/deepal_companion/defaults.json"))
        self.assertIsNone(gen.search("source/card.js"))
        self.assertIsNone(gen.search("custom_components/deepal_companion/frontend/companion-panel.js"))

    def test_hook_warns_when_the_exit_code_is_hidden(self):
        hidden = ("python scripts/validate.py --affected --since-snapshot t | tail -40",
                  "python .claude/task.py validate 2>&1 | grep STATUS",
                  "python .claude/task.py result; echo done",
                  "python scripts/validate.py --release | head")
        shown = ("set -o pipefail; python scripts/validate.py --affected | tail -40",
                 "python .claude/task.py validate; echo \"rc=$?\"",
                 "python scripts/validate.py --affected || echo failed",
                 "python scripts/validate.py --plan --affected | grep x",
                 "python scripts/validate.py --affected > out.txt 2>&1; echo \"rc=$?\"; grep STATUS out.txt | head")
        for cmd in hidden:
            found = self.H.VALIDATE_ANY.search(cmd) or self.H.TASK_RUN.search(cmd)
            self.assertTrue(found and self.H.hides_status(cmd, found.start()), cmd)
        for cmd in shown:
            found = self.H.VALIDATE_ANY.search(cmd) or self.H.TASK_RUN.search(cmd)
            self.assertFalse(found and self.H.hides_status(cmd, found.start()), cmd)

    def test_hook_never_fails_on_bad_input(self):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(io.StringIO()):
            old = self.H.sys.stdin
            try:
                self.H.sys.stdin = io.StringIO("not json")
                self.H.sys.argv = ["task_hook.py", "pre-bash"]
                self.assertEqual(self.H.main(), 0)
            finally:
                self.H.sys.stdin = old
        self.assertEqual(buf.getvalue(), "")

    def validate_with(self, during):
        """A passing fake run that calls during() while the tests are 'running'."""
        inner = self.fake_validate("PASS")

        def runner(cmd, on_start):
            rc = inner(cmd, on_start)
            during()
            return rc
        args = self.T.argparse.Namespace(id=None, fresh=False, retry_failed=False)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = self.T.cmd_validate(self.ctx(), args, runner=runner)
        return rc, buf.getvalue()

    def test_source_change_during_the_run_makes_the_evidence_invalid(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        rc, out = self.validate_with(lambda: self.edit("custom_components/deepal_companion/pricing.py", "\n# edited mid-run\n"))
        self.assertEqual(rc, 1, out)
        self.assertEqual(self.run_record()["state"], "unverified")
        self.assertIn("EVIDENCE: recorded INVALID", out)
        rc, out = self.validate()
        self.assertEqual(len(self.runs), 2, "the untested edit is never certified: it runs again")
        self.assertNotIn("REUSED", out)

    def test_build_output_change_during_the_run_keeps_the_evidence(self):
        self.run_cmd("start", "t")
        self.edit("source/card.js", "\n// task workflow test\n")
        rc, out = self.validate_with(lambda: self.edit("custom_components/deepal_companion/frontend/companion-card.js", "\n// rebuilt\n"))
        self.assertEqual((rc, self.run_record()["state"]), (0, "passed"), out)
        rc, out = self.validate()
        self.assertEqual((rc, len(self.runs)), (0, 1), out)
        self.assertIn("REUSED PASS", out)

    def test_registration_in_progress_starts_nothing(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        lock = self.out / "tasks" / "t.register.lock"
        lock.write_text(json.dumps({"pid": os.getpid(), "run_id": "other", "started": "s", "argv": []}), encoding="utf-8")
        try:
            rc, out = self.validate()
        finally:
            lock.unlink()
        self.assertEqual((rc, len(self.runs)), (3, 0), out)
        self.assertIn("ALREADY STARTING", out)
        rc, out = self.validate()
        self.assertEqual((rc, len(self.runs)), (0, 1), "the registration lock is released after each call")
        self.assertFalse(lock.exists())

    def test_two_simultaneous_callers_start_one_run(self):
        import threading
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        inside, leave = threading.Event(), threading.Event()
        inner = self.fake_validate("PASS")

        def slow(cmd, on_start):
            inside.set()
            leave.wait(30)
            return inner(cmd, on_start)
        args = self.T.argparse.Namespace(id=None, fresh=False, retry_failed=False)
        results = []
        first = threading.Thread(target=lambda: results.append(self.T.cmd_validate(self.ctx(), args, runner=slow)))
        with contextlib.redirect_stdout(io.StringIO()):
            first.start()
            self.assertTrue(inside.wait(30))
            second = self.T.cmd_validate(self.ctx(), args, runner=slow)
            leave.set()
            first.join(30)
        self.assertEqual((second, results, len(self.runs)), (3, [0], 1))

    def test_nonzero_exit_with_a_pass_report_is_never_reusable(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        rc, out = self.validate(status="PASS", rc=1)
        self.assertEqual(rc, 1, out)
        rc, out = self.validate()
        self.assertEqual(len(self.runs), 2, out)
        self.assertNotIn("REUSED", out)

    def test_missing_or_replaced_report_is_never_reused(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        self.validate()
        report = pathlib.Path(self.run_record()["report"])
        report.write_text(report.read_text(encoding="utf-8").replace('"PASS"', '"FAIL"'), encoding="utf-8")
        rc, out = self.validate()
        self.assertEqual(len(self.runs), 2, out)
        report = pathlib.Path(self.run_record()["report"])
        report.unlink()
        self.validate()
        self.assertEqual(len(self.runs), 3)

    def test_release_reports_are_never_reused(self):
        report = self.out / "runs" / "r1" / "report.json"
        report.parent.mkdir(parents=True)
        report.write_text(json.dumps({"run_id": "r1", "summary": {"STATUS": "PASS"}}), encoding="utf-8")
        task = {"evidence": [{"fingerprint": "f", "status": "PASS", "ids": ["a"], "mode": "release", "report": str(report),
                              "created": "c", "exit_code": 0, "run_id": "r1"}]}
        self.assertIsNone(self.T.reusable_evidence(task, "f", ["a"]))
        task["evidence"][0]["mode"] = "affected"
        self.assertIsNotNone(self.T.reusable_evidence(task, "f", ["a"]))
        self.assertIsNone(self.T.reusable_evidence(task, "f", ["a", "b"]), "a larger plan is not covered")


if __name__ == "__main__":
    unittest.main()

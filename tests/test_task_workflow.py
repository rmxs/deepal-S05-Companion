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
        # git HEAD of the (git-less) temp repo and the node version cannot change during the class run, but every
        # fingerprint() spawned two processes for them (measured: 30 spawns, ~3.6 s in one test). Same answers, asked once.
        for name in ("git_head", "tool_version"):
            cls._memoise(cls.T, name)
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

    @staticmethod
    def _memoise(module, name):
        real, seen = getattr(module, name), {}

        def cached(arg):
            key = repr(arg)
            if key not in seen:
                seen[key] = real(arg)
            return seen[key]
        setattr(module, name, cached)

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
        self.assertTrue(a["GRAPHIFY"].startswith("optional"), "docs/USAGE.md is in the graph, but edited content alone never blocks")
        self.assertNotIn("graphify", a["_open"])

    def test_metadata_outside_graph_needs_no_graph_update(self):
        self.run_cmd("start", "t")
        self.edit(".claude/notes.md", "handover style note\n")
        a = self.status()
        self.assertEqual(a["GRAPHIFY"], "current")
        self.assertEqual(a["TESTS_PLANNED"], 0)

    def test_administrative_files_never_invalidate_evidence(self):
        self.run_cmd("start", "t")
        before = self.T.fingerprint(self.ctx())
        for rel in (".claude/HANDOVER.md", ".claude/agents/note.md", ".claude/agent-board/README.md", "docs/USAGE.md", "CHANGELOG.md"):
            self.edit(rel, "\nadministrative note\n")
        self.assertEqual(self.T.fingerprint(self.ctx()), before, "notes, agent files, docs and records are not test inputs")
        self.edit("custom_components/deepal_companion/pricing.py")
        self.assertNotEqual(self.T.fingerprint(self.ctx()), before, "application source still invalidates")

    def test_small_python_change(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        a = self.status()
        self.assertGreater(a["TESTS_PLANNED"], 0)
        self.assertTrue(a["VALIDATION"].startswith("REQUIRED"))
        self.assertEqual(a["BUILD"], "not needed")
        self.assertEqual(a["LOCALIZATION"], "not affected")
        self.assertEqual(a["CHANGELOG"], "entry needed")
        self.assertTrue(a["GRAPHIFY"].startswith("optional"), "changed content alone is not a structural change")
        self.assertEqual(a["_open"], ["validation"])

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
            on_start(dead_pid())  # validate.py is gone: nothing left to wait for
            raise KeyboardInterrupt
        args = self.T.argparse.Namespace(id=None, fresh=False, retry_failed=False)
        with self.assertRaises(KeyboardInterrupt), contextlib.redirect_stdout(io.StringIO()):
            self.T.cmd_validate(self.ctx(), args, runner=interrupted)
        self.assertEqual(self.run_record()["state"], "interrupted")

    def test_ctrl_c_while_validate_py_still_runs_keeps_the_run_running(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")

        def interrupted(cmd, on_start):
            on_start(os.getpid())  # a live process stands in for validate.py, which still holds the lock
            raise KeyboardInterrupt
        args = self.T.argparse.Namespace(id=None, fresh=False, retry_failed=False)
        out = io.StringIO()
        with self.assertRaises(KeyboardInterrupt), contextlib.redirect_stdout(out):
            self.T.cmd_validate(self.ctx(), args, runner=interrupted)
        self.assertEqual(self.run_record()["state"], "running", "never 'interrupted' while its process is alive")
        self.assertIn("STILL RUNNING", out.getvalue())
        rc, text = self.validate()
        self.assertEqual((rc, len(self.runs)), (3, 0), "a second validate starts nothing while the first one runs")
        rc, text = self.run_cmd("result", "t")
        self.assertEqual(rc, 3, text)

    def test_default_runner_stops_the_child_when_interrupted(self):
        child = []

        def on_start(pid):
            child.append(pid)
            raise KeyboardInterrupt
        run = self.T.default_runner(self.ctx())
        with self.assertRaises(KeyboardInterrupt):
            run([sys.executable, "-c", "import time; time.sleep(120)"], on_start)
        self.assertEqual(len(child), 1)
        self.assertFalse(self.T.load_validate(self.repo).pid_alive(child[0]), "the child was stopped before task.py unwound")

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

    def test_new_file_blocks_finish_until_graph_updated(self):
        self.run_cmd("start", "t")
        self.edit("source/brand-new-module.js", "export const x = 1;\n")
        rc, out = self.run_cmd("finish")
        self.assertEqual(rc, 1, out)
        self.assertIn("graphify", out.split("still required:")[1], "a new file is a structural change")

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
        self.assertIn("still required: validation", out)
        self.assertNotIn("graphify", out.split("still required:")[1], "edited content never gates closure")
        self.validate()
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

    # task ownership: current.json is shared by every session, so explicit IDs win and every command names its target
    def validate_id(self, tid):
        args = self.T.argparse.Namespace(id=tid, fresh=False, retry_failed=False)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = self.T.cmd_validate(self.ctx(), args, runner=self.fake_validate("PASS"))
        return rc, buf.getvalue()

    def test_explicit_id_is_targeted_even_when_current_names_another_task(self):
        self.run_cmd("start", "t")
        baseline = self.T.load_task(self.ctx(), "t")["snapshot"]
        self.edit("custom_components/deepal_companion/pricing.py")
        rc, out = self.run_cmd("start", "other")
        self.assertIn("current.json named task t", out, "switching the shared pointer is reported")
        self.assertEqual(self.T.current_id(self.ctx()), "other")
        rc, out = self.validate_id("t")
        self.assertEqual(rc, 0, out)
        self.assertIn("TASK: t (explicit)", out)
        self.assertTrue((self.out / "tasks" / "t.run.json").exists())
        self.assertFalse((self.out / "tasks" / "other.run.json").exists(), "the task in current.json is not touched")
        rc, out = self.run_cmd("result", "t")
        self.assertEqual(rc, 0, out)
        self.assertIn("TASK: t (explicit)", out)
        rc, out = self.run_cmd("result")
        self.assertIn("TASK: other (from current.json", out, "an implicit target is named as such")
        self.assertEqual(rc, 4, out)
        rc, out = self.run_cmd("status")
        self.assertIn("TASK: other (from current.json", out)
        rc, out = self.run_cmd("start", "t")
        self.assertIn("already exists", out)
        self.assertEqual(self.T.load_task(self.ctx(), "t")["snapshot"], baseline, "start on an existing ID keeps its baseline")

    def test_commands_without_id_refuse_when_current_is_missing(self):
        self.run_cmd("start", "t")
        (self.out / "tasks" / "current.json").unlink()
        for cmd in ("status", "validate", "result", "finish"):
            rc, out = self.run_cmd(cmd)
            self.assertEqual(rc, 2, f"{cmd}: {out}")
            self.assertIn("pass the task ID explicitly", out)
        self.assertEqual(self.runs, [])
        rc, out = self.run_cmd("status", "t")
        self.assertEqual(rc, 0, out)
        self.assertIn("TASK: t (explicit)", out)

    def test_running_record_with_a_reused_pid_is_not_live(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        rec = self.fake_running(os.getpid())
        rec["pid_created"] = "another-process"  # this pid now belongs to a different process
        self.T.write_json(self.T.run_path(self.ctx(), "t"), rec)
        rc, out = self.run_cmd("result", "t")
        self.assertEqual(rc, 4, out)
        self.assertIn("STATE: interrupted", out)
        rec = self.fake_running(os.getpid())
        rec["pid_created"] = self.T.load_validate(self.repo).process_start_time(os.getpid())
        self.T.write_json(self.T.run_path(self.ctx(), "t"), rec)
        rc, out = self.run_cmd("result", "t")
        self.assertEqual(rc, 3, "the same process (pid and creation time) is still running")

    def test_interrupted_validate_py_exit_marks_the_run_interrupted(self):
        self.run_cmd("start", "t")
        self.edit("custom_components/deepal_companion/pricing.py")
        rc, out = self.validate(rc=130, write=False)
        self.assertEqual(self.run_record()["state"], "interrupted", out)

    def test_hook_warns_on_lock_polling_and_ignores_lock_commands(self):
        for cmd in ("while [ -f validate.lock ]; do sleep 20; done",
                    "until ! test -e \"$D/validate.lock\"; do sleep 5; done",
                    "sleep 60; cat validate.lock"):
            self.assertTrue(self.H.LOCK_POLL.search(cmd), cmd)
        for cmd in ("python scripts/validate.py --lock-status", "cat validate.lock", "git status"):
            self.assertIsNone(self.H.LOCK_POLL.search(cmd), cmd)
        for cmd in ("python scripts/validate.py --lock-status", "python scripts/validate.py --reclaim-stale-lock"):
            self.assertIsNone(self.H.VALIDATE_RUN.search(cmd), cmd)

    # shared evidence and combined validation (validate-batch): several open tasks, one run, per-task decisions
    PRICING = "custom_components/deepal_companion/pricing.py"

    def two_tasks(self, *names):
        names = names or ("t", "u")
        for n in names:
            self.run_cmd("start", n)
        self.edit(self.PRICING)
        self.run_cmd("start", names[0])  # the plain helpers (validate, status) act on the first task

    def batch(self, *ids, status="PASS", rc=None, plan=False, fresh=False, retry=False, failing=()):
        args = self.T.argparse.Namespace(ids=list(ids), plan=plan, fresh=fresh, retry_failed=retry)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = self.T.cmd_validate_batch(self.ctx(), args, runner=self.fake_validate(status, rc, True, failing))
        return code, buf.getvalue()

    def shared(self, ids=None):
        ctx = self.ctx()
        return self.T.shared_evidence(ctx, self.T.fingerprint(ctx), ids if ids is not None else self.plan_ids())

    def task_file(self, tid):
        return (self.out / "tasks" / f"{tid}.json").read_bytes()

    def rewrite_report(self, mutate):
        path = pathlib.Path(self.run_record()["report"])
        data = json.loads(path.read_text(encoding="utf-8"))
        mutate(data)
        path.write_text(json.dumps(data), encoding="utf-8")

    def test_run_of_one_task_satisfies_another_and_leaves_the_original_untouched(self):
        self.two_tasks()
        self.validate()
        before = self.task_file("t")
        rc, out = self.validate_id("u")
        self.assertEqual((rc, len(self.runs)), (0, 1), out)
        self.assertIn("REUSED PASS shared from task t", out)
        self.assertEqual(self.task_file("t"), before, "the source task's records are never rewritten")
        u = self.T.load_task(self.ctx(), "u")["evidence"][-1]
        self.assertEqual(u["shared_from"]["task"], "t")
        self.assertEqual(u["report"], self.run_record()["report"])
        self.assertTrue(self.status("u")["VALIDATION"].startswith("CURRENT (PASS"))
        # a legacy record (no registry hash or repo stored) still serves its own task but is refused across tasks
        for tid in ("t", "u"):
            task = self.T.load_task(self.ctx(), tid)
            for e in task["evidence"]:
                for k in ("recorded_ns", "registry", "repo", "run_fingerprint"):
                    e.pop(k, None)
            self.T.save_task(self.ctx(), task)
        self.assertIsNone(self.shared())
        self.assertTrue(self.status("t")["VALIDATION"].startswith("CURRENT (PASS"))

    def test_shared_evidence_needs_every_required_check(self):
        self.two_tasks()
        self.validate()
        ids = self.plan_ids()
        self.assertIsNotNone(self.shared(ids[:1]))
        self.assertIsNone(self.shared(ids + ["not_in_that_run"]), "a larger required set is not covered")
        self.assertIsNone(self.shared([]), "nothing required means nothing to share")
        for status in ("SKIPPED", "PENDING_CI", "FAILED"):  # the summary says PASS, the per-test result decides
            self.rewrite_report(lambda d, s=status: d["results"][0].update(status=s))
            self.assertIsNone(self.shared(ids), status)
            self.assertIsNotNone(self.shared(ids[1:]), "the other checks did pass")
            self.rewrite_report(lambda d: d["results"][0].update(status="PASSED"))
        self.rewrite_report(lambda d: d["results"].pop(0))
        self.assertIsNone(self.shared(ids), "a check missing from the report is not covered")

    def test_shared_evidence_rejects_changes_and_bad_records(self):
        self.two_tasks()
        self.validate()
        ids = self.plan_ids()
        task = self.T.load_task(self.ctx(), "t")
        good = json.dumps(task)
        for field, value in (("registry", "0" * 64), ("head", "other"), ("repo", "elsewhere"), ("invalid", "changed mid-run"),
                             ("exit_code", 1), ("exit_code_derived", True), ("mode", "release"), ("status", "FAIL")):
            bad = json.loads(good)
            bad["evidence"][-1][field] = value
            self.T.save_task(self.ctx(), bad)
            self.assertIsNone(self.shared(ids), field)
        self.T.save_task(self.ctx(), json.loads(good))
        self.assertIsNotNone(self.shared(ids))
        self.rewrite_report(lambda d: d.update(run_id="someone-else"))
        self.assertIsNone(self.shared(ids), "report identity must match the record")
        self.rewrite_report(lambda d: d.update(run_id=self.run_record()["run_id"]))
        self.assertIsNotNone(self.shared(ids))
        self.rewrite_report(lambda d: d["summary"].update(MODE="release"))
        self.assertIsNone(self.shared(ids), "release reports are never reused")
        self.rewrite_report(lambda d: d["summary"].update(MODE="affected"))
        report = pathlib.Path(self.run_record()["report"])
        text = report.read_text(encoding="utf-8")
        report.unlink()
        self.assertIsNone(self.shared(ids), "missing report")
        report.write_text(text, encoding="utf-8")
        self.T.save_task(self.ctx(), json.loads(good))
        self.edit(self.PRICING, "\n# changed inputs\n")
        self.assertIsNone(self.shared(ids), "changed fingerprint")

    def test_failed_run_is_never_shared_and_a_newer_failure_blocks_an_older_pass(self):
        self.two_tasks()
        self.validate(status="FAIL")
        self.assertIsNone(self.shared())
        # an older PASS from another task, then a newer failure of a required check
        self.validate("--fresh")
        self.assertIsNotNone(self.shared())
        self.validate("--fresh", status="FAIL")
        self.assertIsNone(self.shared(), "the newest relevant failure wins over the older pass")
        self.validate("--retry-failed")
        self.assertIsNotNone(self.shared(), "a newer pass on the same inputs supersedes the failure")

    def test_retry_failed_provenance_is_checked_across_tasks(self):
        self.two_tasks()
        ids = self.plan_ids()
        self.assertGreater(len(ids), 1)
        self.validate(status="FAIL", failing=(ids[0],))
        failed_report = pathlib.Path(self.run_record()["report"])
        self.validate("--retry-failed")
        self.assertIsNotNone(self.shared(ids), "the rerun plus the verified earlier passes cover every check")
        failed_report.rename(failed_report.with_name("moved.json"))
        self.assertIsNone(self.shared(ids), "without the earlier report the rerun covers only what it reran")
        failed_report.with_name("moved.json").rename(failed_report)
        self.assertIsNotNone(self.shared(ids))
        data = json.loads(failed_report.read_text(encoding="utf-8"))
        data["results"][-1]["status"] = "FAILED"
        failed_report.write_text(json.dumps(data), encoding="utf-8")
        self.assertIsNone(self.shared(ids), "a not-rerun test the earlier report shows as failed is not counted")

    def test_batch_plan_combines_without_duplicates_and_changes_nothing(self):
        self.two_tasks("t", "u", "v", "w")
        files = {p: p.read_bytes() for p in (self.out / "tasks").glob("*")}
        rc, out = self.batch("t", "u", "v", "w", plan=True)
        self.assertEqual(rc, 0, out)
        n = len(self.plan_ids())
        self.assertIn(f"COMBINED: {n} checks to run (deduplicated from {4 * n}", out)
        for tid in "tuvw":
            self.assertIn(f"{tid}: {n} checks", out)
        self.assertIn("ESTIMATE:", out)
        self.assertIn("ALREADY_PASSED_ON_IDENTICAL_INPUTS: 0", out)
        self.assertEqual(len(self.runs), 0)
        self.assertEqual({p: p.read_bytes() for p in (self.out / "tasks").glob("*")}, files, "--plan writes nothing")
        # component-aware selection is the planner's own: a one-task batch equals the task's plan
        rc, out = self.batch("t", plan=True)
        self.assertIn(f"COMBINED: {n} checks to run", out)

    def test_one_batch_run_satisfies_four_tasks_and_keeps_the_baselines(self):
        self.two_tasks("t", "u", "v", "w")
        snaps = {t: pathlib.Path(self.T.load_task(self.ctx(), t)["snapshot"]).read_bytes() for t in "tuvw"}
        rc, out = self.batch("t", "u", "v", "w")
        self.assertEqual((rc, len(self.runs)), (0, 1), out)
        self.assertIn("--tests", self.runs[0])
        for tid in "tuvw":
            self.assertIn(f"TASK {tid}: SATISFIED", out)
            ev = self.T.load_task(self.ctx(), tid)["evidence"][-1]
            self.assertEqual(ev["batch"]["tasks"], ["t", "u", "v", "w"])
            self.assertTrue(self.status(tid)["VALIDATION"].startswith("CURRENT"))
            self.assertEqual(pathlib.Path(self.T.load_task(self.ctx(), tid)["snapshot"]).read_bytes(), snaps[tid])
        rc, out = self.batch("t", "u", "v", "w")
        self.assertEqual((rc, len(self.runs)), (0, 1), out)
        self.assertIn("REUSED for every task", out)
        # the single-task path reuses the same run too
        rc, out = self.validate_id("v")
        self.assertEqual(len(self.runs), 1, out)

    def test_batch_failure_marks_no_task(self):
        self.two_tasks("t", "u")
        ids = self.plan_ids()
        rc, out = self.batch("t", "u", status="FAIL", failing=(ids[0],))
        self.assertEqual(rc, 1, out)
        self.assertIn("TASK t: NOT SATISFIED", out)
        for tid in "tu":
            self.assertTrue(self.status(tid)["VALIDATION"].startswith("REQUIRED"), tid)
            self.assertEqual(self.T.load_task(self.ctx(), tid)["evidence"][-1]["status"], "FAIL", "failure history is kept")
        rc, out = self.batch("t", "u")
        self.assertEqual((rc, len(self.runs)), (1, 1), out)
        self.assertIn("PRESERVED FAIL", out)
        rc, out = self.batch("t", "u", retry=True)
        self.assertEqual(rc, 0, out)
        self.assertIn("--failed", self.runs[-1])
        self.assertIn("TASK u: SATISFIED", out)
        # a run whose exit code is not 0 never satisfies a task, whatever its report says
        self.edit(self.PRICING, "\n# next inputs\n")
        rc, out = self.batch("t", "u", status="PASS", rc=1)
        self.assertEqual(rc, 1, out)
        self.assertNotIn("SATISFIED\n", out.replace("NOT SATISFIED", ""))

    def test_batch_with_unknown_or_duplicate_ids_runs_nothing(self):
        self.two_tasks()
        for argv in (("t", "t"), ("t", "nope")):
            rc, out = self.run_cmd("validate-batch", *argv, "--plan")
            self.assertEqual(rc, 2, out)
        self.assertEqual(len(self.runs), 0)
        with self.assertRaises(self.T.TaskError):
            self.batch("t", "nope")
        self.assertEqual(len(self.runs), 0)

    def test_batch_registration_in_progress_starts_nothing(self):
        self.two_tasks()
        lock = self.out / "tasks" / (self.T.batch_key(["t", "u"]) + ".register.lock")
        lock.write_text(json.dumps({"pid": os.getpid(), "run_id": "other", "started": "s", "argv": []}), encoding="utf-8")
        try:
            rc, out = self.batch("t", "u")
        finally:
            lock.unlink()
        self.assertEqual((rc, len(self.runs)), (3, 0), out)
        self.assertIn("ALREADY STARTING", out)

    def test_batch_changed_input_during_the_run_satisfies_nothing(self):
        self.two_tasks()

        def edit_midrun(cmd, on_start):
            code = self.fake_validate("PASS")(cmd, on_start)
            self.edit(self.PRICING, "\n# edited mid-run\n")
            return code
        args = self.T.argparse.Namespace(ids=["t", "u"], plan=False, fresh=False, retry_failed=False)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = self.T.cmd_validate_batch(self.ctx(), args, runner=edit_midrun)
        self.assertEqual(rc, 1, buf.getvalue())
        self.assertIn("NOT SATISFIED: run invalid", buf.getvalue())
        self.assertTrue(self.status("t")["VALIDATION"].startswith("REQUIRED"))

    def test_lost_batch_output_is_collected_by_rerunning(self):
        self.two_tasks()
        rec_path = self.out / "tasks" / (self.T.batch_key(["t", "u"]) + ".run.json")
        ids = self.plan_ids()
        run_id = "lost-batch"
        report = self.write_report(self.out / "runs" / run_id, "PASS")
        rec = {"batch": True, "record": rec_path.name, "tasks": ["t", "u"], "task": "t", "run_id": run_id,
               "fingerprint": self.T.fingerprint(self.ctx()), "source_fingerprint": self.T.fingerprint(self.ctx(), generated=False),
               "scope": {"mode": "tests", "ids": ids, "required": {"t": ids, "u": ids}}, "pid": dead_pid(), "owner_pid": dead_pid(),
               "state": "running", "report": str(report), "exit_code": None, "started": "s", "finished": None}
        self.T.write_json(rec_path, rec)
        rc, out = self.batch("t", "u")
        first = self.T.load_task(self.ctx(), "t")["evidence"][0]
        self.assertEqual((first["run_id"], first["exit_code_derived"]), (run_id, True), "the lost run was collected")
        self.assertEqual(len(self.runs), 1, "a derived exit code is never trusted as evidence: the checks run again")
        self.assertEqual(rc, 0, out)

    def test_finish_closes_when_shared_evidence_is_the_only_requirement(self):
        self.two_tasks()
        self.validate()
        rc, out = self.run_cmd("finish", "u")
        self.assertEqual(rc, 0, out)
        self.assertNotIn("still required", out)
        task = self.T.load_task(self.ctx(), "u")
        self.assertEqual(task["evidence"][-1]["shared_from"]["task"], "t")
        self.assertIn("finished", task)
        self.assertNotIn("finished", self.T.load_task(self.ctx(), "t"), "t is closed only by its own finish")

    def test_release_and_full_runs_follow_the_same_rules(self):
        self.two_tasks()
        self.validate()
        ids = self.plan_ids()
        self.rewrite_report(lambda d: d["summary"].update(MODE="full"))
        task = self.T.load_task(self.ctx(), "t")
        task["evidence"][-1]["mode"] = "full"
        self.T.save_task(self.ctx(), task)
        self.assertIsNotNone(self.shared(ids), "a full run that passed every required check may stand in")
        task["evidence"][-1]["mode"] = "release"
        self.T.save_task(self.ctx(), task)
        self.assertIsNone(self.shared(ids))

    # hand-made records: exact control over order, results and environment
    def plant(self, tid, name, results, status="PASS", ns=100, **extra):
        ctx = self.ctx()
        path = self.out / "runs" / name / "report.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"run_id": name, "summary": {"STATUS": status, "MODE": "affected"}, "previous": extra.pop("previous", None),
                                    "results": [{"id": k, "status": v} for k, v in results.items()]}), encoding="utf-8")
        task = self.T.load_task(ctx, tid)
        ev = {"created": "c", "report": str(path), "status": status, "mode": "affected", "ids": list(results),
              "fingerprint": self.T.fingerprint(ctx), "head": self.T.git_head(ctx.repo), "registry": self.T.registry_hash(ctx),
              "repo": str(ctx.repo), "run_id": name, "exit_code": 0 if status == "PASS" else 1, "exit_code_derived": False,
              "finished": "f", "recorded_ns": ns}
        ev.update(extra)
        task.setdefault("evidence", []).append(ev)
        self.T.save_task(ctx, task)
        return ev

    def python_module(self):
        reg = self.ctx().registry
        tooling = {"py:" + n for n in reg.get("python_tooling_tests", [])}
        return next(x["id"] for x in reg["tests"] if x["kind"] == "python_module" and x["id"] not in tooling)

    def test_failed_covering_suite_blocks_an_older_pass(self):
        self.two_tasks("t", "u", "v")
        for required, suite in ((["browser_SEATS_ONLY"], "browser_default"), ([self.python_module()], "py_backend")):
            self.plant("t", f"ok-{suite}", {suite: "PASSED"}, ns=100)
            self.assertIsNotNone(self.shared(required), suite)
            self.plant("u", f"bad-{suite}", {suite: "FAILED"}, status="FAIL", ns=200)
            self.assertIsNone(self.shared(required), f"{suite} failed later on the same inputs")
            self.plant("v", f"fixed-{suite}", {suite: "PASSED"}, ns=300)
            self.assertIsNotNone(self.shared(required), "a newer pass supersedes")
            for tid in "tuv":
                task = self.T.load_task(self.ctx(), tid)
                task["evidence"] = []
                self.T.save_task(self.ctx(), task)

    def test_failed_full_suite_blocks_an_older_backend_pass(self):
        self.two_tasks("t", "u")
        module = self.python_module()
        self.plant("t", "ok", {"py_backend": "PASSED"}, ns=100)
        self.assertIsNotNone(self.shared([module]))
        self.plant("u", "bad", {"py_unittest": "FAILED"}, status="FAIL", ns=200)
        self.assertIsNone(self.shared([module]))

    def test_sharing_does_not_launder_an_older_pass_past_a_newer_failure(self):
        self.two_tasks("t", "u", "v")
        passed = self.plant("t", "A", {"browser_default": "PASSED"}, ns=100)
        self.plant("u", "F", {"browser_default": "FAILED"}, status="FAIL", ns=200)
        ctx = self.ctx()
        v = self.T.load_task(ctx, "v")
        self.T.record_shared(ctx, v, (passed, "t", {"browser_default"}))
        self.T.save_task(ctx, v)
        self.assertEqual(self.T.load_task(ctx, "v")["evidence"][-1]["recorded_ns"], 100, "a share keeps the source run's order")
        self.assertIsNone(self.shared(["browser_default"]))

    def test_legacy_records_without_environment_are_refused(self):
        self.two_tasks("t", "u")
        for field in ("head", "registry", "repo"):
            self.plant("t", f"legacy-{field}", {"browser_default": "PASSED"}, **{field: None})
            self.assertIsNone(self.shared(["browser_default"]), field)
            task = self.T.load_task(self.ctx(), "t")
            task["evidence"] = []
            self.T.save_task(self.ctx(), task)

    def test_unreadable_time_on_a_failing_record_blocks(self):
        self.two_tasks("t", "u")
        self.plant("t", "A", {"browser_default": "PASSED"}, ns=100)
        self.plant("u", "F", {"browser_default": "FAILED"}, status="FAIL", ns=None, finished="garbage", created="garbage")
        self.assertIsNone(self.shared(["browser_default"]))

    def test_retry_chain_rejects_an_invalid_previous_record(self):
        self.two_tasks("t", "u")
        first = self.plant("t", "R1", {"a": "PASSED", "b": "PASSED", "c": "FAILED"}, status="FAIL", ns=100)
        self.plant("t", "R2", {"c": "PASSED"}, ns=200,
                   previous={"report": first["report"], "summary": {"STATUS": "FAIL"}, "not_rerun": ["a", "b"]})
        self.assertIsNotNone(self.shared(["a", "b", "c"]), "valid chain")
        task = self.T.load_task(self.ctx(), "t")
        task["evidence"][0].update(status="INVALID", invalid="inputs changed during the run")
        self.T.save_task(self.ctx(), task)
        self.assertIsNone(self.shared(["a", "b", "c"]), "an invalid previous record proves nothing")
        self.assertIsNotNone(self.shared(["c"]))

    def test_multi_task_batch_keeps_component_and_broad_selection(self):
        self.run_cmd("start", "broad")
        self.edit("source/card.js", "\n// task workflow test\n")
        self.run_cmd("start", "narrow")
        self.edit("source/companion-stats.js", "\n// task workflow test\n")
        ctx = self.ctx()
        broad = set(self.T.plan_for(ctx, self.T.load_task(ctx, "broad"))[2])
        narrow = set(self.T.plan_for(ctx, self.T.load_task(ctx, "narrow"))[2])
        self.assertLess(len(narrow), len(broad), "the later task sees only the component file and stays narrow")
        rc, out = self.batch("broad", "narrow", plan=True)
        self.assertEqual(rc, 0, out)
        self.assertIn(f"broad: {len(broad)} checks", out)
        self.assertIn(f"narrow: {len(narrow)} checks", out)
        combined = int(re.search(r"COMBINED: (\d+) checks to run \(deduplicated from (\d+)", out).group(1))
        self.assertIn(f"deduplicated from {len(broad) + len(narrow)} ", out)
        self.assertTrue(len(broad) <= combined <= len(broad | narrow), out)

    def test_validate_py_lock_blocks_a_second_batch_and_a_second_validate(self):
        self.two_tasks()
        outcome = {}

        def holder(cmd, on_start):  # plays validate.py: holds ITS lock while another caller tries
            on_start(os.getpid())
            self.runs.append(cmd)
            self.ctx().V.acquire_lock(self.out, "holder", ["validate.py"])
            try:
                args = self.T.argparse.Namespace(ids=["t"], plan=False, fresh=True, retry_failed=False)
                buf = io.StringIO()
                with contextlib.redirect_stdout(buf):
                    outcome["batch"] = self.T.cmd_validate_batch(self.ctx(), args, runner=contender)
                    outcome["validate"] = self.T.cmd_validate(self.ctx(), self.T.argparse.Namespace(id="t", fresh=True, retry_failed=False),
                                                              runner=contender)
                outcome["text"] = buf.getvalue()
            finally:
                self.ctx().V.release_lock(self.out, "holder")
            self.write_report(self.out / "runs" / cmd[cmd.index("--run-id") + 1], "PASS")
            return 0

        def contender(cmd, on_start):
            on_start(os.getpid())
            try:
                self.ctx().V.acquire_lock(self.out, "contender", ["validate.py"])
            except Exception as error:
                self.assertEqual(type(error).__name__, "UsageError")
                self.runs.append("blocked")
                return 2
            self.fail("the lock must be held")

        args = self.T.argparse.Namespace(ids=["t", "u"], plan=False, fresh=False, retry_failed=False)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = self.T.cmd_validate_batch(self.ctx(), args, runner=holder)
        self.assertEqual(rc, 0, buf.getvalue())
        self.assertEqual(outcome["batch"], 2, outcome.get("text"))
        self.assertEqual(outcome["validate"], 2, outcome.get("text"))
        self.assertIn("BLOCKED", outcome["text"])
        for tid in "tu":
            self.assertEqual(len(self.T.load_task(self.ctx(), tid).get("evidence", [])), 1, "the blocked callers recorded nothing")

    def test_batch_fresh_ignores_evidence_like_validate_fresh(self):
        self.two_tasks()
        self.batch("t", "u")
        self.assertEqual(len(self.runs), 1)
        rc, out = self.batch("t", "u", plan=True, fresh=True)
        self.assertIn("needs a run", out)
        rc, out = self.batch("t", "u", fresh=True)
        self.assertEqual((rc, len(self.runs)), (0, 2), out)
        rc, out = self.batch("t", "u")
        self.assertEqual(len(self.runs), 2, "without --fresh the evidence is used")


if __name__ == "__main__":
    unittest.main()

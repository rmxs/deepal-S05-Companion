"""Release engine (.claude/release.py) against temporary Git repositories and a scripted fake `gh`.

No real commit, push, tag or GitHub release is made: origin is a local bare repository and `gh` is a small script
whose answers come from a JSON state file. Local-only tooling: .claude/ is git-ignored, so in CI (and in any checkout
without the engine) the whole class is skipped.
"""
from __future__ import annotations

import gzip
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
ENGINE = ROOT / ".claude" / "release.py"
COMP = "custom_components/deepal_companion"

FAKE_GH = r'''
import json, os, pathlib, subprocess, sys
state_path = pathlib.Path(os.environ["FAKE_GH_STATE"])
st = json.loads(state_path.read_text())
args = sys.argv[1:]
st.setdefault("calls", []).append(args)
def done(out="", code=0, err=""):
    state_path.write_text(json.dumps(st))
    sys.stdout.write(out); sys.stderr.write(err); sys.exit(code)
def tip():
    return subprocess.run(["git", "--git-dir", st["origin"], "rev-parse", "refs/heads/" + st["branch"]],
                          capture_output=True, text=True).stdout.strip()
if st.get("net_error"):
    done(code=1, err=st["net_error"])
if args[:2] == ["api", "user"]:
    done(json.dumps({"login": st.get("user", "rmxs")}))
if args[:1] == ["api"] and "releases/latest" in args[1]:
    done(json.dumps({"tag": st.get("latest")}))
if args[:2] == ["release", "view"]:
    rel = st.get("releases", {}).get(args[2])
    done(json.dumps(rel)) if rel else done(code=1, err="release not found")
if args[:2] == ["release", "create"]:
    tag, target = args[2], args[args.index("--target") + 1]
    subprocess.run(["git", "--git-dir", st["origin"], "tag", tag, target], check=True)
    st.setdefault("releases", {})[tag] = {"tagName": tag, "name": args[args.index("--title") + 1], "isDraft": False,
        "isPrerelease": "--prerelease" in args, "targetCommitish": target, "author": {"login": "rmxs"},
        "body": pathlib.Path(args[args.index("--notes-file") + 1]).read_text(encoding="utf-8"), "url": "https://x/" + tag}
    if "--latest" in args:
        st["latest"] = tag
    done("https://x/" + tag)
if args[:2] == ["run", "list"]:
    ci = st.get("ci", "none")
    if ci == "none":
        done("[]")
    sha = "0" * 40 if ci == "wrong_sha" else tip()
    done(json.dumps([{"databaseId": 7, "headSha": sha, "status": "completed", "conclusion": "success", "event": "push",
                      "headBranch": st["branch"], "workflowName": "Validate"}]))
if args[:2] == ["run", "watch"]:
    done()
if args[:2] == ["run", "view"]:
    ci = st.get("ci")
    jobs = [{"name": n, "conclusion": "failure" if ci == "fail:" + n else "success",
             "steps": [{"name": "Run hacs/action@main", "conclusion": "failure"}] if ci == "fail:" + n else []}
            for n in ("tests", "hassfest", "hacs")]
    done(json.dumps({"headSha": tip(), "status": "completed", "jobs": jobs,
                     "conclusion": "failure" if ci.startswith("fail") else "success"}))
done(code=2, err="fake gh: unhandled " + " ".join(args))
'''


def git(repo, *args, check=True):
    return subprocess.run(["git", *args], cwd=repo, capture_output=True, text=True, check=check).stdout


def _copy_repo(source, target):
    """Copy a repository template for one test. Files under .git/objects are immutable once written (a commit adds
    new loose objects and a push adds new files), so they are hardlinked; everything a test may edit is copied."""
    import shutil

    def copy(src, dst):
        text = str(src).replace("\\", "/")
        if "/.git/objects/" in text or "/origin.git/objects/" in text:
            try:
                os.link(src, dst)
                return dst
            except OSError:
                pass
        return shutil.copy2(src, dst)
    shutil.copytree(source, target, copy_function=copy)


@unittest.skipUnless(ENGINE.exists(), "local-only tooling: .claude/release.py is not in this checkout")
class ReleaseEngineTests(unittest.TestCase):
    _template = None

    @classmethod
    def _build_template(cls):
        """The base repository (bare origin with the base commit pushed, work tree with the 1.0.0-b2 edits) is built once with Git
        and copied for every test: the copy needs one `git remote set-url` instead of about twenty process starts."""
        tmp = pathlib.Path(tempfile.mkdtemp(prefix="deepal-release-tpl-"))
        origin, repo = tmp / "origin.git", tmp / "work"
        subprocess.run(["git", "init", "-q", "--bare", "-b", "rel", str(origin)], check=True)
        subprocess.run(["git", "init", "-q", "-b", "rel", str(repo)], check=True)
        for k, v in (("user.name", "rmxs"), ("user.email", "rmxs@example.invalid"), ("core.autocrlf", "false"),
                     ("commit.gpgsign", "false")):
            git(repo, "config", k, v)
        git(repo, "remote", "add", "origin", str(origin))
        helper = cls("test_valid_plan_is_a_dry_run")
        helper.repo = repo
        helper.write_version("1.0.0-b1", "Old")
        helper.write("scripts/validate.py", "print('v')\n")
        helper.write(".github/workflows/validate.yml", "jobs:\n  tests:\n    steps:\n      - run: python scripts/validate.py\n")
        git(repo, "add", "-A")
        git(repo, "commit", "-q", "-m", "base")
        git(repo, "push", "-q", "origin", "rel")
        helper.write_version("1.0.0-b2", "Fixes")
        cls._template = tmp

    @classmethod
    def tearDownClass(cls):
        if cls._template:
            import shutil, stat
            shutil.rmtree(cls._template, onerror=lambda f, p, e: (os.chmod(p, stat.S_IWRITE), f(p)))
            cls._template = None

    def setUp(self):
        import shutil
        if ReleaseEngineTests._template is None:
            ReleaseEngineTests._build_template()
        self.tmp = pathlib.Path(tempfile.mkdtemp(prefix="deepal-release-"))
        self.origin = self.tmp / "origin.git"
        self.repo = self.tmp / "work"
        _copy_repo(ReleaseEngineTests._template / "origin.git", self.origin)
        _copy_repo(ReleaseEngineTests._template / "work", self.repo)
        git(self.repo, "remote", "set-url", "origin", str(self.origin))
        self.files = [f"{COMP}/const.py", f"{COMP}/manifest.json", "package.json", "package-lock.json",
                      f"{COMP}/frontend/companion-card.js", f"{COMP}/frontend/companion-card.js.gz", "CHANGELOG.md"]
        self.state = self.tmp / "gh.json"
        self.gh_state(origin=str(self.origin), branch="rel", ci="success")
        (self.tmp / "fake_gh.py").write_text(FAKE_GH)
        self.env = dict(os.environ, DEEPAL_RELEASE_REPO=str(self.repo), FAKE_GH_STATE=str(self.state),
                        DEEPAL_RELEASE_GH=json.dumps([sys.executable, str(self.tmp / "fake_gh.py")]),
                        DEEPAL_RELEASE_VALIDATE=json.dumps([sys.executable, "-c", "print('STATUS: PASS')"]),
                        DEEPAL_RELEASE_REMOTE_PATTERN=r"origin\.git$", DEEPAL_RELEASE_POLL_S="0.05", PYTHONIOENCODING="utf-8")

    def tearDown(self):
        import shutil, stat
        shutil.rmtree(self.tmp, onerror=lambda f, p, e: (os.chmod(p, stat.S_IWRITE), f(p)))

    # ------------------------------------------------------------------ helpers
    def write(self, rel, text):
        p = self.repo / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8", newline="\n")

    def write_version(self, v, title, lock=None, heading=None):
        self.write(f"{COMP}/const.py", f'VERSION = "{v}"\n')
        self.write(f"{COMP}/manifest.json", json.dumps({"domain": "d", "version": v}))
        self.write("package.json", json.dumps({"name": "d", "version": v}))
        lv = lock or v
        self.write("package-lock.json", json.dumps({"name": "d", "version": lv, "packages": {"": {"version": lv}}}))
        card = f'const CARD_VERSION = "{v}";\nimport "./x.js?v={v}&rev=1";\n'
        self.write(f"{COMP}/frontend/companion-card.js", card)
        (self.repo / f"{COMP}/frontend/companion-card.js.gz").write_bytes(gzip.compress(card.encode(), mtime=0))
        self.write("CHANGELOG.md", f"# Changelog\n\n## {heading or v + ' — Beta'}\n\n### {title}\n- change\n\n## 0.9.0\n- old\n")

    def gh_state(self, **kw):
        st = json.loads(self.state.read_text()) if self.state.exists() else {}
        st.update(kw)
        self.state.write_text(json.dumps(st))

    def gh_calls(self):
        return json.loads(self.state.read_text()).get("calls", [])

    def engine(self, *args):
        cp = subprocess.run([sys.executable, str(ENGINE), *args], cwd=self.repo, env=self.env, capture_output=True, text=True,
                            encoding="utf-8", errors="replace")
        return cp.returncode, cp.stdout + cp.stderr

    def plan(self, version="1.0.0-b2", files=None, expect=0):
        rc, out = self.engine("plan", "--version", version, "--summary", "fixes", "--files", *(files or self.files))
        self.assertEqual(rc, expect, out)
        return next((l.split(": ")[1] for l in out.splitlines() if l.startswith("PLAN_ID")), None), out

    def execute(self, pid, version="1.0.0-b2", branch="rel", *extra):
        return self.engine("execute", "--version", version, "--branch", branch, "--approve", pid, *extra)

    def snapshot(self):
        return (git(self.repo, "rev-parse", "HEAD"), git(self.repo, "status", "--porcelain"), git(self.repo, "tag"),
                git(self.origin, "show-ref", check=False))

    # ------------------------------------------------------------------ scenarios
    def test_valid_plan_is_a_dry_run(self):
        before = self.snapshot()
        pid, out = self.plan()
        self.assertRegex(pid, r"^[0-9a-f]{12}$")
        self.assertIn("pre-release", out)
        self.assertEqual(self.snapshot(), before)
        mutating = [c for c in self.gh_calls() if c[:2] in (["release", "create"], ["release", "edit"], ["release", "delete"])]
        self.assertEqual(mutating, [])

    def test_version_mismatch_stops(self):
        self.write_version("1.0.0-b2", "Fixes", lock="1.0.0-b1")
        _, out = self.plan(expect=1)
        self.assertIn("package-lock.json version is '1.0.0-b1'", out)

    def test_changelog_section_must_be_newest_and_beta(self):
        self.write_version("1.0.0-b2", "Fixes", heading="1.0.0-b2")
        _, out = self.plan(expect=1)
        self.assertIn("expected '## 1.0.0-b2 — Beta'", out)

    def test_unexpected_staged_file_stops(self):
        self.write("other.txt", "x")
        git(self.repo, "add", "other.txt")
        _, out = self.plan(expect=1)
        self.assertIn("already staged that are not approved", out)

    def test_missing_gz_pair_and_untracked_tooling_stop(self):
        _, out = self.plan(files=[f for f in self.files if not f.endswith(".gz")], expect=1)
        self.assertIn("its pair", out)
        self.write("scripts/new_check.py", "print(1)\n")
        self.write(".github/workflows/validate.yml", "jobs:\n  tests:\n    steps:\n      - run: python scripts/new_check.py\n")
        _, out = self.plan(files=self.files + [".github/workflows/validate.yml"], expect=1)
        self.assertIn("calls scripts/new_check.py, which is untracked and not approved", out)
        self.plan(files=self.files + [".github/workflows/validate.yml", "scripts/new_check.py"])

    def test_partial_validation_tooling_stops(self):
        self.write("scripts/validate.py", "print('v2')\n")
        self.write(".github/workflows/validate.yml", "jobs:\n  tests:\n    steps:\n      - run: python scripts/validate.py --x\n")
        _, out = self.plan(files=self.files + ["scripts/validate.py"], expect=1)
        self.assertIn("validation tooling is only partly approved", out)

    def test_stale_plan_is_refused(self):
        pid, _ = self.plan()
        self.write("CHANGELOG.md", (self.repo / "CHANGELOG.md").read_text(encoding="utf-8") + "\nlate edit\n")
        head = git(self.repo, "rev-parse", "HEAD")
        rc, out = self.execute(pid)
        self.assertEqual(rc, 1, out)
        self.assertIn("changed since the plan", out)
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), head)

    def test_wrong_approval_is_refused(self):
        pid, _ = self.plan()
        rc, out = self.execute("0" * 12)
        self.assertEqual(rc, 2, out)
        rc, out = self.execute(pid, "1.0.0-b2", "main")
        self.assertEqual(rc, 2, out)

    def test_existing_release_or_tag_blocks(self):
        self.gh_state(releases={"v1.0.0-b2": {"tagName": "v1.0.0-b2"}})
        _, out = self.plan(expect=1)
        self.assertIn("already exists", out)
        self.gh_state(releases={})
        git(self.origin, "tag", "v1.0.0-b2", git(self.repo, "rev-parse", "HEAD").strip())
        _, out = self.plan(expect=1)
        self.assertIn("remote tag v1.0.0-b2 already exists", out)

    def test_network_error_is_not_absence(self):
        self.gh_state(net_error="error connecting to api.github.com")
        _, out = self.plan(expect=4)
        self.assertIn("NETWORK_OR_AUTH_ERROR", out)

    def test_ci_run_for_another_commit_is_ignored(self):
        self.gh_state(ci="wrong_sha")
        pid, _ = self.plan()
        rc, out = self.execute(pid, "1.0.0-b2", "rel", "--ci-timeout", "0")
        self.assertEqual(rc, 75, out)
        self.assertNotIn(["release", "create"], [c[:2] for c in self.gh_calls()])

    def test_failed_mandatory_job_stops(self):
        self.gh_state(ci="fail:hacs")
        pid, _ = self.plan()
        rc, out = self.execute(pid)
        self.assertEqual(rc, 1, out)
        self.assertIn("hacs: failure at step 'Run hacs/action@main'", out)
        self.assertNotIn(["release", "create"], [c[:2] for c in self.gh_calls()])

    def test_interrupted_release_resumes_once(self):
        self.gh_state(ci="none")
        pid, _ = self.plan()
        rc, out = self.execute(pid, "1.0.0-b2", "rel", "--ci-timeout", "0")
        self.assertEqual(rc, 75, out)
        sha = git(self.repo, "rev-parse", "HEAD").strip()
        self.assertEqual(git(self.origin, "rev-parse", "refs/heads/rel").strip(), sha)
        self.assertEqual(sorted(git(self.repo, "diff-tree", "--no-commit-id", "--name-only", "-r", sha).split()), sorted(self.files))
        self.assertEqual(git(self.repo, "log", "-1", "--format=%s"), "Release 1.0.0-b2: fixes\n")
        self.gh_state(ci="success")
        rc, out = self.execute(pid)
        self.assertEqual(rc, 0, out)
        self.assertIn("resuming with", out)
        self.assertEqual(git(self.repo, "rev-parse", "HEAD").strip(), sha)  # no second commit
        rel = json.loads(self.state.read_text())["releases"]["v1.0.0-b2"]
        self.assertTrue(rel["isPrerelease"])
        self.assertEqual(rel["name"], "1.0.0-b2")
        self.assertEqual(rel["body"].strip(), "### Fixes\n- change")
        self.assertEqual(git(self.origin, "rev-parse", "v1.0.0-b2").strip(), sha)
        # running again neither commits nor creates a second release
        rc, out = self.execute(pid)
        self.assertEqual(rc, 0, out)
        self.assertEqual([c[:2] for c in self.gh_calls()].count(["release", "create"]), 1)

    # ------------------------------------------------------------------ staging of approved deletions (release recovery)
    def tracked(self):
        """A tracked file to delete and a tracked file that stays modified but unapproved; committed and pushed."""
        self.write("docs/old.html", "old\n")
        self.write("docs/other.txt", "other\n")
        git(self.repo, "add", "docs/old.html", "docs/other.txt")
        git(self.repo, "commit", "-q", "-m", "docs")
        git(self.repo, "push", "-q", "origin", "rel")

    def committed_changes(self, sha):
        lines = git(self.repo, "diff-tree", "--no-commit-id", "--name-status", "-r", sha).splitlines()
        return sorted(tuple(l.split("\t")) for l in lines)

    def run_release(self, files):
        pid, _ = self.plan(files=files)
        rc, out = self.execute(pid)
        self.assertEqual(rc, 0, out)
        return git(self.repo, "rev-parse", "HEAD").strip()

    def test_release_stages_modified_new_deleted_and_leaves_unrelated_unstaged(self):
        self.tracked()
        (self.repo / "docs/old.html").unlink()                      # tracked file deleted on disk, deletion not staged
        self.write("docs/new.md", "new\n")                           # new approved file
        self.write("docs/other.txt", "changed but not approved\n")   # unrelated modification
        self.write("scratch.txt", "untracked and not approved\n")
        files = self.files + ["docs/old.html", "docs/new.md"]
        sha = self.run_release(files)
        changes = {path: status for status, path in self.committed_changes(sha)}
        self.assertEqual(changes["docs/old.html"], "D")
        self.assertEqual(changes["docs/new.md"], "A")
        self.assertEqual(changes[f"{COMP}/const.py"], "M")
        self.assertEqual(sorted(changes), sorted(files))
        self.assertEqual(git(self.repo, "diff", "--cached", "--name-only"), "")
        status = git(self.repo, "status", "--porcelain")
        self.assertIn(" M docs/other.txt", status)
        self.assertIn("?? scratch.txt", status)

    def test_already_staged_deletion_is_idempotent(self):
        self.tracked()
        git(self.repo, "rm", "-q", "docs/old.html")                  # deletion already staged and gone from disk
        self.assertIn("D  docs/old.html", git(self.repo, "status", "--porcelain"))
        sha = self.run_release(self.files + ["docs/old.html"])
        self.assertIn(("D", "docs/old.html"), self.committed_changes(sha))
        self.assertEqual(git(self.repo, "diff", "--cached", "--name-only"), "")

    def test_missing_or_unexpected_paths_fail_safely(self):
        self.tracked()
        before = self.snapshot()
        _, out = self.plan(files=self.files + ["docs/ghost.md"], expect=1)   # neither on disk nor tracked
        self.assertIn("neither on disk nor tracked", out)
        self.assertEqual(self.snapshot(), before)
        self.assertEqual(git(self.repo, "diff", "--cached", "--name-only"), "")
        _, out = self.plan(files=self.files + ["docs/*.md"], expect=2)       # globs stay refused
        self.assertIn("explicit repository paths", out)
        self.write("docs/other.txt", "staged change\n")
        git(self.repo, "add", "docs/other.txt")                               # an unapproved staged file still blocks
        _, out = self.plan(expect=1)
        self.assertIn("already staged that are not approved", out)

    def test_replan_of_identical_tree_keeps_passed_validation_and_changed_tree_does_not(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location("release_engine", ENGINE)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        marker = self.tmp / "validator-ran"
        self.env["DEEPAL_RELEASE_VALIDATE"] = json.dumps([sys.executable, "-c", f"open({str(marker)!r}, 'w').write('x')"])
        pid, _ = self.plan()
        plan_file = pathlib.Path(git(self.repo, "rev-parse", "--absolute-git-dir").strip()) / "deepal-release" / "plan-1.0.0-b2.json"
        plan = json.loads(plan_file.read_text(encoding="utf-8"))
        plan["progress"] = {"validated": mod.fingerprint(self.repo)}          # what a passed validation records
        plan_file.write_text(json.dumps(plan), encoding="utf-8")
        pid2, _ = self.plan()                                                 # re-plan the identical tree
        self.assertEqual(pid2, pid)
        self.assertEqual(json.loads(plan_file.read_text(encoding="utf-8")).get("progress"), plan["progress"])
        rc, out = self.execute(pid2)
        self.assertEqual(rc, 0, out)
        self.assertIn("local validation already passed for this exact tree", out)
        self.assertFalse(marker.exists(), "the validator must not run again for an identical tree")

    def test_changed_tree_drops_recorded_validation(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location("release_engine", ENGINE)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        pid, _ = self.plan()
        plan_file = pathlib.Path(git(self.repo, "rev-parse", "--absolute-git-dir").strip()) / "deepal-release" / "plan-1.0.0-b2.json"
        plan = json.loads(plan_file.read_text(encoding="utf-8"))
        plan["progress"] = {"validated": mod.fingerprint(self.repo)}
        plan_file.write_text(json.dumps(plan), encoding="utf-8")
        self.write("CHANGELOG.md", (self.repo / "CHANGELOG.md").read_text(encoding="utf-8").replace("- change", "- changed again"))
        self.plan()
        self.assertNotIn("progress", json.loads(plan_file.read_text(encoding="utf-8")))

    # ------------------------------------------------------------------ corrective follow-up after a red CI, notes, reconcile, preflight
    def red_candidate(self):
        """Execute a release whose CI is red: the candidate is committed and pushed, nothing is released."""
        self.gh_state(ci="fail:hacs")
        pid, _ = self.plan()
        rc, out = self.execute(pid)
        self.assertEqual(rc, 1, out)
        self.assertNotIn(["release", "create"], [c[:2] for c in self.gh_calls()])
        return pid, git(self.repo, "rev-parse", "HEAD").strip()

    def fix_changelog(self):
        self.write("CHANGELOG.md", (self.repo / "CHANGELOG.md").read_text(encoding="utf-8").replace("- change\n", "- change\n- ci fix\n", 1))

    def test_corrective_commit_becomes_the_release_target(self):
        pid, red = self.red_candidate()
        self.fix_changelog()
        self.gh_state(ci="success")
        pid2, out = self.plan(files=["CHANGELOG.md"])
        self.assertIn("CORRECTIVE (new commit)", out)
        self.assertNotEqual(pid2, pid)
        rc, out = self.execute(pid)                      # the old approval names the old candidate and is refused
        self.assertEqual(rc, 2, out)
        rc, out = self.execute(pid2)
        self.assertEqual(rc, 0, out)
        new = git(self.repo, "rev-parse", "HEAD").strip()
        self.assertNotEqual(new, red)
        self.assertEqual(git(self.repo, "rev-parse", f"{new}^").strip(), red)            # history kept, one corrective commit
        self.assertEqual(git(self.repo, "diff-tree", "--no-commit-id", "--name-only", "-r", new).split(), ["CHANGELOG.md"])
        self.assertEqual(git(self.origin, "rev-parse", "v1.0.0-b2").strip(), new)        # released against the final SHA
        self.assertEqual(git(self.origin, "rev-parse", "refs/heads/rel").strip(), new)
        self.assertIn("ci fix", json.loads(self.state.read_text())["releases"]["v1.0.0-b2"]["body"])

    def test_corrective_commit_never_releases_while_ci_is_red(self):
        _, red = self.red_candidate()
        self.fix_changelog()
        pid2, _ = self.plan(files=["CHANGELOG.md"])
        rc, out = self.execute(pid2)                     # CI of the corrective SHA is still red: no release
        self.assertEqual(rc, 1, out)
        self.assertNotIn(["release", "create"], [c[:2] for c in self.gh_calls()])
        self.assertEqual(git(self.repo, "rev-parse", "HEAD~1").strip(), red)

    def test_already_made_corrective_commit_can_be_adopted(self):
        pid, red = self.red_candidate()
        self.fix_changelog()
        git(self.repo, "add", "CHANGELOG.md")
        git(self.repo, "commit", "-q", "-m", "Fix navigation label")
        fix = git(self.repo, "rev-parse", "HEAD").strip()
        self.gh_state(ci="success")
        rc, out = self.engine("plan", "--version", "1.0.0-b2", "--summary", "fixes")        # an unmarked re-plan is refused
        self.assertNotEqual(rc, 0, out)
        rc, out = self.engine("plan", "--version", "1.0.0-b2", "--summary", "fixes", "--adopt")
        self.assertEqual(rc, 0, out)
        self.assertIn("CORRECTIVE (adopted commit)", out)
        pid2 = next(l.split(": ")[1] for l in out.splitlines() if l.startswith("PLAN_ID"))
        rc, out = self.execute(pid2)
        self.assertEqual(rc, 0, out)
        self.assertEqual(git(self.repo, "rev-parse", "HEAD").strip(), fix)                  # no extra commit
        self.assertEqual(git(self.origin, "rev-parse", "v1.0.0-b2").strip(), fix)

    def test_github_notes_replace_the_changelog_section_only_in_the_release(self):
        notes = self.tmp / "notes.md"
        notes.write_text("Short public notes.\n", encoding="utf-8")
        rc, out = self.engine("plan", "--version", "1.0.0-b2", "--summary", "fixes", "--github-notes", str(notes), "--files", *self.files)
        self.assertEqual(rc, 0, out)
        pid = next(l.split(": ")[1] for l in out.splitlines() if l.startswith("PLAN_ID"))
        rc, out = self.execute(pid)
        self.assertEqual(rc, 0, out)
        self.assertEqual(json.loads(self.state.read_text())["releases"]["v1.0.0-b2"]["body"].strip(), "Short public notes.")
        self.assertIn("- change", (self.repo / "CHANGELOG.md").read_text(encoding="utf-8"))

    def test_reconcile_records_a_release_finished_by_hand(self):
        pid, red = self.red_candidate()
        self.fix_changelog()
        git(self.repo, "add", "CHANGELOG.md")
        git(self.repo, "commit", "-q", "-m", "Fix navigation label")
        fix = git(self.repo, "rev-parse", "HEAD").strip()
        git(self.repo, "push", "-q", "origin", "rel")
        git(self.origin, "tag", "v1.0.0-b2", fix)
        rc, out = self.engine("reconcile", "--version", "1.0.0-b2")                         # no published release yet: nothing recorded
        self.assertEqual(rc, 1, out)
        self.gh_state(ci="success", releases={"v1.0.0-b2": {"tagName": "v1.0.0-b2", "name": "1.0.0-b2", "isDraft": False,
                      "isPrerelease": True, "author": {"login": "rmxs"}, "url": "https://x/v1.0.0-b2", "body": "hand written"}})
        rc, out = self.engine("reconcile", "--version", "1.0.0-b2")
        self.assertEqual(rc, 0, out)
        rc, out = self.engine("status", "--version", "1.0.0-b2")
        self.assertIn("STATE: released", out)
        self.assertIn(fix, out)

    def test_staging_preflight_uses_an_isolated_index(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location("release_engine_pf", ENGINE)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        self.tracked()
        git(self.repo, "rm", "-q", "docs/old.html")
        before = git(self.repo, "status", "--porcelain")
        mod.staging_preflight(self.repo, self.files + ["docs/old.html"])
        self.assertEqual(git(self.repo, "status", "--porcelain"), before)                   # real index untouched
        with self.assertRaises(mod.Stop):
            mod.staging_preflight(self.repo, self.files + ["docs/ghost.md"])
        self.assertEqual(git(self.repo, "status", "--porcelain"), before)

    def test_concurrent_run_is_locked_out(self):
        pid, _ = self.plan()
        lock = pathlib.Path(git(self.repo, "rev-parse", "--absolute-git-dir").strip()) / "deepal-release" / "lock"
        lock.write_text("pid 1")
        rc, out = self.execute(pid)
        self.assertEqual(rc, 1, out)
        self.assertIn("another release run", out)
        self.assertEqual(git(self.repo, "diff", "--cached", "--name-only"), "")

    def test_final_release_is_latest_not_prerelease(self):
        self.write_version("1.0.0", "Final", heading="1.0.0 — Big release")
        pid, out = self.plan("1.0.0")
        self.assertIn("final, latest", out)
        rc, out = self.execute(pid, "1.0.0")
        self.assertEqual(rc, 0, out)
        create = next(c for c in self.gh_calls() if c[:2] == ["release", "create"])
        self.assertIn("--latest", create)
        self.assertNotIn("--prerelease", create)
        self.assertIn("PRERELEASE: no (latest)", out)


    # ------------------------------------------------------------------ read freshness and fixture isolation
    def engine_module(self, tag):
        import importlib.util
        spec = importlib.util.spec_from_file_location(tag, ENGINE)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod

    def test_git_answers_are_read_fresh_after_another_process_changes_the_repository(self):
        mod = self.engine_module("release_engine_reads")
        head = mod.git(self.repo, "rev-parse", "HEAD")
        self.assertEqual(mod.git(self.repo, "rev-parse", "HEAD"), head)   # a repeated location-stable read may be cached
        subprocess.run(["git", "commit", "-q", "--allow-empty", "-m", "external"], cwd=self.repo, check=True)
        fresh = mod.git(self.repo, "rev-parse", "HEAD")
        self.assertNotEqual(fresh, head, "a separate git process moved HEAD: never a cached answer")
        self.assertEqual(fresh.strip(), git(self.repo, "rev-parse", "HEAD").strip())
        self.write("docs/external.txt", "x\n")
        subprocess.run(["git", "add", "docs/external.txt"], cwd=self.repo, check=True)
        self.assertIn("docs/external.txt", mod.changed_files(self.repo))  # the index is read fresh too
        self.assertEqual(mod.git(self.repo, "rev-parse", "--absolute-git-dir"),
                         mod.git(self.repo, "rev-parse", "--absolute-git-dir"))  # location answers stay cacheable

    def test_plan_made_before_an_external_commit_is_refused(self):
        pid, _ = self.plan()
        subprocess.run(["git", "commit", "-q", "--allow-empty", "-m", "external"], cwd=self.repo, check=True)
        head = git(self.repo, "rev-parse", "HEAD")
        rc, out = self.execute(pid)
        self.assertEqual(rc, 1, out)
        self.assertIn("HEAD moved", out)
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), head)   # nothing staged, committed, pushed or published
        self.assertEqual(git(self.repo, "diff", "--cached", "--name-only"), "")
        self.assertNotIn(["release", "create"], [c[:2] for c in self.gh_calls()])

    def test_shared_object_templates_survive_maintenance_in_one_test_repository(self):
        """The template's object files are hardlinked into every test repository. Git only ever adds an object file or
        unlinks it (a commit writes new loose objects, repack writes new packs and removes the old ones); it never
        rewrites one in place. Prove that maintenance in one copy cannot change another copy of the same template."""
        other = self.tmp / "other"
        _copy_repo(ReleaseEngineTests._template / "origin.git", other / "origin.git")
        _copy_repo(ReleaseEngineTests._template / "work", other / "work")
        base = git(self.repo, "rev-parse", "HEAD").strip()
        for repo in (self.repo, self.origin):
            subprocess.run(["git", "repack", "-a", "-d"], cwd=repo, check=True)
            subprocess.run(["git", "prune", "--expire=now"], cwd=repo, check=True)
        git(other / "work", "remote", "set-url", "origin", str(other / "origin.git"))
        for repo in (self.repo, self.origin, other / "work", other / "origin.git"):
            self.assertEqual(git(repo, "cat-file", "-t", base).strip(), "commit", str(repo))
        self.assertEqual(git(other / "work", "rev-parse", "HEAD").strip(), base)


if __name__ == "__main__":
    unittest.main()

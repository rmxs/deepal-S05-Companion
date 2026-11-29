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


@unittest.skipUnless(ENGINE.exists(), "local-only tooling: .claude/release.py is not in this checkout")
class ReleaseEngineTests(unittest.TestCase):
    def setUp(self):
        self.tmp = pathlib.Path(tempfile.mkdtemp(prefix="deepal-release-"))
        self.origin = self.tmp / "origin.git"
        self.repo = self.tmp / "work"
        subprocess.run(["git", "init", "-q", "--bare", "-b", "rel", str(self.origin)], check=True)
        subprocess.run(["git", "init", "-q", "-b", "rel", str(self.repo)], check=True)
        for k, v in (("user.name", "rmxs"), ("user.email", "rmxs@example.invalid"), ("core.autocrlf", "false"),
                     ("commit.gpgsign", "false")):
            git(self.repo, "config", k, v)
        git(self.repo, "remote", "add", "origin", str(self.origin))
        self.write_version("1.0.0-b1", "Old")
        self.write("scripts/validate.py", "print('v')\n")
        self.write(".github/workflows/validate.yml", "jobs:\n  tests:\n    steps:\n      - run: python scripts/validate.py\n")
        git(self.repo, "add", "-A")
        git(self.repo, "commit", "-q", "-m", "base")
        git(self.repo, "push", "-q", "origin", "rel")
        self.write_version("1.0.0-b2", "Fixes")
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


if __name__ == "__main__":
    unittest.main()

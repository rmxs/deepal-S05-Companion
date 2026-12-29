"""Deployment script (.claude/sync_ha.py) against temporary source and destination folders.

.claude/ is git-ignored, so the script is absent in CI and these tests skip there.
"""
import contextlib
import gzip
import importlib.util
import io
import os
import shutil
import subprocess
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, ".claude", "sync_ha.py")
REL = os.path.join("custom_components", "deepal_companion")


def load():
    spec = importlib.util.spec_from_file_location("sync_ha_under_test", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@unittest.skipUnless(os.path.isfile(SCRIPT) and shutil.which("git"), "deployment script or git not present")
class DeploySyncTest(unittest.TestCase):
    def setUp(self):
        self.mod = load()
        self.tmp = tempfile.mkdtemp(prefix="deploy_sync_")
        self.repo = os.path.join(self.tmp, "repo")
        self.cfg = os.path.join(self.tmp, "ha")
        self.src = os.path.join(self.repo, REL)
        self.dst = os.path.join(self.cfg, REL)
        os.makedirs(os.path.join(self.src, "frontend"))
        os.makedirs(self.dst)
        os.environ["DEEPAL_DEPLOY_STATE"] = os.path.join(self.tmp, "state")
        subprocess.run(["git", "init", "-q", self.repo], check=True)
        self.put("__init__.py", "VALUE = 1\n")
        self.put("manifest.json", '{"domain": "deepal_companion"}\n')
        self.put("frontend/card.js", "console.log(1);\n")
        self.gz("frontend/card.js")
        self.put(".storage/secret.json", "{}")
        self.put("data.sqlite", "x")

    def tearDown(self):
        os.environ.pop("DEEPAL_DEPLOY_STATE", None)
        shutil.rmtree(self.tmp, ignore_errors=True)

    # helpers
    def put(self, rel, text, root=None):
        path = os.path.join(root or self.src, *rel.split("/"))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as fh:
            fh.write(text.encode() if isinstance(text, str) else text)

    def read(self, rel, root):
        with open(os.path.join(root, *rel.split("/")), "rb") as fh:
            return fh.read()

    def gz(self, rel):
        self.put(rel + ".gz", gzip.compress(self.read(rel, self.src), mtime=0))

    def run_sync(self, *args):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = self.mod.run(["--config", self.cfg, *args], repo=self.repo)
        return code, out.getvalue()

    def plan_of(self, text):
        return [l.split()[1] for l in text.splitlines() if l.startswith("plan: ")][0]

    def deploy(self):
        code, out = self.run_sync()
        self.assertEqual(code, 0, out)
        if "already matches" in out:
            return out
        code, out2 = self.run_sync("--apply", "--plan", self.plan_of(out))
        self.assertEqual(code, 0, out2)
        return out2

    # scenarios
    def test_first_deploy_then_no_changes_reads_nothing(self):
        out = self.deploy()
        self.assertIn("copied 4 files, all verified identical", out)
        self.assertIn("RESTART NEEDED", out)
        self.assertFalse(os.path.exists(os.path.join(self.dst, ".storage")))
        self.assertFalse(os.path.exists(os.path.join(self.dst, "data.sqlite")))
        self.assertEqual(self.read("frontend/card.js.gz", self.dst), self.read("frontend/card.js.gz", self.src))
        code, out = self.run_sync()
        self.assertEqual(code, 0)
        self.assertIn("already matches", out)
        self.assertIn("destination reads: 0 ", out)

    def test_changed_and_missing_files_are_copied_dest_only_kept(self):
        self.deploy()
        self.put("extra.txt", "keep me", root=self.dst)
        os.remove(os.path.join(self.dst, "manifest.json"))
        self.put("__init__.py", "VALUE = 2\n")
        code, out = self.run_sync()
        self.assertIn("files to copy: 2", out)
        self.assertIn("destination reads: 1 ", out)  # only the locally changed file is read
        self.deploy()
        self.assertEqual(self.read("__init__.py", self.dst), b"VALUE = 2\n")
        self.assertTrue(os.path.exists(os.path.join(self.dst, "extra.txt")))

    def test_same_size_changes_local_and_remote(self):
        self.deploy()
        self.put("__init__.py", "VALUE = 3\n")  # same size locally
        code, out = self.run_sync()
        self.assertIn("files to copy: 1", out)
        self.deploy()
        path = os.path.join(self.dst, "manifest.json")
        st = os.stat(path)
        self.put("manifest.json", '{"domain": "deepal_companioX"}\n', root=self.dst)  # same size remotely
        os.utime(path, ns=(st.st_atime_ns, st.st_mtime_ns))  # even with the old time kept
        code, out = self.run_sync()
        self.assertIn("files to copy: 0", out)  # documented limitation of the metadata shortcut
        code, out = self.run_sync("--verify")
        self.assertIn("files to copy: 1", out)
        self.assertIn("manifest.json", out)

    def test_external_change_after_dry_run_makes_plan_stale(self):
        self.deploy()
        self.put("__init__.py", "VALUE = 4\n")
        code, out = self.run_sync()
        pid = self.plan_of(out)
        self.put("manifest.json", '{"changed on the share": true}\n', root=self.dst)
        code, out = self.run_sync("--apply", "--plan", pid)
        self.assertEqual(code, 5, out)
        self.assertEqual(self.read("__init__.py", self.dst), b"VALUE = 3\n" if False else b"VALUE = 1\n")

    def test_apply_needs_matching_plan(self):
        code, out = self.run_sync("--apply")
        self.assertEqual(code, 5, out)  # no dry run yet
        self.assertFalse(os.path.exists(os.path.join(self.dst, "__init__.py")))
        code, out = self.run_sync()
        code, out = self.run_sync("--apply", "--plan", "000000000000")
        self.assertEqual(code, 5, out)
        self.put("__init__.py", "VALUE = 9\n")  # local change after the dry run
        code, out = self.run_sync("--apply")
        self.assertEqual(code, 5, out)
        self.assertEqual(os.listdir(self.dst), [])

    def test_backup_failure_copies_nothing(self):
        self.deploy()
        self.put("__init__.py", "VALUE = 5\n")
        code, out = self.run_sync()

        def boom(target, data):
            raise OSError("disk full")
        self.mod.write_backup = boom
        code, out = self.run_sync("--apply")
        self.assertEqual(code, 7, out)
        self.assertEqual(self.read("__init__.py", self.dst), b"VALUE = 1\n")

    def test_verify_failure_reports_partial_deployment(self):
        self.deploy()
        self.put("__init__.py", "VALUE = 6\n")
        self.put("frontend/card.js", "console.log(6);\n")
        self.gz("frontend/card.js")
        code, out = self.run_sync()
        real = self.mod.copy_one

        def corrupt(src, dst, rel, expected):
            written = real(src, dst, rel, expected)
            if rel.endswith(".gz"):
                self.put(rel, b"garbage", root=dst)
            return written
        self.mod.copy_one = corrupt
        code, out = self.run_sync("--apply")
        self.assertEqual(code, 4, out)
        self.assertIn("MISMATCH after copy: frontend/card.js.gz", out)
        self.assertIn("PARTIAL DEPLOYMENT", out)
        self.assertIn("RESTART NEEDED", out)  # __init__.py was copied before the failure
        self.assertIn("Restore from", out)

    def test_invalid_python_blocks_deploy(self):
        self.put("__init__.py", "def broken(:\n")
        code, out = self.run_sync()
        self.assertEqual(code, 3, out)
        self.assertIn("COMPILE FAILED: __init__.py", out)
        self.assertEqual(os.listdir(self.dst), [])

    def test_corrupt_or_stale_gzip_blocks_deploy(self):
        self.put("frontend/card.js.gz", b"not gzip")
        code, out = self.run_sync()
        self.assertEqual(code, 3, out)
        self.assertIn("GZIP CORRUPT", out)
        self.put("frontend/card.js.gz", gzip.compress(b"old content\n"))
        code, out = self.run_sync()
        self.assertEqual(code, 3, out)
        self.assertIn("GZIP STALE", out)

    def test_concurrent_deployment_is_refused(self):
        sdir = self.mod.state_dir(self.dst)
        lock = self.mod.Lock(os.path.join(sdir, "lock"))
        try:
            code, out = self.run_sync()
            self.assertEqual(code, 6, out)
        finally:
            lock.release()
        code, out = self.run_sync()
        self.assertEqual(code, 0, out)

    def test_invalid_manifest_falls_back_to_content_reads(self):
        self.deploy()
        sdir = self.mod.state_dir(self.dst)
        with open(os.path.join(sdir, "manifest.json"), "w") as fh:
            fh.write("{broken")
        code, out = self.run_sync()
        self.assertEqual(code, 0, out)
        self.assertIn("destination reads: 4 ", out)

    def test_unsafe_relative_paths_rejected(self):
        for bad in ("../x.py", "/abs.py", "a/../b.py", "C:x.py", "a\\b.py", ""):
            self.assertFalse(self.mod.safe_rel(bad), bad)
        self.assertTrue(self.mod.safe_rel("frontend/card.js"))

    def test_destination_link_rejected(self):
        target = os.path.join(self.tmp, "elsewhere")
        os.makedirs(target)
        try:
            os.symlink(target, os.path.join(self.dst, "frontend"), target_is_directory=True)
        except (OSError, NotImplementedError):
            if os.name != "nt":
                raise
            r = subprocess.run(["cmd", "/c", "mklink", "/J", os.path.join(self.dst, "frontend"), target],
                               capture_output=True)
            if r.returncode:
                self.skipTest("cannot create a link or junction here")
        code, out = self.run_sync()
        self.assertEqual(code, 8, out)
        self.assertEqual(os.listdir(target), [])

    # runtime assets (images, fonts, extensionless files)
    def add_assets(self):
        self.put("frontend/images/car.webp", b"RIFF\x00\x01\r\n\x02WEBP")
        self.put("frontend/support/font.woff2", b"wOF2\x00\r\n\x00\x01")
        self.put("LICENSE", "MIT\n")

    def files_to_copy(self, out):
        lines = out.splitlines()
        start = next(i for i, l in enumerate(lines) if l.startswith("files to copy:"))
        n = int(lines[start].split(":")[1])
        return lines[start + 1:start + 1 + n]

    def test_new_assets_are_selected_and_copied(self):
        self.add_assets()
        code, out = self.run_sync()
        todo = self.files_to_copy(out)
        for rel in ("frontend/images/car.webp", "frontend/support/font.woff2", "LICENSE"):
            self.assertIn(rel, todo)
        self.deploy()
        self.assertEqual(self.read("frontend/images/car.webp", self.dst), self.read("frontend/images/car.webp", self.src))
        code, out = self.run_sync("--verify")
        self.assertIn("already matches", out)  # identical assets are not selected again

    def test_modified_binary_assets_byte_exact(self):
        self.add_assets()
        self.deploy()
        # CRLF -> LF inside a binary is a real change, never "equivalent"
        self.put("frontend/images/car.webp", b"RIFF\x00\x01\n\x02WEBP", root=self.dst)
        self.put("frontend/support/font.woff2", b"wOF2\x00\r\n\x00\x02")
        code, out = self.run_sync("--verify")
        self.assertEqual(sorted(self.files_to_copy(out)), ["frontend/images/car.webp", "frontend/support/font.woff2"])

    def test_frame_packs_are_copied_byte_exact(self):
        self.put("frontend/images/lift.bin", b"\x00\r\n\x01")
        self.deploy()
        self.assertEqual(self.read("frontend/images/lift.bin", self.dst), b"\x00\r\n\x01")

    def test_text_line_endings_stay_equivalent(self):
        self.add_assets()
        self.deploy()
        self.put("LICENSE", "MIT\r\n")
        self.put("__init__.py", "VALUE = 1\r\n")
        code, out = self.run_sync("--verify")
        self.assertIn("already matches", out)

    def test_unknown_types_and_destination_only_reported_not_touched(self):
        self.put("frontend/data.xyz", b"\x00")
        self.put("debug.log", "x")
        self.put("notes.bak", "x")
        self.put("frontend/old.js.deploying", "x")
        code, out = self.run_sync()
        self.assertIn("UNKNOWN TYPE (not compared, not copied; check whether it is a runtime file): frontend/data.xyz", out)
        todo = self.files_to_copy(out)
        for rel in ("frontend/data.xyz", "debug.log", "notes.bak", "frontend/old.js.deploying", "data.sqlite"):
            self.assertNotIn(rel, todo)
        self.assertFalse(any(".storage" in r for r in todo))
        code, out = self.run_sync("--apply")
        self.assertEqual(code, 9, out)  # known files copied, the run still fails
        self.assertFalse(os.path.exists(os.path.join(self.dst, "frontend", "data.xyz")))
        self.put("frontend/images/old.png", b"\x89PNG", root=self.dst)
        self.put("home-assistant.log", "x", root=self.dst)
        code, out = self.run_sync()
        self.assertEqual(code, 9, out)
        self.assertNotIn("already matches", out)
        self.assertIn("destination only (kept, never deleted): 1", out)
        self.assertIn("  frontend/images/old.png", out)
        self.assertNotIn("  home-assistant.log", out)
        self.assertTrue(os.path.exists(os.path.join(self.dst, "frontend", "images", "old.png")))

    def test_assets_keep_plan_and_backup_protection(self):
        self.add_assets()
        self.deploy()
        self.put("frontend/images/car.webp", b"RIFF\x00\x02WEBP")
        code, out = self.run_sync("--apply", "--plan", "000000000000")
        self.assertEqual(code, 5, out)
        code, out = self.run_sync()
        out2 = self.deploy()
        self.assertIn("backup of replaced files:", out2)
        bk = out2.split("backup of replaced files: ")[1].splitlines()[0].strip()
        with open(os.path.join(bk, "frontend", "images", "car.webp"), "rb") as fh:
            self.assertEqual(fh.read(), b"RIFF\x00\x01\r\n\x02WEBP")


if __name__ == "__main__":
    unittest.main()

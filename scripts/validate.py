#!/usr/bin/env python3
"""Deepal Companion validation runner: picks and runs the tests a change needs, or a whole suite.

The test list lives in scripts/test-registry.json. Dependencies are read from the source on every run (Python imports,
the browser harness routes in tests/test_browser.cjs, and which test files name which frontend files). Each run executes
its tests again; only a retry (--failed) is narrowed: it reruns just the failed checks, a failed browser group narrows to
the test modules that actually failed, and a build whose inputs and outputs are still the ones a successful build left is
reused instead of run again. Tests run one after another. Reports and task snapshots are written outside the repository
(see --output-dir). Python 3.12, standard library only.

Examples
  python scripts/validate.py --plan --affected                    plan for all outstanding changes (working tree vs HEAD)
  python scripts/validate.py --affected --files PATH [PATH ...]    validate only the files this task changed
  python scripts/validate.py --snapshot-create TASK                record the tree at task start
  python scripts/validate.py --affected --since-snapshot TASK      validate what changed since that snapshot
  python scripts/validate.py --affected --base REF                 validate everything changed since REF
  python scripts/validate.py --full | --release                    whole local suite (release adds CI-only checks as PENDING_CI)
  python scripts/validate.py --failed                              rerun only what failed in the latest report (smallest entries)
  python scripts/validate.py --tests ID [ID ...]                   run named registry ids

Every run that builds or tests holds validate.lock in the working tree's default output folder (whatever --output-dir says): a second run exits 2 (STATUS: BLOCKED) while a live run holds
it; a lock left by a dead process is reclaimed. Each run prints RUN_ID and writes runs/<run_id>/report.json (--run-id names it),
and rewrites that report after every check, so a timeout, a stop signal or a hard kill keeps the checks that finished (the rest
are listed NOT_EXECUTED and --failed picks them up).
The lock records pid and process creation time: --lock-status prints AVAILABLE, ACTIVE, STALE (owner gone or pid reused)
or UNKNOWN (cannot be confirmed: blocked), never waiting; --reclaim-stale-lock removes only a confirmed STALE lock. Never
poll the lock file in a loop. Ctrl+C, SIGTERM and SIGBREAK stop the tests and release the lock; a hard kill leaves a STALE
lock that the next run reclaims, and a test process the killed run left behind (recorded pid and creation time) is stopped
with it. --plan, --lock-status and --check-registry run nothing and take no lock, so they are safe at any time.
"""
from __future__ import annotations

import argparse
import ast
import collections
import datetime as _dt
import fnmatch
import functools
import gzip
import hashlib
import json
import os
import pathlib
import re
import shutil
import signal
import subprocess
import sys
import time

REGISTRY_REL = "scripts/test-registry.json"
FRONT_REL = "custom_components/deepal_companion/frontend"
BACKEND_REL = "custom_components/deepal_companion"
KINDS = {"internal", "python_suite", "python_module", "node", "browser_standalone", "browser_harness", "browser_mode", "build", "ci_only"}
STATUSES = ("PASSED", "FAILED", "BLOCKED", "SKIPPED", "NOT_EXECUTED", "UNVERIFIED", "PENDING_CI")
RISK_ORDER = {"low": 0, "medium": 1, "high": 2}
REQUIRED_FIELDS = ("id", "name", "kind", "category", "order", "mandatory", "ci", "scope", "requires_build", "timeout_s", "contract")


class UsageError(Exception):
    """A request the runner refuses (bad path, bad ref, conflicting options)."""


# ----------------------------------------------------------------------------------------------- registry and repository
def load_registry(repo: pathlib.Path) -> dict:
    return json.loads((repo / REGISTRY_REL).read_text(encoding="utf-8"))


def by_id(registry: dict) -> dict:
    return {t["id"]: t for t in registry["tests"]}


def read(repo: pathlib.Path, rel: str) -> str:
    return (repo / rel).read_text(encoding="utf-8")


def harness_scan(repo: pathlib.Path, registry: dict) -> tuple[set, dict]:
    """Modes (*_ONLY) the harness reads, and for each referenced test file its routes (mode names or DEFAULT)."""
    text = read(repo, registry["harness"])
    modes = set(re.findall(r"process\.env\.([A-Z_]+_ONLY)", text))
    ref = re.compile(r"(?:require\(['\"]\./|runModule\(page,\s*['\"]|runStandalone\(['\"])([\w.-]+\.cjs)")
    routes: dict[str, set] = {}
    for line in text.splitlines():
        mode = re.search(r"if\s*\(\s*process\.env\.([A-Z_]+_ONLY)\s*\)", line)
        for match in ref.finditer(line):
            routes.setdefault(match.group(1), set()).add(mode.group(1) if mode else "DEFAULT")
    # Modules required by other modules inherit their parents' routes (e.g. seg_parity, test_supplied_notifications).
    tests_dir = repo / "tests"
    changed = True
    while changed:
        changed = False
        for parent in list(routes):
            path = tests_dir / parent
            if not path.exists():
                continue
            for child in re.findall(r"require\(['\"]\./([\w.-]+\.cjs)['\"]\)", path.read_text(encoding="utf-8")):
                before = len(routes.get(child, set()))
                routes.setdefault(child, set()).update(routes[parent])
                changed |= len(routes[child]) != before
    return modes, routes


# Source text is read again only when its stat stamp changed: one plan reads the backend, test and frontend sources,
# and task.py plans several times in one process. The stamp includes the file identity and creation time, so a rewrite
# that keeps the size and restores the modification time is not hidden. This cache only feeds planning (which tests a
# change selects); evidence is hashed separately and always verified (see _file_sha256).
_FILE_TEXTS: dict = {}
_FILE_TEXTS_LIMIT = 20000


def _file_text(path: pathlib.Path, errors: str = "strict", fresh: bool = False) -> str:
    st = path.stat()
    key = (str(path), st.st_size, st.st_mtime_ns, st.st_ctime_ns, st.st_ino, st.st_dev, errors)
    known = None if fresh else _FILE_TEXTS.get(key)
    if known is not None:
        return known
    value = path.read_bytes().decode("utf-8", errors)
    if len(_FILE_TEXTS) >= _FILE_TEXTS_LIMIT:
        _FILE_TEXTS.clear()
    _FILE_TEXTS[key] = value
    return value


@functools.lru_cache(maxsize=512)
def _package_imports(source: str) -> frozenset | None:
    """Package modules a backend source text imports (None: unparsable). A pure function of the text, so callers that plan
    many times in one process (task.py, the runner's tests) parse each unchanged file once; files are still read every time."""
    found = set()
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError):
        return None
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            module = node.module or ""
            if node.level >= 1:
                found |= {module.split(".")[0]} if module else {a.name for a in node.names}
            elif module.startswith("custom_components.deepal_companion"):
                rest = module.split(".")[2:]
                found |= {rest[0]} if rest else {a.name for a in node.names}
        elif isinstance(node, ast.Import):
            found |= {a.name.split(".")[2] for a in node.names if a.name.startswith("custom_components.deepal_companion.")}
    return frozenset(found)


def backend_graph(repo: pathlib.Path) -> tuple[dict, dict, set]:
    """Backend module -> modules it imports; module -> every module that imports it (directly or not); unreadable modules."""
    pkg = repo / BACKEND_REL
    mods = {p.stem: p for p in pkg.glob("*.py")}
    graph, unreadable = {}, set()
    for name, path in mods.items():
        try:
            found = _package_imports(_file_text(path))
        except UnicodeDecodeError:
            found = None
        if found is None:
            unreadable.add(name)
            graph[name] = set()
            continue
        graph[name] = {m for m in found if m in mods and m != name}
    importers = {name: set() for name in mods}
    for name in mods:
        stack = [name]
        while stack:
            current = stack.pop()
            for other, deps in graph.items():
                if current in deps and other not in importers[name] and other != name:
                    importers[name].add(other)
                    stack.append(other)
    return graph, importers, unreadable


def python_test_loads(repo: pathlib.Path, skip: tuple = ()) -> dict:
    """tests/test_*.py -> backend modules it loads (import_module aliases, file loads, and tests it imports)."""
    mods = {p.stem for p in (repo / BACKEND_REL).glob("*.py")}
    direct, siblings = {}, {}
    for path in (repo / "tests").glob("test_*.py"):
        if "tests/" + path.name in skip:
            continue
        text = _file_text(path)
        loaded = {m.group(2) or "__init__" for m in re.finditer(r"import_module\(\s*['\"]([A-Za-z_]\w*)(?:\.([A-Za-z_]\w*))?['\"]", text)}
        loaded |= set(re.findall(r"deepal_companion[/\\\"', ]+\s*['\"]?([A-Za-z_]+)\.py", text))
        direct[path.stem] = loaded & mods
        siblings[path.stem] = set(re.findall(r"^\s*from (test_\w+) import", text, re.M)) | set(re.findall(r"^\s*import (test_\w+)", text, re.M))
    result = {}
    for name in direct:
        seen, stack, loads = set(), [name], set()
        while stack:
            current = stack.pop()
            if current in seen or current not in direct:
                continue
            seen.add(current)
            loads |= direct[current]
            stack.extend(siblings[current])
        result[name] = loads
    return result, siblings


def test_file_texts(repo: pathlib.Path, skip: tuple = ()) -> dict:
    out = {}
    for path in (repo / "tests").iterdir():
        if path.is_file() and path.suffix in (".py", ".cjs", ".js") and "tests/" + path.name not in skip:
            out["tests/" + path.name] = _file_text(path, "replace")
    return out


# --------------------------------------------------------------------------------------------------- registry check
def check_registry(repo: pathlib.Path, registry: dict) -> list[str]:
    """Every problem that would let a test go unrun or a command run wrongly. Empty list = complete."""
    problems = []
    tests = registry.get("tests", [])
    ids = [t.get("id") for t in tests]
    for dup in sorted({i for i in ids if ids.count(i) > 1}):
        problems.append(f"duplicate test id: {dup}")
    known = by_id(registry)
    for t in tests:
        missing = [f for f in REQUIRED_FIELDS if f not in t]
        if missing:
            problems.append(f"{t.get('id')}: missing fields {missing}")
            continue
        if t["kind"] not in KINDS:
            problems.append(f"{t['id']}: unknown kind {t['kind']}")
        if t["kind"] not in ("internal", "ci_only") and not t.get("cmd"):
            problems.append(f"{t['id']}: no command")
        for arg in t.get("cmd") or []:
            if re.match(r"^tests/|^scripts/", arg) and not (repo / arg).exists():
                problems.append(f"{t['id']}: command file missing: {arg}")
        if t.get("covered_by") and t["covered_by"] not in known:
            problems.append(f"{t['id']}: covered_by names unknown test {t['covered_by']}")
    for name, members in registry.get("groups", {}).items():
        for member in members:
            if member not in known:
                problems.append(f"group {name}: unknown test {member}")
    # Python test files, both ways.
    for t in tests:
        if t.get("kind") == "python_module" and not (repo / "tests" / (t["id"].removeprefix("py:") + ".py")).exists():
            problems.append(f"{t['id']}: its test file is missing")
    for path in sorted((repo / "tests").glob("test_*.py")):
        if "py:" + path.stem not in known:
            problems.append(f"unregistered Python test file: tests/{path.name}")
    # JavaScript test files: every one is a command, a harness module, a helper or a fixture.
    commands = {arg for t in tests for arg in (t.get("cmd") or []) if arg.startswith("tests/")}
    modes, routes = harness_scan(repo, registry)
    helpers, fixtures = set(registry.get("helpers", {})), set(registry.get("fixtures", {}))
    for path in sorted((repo / "tests").iterdir()):
        rel = "tests/" + path.name
        if path.suffix not in (".cjs", ".js", ".json") or not path.is_file():
            continue
        if rel in commands or rel in helpers or rel in fixtures:
            continue
        if path.name in routes:
            continue
        problems.append(f"unregistered test file (not a command, harness module, helper or fixture): {rel}")
    for rel in registry.get("reference_scan_exclude", []):
        if not (repo / rel).exists():
            problems.append(f"reference_scan_exclude names a missing file: {rel}")
    # The suite --affected escalates to, the tooling modules it leaves out (each must stay selectable through its own
    # entry) and the generated config files the card source reaches the backend through.
    suite = registry.get("affected_python_suite", "py_unittest")
    if suite not in known or known[suite].get("kind") != "python_suite":
        problems.append(f"affected_python_suite is not a registered python_suite: {suite}")
    for name in registry.get("python_tooling_tests", []):
        if "py:" + name not in known or not (repo / "tests" / (name + ".py")).exists():
            problems.append(f"python_tooling_tests names {name}, which has no test file or py:{name} entry")
    for rel in registry.get("generated_config", []):
        if not (repo / rel).exists():
            problems.append(f"generated_config names a missing file: {rel}")
    for rel in helpers | fixtures:
        if not (repo / rel).exists():
            problems.append(f"registered helper or fixture is missing: {rel}")
        if rel in commands:
            problems.append(f"helper or fixture registered as a command: {rel}")
    # Browser modes.
    registered_modes = {t.get("mode") for t in tests if t["kind"] == "browser_mode"}
    for mode in sorted(modes - registered_modes):
        problems.append(f"browser mode not in registry: {mode}")
    for mode in sorted(registered_modes - modes):
        problems.append(f"registry mode not in harness: {mode}")
    run_modes = {t.get("mode") for t in tests if t["kind"] == "browser_mode" and t["mandatory"]}
    for module, where in sorted(routes.items()):
        if "DEFAULT" not in where and not (where & run_modes) and module not in commands:
            problems.append(f"harness module only reachable through modes that no mandatory entry runs: {module} {sorted(where)}")
    for t in tests:
        if t["kind"] == "browser_mode" and t.get("covered_by") == "browser_default":
            mode_only = [m for m, where in routes.items() if t["mode"] in where and "DEFAULT" not in where]
            if mode_only:
                problems.append(f"{t['id']} claims default coverage but these modules run only in modes: {mode_only}")
    problems += component_problems(repo, registry)
    # CI workflow and package.json.
    problems += check_ci(repo, registry)
    pkg = json.loads(read(repo, "package.json")).get("scripts", {})
    registered_npm = {t["npm_script"] for t in tests if t.get("npm_script")}
    for script in sorted(pkg):
        if (script.startswith("test:") or script == "build") and script not in registered_npm:
            problems.append(f"package.json script not in registry: {script}")
    return problems


def ci_steps(text: str) -> list[dict]:
    """Workflow steps: {"name", "block", "commands"}. A step starts at a '- name:', '- run:' or '- uses:' line.
    Every command line of a `run:` is listed; a heredoc (python - <<'X') counts as one command 'inline: ...'."""
    steps, current = [], None
    for line in text.splitlines():
        if re.match(r"^\s*-\s+(name|run|uses):", line):
            current = {"lines": []}
            steps.append(current)
        if current is not None:
            current["lines"].append(line)
    out = []
    for step in steps:
        lines, name, commands, i = step["lines"], "", [], 0
        while i < len(lines):
            line = lines[i]
            named = re.match(r"^\s*-?\s*name:\s*(.+?)\s*$", line)
            if named:
                name = named.group(1)
            run = re.match(r"^(\s*)(?:-\s+)?run:\s*(.*)$", line)
            if run:
                indent, value = len(run.group(1)), run.group(2).strip()
                body = []
                if value in ("|", ">", "|-", ">-"):
                    i += 1
                    while i < len(lines) and (not lines[i].strip() or len(lines[i]) - len(lines[i].lstrip()) > indent):
                        body.append(lines[i].strip())
                        i += 1
                    i -= 1
                else:
                    body = [value]
                heredoc = None
                for cmd in body:
                    if heredoc:
                        heredoc = None if cmd == heredoc else heredoc
                        continue
                    if not cmd or cmd.startswith("#"):
                        continue
                    doc = re.search(r"<<\s*'?(\w+)'?", cmd)
                    commands.append("inline: " + cmd if doc else cmd)
                    heredoc = doc.group(1) if doc else None
            i += 1
        out.append({"name": name, "block": "\n".join(lines), "commands": commands})
    return out


def check_ci(repo: pathlib.Path, registry: dict) -> list[str]:
    path = repo / registry["workflow"]
    if not path.exists():
        return [f"workflow missing: {registry['workflow']}"]
    text = path.read_text(encoding="utf-8")
    tests = registry["tests"]
    pkg = json.loads(read(repo, "package.json")).get("scripts", {})
    setup = [re.compile(p) for p in registry.get("ci_setup_steps", [])]
    inline = registry.get("ci_inline_steps", {})
    ci_ids, problems = set(), []

    def by_command(cmd: str) -> set:
        """Registry ids whose command is this `node <file>` / `python ...` line."""
        words = cmd.split()
        return {t["id"] for t in tests if t.get("cmd") and t.get("ci") and [w for w in t["cmd"][1:]] == words[1:]
                and words[0] in ("node", "python", "python3")}

    for step_info in ci_steps(text):
        step = step_info["name"]
        for cmd in step_info["commands"]:
            if cmd.startswith("inline: "):
                if step in inline:
                    ci_ids.add(inline[step])
                else:
                    problems.append(f"CI step '{step}' runs inline code that no registry entry covers")
                continue
            if any(rx.search(cmd) for rx in setup):
                continue
            npm = re.fullmatch(r"npm run ([\w:-]+)", cmd)
            if npm:
                script = npm.group(1)
                if script not in pkg:
                    problems.append(f"CI runs npm script {script}, which package.json does not define")
                    continue
                if script == "test:browser":
                    mode = re.search(r"([A-Z_]+_ONLY):", step_info["block"])
                    ci_ids.add("browser_" + mode.group(1) if mode else "browser_default")
                    continue
                for part in [p.strip() for p in pkg[script].split("&&")]:
                    found = by_command(part) or {t["id"] for t in tests if t.get("ci") and t.get("npm_script") == script and t["kind"] == "build"}
                    if not found:
                        problems.append(f"CI step 'npm run {script}' runs '{part}', which no CI registry entry covers")
                    ci_ids |= found
                continue
            if cmd.startswith("git diff --exit-code"):
                ci_ids.add("ci_generated_git_diff")
                ci_ids.add("generated_unchanged")
                continue
            found = by_command(cmd) or ({"py_unittest"} if cmd == "python -m unittest discover -s tests -v" else set())
            if not found:
                problems.append(f"CI command with no registry entry: {cmd}")
            ci_ids |= found
    for action, tid in (("home-assistant/actions/hassfest", "ci_hassfest"), ("hacs/action", "ci_hacs")):
        if action in text:
            ci_ids.add(tid)
    for used in re.findall(r"uses:\s*([\w./-]+)@", text):
        if used not in ("actions/checkout", "actions/setup-python", "actions/setup-node", "home-assistant/actions/hassfest", "hacs/action"):
            problems.append(f"CI uses an action the registry does not know: {used}")
    registry_ci = {t["id"] for t in tests if t.get("ci")}
    for tid in sorted(ci_ids - registry_ci):
        problems.append(f"CI step maps to {tid}, which is not marked ci in the registry")
    for tid in sorted(registry_ci - ci_ids):
        problems.append(f"registry marks {tid} as CI, but the workflow does not run it")
    for tid in sorted(ci_ids):
        t = by_id(registry).get(tid)
        if t and t.get("scope") == "local" and not t.get("mandatory"):
            problems.append(f"CI check {tid} is not mandatory locally")
    return problems


def normalise(repo: pathlib.Path, raw: str) -> str:
    if not raw or not raw.strip():
        raise UsageError("empty path")
    text = raw.strip().replace("\\", "/")
    if os.name == "nt" and re.match(r"^/[A-Za-z]/", text):
        text = text[1] + ":" + text[2:]          # Git Bash form /c/Users/... -> c:/Users/...
    path = pathlib.Path(text)
    if path.is_absolute() or re.match(r"^[A-Za-z]:", text):
        try:
            rel = pathlib.Path(os.path.realpath(path)).relative_to(pathlib.Path(os.path.realpath(repo)))
        except ValueError:
            raise UsageError(f"path is outside the repository: {raw}") from None
        text = rel.as_posix()
    parts = [p for p in text.split("/") if p not in ("", ".")]
    if not parts or ".." in parts:
        raise UsageError(f"path leaves the repository: {raw}")
    return "/".join(parts)


def git(repo: pathlib.Path, *args: str) -> bytes:
    try:
        done = subprocess.run(["git", "-c", "core.quotepath=off", *args], cwd=repo, capture_output=True, timeout=120)
    except FileNotFoundError:
        raise UsageError("git is not available") from None
    if done.returncode != 0:
        raise UsageError(f"git {' '.join(args[:2])} failed: {done.stderr.decode('utf-8', 'replace').strip()[:300]}")
    return done.stdout


def parse_name_status(data: bytes, source: str) -> list[dict]:
    fields = data.decode("utf-8", "surrogateescape").split("\0")
    out, i = [], 0
    while i < len(fields) and fields[i]:
        status = fields[i]
        if status[0] in "RC":
            out.append({"path": fields[i + 2], "change": "renamed" if status[0] == "R" else "copied", "from": fields[i + 1], "source": source})
            if status[0] == "R":
                out.append({"path": fields[i + 1], "change": "deleted (renamed away)", "source": source})
            i += 3
        else:
            out.append({"path": fields[i + 1], "change": {"A": "added", "D": "deleted", "M": "modified", "T": "type changed"}.get(status[0], status), "source": source})
            i += 2
    return out


def git_changes(repo: pathlib.Path, registry: dict, base: str | None) -> list[dict]:
    git(repo, "rev-parse", "--is-inside-work-tree")
    has_head = subprocess.run(["git", "rev-parse", "--verify", "--quiet", "HEAD"], cwd=repo, capture_output=True).returncode == 0
    changes = []
    if base:
        try:
            git(repo, "rev-parse", "--verify", "--quiet", base + "^{commit}")
        except UsageError:
            raise UsageError(f"unknown git base: {base}") from None
        if has_head:
            changes += parse_name_status(git(repo, "diff", "-z", "--name-status", "-M", base, "HEAD"), "committed")
    changes += parse_name_status(git(repo, "diff", "-z", "--cached", "--name-status", "-M", *(["HEAD"] if has_head else [])), "staged")
    changes += parse_name_status(git(repo, "diff", "-z", "--name-status", "-M"), "unstaged")
    for path in git(repo, "ls-files", "-z", "--others", "--exclude-standard").decode("utf-8", "surrogateescape").split("\0"):
        if path:
            changes.append({"path": path, "change": "added (untracked)", "source": "untracked"})
    # Git-ignored tooling the registry tracks: git cannot tell whether it changed, so it is listed for review.
    ignored = git(repo, "ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--", *registry.get("ignored_tooling", []))
    for path in ignored.decode("utf-8", "surrogateescape").split("\0"):
        if path:
            changes.append({"path": path, "change": "ignored by git (state unknown; use a task snapshot to detect changes)", "source": "ignored"})
    return changes


# A whole-tree scan is repeated many times in one process (task.py's assess/status/finish, the workflow tests): a
# file's content is hashed again only when its stat stamp changed since it was last hashed. A stamp alone cannot prove
# the content is unchanged (another process can rewrite a file and restore its size and time), so this cache is only a
# planning shortcut: every call that decides evidence passes verify=True, which hashes the file again and refreshes the
# cache. Bounded: a full tree has a few thousand files, and a longer-lived process re-hashes from scratch after that.
_FILE_HASHES: dict = {}
_FILE_HASHES_LIMIT = 50000


def _file_sha256(path: str, verify: bool = False) -> str:
    st = os.stat(path)
    key = (path, st.st_size, st.st_mtime_ns, st.st_ctime_ns, st.st_ino, st.st_dev)
    known = None if verify else _FILE_HASHES.get(key)
    if known is not None:
        return known
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    value = digest.hexdigest()
    if len(_FILE_HASHES) >= _FILE_HASHES_LIMIT:
        _FILE_HASHES.clear()
    _FILE_HASHES[key] = value
    return value


def scanned_files(repo: pathlib.Path, registry: dict, verify: bool = False) -> dict:
    """Every scanned file's content hash. verify=True (snapshots, change detection and the task fingerprint, which all
    decide evidence) hashes the content again instead of trusting the size and time the file had when it was last hashed."""
    skip = tuple(registry.get("not_scanned", []))
    out = {}
    for root, dirs, files in os.walk(repo):
        rel_root = pathlib.Path(root).relative_to(repo).as_posix()
        rel_root = "" if rel_root == "." else rel_root + "/"
        dirs[:] = [d for d in dirs if not any((rel_root + d + "/").startswith(s) or (d + "/") == s for s in skip)]
        for name in files:
            rel = rel_root + name
            if name.endswith(".pyc"):
                continue
            out[rel] = _file_sha256(os.path.join(root, name), verify=verify)
    return out


def snapshot_path(output: pathlib.Path, name: str) -> pathlib.Path:
    if not re.fullmatch(r"[\w.-]{1,80}", name):
        raise UsageError("snapshot names use letters, digits, '.', '_' and '-' only")
    return output / "snapshots" / (name + ".json")


def snapshot_create(repo: pathlib.Path, registry: dict, output: pathlib.Path, name: str) -> dict:
    path = snapshot_path(output, name)
    files = scanned_files(repo, registry, verify=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    data = {"created": _dt.datetime.now().isoformat(timespec="seconds"), "repo": str(repo), "files": files}
    # Baseline text of the few files that may get a reduced VISUAL selection: without it no change is ever called visual.
    texts = {}
    comp_files = [r for c in (registry.get("components") or {}).values() if isinstance(c, dict)
                  for r in (c.get("sources") or []) + (c.get("generated") or [])]
    for rel in list((registry.get("visual_classification") or {}).get("files", {})) + comp_files:
        try:
            texts[rel] = (repo / rel).read_bytes().decode("utf-8")
        except (OSError, UnicodeDecodeError):
            pass
    if texts:
        data["texts"] = texts
    path.write_text(json.dumps(data), encoding="utf-8")
    return {"path": str(path), "files": len(files)}


def snapshot_changes(repo: pathlib.Path, registry: dict, output: pathlib.Path, name: str) -> list[dict]:
    path = snapshot_path(output, name)
    if not path.exists():
        raise UsageError(f"no snapshot named {name} in {path.parent}")
    snap = json.loads(path.read_text(encoding="utf-8"))
    old = snap["files"]
    new = scanned_files(repo, registry, verify=True)
    changes = _snapshot_changes(old, new)
    for change in changes:
        visual = visual_change(repo, registry, snap, old, new, change)
        if visual:
            change["classification"] = visual
    generated_provenance(repo, registry, snap, old, new, changes)
    return changes


def visual_change(repo: pathlib.Path, registry: dict, snap: dict, old: dict, new: dict, change: dict) -> str | None:
    """'VISUAL: ...' when a modified file is proven to differ from its snapshot baseline only inside static style template
    literals (registry visual_classification), else None. Proof, not a label: the baseline text must match the snapshot
    hash, each named literal must be found exactly once in both versions with no other backtick inside it, everything
    outside the literals must be byte-identical, and no changed line may contain '${', a backtick or a tag."""
    cfg = ((registry.get("visual_classification") or {}).get("files") or {}).get(change["path"])
    text_old = (snap.get("texts") or {}).get(change["path"])
    if not cfg or change.get("change") != "modified" or text_old is None:
        return None
    try:
        raw_new = (repo / change["path"]).read_bytes()
        text_new = raw_new.decode("utf-8")
    except (OSError, UnicodeDecodeError):
        return None
    if (hashlib.sha256(text_old.encode("utf-8")).hexdigest() != old.get(change["path"])
            or hashlib.sha256(raw_new).hexdigest() != new.get(change["path"])):
        return None  # baseline or file changed under us: unknown

    def split(text):
        """[outside, literal, outside, literal, ..., outside] or None when a literal is not found exactly once."""
        spans = []
        for name in cfg["literals"]:
            starts = [m.end() for m in re.finditer(r"(?m)^const " + re.escape(name) + r" = `", text)]
            if len(starts) != 1:
                return None
            end = text.find("`", starts[0])
            if end < 0 or not re.match(r"`;[ \t]*\r?$", text[end:].split("\n", 1)[0]):
                return None  # the next backtick must close the literal: a nested template makes it unprovable
            spans.append((starts[0], end))
        spans.sort()
        parts, pos = [], 0
        for start, end in spans:
            if start < pos:
                return None
            parts += [text[pos:start], text[start:end]]
            pos = end
        return parts + [text[pos:]]

    a, b = split(text_old), split(text_new)
    if a is None or b is None or a[0::2] != b[0::2]:
        return None
    changed = []
    for x, y in zip(a[1::2], b[1::2]):
        xs, ys = collections.Counter(x.splitlines()), collections.Counter(y.splitlines())
        changed += list(((xs - ys) + (ys - xs)).elements())  # multiset: a duplicated '${...}' line counts as changed
    if not changed and a == b:
        return None
    if any("${" in line or "`" in line or "<" in line for line in changed):
        return None
    return f"VISUAL: only static style text in {', '.join(cfg['literals'])} changed"


def _snapshot_changes(old: dict, new: dict) -> list[dict]:
    added = {p for p in new if p not in old}
    deleted = {p for p in old if p not in new}
    changes = [{"path": p, "change": "modified", "source": "snapshot"} for p in sorted(new) if p in old and old[p] != new[p]]
    by_hash = {}
    for p in sorted(deleted):
        by_hash.setdefault(old[p], []).append(p)
    for p in sorted(added):
        origin = by_hash.get(new[p])
        if origin:
            changes.append({"path": p, "change": "renamed", "from": origin[0], "source": "snapshot"})
            changes.append({"path": origin.pop(0), "change": "deleted (renamed away)", "source": "snapshot"})
            if not origin:
                del by_hash[new[p]]
        else:
            changes.append({"path": p, "change": "added", "source": "snapshot"})
    renamed_away = {c["path"] for c in changes if c["change"].startswith("deleted")}
    changes += [{"path": p, "change": "deleted", "source": "snapshot"} for p in sorted(deleted - renamed_away)]
    return changes


# --------------------------------------------------------------------------------------------------- selection
# --------------------------------------------------------------------------------------------------- components
COMPONENT_KEYS = {"sources", "generated", "tests", "integration", "shared", "backend", "requires_build", "broaden_when", "note"}


def component_problems(repo: pathlib.Path, registry: dict) -> list[str]:
    """Every reason the registry 'components' map cannot be trusted. Any problem disables component-aware selection."""
    comps, problems = registry.get("components", {}), []
    if not isinstance(comps, dict):
        return ["components must be an object"]
    known, owner = by_id(registry), {}
    shared = set(registry.get("shared_frontend", []))
    for cid, comp in comps.items():
        if not re.fullmatch(r"[a-z][a-z0-9-]*", str(cid)) or not isinstance(comp, dict):
            problems.append(f"component {cid}: invalid id or entry")
            continue
        extra = set(comp) - COMPONENT_KEYS
        if extra:
            problems.append(f"component {cid}: unknown keys {sorted(extra)}")
        lists = {}
        for key in ("sources", "tests", "generated", "integration", "shared", "backend"):
            value = comp.get(key, [])
            if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
                problems.append(f"component {cid}: '{key}' must be a list of strings")
                value = []
            lists[key] = value
        for key in ("sources", "tests"):
            if not lists[key]:
                problems.append(f"component {cid}: '{key}' must not be empty")
        if not isinstance(comp.get("requires_build", False), bool):
            problems.append(f"component {cid}: 'requires_build' must be true or false")
        for rel in lists["sources"]:
            if not (repo / rel).is_file():
                problems.append(f"component {cid}: source {rel} does not exist")
            if rel in shared or rel == "source/card.js":
                problems.append(f"component {cid}: {rel} is shared frontend infrastructure and cannot be component-owned")
            if rel in owner:
                problems.append(f"component {cid}: {rel} is already owned by component {owner[rel]}")
            owner.setdefault(rel, cid)
        for rel in lists["generated"] + lists["shared"] + lists["backend"]:
            if not (repo / rel).exists():
                problems.append(f"component {cid}: dependency {rel} does not exist")
        for tid in lists["tests"] + lists["integration"]:
            if tid not in known:
                problems.append(f"component {cid}: unknown test id {tid}")
    return problems


def component_of(registry: dict, rel: str) -> str | None:
    comps = registry.get("components") or {}
    return next((cid for cid, c in comps.items() if isinstance(c, dict) and rel in (c.get("sources") or [])), None)


def generated_provenance(repo: pathlib.Path, registry: dict, snap: dict, old: dict, new: dict, changes: list[dict]):
    """Mark a changed generated bundle 'GENERATED: built from <ids>' only when it is proven to be the snapshot bundle with
    exactly the changed component sources swapped in (LF; each old source found once), and its .gz decompresses to it.
    Baselines must match the snapshot hashes. A manual edit, another source, or no baseline leaves it unmarked (broad)."""
    texts = snap.get("texts") or {}
    sha = lambda b: hashlib.sha256(b).hexdigest()
    changed = {c["path"] for c in changes if c.get("change") == "modified"}
    comp_changes = sorted(p for p in changed if component_of(registry, p))
    if not comp_changes or component_problems(repo, registry):
        return
    bundles = sorted({b for c in (registry.get("components") or {}).values() for b in (c.get("generated") or [])})
    for bundle in bundles:
        if bundle not in changed or bundle not in texts or sha(texts[bundle].encode("utf-8")) != old.get(bundle):
            continue
        try:
            current = (repo / bundle).read_bytes()
        except OSError:
            continue
        if sha(current) != new.get(bundle):
            continue
        candidate, ok = texts[bundle], True
        for rel in comp_changes:
            before = texts.get(rel)
            try:
                after = (repo / rel).read_bytes().decode("utf-8")
            except (OSError, UnicodeDecodeError):
                after = None
            if before is None or after is None or sha(before.encode("utf-8")) != old.get(rel):
                ok = False
                break
            a, b = before.replace("\r\n", "\n"), after.replace("\r\n", "\n")
            if candidate.count(a) != 1:
                ok = False
                break
            candidate = candidate.replace(a, b)
        if not ok or candidate.encode("utf-8") != current:
            continue
        label = "GENERATED: built from " + ", ".join(sorted({component_of(registry, r) for r in comp_changes}))
        for change in changes:
            if change["path"] == bundle:
                change["classification"] = label
            elif change["path"] == bundle + ".gz":
                try:
                    if gzip.decompress((repo / change["path"]).read_bytes()) == current:
                        change["classification"] = label
                except (OSError, EOFError, gzip.BadGzipFile):
                    pass


def component_scope(registry: dict, changes: list[dict]) -> list[str] | None:
    """Component ids when every change is a component-owned source edit or a proven generated bundle; else None (broad)."""
    comps = registry.get("components") or {}
    owned = sorted({component_of(registry, c["path"]) for c in changes
                    if component_of(registry, c["path"]) and c.get("change") == "modified"})
    if not owned:
        return None
    bundles = {b for c in comps.values() for b in (c.get("generated") or [])}
    for change in changes:
        rel, label = change["path"], str(change.get("classification", ""))
        if component_of(registry, rel) and change.get("change") == "modified":
            continue
        if (label.startswith("GENERATED: built from ") and rel.removesuffix(".gz") in bundles
                and set(label.removeprefix("GENERATED: built from ").split(", ")) <= set(owned)):
            continue
        return None
    return owned


class Plan:
    def __init__(self, mode: str):
        self.mode, self.ids, self.reasons, self.risk = mode, set(), {}, "low"
        self.changes, self.areas, self.fallback, self.notes, self.build_required = [], [], None, [], False
        self.components = []

    def add(self, tid: str, reason: str):
        self.ids.add(tid)
        self.reasons.setdefault(tid, []).append(reason)

    def raise_risk(self, risk: str):
        if RISK_ORDER[risk] > RISK_ORDER[self.risk]:
            self.risk = risk


def full_ids(registry: dict) -> list[str]:
    return [t["id"] for t in registry["tests"] if t["mandatory"] and t["scope"] == "local"]


def ci_only_ids(registry: dict) -> list[str]:
    return [t["id"] for t in registry["tests"] if t["scope"] == "ci-only"]


def resolve_test_file(rel: str, registry: dict, routes: dict) -> list[str]:
    """Test ids that execute a tests/ file: its own command, its harness routes, or (Python) its module entry."""
    name = rel.split("/")[-1]
    ids = [t["id"] for t in registry["tests"] if t.get("cmd") and rel in t["cmd"] and not t.get("covered_by")]
    if rel.endswith(".py") and name.startswith("test_"):
        ids.append("py:" + pathlib.Path(name).stem)
    for route in sorted(routes.get(name, set())):
        ids.append("browser_default" if route == "DEFAULT" else "browser_" + route)
    if not ids:
        ids = [t["id"] for t in registry["tests"] if t.get("cmd") and rel in t["cmd"]]
    return ids


def frontend_importers(repo: pathlib.Path) -> dict:
    """Frontend file (path from the repository root) -> every frontend file that imports it, directly or not.
    Reads static imports and dynamic import("./x.js?...") calls between files in the frontend folder."""
    root = repo / FRONT_REL
    direct: dict[str, set] = {}
    rx = re.compile(r"""(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'`](\.{1,2}/[^"'`?$]+?\.js)""")
    for path in root.rglob("*.js"):
        src = path.relative_to(repo).as_posix()
        for target in rx.findall(_file_text(path, "replace")):
            dep = (path.parent / target).resolve()
            try:
                rel = dep.relative_to(repo.resolve()).as_posix()
            except ValueError:
                continue
            direct.setdefault(rel, set()).add(src)
    closed = {}
    for start in direct:
        seen, stack = set(), [start]
        while stack:
            for importer in direct.get(stack.pop(), ()):
                if importer not in seen:
                    seen.add(importer)
                    stack.append(importer)
        closed[start] = seen
    return closed


def revision_only_change(repo: pathlib.Path, rel: str) -> bool:
    """True when const.py differs from HEAD only in the FRONTEND_REVISION line (anything else stays a broad change)."""
    if not rel.endswith("deepal_companion/const.py"):
        return False
    try:
        before = git(repo, "show", f"HEAD:{rel}").decode("utf-8").splitlines()
        after = (repo / rel).read_text(encoding="utf-8").splitlines()
    except (UsageError, OSError, UnicodeDecodeError):
        return False
    strip = lambda lines: [l for l in lines if not l.startswith("FRONTEND_REVISION = ")]
    return before != after and strip(before) == strip(after)


def select(repo: pathlib.Path, registry: dict, changes: list[dict], plan: Plan) -> Plan:
    tests = by_id(registry)
    areas = [(re.compile(a["pattern"]), a) for a in registry["areas"]]
    modes, routes = harness_scan(repo, registry)
    graph, importers, unreadable = backend_graph(repo)
    # Files that name project paths only as test data (the runner's own tests) are not read as dependencies.
    skip = tuple(registry.get("reference_scan_exclude", []))
    loads, siblings = python_test_loads(repo, skip)
    texts = test_file_texts(repo, skip)
    fe_importers = frontend_importers(repo)
    groups = registry.get("groups", {})
    high_backend = registry.get("high_risk_backend", [])
    # The whole-suite escalation of --affected: py_backend leaves out the local tooling tests (python_tooling_tests), which
    # their own files select. --full, --release, --backend, "full" areas and fallbacks keep py_unittest.
    suite = registry.get("affected_python_suite", "py_unittest")
    plan.changes = changes
    if plan.mode == "affected" and registry.get("components"):
        problems = component_problems(repo, registry)
        scope = None if problems else component_scope(registry, changes)
        if problems:
            plan.notes.append("component map invalid, broad selection kept: " + "; ".join(problems[:3]))
        if scope:
            # Verified component-local change: its own and integration tests plus the build; no other file changed.
            comps = registry["components"]
            plan.components = scope
            for cid in scope:
                for tid in comps[cid]["tests"] + comps[cid].get("integration", []):
                    plan.add(tid, f"component {cid}")
                if comps[cid].get("requires_build"):
                    plan.build_required = True
            for change in changes:
                cid = component_of(registry, change["path"])
                plan.areas.append({"path": change["path"], "area": "component:" + (cid or "generated"), "risk": "medium",
                                   "classification": change.get("classification") or "COMPONENT_LOCAL"})
            plan.raise_risk("medium")
            plan.notes.append("component scope: " + ", ".join(scope) + " (component development validation, not full or release)")
            return plan

    def backend(module: str, rel: str, record: dict) -> str:
        """Select Python tests for one changed backend module; returns the risk."""
        affected = {module} | importers.get(module, set())
        direct = sorted(m for m, deps in graph.items() if module in deps)
        shared = len(direct) >= registry.get("shared_backend_threshold", 3)
        if module in high_backend or shared or unreadable:
            why = (f"high-risk or shared backend module {module} (imported directly by {len(direct)})" if module in high_backend or shared
                   else "backend files that could not be parsed: " + ", ".join(sorted(unreadable)))
            record["escalated"] = why
            plan.add(suite, f"{rel}: {why}")
            return "high"
        chosen = [n for n, mods in loads.items() if mods & affected]
        unknown = [n for n, mods in loads.items() if not mods and not any(f in texts.get("tests/" + n + ".py", "") for f in (".js", ".json"))]
        if not chosen:
            record["escalated"] = f"no Python test loads {module}"
            plan.add(suite, f"no Python test loads {module}; running all Python tests")
            return "high"
        for n in chosen:
            plan.add("py:" + n, f"loads {sorted(loads[n] & affected)} (affected by {rel})")
        for n in unknown:
            plan.add("py:" + n, "its backend dependencies could not be read from the source")
        return "medium"

    def name_pattern(name: str):
        # A file name counts only as a whole name ("lang/el.js" names el.js; "companion-panel.js" does not).
        return re.compile(r"(?<![\w-])" + re.escape(name) + r"(?![\w-])" if not name.endswith(".js") else r"(?<![\w-])" + re.escape(name))

    def data_readers(data: str, why: str, record: dict) -> str:
        """A data file (translations, phone texts, generated defaults): select as if every backend module that names it,
        or its folder, had changed. Returns the risk."""
        names = {data.split("/")[-1]} | ({data.split("/")[-2]} if data.count("/") > 2 else set())
        readers = sorted(p.stem for p in (repo / BACKEND_REL).glob("*.py")
                         if any(name_pattern(n).search(_file_text(p, "replace")) for n in names))
        record["read_by"] = sorted(set(record.get("read_by", [])) | set(readers))
        if not readers:
            record["escalated"] = "no backend module names this file"
            plan.add(suite, f"{why}: no backend module names it; running all Python tests")
            return "high"
        risk = "medium"
        for module in readers:
            if backend(module, why + " (read by " + module + ".py)", record) == "high":
                risk = "high"
        return risk

    for change in changes:
        rel = change["path"]
        area = next((a for rx, a in areas if rx.search(rel)), None)
        if area is None:
            plan.fallback = (plan.fallback or "") + f"unmapped path {rel}; "
            plan.raise_risk("high")
            plan.areas.append({"path": rel, "area": "unknown", "risk": "high"})
            for tid in full_ids(registry):
                plan.add(tid, f"fallback: {rel} is not mapped to any test area")
            continue
        risk = area["risk"]
        record = {"path": rel, "area": area["area"], "risk": risk}
        if rel in registry.get("shared_frontend", []):
            risk = "high"
            record["escalated"] = "shared frontend file"
            for tid in groups.get("frontend_all", []):
                plan.add(tid, f"{rel} is shared frontend infrastructure")
        directives = area["select"]
        if area["area"] == "version_and_constants" and revision_only_change(repo, rel):
            # Only FRONTEND_REVISION moved (the cache-busting number): the build rewrites the served URLs and the
            # frontend checks run; the backend, tooling and release checks cannot be affected by it.
            area = dict(area, area="frontend_revision", risk="medium", requires_build=True)
            record["area"], record["risk"], risk = "frontend_revision", "medium", "medium"
            directives = ["browser_default", "referencing_tests", "py:test_currency_symbol"]
        visual = (registry.get("visual_classification") or {}).get("files", {}).get(rel)
        if visual and str(change.get("classification", "")).startswith("VISUAL"):
            # Proven style-only change (snapshot_changes): drop only the directives the registry names as unaffected
            # (the backend reads defaults/setting keys built from this file, never its style text). Build, shared-frontend
            # escalation, browser and referencing tests stay.
            directives = [d for d in directives if d not in visual["drop_when_visual"]]
            record["classification"] = change["classification"]
            plan.notes.append(f"{rel}: {change['classification']}; not selected: {', '.join(visual['drop_when_visual'])}")
        else:
            record["classification"] = "FULL_AFFECTED"
        for directive in directives:
            if directive == "full":
                for tid in full_ids(registry):
                    plan.add(tid, f"{rel} ({area['area']}) affects every check")
            elif directive == "ci_only":
                for tid in ci_only_ids(registry):
                    plan.add(tid, f"{rel} is checked by CI ({area['area']})")
            elif directive.startswith("group:"):
                for tid in groups.get(directive[6:], []):
                    plan.add(tid, f"{rel} ({area['area']}) -> group {directive[6:]}")
            elif directive in tests:
                plan.add(directive, f"{rel} ({area['area']}) loads in this suite")
            elif directive == "backend_module":
                if backend(pathlib.Path(rel).stem, rel, record) == "high":
                    risk = "high"
            elif directive == "backend_readers":
                if data_readers(rel, rel, record) == "high":
                    risk = "high"
            elif directive == "generated_config":
                # This file reaches the backend only through the generated config files (scripts/build.cjs). Unchanged
                # config means unchanged backend input: the build runs in this batch and generated_unchanged fails if it
                # would change them, so a passing run cannot hide a config change. A config file in the change list is
                # selected by its own area; task-file runs (--files) name only some files, so git decides for the rest.
                plan.build_required = True
                listed = {c["path"] for c in changes}
                unlisted = [p for p in registry.get("generated_config", []) if p not in listed]
                if unlisted and any(c.get("source") == "task files" for c in changes):
                    try:
                        dirty = git(repo, "status", "--porcelain", "-z", "--", *unlisted).decode("utf-8", "surrogateescape")
                        moved = sorted(p for p in unlisted if p in dirty)
                    except UsageError:
                        moved = unlisted
                    for config in moved:
                        record.setdefault("generated_config_changed", []).append(config)
                        if data_readers(config, f"{rel}: generated {config} differs from git HEAD", record) == "high":
                            risk = "high"
            elif directive == "test_file":
                ids = resolve_test_file(rel, registry, routes)
                if rel.endswith(".py"):
                    # Every test that imports this file, directly or through other tests.
                    stem, seen, stack = pathlib.Path(rel).stem, set(), [pathlib.Path(rel).stem]
                    while stack:
                        current = stack.pop()
                        for n, deps in siblings.items():
                            if current in deps and n not in seen and n != stem:
                                seen.add(n)
                                stack.append(n)
                    ids += ["py:" + n for n in sorted(seen)]
                if not ids:
                    risk = "high"
                    record["escalated"] = "test file with no known route"
                    ids = list(full_ids(registry))
                for tid in ids:
                    plan.add(tid, f"{rel} is part of this test")
            elif directive == "referencing_tests":
                names = {rel.split("/")[-1].removesuffix(".gz")}
                if rel.startswith("source/"):
                    names |= {"companion-card.js", "energy.js"}
                    if rel.endswith("cost-design.html"):
                        names = {"cost-design.js"}
                    if rel.endswith("notification-design.html"):
                        names = {"notification-design.js"}
                # Frontend files that import the changed file (statically or with import()) count as changed too.
                targets = {rel.removesuffix(".gz")} if rel.startswith(FRONT_REL) else {FRONT_REL + "/" + ("energy/" if n == "energy.js" else "") + n for n in names}
                for target in list(targets):
                    for importer in fe_importers.get(target, ()):
                        names.add(importer.split("/")[-1])
                record["names"] = sorted(names)
                patterns = {n: name_pattern(n) for n in names}
                for test_rel, text in texts.items():
                    hits = sorted(n for n, rx in patterns.items() if rx.search(text))
                    if hits:
                        for tid in resolve_test_file(test_rel, registry, routes):
                            plan.add(tid, f"{test_rel} names {hits[:4]}")
            else:
                raise ValueError(f"unknown selection directive {directive} in area {area['area']}")
        if area.get("requires_build"):
            plan.build_required = True
        record["risk"] = risk
        plan.raise_risk(risk)
        plan.areas.append(record)
    return plan


def finalise(registry: dict, plan: Plan) -> list[dict]:
    """Ordered test entries for a plan: adds the build pipeline when needed and drops entries a selected suite covers."""
    tests = by_id(registry)
    for tid in list(plan.ids):
        if tid not in tests:
            raise UsageError(f"unknown test id: {tid}")
    if plan.ids and "registry_check" in tests and any(tests[t]["kind"] != "ci_only" for t in plan.ids) and "registry_check" not in plan.ids:
        plan.add("registry_check", "every run first checks that the registry still covers all tests")
    if plan.build_required or any(tests[t]["requires_build"] for t in plan.ids):
        plan.build_required = True
        for tid in registry.get("groups", {}).get("build_pipeline", []):
            plan.add(tid, "selected tests need the frontend build")
    for tid in list(plan.ids):
        cover = tests[tid].get("covered_by")
        if cover and cover in plan.ids:
            plan.ids.discard(tid)
            plan.notes.append(f"{tid} not run separately: {cover} runs it")
    # The affected suite runs every Python module except the tooling tests, so a single module beside it would run twice.
    suite = registry.get("affected_python_suite")
    if suite and suite != "py_unittest" and suite in plan.ids:
        tooling = {"py:" + n for n in registry.get("python_tooling_tests", [])}
        for tid in list(plan.ids):
            if tests[tid]["kind"] == "python_module" and tid not in tooling:
                plan.ids.discard(tid)
                plan.notes.append(f"{tid} not run separately: {suite} runs it")
    return sorted((tests[t] for t in plan.ids), key=lambda t: (t["order"], t["id"]))


# ------------------------------------------------------------------------------------------- retry narrowing and reuse
FAILED_MODULE_RX = re.compile(r"(?:\[|tests[\\/])([\w.-]+\.cjs)")


def failed_modules(output: str) -> list[str]:
    """Test modules a browser run's failure output names: the harness brackets runModule failures ([name.cjs]) and an
    assertion raised inside a module leaves its own file in the stack (tests/name.cjs)."""
    return sorted(set(FAILED_MODULE_RX.findall(output or "")))


def browser_runners(repo: pathlib.Path, registry: dict) -> dict:
    """Test module -> the registry entries that run it, narrowest group first: a mode's own entry before the whole harness."""
    modes, routes = harness_scan(repo, registry)
    entries = {t.get("mode"): t["id"] for t in registry["tests"] if t["kind"] == "browser_mode"}
    whole = [t["id"] for t in registry["tests"] if t["kind"] == "browser_harness"]
    size = {mode: sum(1 for where in routes.values() if mode in where) for mode in modes}
    out = {}
    for module, where in routes.items():
        options = []
        for route in where:
            if route in entries:
                options.append((size[route], entries[route]))
            elif route == "DEFAULT":
                options += [(10 ** 6, tid) for tid in whole]
        out[module] = [tid for _, tid in sorted(set(options))]
    return out


def narrow_failed(wanted: list[str], previous: dict, repo: pathlib.Path, registry: dict) -> tuple[list[str], list[str]]:
    """The failed ids with every failed browser harness group replaced by the smallest entry that runs the modules that
    failed. A module with no narrower entry (or a failure that names none) keeps the whole group, which stays correct."""
    tests, runners = by_id(registry), browser_runners(repo, registry)
    results = {r["id"]: r for r in previous.get("results") or []}
    out, notes = [], []
    for tid in wanted:
        if tid not in tests or tests[tid]["kind"] != "browser_harness":
            out.append(tid)
            continue
        try:
            output = pathlib.Path((results.get(tid) or {}).get("log") or "").read_text(encoding="utf-8", errors="replace")
        except OSError:
            output = ""
        modules = failed_modules(output)
        picks, unresolved = set(), []
        for module in modules:
            options = [option for option in runners.get(module, []) if option != tid]
            (picks.add(options[0]) if options else unresolved.append(module))
        if picks and not unresolved:
            for pick in sorted(picks):
                out.append(pick)
                notes.append(f"{tid}: retrying {pick} only (it runs {', '.join(m for m in modules if pick in runners.get(m, []))})")
        else:
            out.append(tid)
            notes.append(f"{tid}: " + (f"no narrower entry runs {', '.join(unresolved)}" if unresolved else "the failure names no test module")
                         + "; the whole group runs again")
    ordered, seen = [], set()
    for tid in out:
        if tid not in seen:
            seen.add(tid)
            ordered.append(tid)
    return ordered, notes


BUILD_INPUT_FILES = ("custom_components/deepal_companion/manifest.json", "custom_components/deepal_companion/const.py")
BUILD_OUTPUT_SUFFIXES = (".js", ".gz", ".css", ".json")


def _hash_tree(repo: pathlib.Path, files: list[str]) -> str:
    digest = hashlib.sha256()
    for rel in sorted(files):
        digest.update(rel.encode("utf-8", "surrogateescape") + b"\0")
        try:
            digest.update(hashlib.sha256((repo / rel).read_bytes()).digest())
        except OSError:
            digest.update(b"missing")
    return digest.hexdigest()


def build_inputs_hash(repo: pathlib.Path) -> str:
    """What scripts/build.cjs reads: source/ (card source and fragments), the manifest version, const.py's revision, and
    the language files it rewrites in place."""
    files = [p.relative_to(repo).as_posix() for p in (repo / "source").rglob("*") if p.is_file()] if (repo / "source").is_dir() else []
    files += [rel for rel in BUILD_INPUT_FILES if (repo / rel).is_file()]
    lang = repo / FRONT_REL / "lang"
    files += [p.relative_to(repo).as_posix() for p in lang.glob("*.js")] if lang.is_dir() else []
    return _hash_tree(repo, files)


def build_outputs_hash(repo: pathlib.Path) -> str:
    """The bundles and generated files a build writes, so a reused build is only trusted while its output is intact."""
    root = repo / FRONT_REL
    files = [p.relative_to(repo).as_posix() for p in root.rglob("*") if p.is_file() and p.suffix in BUILD_OUTPUT_SUFFIXES] if root.is_dir() else []
    files += [rel for rel in ("custom_components/deepal_companion/defaults.json", "custom_components/deepal_companion/setting_keys.json")
              if (repo / rel).is_file()]
    return _hash_tree(repo, files)


# --------------------------------------------------------------------------------------------------- execution
def python_command(repo: pathlib.Path, registry: dict) -> str:
    for rel in registry.get("python_candidates", []):
        if (repo / rel).exists():
            return str(repo / rel)
    return sys.executable


def expand(value: str, ctx: dict) -> str:
    for key, val in ctx.items():
        value = value.replace("{" + key + "}", val)
    return value


def default_output(repo: pathlib.Path) -> pathlib.Path:
    key = hashlib.sha1(str(repo.resolve()).lower().encode()).hexdigest()[:12]
    base = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), ".cache")
    return pathlib.Path(base) / "deepal-companion-validation" / key


def pid_alive(pid) -> bool:
    """Is this process still running? Never signals it: on Windows os.kill(pid, 0) would terminate the process."""
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return False
    if pid <= 0:
        return False
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.OpenProcess.restype = wintypes.HANDLE
        kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel32.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        handle = kernel32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return ctypes.get_last_error() == 5  # access denied: the process exists but belongs to someone else
        try:
            code = wintypes.DWORD()
            if not kernel32.GetExitCodeProcess(handle, ctypes.byref(code)):
                return True
            return code.value == 259  # STILL_ACTIVE
        finally:
            kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False
    return True


def process_start_time(pid) -> str | None:
    """Creation time of a running process as an opaque token, or None when it cannot be read (process gone, no access,
    unsupported platform). Together with the pid it identifies one process: a recycled pid has another creation time."""
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return None
    if pid <= 0:
        return None
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.OpenProcess.restype = wintypes.HANDLE
        kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel32.GetProcessTimes.argtypes = [wintypes.HANDLE] + [ctypes.POINTER(wintypes.FILETIME)] * 4
        kernel32.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        handle = kernel32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return None
        try:
            code = wintypes.DWORD()  # an exited process stays queryable while someone holds a handle: not running
            if not kernel32.GetExitCodeProcess(handle, ctypes.byref(code)) or code.value != 259:  # STILL_ACTIVE
                return None
            times = [wintypes.FILETIME() for _ in range(4)]
            if not kernel32.GetProcessTimes(handle, *[ctypes.byref(t) for t in times]):
                return None
            return f"win:{(times[0].dwHighDateTime << 32) | times[0].dwLowDateTime}"
        finally:
            kernel32.CloseHandle(handle)
    try:  # Linux: field 22 of /proc/<pid>/stat (clock ticks since boot); the name in field 2 may contain spaces
        stat = pathlib.Path(f"/proc/{pid}/stat").read_text(encoding="utf-8", errors="replace")
        return "proc:" + stat.rsplit(")", 1)[1].split()[19]
    except (OSError, IndexError):
        pass
    try:  # other POSIX systems (macOS): the start time ps reports
        out = subprocess.run(["ps", "-o", "lstart=", "-p", str(pid)], capture_output=True, text=True, timeout=5).stdout.strip()
        return f"ps:{out}" if out else None
    except (OSError, subprocess.SubprocessError):
        return None


def owner_gone(pid, created=None, alive=None, identity=None) -> bool:
    """True only when it is certain that the process recorded as (pid, creation time) no longer runs: the pid is gone,
    or it now belongs to a process with another creation time. Without a recorded creation time a live pid counts as
    the owner (fail closed)."""
    alive = alive or pid_alive
    identity = identity or process_start_time
    if not alive(pid):
        return True
    if not created:
        return False
    current = identity(pid)
    return current is not None and current != created


LOCK_NAME = "validate.lock"
LOCK_GRACE_S = 30  # a lock file without readable content is a starting run for this long, then it is stale
LOCK_EXIT = {"AVAILABLE": 0, "STALE": 0, "ACTIVE": 2, "UNKNOWN": 2}


def lock_dir(repo: pathlib.Path) -> pathlib.Path:
    """Where the run lock lives: one folder per working tree (its resolved, case-folded path), never the report folder, so
    runs with different --output-dir values still exclude each other."""
    return default_output(repo)


def _stamp(st) -> tuple:
    """Identity of one lock file (not just its text): two different empty files never share it."""
    return (st.st_ino, st.st_dev, st.st_size, st.st_mtime_ns)


class LockText(str):
    """The text of a lock as read, carrying the identity (`stamp`) of the file it came from."""
    stamp = None


def classify_lock(path: pathlib.Path, alive=pid_alive, identity=process_start_time) -> tuple[str, dict, str | None, str]:
    """(state, holder, raw text, reason) of a lock file; never waits and never changes it.
    AVAILABLE no lock. ACTIVE its pid runs and has the recorded creation time. STALE the pid is gone, the pid now belongs
    to another process (creation time differs: pid reuse), or the file has no readable owner and is older than
    LOCK_GRACE_S. UNKNOWN (fail closed): no readable owner yet but recent (a run is starting), the file cannot be read, or
    the pid runs but its identity cannot be confirmed (no recorded creation time, or it cannot be read for that pid)."""
    try:
        before = _stamp(path.stat())
        raw = LockText(path.read_text(encoding="utf-8"))
        raw.stamp = before
        if _stamp(path.stat()) != before:
            return "UNKNOWN", {}, None, "the lock changed while it was read: a run is starting or ending"
    except FileNotFoundError:
        return "AVAILABLE", {}, None, "no lock"
    except (OSError, UnicodeDecodeError) as error:
        return "UNKNOWN", {}, None, f"the lock cannot be read ({type(error).__name__})"
    try:
        holder = json.loads(raw)
        if not isinstance(holder, dict) or "pid" not in holder:
            raise ValueError("no owner")
    except ValueError:
        try:
            age = time.time() - path.stat().st_mtime
        except FileNotFoundError:
            return "AVAILABLE", {}, None, "no lock"
        if age < LOCK_GRACE_S:
            return "UNKNOWN", {}, raw, f"the lock has no readable owner yet ({age:.0f} s old): a run may be starting"
        return "STALE", {}, raw, f"the lock has no readable owner and is {age:.0f} s old"
    pid = holder.get("pid")
    if not alive(pid):
        return "STALE", holder, raw, f"pid {pid} is gone"
    recorded = holder.get("pid_created")
    if not recorded:
        return "UNKNOWN", holder, raw, f"pid {pid} is running but the lock records no creation time (older lock format)"
    current = identity(pid)
    if current is None:
        return "UNKNOWN", holder, raw, f"pid {pid} is running but its creation time cannot be read"
    if current != recorded:
        return "STALE", holder, raw, f"pid {pid} now belongs to another process (pid reused)"
    return "ACTIVE", holder, raw, f"pid {pid} is the run that took the lock"


def _task_of(holder: dict) -> str | None:
    """The task.py task a run belongs to (run ids made by task.py end in -task-<ID>), if any."""
    found = re.search(r"-task-([\w.-]+)$", str(holder.get("run_id") or ""))
    return found.group(1) if found else None


def lock_report(path: pathlib.Path, state: str, holder: dict, reason: str) -> str:
    owner = (f"run_id {holder.get('run_id', '?')}, pid {holder.get('pid', '?')}, started {holder.get('started', '?')}, "
             f"argv {' '.join(map(str, holder.get('argv') or [])) or '-'}") if holder else "-"
    tid = _task_of(holder)
    read = f"python .claude/task.py result {tid}" if tid else "python .claude/task.py result ID (the task that started it)"
    nxt = {"AVAILABLE": "nothing to do",
           "ACTIVE": f"do not wait in a loop or start another run; read its result: {read}",
           "STALE": "python scripts/validate.py --reclaim-stale-lock (a normal run also reclaims it)",
           "UNKNOWN": "do not delete the lock while its process may run; check python scripts/validate.py --lock-status "
                      "again and ask the owner"}[state]
    return f"LOCK_STATUS: {state}\nLOCK_PATH: {path}\nLOCK_OWNER: {owner}\nLOCK_REASON: {reason}\nNEXT: {nxt}"


GUARD_SUFFIX = ".guard"


def _take_guard(path: pathlib.Path):
    """A non-blocking operating-system lock on `<lock>.guard`: it serialises the removal of stale locks, is released by the
    system when its holder dies (nothing to clean up or wait for), and is never waited for. None when another reclaimer holds it."""
    try:
        handle = open(path.with_name(path.name + GUARD_SUFFIX), "a+b")
    except OSError:
        return None  # an unwritable lock folder: fail closed, the stale lock is left alone
    try:
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        return None
    return handle


def _drop_guard(handle):
    try:
        if os.name == "nt":
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
    except OSError:
        pass
    handle.close()  # closing also releases the POSIX lock


def reclaim_lock(path: pathlib.Path, raw: str, tag: str) -> str:
    """Remove a lock judged stale from the text (and file identity) `raw` came from, race-safely. Only one reclaimer at a time
    (the guard); under it the lock is read again and deleted only if it is still the judged file, so a lock another run created
    after the judgement is never touched and the lock name is never free while a live lock exists (an earlier design moved the
    file aside and put it back, which let a third run take the name and two runs held the lock). A stale lock's creator is gone,
    so nothing else can change it meanwhile. Returns reclaimed | gone (already removed) | lost (a new holder took it, another
    reclaimer is active, or it is in use). Touches nothing but the lock file (and the empty guard file)."""
    guard = _take_guard(path)
    if guard is None:
        return "lost"
    try:
        try:
            stamp_now = _stamp(path.stat())
            text_now = path.read_text(encoding="utf-8")
            if _stamp(path.stat()) != stamp_now:
                return "lost"
        except FileNotFoundError:
            return "gone"
        except (OSError, UnicodeDecodeError):
            return "lost"
        stamp = getattr(raw, "stamp", None)
        if text_now != raw or (stamp is not None and stamp_now != stamp):
            return "lost"
        try:
            path.unlink()
        except FileNotFoundError:
            return "gone"
        except PermissionError:  # Windows: its creator still has the file open, so it is a live holder
            return "lost"
        return "reclaimed"
    finally:
        _drop_guard(guard)


def acquire_lock(output: pathlib.Path, run_id: str, argv: list, alive=pid_alive, name: str = LOCK_NAME,
                 identity=process_start_time) -> str | None:
    """One build-and-test run at a time per working tree (task.py, direct and release runs alike); main() passes lock_dir().
    Returns a note when a stale lock was reclaimed; raises UsageError at once (never waits) while the lock is ACTIVE or
    UNKNOWN (see classify_lock). Simultaneous starts: O_EXCL lets exactly one create the file; a STALE lock is removed
    through reclaim_lock. The lock records pid and process creation time, so a recycled pid is recognised as stale."""
    output.mkdir(parents=True, exist_ok=True)
    path = output / name
    note = None
    for _attempt in range(3):
        try:
            fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            state, holder, raw, reason = classify_lock(path, alive, identity)
            if state == "AVAILABLE":
                continue
            if state != "STALE" or raw is None:
                raise UsageError(f"another validation run holds the lock ({state}: {reason}); run_id {holder.get('run_id', '?')}\n"
                                 + lock_report(path, state, holder, reason))
            outcome = reclaim_lock(path, raw, run_id)
            if outcome == "lost":
                raise UsageError(f"another validation run took the lock {path} at the same moment; read its result "
                                 "(python scripts/validate.py --lock-status)")
            if outcome == "reclaimed":
                stopped = stop_orphan_child(path)
                note = (f"reclaimed a stale validation lock from run_id {holder.get('run_id', 'unknown')} ({reason})"
                        + (f" and stopped the test process that run left behind (pid {stopped})" if stopped else ""))
            continue
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({"pid": os.getpid(), "pid_created": identity(os.getpid()), "run_id": run_id,
                       "started": _dt.datetime.now().isoformat(timespec="seconds"), "argv": [str(a) for a in argv]}, f)
        return note
    raise UsageError(f"could not take the validation lock {path} (python scripts/validate.py --lock-status)")


def release_lock(output: pathlib.Path, run_id: str, name: str = LOCK_NAME):
    path = output / name
    try:
        holder = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    if isinstance(holder, dict) and holder.get("run_id") == run_id and holder.get("pid") == os.getpid():
        path.unlink(missing_ok=True)
        try:
            path.with_name(path.name + CHILD_SUFFIX).unlink(missing_ok=True)
        except OSError:
            pass
        return True
    return False


def kill_tree(proc: subprocess.Popen):
    if os.name == "nt":
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)], capture_output=True)
    else:
        try:
            os.killpg(proc.pid, 9)
        except (ProcessLookupError, PermissionError):
            proc.kill()


CHILD_ENV = "DEEPAL_VALIDATE_CHILD_FILE"  # the run points a test process' record file here (see _note_child)
CHILD_SUFFIX = ".child.json"


def _note_child(env: dict, pid: int):
    """Record the running test process next to the lock, so a run that is hard-killed can name what it left behind."""
    path = (env or {}).get(CHILD_ENV)
    if not path:
        return
    try:
        pathlib.Path(path).write_text(json.dumps({"pid": pid, "pid_created": process_start_time(pid)}), encoding="utf-8")
    except OSError:
        pass


def _clear_child(env: dict):
    path = (env or {}).get(CHILD_ENV)
    if path:
        try:
            pathlib.Path(path).unlink(missing_ok=True)
        except OSError:
            pass


def stop_orphan_child(lock_path: pathlib.Path) -> int | None:
    """Stop the test process an interrupted run left behind. Only a process whose recorded pid AND creation time still
    match is stopped, so a recycled pid is never touched; nothing else is ever signalled."""
    info_path = lock_path.with_name(lock_path.name + CHILD_SUFFIX)
    try:
        info = json.loads(info_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        info = None
    pid, created = (info or {}).get("pid"), (info or {}).get("pid_created")
    try:
        if pid and created and not owner_gone(pid, created):
            if os.name == "nt":
                subprocess.run(["taskkill", "/T", "/F", "/PID", str(pid)], capture_output=True)
            else:
                try:
                    os.killpg(int(pid), signal.SIGKILL)
                except (ProcessLookupError, PermissionError, OSError):
                    try:
                        os.kill(int(pid), signal.SIGKILL)
                    except OSError:
                        pass
            return int(pid)
        return None
    finally:
        try:
            info_path.unlink(missing_ok=True)
        except OSError:
            pass


def subprocess_runner(args: list, cwd: pathlib.Path, env: dict, timeout: int, log: pathlib.Path) -> dict:
    """Runs one command; never raises for test failures. Returns rc (None on timeout or launch failure) and output.
    On timeout the whole process tree is stopped, so child processes cannot keep the run waiting."""
    start = time.perf_counter()
    try:
        proc = subprocess.Popen(args, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                start_new_session=os.name != "nt",
                                creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0)
    except (FileNotFoundError, PermissionError, OSError) as error:
        log.write_text("", encoding="utf-8")
        return {"rc": None, "output": "", "error": f"could not start: {error}", "launch_failed": True,
                "ms": round((time.perf_counter() - start) * 1000)}
    _note_child(env, proc.pid)
    try:
        try:
            out, err = proc.communicate(timeout=timeout)
            result = {"rc": proc.returncode, "error": None}
        except subprocess.TimeoutExpired:
            kill_tree(proc)
            try:
                out, err = proc.communicate(timeout=30)
            except subprocess.TimeoutExpired:
                out, err = b"", b"(output not collected: processes still held the output after the timeout)"
            result = {"rc": None, "error": f"timed out after {timeout} s (process tree stopped)"}
        except BaseException:  # Ctrl+C or a stop signal: the test runs in its own process group, so stop it before unwinding
            kill_tree(proc)
            raise
    finally:
        _clear_child(env)
    result["output"] = (out or b"").decode("utf-8", "replace") + (err or b"").decode("utf-8", "replace")
    result["ms"] = round((time.perf_counter() - start) * 1000)
    log.write_text(result["output"], encoding="utf-8", errors="replace")
    return result


def gz_mismatches(repo: pathlib.Path) -> list[str]:
    root = repo / FRONT_REL
    bad = []
    for js in sorted(root.rglob("*.js")):
        gz = js.with_suffix(".js.gz")
        if not gz.exists():
            bad.append(f"{js.relative_to(repo).as_posix()}: no .gz next to it")
        else:
            try:
                if gzip.decompress(gz.read_bytes()) != js.read_bytes():
                    bad.append(f"{js.relative_to(repo).as_posix()}: .gz differs from the .js")
            except (OSError, EOFError) as error:
                bad.append(f"{gz.relative_to(repo).as_posix()}: unreadable gzip ({error})")
    for gz in sorted(root.rglob("*.js.gz")):
        if not gz.with_suffix("").exists():
            bad.append(f"{gz.relative_to(repo).as_posix()}: no .js next to it")
    return bad


def revision_mismatches(repo: pathlib.Path) -> list[str]:
    root = repo / BACKEND_REL
    revision = re.search(r'FRONTEND_REVISION = "([^"]+)"', (root / "const.py").read_text(encoding="utf-8")).group(1)
    files = [*(root / "frontend").rglob("*.js"), *(root / "frontend").rglob("*.css")]
    return sorted({f"{p.name}: {found}" for p in files for found in re.findall(r"rev=(\d{8}-\d+)", p.read_text(encoding="utf-8")) if found != revision})


def generated_hashes(repo: pathlib.Path) -> dict:
    root = repo / BACKEND_REL
    return {p.relative_to(repo).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(root.rglob("*")) if p.is_file() and p.suffix not in (".gz", ".pyc") and "__pycache__" not in p.parts}


def judge(test: dict, run: dict) -> tuple[str, str | None, int | None]:
    count = None
    if test.get("count_regex"):
        match = re.findall(test["count_regex"], run["output"])
        count = int(match[-1]) if match else None
    if run.get("launch_failed"):
        return "BLOCKED", run["error"], count
    if run["rc"] is None:
        return "FAILED", run["error"], count
    if run["rc"] != 0:
        return "FAILED", f"exit code {run['rc']}", count
    if test["contract"] == "evidence" and test.get("evidence") and not re.search(test["evidence"], run["output"]):
        return "UNVERIFIED", "exit code 0 but the expected success output is missing", count
    return "PASSED", None, count


def excerpt(output: str, lines: int = 12) -> str:
    rows = [r for r in output.splitlines() if r.strip()]
    key = [r for r in rows if re.search(r"Error|FAIL|assert|Traceback|failed|not ok", r)]
    picked = (key[:lines] if key else rows[-lines:])
    return "\n".join(r[:300] for r in picked)


def execute(repo: pathlib.Path, registry: dict, entries: list[dict], run_dir: pathlib.Path, runner=subprocess_runner,
            progress=None, prior_build: dict | None = None) -> list[dict]:
    """Runs the selected checks in order. Prints one line when a check starts and one with its result (with the elapsed
    time and the time the rest of the run needs), and calls progress(results) after every check so the caller can keep a
    partial report. A build whose inputs and outputs are unchanged since a successful prior build (--failed) is reused."""
    ctx = {"python": python_command(repo, registry), "node": shutil.which("node") or "node", "output": str(run_dir), "repo": str(repo)}
    results, build_failed, before_build, build_reused = [], False, None, False
    total, run_started = len(entries), time.perf_counter()
    for index, test in enumerate(entries, 1):
        tid, start = test["id"], time.perf_counter()
        left = sum((e.get("measured_ms") or 15000) for e in entries[index - 1:] if e["scope"] == "local") / 1000
        print(f"[{index}/{total}] {tid} ... (about {left:.0f} s left in this run)", flush=True)
        log = run_dir / (re.sub(r"[^\w.-]", "_", tid) + ".log")
        rec = {"id": tid, "name": test["name"], "kind": test["kind"], "command": None, "exit_code": None, "duration_ms": 0,
               "status": None, "count": None, "detail": None, "log": None}

        def done():
            elapsed = time.perf_counter() - run_started
            took = " (reused)" if rec.get("reused") else f" in {rec['duration_ms'] / 1000:.1f} s"
            print(f"[{index}/{total}] {tid}: {rec['status']}{took} | elapsed {elapsed:.0f} s", flush=True)
            results.append(rec)
            if progress:
                progress(results)

        if test["scope"] == "ci-only":
            rec.update(status="PENDING_CI", detail="runs only in GitHub Actions; not executed locally")
            done()
            continue
        if test["requires_build"] and build_failed:
            rec.update(status="BLOCKED", detail="the frontend build failed, so this test did not run")
            done()
            continue
        if test["kind"] == "build":
            inputs, outputs = build_inputs_hash(repo), build_outputs_hash(repo)
            rec.update(build_inputs=inputs, build_outputs=outputs)
            if (prior_build and prior_build.get("status") == "PASSED" and prior_build.get("build_inputs") == inputs
                    and prior_build.get("build_outputs") == outputs):
                build_reused = True
                rec.update(status="PASSED", reused=True, exit_code=0,
                           detail=f"reused: the build inputs and outputs are unchanged since run {prior_build.get('run_id') or 'the previous run'}")
                done()
                continue
            before_build = generated_hashes(repo)
        if test["kind"] == "internal":
            problems = []
            if test["internal"] == "registry":
                problems = check_registry(repo, registry)
            elif test["internal"] == "gz_match":
                problems = gz_mismatches(repo)
            elif test["internal"] == "revision":
                problems = revision_mismatches(repo)
            elif test["internal"] == "generated_unchanged":
                if before_build is None and build_reused:
                    rec.update(status="PASSED", reused=True,
                               detail="reused: the build did not run and its outputs are unchanged")
                    done()
                    continue
                if before_build is None:
                    rec.update(status="NOT_EXECUTED", detail="the build did not run in this batch")
                    done()
                    continue
                after = generated_hashes(repo)
                problems = [f"{p}: changed by the build (generated files were out of date)" for p in sorted(set(before_build) | set(after))
                            if before_build.get(p) != after.get(p)]
                config = [p for p in problems if p.split(":")[0] in registry.get("generated_config", [])]
                if config:
                    # The plan skipped backend tests because this config was unchanged; a rerun of the failures alone would too.
                    problems.append("generated config changed: run --affected again, not --failed")
            log.write_text("\n".join(problems) + ("\n" if problems else "OK\n"), encoding="utf-8")
            rec.update(status="FAILED" if problems else "PASSED", detail=excerpt("\n".join(problems)) if problems else None,
                       count=len(problems), log=str(log), duration_ms=round((time.perf_counter() - start) * 1000))
            done()
            continue
        args = [expand(a, ctx) for a in test["cmd"]]
        env = dict(os.environ)
        env.update({k: expand(v, ctx) for k, v in test.get("env", {}).items()})
        if args[0] == "node" and not shutil.which("node"):
            rec.update(command=args, status="BLOCKED", detail="node is not on PATH")
            build_failed |= test["kind"] == "build"
            done()
            continue
        run = runner(args, repo / test.get("cwd", "."), env, int(test["timeout_s"]), log)
        status, detail, count = judge(test, run)
        rec.update(command=args, exit_code=run["rc"], duration_ms=run["ms"], status=status, count=count, log=str(log),
                   detail=(detail + ("\n" + excerpt(run["output"]) if status != "PASSED" and run["output"] else "")) if detail else None)
        if test["kind"] == "build":
            rec["build_outputs"] = build_outputs_hash(repo)
        if test["kind"] == "build" and status != "PASSED":
            build_failed = True
        done()
    return results


# --------------------------------------------------------------------------------------------------- reports
def summarise(plan: Plan, entries: list[dict], results: list[dict] | None, report_path: str | None, started: float, label: str) -> dict:
    counts = {s: 0 for s in STATUSES}
    for r in results or []:
        counts[r["status"]] += 1
    if results is None:
        status = "PLAN"
    elif not entries:
        status = ("NO_TESTS_NEEDED" if plan.changes else "NO_CHANGES") if plan.mode == "affected" else "NOTHING_SELECTED"
    elif counts["FAILED"] or counts["BLOCKED"]:
        status = "FAIL"
    elif counts["UNVERIFIED"] or counts["NOT_EXECUTED"]:
        status = "UNVERIFIED"
    elif counts["PENDING_CI"] and counts["PASSED"] == 0:
        status = "PENDING_CI_ONLY"
    else:
        status = "PASS"
    estimate = sum((15000 if e.get("measured_ms") is None else e["measured_ms"]) for e in entries if e["scope"] == "local")
    return {
        "STATUS": status + (" (LOCAL VALIDATION ONLY; CI-only checks pending)" if counts["PENDING_CI"] and status == "PASS" else ""),
        "MODE": plan.mode, "CHANGE_SCOPE": describe_scope(plan), "RISK": plan.risk.upper(),
        "COMPONENT_SCOPE": ", ".join(plan.components) or "none (broad selection)",
        "SELECTION_REASON": "; ".join(sorted({a["area"] for a in plan.areas})) or plan.mode,
        "FALLBACK_REASON": plan.fallback or "none",
        "BUILD_REQUIRED": "yes" if any(e["id"] == "build" for e in entries) else "no",
        "BUILD_RESULT": next((r["status"] for r in results or [] if r["id"] == "build"), "not run"),
        "TESTS_SELECTED": len(entries), "TESTS_EXECUTED": sum(1 for r in results or [] if r["status"] in ("PASSED", "FAILED", "UNVERIFIED")),
        "REUSED": sum(1 for r in results or [] if r.get("reused")),
        **{k: counts[k] for k in ("PASSED", "FAILED", "BLOCKED", "SKIPPED", "UNVERIFIED", "PENDING_CI")},
        "NOT_EXECUTED": counts["NOT_EXECUTED"],
        "TOTAL_DURATION": f"{time.perf_counter() - started:.1f} s" if results is not None else f"estimate {estimate / 1000:.0f} s (historical timings)",
        "REPORT_PATH": report_path or "none (plan only)",
    }


def describe_scope(plan: Plan) -> str:
    if not plan.changes:
        return "none" if plan.mode == "affected" else "not used (" + plan.mode + ")"
    sources = sorted({c["source"] for c in plan.changes})
    return f"{len(plan.changes)} change(s) from {', '.join(sources)}"


def print_summary(summary: dict, plan: Plan, entries: list[dict], results: list[dict] | None):
    for key, value in summary.items():
        print(f"{key}: {value}")
    if results is None:
        for e in entries:
            reasons = "; ".join(plan.reasons.get(e["id"], [])[:2])
            print(f"  - {e['id']}  [{e['kind']}{', needs build' if e['requires_build'] else ''}]  {reasons}")
        for note in plan.notes:
            print(f"  note: {note}")
    else:
        for r in results:
            if r.get("reused"):
                print(f"  REUSED: {r['id']}" + (f"\n    {r['detail']}" if r.get("detail") else ""))
            elif r["status"] not in ("PASSED",):
                print(f"  {r['status']}: {r['id']}" + (f"\n    {r['detail'].replace(chr(10), chr(10) + '    ')}" if r.get("detail") else ""))


def write_report(output: pathlib.Path, run_dir: pathlib.Path, report: dict) -> pathlib.Path:
    path = run_dir / "report.json"
    tmp = run_dir / "report.json.tmp"
    tmp.write_text(json.dumps(report, indent=1), encoding="utf-8")
    os.replace(tmp, path)  # readers (task.py result) never see half a report
    latest = output / f"latest.json.{os.getpid()}.tmp"
    latest.write_text(json.dumps({"report": str(path)}), encoding="utf-8")
    os.replace(latest, output / "latest.json")
    return path


# --------------------------------------------------------------------------------------------------- CLI
def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="validate.py", description=__doc__.split("\n\n")[0],
                                formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__.split("\n\n", 2)[2])
    m = p.add_mutually_exclusive_group(required=True)
    m.add_argument("--affected", action="store_true", help="select tests for changed files (--files, --base, --since-snapshot or the working tree)")
    m.add_argument("--backend", action="store_true", help="all Python tests")
    m.add_argument("--frontend", action="store_true", help="build checks and all JavaScript and browser tests")
    m.add_argument("--translations", action="store_true", help="language and translation checks")
    m.add_argument("--build", action="store_true", help="build pipeline checks and the build regression test")
    m.add_argument("--full", action="store_true", help="every mandatory local check")
    m.add_argument("--release", action="store_true", help="--full plus CI-only checks reported as PENDING_CI (local validation only)")
    m.add_argument("--failed", action="store_true", help="rerun tests that failed, were blocked or unverified in the latest report")
    m.add_argument("--tests", nargs="+", metavar="ID", help="run these registry ids")
    m.add_argument("--benchmark", action="store_true", help="show test counts and estimated durations per mode (no execution)")
    m.add_argument("--check-registry", action="store_true", help="check that the registry covers every test, mode and CI step")
    m.add_argument("--list", action="store_true", help="list registry ids")
    m.add_argument("--snapshot-create", metavar="NAME", help="record file hashes at task start")
    m.add_argument("--lock-status", action="store_true", help="print LOCK_STATUS AVAILABLE|ACTIVE|STALE|UNKNOWN and the owner; "
                   "exit 0 for AVAILABLE/STALE, 2 for ACTIVE/UNKNOWN; never waits")
    m.add_argument("--reclaim-stale-lock", action="store_true", help="remove the lock only when it is confirmed STALE; runs no test")
    scope = p.add_mutually_exclusive_group()
    scope.add_argument("--files", nargs="+", metavar="PATH", help="the files the task changed (with --affected)")
    scope.add_argument("--base", metavar="REF", help="git commit to compare with (with --affected)")
    scope.add_argument("--since-snapshot", metavar="NAME", help="compare with a task snapshot (with --affected)")
    p.add_argument("--plan", action="store_true", help="show the plan only; runs no build and no test")
    p.add_argument("--report", metavar="PATH", help="report to rerun from (with --failed); default: latest")
    p.add_argument("--output-dir", metavar="DIR", help="where reports, logs and snapshots go (default: outside the repository)")
    p.add_argument("--json", action="store_true", help="print the machine-readable report")
    p.add_argument("--run-id", metavar="ID", help="name of this run and of its folder under runs/ (default: time stamp and mode)")
    p.add_argument("--repo", metavar="DIR", help=argparse.SUPPRESS)
    return p


def main(argv: list[str] | None = None, runner=subprocess_runner) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if (args.files or args.base or args.since_snapshot) and not args.affected:
        parser.error("--files, --base and --since-snapshot need --affected")
    if args.report and not args.failed:
        parser.error("--report needs --failed")
    if args.plan and (args.list or args.check_registry or args.benchmark or args.snapshot_create or args.lock_status
                      or args.reclaim_stale_lock):
        parser.error("--plan only applies to modes that run tests")
    repo = pathlib.Path(args.repo).resolve() if args.repo else pathlib.Path(__file__).resolve().parents[1]
    output = pathlib.Path(args.output_dir).resolve() if args.output_dir else default_output(repo)
    started = time.perf_counter()
    lock_state = {}
    try:
        if args.lock_status or args.reclaim_stale_lock:
            return lock_command(lock_dir(repo) / LOCK_NAME, args.reclaim_stale_lock)
        registry = load_registry(repo)
        tests = by_id(registry)
        if args.list:
            for t in sorted(registry["tests"], key=lambda t: (t["order"], t["id"])):
                print(f"{t['id']:34} {t['kind']:18} {'mandatory' if t['mandatory'] else t.get('covered_by') and 'covered by ' + t['covered_by'] or 'optional'}")
            return 0
        if args.check_registry:
            problems = check_registry(repo, registry)
            print("REGISTRY: " + ("COMPLETE" if not problems else f"{len(problems)} problem(s)"))
            for problem in problems:
                print("  - " + problem)
            return 0 if not problems else 1
        if args.snapshot_create:
            made = snapshot_create(repo, registry, output, args.snapshot_create)
            print(f"SNAPSHOT: {made['files']} files recorded in {made['path']}")
            return 0
        if args.benchmark:
            print("Estimated durations from historical measurements (no test was run):")
            for label in ("backend", "frontend", "translations", "build", "full", "release"):
                plan = Plan(label)
                plan.ids |= set(mode_ids(registry, label))
                entries = finalise(registry, plan)
                local = [e for e in entries if e["scope"] == "local"]
                unmeasured = sum(1 for e in local if e.get("measured_ms") is None)
                print(f"  {label:13} {len(local):3} local checks  ~{sum(15000 if e.get('measured_ms') is None else e['measured_ms'] for e in local) / 1000:6.0f} s"
                      + (f"  ({unmeasured} unmeasured, counted as 15 s)" if unmeasured else ""))
            return 0
        if args.failed:
            plan = Plan("failed")
            latest = pathlib.Path(args.report) if args.report else None
            if latest is None:
                pointer = output / "latest.json"
                if not pointer.exists():
                    raise UsageError(f"no previous report in {output}")
                latest = pathlib.Path(json.loads(pointer.read_text(encoding="utf-8"))["report"])
            previous = json.loads(latest.read_text(encoding="utf-8"))
            wanted = [r["id"] for r in previous["results"] if r["status"] in ("FAILED", "BLOCKED", "UNVERIFIED", "NOT_EXECUTED")]
            missing = [t for t in wanted if t not in tests]
            if missing:
                raise UsageError(f"tests from the previous report no longer exist: {missing}")
            was = {r["id"]: r["status"] for r in previous["results"]}
            wanted, narrow_notes = narrow_failed(wanted, previous, repo, registry)
            plan.notes += narrow_notes
            for tid in wanted:
                where = f"was {was[tid]}" if tid in was else "the smallest entry that runs the modules that failed"
                plan.add(tid, f"{previous['summary']['STATUS']} run {latest.parent.name}: {where}")
            plan.notes.append(f"previous run: {previous['summary']['STATUS']} with {previous['summary']['TESTS_SELECTED']} tests; "
                              f"this rerun covers only {len(wanted)} of them")
            prior = {"report": str(latest), "summary": previous["summary"],
                     "not_rerun": [r["id"] for r in previous["results"] if r["id"] not in wanted]}
            # A build whose inputs and outputs are still the ones a successful build left is reused, not run again.
            prior_build = next((dict(r, run_id=previous.get("run_id")) for r in previous["results"] if r["id"] == "build"), None)
        else:
            prior, prior_build = None, None
            if args.affected:
                plan = Plan("affected")
                if args.files:
                    changes = [{"path": normalise(repo, f), "change": "named by the task", "source": "task files"} for f in args.files]
                    for c in changes:
                        if not (repo / c["path"]).exists():
                            c["change"] = "named by the task (missing on disk: treated as deleted)"
                    try:
                        outstanding = {c["path"] for c in git_changes(repo, registry, None) if c["source"] != "ignored"}
                        other = sorted(outstanding - {c["path"] for c in changes})
                        if other:
                            plan.notes.append(f"{len(other)} other outstanding change(s) in the working tree are not part of this task "
                                              "and were not validated (task-file selection is not proof that they are safe)")
                    except UsageError as error:
                        plan.notes.append(f"working tree could not be compared with git: {error}")
                elif args.since_snapshot:
                    changes = snapshot_changes(repo, registry, output, args.since_snapshot)
                else:
                    changes = git_changes(repo, registry, args.base)
                    if not args.base:
                        plan.notes.append("no task scope given: using every outstanding change in the working tree")
                select(repo, registry, changes, plan)
            else:
                label = next(k for k in ("backend", "frontend", "translations", "build", "full", "release") if getattr(args, k)) if not args.tests else "tests"
                plan = Plan(label)
                if args.tests:
                    for tid in args.tests:
                        if tid not in tests:
                            raise UsageError(f"unknown test id: {tid}")
                        plan.add(tid, "named on the command line")
                else:
                    for tid in mode_ids(registry, label):
                        plan.add(tid, f"part of --{label}")
                    plan.risk = "high" if label in ("full", "release") else "medium"
        entries = finalise(registry, plan)
        label = plan.mode
        if args.plan:
            summary = summarise(plan, entries, None, None, started, label)
            print_summary(summary, plan, entries, None)
            if args.json:
                print(json.dumps({"summary": summary, "plan": [e["id"] for e in entries], "reasons": plan.reasons, "areas": plan.areas,
                                  "changes": plan.changes, "notes": plan.notes}, indent=1))
            return 0
        run_id = args.run_id or (_dt.datetime.now().strftime("%Y%m%d-%H%M%S-%f") + "-" + label)
        if not re.fullmatch(r"[\w.-]{1,160}", run_id):
            raise UsageError("--run-id uses letters, digits, '.', '_' and '-' only")
        run_dir = output / "runs" / run_id
        if args.run_id and run_dir.exists():
            raise UsageError(f"run {run_id} already exists in {run_dir.parent}; choose a new --run-id")
        child_file = lock_dir(repo) / (LOCK_NAME + CHILD_SUFFIX)

        def persist(results_so_far):
            """Keep the report current: completed checks stay, the rest are listed NOT_EXECUTED for --failed to pick up."""
            finished = {r["id"] for r in results_so_far}
            partial = list(results_so_far) + [
                {"id": e["id"], "name": e["name"], "kind": e["kind"], "command": None, "exit_code": None, "duration_ms": 0,
                 "status": "NOT_EXECUTED", "count": None, "log": None, "detail": "the run stopped before this check"}
                for e in entries if e["id"] not in finished]
            summary = summarise(plan, entries, partial, str(run_dir / "report.json"), started, label)
            write_report(output, run_dir, {"run_id": run_id, "partial": True, "summary": summary, "results": partial,
                                           "reasons": plan.reasons, "areas": plan.areas, "changes": plan.changes,
                                           "notes": plan.notes, "previous": prior,
                                           "created": _dt.datetime.now().isoformat(timespec="seconds")})
            lock_state["report"] = str(run_dir / "report.json")

        restore = stop_signals_interrupt()
        try:
            reclaimed = acquire_lock(lock_dir(repo), run_id, sys.argv if argv is None else ["validate.py", *argv])
            if reclaimed:
                print(f"note: {reclaimed}")
            print(f"RUN_ID: {run_id}", flush=True)
            run_dir.mkdir(parents=True, exist_ok=True)
            os.environ[CHILD_ENV] = str(child_file)
            results = execute(repo, registry, entries, run_dir, runner, progress=persist, prior_build=prior_build)
            report_path = run_dir / "report.json"
            summary = summarise(plan, entries, results, str(report_path), started, label)
            report = {"run_id": run_id, "summary": summary, "results": results, "reasons": plan.reasons, "areas": plan.areas,
                      "changes": plan.changes, "notes": plan.notes, "previous": prior, "python": python_command(repo, registry),
                      "node": shutil.which("node"), "created": _dt.datetime.now().isoformat(timespec="seconds")}
            write_report(output, run_dir, report)
            print_summary(summary, plan, entries, results)
            for note in plan.notes:
                print(f"note: {note}")
            if args.json:
                print(json.dumps(report, indent=1))
        finally:  # also on Ctrl+C and the stop signals above; a hard kill skips this and leaves a STALE lock
            unguard = ignore_stop_signals()  # a second Ctrl+C or stop signal must not skip the release below
            try:
                os.environ.pop(CHILD_ENV, None)
                lock_state["released"] = release_lock(lock_dir(repo), run_id)  # a no-op when the lock is not ours
            finally:
                unguard()
                restore()
        if summary["STATUS"] == "PENDING_CI_ONLY":
            return 3
        return 0 if summary["STATUS"].startswith(("PASS ", "NO_CHANGES", "NO_TESTS_NEEDED")) or summary["STATUS"] == "PASS" else 1
    except UsageError as error:
        print(f"STATUS: BLOCKED\nREASON: {error}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        if lock_state.get("released"):
            tail = "running tests were stopped and the lock was released"
        else:
            tail = "the lock was not confirmed released: run python scripts/validate.py --lock-status"
        kept = (f"the checks that finished are in {lock_state['report']} and the rest are listed NOT_EXECUTED; "
                "continue them with --failed" if lock_state.get("report") else "no report was written for this run")
        print(f"STATUS: INTERRUPTED\nREASON: stopped by Ctrl+C or a stop signal; {tail}; {kept}", file=sys.stderr)
        return 130


def lock_command(path: pathlib.Path, reclaim: bool) -> int:
    """--lock-status and --reclaim-stale-lock: classify once, never wait; reclaim only a confirmed STALE lock."""
    state, holder, raw, reason = classify_lock(path)
    print(lock_report(path, state, holder, reason))
    if not reclaim:
        return LOCK_EXIT[state]
    if state != "STALE" or raw is None:
        print(f"RECLAIM: NOT DONE (the lock is {state}; only a STALE lock is reclaimed)")
        return LOCK_EXIT[state]
    outcome = reclaim_lock(path, raw, "manual")
    print(f"RECLAIM: {outcome.upper()}" + {"reclaimed": " (the stale lock was removed; nothing else was touched)",
                                           "gone": " (it was already removed)",
                                           "lost": " (a new run took the lock at the same moment: it is kept)"}[outcome])
    if outcome == "reclaimed":
        stopped = stop_orphan_child(path)
        if stopped:
            print(f"RECLAIM: stopped the test process the interrupted run left behind (pid {stopped})")
    return 2 if outcome == "lost" else 0


def ignore_stop_signals():
    """Ignore Ctrl+C and the stop signals while the lock is released (a few file operations); returns a function that puts
    the previous handlers back. Only possible in the main thread; elsewhere nothing changes."""
    previous = {}
    for name in ("SIGINT", "SIGTERM", "SIGBREAK"):
        sig = getattr(signal, name, None)
        if sig is None:
            continue
        try:
            previous[sig] = signal.signal(sig, signal.SIG_IGN)
        except (ValueError, OSError):
            pass

    def restore():
        for sig, handler in previous.items():
            try:
                signal.signal(sig, handler)
            except (ValueError, OSError, TypeError):
                pass
    return restore


def stop_signals_interrupt():
    """While a run holds the lock, SIGTERM and SIGBREAK (Ctrl+Break on Windows) raise KeyboardInterrupt like Ctrl+C does,
    so the run's finally stops the tests and releases the lock. Returns a function restoring the previous handlers.
    Only possible in the main thread; elsewhere nothing changes."""
    previous = {}

    def interrupt(signum, _frame):
        raise KeyboardInterrupt(f"signal {signum}")
    for name in ("SIGTERM", "SIGBREAK"):
        sig = getattr(signal, name, None)
        if sig is None:
            continue
        try:
            previous[sig] = signal.signal(sig, interrupt)
        except (ValueError, OSError):  # not the main thread, or not supported here
            pass

    def restore():
        for sig, handler in previous.items():
            try:
                signal.signal(sig, handler)
            except (ValueError, OSError, TypeError):
                pass
    return restore


def mode_ids(registry: dict, label: str) -> list[str]:
    groups = registry.get("groups", {})
    if label == "backend":
        return list(groups.get("python_all", []))
    if label == "frontend":
        return list(groups.get("frontend_all", []))
    if label == "translations":
        return list(groups.get("translations", []))
    if label == "build":
        return list(groups.get("build_pipeline", [])) + list(groups.get("build_tooling", []))
    if label == "full":
        return full_ids(registry)
    if label == "release":
        return full_ids(registry) + ci_only_ids(registry)
    raise UsageError(f"unknown mode {label}")


if __name__ == "__main__":
    sys.exit(main())

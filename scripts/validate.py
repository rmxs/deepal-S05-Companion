#!/usr/bin/env python3
"""Deepal Companion validation runner: picks and runs the tests a change needs, or a whole suite.

The test list lives in scripts/test-registry.json. Dependencies are read from the source on every run (Python imports,
the browser harness routes in tests/test_browser.cjs, and which test files name which frontend files). Each run executes
its tests again unless an earlier pass is still valid (result reuse, see below); only a retry (--failed) is narrowed: it reruns just the failed checks, a failed browser group narrows to
the test modules that actually failed, and a build whose inputs and outputs are still the ones a successful build left is
reused instead of run again. After the build, checks run at the same time (--jobs, --one-at-a-time). Reports and task snapshots are written outside the repository
(see --output-dir). Python 3.12, standard library only.

Examples
  python scripts/validate.py --plan --affected                    plan for all outstanding changes (working tree vs HEAD)
  python scripts/validate.py --affected --files PATH [PATH ...]    validate only the files this task changed
  python scripts/validate.py --snapshot-create TASK                record the tree at task start
  python scripts/validate.py --affected --since-snapshot TASK      validate what changed since that snapshot
  python scripts/validate.py --affected --base REF                 validate everything changed since REF
  python scripts/validate.py --full | --release                    whole local suite (release adds CI-only checks as PENDING_CI)
  python scripts/validate.py --fast|--focused|--integration --files PATH [PATH ...]   validation levels 1-3 (--release is level 4)
  python scripts/validate.py --status                              the latest report in a few lines (newly run, reused, failed)
  python scripts/validate.py --failed                              rerun only what failed in the latest report (smallest entries)
  python scripts/validate.py --tests ID [ID ...]                   run named registry ids

Every run that builds or tests holds validate.lock in the working tree's default output folder (whatever --output-dir says): a second run exits 2 (STATUS: BLOCKED) while a live run holds
it; a lock left by a dead process is reclaimed. Each run prints RUN_ID and writes runs/<run_id>/report.json (--run-id names it),
and rewrites that report after every check, so a timeout, a stop signal or a hard kill keeps the checks that finished (the rest
are listed NOT_EXECUTED and --failed picks them up).
Every development run has a time budget (60, 120 or 180 s, by what changed). --fast and --focused run what fits and list the
rest as PENDING (STATUS: PARTIAL, exit 4), never as passed. A broad mode (--affected, --integration, --backend, --frontend,
--full, --release), a whole suite, or anything over the budget starts only with --authorize CODE: the refusal and --plan print the
code, which is good for that operation on that tree and for one run. The code proves a deliberate start, not that the owner agreed.
--focused without a scope takes what changed since the last such run (snapshot "iteration"); --affected keeps the cumulative scope.
The quick checks (registry, generated files, revision) and the build run first; when one of them fails, nothing else starts.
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
import functools
import gzip
import hashlib
import json
import os
import pathlib
import queue
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
import zlib

REGISTRY_REL = "scripts/test-registry.json"
FRONT_REL = "custom_components/deepal_companion/frontend"
BACKEND_REL = "custom_components/deepal_companion"
KINDS = {"internal", "python_suite", "python_module", "node", "browser_standalone", "browser_harness", "browser_mode", "build", "ci_only"}
STATUSES = ("PASSED", "FAILED", "BLOCKED", "SKIPPED", "NOT_EXECUTED", "UNVERIFIED", "PENDING_CI", "PENDING")  # PENDING: selected, left out by the time budget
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
    ref = re.compile(r"(?:require\(['\"]\./|runModule\(page,\s*['\"]|runStandalone\(['\"]|runOnOwnPage\(['\"])([\w.-]+\.cjs)")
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
VACUOUS_RX = re.compile(r"\.length\s*>=\s*0(?![.\d])|\|\|\s*true\s*[,)]")


def coverage_claims(repo: pathlib.Path, registry: dict, routes: dict) -> list[str]:
    """A check that is left out because another one runs its file must really be run by that other one."""
    known, problems = by_id(registry), []
    for t in registry["tests"]:
        cover = known.get(t.get("covered_by") or "")
        if not cover or t.get("kind") in ("browser_mode", "python_module", "python_suite"):
            continue
        for arg in t.get("cmd") or []:
            if not arg.startswith("tests/") or arg in (cover.get("cmd") or []):
                continue
            if any(a.startswith("scripts/") and arg in _file_text(repo / a, "replace") for a in cover.get("cmd") or []):
                continue  # the covering script starts it itself (scripts/build.cjs)
            where = routes.get(arg.split("/")[-1], set())
            wanted = "DEFAULT" if cover["kind"] == "browser_harness" else cover.get("mode")
            if wanted not in where:
                problems.append(f"{t['id']} says {cover['id']} runs it, but that run never starts {arg}")
    return problems


def python_class_problems(path: pathlib.Path) -> list[str]:
    """Two test classes with one name (the second hides the first) and a class that inherits, and so repeats, tests."""
    try:
        tree = ast.parse(_file_text(path, "replace"))
    except SyntaxError as error:
        return [f"tests/{path.name}: cannot be parsed ({error.msg})"]
    classes, problems = [n for n in tree.body if isinstance(n, ast.ClassDef)], []
    names = collections.Counter(c.name for c in classes)
    problems += [f"tests/{path.name}: class {n} is defined {count} times, so only the last one runs" for n, count in names.items() if count > 1]
    own = {c.name for c in classes if any(isinstance(x, (ast.FunctionDef, ast.AsyncFunctionDef)) and x.name.startswith("test") for x in c.body)}
    imported = {a.asname or a.name for n in tree.body if isinstance(n, ast.ImportFrom) and (n.module or "").startswith("test_") for a in n.names}
    for c in classes:
        for base in c.bases:
            if isinstance(base, ast.Name) and (base.id in own or base.id in imported):
                problems.append(f"tests/{path.name}: class {c.name} inherits the tests of {base.id} and runs them again; move the shared setup to a class without tests")
    return problems


def vacuous_conditions(path: pathlib.Path) -> list[str]:
    """Conditions that can never be false, such as `x.length >= 0` or `|| true`."""
    return [f"tests/{path.name}:{n}: this condition can never fail: {m.group(0).strip()}"
            for n, line in enumerate(_file_text(path, "replace").splitlines(), 1) for m in VACUOUS_RX.finditer(line)]


def unmapped_files(repo: pathlib.Path, registry: dict) -> list[str]:
    """Files of tests/ and scripts/ that no area rule names: a change to one would select every check."""
    areas = [re.compile(a["pattern"]) for a in registry.get("areas", [])]
    files = [p for p in (repo / "tests").rglob("*") if p.is_file()] + [p for p in (repo / "scripts").glob("*") if p.is_file()]
    return sorted(rel for rel in (p.relative_to(repo).as_posix() for p in files) if not any(rx.search(rel) for rx in areas))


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
    problems += coverage_claims(repo, registry, routes)
    for path in sorted((repo / "tests").glob("test_*.py")):
        problems += python_class_problems(path)
    for path in sorted((repo / "tests").glob("*.cjs")):
        problems += vacuous_conditions(path)
    problems += [f"no area rule names {rel}: say in \"areas\" which checks a change to it needs" for rel in unmapped_files(repo, registry)]
    shared = set(registry.get("groups", {}).get("frontend_all", []))
    for t in tests:
        if shared and t.get("mandatory") and t.get("scope") == "local" and t.get("kind") in ("node", "browser_harness", "browser_mode", "browser_standalone") \
                and t["id"] not in shared | {i for g in ("build_tooling", "test_harness") for i in registry["groups"].get(g, [])}:
            problems.append(f"{t['id']} is mandatory but not in the group frontend_all, so a shared frontend change would not run it")
    problems += component_problems(repo, registry)
    problems += part_problems(repo, registry)
    # CI workflow and package.json.
    problems += check_ci(repo, registry)
    pkg = json.loads(read(repo, "package.json")).get("scripts", {})
    registered_npm = {t["npm_script"] for t in tests if t.get("npm_script")}
    for script in sorted(pkg):
        if (script.startswith("test:") or script == "build") and script not in registered_npm:
            problems.append(f"package.json script not in registry: {script}")
    return problems


def part_problems(repo: pathlib.Path, registry: dict) -> list[str]:
    """The parts a long check is cut into must be exactly the parts its test file knows: a part nobody runs is a test lost."""
    problems = []
    for test in registry.get("tests", []):
        parts = test.get("parts")
        if not parts:
            continue
        tid, known = test["id"], None
        if bool(parts.get("env")) == bool(parts.get("flag")):
            problems.append(f"{tid}: parts need either env or flag")
        elif parts.get("env") == "BROWSER_PART":
            found = re.search(r"const PARTS=\[([^\]]*)\]", read(repo, registry["harness"]))
            known = re.findall(r'"([\w-]+)"', found[1]) if found else []
        elif parts.get("env") == "CC_PART":
            found = re.search(r"const LATE = \{\n(.*?)\n  \};", read(repo, "tests/test_control_center.cjs"), re.S)
            known = ["main", *re.findall(r"^    (\w+): \[", found[1], re.M)] if found else []
        elif parts.get("flag") == "--part":
            groups = registry.get("python_parts", {})
            skipped = set(registry.get("python_tooling_tests", [])) if "--skip-tooling" in parts.get("cmd", test["cmd"]) else set()
            known = [name for name, modules in groups.items() if set(modules) - skipped] + ["rest"]
        if known is None or sorted(known) != sorted(parts.get("each", {})):
            problems.append(f"{tid}: the parts in the registry {sorted(parts.get('each', {}))} are not the ones its test file has {sorted(known or [])}")
    listed = [module for group in registry.get("python_parts", {}).values() for module in group]
    problems += [f"python_parts names {m} twice" for m in sorted({m for m in listed if listed.count(m) > 1})]
    problems += [f"python_parts names {m}, which has no test file" for m in sorted(set(listed)) if not (repo / "tests" / (m + ".py")).exists()]
    return problems


CI_PARTS = re.compile(r"for part in \$\{\{ matrix\.parts \}\}; do (\w+)=\$part npm run test:browser \|\| exit 1; done")


def ci_part_problems(text: str, registry: dict) -> tuple[set, list[str]]:
    """The checks GitHub runs in parts: (ids, problems). The job's matrix must name every part of the check exactly once."""
    ids, problems = set(), []
    for job in re.split(r"(?m)^  (?=[\w-]+:\s*$)", text):
        loop = CI_PARTS.search(job)
        if not loop:
            continue
        row = re.search(r"(?m)^\s+parts: \[([^\]]*)\]\s*$", job)
        given = [part for group in (row[1].split(",") if row else []) for part in group.split()]
        tests = [t for t in registry["tests"] if (t.get("parts") or {}).get("env") == loop[1] and all(f"{k}: '{v}'" in job for k, v in t["env"].items())]
        if not tests:
            problems.append(f"CI runs parts of {loop[1]}, which no registry entry has")
        for test in tests:
            ids.add(test["id"])
            if sorted(given) != sorted(test["parts"]["each"]):
                problems.append(f"CI runs the parts {sorted(given)} of {test['id']}, the registry has {sorted(test['parts']['each'])}")
    return ids, problems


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
    ci_ids, problems = ci_part_problems(text, registry)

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
            if any(rx.search(cmd) for rx in setup) or CI_PARTS.fullmatch(cmd):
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


REVISION_STAMP = re.compile(rb"rev=\d{8}-\d+")


def neutral_hashes(repo: pathlib.Path, paths) -> dict:
    """Frontend file -> hash of its content without the FRONTEND_REVISION stamp (a .gz by its unpacked content)."""
    out = {}
    for rel in paths:
        if rel.startswith(FRONT_REL) and rel.endswith((".js", ".css", ".js.gz")):
            try:
                data = (repo / rel).read_bytes()
                out[rel] = hashlib.sha256(REVISION_STAMP.sub(b"rev=", gzip.decompress(data) if rel.endswith(".gz") else data)).hexdigest()
            except (OSError, EOFError, zlib.error):
                pass
    return out


def only_stamped(repo: pathlib.Path, neutral: dict, changes: list[dict], current: dict) -> set:
    """The changed frontend files that differ only in their revision stamp. No baseline, or a file that is no longer the
    one that was scanned, means a real change."""
    known = [c["path"] for c in changes if c["change"] == "modified" and c["path"] in neutral]
    now = neutral_hashes(repo, known)
    return {p for p in known if now.get(p) == neutral[p] and _file_sha256(str(repo / p), verify=True) == current.get(p)}


def snapshot_create(repo: pathlib.Path, registry: dict, output: pathlib.Path, name: str) -> dict:
    path = snapshot_path(output, name)
    files = scanned_files(repo, registry, verify=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    data = {"created": _dt.datetime.now().isoformat(timespec="seconds"), "repo": str(repo), "files": files, "neutral": neutral_hashes(repo, files)}
    # Baseline text of the few files that may get a reduced VISUAL selection: without it no change is ever called visual.
    texts = {}
    comp_files = [r for c in (registry.get("components") or {}).values() if isinstance(c, dict)
                  for r in (c.get("sources") or []) + (c.get("generated") or [])]
    for rel in list((registry.get("visual_classification") or {}).get("files", {})) + comp_files + [CONST_REL]:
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
    stamped = only_stamped(repo, snap.get("neutral") or {}, changes, new)
    for change in changes:
        if change["path"] in stamped:
            change["revision_only"] = True
        visual = visual_change(repo, registry, snap, old, new, change)
        if visual:
            change["classification"] = visual
        base_const = (snap.get("texts") or {}).get(CONST_REL)
        if change["path"] == CONST_REL and change["change"] == "modified" and base_const is not None \
                and hashlib.sha256(base_const.encode("utf-8")).hexdigest() == old.get(CONST_REL) and constants_id(base_const) == current_constants(repo):
            change["classification"], change["revision_only"] = "REVISION_ONLY", True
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
        self.level = None          # "focused" selects the smallest sufficient checks; None keeps the --affected rules
        self.escalations = []      # why a focused selection grew into a broad one (each needs an explicit --escalate reason)
        self.escalated_by = None   # the owner's reason, when one was given
        self.registry_changed = False
        self.near = set()          # focused: checks that belong to the changed files themselves (they run before the rest)
        self.known_failures = set()
        self.iteration = None      # paths changed since the iteration baseline, when there is one
        self.constants_validated = False  # every check already passed with the present const.py, apart from its revision line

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


@functools.lru_cache(maxsize=None)
def mentions(name: str, rx: re.Pattern, text: str) -> bool:
    """rx.search(text) for a pattern that contains `name` literally. The plain search first and the cache keep the answer the
    same and take the repeated reading of every test file out of a selection with many changed files."""
    return name in text and rx.search(text) is not None


def naming_test_ids(rel: str, registry: dict, routes: dict, texts: dict) -> list[str]:
    """Test ids of every test file that names this helper or data file, directly or through another helper."""
    ids, seen, stack = [], {rel}, [rel]
    while stack:
        name = stack.pop().split("/")[-1].removesuffix(".py")
        rx = re.compile(r"(?<![\w-])" + re.escape(name) + r"(?![\w-])")  # Python imports drop the ending
        for test_rel, text in texts.items():
            if test_rel in seen or not mentions(name, rx, text):
                continue
            seen.add(test_rel)
            found = resolve_test_file(test_rel, registry, routes)
            ids += found
            if not found or not test_rel.split("/")[-1].startswith("test_"):
                stack.append(test_rel)
    return sorted(set(ids))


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


CONST_REL = "custom_components/deepal_companion/const.py"


def constants_id(text: str) -> str:
    """Fingerprint of const.py without its FRONTEND_REVISION line."""
    return hashlib.sha256("\n".join(l for l in text.splitlines() if not l.startswith("FRONTEND_REVISION = ")).encode("utf-8")).hexdigest()[:16]


def current_constants(repo: pathlib.Path) -> str | None:
    try:
        return constants_id((repo / CONST_REL).read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError):
        return None


def constants_validated(repo: pathlib.Path, registry: dict, ledger: dict) -> bool:
    """True when every check a constants change selects has already passed with these same constants (all but the revision)."""
    now, passed = current_constants(repo), ledger.get("passed", {})
    if not now:
        return False
    kinds, suite = {t["id"]: t["kind"] for t in registry["tests"]}, registry.get("affected_python_suite", "py_unittest")
    same = lambda tid: (passed.get(tid) or {}).get("const") == now
    return all(same(tid) or (tid == "py_unittest" and same(suite)) for tid in full_ids(registry) if kinds[tid] not in NEVER_REUSED)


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


GENERATED_BUNDLE = re.compile(re.escape(FRONT_REL) + r"/(companion-card|energy/energy|companion-notifications-design|companion-cost-design)\.js$")


def iteration_inputs(changes: list[dict], plan: Plan) -> list[dict]:
    """Focused: the changes that can select tests. Left out, because the build checks of the same run cover them: files whose
    only change is the revision stamp, a .gz beside its changed .js, and a bundle whose source is in the change list."""
    paths, kept, left = {c["path"] for c in changes}, [], []
    from_source = any(p.startswith("source/") for p in paths)
    for change in changes:
        rel = change["path"]
        derived = rel.endswith(".js.gz") and rel[:-3] in paths or from_source and GENERATED_BUNDLE.search(rel.removesuffix(".gz"))
        (left if change["change"] != "deleted" and (change.get("revision_only") or derived) else kept).append(change)
    if left:
        plan.build_required = True
        plan.near.add("test_asset_revision")
        plan.add("test_asset_revision", "generated or restamped frontend files: the served revision")
        plan.areas += [{"path": c["path"], "area": "frontend_revision" if c.get("revision_only") else "generated_from_source", "risk": "low"} for c in left]
        plan.notes.append(f"{len(left)} generated or only restamped file(s) are checked by the build pipeline and select no other test")
    return kept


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
    focus = registry.get("focus_groups", {})              # file -> the checks that cover it when the run is focused
    harness = set(registry.get("shared_harness", []))     # test helpers every browser mode loads: only a direct name counts
    high_backend = registry.get("high_risk_backend", [])
    # The whole-suite escalation of --affected: py_backend leaves out the local tooling tests (python_tooling_tests), which
    # their own files select. --full, --release and --backend keep py_unittest; so does "every check" of an affected run
    # when a development tool or a dependency changed (python_tooling_areas).
    suite = registry.get("affected_python_suite", "py_unittest")
    tool_areas = set(registry.get("python_tooling_areas", []))
    tools_changed = any(a["area"] in tool_areas for c in changes for a in [next((a for rx, a in areas if rx.search(c["path"])), {"area": ""})]
                        if c.get("source") != "ignored")

    def every_check() -> list[str]:
        """Every mandatory check. The Python tests of the development tools are left out when no tool or dependency changed."""
        keep = plan.mode != "affected" or tools_changed
        return [suite if tid == "py_unittest" and not keep else tid for tid in full_ids(registry)]

    plan.changes = changes
    if plan.level == "focused":
        changes = iteration_inputs(changes, plan)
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
                    plan.near.add(tid)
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
        # Focused: the tests that load the changed module itself; the tests of the modules that merely import it (the runtime,
        # the integration set-up) belong to the integration level. A module no test loads directly falls back to its importers.
        direct_chosen = [n for n, mods in loads.items() if module in mods] or [n for n, mods in loads.items() if mods & affected]
        if plan.level == "focused" and (module in high_backend or shared) and not unreadable and direct_chosen:
            # Focused is targeted: the Python tests that load this module (directly or through the modules that import it).
            # The whole suite is the integration level; the safety of a high-risk module is kept by naming its own tests.
            record["targeted"] = sorted(direct_chosen)
            for n in direct_chosen:
                plan.near.add("py:" + n)
                plan.add("py:" + n, f"{rel}: focused, the Python test that loads {sorted(loads[n] & ({module} if module in loads[n] else affected))} (high-risk or shared module {module}, imported directly by {len(direct)}; the whole suite is --integration)")
            return "high"
        if module in high_backend or shared or unreadable:
            why = (f"high-risk or shared backend module {module} (imported directly by {len(direct)})" if module in high_backend or shared
                   else "backend files that could not be parsed: " + ", ".join(sorted(unreadable)))
            record["escalated"] = why
            plan.escalations.append(f"{rel}: {why}")
            plan.add(suite, f"{rel}: {why}")
            return "high"
        chosen = [n for n, mods in loads.items() if mods & affected]
        unknown = [n for n, mods in loads.items() if not mods and not any(f in texts.get("tests/" + n + ".py", "") for f in (".js", ".json"))]
        if not chosen:
            record["escalated"] = f"no Python test loads {module}"
            plan.escalations.append(f"no Python test loads {module}")
            plan.add(suite, f"no Python test loads {module}; running all Python tests")
            return "high"
        for n in chosen:
            plan.near.add("py:" + n)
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
            plan.escalations.append(f"{why}: no backend module names it")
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
            plan.escalations.append(f"{rel} is not mapped to any test area")
            plan.raise_risk("high")
            plan.areas.append({"path": rel, "area": "unknown", "risk": "high"})
            for tid in every_check():
                plan.add(tid, f"fallback: {rel} is not mapped to any test area")
            continue
        risk = area["risk"]
        record = {"path": rel, "area": area["area"], "risk": risk}
        if plan.level == "focused" and rel == REGISTRY_REL:
            # A registry edit selects its own consistency check; every check whose own entry changed is rerun through its
            # definition hash (main()), not the validation tooling tests. Tooling files themselves still select those.
            plan.add("registry_check", "the registry changed: its own consistency check; checks whose entry changed run by definition")
            plan.registry_changed = True
            plan.areas.append({"path": rel, "area": "registry_entries", "risk": "medium"})
            plan.raise_risk("medium")
            continue
        if rel in registry.get("shared_frontend", []):
            risk = "high"
            if plan.level != "focused":  # focused runs the checks nearest to the file; the rest of the group stays PENDING
                plan.escalations.append(f"{rel} is shared frontend infrastructure")
            record["escalated"] = "shared frontend file"
            for tid in groups.get("frontend_all", []):
                plan.add(tid, f"{rel} is shared frontend infrastructure")
        directives = area["select"]
        if area["area"] == "version_and_constants" and (revision_only_change(repo, rel) or rel == CONST_REL and change.get("change") != "deleted" and (
                change.get("classification") == "REVISION_ONLY" or plan.constants_validated)):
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
                plan.escalations.append(f"{rel} ({area['area']}) affects every check")
                for tid in every_check():
                    plan.add(tid, f"{rel} ({area['area']}) affects every check")
            elif directive == "ci_only":
                for tid in ci_only_ids(registry):
                    plan.add(tid, f"{rel} is checked by CI ({area['area']})")
            elif directive.startswith("group:"):
                for tid in groups.get(directive[6:], []):
                    if directive != "group:frontend_all":
                        plan.near.add(tid)
                    plan.add(tid, f"{rel} ({area['area']}) -> group {directive[6:]}")
            elif directive in tests:
                if plan.level == "focused" and rel in focus and tests[directive]["kind"] == "browser_harness":
                    plan.notes.append(f"{rel}: focused, {directive} not run; its declared checks are {', '.join(focus[rel])}")
                    continue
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
                    if plan.iteration is not None:  # an older uncommitted config change is cumulative scope, not this iteration
                        moved = [p for p in moved if p in plan.iteration]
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
                if not ids and (repo / rel).exists():
                    ids = [i for i in naming_test_ids(rel, registry, routes, texts) if i in tests]  # a helper: the tests that load it
                if not ids:
                    risk = "high"
                    record["escalated"] = "test file with no known route"
                    ids = every_check()
                for tid in ids:
                    if "escalated" not in record:
                        plan.near.add(tid)
                    plan.add(tid, f"{rel} is part of this test")
            elif directive == "naming_tests":
                # A data file of the tests: the tests that name it. One that no test names keeps the broad fallback.
                ids = [i for i in naming_test_ids(rel, registry, routes, texts) if i in tests]
                if not ids:
                    risk = "high"
                    record["escalated"] = "no test names this file"
                    plan.escalations.append(f"{rel}: no test names it")
                    ids = every_check()
                for tid in ids:
                    plan.add(tid, f"{rel} is read by this test")
            elif directive == "referencing_tests":
                names = {rel.split("/")[-1].removesuffix(".gz")}
                if rel.startswith("source/"):
                    names |= {"companion-card.js", "energy.js"}
                    if rel.endswith("cost-design.html"):
                        names = {"cost-design.js"}
                # Frontend files that import the changed file (statically or with import()) count as changed too.
                targets = {rel.removesuffix(".gz")} if rel.startswith(FRONT_REL) else {FRONT_REL + "/" + ("energy/" if n == "energy.js" else "") + n for n in names}
                for target in list(targets):
                    for importer in fe_importers.get(target, ()):
                        names.add(importer.split("/")[-1])
                record["names"] = sorted(names)
                patterns = {n: name_pattern(n) for n in names}
                own = {n: name_pattern(n) for n in {rel.split("/")[-1].removesuffix(".gz")}}
                parents = ({tests[g].get("covered_by") for g in focus.get(rel, []) if g in tests} | {"browser_default"}) if plan.level == "focused" and rel in focus else set()
                for test_rel, text in texts.items():
                    # a helper every browser mode loads (the harness) counts only when it names the changed file itself
                    hits = sorted(n for n, rx in (own if plan.level == "focused" and test_rel in harness else patterns).items() if mentions(n, rx, text))
                    if hits:
                        # a helper has no command of its own: the tests that load it
                        for tid in resolve_test_file(test_rel, registry, routes) or naming_test_ids(test_rel, registry, routes, texts):
                            if tid in parents:
                                continue  # covered by this file's declared focus groups
                            if any(mentions(n, rx, text) for n, rx in own.items()):
                                plan.near.add(tid)
                            plan.add(tid, f"{test_rel} names {hits[:4]}")
            else:
                raise ValueError(f"unknown selection directive {directive} in area {area['area']}")
        if plan.level == "focused" and rel in focus:
            for gid in focus[rel]:
                if gid in tests:
                    plan.near.add(gid)
                    plan.add(gid, f"{rel}: its declared focused check")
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
        # A browser module that tags its failures with a functional group ([cc-group:name]) retries just that group.
        if tid in tests and tests[tid]["kind"] == "browser_mode":
            try:
                text = pathlib.Path((results.get(tid) or {}).get("log") or "").read_text(encoding="utf-8", errors="replace")
            except OSError:
                text = ""
            groups = sorted(set(re.findall(r"\[cc-group:([\w-]+)\]", text)))
            picks = [f"browser_CONTROL_CENTER_GROUP_{g}" for g in groups]
            if picks and all(p in tests for p in picks):
                out.extend(picks)
                notes.append(f"{tid}: retrying only its failed group(s) {', '.join(groups)}")
                continue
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


def reclaim_lock(path: pathlib.Path, raw: str, tag: str, stopped: list | None = None) -> str:
    """Remove a lock judged stale from the text (and file identity) `raw` came from, race-safely. Only one reclaimer at a time
    (the guard); under it the lock is read again and deleted only if it is still the judged file, so a lock another run created
    after the judgement is never touched and the lock name is never free while a live lock exists (an earlier design moved the
    file aside and put it back, which let a third run take the name and two runs held the lock). A stale lock's creator is gone,
    so nothing else can change it meanwhile. Returns reclaimed | gone (already removed) | lost (a new holder took it, another
    reclaimer is active, or it is in use). The test process the dead run left behind is stopped (its pid is added to `stopped`)
    before the lock name is free: afterwards the child record could already name the next run's live test process. Touches
    nothing but the lock file, that child record and the empty guard file."""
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
        orphan = stop_orphan_child(path)
        if orphan and stopped is not None:
            stopped.append(orphan)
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
            stopped = []
            outcome = reclaim_lock(path, raw, run_id, stopped)
            if outcome == "lost":
                raise UsageError(f"another validation run took the lock {path} at the same moment; read its result "
                                 "(python scripts/validate.py --lock-status)")
            if outcome == "reclaimed":
                note = (f"reclaimed a stale validation lock from run_id {holder.get('run_id', 'unknown')} ({reason})"
                        + (f" and stopped the test process that run left behind (pid {stopped[0]})" if stopped else ""))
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
        try:  # before the lock: once the name is free this record may already belong to the next run
            path.with_name(path.name + CHILD_SUFFIX).unlink(missing_ok=True)
        except OSError:
            pass
        path.unlink(missing_ok=True)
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
    """Stop the test processes an interrupted run left behind (one record for the checks in order, one for each check that
    ran at the same time). Returns the first pid that was stopped."""
    records = [lock_path.with_name(lock_path.name + CHILD_SUFFIX), *sorted(lock_path.parent.glob(lock_path.name + ".*" + CHILD_SUFFIX))]
    stopped = [_stop_recorded(path) for path in records]
    return next((pid for pid in stopped if pid), None)


def _stop_recorded(info_path: pathlib.Path) -> int | None:
    """Only a process whose recorded pid AND creation time still match is stopped, so a recycled pid is never touched;
    nothing else is ever signalled."""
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


_RUNNING: set = set()  # the test processes of this run that are alive now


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
    _RUNNING.add(proc)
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
        _RUNNING.discard(proc)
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


# ------------------------------------------------------------------------------------------- result reuse (ledger)
# A check that PASSED is remembered with the content hash of every scanned file at that moment. A later run reuses it
# only when the existing change selection (the same dependency knowledge --affected uses: Python imports, harness
# routes, which tests name which frontend files) says that none of the files changed since then affects the check, and
# the check's own definition and the tool versions are unchanged. Anything uncertain (a fallback selection, a missing
# snapshot, a changed definition, a tree that moved while the run was going) runs the check again. Release and full
# runs never read the ledger. A failed, blocked or unverified result is never stored and removes an older entry.
LEDGER_NAME = "ledger.json"
NEVER_REUSED = {"internal", "build", "ci_only"}
NO_REUSE_MODES = {"full", "release"}
_ENV_CACHE: dict = {}


def definition_hash(test: dict) -> str:
    stable = {k: v for k, v in test.items() if k != "measured_ms"}
    return hashlib.sha256(json.dumps(stable, sort_keys=True).encode()).hexdigest()[:16]


def environment_key(repo: pathlib.Path, registry: dict) -> str:
    """Python and Node versions and the platform: a different toolchain is a different experiment."""
    if "key" not in _ENV_CACHE:
        node = shutil.which("node")
        try:
            version = subprocess.run([node, "--version"], capture_output=True, text=True, timeout=20).stdout.strip() if node else "none"
        except (OSError, subprocess.SubprocessError):
            version = "unknown"
        _ENV_CACHE["key"] = f"py{sys.version.split()[0]}|node{version}|{sys.platform}"
    return _ENV_CACHE["key"]


def files_id(files: dict) -> str:
    return hashlib.sha256(json.dumps(sorted(files.items())).encode()).hexdigest()[:20]


def git_ignored(repo: pathlib.Path, paths: list) -> set:
    """Which of these paths git ignores (empty when git cannot say)."""
    if not paths:
        return set()
    try:
        done = subprocess.run(["git", "check-ignore", "--no-index", "-z", "--stdin"], cwd=repo, input="\0".join(paths) + "\0",
                              capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.SubprocessError):
        return set()
    return {p for p in done.stdout.split("\0") if p}


def without_outputs(files: dict, ledger: dict) -> dict:
    """The tree minus the files that tests themselves rewrite (git-ignored files seen changing during a run)."""
    outputs = set(ledger.get("outputs") or ())
    return {p: h for p, h in files.items() if p not in outputs} if outputs else dict(files)


def load_ledger(output: pathlib.Path) -> dict:
    try:
        data = json.loads((output / LEDGER_NAME).read_text(encoding="utf-8"))
        if data.get("version") == 1 and isinstance(data.get("passed"), dict) and isinstance(data.get("snapshots"), dict):
            return data
    except (OSError, ValueError):
        pass
    return {"version": 1, "snapshots": {}, "passed": {}, "outputs": []}


def save_ledger(output: pathlib.Path, ledger: dict):
    used = {r["snap"] for r in ledger["passed"].values()}
    for part in ("snapshots", "neutral"):
        ledger[part] = {k: v for k, v in (ledger.get(part) or {}).items() if k in used}
    output.mkdir(parents=True, exist_ok=True)
    tmp = output / f"{LEDGER_NAME}.{os.getpid()}.tmp"
    tmp.write_text(json.dumps(ledger), encoding="utf-8")
    os.replace(tmp, output / LEDGER_NAME)


def reusable_results(repo: pathlib.Path, registry: dict, entries: list[dict], ledger: dict, current: dict) -> tuple[dict, dict]:
    """(reusable, why_not): ledger records of the entries whose earlier PASS still holds, and a reason for every other
    entry that had one. `current` is the verified hash of every scanned file now."""
    env, reusable, why = environment_key(repo, registry), {}, {}
    suite, groups = registry.get("affected_python_suite"), {}
    for test in entries:
        if test["kind"] in NEVER_REUSED or test["scope"] != "local":
            continue
        rec = ledger["passed"].get(test["id"])
        if not rec:
            why[test["id"]] = "no earlier pass recorded"
        elif rec.get("def") != definition_hash(test):
            why[test["id"]] = "the check's definition changed"
        elif rec.get("env") != env:
            why[test["id"]] = "the toolchain changed"
        elif rec["snap"] not in ledger["snapshots"]:
            why[test["id"]] = "its file snapshot is gone"
        else:
            groups.setdefault(rec["snap"], []).append((test, rec))
    current = without_outputs(current, ledger)
    for snap_id, members in groups.items():
        changes = _snapshot_changes(without_outputs(ledger["snapshots"][snap_id], ledger), current)
        affected, reason, alone = set(), None, set()
        stamped = only_stamped(repo, (ledger.get("neutral") or {}).get(snap_id) or {}, changes, current)
        if stamped:  # a new revision number in the served addresses changes nothing else in these files
            changes = [c for c in changes if c["path"] not in stamped]
            affected.add("test_asset_revision")
        if changes:
            plan = Plan("affected")
            constants = current_constants(repo)
            plan.constants_validated = constants is not None and all(rec.get("const") == constants for _, rec in members)
            try:
                select(repo, registry, changes, plan)
            except Exception as error:  # an unclear selection is never evidence
                reason = f"the dependency check could not run ({error})"
            else:
                if plan.fallback:
                    reason = f"the change selection fell back to a broad run ({plan.fallback})"
                affected |= set(plan.ids)
                python = {a for a in affected if tests_kind(registry, a) in ("python_module", "python_suite")}
                if all(c["path"].startswith(("source/", FRONT_REL)) for c in changes) and all(a.startswith("py:") for a in python):
                    alone = python  # frontend files only: the Python tests that read them can run on their own
        # A registry edit alone invalidates the checks that read the registry (tooling) and any entry whose own definition
        # changed (the definition hash above); it must not cascade into the application suites.
        cascade = any(c["path"] != REGISTRY_REL for c in changes)
        for test, rec in members:
            tid, kind = test["id"], test["kind"]
            stale = reason or None
            if not stale and (changes or affected):
                if tid in affected or (test.get("covered_by") and test["covered_by"] in affected):
                    stale = f"a changed file affects it ({len(changes)} file(s) changed since run {rec.get('run_id')})"
                elif cascade and kind == "python_module" and suite in affected:
                    stale = "the Python suite is affected by a changed file"
                elif cascade and kind == "python_suite" and alone:
                    rec = dict(rec, rerun=sorted(alone))  # the suite's pass holds, except for these modules
                elif cascade and kind == "python_suite" and any(tests_kind(registry, a) in ("python_module", "python_suite") for a in affected):
                    stale = "a Python test is affected by a changed file"
                elif cascade and kind == "browser_harness" and any(tests_kind(registry, a).startswith("browser") for a in affected):
                    stale = "a browser test is affected by a changed file"
            if stale:
                why[tid] = stale
            else:
                reusable[tid] = rec
    return reusable, why


def tests_kind(registry: dict, tid: str) -> str:
    return by_id(registry).get(tid, {}).get("kind", "")


def record_passes(repo: pathlib.Path, registry: dict, entries: list[dict], results: list[dict], ledger: dict,
                  start: dict, end: dict, run_id: str) -> str | None:
    """Store this run's real passes. Returns a note when nothing could be stored because the tree moved during the run."""
    tests = by_id(registry)
    for r in results:
        if r["status"] not in ("PASSED", "PENDING_CI", "SKIPPED", "PENDING") and r["id"] in ledger["passed"]:
            del ledger["passed"][r["id"]]  # a failure retires the old pass
    start, end = without_outputs(start, ledger), without_outputs(end, ledger)
    if start != end:
        moved = sorted(p for p in set(start) | set(end) if start.get(p) != end.get(p))
        # Files git ignores that a run rewrites (reports, validation output) are outputs, not inputs: they are left out of
        # every fingerprint from now on. Anything else that moved means the evidence is not trustworthy.
        ignored = git_ignored(repo, moved)
        if ignored and ignored == set(moved):
            ledger["outputs"] = sorted(set(ledger.get("outputs") or ()) | ignored)
            start, end = without_outputs(start, ledger), without_outputs(end, ledger)
        if start != end:
            moved = sorted(p for p in set(start) | set(end) if start.get(p) != end.get(p))
            return f"results were not stored for reuse: {len(moved)} scanned file(s) changed while the run was going (for example {moved[0]})"
        outputs_note = f"{len(ignored)} git-ignored output file(s) written by the tests are left out of the fingerprints"
    else:
        outputs_note = None
    sid, env, constants = files_id(start), environment_key(repo, registry), current_constants(repo)
    stored = 0
    for r in results:
        test = tests.get(r["id"])
        if not test or r["status"] != "PASSED" or r.get("reused") or test["kind"] in NEVER_REUSED or test["scope"] != "local":
            continue
        ledger["snapshots"][sid] = start
        if sid not in ledger.setdefault("neutral", {}):
            ledger["neutral"][sid] = neutral_hashes(repo, start)
        ledger["passed"][r["id"]] = {"snap": sid, "def": definition_hash(test), "env": env, "run_id": run_id, "const": constants,
                                    "duration_ms": r.get("duration_ms") or 0, "count": r.get("count"),
                                    "at": _dt.datetime.now().isoformat(timespec="seconds")}
        stored += 1
    return outputs_note



# ------------------------------------------------------------------------------------- checks at the same time
# The build and the quick checks of the tree run first, alone, because only the build writes files that other checks read.
# Then every other check runs beside others, the longest first. A long check is cut into the "parts" of its registry entry,
# each a process of its own; the check passes only when every part passes. The safeguards: too little free memory means
# fewer at a time; a check gets twice its time limit while others run; and a check or part that fails while others run is
# repeated alone at the end, and only that second result counts (the report names it). This holds for every mode, --full
# and --release too. --one-at-a-time runs every check whole and in order.
PARALLEL_MEMORY_GB = 0.8  # free memory for each check at the same time; measured: a browser check uses 0.5 to 0.8 GB, a Python one less
PARALLEL_MOST = 6  # measured: more at a time slows each one down without ending sooner
PARALLEL_SLACK = 2
QUICK_KINDS = ("internal", "build")  # run first; a failure among them stops the run
REPEATED = ("FAILED", "UNVERIFIED", "BLOCKED")  # BLOCKED: the program could not be started, for example for lack of memory


def free_memory_gb() -> float | None:
    """Free physical memory, or None when it cannot be told."""
    try:
        if os.name == "nt":
            import ctypes

            class Status(ctypes.Structure):
                _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong)] + [
                    (name, ctypes.c_ulonglong) for name in ("total", "free", "page_total", "page_free", "virtual_total", "virtual_free", "extended")]

            status = Status(length=ctypes.sizeof(Status))
            return status.free / 2 ** 30 if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)) else None
        found = re.search(r"MemAvailable:\s+(\d+) kB", pathlib.Path("/proc/meminfo").read_text(encoding="ascii"))
        return int(found[1]) / 2 ** 20 if found else None
    except (OSError, AttributeError, ValueError):
        return None


def jobs_for(wanted: int | None = None) -> int:
    """How many checks run at the same time: --jobs, else one for each processor up to PARALLEL_MOST; never more than the
    free memory allows, and one when that is unknown."""
    free = free_memory_gb()
    room = 1 if free is None else int(free / PARALLEL_MEMORY_GB)
    return max(1, min(wanted or min(os.cpu_count() or 1, PARALLEL_MOST), room))


def units_of(test: dict) -> list[dict]:
    """What runs for one check beside others: its parts, or the check itself. A unit has the command, the environment, the
    text that proves the pass and the expected time."""
    parts = test.get("parts")
    if not parts:
        return [{"test": test, "part": None, "cmd": test["cmd"], "env": test.get("env", {}), "ms": estimate_ms(test)}]
    units = []
    for name, ms in parts["each"].items():
        env = {**test.get("env", {}), **({parts["env"]: name} if parts.get("env") else {})}
        cmd = [*parts.get("cmd", test["cmd"]), *([parts["flag"], name] if parts.get("flag") else [])]
        unit = {"test": test, "part": name, "cmd": cmd, "env": env, "ms": ms}
        if parts.get("evidence"):
            unit["evidence"] = parts["evidence"].replace("{part}", name)
        units.append(unit)
    return units


def execute(repo: pathlib.Path, registry: dict, entries: list[dict], run_dir: pathlib.Path, runner=subprocess_runner,
            progress=None, prior_build: dict | None = None, reuse: dict | None = None, jobs: int = 1) -> list[dict]:
    """Runs the selected checks: the quick ones and the build in order, then the others in order (jobs=1) or up to `jobs`
    at the same time. Prints one line when a check starts and one with its result (with the elapsed time), and calls
    progress(results) after every check so the caller can keep a partial report. Only this thread prints and writes reports. A build whose inputs and outputs are unchanged since a successful prior build (--failed) is reused."""
    ctx = {"python": python_command(repo, registry), "node": shutil.which("node") or "node", "output": str(run_dir), "repo": str(repo)}
    results, build_failed, before_build, build_reused = [], False, None, False
    total, run_started = len(entries), time.perf_counter()

    def log_of(tid):
        return run_dir / (re.sub(r"[^\w.-]", "_", tid) + ".log")

    def blank(test):
        return {"id": test["id"], "name": test["name"], "kind": test["kind"], "command": None, "exit_code": None, "duration_ms": 0,
                "status": None, "count": None, "detail": None, "log": None}

    def finish(index, rec):
        elapsed = time.perf_counter() - run_started
        took = " (reused)" if rec.get("reused") else f" in {rec['duration_ms'] / 1000:.1f} s"
        print(f"[{index}/{total}] {rec['id']}: {rec['status']}{took} | elapsed {elapsed:.0f} s", flush=True)
        results.append(rec)
        if progress:
            progress(results)

    def name_of(unit):
        return unit["test"]["id"] + ("." + unit["part"] if unit["part"] else "")

    def run_one(unit, beside=False):
        """Run one command and judge it. `beside`: other checks run at the same time."""
        test = {**unit["test"], **({"evidence": unit["evidence"]} if unit.get("evidence") else {})}
        args = [expand(a, ctx) for a in unit["cmd"]]
        env = dict(os.environ)
        env.update({k: expand(v, ctx) for k, v in unit["env"].items()})
        if args[0] == "node" and not shutil.which("node"):
            return {"command": args, "status": "BLOCKED", "detail": "node is not on PATH", "duration_ms": 0, "exit_code": None, "count": None, "output": ""}
        if beside and env.get(CHILD_ENV):  # a record of its own, so a killed run can name every process it left behind
            env[CHILD_ENV] = env[CHILD_ENV][:-len(CHILD_SUFFIX)] + "." + re.sub(r"\W", "_", name_of(unit)) + CHILD_SUFFIX
        log = log_of(name_of(unit))
        run = runner(args, repo / test.get("cwd", "."), env, int(test["timeout_s"]) * (PARALLEL_SLACK if beside else 1), log)
        status, detail, count = judge(test, run)
        return {"command": args, "exit_code": run["rc"], "duration_ms": run["ms"], "status": status, "count": count, "log": str(log), "output": run["output"],
                "detail": (detail + ("\n" + excerpt(run["output"]) if status != "PASSED" and run["output"] else "")) if detail else None}

    def whole(test):
        return {"test": test, "part": None, "cmd": test["cmd"], "env": test.get("env", {}), "ms": estimate_ms(test)}

    def record_of(test, found):
        """One record for a check from the results of its units: [(unit, result)]. The worst result is the check's result."""
        if len(found) == 1 and not found[0][0]["part"]:
            return {k: v for k, v in found[0][1].items() if k != "output"}
        bad = [(unit, r) for unit, r in found if r["status"] != "PASSED"]
        worst = next((s for s in ("FAILED", "BLOCKED", "UNVERIFIED") if any(r["status"] == s for _, r in bad)), "PASSED")
        log, counts = log_of(test["id"]), [r["count"] for _, r in found if r["count"] is not None]
        log.write_text("\n".join(f"===== part {unit['part']}: {r['status']} in {r['duration_ms'] / 1000:.1f} s\n{r['output']}" for unit, r in found), encoding="utf-8", errors="replace")
        return {"command": [expand(a, ctx) for a in test["cmd"]], "status": worst, "exit_code": next((r["exit_code"] for _, r in bad), 0),
                "duration_ms": sum(r["duration_ms"] for _, r in found), "count": sum(counts) if counts else None, "log": str(log),
                "parts": {unit["part"]: {"status": r["status"], "duration_ms": r["duration_ms"]} for unit, r in found},
                "detail": "\n".join(f"part {unit['part']}: {r['detail']}" for unit, r in bad) or None}

    stopped_by, waiting = [], []
    # The quick checks of the tree and the build come first: nothing else runs while files are written, and a mistake
    # they find stops the run before the long checks start.
    first = [e for e in entries if e["kind"] in QUICK_KINDS]
    entries = first + [e for e in entries if e["kind"] not in QUICK_KINDS]
    places = {e["id"]: number for number, e in enumerate(entries, 1)}

    def in_order():
        nonlocal build_failed, before_build, build_reused
        for index, test in enumerate(entries, 1):
            tid, start = test["id"], time.perf_counter()
            if test["kind"] not in QUICK_KINDS and not stopped_by:
                stopped_by.extend(r["id"] for r in results if r["kind"] in QUICK_KINDS and r["status"] == "FAILED")
                if stopped_by:
                    print(f"STOPPED: {', '.join(stopped_by)} failed, so the remaining checks do not start; fix it, then run --failed", flush=True)
            if (jobs > 1 and test["kind"] not in QUICK_KINDS and test["scope"] != "ci-only" and tid not in (reuse or {})
                    and not stopped_by and not (test["requires_build"] and build_failed)):
                waiting.append(test)
                continue  # runs beside others, after this loop
            if jobs == 1:
                left = sum((e.get("measured_ms") or 15000) for e in entries[index - 1:] if e["scope"] == "local") / 1000
                print(f"[{index}/{total}] {tid} ... (about {left:.0f} s left in this run)", flush=True)
            log, rec = log_of(tid), blank(test)

            def done():
                finish(index, rec)

            if test["scope"] == "ci-only":
                rec.update(status="PENDING_CI", detail="runs only in GitHub Actions; not executed locally")
                done()
                continue
            if test["requires_build"] and build_failed:
                rec.update(status="BLOCKED", detail="the frontend build failed, so this test did not run")
                done()
                continue
            if reuse and tid in reuse:
                old = reuse[tid]
                rec.update(status="PASSED", reused=True, exit_code=0, count=old.get("count"), saved_ms=old.get("duration_ms") or 0,
                           detail=f"reused: nothing it depends on changed since run {old.get('run_id')} ({old.get('at')})")
                done()
                continue
            if stopped_by:
                rec.update(status="NOT_EXECUTED", detail=f"not started: {', '.join(stopped_by)} failed first")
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
            rec.update(record_of(test, [(whole(test), run_one(whole(test)))]))
            if test["kind"] == "build":
                rec["build_outputs"] = build_outputs_hash(repo)
                build_failed |= rec["status"] != "PASSED"
            done()

    def side_by_side():
        """Run the waiting checks, up to `jobs` units at a time, the longest first. Then repeat alone what failed: it may only
        have been slowed down. The shortest goes first. Once one fails alone, this run cannot pass any more, so the others
        keep their failure and are not repeated now; --failed runs them again after the fix."""
        units = sorted((unit for test in waiting for unit in units_of(test)), key=lambda unit: -unit["ms"])
        if not units:
            return
        together = len(units) > 1
        print(f"{len(waiting)} checks in {len(units)} parts, up to {jobs} at the same time", flush=True)
        found: dict = {test["id"]: {} for test in waiting}
        expected = {test["id"]: len(units_of(test)) for test in waiting}
        held: list = []  # checks with a failed unit: reported after the repeat
        ended: queue.Queue = queue.Queue()

        def work(unit):
            try:
                ended.put((unit, run_one(unit, together)))
            except Exception as error:  # a thread must always leave a result; the check is then repeated alone
                ended.put((unit, {"command": unit["cmd"], "status": "FAILED", "exit_code": None, "duration_ms": 0, "count": None, "output": "", "log": None,
                                  "detail": f"the check could not run: {type(error).__name__}: {error}"}))
            except BaseException as error:  # a stop: this thread hands it to the main one
                ended.put((unit, error))

        def report(test, **extra):
            rec = blank(test)
            order = [unit["part"] for unit in units_of(test)]
            rec.update(record_of(test, sorted(found[test["id"]].values(), key=lambda pair: order.index(pair[0]["part"]))), **extra)
            return rec

        def take(unit, result):
            test, tid = unit["test"], unit["test"]["id"]
            found[tid][unit["part"]] = (unit, result)
            if unit["part"]:
                print(f"    {name_of(unit)}: {result['status']} in {result['duration_ms'] / 1000:.1f} s", flush=True)
            if len(found[tid]) < expected[tid]:
                return
            rec = report(test)
            if together and rec["status"] in REPEATED:
                held.append(test)
                print(f"[{places[tid]}/{total}] {tid}: {rec['status']} beside others", flush=True)
            else:
                finish(places[tid], rec)

        threads, alive = [], 0
        try:
            while units or alive:
                while units and alive < jobs:
                    unit = units.pop(0)
                    print(f"[{places[unit['test']['id']]}/{total}] {name_of(unit)} ... started", flush=True)
                    alive += 1
                    if not together:  # nothing to run beside it: no thread
                        ended.put((unit, run_one(unit)))
                        break
                    threads.append(threading.Thread(target=work, args=(unit,), name="check-" + name_of(unit), daemon=True))
                    threads[-1].start()
                try:
                    unit, result = ended.get(timeout=0.5)  # a short wait, so that a stop signal is noticed on Windows too
                except queue.Empty:
                    continue
                alive -= 1
                if isinstance(result, BaseException):
                    raise result
                take(unit, result)
        except BaseException:
            while not ended.empty():  # what ended before the stop still counts; what is stopped below does not
                unit, result = ended.get()
                if not isinstance(result, BaseException):
                    take(unit, result)
            until = time.monotonic() + 30
            while any(thread.is_alive() for thread in threads) and time.monotonic() < until:
                for proc in list(_RUNNING):
                    kill_tree(proc)
                for thread in threads:
                    thread.join(0.2)
            raise

        certain = next((r["id"] for r in results if r["status"] in REPEATED), None)
        notes: dict = {test["id"]: [] for test in held}
        repeated: set = set()
        failed = [(test, unit, result) for test in held for unit, result in found[test["id"]].values() if result["status"] in REPEATED]
        for test, unit, result in sorted(failed, key=lambda row: row[2]["duration_ms"]):
            tid, name = test["id"], name_of(unit)
            if certain:
                notes[tid].append(f"{name} failed while other checks ran; not repeated, because {certain} failed on its own")
            elif unit["ms"] > DEFAULT_BUDGET[2] * 1000:
                notes[tid].append(f"{name} failed while other checks ran; too long to repeat automatically, --failed retries its smallest part")
            else:
                print(f"[{places[tid]}/{total}] {name} ... again, alone (it failed while other checks ran)", flush=True)
                log = log_of(name)
                if log.exists():
                    os.replace(log, log.with_suffix(".beside.log"))
                again = run_one(unit)
                found[tid][unit["part"]] = (unit, again)
                repeated.add(tid)
                print(f"[{places[tid]}/{total}] {name}: {again['status']} alone in {again['duration_ms'] / 1000:.1f} s", flush=True)
                if again["status"] == "PASSED":
                    notes[tid].append(f"{name} failed while other checks ran at the same time and passed alone; first output: {log.with_suffix('.beside.log').name}")
                else:
                    certain = name
        for test in held:
            rec = report(test, **({"repeated": True} if test["id"] in repeated else {}))
            rec["detail"] = "\n".join([*notes[test["id"]], *([rec["detail"]] if rec["detail"] else [])]) or None
            finish(places[test["id"]], rec)

    in_order()
    if waiting:
        side_by_side()
    return results


# --------------------------------------------------------------------------------------------------- reports
def summarise(plan: Plan, entries: list[dict], results: list[dict] | None, report_path: str | None, started: float, label: str,
              ledger: dict | None = None, reuse: dict | None = None) -> dict:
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
        status = "PARTIAL" if counts["PENDING"] else "PASS"
    estimate = sum(estimate_ms(e, ledger) for e in entries if e["scope"] == "local" and e["id"] not in (reuse or {}))
    return {
        "STATUS": status + (" (LOCAL VALIDATION ONLY; CI-only checks pending)" if counts["PENDING_CI"] and status == "PASS" else ""),
        "MODE": plan.mode, "CHANGE_SCOPE": describe_scope(plan), "RISK": plan.risk.upper(),
        "COMPONENT_SCOPE": ", ".join(plan.components) or "none (broad selection)",
        "SELECTION_REASON": "; ".join(sorted({a["area"] for a in plan.areas})) or plan.mode,
        "FALLBACK_REASON": plan.fallback or "none",
        "BUILD_REQUIRED": "yes" if any(e["id"] == "build" for e in entries) else "no",
        "BUILD_RESULT": next((r["status"] for r in results or [] if r["id"] == "build"), "not run"),
        "TESTS_SELECTED": len(entries), "TESTS_EXECUTED": sum(1 for r in results or [] if r["status"] in ("PASSED", "FAILED", "UNVERIFIED") and not r.get("reused")),
        "REUSED": sum(1 for r in results or [] if r.get("reused")),
        "REUSED_SAVED": f"{sum((r.get('saved_ms') or 0) for r in results or [] if r.get('reused')) / 1000:.0f} s of earlier run time",
        **{k: counts[k] for k in ("PASSED", "FAILED", "BLOCKED", "SKIPPED", "UNVERIFIED", "PENDING_CI")},
        "NOT_EXECUTED": counts["NOT_EXECUTED"], "PENDING": counts["PENDING"],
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


def print_preview(entries: list[dict], reuse: dict, plan: Plan, ledger: dict | None = None):
    """Before anything starts: what will run, what is reused and why, and the estimated time (historical measurements)."""
    run = [e for e in entries if e["id"] not in reuse and e["scope"] == "local"]
    estimate = sum(estimate_ms(e, ledger) for e in run) / 1000
    saved = sum((rec.get("duration_ms") or 0) for rec in reuse.values()) / 1000
    print(f"PLAN: {len(run)} to run (about {estimate:.0f} s by historical timings), {len(reuse)} reused (saves about {saved:.0f} s)"
          + (f", level {plan.level}" if plan.level else ""), flush=True)
    for e in run:
        print(f"  RUN    {e['id']:38} ~{estimate_ms(e, ledger) / 1000:5.0f} s  {'; '.join(plan.reasons.get(e['id'], [])[:1])[:110]}", flush=True)
    for tid, rec in sorted(reuse.items()):
        print(f"  REUSE  {tid:38} from run {rec.get('run_id')}", flush=True)


def write_report(output: pathlib.Path, run_dir: pathlib.Path, report: dict) -> pathlib.Path:
    path = run_dir / "report.json"
    tmp = run_dir / "report.json.tmp"
    tmp.write_text(json.dumps(report, indent=1), encoding="utf-8")
    os.replace(tmp, path)  # readers (task.py result) never see half a report
    latest = output / f"latest.json.{os.getpid()}.tmp"
    latest.write_text(json.dumps({"report": str(path)}), encoding="utf-8")
    os.replace(latest, output / "latest.json")
    return path


# ------------------------------------------------------------------------------------- time budgets and authorization
# (name, files, target s, most without approval s). Anything else, and any mix, gets the last line.
BUDGETS = (("text or translation", re.compile(r"/lang/[^/]+\.js$|/translations/|/phone_text/|/strings\.json$"), 30, 60),
           ("style", re.compile(r"\.css$"), 60, 120))
DEFAULT_BUDGET = ("functional", 180, 180)
BROAD_MODES = {"affected", "integration", "backend", "frontend", "full", "release"}
WHOLE_SUITES = {"python_suite", "browser_harness"}
CHEAP_MS = 3000
ITERATION = "iteration"  # the snapshot --focused compares with when no scope is given


def estimate_ms(test: dict, ledger: dict | None = None) -> int:
    """Expected duration: the last recorded pass, else the registry's measurement, else a rough figure for its kind."""
    last = ((ledger or {}).get("passed", {}).get(test["id"]) or {}).get("duration_ms")
    return last or (test["measured_ms"] if test.get("measured_ms") is not None else 2500 if test["kind"] == "python_module" else 15000)


def budget_of(plan: Plan) -> tuple:
    """The budget of the files that were edited; restamped, generated and documentation files do not raise it."""
    quiet = {a["path"] for a in plan.areas if a["area"] in ("frontend_revision", "generated_from_source", "documentation", "ignored", "test_output")}
    paths = [c["path"] for c in plan.changes if c["path"] not in quiet]
    found = {next((name for name, rx, *_ in BUDGETS if rx.search(p.removesuffix(".gz"))), None) for p in paths}
    if not found or None in found:
        return DEFAULT_BUDGET
    return max(((name, target, most) for name, _, target, most in BUDGETS if name in found), key=lambda b: b[2])


def near_by_name(plan: Plan, test: dict) -> bool:
    """A check named after the changed file (card-trips.css, test_trips_window). Used only to decide what runs first."""
    words = {w for c in plan.changes if not c.get("revision_only") for w in re.split(r"[-_./]", c["path"].split("/")[-1].lower())[:-1]
             if len(w) > 3 and w not in ("card", "companion", "sheet", "frontend")}
    name = test["id"].lower()
    return any(w in name or w.rstrip("s") in name for w in words)


def fit_budget(registry: dict, plan: Plan, wanted: set, entries: list[dict], reuse: dict, ledger: dict, budget: tuple) -> tuple[list, list]:
    """(to run, PENDING): the part of a fast or focused selection that fits its time budget. Quick checks, the build and reused
    results always stay. Known failures come first, then the checks nearest to the change, each group shortest first. A whole
    suite never fits; the parts of it that the change selected take its place."""
    cost = lambda e: estimate_ms(e, ledger)
    keep = [e for e in entries if e["kind"] in QUICK_KINDS or e["scope"] != "local" or e["id"] in reuse]
    rest = [e for e in entries if e not in keep]
    big = {e["id"]: e for e in rest if e["kind"] in WHOLE_SUITES or cost(e) > budget[2] * 1000}
    parts = [t for t in registry["tests"] if t.get("covered_by") in big and t["id"] not in big
             and (t["id"] in wanted or big[t["covered_by"]]["kind"] == "browser_mode")]
    keep += [t for t in parts if t["id"] in reuse]
    pool = [e for e in rest if e["id"] not in big] + [t for t in parts if t["id"] not in reuse]
    rank = {e["id"]: 0 if e["id"] in plan.known_failures else 1 if e["id"] in plan.near or near_by_name(plan, e) else 2 for e in pool}
    spent, late, some = sum(cost(e) for e in keep if e["id"] not in reuse), [], any(r < 2 for r in rank.values())
    for test in sorted(pool, key=lambda e: (rank[e["id"]], cost(e))):
        close = rank[test["id"]] < 2
        # A check that is not near the change runs only when it is very short, or when nothing nearer exists.
        limit = budget[2] if close else budget[1]
        if spent + cost(test) <= limit * 1000 and (close or not some or cost(test) <= CHEAP_MS):
            keep.append(test)
            spent += cost(test)
        else:
            late.append(test)
    ran = {e["id"] for e in keep}
    late = [e for e in late if not (e.get("covered_by") in big)] + list(big.values())  # a late part is pending with its suite
    order = lambda t: (t["order"], t["id"])
    return sorted(keep, key=order), sorted((e for e in late if e["id"] not in ran), key=order)


def pending_rows(deferred: list[dict], budget: tuple | None) -> list[dict]:
    return [{"id": e["id"], "name": e["name"], "kind": e["kind"], "command": None, "exit_code": None, "duration_ms": 0, "status": "PENDING",
             "count": None, "log": None, "detail": f"not run: outside the {budget[2]} s budget ({budget[0]})"} for e in deferred]


def tree_code(registry: dict, files: dict, ledger: dict) -> str:
    """Fingerprint of the files that can select a check (documentation and notes left out)."""
    areas = [(re.compile(a["pattern"]), a) for a in registry["areas"]]
    counts = lambda p: next((bool(a["select"]) for rx, a in areas if rx.search(p)), True)
    return files_id({p: h for p, h in without_outputs(files, ledger).items() if counts(p)})


def authorization_reason(operation: str, entries: list[dict], reuse: dict, ledger: dict, escalated: bool) -> str | None:
    """Why this run needs --authorize, or None. (GitHub Actions starts its suites directly, not through these modes.)"""
    fresh = [e for e in entries if e["scope"] == "local" and e["kind"] != "internal" and e["id"] not in reuse]
    if not fresh:
        return None
    seconds = sum(estimate_ms(e, ledger) for e in fresh) / 1000
    if operation in BROAD_MODES:
        return f"--{operation} is a broad run (about {seconds:.0f} s)"
    if escalated:
        return f"--escalate turns this into a broad run (about {seconds:.0f} s)"
    suites = [e["id"] for e in fresh if e["kind"] in WHOLE_SUITES]
    if suites:
        return f"it runs a whole suite: {', '.join(suites)} (about {seconds:.0f} s)"
    return f"about {seconds:.0f} s, over the {DEFAULT_BUDGET[2]} s development budget" if seconds > DEFAULT_BUDGET[2] else None


def authorization_code(registry: dict, operation: str, entries: list[dict], files: dict, ledger: dict) -> str:
    """Bound to the operation, its checks and the present files; the counter makes it good for one run."""
    text = json.dumps([operation, sorted(e["id"] for e in entries), tree_code(registry, files, ledger), ledger.get("authorized_runs", 0)])
    return operation + "-" + hashlib.sha256(text.encode()).hexdigest()[:10]


def update_open(registry: dict, ledger: dict, results: list[dict], run_id: str, trusted: bool):
    """The checks still owed: FAILED, NOT_EXECUTED or PENDING until they, or the suite that contains them, really pass."""
    owed, tests = ledger.setdefault("open", {}), by_id(registry)
    tooling = {"py:" + n for n in registry.get("python_tooling_tests", [])}
    for r in results:
        tid, status = r["id"], r["status"]
        if tid not in tests or tests[tid]["kind"] in NEVER_REUSED:
            continue
        if status == "PASSED":
            if trusted:
                for other in [o for o in owed if o == tid or tests.get(o, {}).get("covered_by") == tid
                              or tests[tid]["kind"] == "python_suite" and o.startswith("py:") and (tid == "py_unittest" or o not in tooling)]:
                    del owed[other]
        elif status in ("FAILED", "PENDING", "NOT_EXECUTED", "UNVERIFIED", "BLOCKED"):
            status = status if status in ("FAILED", "PENDING") else "NOT_EXECUTED"
            if status == "FAILED" or tid not in owed:
                owed[tid] = {"status": status, "run_id": run_id}
    for tid in [t for t in owed if t not in tests]:
        del owed[tid]


# --------------------------------------------------------------------------------------------------- CLI
def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="validate.py", description=__doc__.split("\n\n")[0],
                                formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__.split("\n\n", 2)[2])
    m = p.add_mutually_exclusive_group(required=True)
    m.add_argument("--affected", action="store_true", help="select tests for changed files (--files, --base, --since-snapshot or the working tree)")
    m.add_argument("--fast", action="store_true", help="level 1, fast feedback: --affected without browser suites, the Python suite or any check over 60 s")
    m.add_argument("--focused", action="store_true", help="level 2, focused regression: the smallest sufficient checks for the change (a high-risk backend module selects the Python tests that load it, a file with declared focus groups selects those, a registry edit selects its own entries). A selection that would grow into a broad run stops and asks for --escalate REASON; unchanged checks are reused")
    m.add_argument("--integration", action="store_true", help="level 3, integration: --affected plus the whole backend and frontend suites; unchanged checks are reused")
    m.add_argument("--group", metavar="NAME", help="run the checks of one registry group directly (for example preconditioning); a pass is stored for reuse like any other run")
    m.add_argument("--status", action="store_true", help="print the latest report as a few lines (what ran, what was reused, what failed); runs nothing")
    m.add_argument("--backend", action="store_true", help="all Python tests")
    m.add_argument("--frontend", action="store_true", help="build checks and all JavaScript and browser tests")
    m.add_argument("--translations", action="store_true", help="language and translation checks")
    m.add_argument("--build", action="store_true", help="build pipeline checks and the build regression test")
    m.add_argument("--full", action="store_true", help="every mandatory local check")
    m.add_argument("--release", action="store_true", help="level 4, release: --full plus CI-only checks reported as PENDING_CI (local validation only; never reuses a result)")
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
    p.add_argument("--no-reuse", action="store_true", help="run every selected check even when an earlier pass is still valid")
    p.add_argument("--jobs", type=int, metavar="N", help=f"how many checks may run at the same time (default: one for each processor, at most {PARALLEL_MOST}; less when memory is short)")
    p.add_argument("--one-at-a-time", action="store_true", help="run every check whole and in order")
    p.add_argument("--plan", action="store_true", help="show the plan only; runs no build and no test")
    p.add_argument("--report", metavar="PATH", help="report to rerun from (with --failed); default: latest")
    p.add_argument("--escalate", metavar="REASON", help="allow a focused run to grow into the broad selection it was stopped at, and record this justification in the report")
    p.add_argument("--authorize", metavar="CODE", help="start a broad or over-budget run after the owner agreed to it; the refusal and --plan print the code (one operation, one tree, one run)")
    p.add_argument("--output-dir", metavar="DIR", help="where reports, logs and snapshots go (default: outside the repository)")
    p.add_argument("--json", action="store_true", help="print the machine-readable report")
    p.add_argument("--run-id", metavar="ID", help="name of this run and of its folder under runs/ (default: time stamp and mode)")
    p.add_argument("--repo", metavar="DIR", help=argparse.SUPPRESS)
    return p


def main(argv: list[str] | None = None, runner=subprocess_runner) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    level = "fast" if args.fast else "integration" if args.integration else "focused" if args.focused else None
    if args.fast or args.focused or args.integration:
        args.affected = True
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
        if args.group:
            if args.group not in registry.get("groups", {}):
                raise UsageError(f"unknown group {args.group}; groups: {', '.join(sorted(registry.get('groups', {})))}")
            args.tests = list(registry["groups"][args.group])
        if args.status:
            return print_status(output, repo, registry)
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
                plan.level = "focused" if args.focused else None
                stamps = {}
                if args.focused and snapshot_path(output, ITERATION).exists():
                    since = snapshot_changes(repo, registry, output, ITERATION)
                    plan.iteration, stamps = {c["path"] for c in since}, {c["path"]: c for c in since}
                if args.files:
                    changes = [{"path": normalise(repo, f), "change": "named by the task", "source": "task files"} for f in args.files]
                    for c in changes:
                        if not (repo / c["path"]).exists():
                            c["change"] = "named by the task (missing on disk: treated as deleted)"
                        c.update({k: v for k, v in stamps.get(c["path"], {}).items() if k in ("classification", "revision_only")})
                    try:
                        known = [c for c in git_changes(repo, registry, None) if c["source"] != "ignored"]
                        outstanding, kinds = {c["path"] for c in known}, {}
                        for c in known:
                            kinds.setdefault(c["path"], set()).add(c["change"])
                        for c in changes:  # an edit of a tracked file may use its component's own checks; anything else stays broad
                            if c["change"] == "named by the task" and kinds.get(c["path"]) == {"modified"}:
                                c["change"] = "modified"
                        other = sorted(outstanding - {c["path"] for c in changes})
                        if other:
                            plan.notes.append(f"{len(other)} other outstanding change(s) in the working tree are not part of this task "
                                              "and were not validated (task-file selection is not proof that they are safe)")
                    except UsageError as error:
                        plan.notes.append(f"working tree could not be compared with git: {error}")
                elif args.since_snapshot:
                    changes = snapshot_changes(repo, registry, output, args.since_snapshot)
                elif plan.iteration is not None and not args.base:
                    changes = list(stamps.values())
                    plan.notes.append("iteration scope: what changed since the last focused run or --snapshot-create iteration; --affected has the cumulative scope")
                else:
                    changes = git_changes(repo, registry, args.base)
                    if args.focused and not args.base:
                        plan.notes.append("no iteration baseline yet: --snapshot-create iteration before an edit narrows the next focused run")
                    if not args.base:
                        plan.notes.append("no task scope given: using every outstanding change in the working tree")
                plan.constants_validated = constants_validated(repo, registry, load_ledger(output))
                select(repo, registry, changes, plan)
                if plan.registry_changed:
                    # per-entry invalidation: every check whose own registry entry differs from its last recorded pass runs again
                    for tid, rec in sorted(load_ledger(output)["passed"].items()):
                        if tid in tests and rec.get("def") != definition_hash(tests[tid]):
                            plan.add(tid, "its registry entry changed since its last recorded pass")
                if plan.level == "focused" and plan.escalations:
                    if not args.escalate:
                        print("STATUS: ESCALATION_REQUIRED\nREASON: this focused selection grows into a broad run; nothing was started.", file=sys.stderr)
                        for item in plan.escalations[:8]:
                            print(f"  - {item}", file=sys.stderr)
                        print("Either narrow the files (or record --snapshot-create iteration before the next edit), declare the file in "
                              "focus_groups, or, with the owner's approval, repeat with --escalate \"<why the broad run is needed>\".", file=sys.stderr)
                        return 2
                    plan.escalated_by = args.escalate
                    plan.notes.append("ESCALATED by request: " + args.escalate + " | " + "; ".join(plan.escalations[:4]))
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
        owed = {t: o for t, o in (load_ledger(output).get("open") or {}).items() if t in tests}
        if args.focused:
            for tid in [t for t, o in owed.items() if o["status"] == "FAILED"]:
                plan.known_failures.add(tid)
                plan.add(tid, f"failed in run {owed[tid]['run_id']} and has not passed since")
        elif args.affected and not args.fast:
            for tid, o in owed.items():
                if tests[tid]["kind"] != "python_suite" or tid == registry.get("affected_python_suite"):
                    plan.add(tid, f"{o['status']} since run {o['run_id']}")
        if level == "integration":
            for tid in mode_ids(registry, "backend") + mode_ids(registry, "frontend"):
                plan.add(tid, "integration level: the whole backend and frontend suites (unchanged ones are reused)")
            plan.raise_risk("medium")
        wanted = set(plan.ids)
        entries = finalise(registry, plan)
        if level == "fast":
            slow = {"python_suite", "browser_harness", "browser_mode", "browser_standalone"}
            kept = [e for e in entries if e["kind"] not in slow and (e.get("measured_ms") or 0) < 60000]
            if len(kept) != len(entries):
                plan.notes.append("fast level: left out " + ", ".join(e["id"] for e in entries if e not in kept)
                                  + " (run --focused for them before finishing the task)")
            entries = kept
        label = plan.mode
        operation = level or plan.mode
        deferred, budget = [], budget_of(plan) if level in ("fast", "focused") and not plan.escalated_by else None

        def settle(files, ledger):
            """Reuse, the part that fits the budget, and whether the run needs an authorization: (reuse, reason, code)."""
            nonlocal entries, deferred
            reuse = {}
            if plan.mode not in NO_REUSE_MODES and not args.no_reuse:
                seen = {e["id"] for e in entries}
                parts = [t for t in registry["tests"] if budget and t.get("covered_by") in seen and t["id"] not in seen]
                reuse, why = reusable_results(repo, registry, entries + parts, ledger, files)
                extra = [tests[m] for m in sorted({m for e in entries for m in (reuse.get(e["id"]) or {}).get("rerun", [])} - seen)]
                if extra:
                    plan.notes.append("the Python suite is reused; run on their own, because they read changed frontend files: " + ", ".join(e["id"] for e in extra))
                    entries = sorted(entries + extra, key=lambda t: (t["order"], t["id"]))
                    reuse.update(reusable_results(repo, registry, extra, ledger, files)[0])
                for tid, cause in sorted(why.items()):
                    if tid in seen:
                        plan.notes.append(f"{tid} runs: {cause}")
            elif plan.mode in NO_REUSE_MODES:
                plan.notes.append("release and full runs never reuse an earlier result")
            if budget:
                entries, deferred = fit_budget(registry, plan, wanted, entries, reuse, ledger, budget)
                reuse = {t: r for t, r in reuse.items() if t in {e["id"] for e in entries}}
            cause = authorization_reason(operation, entries, reuse, ledger, bool(plan.escalated_by))
            return reuse, cause, authorization_code(registry, operation, entries, files, ledger) if cause else None

        if args.plan:
            ledger = load_ledger(output)
            reuse, cause, code = settle(scanned_files(repo, registry), ledger)
            summary = summarise(plan, entries, None, None, started, label, ledger, reuse)
            summary["PENDING"] = len(deferred)
            print_summary(summary, plan, entries, None)
            if budget:
                print(f"BUDGET: {budget[0]}, target {budget[1]} s, at most {budget[2]} s without approval")
            for e in deferred:
                print(f"  PENDING {e['id']}  ~{estimate_ms(e, ledger) / 1000:.0f} s")
            if cause:
                print(f"AUTHORIZATION: needed, {cause}\nAUTHORIZATION_CODE: {code}")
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
            partial = list(results_so_far) + pending_rows(deferred, budget) + [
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
            ledger = load_ledger(output)
            start_files = scanned_files(repo, registry, verify=True)
            reuse, cause, code = settle(start_files, ledger)
            if cause and args.authorize != code:
                print("STATUS: AUTHORIZATION_REQUIRED" + (" (the code given is for another operation, tree or run)" if args.authorize else "")
                      + f"\nREASON: {cause}. Nothing was started.\nAsk the owner first. Only after a clear yes, repeat the same command with"
                      + f"\n  --authorize {code}\nThe code is good for one run on the present files; it does not show that the owner agreed.", file=sys.stderr)
                return 2
            if cause:
                ledger["authorized_runs"] = ledger.get("authorized_runs", 0) + 1
                save_ledger(output, ledger)  # used from now on, also when this run is stopped
                plan.notes.append(f"started with --authorize {code} ({cause})")
            print(f"RUN_ID: {run_id}", flush=True)
            run_dir.mkdir(parents=True, exist_ok=True)
            os.environ[CHILD_ENV] = str(child_file)
            print_preview(entries, reuse, plan, ledger)
            for e in deferred:
                print(f"  PENDING {e['id']:36} ~{estimate_ms(e, ledger) / 1000:5.0f} s  outside the {budget[2]} s budget ({budget[0]})", flush=True)
            results = execute(repo, registry, entries, run_dir, runner, progress=persist, prior_build=prior_build, reuse=reuse,
                              jobs=1 if args.one_at_a_time else jobs_for(args.jobs))
            for r in results:
                if r.get("repeated"):
                    plan.notes.append(f"{r['id']} failed while other checks ran at the same time; alone it {r['status']}")
            spent = time.perf_counter() - started
            if budget and spent > budget[2]:
                plan.notes.append(f"over budget: {spent:.0f} s instead of at most {budget[2]} s")
            results += pending_rows(deferred, budget)
            try:
                end_files = scanned_files(repo, registry, verify=True)
                kept_note = record_passes(repo, registry, entries, results, ledger, start_files, end_files, run_id)
                steady = without_outputs(start_files, ledger) == without_outputs(end_files, ledger)
                if not args.fast:
                    update_open(registry, ledger, results, run_id, steady)
                clean = all(r["status"] in ("PASSED", "PENDING_CI", "SKIPPED") for r in results)
                if args.failed and clean:  # the smallest parts passed; the whole suites they stand for were not run again
                    for r in previous["results"]:
                        if r["status"] == "FAILED" and r["id"] in ledger.get("open", {}) and r["id"] not in wanted:
                            ledger["open"][r["id"]] = {"status": "PENDING", "run_id": run_id}
                whole = operation in ("affected", "integration", "full", "release") and not args.files
                if whole and clean and steady:
                    ledger["integration"] = {"run_id": run_id, "mode": operation, "since": args.since_snapshot or args.base or "HEAD", "tree": tree_code(registry, start_files, ledger)}
                save_ledger(output, ledger)
                # Every check of this iteration now has a result or is listed as owed, so the next one starts from here.
                if steady and (args.focused or whole) and not (args.files or args.base or args.since_snapshot):
                    snapshot_create(repo, registry, output, ITERATION)
                if kept_note:
                    plan.notes.append(kept_note)
            except OSError as error:
                plan.notes.append(f"the reuse ledger could not be saved: {error}")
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
        if summary["STATUS"] == "PARTIAL":
            return 4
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


def print_status(output: pathlib.Path, repo: pathlib.Path, registry: dict) -> int:
    """The latest report in a few lines: this is what an agent reads instead of a whole log."""
    pointer = output / "latest.json"
    if not pointer.exists():
        print("STATUS: NO_REPORT")
        return 2
    report_path = pathlib.Path(json.loads(pointer.read_text(encoding="utf-8"))["report"])
    report = json.loads(report_path.read_text(encoding="utf-8"))
    summary, results = report["summary"], report["results"]
    status = summary["STATUS"]
    if report.get("partial"):  # the run never wrote its final report
        state, holder, _, _ = classify_lock(lock_dir(repo) / LOCK_NAME)
        status = "RUNNING" if state == "ACTIVE" and holder.get("run_id") == report.get("run_id") else "INTERRUPTED"
    print(f"RUN_ID: {report.get('run_id')}  STATUS: {status}  MODE: {summary['MODE']}  TOTAL: {summary['TOTAL_DURATION']}")
    print(f"selected {summary['TESTS_SELECTED']}: newly executed {summary['TESTS_EXECUTED']}, reused {summary.get('REUSED', 0)}"
          f" ({summary.get('REUSED_SAVED', '0 s')}), failed {summary['FAILED']}, blocked {summary['BLOCKED']}, pending {summary.get('PENDING', 0)}, pending CI {summary['PENDING_CI']}")
    for r in results:
        if r["status"] not in ("PASSED", "PENDING_CI", "PENDING"):
            print(f"  {r['status']}: {r['id']}  log: {r.get('log')}")
    slow = sorted((r for r in results if not r.get("reused")), key=lambda r: -(r.get("duration_ms") or 0))[:3]
    print("slowest: " + ", ".join(f"{r['id']} {r['duration_ms'] / 1000:.0f}s" for r in slow))
    print(f"report: {report_path}")
    ledger = load_ledger(output)
    owed, last = ledger.get("open") or {}, ledger.get("integration")
    for kind in ("FAILED", "NOT_EXECUTED", "PENDING"):
        ids = sorted(t for t, o in owed.items() if o["status"] == kind)
        if ids:
            print(f"owed, {kind} ({len(ids)}): {', '.join(ids)}")
    if last:
        same = last["tree"] == tree_code(registry, scanned_files(repo, registry), ledger)
        print(f"integration: --{last['mode']} (changes since {last['since']}) passed in run {last['run_id']}; "
              + ("still valid for the present files" if same else "the files changed since, so the present state is NOT integration-validated"))
    return 0 if status.startswith(("PASS", "NO_")) else 1


def lock_command(path: pathlib.Path, reclaim: bool) -> int:
    """--lock-status and --reclaim-stale-lock: classify once, never wait; reclaim only a confirmed STALE lock."""
    state, holder, raw, reason = classify_lock(path)
    print(lock_report(path, state, holder, reason))
    if not reclaim:
        return LOCK_EXIT[state]
    if state != "STALE" or raw is None:
        print(f"RECLAIM: NOT DONE (the lock is {state}; only a STALE lock is reclaimed)")
        return LOCK_EXIT[state]
    stopped = []
    outcome = reclaim_lock(path, raw, "manual", stopped)
    print(f"RECLAIM: {outcome.upper()}" + {"reclaimed": " (the stale lock was removed; nothing else was touched)",
                                           "gone": " (it was already removed)",
                                           "lost": " (a new run took the lock at the same moment: it is kept)"}[outcome])
    if stopped:
        print(f"RECLAIM: stopped the test process the interrupted run left behind (pid {stopped[0]})")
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

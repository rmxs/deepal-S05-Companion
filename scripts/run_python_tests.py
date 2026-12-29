#!/usr/bin/env python3
"""Run the Python test suite (tests/test_*.py) like `python -m unittest discover -s tests -v`, optionally without the
local tooling tests listed under "python_tooling_tests" in scripts/test-registry.json (task helper, release engine,
validation runner, deployment script). Those test the development tools, not the integration; `validate.py --affected`
selects them through their own files. --full, --release and CI still run every module (py_unittest).

  python scripts/run_python_tests.py --skip-tooling [--plain-asyncio]
  python scripts/run_python_tests.py --part NAME          one of the groups in "python_parts", or "rest"

--part runs one group of modules, so that validate.py can run the groups at the same time. "rest" is every module that no
group names, so a new test file always belongs to a part.

--plain-asyncio turns off the asyncio debug mode that unittest switches on for every async test. The tests and their
assertions are the same; only the extra checks of the event loop are off, in about half the time. It is for everyday
runs. CI, --full and --release run `python -m unittest`, with the debug mode on.

Excluded modules are never imported. Same order and output as discover; exit code 0 only when every test passed.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


def tooling_modules(repo: pathlib.Path) -> list[str]:
    registry = json.loads((repo / "scripts" / "test-registry.json").read_text(encoding="utf-8"))
    return list(registry.get("python_tooling_tests", []))


def modules_outside(repo: pathlib.Path, part: str) -> set[str]:
    """The modules that do not belong to this part."""
    groups = json.loads((repo / "scripts" / "test-registry.json").read_text(encoding="utf-8")).get("python_parts", {})
    if part != "rest" and part not in groups:
        raise SystemExit(f"unknown part: {part} (known: {', '.join([*groups, 'rest'])})")
    if part == "rest":
        return {module for group in groups.values() for module in group}
    return {path.stem for path in (repo / "tests").glob("test_*.py")} - set(groups[part])


def build_suite(repo: pathlib.Path, skip: set[str]) -> tuple[unittest.TestSuite, list[str]]:
    start = repo / "tests"
    loader, suite, names = unittest.TestLoader(), unittest.TestSuite(), []
    for path in sorted(start.glob("test_*.py")):  # discover also walks the folder in sorted order
        if path.stem in skip:
            continue
        names.append(path.stem)
        # A module that fails to import becomes a failing test, as with discover.
        suite.addTests(loader.discover(str(start), pattern=path.name, top_level_dir=str(start)))
    return suite, names


def plain_asyncio() -> None:
    """Give every IsolatedAsyncioTestCase a runner without debug mode. Without the expected hook nothing changes."""
    case = unittest.IsolatedAsyncioTestCase
    if not hasattr(case, "_setupAsyncioRunner"):
        print("asyncio debug mode stays on: this Python version sets up its runner in another way", flush=True)
        return

    def setup(self):
        assert self._asyncioRunner is None, "asyncio runner is already initialized"
        extra = {"loop_factory": self.loop_factory} if hasattr(self, "loop_factory") else {}
        self._asyncioRunner = asyncio.Runner(debug=False, **extra)

    case._setupAsyncioRunner = setup


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--skip-tooling", action="store_true", help="leave out the modules named in python_tooling_tests")
    parser.add_argument("--plain-asyncio", action="store_true", help="asyncio debug mode off (everyday runs only)")
    parser.add_argument("--part", metavar="NAME", help="only this group of modules (python_parts in the registry, or rest)")
    parser.add_argument("--repo", default=str(ROOT), help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    repo = pathlib.Path(args.repo).resolve()
    skip = set(tooling_modules(repo)) if args.skip_tooling else set()
    if args.plain_asyncio:
        plain_asyncio()
    outside = modules_outside(repo, args.part) if args.part else set()
    suite, names = build_suite(repo, skip | outside)
    if args.part:
        print(f"Part {args.part}: " + ", ".join(names), flush=True)
    if skip:
        print("Not run (local tooling tests, selected by their own files): " + ", ".join(sorted(skip)), flush=True)
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    if not result.testsRun:
        print("no tests ran", file=sys.stderr)
        return 5
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    sys.exit(main())

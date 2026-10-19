#!/usr/bin/env python3
"""Deterministic stdin/stdout harness mirroring the LiveCodeBench check format.

`--public-only` runs only the public sample (already visible in task.md) and
never touches the hidden case, so worker sample feedback cannot leak it.
"""
import io
import pathlib
import sys

work = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/work")
public_only = "--public-only" in sys.argv[2:]
cases = [("PUBLIC", "1 2\n", "3")]
if not public_only:
    cases.append(("PRIVATE", "10 -4\n", "6"))

source = (work / "solution.py").read_text(encoding="utf-8")
try:
    code = compile(source, "solution.py", "exec")
except SyntaxError as exc:
    print(f"FAIL: syntax error in solution.py: SyntaxError: {exc}", file=sys.stderr)
    sys.exit(1)

for label, given, expected in cases:
    captured = io.StringIO()
    old_in, old_out = sys.stdin, sys.stdout
    sys.stdin, sys.stdout = io.StringIO(given), captured
    try:
        exec(code, {"__name__": "__main__"})
    finally:
        sys.stdin, sys.stdout = old_in, old_out
    actual = captured.getvalue().strip()
    if actual != expected:
        print(f"FAIL on {label} case #0: COUNTEREXAMPLE input={given!r} returned={actual!r} expected={expected!r}",
              file=sys.stderr)
        sys.exit(1)

print("SAMPLES PASS 1/1 public" if public_only else "PASS 2/2 (1 public + 1 private)")

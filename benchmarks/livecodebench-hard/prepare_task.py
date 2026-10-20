#!/usr/bin/env python3
"""Prepare all 80 Official LiveCodeBench v6 (2025) Hard tasks for pi_swarm.mjs."""
import base64
import gzip
import json
import pickle
import sys
import urllib.request
import zlib
from pathlib import Path

sys.set_int_max_str_digits(0)
sys.setrecursionlimit(50000)

ROOT = Path(__file__).resolve().parent
TASKS_ROOT = ROOT / "tasks"
MANIFEST_PATH = ROOT / "manifest.json"
LCB_V6_URL = "https://huggingface.co/datasets/livecodebench/code_generation_lite/resolve/main/test6.jsonl"

CHECK_PY_SOURCE = r'''#!/usr/bin/env python3
import base64
import copy
import gc
import gzip
import importlib.util
import io
import json
import math
import pathlib
import pickle
import signal
import sys
import time
import typing
import zlib

sys.set_int_max_str_digits(0)
sys.setrecursionlimit(300000)


class TimeLimitExceeded(Exception):
    pass


def _alarm_handler(signum, frame):
    raise TimeLimitExceeded("TimeLimitExceeded")


signal.signal(signal.SIGALRM, _alarm_handler)


class StdinWrapper:
    def __init__(self, text: str):
        self._bytes = text.encode("utf-8")
        self.buffer = io.BytesIO(self._bytes)
        self._text = io.TextIOWrapper(self.buffer, encoding="utf-8")

    def read(self, *args):
        return self._text.read(*args)

    def readline(self, *args):
        return self._text.readline(*args)

    def readlines(self, *args):
        return self._text.readlines(*args)

    def __iter__(self):
        return iter(self._text)

    def __next__(self):
        return next(self._text)


class StdoutWrapper:
    def __init__(self):
        self.buffer = io.BytesIO()
        self._text = io.TextIOWrapper(self.buffer, encoding="utf-8", write_through=True)

    def write(self, s: str):
        return self._text.write(s)

    def writelines(self, lines):
        return self._text.writelines(lines)

    def flush(self):
        self._text.flush()

    def getvalue(self) -> str:
        self._text.flush()
        return self.buffer.getvalue().decode("utf-8", errors="replace")


def preview(val, max_len: int = 220) -> str:
    s = val if isinstance(val, str) else repr(val)
    s = s.replace("\r\n", "\n")
    if len(s) <= max_len:
        return repr(s) if isinstance(val, str) else s
    head = s[: max_len - 40]
    return f"{head!r}...[len={len(s)}]"


def compare_functional(actual, expected) -> bool:
    if type(actual) is bool or type(expected) is bool:
        return type(actual) is type(expected) and actual == expected
    if isinstance(actual, (int, float)) and isinstance(expected, (int, float)):
        if isinstance(actual, int) and isinstance(expected, int):
            return actual == expected
        if math.isnan(actual) or math.isnan(expected):
            return False
        return math.isclose(float(actual), float(expected), rel_tol=1e-6, abs_tol=1e-6)
    if isinstance(actual, (list, tuple)) and isinstance(expected, (list, tuple)):
        if len(actual) != len(expected):
            return False
        return all(compare_functional(a, b) for a, b in zip(actual, expected))
    if isinstance(actual, dict) and isinstance(expected, dict):
        if set(actual.keys()) != set(expected.keys()):
            return False
        return all(compare_functional(actual[k], expected[k]) for k in expected)
    return actual == expected


def _prime_factors(n: int):
    factors = []
    d = 2
    while d * d <= n:
        if n % d == 0:
            factors.append(d)
            while n % d == 0:
                n //= d
        d += 1 if d == 2 else 2
    if n > 1:
        factors.append(n)
    return factors


def compare_stdout_exact(a_tokens, e_tokens, case_insensitive: bool = False) -> bool:
    if len(a_tokens) != len(e_tokens):
        return False
    for a, e in zip(a_tokens, e_tokens):
        if a == e or (case_insensitive and a.lower() == e.lower()):
            continue
        try:
            fa = float(a)
            fe = float(e)
            if math.isnan(fa) or math.isnan(fe):
                return False
            if not math.isclose(fa, fe, rel_tol=1e-6, abs_tol=1e-6):
                return False
        except ValueError:
            return False
    return True


def compare_stdout(actual_str: str, expected_str: str, inp_str: str = "", question_id: str = "") -> bool:
    a_tokens = actual_str.strip().split()
    e_tokens = expected_str.strip().split()
    if compare_stdout_exact(a_tokens, e_tokens, case_insensitive=(question_id == "arc192_b")):
        return True
    try:
        if question_id == "abc397_d":
            if e_tokens == ["-1"] or (len(e_tokens) == 2 and int(e_tokens[1]) <= 0):
                return a_tokens == ["-1"]
            if len(a_tokens) != 2:
                return False
            n_val = int(inp_str.strip())
            x_val, y_val = int(a_tokens[0]), int(a_tokens[1])
            return x_val > 0 and y_val > 0 and (x_val ** 3 - y_val ** 3 == n_val)
        if question_id == "arc191_c":
            inp_ints = [int(t) for t in inp_str.strip().split()]
            t_cases = inp_ints[0]
            if len(a_tokens) != 2 * t_cases:
                return False
            a_ints = [int(t) for t in a_tokens]
            for idx_t in range(t_cases):
                n_val = inp_ints[1 + idx_t]
                a_val = a_ints[2 * idx_t]
                m_val = a_ints[2 * idx_t + 1]
                if not (1 <= a_val <= 10**18 and 1 <= m_val <= 10**18):
                    return False
                if n_val == 1:
                    if (a_val - 1) % m_val != 0:
                        return False
                else:
                    if m_val <= 1 or pow(a_val, n_val, m_val) != 1:
                        return False
                    if m_val == n_val * n_val and (a_val - 1) % n_val == 0 and (a_val - 1) % m_val != 0:
                        continue
                    for p in _prime_factors(n_val):
                        if pow(a_val, n_val // p, m_val) == 1:
                            return False
            return True
        if question_id == "arc190_a":
            if e_tokens == ["-1"]:
                return a_tokens == ["-1"]
            inp_ints = [int(t) for t in inp_str.strip().split()]
            n_val, m_val = inp_ints[0], inp_ints[1]
            k_exp = int(e_tokens[0])
            act_ints = [int(t) for t in a_tokens]
            if len(act_ints) != m_val + 1 or act_ints[0] != k_exp:
                return False
            ops = act_ints[1:]
            if any(op not in (0, 1, 2) for op in ops) or sum(1 for op in ops if op > 0) != k_exp:
                return False
            diff = [0] * (n_val + 2)
            for i in range(m_val):
                l_i, r_i = inp_ints[2 + 2 * i], inp_ints[3 + 2 * i]
                if ops[i] == 1:
                    diff[l_i] += 1
                    diff[r_i + 1] -= 1
                elif ops[i] == 2:
                    diff[1] += 1
                    diff[l_i] -= 1
                    diff[r_i + 1] += 1
                    diff[n_val + 1] -= 1
            cur = 0
            for j in range(1, n_val + 1):
                cur += diff[j]
                if cur <= 0:
                    return False
            return True
        if question_id == "arc195_c":
            inp_ints = [int(t) for t in inp_str.strip().split()]
            t_cases = inp_ints[0]
            ei, ai = 0, 0
            for idx_t in range(t_cases):
                r_cnt, b_cnt = inp_ints[1 + 2 * idx_t], inp_ints[2 + 2 * idx_t]
                exp_ans = e_tokens[ei]
                ei += 1
                if exp_ans.lower() == "yes":
                    ei += 3 * (r_cnt + b_cnt)
                if ai >= len(a_tokens):
                    return False
                act_ans = a_tokens[ai]
                ai += 1
                if act_ans.lower() != exp_ans.lower():
                    return False
                if exp_ans.lower() == "yes":
                    k_tot = r_cnt + b_cnt
                    if ai + 3 * k_tot > len(a_tokens):
                        return False
                    pieces = []
                    coords = []
                    for _ in range(k_tot):
                        p_ch = a_tokens[ai]
                        r_c = int(a_tokens[ai + 1])
                        c_c = int(a_tokens[ai + 2])
                        ai += 3
                        if p_ch not in ("R", "B") or not (1 <= r_c <= 10**9 and 1 <= c_c <= 10**9):
                            return False
                        pieces.append(p_ch)
                        coords.append((r_c, c_c))
                    if pieces.count("R") != r_cnt or pieces.count("B") != b_cnt or len(set(coords)) != k_tot:
                        return False
                    for i_p in range(k_tot):
                        r1, c1 = coords[i_p]
                        r2, c2 = coords[(i_p + 1) % k_tot]
                        if pieces[i_p] == "R":
                            if abs(r1 - r2) + abs(c1 - c2) != 1:
                                return False
                        else:
                            if abs(r1 - r2) != 1 or abs(c1 - c2) != 1:
                                return False
            return ai == len(a_tokens)
        if question_id == "abc396_e":
            if e_tokens == ["-1"]:
                return a_tokens == ["-1"]
            inp_ints = [int(t) for t in inp_str.strip().split()]
            n_val, m_val = inp_ints[0], inp_ints[1]
            exp_vals = [int(t) for t in e_tokens]
            act_vals = [int(t) for t in a_tokens]
            if len(act_vals) != n_val or any(v < 0 for v in act_vals) or sum(act_vals) != sum(exp_vals):
                return False
            for i in range(m_val):
                x_i, y_i, z_i = inp_ints[2 + 3 * i], inp_ints[3 + 3 * i], inp_ints[4 + 3 * i]
                if (act_vals[x_i - 1] ^ act_vals[y_i - 1]) != z_i:
                    return False
            return True
    except Exception:
        return False
    return False


def decode_private_cases(priv_raw):
    if isinstance(priv_raw, list):
        return priv_raw
    try:
        return json.loads(priv_raw)
    except Exception:
        decompressed = zlib.decompress(base64.b64decode(priv_raw.encode("utf-8")))
        return json.loads(pickle.loads(decompressed))


def main():
    work = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/work")
    public_only = "--public-only" in sys.argv[2:]
    checks_dir = pathlib.Path(__file__).resolve().parent
    oracle_gz = checks_dir / "oracle.json.gz"
    with gzip.open(oracle_gz, "rt", encoding="utf-8") as f:
        oracle = json.load(f)

    sol_path = work / "solution.py"
    ans_path = work / "answer.txt"
    if not sol_path.is_file():
        print("FAIL: missing solution.py in workspace", file=sys.stderr)
        sys.exit(1)

    source_text = sol_path.read_text(encoding="utf-8")
    if not source_text.strip():
        print("FAIL: solution.py is empty", file=sys.stderr)
        sys.exit(1)

    pub_cases = oracle.get("public_test_cases", [])
    priv_cases = [] if public_only else decode_private_cases(oracle.get("private_test_cases", []))
    total_cases = len(pub_cases) + len(priv_cases)
    testtype = oracle.get("testtype", "stdin")
    func_name = oracle.get("func_name")
    question_id = str(oracle.get("question_id", ""))
    del oracle
    gc.collect()

    per_case_timeout = max(3.5, min(6.0, 22.0 / max(1, total_cases)))
    overall_start = time.monotonic()

    if testtype == "functional":
        try:
            code_obj = compile(source_text, str(sol_path), "exec")
        except Exception as exc:
            print(f"FAIL: syntax error in solution.py: {exc.__class__.__name__}: {exc}", file=sys.stderr)
            sys.exit(1)

        mod_globals = {"__name__": "solution", "__file__": str(sol_path)}
        for k in dir(typing):
            if not k.startswith("_"):
                mod_globals[k] = getattr(typing, k)
        try:
            signal.setitimer(signal.ITIMER_REAL, 3.0)
            exec(code_obj, mod_globals)
        except Exception as exc:
            signal.setitimer(signal.ITIMER_REAL, 0.0)
            print(f"FAIL: importing solution.py raised {exc.__class__.__name__}: {exc}", file=sys.stderr)
            sys.exit(1)
        finally:
            signal.setitimer(signal.ITIMER_REAL, 0.0)

        sol_cls = mod_globals.get("Solution")
        fn = None
        if sol_cls is not None:
            sol_inst = sol_cls()
            fn = getattr(sol_inst, func_name, None)
        if fn is None:
            fn = mod_globals.get(func_name)
        if not callable(fn):
            print(f"FAIL: missing Solution.{func_name} (or top-level {func_name}) in solution.py", file=sys.stderr)
            sys.exit(1)

        for label, cases in [("PUBLIC", pub_cases), ("PRIVATE", priv_cases)]:
            for idx, case in enumerate(cases):
                if time.monotonic() - overall_start > 23.0:
                    print(
                        f"FAIL on {label} case #{idx}: Cumulative runtime > 23.0s across test suite — optimize asymptotic time complexity",
                        file=sys.stderr,
                    )
                    sys.exit(1)
                args = [json.loads(line) for line in case["input"].splitlines() if line.strip()]
                expected = json.loads(case["output"])
                if sol_cls is not None:
                    fn = getattr(sol_cls(), func_name)
                try:
                    signal.setitimer(signal.ITIMER_REAL, per_case_timeout)
                    actual = fn(*copy.deepcopy(args))
                except TimeLimitExceeded:
                    signal.setitimer(signal.ITIMER_REAL, 0.0)
                    print(
                        f"FAIL on {label} case #{idx}: TimeLimitExceeded (>{per_case_timeout:.2f}s) with args={preview(args)} expected={preview(expected)} — optimize time complexity",
                        file=sys.stderr,
                    )
                    sys.exit(1)
                except Exception as exc:
                    signal.setitimer(signal.ITIMER_REAL, 0.0)
                    print(
                        f"FAIL on {label} case #{idx}: raised {exc.__class__.__name__}: {exc} with args={preview(args)}",
                        file=sys.stderr,
                    )
                    sys.exit(1)
                finally:
                    signal.setitimer(signal.ITIMER_REAL, 0.0)

                if not compare_functional(actual, expected):
                    print(
                        f"FAIL on {label} case #{idx}: COUNTEREXAMPLE args={preview(args)} returned={preview(actual)} expected={preview(expected)}",
                        file=sys.stderr,
                    )
                    sys.exit(1)
                del args, expected, actual
                gc.collect()
    else:
        try:
            code_obj = compile(source_text, str(sol_path), "exec")
        except Exception as exc:
            print(f"FAIL: syntax error in solution.py: {exc.__class__.__name__}: {exc}", file=sys.stderr)
            sys.exit(1)

        orig_stdin = sys.stdin
        orig_stdout = sys.stdout
        orig_argv = sys.argv[:]
        for label, cases in [("PUBLIC", pub_cases), ("PRIVATE", priv_cases)]:
            for idx, case in enumerate(cases):
                if time.monotonic() - overall_start > 23.0:
                    sys.stdin = orig_stdin
                    sys.stdout = orig_stdout
                    print(
                        f"FAIL on {label} case #{idx}: Cumulative runtime > 23.0s across test suite — optimize asymptotic time complexity",
                        file=sys.stderr,
                    )
                    sys.exit(1)
                inp = case["input"]
                expected = case["output"]
                stdin_wrap = StdinWrapper(inp)
                stdout_wrap = StdoutWrapper()
                run_globals = {
                    "__name__": "__main__",
                    "__file__": str(sol_path),
                    "__builtins__": __builtins__,
                }
                sys.stdin = stdin_wrap
                sys.stdout = stdout_wrap
                sys.argv = [str(sol_path)]
                try:
                    signal.setitimer(signal.ITIMER_REAL, per_case_timeout)
                    exec(code_obj, run_globals)
                except SystemExit as sysexit:
                    if sysexit.code not in (None, 0):
                        signal.setitimer(signal.ITIMER_REAL, 0.0)
                        sys.stdin = orig_stdin
                        sys.stdout = orig_stdout
                        print(
                            f"FAIL on {label} case #{idx}: non-zero SystemExit({sysexit.code}) on input={preview(inp)}",
                            file=sys.stderr,
                        )
                        sys.exit(1)
                except TimeLimitExceeded:
                    signal.setitimer(signal.ITIMER_REAL, 0.0)
                    sys.stdin = orig_stdin
                    sys.stdout = orig_stdout
                    print(
                        f"FAIL on {label} case #{idx}: TimeLimitExceeded (>{per_case_timeout:.2f}s) on input={preview(inp)} expected={preview(expected)} — optimize time complexity",
                        file=sys.stderr,
                    )
                    sys.exit(1)
                except Exception as exc:
                    signal.setitimer(signal.ITIMER_REAL, 0.0)
                    sys.stdin = orig_stdin
                    sys.stdout = orig_stdout
                    print(
                        f"FAIL on {label} case #{idx}: raised {exc.__class__.__name__}: {exc} on input={preview(inp)}",
                        file=sys.stderr,
                    )
                    sys.exit(1)
                finally:
                    signal.setitimer(signal.ITIMER_REAL, 0.0)
                    sys.stdin = orig_stdin
                    sys.stdout = orig_stdout
                    sys.argv = orig_argv
                    run_globals.clear()
                    gc.collect()

                actual_out = stdout_wrap.getvalue()
                if not compare_stdout(actual_out, expected, inp, question_id):
                    print(
                        f"FAIL on {label} case #{idx}: COUNTEREXAMPLE input={preview(inp)} returned={preview(actual_out.strip())} expected={preview(expected.strip())}",
                        file=sys.stderr,
                    )
                    sys.exit(1)

    if not public_only and (not ans_path.is_file() or not ans_path.read_text(encoding="utf-8").strip()):
        print("FAIL: missing or empty answer.txt in workspace", file=sys.stderr)
        sys.exit(1)

    if public_only:
        print(f"SAMPLES PASS {len(pub_cases)}/{len(pub_cases)} public")
    else:
        print(f"PASS {total_cases}/{total_cases} ({len(pub_cases)} public + {len(priv_cases)} private)")


if __name__ == "__main__":
    main()
'''


def decode_private_count(priv_raw: str) -> int:
    try:
        return len(json.loads(priv_raw))
    except Exception:
        decompressed = zlib.decompress(base64.b64decode(priv_raw.encode("utf-8")))
        return len(json.loads(pickle.loads(decompressed)))


def sanitize_latex_to_ascii(text: str) -> str:
    import re
    # Fix any artifacts from earlier non-longest-first replacements
    text = text.replace("<=q", "<=").replace(">=q", ">=").replace(" = *s = ", " = ... = ").replace(" *s ", " ... ")
    text = re.sub(r"\\(?:text|mathrm|textbf|textit|mathtt)\{([^{}]*)\}", r"\1", text)
    text = re.sub(r"\\(?:frac|dfrac)\{([^{}]*)\}\{([^{}]*)\}", r"(\1)/(\2)", text)
    text = re.sub(r"\\binom\{([^{}]*)\}\{([^{}]*)\}", r"C(\1, \2)", text)
    text = re.sub(r"\\sqrt\{([^{}]*)\}", r"sqrt(\1)", text)
    replacements = [
        (r"\displaystyle", ""),
        (r"\subseteq", "subseteq"),
        (r"\subset", "subset"),
        (r"\setminus", "setdiff"),
        (r"\rightarrow", "->"),
        (r"\leftarrow", "<-"),
        (r"\leftrightarrow", "<->"),
        (r"\Rightarrow", "=>"),
        (r"\Leftrightarrow", "<=>"),
        (r"\lfloor", "floor("),
        (r"\rfloor", ")"),
        (r"\lceil", "ceil("),
        (r"\rceil", ")"),
        (r"\lbrace", "{"),
        (r"\rbrace", "}"),
        (r"\lvert", "|"),
        (r"\rvert", "|"),
        (r"\notin", "not in"),
        (r"\cdots", "..."),
        (r"\ldots", "..."),
        (r"\vdots", "..."),
        (r"\dots", "..."),
        (r"\times", "*"),
        (r"\cdot", "*"),
        (r"\oplus", "XOR"),
        (r"\bmod", "mod"),
        (r"\pmod", "mod"),
        (r"\leq", "<="),
        (r"\geq", ">="),
        (r"\neq", "!="),
        (r"\le", "<="),
        (r"\ge", ">="),
        (r"\ne", "!="),
        (r"\to", "->"),
        (r"\sum", "sum"),
        (r"\prod", "prod"),
        (r"\gcd", "gcd"),
        (r"\min", "min"),
        (r"\max", "max"),
        (r"\in", "in"),
        (r"\left", ""),
        (r"\right", ""),
        (r"\Bigg", ""),
        (r"\bigg", ""),
        (r"\Big", ""),
        (r"\big", ""),
        (r"\{", "{"),
        (r"\}", "}"),
        (r"\,", " "),
        (r"\;", " "),
        (r"\:", " "),
        (r"\!", ""),
    ]
    for old, new in replacements:
        text = text.replace(old, new)
    return text



def build_task_md(idx: int, row: dict, testtype: str, func_name: str | None) -> str:
    task_id = f"LCB/{idx}"
    qid = row["question_id"]
    title = row["question_title"]
    platform = row["platform"]
    content = sanitize_latex_to_ascii(row["question_content"].strip())
    starter = (row.get("starter_code") or "").strip()

    if testtype == "functional":
        interface_section = (
            f"## Required Interface (`functional` — `{platform}`)\n"
            f"Implement the method `{func_name}` inside `class Solution:` in `solution.py` matching the exact starter signature below:\n\n"
            f"```python\nfrom typing import *\n\n{starter}\n```\n\n"
            f"## Requirements\n"
            f"1. Keep `class Solution:` and the exact method name `{func_name}` in `solution.py`.\n"
            f"2. Ensure your algorithm's time and space complexity satisfies the maximum constraints in the problem statement.\n"
            f"3. Create `answer.txt` with a short explanation of your algorithm and its time/space complexity.\n"
            f"4. Use plain ASCII math (`<=`, `>=`, `*`, `sum`, `prod`, `in`) in all JSON/text responses—never write unescaped LaTeX backslashes.\n"
        )
    else:
        interface_section = (
            f"## Required Interface (`stdin/stdout` — `{platform}`)\n"
            f"Write a complete Python 3 program in `solution.py` that reads input from standard input (`sys.stdin`) and prints the result to standard output (`sys.stdout`).\n\n"
            f"## Requirements\n"
            f"1. `solution.py` will be executed directly (`__name__ == \"__main__\"`) with each test case supplied via `sys.stdin`.\n"
            f"2. Ensure your algorithm's time and space complexity satisfies the maximum constraints in the problem statement (avoid O(N^2) brute force when N >= 10^4).\n"
            f"3. Create `answer.txt` with a short explanation of your algorithm and its time/space complexity.\n"
            f"4. Use plain ASCII math (`<=`, `>=`, `*`, `sum`, `prod`, `in`) in all JSON/text responses—never write unescaped LaTeX backslashes.\n"
        )

    return (
        f"# Official LiveCodeBench v6 (Hard) Task: {task_id} (`{platform}:{qid}` — {title})\n\n"
        f"{content}\n\n"
        f"{interface_section}"
    )


def prepare_all():
    TASKS_ROOT.mkdir(parents=True, exist_ok=True)
    print(f"Streaming LiveCodeBench v6 from {LCB_V6_URL} ...")
    raw_hard_rows = []
    req = urllib.request.Request(LCB_V6_URL)
    with urllib.request.urlopen(req, timeout=60) as resp:
        for line in resp:
            row = json.loads(line)
            if row.get("difficulty") == "hard":
                raw_hard_rows.append((len(line), row["question_id"], row))

    # Sort deterministically by (raw_bytes, question_id) so compact Hard tasks run first
    raw_hard_rows.sort(key=lambda item: (item[0], item[1]))
    manifest = []

    for idx, (raw_bytes, qid, row) in enumerate(raw_hard_rows):
        slug = f"LCB_{idx}"
        task_id = f"LCB/{idx}"
        task_dir = TASKS_ROOT / slug
        workspace_dir = task_dir / "workspace"
        checks_dir = task_dir / "checks"
        workspace_dir.mkdir(parents=True, exist_ok=True)
        checks_dir.mkdir(parents=True, exist_ok=True)

        pub_cases = json.loads(row["public_test_cases"])
        priv_count = decode_private_count(row["private_test_cases"])
        meta = (
            json.loads(row["metadata"])
            if isinstance(row.get("metadata"), str) and row["metadata"].strip()
            else (row.get("metadata") or {})
        )
        func_name = meta.get("func_name")
        testtype = "functional" if (row["platform"] == "leetcode" or func_name) else "stdin"

        task_md = build_task_md(idx, row, testtype, func_name)
        (workspace_dir / "task.md").write_text(task_md, encoding="utf-8")

        starter = (row.get("starter_code") or "").strip()
        sol_file = workspace_dir / "solution.py"
        if testtype == "functional" and starter:
            sol_file.write_text(f"from typing import *\n\n{starter}\n        pass\n", encoding="utf-8")
        else:
            sol_file.write_text("import sys\n\ndef solve():\n    pass\n\nif __name__ == '__main__':\n    solve()\n", encoding="utf-8")

        ans_file = workspace_dir / "answer.txt"
        ans_file.write_text(
            f"LiveCodeBench v6 Hard solution for {task_id} ({row['platform']}:{qid} - {row['question_title']}).\n",
            encoding="utf-8",
        )

        check_json = {
            "image": "python:3.11-slim",
            "files": "./checks",
            "command": ["python3", "-B", "/checks/check.py", "/work"],
            "samples": {
                "command": ["python3", "-B", "/checks/check.py", "/work", "--public-only"],
                "maxCallsPerRevision": 3,
            },
            "timeoutMs": 30000,
        }
        (task_dir / "check.json").write_text(json.dumps(check_json, indent=2) + "\n", encoding="utf-8")

        check_py_path = checks_dir / "check.py"
        check_py_path.write_text(CHECK_PY_SOURCE, encoding="utf-8")
        check_py_path.chmod(0o755)

        oracle_payload = {
            "index": idx,
            "task_id": task_id,
            "slug": slug,
            "question_id": qid,
            "question_title": row["question_title"],
            "platform": row["platform"],
            "contest_id": row.get("contest_id"),
            "contest_date": row.get("contest_date"),
            "difficulty": row.get("difficulty"),
            "testtype": testtype,
            "func_name": func_name,
            "public_count": len(pub_cases),
            "private_count": priv_count,
            "public_test_cases": pub_cases,
            "private_test_cases": row["private_test_cases"],
        }
        oracle_gz_path = checks_dir / "oracle.json.gz"
        compressed = gzip.compress(json.dumps(oracle_payload).encode("utf-8"), compresslevel=6)
        oracle_gz_path.write_bytes(compressed)

        manifest.append(
            {
                "index": idx,
                "task_id": task_id,
                "slug": slug,
                "question_id": qid,
                "question_title": row["question_title"],
                "platform": row["platform"],
                "contest_date": row.get("contest_date"),
                "testtype": testtype,
                "func_name": func_name,
                "public_cases": len(pub_cases),
                "private_cases": priv_count,
                "total_cases": len(pub_cases) + priv_count,
                "oracle_gz_bytes": len(compressed),
            }
        )

    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    total_mb = sum(m["oracle_gz_bytes"] for m in manifest) / (1024 * 1024)
    print(f"Prepared {len(manifest)} LiveCodeBench v6 Hard tasks in {TASKS_ROOT} ({total_mb:.2f} MB gzipped oracle data).")


if __name__ == "__main__":
    prepare_all()

"""Pilot-only trusted outer assertions. This module never imports candidate code."""
import ast
import hashlib
import json
import re
import stat
import sys
from pathlib import Path

FOLDER = Path(__file__).resolve().parent
SCOPE_FIELDS = ("caseId", "treeId", "branchId", "revisionId", "taskSha256",
                "artifactSha256", "catalogSha256", "checkerSha256")


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def file_hash(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def fingerprint(directory):
    """Same path/mode/type/size/content fingerprint used by the frozen JS harness."""
    directory = Path(directory)
    h = hashlib.sha256()

    def visit(current):
        for path in sorted(current.iterdir(), key=lambda p: p.name):
            info = path.lstat()
            kind = "dir" if stat.S_ISDIR(info.st_mode) else "file"
            if not stat.S_ISDIR(info.st_mode) and not stat.S_ISREG(info.st_mode):
                raise ValueError("Frozen artifacts must be regular files/directories")
            row = [str(path.relative_to(directory)), info.st_mode & 0o777,
                   kind, info.st_size if kind == "file" else 0]
            h.update((json.dumps(row, separators=(",", ":"), ensure_ascii=False) + "\n").encode())
            if kind == "dir":
                visit(path)
            else:
                h.update(path.read_bytes())

    visit(directory)
    return h.hexdigest()


def typed(value):
    """Validate lossless child values, including wrong-but-well-formed result types."""
    if not isinstance(value, dict) or not isinstance(value.get("type"), str):
        return False
    kind = value["type"]
    if kind == "int":
        return set(value) == {"type", "value"} and isinstance(value["value"], str) and bool(re.fullmatch(r"0|-?[1-9][0-9]*", value["value"]))
    if kind in ("list", "tuple"):
        return set(value) == {"type", "items"} and isinstance(value["items"], list) and all(typed(x) for x in value["items"])
    if kind == "bool":
        return set(value) == {"type", "value"} and type(value["value"]) is bool
    if kind == "str":
        return set(value) == {"type", "value"} and isinstance(value["value"], str)
    if kind == "none":
        return set(value) == {"type"}
    if kind == "unsupported":
        return set(value) == {"type", "pythonType", "repr"} and all(isinstance(value[x], str) for x in ("pythonType", "repr"))
    return False


def error_shape(value):
    return isinstance(value, dict) and set(value) == {"type", "message"} and all(isinstance(x, str) for x in value.values())


def evaluate_records(catalog, stdout, exit_code, *, output_limited=False, execution_error=None):
    """A zero process exit or a printed PASS cannot substitute for catalog completion."""
    required = len(catalog)
    result = {"status": "UNKNOWN", "completed": 0, "required": required,
              "completionErrors": [], "failures": [], "outcomes": []}
    problems = result["completionErrors"]
    if output_limited:
        problems.append("Child output exceeded configured limit")
    if execution_error:
        problems.append("Execution failure: " + str(execution_error))
    if exit_code != 0:
        problems.append("Child did not exit successfully")
    expected = {x["caseId"]: x for x in catalog}
    if len(expected) != required or not required:
        problems.append("Outer catalog must have nonempty unique case IDs")
    try:
        data = json.loads(stdout)
    except (ValueError, TypeError):
        problems.append("Child did not return exactly one complete JSON envelope")
        return result
    if (not isinstance(data, dict) or type(data.get("schemaVersion")) is not int or data.get("schemaVersion") != 1
            or data.get("complete") is not True or not isinstance(data.get("rows"), list)
            or "loadException" not in data):
        problems.append("Child envelope is incomplete or invalid")
        return result
    load_error = data.get("loadException")
    if load_error is not None and not error_shape(load_error):
        problems.append("Invalid module-load exception record")
    seen = set()
    for row in data["rows"]:
        if not isinstance(row, dict) or set(row) != {"caseId", "invoked", "actual", "postArgs", "exception"}:
            problems.append("Invalid result row shape")
            continue
        case_id = row["caseId"]
        if not isinstance(case_id, str) or case_id not in expected:
            problems.append("Unexpected result case ID")
            continue
        if case_id in seen:
            problems.append("Duplicate result case ID: " + case_id)
            continue
        seen.add(case_id)
        entry = expected[case_id]
        exception = row["exception"]
        valid = type(row["invoked"]) is bool and isinstance(row["postArgs"], list) and all(typed(x) for x in row["postArgs"])
        if exception is not None:
            valid = valid and error_shape(exception) and row["actual"] is None
            valid = valid and (row["invoked"] or (load_error is not None and exception == load_error))
        else:
            valid = valid and row["invoked"] and load_error is None and typed(row["actual"])
        if not valid:
            problems.append("Incomplete/invalid result for " + case_id)
            continue
        result["completed"] += 1
        mismatch = []
        if exception:
            mismatch.append("module_load_exception" if not row["invoked"] else "execution_exception")
        elif row["actual"] != entry["expected"]:
            mismatch.append("wrong_result_or_type")
        if row["postArgs"] != entry["args"]:
            mismatch.append("input_mutated")
        outcome = {"caseId": case_id, "invoked": row["invoked"], "actual": row["actual"],
                   "postArgs": row["postArgs"], "exception": exception, "passed": not mismatch}
        result["outcomes"].append(outcome)
        if mismatch:
            result["failures"].append({"caseId": case_id, "family": entry.get("family"),
                                       "input": entry["args"], "expected": entry["expected"],
                                       "actual": row["actual"], "postArgs": row["postArgs"],
                                       "exception": exception, "invoked": row["invoked"], "criteria": mismatch})
    missing = set(expected) - seen
    if missing:
        problems.append("Missing result IDs: " + ",".join(sorted(missing)))
    if result["completed"] != required:
        problems.append("Required result catalog was not completed")
    result["outcomes"].sort(key=lambda x: x["caseId"])
    if not problems:
        result["status"] = "FAIL" if result["failures"] else "PASS"
    return result


def checker_hash():
    start = json.loads((FOLDER / "starting-state.json").read_text())
    files = {name: file_hash(FOLDER / name) for name in ("evaluator.py", "child.py", "execute.py")}
    return digest({"files": files, "configuration": start["checkerConfiguration"],
                   "dockerImageId": start["dockerImageId"]})


def make_scope(item, catalog, *, suite="qualifying"):
    workspace = Path(item["workspace"])
    return {"caseId": item["id"], **item["identity"],
            "taskSha256": file_hash(workspace / "task.md"),
            "artifactSha256": fingerprint(workspace),
            "catalogSha256": digest({"suite": suite, "catalog": catalog}),
            "checkerSha256": checker_hash()}


def source_observations(item, suite):
    workspace = Path(item["workspace"])
    task = (workspace / "task.md").read_text()
    source = (workspace / "solution.py").read_text()
    failures = []
    requires_answer = "answer.txt" in task
    if requires_answer and (not (workspace / "answer.txt").is_file() or not (workspace / "answer.txt").read_text().strip()):
        failures.append({"caseId": "source:answer", "criteria": ["missing_required_explanation"], "invoked": False})
    imports = []
    try:
        tree = ast.parse(source)
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                imports.extend(alias.name.split(".")[0] for alias in node.names)
            elif isinstance(node, ast.ImportFrom):
                if node.level:
                    failures.append({"caseId": "source:imports", "criteria": ["unresolved_relative_import"], "invoked": False})
                imports.append((node.module or "").split(".")[0])
        unsupported = sorted(set(imports) - sys.stdlib_module_names - {"__future__"})
        if unsupported:
            failures.append({"caseId": "source:imports", "criteria": ["non_stdlib_import"], "modules": unsupported, "invoked": False})
    except SyntaxError:
        # The child records the actual SyntaxError; never pretend it invoked the function.
        pass
    return {"requiredExplanation": requires_answer, "importRoots": sorted(set(imports)),
            "stdlibConstraint": "static imports inspected; no general hostile-code guarantee",
            "intervalComplexity": "fixed source inspected plus huge-endpoint catalog; not a universal complexity proof" if "subtract_intervals" in task else None}, failures


def seal(receipt):
    receipt["sha256"] = digest({k: v for k, v in receipt.items() if k != "sha256"})
    return receipt


def evaluate_case(item, catalog, execution, *, scope=None, suite="qualifying"):
    before = scope or make_scope(item, catalog, suite=suite)
    result = evaluate_records(catalog, execution.get("stdout", ""), execution.get("exitCode"),
                              output_limited=execution.get("outputLimited", False), execution_error=execution.get("error"))
    after = make_scope(item, catalog, suite=suite)
    if after != before or before["artifactSha256"] != item.get("artifactSha256", before["artifactSha256"]):
        result["completionErrors"].append("Task/artifact/check/catalog binding changed")
        result["status"] = "UNKNOWN"
    observations, failures = source_observations(item, suite)
    result["failures"].extend(failures)
    if failures and result["status"] == "PASS":
        result["status"] = "FAIL"
    result.update({"schemaVersion": 1, "scope": before, "scopeAfter": after,
                   "suite": suite, "sourceObservations": observations,
                   "execution": execution, "evidenceIntegrity": before == after,
                   "childTextTrust": "Untrusted diagnostics; hashes bind provenance, not explanation truth"})
    return seal(result)


def decide(scope, receipt, review):
    problems = []
    if not isinstance(receipt, dict):
        return {"current": "UNKNOWN", "candidate": "UNKNOWN", "integrityErrors": ["Missing receipt"]}
    if receipt.get("sha256") != digest({k: v for k, v in receipt.items() if k != "sha256"}):
        problems.append("Receipt digest mismatch")
    if set(scope) != set(SCOPE_FIELDS) or receipt.get("scope") != scope or receipt.get("scopeAfter") != scope or receipt.get("evidenceIntegrity") is not True:
        problems.append("Stale, foreign or changed evidence scope")
    status = receipt.get("status")
    if status == "PASS" and (receipt.get("required", 0) <= 0 or receipt.get("completed") != receipt.get("required") or receipt.get("completionErrors") or receipt.get("failures")):
        problems.append("PASS receipt lacks complete passing checks")
    if status == "PASS":
        outcomes = receipt.get("outcomes")
        if (not isinstance(outcomes, list) or len(outcomes) != receipt.get("required")
                or any(not isinstance(x, dict) or not isinstance(x.get("caseId"), str)
                       or x.get("passed") is not True or x.get("invoked") is not True
                       or x.get("exception") is not None or not typed(x.get("actual"))
                       or not isinstance(x.get("postArgs"), list) or not all(typed(y) for y in x["postArgs"])
                       for x in outcomes)
                or len({x.get("caseId") for x in outcomes}) != len(outcomes)):
            problems.append("PASS receipt lacks complete unique successful outcomes")
    if problems:
        return {"current": "UNKNOWN", "candidate": "UNKNOWN", "integrityErrors": problems}
    candidate = "WOULD_ACCEPT" if status == "PASS" else "REJECT" if status == "FAIL" else "UNKNOWN"
    review = review or {}
    identity = {k: scope[k] for k in ("treeId", "branchId", "revisionId")}
    valid_review = not any(review.get(k) for k in ("formatError", "ambiguous", "protocolFailure")) and review.get("decision") in ("ACCEPT", "REJECT", "UNKNOWN")
    valid_review = valid_review and isinstance(review.get("evidence"), list) and all(isinstance(x, str) and x.strip() for x in review["evidence"])
    valid_review = valid_review and isinstance(review.get("blockers"), list) and all(isinstance(x, str) and x.strip() for x in review["blockers"])
    if review.get("decision") == "ACCEPT":
        valid_review = valid_review and bool(review.get("evidence")) and not review.get("blockers")
    # Match the existing parser's flat identities; an explicit wrapper is also accepted.
    supplied_identity = review.get("identity", {k: review.get(k) for k in identity})
    valid_review = valid_review and supplied_identity == identity and review.get("artifactSha256") == scope["artifactSha256"]
    if "scope" in review:
        valid_review = valid_review and review["scope"] == scope
    current = "ACCEPT" if status == "PASS" and valid_review and review["decision"] == "ACCEPT" else "REJECT" if status == "FAIL" or (valid_review and review["decision"] == "REJECT") else "UNKNOWN"
    return {"current": current, "candidate": candidate, "integrityErrors": []}

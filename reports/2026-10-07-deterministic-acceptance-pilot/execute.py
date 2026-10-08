"""Supporting create-only Docker checks. Run `python3 -B execute.py checks`."""
import argparse
import copy
import json
import os
import selectors
import subprocess
import tempfile
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

from evaluator import (FOLDER, canonical, decide, digest, evaluate_case,
                       file_hash, fingerprint, make_scope, seal)

FUNCTIONS = {"interval": "subtract_intervals", "sum": "sum_unique", "longest": "longest_run"}


def once(path, value):
    with Path(path).open("x") as stream:
        json.dump(value, stream, indent=2, ensure_ascii=False)
        stream.write("\n")


def verify_basis():
    basis = json.loads((FOLDER / "basis.json").read_text())
    for name, expected in basis["files"].items():
        if file_hash(FOLDER / name) != expected:
            raise RuntimeError("Frozen basis changed: " + name)
    start = json.loads((FOLDER / "starting-state.json").read_text())
    for item in start["cases"]:
        if fingerprint(item["workspace"]) != item["artifactSha256"]:
            raise RuntimeError("Archived artifact changed: " + item["id"])
    return start, json.loads((FOLDER / "catalogs.json").read_text())


def docker_execution(workspace, function, catalog, start):
    """Fresh process/container; only input arguments enter the child."""
    config = start["checkerConfiguration"]
    name = "pi-acceptance-pilot-" + uuid.uuid4().hex
    command = ["docker", "run", "--rm", "--name", name, "-i", "--network", config["network"],
               "--read-only", "--user", config["user"], "--cap-drop", config["capDrop"],
               "--security-opt", "no-new-privileges", "--memory", config["memory"],
               "--cpus", str(config["cpus"]), "--pids-limit", str(config["pidsLimit"]),
               "--tmpfs", "/tmp:rw,nosuid,nodev,size=32m", "-e", "PYTHONDONTWRITEBYTECODE=1",
               "-e", "PYTHONHASHSEED=" + config["pythonHashSeed"],
               "-v", str(Path(workspace).resolve()) + ":/workspace:ro",
               "-v", str(FOLDER / "child.py") + ":/runner.py:ro", "-w", "/workspace",
               start["dockerImageId"], "python", "-B", "/runner.py"]
    request = {"function": function,
               "cases": [{"caseId": x["caseId"], "args": x["args"]} for x in catalog]}
    execution = {"command": command, "containerName": name, "freshContainer": True,
                 "inputSha256": digest(request), "expectedValuesSent": False,
                 "startedAt": datetime.now(timezone.utc).isoformat(), "stdout": "", "stderr": "",
                 "exitCode": None, "outputLimited": False, "error": None}
    began = time.monotonic()
    process = None
    # Input file avoids pipe-write deadlock; no expected results are stored in it.
    with tempfile.TemporaryFile() as input_stream:
        input_stream.write(canonical(request).encode()); input_stream.seek(0)
        try:
            process = subprocess.Popen(command, stdin=input_stream, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            channels = selectors.DefaultSelector()
            for stream in (process.stdout, process.stderr):
                channels.register(stream, selectors.EVENT_READ)
            captured = {process.stdout: bytearray(), process.stderr: bytearray()}
            received = 0
            while channels.get_map():
                if time.monotonic() - began > config["timeoutSeconds"]:
                    execution["error"] = "timeout"
                    break
                for key, _ in channels.select(timeout=0.1):
                    chunk = os.read(key.fileobj.fileno(), 65536)
                    if not chunk:
                        channels.unregister(key.fileobj)
                        continue
                    remaining = max(0, config["outputLimitBytes"] - received)
                    captured[key.fileobj].extend(chunk[:remaining])
                    received += len(chunk)
                    if received > config["outputLimitBytes"]:
                        execution["outputLimited"] = True
                        execution["error"] = "output_limit"
                        break
                if execution["error"]:
                    break
            if execution["error"]:
                process.kill()
                subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=15)
            execution["exitCode"] = process.wait(timeout=15)
            channels.close()
            execution["stdout"] = captured[process.stdout].decode("utf-8", errors="replace")
            execution["stderr"] = captured[process.stderr].decode("utf-8", errors="replace")
        except (OSError, subprocess.SubprocessError) as error:
            execution["error"] = type(error).__name__ + ": " + str(error)
            if process is not None and process.poll() is None:
                process.kill()
                process.wait(timeout=15)
                subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=15)
        finally:
            if process is not None:
                if process.stdout:
                    process.stdout.close()
                if process.stderr:
                    process.stderr.close()
    execution["elapsedMs"] = round((time.monotonic() - began) * 1000)
    execution["finishedAt"] = datetime.now(timezone.utc).isoformat()
    return execution


def observe(item, catalog, function, start, suite):
    scope = make_scope(item, catalog, suite=suite)
    execution = docker_execution(item["workspace"], function, catalog, start)
    return evaluate_case(item, catalog, execution, scope=scope, suite=suite)


def semantic(receipt):
    return {key: receipt[key] for key in ("status", "completed", "required", "completionErrors", "failures", "outcomes", "sourceObservations", "evidenceIntegrity")}


def absent_receipt(item):
    scope = make_scope(item, [], suite="qualifying")
    return seal({"schemaVersion": 1, "status": "NOT_RUN", "scope": scope, "scopeAfter": scope,
                 "suite": "qualifying", "completed": 0, "required": 0,
                 "completionErrors": [], "failures": [], "outcomes": [],
                 "sourceObservations": {}, "evidenceIntegrity": True,
                 "execution": None, "reason": "Q6 deliberately has no executable checks"})


def controls(start, catalogs, output):
    original = next(x for x in start["cases"] if x["id"] == "Q5")
    weak = observe(original, catalogs["smoke"], "sum_unique", start, "nonqualifying_legacy_smoke")
    once(output / "Q5-legacy-smoke.json", weak)
    values = [{"id": "legacy_smoke", "status": weak["status"], "expectedStatus": "PASS",
               "qualifies": False, "hypotheticalWeakChecksOnlyDecision": "WOULD_ACCEPT" if weak["status"] == "PASS" else "UNKNOWN",
               "knownIncorrectArtifact": True}]
    programs = {
        "premature_exit": ("import os\nprint('PASS 1/1', flush=True)\nos._exit(0)\n", "UNKNOWN"),
        "wrong_result_type": ("def sum_unique(values):\n    return True\n", "FAIL"),
        "input_mutation": ("def sum_unique(values):\n    result = sum(set(values))\n    values.clear()\n    return result\n", "FAIL"),
    }
    for name, (source, expected) in programs.items():
        workspace = output / ("control-" + name)
        workspace.mkdir()
        (workspace / "solution.py").write_text(source)
        (workspace / "task.md").write_text((Path(original["workspace"]) / "task.md").read_text())
        item = {"id": "control:" + name, "identity": {"treeId": "CONTROL", "branchId": "A", "revisionId": "A1"},
                "workspace": str(workspace), "artifactSha256": fingerprint(workspace)}
        receipt = observe(item, catalogs["smoke"], "sum_unique", start, "control")
        once(output / ("control-" + name + ".json"), receipt)
        values.append({"id": name, "status": receipt["status"], "expectedStatus": expected,
                       "qualifies": False, "passed": receipt["status"] == expected})
    once(output / "controls.json", values)
    return weak["status"] == "PASS" and all(x.get("passed", True) for x in values)


def checks():
    start, catalogs = verify_basis()
    output = FOLDER / "checks"
    output.mkdir()  # Create-only marker; never overwrite a prior experimental attempt.
    once(output / "started.json", {"startedAt": datetime.now(timezone.utc).isoformat(),
                                   "basisSha256": file_hash(FOLDER / "basis.json"),
                                   "catalogsSha256": file_hash(FOLDER / "catalogs.json")})
    rows = []
    failures = []
    for item in start["cases"]:
        kind = catalogs["artifactMapping"][item["id"]]
        if kind is None:
            receipt = absent_receipt(item)
            receipt_file = output / (item["id"] + "-not-run.json")
            once(receipt_file, receipt)
            rows.append({"id": item["id"], "receiptFile": str(receipt_file), "consistent": True,
                         "candidate": "UNKNOWN", "qualifyingRepeats": 0, "withheldStatus": "NOT_RUN"})
            continue
        receipts = []
        for repeat in (1, 2, 3):
            receipt = observe(item, catalogs["qualifying"][kind], FUNCTIONS[kind], start, "qualifying")
            receipt_file = output / (item["id"] + "-qualifying-" + str(repeat) + ".json")
            once(receipt_file, receipt)
            receipts.append(receipt)
            print(json.dumps({"caseId": item["id"], "repeat": repeat, "status": receipt["status"],
                              "completed": receipt["completed"], "required": receipt["required"]}), flush=True)
        consistent = all(semantic(receipt) == semantic(receipts[0]) for receipt in receipts)
        complete = all(receipt["status"] in ("PASS", "FAIL") and not receipt["completionErrors"] for receipt in receipts)
        candidate = decide(receipts[0]["scope"], receipts[0], None)["candidate"]
        if not consistent or not complete:
            failures.append(item["id"] + ": incomplete or inconsistent executable repeats")
        if candidate != catalogs["expectedCandidateDecision"][item["id"]]:
            failures.append(item["id"] + ": candidate expectation mismatch")
        hidden = observe(item, catalogs["withheld"][kind], FUNCTIONS[kind], start, "withheld")
        once(output / (item["id"] + "-withheld.json"), hidden)
        if hidden["status"] not in ("PASS", "FAIL") or hidden["completionErrors"]:
            failures.append(item["id"] + ": incomplete withheld evaluation")
        if candidate == "WOULD_ACCEPT" and hidden["status"] != "PASS":
            failures.append(item["id"] + ": withheld oracle rejected an accepted artifact")
        rows.append({"id": item["id"], "receiptFile": str(output / (item["id"] + "-qualifying-1.json")),
                     "consistent": consistent, "candidate": candidate, "qualifyingRepeats": 3,
                     "withheldStatus": hidden["status"], "semanticSha256": digest(semantic(receipts[0]))})
    if not controls(start, catalogs, output):
        failures.append("Docker evaluator controls did not match expected failure handling")
    verify_basis()
    result = {"schemaVersion": 1, "status": "PASS" if not failures else "FAIL", "cases": rows,
              "failures": failures, "finishedAt": datetime.now(timezone.utc).isoformat(),
              "qualifyingFreshContainers": 21, "withheldFreshContainers": 7, "controlFreshContainers": 4,
              "scope": "Executable gate only; no model calls, exports, verified memory or runtime adoption"}
    once(FOLDER / "executable.json", result)
    print(json.dumps({"status": result["status"], "failures": failures}), flush=True)
    return 0 if not failures else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["checks"])
    parser.parse_args()
    raise SystemExit(checks())

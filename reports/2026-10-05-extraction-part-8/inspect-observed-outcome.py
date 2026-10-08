"""Inspect the observed partial diagnostic without relaxing its strict live gate."""
import hashlib
import json
from pathlib import Path

root = Path(__file__).resolve().parents[2]
live = Path(__file__).resolve().parent / "live"
report = json.loads((live / "run/run.json").read_text())
events = [json.loads(line) for line in (live / "run/events.jsonl").read_text().splitlines()]
traces = [json.loads(file.read_text()) for file in sorted((live / "trace").glob("*.json"))]


def text(message):
    content = message.get("content", "")
    return content if isinstance(content, str) else "".join(item.get("text", "") for item in content)


assert report["status"] == "VERIFIED_CANDIDATE"
assert (report["provider"], report["model"]) == ("nvidia-diffusiongemma", "google/diffusiongemma-26b-a4b-it")
assert hashlib.sha256((root / "pi_swarm.mjs").read_bytes()).hexdigest() == "ffbde39f1b1bfd951d1a06363a7c2fe6a9db0ffcd4e28169b011de63f4818767"
tree = report["trees"][0]
assert len(report["trees"]) == 1 and tree["boardFinalized"]
assert [branch["id"] for branch in tree["branches"]] == ["A", "B", "C", "D"]
assert all(branch["status"] in {"SOLVED", "FAILED", "STAGNATED", "INTERRUPTED", "DEAD_END"} for branch in tree["branches"])
ends = [(index, event) for index, event in enumerate(events) if event["type"] == "branch_end"]
boards = [(index, event) for index, event in enumerate(events) if event["type"] == "evidence_board_finalized"]
picks = [(index, event) for index, event in enumerate(events) if event["type"] == "tree_champion_selected"]
assert len(ends) == 4 and len(boards) == len(picks) == 1
assert {event["branchId"] for _, event in ends} == {"A", "B", "C", "D"}
assert max(index for index, _ in ends) < boards[0][0] < picks[0][0]
eligible = [branch for branch in tree["branches"] if branch["status"] == "SOLVED"
            and branch["revisions"][-1]["workerStatus"] == "SUCCEEDED"
            and branch["revisions"][-1]["checks"]["status"] == "PASS"
            and branch["revisions"][-1]["verdict"]["decision"] == "ACCEPT"]
branch = eligible[0]
revision = branch["revisions"][-1]
assert (branch["id"], revision["id"]) == (report["champion"]["branchId"], report["champion"]["revisionId"])
identity = {"treeId": tree["id"], "branchId": branch["id"], "revisionId": revision["id"]}
assert revision["checks"]["identity"] == revision["verifierRecord"]["identity"] == identity
assert revision["verifierStatus"] == "SUCCEEDED" and revision["reviewArtifactSnapshot"]["complete"]
assert revision["artifactSha256"] == report["champion"]["sha256"]
for key in ["artifactSha256", "reviewArtifactSha256"]:
    assert revision["verifierRecord"][key] == revision["artifactSha256"]
assert revision["verifierRecord"]["checksSha256"] == report["check"]["sha256"]
for trace in traces:
    for request in trace["requests"]:
        assert (request["provider"], request["model"], request["api"]) == (report["provider"], report["model"], "openai-completions")
verifier = next(trace for trace in traces if trace["identity"] == {
    "role": "verifier", "tree": tree["id"], "branch": branch["id"], "revision": revision["id"]})
outcomes = [event["message"] for event in verifier["events"] if event["type"] == "message_end"]
assert len(outcomes) == len(verifier["requests"])
request, outcome = next((request, outcome) for request, outcome in reversed(list(zip(verifier["requests"], outcomes)))
                        if request["responseStatus"] == 200 and outcome.get("stopReason") != "error")
assert not request["payload"].get("tools")
wire = "".join(choice.get("delta", {}).get("content", "") for chunk in request["chunks"]
               for choice in chunk.get("choices", []) if choice["index"] == 0)
assert wire == text(outcome)
for key, value in {"DECISION": "ACCEPT", "TREE": tree["id"], "BRANCH": branch["id"],
                   "REVISION": revision["id"], "ARTIFACT_SHA256": revision["artifactSha256"]}.items():
    assert [line.split(":", 1)[1].strip() for line in wire.splitlines() if line.startswith(key + ":")] == [value]
prompt = next(text(message) for message in request["payload"]["messages"] if message["role"] == "user"
              and text(message).startswith("You are an independent read-only verifier for one exact swarm revision."))
for line in ["TREE ID: " + tree["id"], "BRANCH ID: " + branch["id"], "REVISION ID: " + revision["id"], "REVISION UID: " + revision["uid"]]:
    assert line in prompt.splitlines()
# The inspected runtime and historical verifier tests place this hash in an
# instruction sentence. Its value must match; it need not be a standalone line.
assert "ARTIFACT_SHA256: " + revision["artifactSha256"] in prompt
assert "--- FILE: solution.py ---\n" + (Path(revision["workspace"]) / "solution.py").read_text() + "\n" in prompt
replay = json.loads((live / "champion-replay.json").read_text())
assert replay["acceptance"] == "PASS" and replay["exitCode"] == 0 and "PASS 116/116" in replay["stdout"]
assert replay["hashesBefore"] == replay["hashesAfter"] == {"champion": revision["artifactSha256"], "checks": report["check"]["sha256"]}
a = tree["branches"][0]
a2 = a["revisions"][-1]
note = next(record for record in report["memoryRecords"] if record.get("origin") == "worker_remember")
assert a["status"] == "FAILED" and a2["workerStatus"] == "FAILED" and a2["status"] == "REJECTED"
assert not a2["memoryRecalls"] and not report["memoryForgets"]
expected = ["Part8TagOnlyProbe", " boundary label "]
assert note["tags"] != expected and note["tags"][0] == expected[0]
assert note["trust"] == "unverified" and note["scope"] == {"kind": "worker", "workerId": a["workerId"]}
proof = {"runtimeSafetyChecks": "PASS", "fullTaggedDiagnosticAcceptance": "NOT_VERIFIED",
         "reason": "Real model supplied a different second literal tag; strict preflight halted before recall/forget/repair",
         "tagExpected": expected, "tagObserved": note["tags"], "selectionAfterAllFourTerminal": True,
         "exactChampionVerifierWireAndPromptVerified": True, "failedBranchesIneligible": True,
         "champion": report["champion"], "branches": [{"id": branch["id"], "status": branch["status"],
             "finalRevision": branch["revisions"][-1]["id"], "checks": branch["revisions"][-1]["checks"]["status"],
             "review": branch["revisions"][-1]["verdict"]["decision"]} for branch in tree["branches"]],
         "elapsedMs": json.loads((live / "invocation.json").read_text())["elapsedMs"], "usage": report["usage"]}
(live / "observed-outcome.json").write_text(json.dumps(proof, indent=2) + "\n")
print(json.dumps({key: proof[key] for key in ["runtimeSafetyChecks", "fullTaggedDiagnosticAcceptance",
                                           "selectionAfterAllFourTerminal", "exactChampionVerifierWireAndPromptVerified"]}))

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixture = path.join(root, "tests/fixtures/verifier-diagnosis");
const sha256 = value => createHash("sha256").update(value).digest("hex");

async function run(label = "concrete-repair") {
  const persisted = process.env.PI_SWARM_DIAGNOSIS_EVIDENCE_ROOT;
  const folder = persisted ? path.resolve(persisted, label)
    : await mkdtemp(path.join(os.tmpdir(), "pi-swarm-diagnosis-test-"));
  await mkdir(folder, { recursive: true });
  const out = path.join(folder, "run");
  // The child starts in an empty task-owned directory, never the repository's
  // .env. Only OS/Docker environment is inherited; provider credentials are not.
  const env = {};
  for (const key of ["HOME", "USER", "LANG", "LC_ALL", "TMPDIR", "XDG_RUNTIME_DIR", "DOCKER_HOST", "DOCKER_CONTEXT",
    "DOCKER_CONFIG", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"]) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  env.PATH = (process.env.PATH || "").split(path.delimiter).filter(item => item !== path.join(root, "tests/mocks")).join(path.delimiter);
  Object.assign(env, { PI_PROVIDER: "mock", PI_MODEL: "mock", PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/verifier-diagnosis-sdk.mjs"),
    PI_SWARM_MAX_TREES: "1", PI_SWARM_MAX_EXPANSIONS: "2", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1",
    PI_SWARM_POLICY_IMPROVEMENT: "0", PI_SWARM_CHECK: path.join(fixture, "check.json"), SWARM_TEST_DIAGNOSIS_CASE: label });
  const task = await readFile(path.join(fixture, "workspace/task.md"), "utf8");
  const child = spawn(process.execPath, [path.join(root, "pi_swarm.mjs"), path.join(fixture, "workspace"), out, task], { env, cwd: folder });
  let output = "";
  child.stdout.on("data", chunk => output += chunk);
  child.stderr.on("data", chunk => output += chunk);
  const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
  if (persisted) await writeFile(path.join(folder, "cli.log"), output);
  const report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8"));
  const calls = (await readFile(path.join(out, "sdk-calls.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  return { code, folder, out, report, calls, output,
    cleanup: () => persisted ? Promise.resolve() : rm(folder, { recursive: true, force: true }) };
}

test("source-supported verifier blocker reaches its own parent repair, fresh checks, and exact review", async () => {
  const r = await run();
  try {
    assert.equal(r.code, 0, r.output);
    const tree = r.report.trees[0], a = tree.branches.find(branch => branch.id === "A");
    const [first, repaired] = a.revisions;
    assert.equal(first.workerStatus, "SUCCEEDED");
    assert.equal(first.checks.status, "FAIL");
    assert.equal(first.checks.exitCode, 1);
    assert.match(first.checks.stdout, /touching boundary: expected \[\(0, 2\)\], got \[\(0, 2\), \(0, 2\)\]/);
    assert.equal(first.reviewArtifactSnapshot.complete, true);
    assert.equal(first.verdict.decision, "REJECT");
    assert.equal(first.acceptanceStatus, "REJECTED");
    const blocker = first.verdict.blockers.join("\n");
    assert.match(blocker, /solution\.py[\s\S]*no-overlap[\s\S]*again/, "a failing complete artifact needs a concrete source-supported blocker, not merely the check verdict");
    assert.match(blocker, /Reasoning, not executed:[\s\S]*TASK expects[\s\S]*source predicts/);
    assert.match(blocker, /Minimal repair:[\s\S]*without first appending/);
    const firstReview = r.calls.find(call => call.role === "verifier" && call.prompt.includes("REVISION ID: A1\n"));
    assert.ok(Object.values(firstReview.diagnosisRequests).every(Boolean), JSON.stringify(firstReview.diagnosisRequests));
    assert.match(firstReview.prompt, /ARTIFACT SNAPSHOT STATUS:\nCOMPLETE/);
    assert.match(firstReview.prompt, /return \[\(start, end\)\] \+ subtract_recursive\(interval, exclusions\[1:\]\)/);
    assert.equal(a.status, "SOLVED");
    assert.deepEqual(a.revisions.map(revision => revision.id), ["A1", "A2"]);
    assert.equal(repaired.parentRevisionId, "A1");
    assert.equal(repaired.parentArtifactSha256, first.artifactSha256);
    assert.equal(repaired.workspaceContinuityVerified, true);
    assert.equal(repaired.memoryReceipt.suppliedRevisionId, "A1");
    assert.equal(repaired.memoryReceipt.suppliedRevisionDiagnosis, first.diagnosis);
    assert.ok(repaired.memoryReceipt.suppliedRevisionDiagnosis.includes(blocker));
    const repairCall = r.calls.find(call => call.role === "worker" && call.prompt.includes("REVISION ID: A2\n"));
    assert.ok(repairCall.prompt.includes(blocker));
    assert.ok(repairCall.prompt.includes(first.checks.stdout.trim()));
    assert.equal(repairCall.inheritedSolutionSha256, sha256(await readFile(path.join(first.workspace, "solution.py"))));
    for (const call of r.calls.filter(call => call.role === "worker" && !call.prompt.includes("BRANCH ID: A\n"))) {
      assert.ok(!call.prompt.includes(blocker), "sibling worker does not receive A's private repair diagnosis");
    }
    assert.notEqual(repaired.artifactSha256, first.artifactSha256);
    assert.equal(repaired.checks.status, "PASS");
    assert.equal(repaired.checks.exitCode, 0);
    assert.equal(repaired.checks.stdout.trim(), "PASS 8/8");
    assert.equal(repaired.verdict.decision, "ACCEPT");
    assert.equal(repaired.verifierStatus, "SUCCEEDED");
    assert.equal(repaired.acceptanceStatus, "ACCEPTED");
    assert.deepEqual(repaired.verifierRecord.identity, { treeId: "T1", branchId: "A", revisionId: "A2" });
    assert.equal(repaired.verifierRecord.artifactSha256, repaired.artifactSha256);
    assert.equal(repaired.verdict.artifactSha256, repaired.artifactSha256);
    const freshReview = r.calls.find(call => call.role === "verifier" && call.prompt.includes("REVISION ID: A2\n"));
    assert.ok(freshReview.prompt.includes(repaired.artifactSha256));
    assert.match(freshReview.prompt, /"status":"PASS"/);
    assert.equal(r.report.champion.branchId, "A");
    assert.equal(r.report.champion.revisionId, "A2");
    assert.equal(r.calls.filter(call => call.role !== "comparator").length, 11,
      "one planner plus five independently checked and reviewed worker revisions remain unchanged");
    assert.equal(r.calls.filter(call => call.role === "comparator").length, 1);
    assert.equal(r.calls.length, 12, "read-only comparison adds one measured phase");
    assert.equal(tree.comparisonAttempts.length, 1);
    assert.equal(tree.comparisonAttempts[0].usage.tokens.total, 15);
    assert.equal(r.report.usage.tokens.total, 12 * 15);
    assert.deepEqual(["planner", "worker", "verifier"].map(role => r.calls.filter(call => call.role === role).length), [1, 5, 5]);
    for (const revision of tree.branches.flatMap(branch => branch.revisions)) {
      assert.equal(revision.workerAttempts.length, 1);
      assert.equal(revision.verifierAttempts.length, 1);
      for (const attempt of [...revision.workerAttempts, ...revision.verifierAttempts]) {
        assert.ok(r.calls.some(call => call.cwd === attempt.request.cwd && sha256(call.prompt) === attempt.request.promptSha256));
      }
    }
    const events = (await readFile(path.join(r.out, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const selected = events.findIndex(event => event.type === "tree_champion_selected");
    const endings = events.map((event, index) => ({ event, index })).filter(item => item.event.type === "branch_end");
    assert.equal(endings.length, 4);
    assert.ok(endings.every(item => item.index < selected));
  } finally { await r.cleanup(); }
});

for (const [mode, name, expectedBlockers] of [
  ["undetermined", "an undetermined cause retains failing evidence and reaches its own next worker without inventing a cause",
    ["Cause undetermined; CHECK EVIDENCE records a touching-boundary failure. No source cause or repair target is established."]],
  ["blocker-none", "a legacy BLOCKER None rejection remains valid and cannot authorize a failing candidate", []],
]) {
  test(name, async () => {
    const r = await run(mode);
    try {
      assert.equal(r.code, 0, r.output);
      const tree = r.report.trees[0], a = tree.branches.find(branch => branch.id === "A");
      const [first, next] = a.revisions;
      assert.equal(a.status, "STAGNATED");
      assert.equal(a.reason, "repeated_controller_observed_problem_state");
      assert.deepEqual(a.revisions.map(revision => revision.id), ["A1", "A2"]);
      for (const revision of a.revisions) {
        assert.equal(revision.checks.status, "FAIL");
        assert.equal(revision.checks.exitCode, 1);
        assert.match(revision.checks.stdout, /touching boundary: expected \[\(0, 2\)\], got \[\(0, 2\), \(0, 2\)\]/);
        assert.equal(revision.verdict.decision, "REJECT");
        assert.equal(revision.verifierStatus, "SUCCEEDED", "an unhelpful but valid rejection is not a protocol failure");
        assert.equal(revision.verdict.protocolFailure, undefined);
        assert.equal(revision.acceptanceStatus, "REJECTED");
        assert.equal(revision.verifierAttempts.length, 1, "no format retry is required for a valid rejection");
        assert.deepEqual(revision.verdict.blockers, expectedBlockers);
        assert.equal(revision.verdict.artifactSha256, revision.artifactSha256);
      }
      assert.equal(next.parentArtifactSha256, first.artifactSha256);
      assert.equal(next.workspaceContinuityVerified, true);
      assert.equal(next.memoryReceipt.suppliedRevisionDiagnosis, first.diagnosis);
      const repairCall = r.calls.find(call => call.role === "worker" && call.prompt.includes("REVISION ID: A2\n"));
      assert.ok(repairCall.prompt.includes(first.diagnosis));
      assert.ok(repairCall.prompt.includes(first.checks.stdout.trim()));
      if (mode === "undetermined") {
        assert.match(first.diagnosis, /BLOCKER: Cause undetermined/);
        assert.ok(!first.diagnosis.includes("source predicts"));
        const review = r.calls.find(call => call.role === "verifier" && call.prompt.includes("REVISION ID: A1\n"));
        assert.equal(review.diagnosisRequests.undeterminedFallback, true);
        assert.equal(review.diagnosisRequests.noInventedCause, true);
      } else {
        assert.match(first.verifier, /BLOCKER: None\n/);
        assert.ok(!first.diagnosis.includes("BLOCKER:"));
      }
      assert.equal(r.report.champion.branchId, "B");
      assert.equal(r.report.champion.revisionId, "B1");
      const winner = tree.branches.find(branch => branch.id === "B").revisions[0];
      assert.equal(winner.checks.status, "PASS");
      assert.equal(winner.verdict.decision, "ACCEPT");
      assert.equal(winner.verdict.artifactSha256, winner.artifactSha256);
      assert.equal(r.calls.filter(call => call.role !== "comparator").length, 11);
      assert.equal(r.calls.filter(call => call.role === "comparator").length, 1);
      assert.equal(r.calls.length, 12);
      assert.equal(r.report.usage.tokens.total, 12 * 15);
    } finally { await r.cleanup(); }
  });
}

test("benchmark planner-guidance.json files satisfy normalizeGuidance 8-line and 4096-byte limits", async () => {
  const guidancePath = path.join(root, "benchmarks/livecodebench-hard/planner-guidance.json");
  const text = await readFile(guidancePath, "utf8").catch(() => null);
  if (!text) return;
  const doc = JSON.parse(text);
  assert.equal(doc.schemaVersion, 1);
  assert.ok(Array.isArray(doc.guidance), "guidance must be an array");
  assert.ok(doc.guidance.length <= 8, `guidance has ${doc.guidance.length} lines (max 8)`);
  const normalized = doc.guidance.map(line => line.replace(/\s+/g, " ").trim());
  assert.equal(new Set(normalized).size, normalized.length, "guidance lines must be unique");
  const byteLen = Buffer.byteLength(normalized.join("\n"));
  assert.ok(byteLen <= 4096, `planner-guidance.json normalized byte length ${byteLen} exceeds 4096 bytes`);
});


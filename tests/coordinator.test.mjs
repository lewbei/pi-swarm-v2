import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { test } from "node:test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixture = path.join(root, "tests/fixtures");
const script = path.join(root, "pi_swarm.mjs");

async function run(mode, { check = true, expansions = "3", stagnant = "1", trees = "1", checkConfig = "check.json",
  task = "Implement task.md.", extraEnv = {} } = {}) {
  const outRoot = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-coordinator-test-"));
  const out = path.join(outRoot, "run");
  const env = { ...process.env, PATH: path.join(root, "tests/mocks") + path.delimiter + process.env.PATH,
    PI_PROVIDER: "mock", PI_MODEL: "mock", SWARM_TEST_MODE: mode,
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/pi-sdk.mjs"),
    PI_SWARM_MAX_TREES: trees, PI_SWARM_MAX_EXPANSIONS: expansions,
    PI_SWARM_MAX_STAGNANT_EXPANSIONS: stagnant, SWARM_TEST_OUTPUT_DIR: out, ...extraEnv };
  if (extraEnv.PI_SWARM_BRANCH_COUNT === undefined) delete env.PI_SWARM_BRANCH_COUNT;
  delete env.PI_SWARM_MAX_ROUNDS;
  if (check) env.PI_SWARM_CHECK = path.join(fixture, checkConfig);
  else delete env.PI_SWARM_CHECK;
  const child = spawn(process.execPath, [script, path.join(fixture, "workspace"), out, task], { env });
  let output = "";
  child.stdout.on("data", chunk => output += chunk);
  child.stderr.on("data", chunk => output += chunk);
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  let report;
  try { report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8")); }
  catch (error) { await rm(outRoot, { recursive: true, force: true }); throw new Error(`No valid run report. Exit ${code}. ${output}. ${error.message}`); }
  return { code, outRoot, out, report, output };
}

test("a branch setup failure stays isolated and does not block a healthy sibling champion", async () => {
  const r = await run("partial-setup-failure");
  try {
    assert.equal(r.code, 0, r.output);
    const tree = r.report.trees[0];
    assert.equal(tree.branches.find(branch => branch.id === "D").status, "FAILED");
    assert.equal(tree.branches.find(branch => branch.id === "A").status, "SOLVED");
    assert.equal(r.report.champion.branchId, "A");
    assert.equal(tree.boardFinalized, true);
    assert.equal(tree.evidenceBoard.find(item => item.branchId === "D").terminalChecks, null);
    const events = (await readFile(path.join(r.out, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    assert.ok(events.some(event => event.type === "revision_end" && event.treeId === "T1"
      && event.branchId === "D" && event.revisionId === "D1"));
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("a partial failed revision remains safe planner context when the first tree has no champion", async () => {
  const r = await run("partial-setup-failure-replan", { trees: "2", expansions: "2" });
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.trees.length, 2);
    const failedTree = r.report.trees[0];
    const d = failedTree.branches.find(branch => branch.id === "D");
    assert.equal(d.status, "FAILED");
    assert.equal(d.revisions[0].checks, null);
    assert.equal(failedTree.champion, null);
    assert.equal(r.report.trees[1].plannerCalls, 1);
    assert.equal(r.report.champion.treeId, "T2");
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("verifier rejection and check output both reach that branch's next worker", async () => {
  const r = await run("verifier-feedback", { expansions: "2" });
  try {
    assert.equal(r.code, 0, r.output);
    const branch = r.report.trees[0].branches.find(item => item.id === "A");
    assert.equal(branch.status, "SOLVED");
    assert.equal(branch.revisions.length, 2);
    const diagnosis = branch.revisions[1].memoryReceipt.suppliedRevisionDiagnosis;
    assert.match(diagnosis, /CHECKS PASS[\s\S]*PASS 14\/14/);
    assert.match(diagnosis, /VERIFIER REJECT[\s\S]*BLOCKER: Mock verifier found/);
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("long check output cannot crowd verifier blockers out of the next worker prompt", async () => {
  const r = await run("verifier-feedback-long", { expansions: "2", checkConfig: "check-long-output.json" });
  try {
    assert.equal(r.code, 0, r.output);
    const branch = r.report.trees[0].branches.find(item => item.id === "A");
    const diagnosis = branch.revisions[1].memoryReceipt.suppliedRevisionDiagnosis;
    assert.ok(diagnosis.length <= 4_000);
    assert.match(diagnosis, /VERIFIER REJECT[\s\S]*BLOCKER: Mock verifier found/);
    assert.match(diagnosis, /CHECKS PASS[\s\S]*PASS 14\/14[\s\S]*CHECK_TAIL_MARKER/);
    assert.match(diagnosis, /\[truncated\]/);
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("verifier receives the full current artifact when the latest diff omits unchanged source", async () => {
  const r = await run("verifier-full-artifact-snapshot", { expansions: "2" });
  try {
    assert.equal(r.code, 0, r.output);
    const branch = r.report.trees[0].branches.find(item => item.id === "A");
    assert.equal(branch.status, "SOLVED");
    assert.equal(branch.revisions.length, 2);
    assert.equal(branch.revisions[1].status, "ACCEPTED");
    assert.equal(branch.revisions[1].reviewArtifactSnapshot.complete, true);
    assert.equal(branch.revisions[1].reviewArtifactSnapshot.artifactSha256, branch.revisions[1].artifactSha256);
    assert.equal(branch.revisions[1].verifierRecord.reviewSnapshotComplete, true);
    assert.equal(branch.revisions[1].verifierRecord.reviewArtifactSha256, branch.revisions[1].artifactSha256);
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("an incomplete verifier artifact snapshot cannot authorize a candidate or verified memory", async () => {
  const r = await run("verifier-incomplete-artifact-snapshot", { expansions: "1" });
  try {
    const tree = r.report.trees[0];
    const a = tree.branches.find(branch => branch.id === "A");
    const revision = a.revisions[0];
    assert.equal(revision.checks.status, "PASS");
    assert.equal(revision.reviewArtifactSnapshot.complete, false);
    assert.ok(revision.reviewArtifactSnapshot.omittedFiles.some(file => file.includes("opaque.bin")));
    assert.equal(revision.verdict.decision, "UNKNOWN");
    assert.notEqual(a.status, "SOLVED");
    assert.equal(tree.champion, null);
    assert.ok(!r.report.verifiedMemory.some(entry => entry.source.branchId === "A"));
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("planner, workers, and verifiers use Pi SDK sessions instead of launching Pi CLI", async () => {
  const r = await run("review-malformed-recovered", { check: false, expansions: "1" });
  try {
    assert.equal(r.code, 1, r.output);
    assert.equal(r.report.status, "STATIC_REVIEW_ONLY");
    const calls = (await readFile(path.join(r.out, "sdk-calls.jsonl"), "utf8"))
      .trim().split(/\r?\n/).map(JSON.parse);
    assert.ok(calls.some(call => call.role === "planner"));
    assert.ok(calls.some(call => call.role === "worker"));
    assert.ok(calls.some(call => call.role === "verifier"));
    assert.ok(calls.every(call => call.provider === "mock" && call.model === "mock"));
    assert.ok(calls.filter(call => call.role === "planner")
      .every(call => JSON.stringify(call.tools) === JSON.stringify(["read", "grep", "find", "ls"])));
    assert.ok(calls.filter(call => call.role === "worker")
      .every(call => JSON.stringify(call.tools) === JSON.stringify(["read", "write", "edit", "memory_recall", "memory_forget", "memory_remember"])));
    assert.ok(calls.filter(call => call.role !== "worker").every(call => !call.tools.includes("memory_recall") && !call.tools.includes("memory_forget") && !call.tools.includes("memory_remember")));
    const verifierCalls = calls.filter(call => call.role === "verifier");
    assert.ok(verifierCalls.length > 4, "expected verifier retry sessions");
    assert.ok(verifierCalls.every(call => call.tools.length === 0 && call.noTools === "all"));
    await assert.rejects(readFile(path.join(r.out, "unexpected-cli-invocation"), "utf8"), { code: "ENOENT" });
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("large prompts are accepted by Pi SDK sessions without OS argument limits", async () => {
  const r = await run("mixed", { check: false, expansions: "1", task: "x".repeat(129_000) });
  try {
    const tree = r.report.trees[0];
    assert.equal(tree.plannerAttempts[0].status, "SUCCEEDED", r.output);
    assert.equal(tree.branches.length, 4);
    assert.ok(tree.branches.every(branch => branch.revisions[0].verifierStatus === "SUCCEEDED"),
      JSON.stringify(tree.branches.map(branch => ({ id: branch.id, worker: branch.revisions[0].workerStatus,
        verifier: branch.revisions[0].verifierAttempts[0]?.error }))));
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("common DiffusionGemma review formatting is accepted only with exact revision evidence", async () => {
  const r = await run("verifier-live-dialect", { expansions: "1" });
  try {
    assert.equal(r.code, 0, r.output);
    const tree = r.report.trees[0];
    const a = tree.branches.find(branch => branch.id === "A").revisions[0];
    assert.equal(a.verdict.decision, "ACCEPT");
    assert.equal(a.verdict.treeId, tree.id);
    assert.equal(a.verdict.branchId, "A");
    assert.equal(a.verdict.revisionId, a.id);
    assert.equal(a.verdict.artifactSha256, a.artifactSha256);
    assert.equal(a.verifierStatus, "SUCCEEDED");
    assert.equal(r.report.champion.branchId, "A");
    const b = tree.branches.find(branch => branch.id === "B").revisions[0];
    assert.equal(b.verdict.decision, "REJECT");
    assert.equal(b.status, "REJECTED");
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("contradictory verifier decisions cannot be repaired into acceptance", async () => {
  const r = await run("verifier-contradictory-retry", { expansions: "1" });
  try {
    assert.equal(r.code, 1);
    assert.equal(r.report.champion, null);
    const branch = r.report.trees[0].branches.find(item => item.id === "A");
    assert.equal(branch.status, "FAILED");
    assert.equal(branch.revisions[0].verifierStatus, "FAILED");
    assert.equal(branch.revisions[0].verdict.decision, "UNKNOWN");
    assert.equal(branch.revisions[0].verifierAttempts.length, 1);
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("a declared FAIL cannot be reversed by an ACCEPT retry", async () => {
  const r = await run("verifier-fail-then-accept-retry", { expansions: "1" });
  try {
    assert.equal(r.code, 1);
    assert.equal(r.report.champion, null);
    const revision = r.report.trees[0].branches.find(item => item.id === "A").revisions[0];
    assert.equal(revision.verifierAttempts.length, 2);
    assert.equal(revision.verifierStatus, "FAILED");
    assert.equal(revision.verdict.decision, "UNKNOWN");
    assert.ok(revision.verdict.protocolFailure);
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("an unterminated ACCEPT without an explicit no-blocker declaration is rejected", async () => {
  const r = await run("verifier-truncated-accept", { trees: "1", expansions: "1" });
  try {
    assert.equal(r.code, 1);
    assert.equal(r.report.champion, null);
    assert.ok(r.report.trees[0].branches.every(branch => branch.status === "FAILED"));
    assert.ok(r.report.trees[0].branches.every(branch => branch.revisions[0].verdict.decision === "UNKNOWN"));
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("trusted check snapshot changes stop the run before any later tree starts", async () => {
  const r = await run("tamper-check-snapshot", { trees: "2", expansions: "1" });
  try {
    assert.equal(r.code, 1);
    assert.equal(r.report.status, "FAILED");
    assert.equal(r.report.coordinator.stopReason, "trusted_check_snapshot_changed");
    assert.equal(r.report.trees.length, 1);
    assert.equal(r.report.champion, null);
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("usage totals use Pi totalTokens, keep missing invocations unknown, and do not count reasoning twice", async () => {
  const r = await run("usage-incomplete", { expansions: "1" });
  try {
    assert.equal(r.report.usage.tokens.completeness, "partial or unavailable");
    assert.equal(r.report.usage.tokens.total, null);
    assert.ok(r.report.usage.tokens.measuredSubtotal > 0);
    assert.match(r.report.usage.tokens.reason, /one or more Pi invocations lacked/);
    const attempts = r.report.trees.flatMap(tree => [
      ...tree.plannerAttempts,
      ...tree.plannerRepairAttempts,
      ...(tree.comparisonAttempts || []),
      ...tree.branches.flatMap(branch => branch.revisions.flatMap(revision => [...revision.workerAttempts, ...revision.verifierAttempts])),
    ]);
    const measured = attempts.filter(attempt => Number.isSafeInteger(attempt.usage?.tokens?.total));
    assert.equal(r.report.usage.measuredAttempts, measured.length);
    assert.equal(r.report.usage.tokens.measuredSubtotal, measured.reduce((sum, attempt) => sum + attempt.usage.tokens.total, 0));
    assert.ok(measured.every(attempt => attempt.usage.tokens.total === 17));
    assert.ok(measured.some(attempt => attempt.usage.tokens.reasoning === null));
    assert.ok(attempts.some(attempt => attempt.status === "FAILED"
      && (!attempt.usage?.tokens || attempt.usage.tokens.total === null)));
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("mixed fixed branches continue independently and select only after all terminate", async () => {
  const r = await run("mixed");
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.schemaVersion, 2);
    assert.equal("rounds" in r.report, false);
    assert.equal("workers" in r.report, false);
    const tree = r.report.trees[0];
    assert.equal(tree.plannerCalls, 1);
    assert.deepEqual(tree.branches.map(b => b.id), ["A", "B", "C", "D"]);
    assert.equal(tree.branches.find(b => b.id === "A").status, "SOLVED");
    assert.equal(tree.branches.find(b => b.id === "B").status, "SOLVED");
    assert.equal(tree.branches.find(b => b.id === "C").status, "STAGNATED");
    assert.equal(tree.branches.find(b => b.id === "D").status, "FAILED");
    const b = tree.branches.find(x => x.id === "B");
    assert.equal(b.revisions.length, 2);
    assert.equal(b.revisions[1].parentRevisionId, b.revisions[0].id);
    assert.equal(b.revisions[1].workspaceContinuityVerified, true);
    assert.ok(Date.parse(tree.finalizedAt) > Math.max(...tree.branches.map(b => Date.parse(b.finishedAt))));
    assert.equal(r.report.champion.branchId, "A");
    assert.equal(r.report.champion.revisionId, tree.branches[0].revisions[0].id);
    assert.equal(r.report.champion.revisionUid, tree.branches[0].revisions[0].uid);
    assert.ok(r.report.champion.sha256);
    assert.ok(!r.report.verifiedMemory.some(m => m.source.branchId === "C"));
    assert.ok(r.report.diagnosticMemory.some(m => m.source.branchId === "C" && m.checkStatus === "FAIL"));
    assert.ok(tree.branches.find(b => b.id === "C").revisions.every(rev => rev.verdict.decision === "UNKNOWN"));
    for (const branch of tree.branches) {
      for (let i = 0; i < branch.revisions.length; i++) {
        const revision = branch.revisions[i];
        assert.equal(revision.parentRevisionId, i === 0 ? branch.seed.id : branch.revisions[i - 1].id);
        assert.equal(revision.parentRevisionUid, i === 0 ? branch.seed.uid : branch.revisions[i - 1].uid);
        assert.equal(revision.verifierRecord.identity.treeId, tree.id);
        assert.equal(revision.verifierRecord.identity.branchId, branch.id);
        assert.equal(revision.verifierRecord.identity.revisionId, revision.id);
        assert.equal(revision.verdict.artifactSha256, revision.artifactSha256);
      }
    }
    const revisions = tree.branches.flatMap(branch => branch.revisions);
    assert.equal(new Set(revisions.map(revision => revision.uid)).size, revisions.length);
    const events = (await readFile(path.join(r.out, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    for (const event of events.filter(event => event.type === "revision_end")) {
      assert.ok(event.treeId && event.branchId && event.revisionId && event.revisionUid);
    }
    assert.equal(r.report.usage.costUsd, null);
    assert.match(r.report.usage.costReason, /zero-valued/);
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("single-branch smoke is opt-in and keeps planner, worker, and verifier roles separate", async () => {
  const r = await run("mixed", { expansions: "1", extraEnv: { PI_SWARM_BRANCH_COUNT: "1" } });
  try {
    assert.equal(r.code, 0, r.output);
    const tree = r.report.trees[0];
    assert.equal(tree.plannerCalls, 1);
    assert.deepEqual(tree.branches.map(branch => branch.id), ["A"]);
    assert.equal(tree.branches[0].status, "SOLVED");
    assert.equal(tree.explorationPolicy.definition.branchCount, 1);
    assert.equal(tree.explorationPolicy.definition.concurrentBranches, 1);
    assert.equal(tree.explorationPolicy.definition.finalization, "wait for the single branch to terminate");
    assert.equal(r.report.champion.branchId, "A");
    const calls = (await readFile(path.join(r.out, "sdk-calls.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    assert.deepEqual(calls.filter(call => call.role === "planner").map(call => call.tools), [["read", "grep", "find", "ls"]]);
    assert.ok(calls.some(call => call.role === "worker" && call.tools.includes("write")));
    assert.ok(calls.some(call => call.role === "verifier" && call.noTools === "all" && call.tools.length === 0));
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("expansion limit is INTERRUPTED after its last revision is checked", async () => {
  const r = await run("mixed", { expansions: "1" });
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.trees[0].branches.find(b => b.id === "B").status, "INTERRUPTED");
    assert.equal(r.report.trees[0].branches.find(b => b.id === "B").revisions.length, 1);
    assert.equal(r.report.champion.branchId, "A");
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("without checks the run is one review-only tree and selects no champion", async () => {
  const r = await run("mixed", { check: false });
  try {
    assert.equal(r.code, 1);
    assert.equal(r.report.status, "STATIC_REVIEW_ONLY");
    assert.equal(r.report.trees.length, 1);
    assert.equal(r.report.champion, null);
    assert.ok(r.report.trees[0].branches.every(b => b.revisions.length === 1));
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("planner format repair is bounded and retains one frozen four-branch plan", async () => {
  const r = await run("planner-malformed", { check: false });
  try {
    assert.equal(r.code, 1);
    assert.equal(r.report.trees.length, 1);
    assert.equal(r.report.trees[0].plannerCalls, 1);
    assert.equal(r.report.trees[0].plannerAttempts.length, 1);
    assert.equal(r.report.trees[0].plannerRepairAttempts.length, 1);
    assert.deepEqual(r.report.trees[0].branches.map(branch => branch.id), ["A", "B", "C", "D"]);
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("planner format repair declares the same field types as its strict parser", async () => {
  const r = await run("planner-repair-schema", { check: false });
  try {
    const calls = (await readFile(path.join(r.out, "sdk-calls.jsonl"), "utf8"))
      .trim().split(/\r?\n/).map(JSON.parse).filter(call => call.role === "planner");
    assert.equal(calls.length, 2, "one original planner call and one repair call");
    const repairs = calls.filter(call => call.prompt.includes("Repair the planner response format"));
    assert.equal(repairs.length, 1);
    const header = repairs[0].prompt.split("\nTASK:\n")[0];
    assert.doesNotMatch(header, /strategy, instruction, and focus strings/,
      "focus must be an array of strings, not a scalar string");
    const schemaText = header.match(/\{"summary"[\s\S]*\}/)?.[0];
    assert.ok(schemaText, "repair must supply the complete explicit JSON shape");
    const schema = JSON.parse(schemaText);
    assert.equal(typeof schema.summary, "string");
    assert.ok(schema.summary.trim());
    assert.equal("assignments" in schema, false, "the model supplies one shared plan; the controller assigns branches");
    assert.equal("branch" in schema.assignment, false);
    assert.equal(typeof schema.assignment.strategy, "string");
    assert.ok(schema.assignment.strategy.trim());
    assert.equal(typeof schema.assignment.instruction, "string");
    assert.ok(schema.assignment.instruction.trim());
    assert.ok(Array.isArray(schema.assignment.focus));
    assert.ok(schema.assignment.focus.every(item => typeof item === "string" && item.trim()));
    assert.equal(r.code, 1, "review-only runs do not claim a verified solution");
    assert.equal(r.report.status, "STATIC_REVIEW_ONLY", r.output);
    assert.equal(r.report.trees.length, 1);
    assert.equal(r.report.trees[0].plannerCalls, 1);
    assert.equal(r.report.trees[0].plannerAttempts.length, 1);
    assert.equal(r.report.trees[0].plannerRepairAttempts.length, 1);
    assert.deepEqual(r.report.trees[0].branches.map(branch => branch.id), ["A", "B", "C", "D"]);
    assert.equal(r.report.champion, null);
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

for (const mode of ["planner-repair-exhausted", "planner-repair-scalar-focus", "planner-repair-missing-instruction"]) {
  test(`planner format repair still fails closed for ${mode}`, async () => {
    const r = await run(mode, { check: false });
    try {
      assert.equal(r.code, 1);
      assert.equal(r.report.status, "FAILED");
      assert.equal(r.report.coordinator.stopReason, "planning_failed");
      assert.match(r.report.error, /Planner shared assignment had an invalid shape/);
      assert.equal(r.report.trees.length, 1);
      assert.equal(r.report.trees[0].plannerCalls, 1);
      assert.equal(r.report.trees[0].plannerAttempts.length, 1);
      assert.equal(r.report.trees[0].plannerRepairAttempts.length, 1);
      assert.deepEqual(r.report.trees[0].branches, []);
      assert.equal(r.report.trees[0].plan, null);
      assert.equal(r.report.champion, null);
      const calls = (await readFile(path.join(r.out, "sdk-calls.jsonl"), "utf8"))
        .trim().split(/\r?\n/).map(JSON.parse);
      assert.equal(calls.length, 2);
      assert.ok(calls.every(call => call.role === "planner"));
    } finally { await rm(r.outRoot, { recursive: true, force: true }); }
  });
}

test("malformed verifier output retries once; exhausted malformed output fails closed", async () => {
  const recovered = await run("review-malformed-recovered", { trees: "1", expansions: "1" });
  try {
    assert.equal(recovered.code, 0, recovered.output);
    const a = recovered.report.trees[0].branches.find(branch => branch.id === "A").revisions[0];
    assert.equal(a.verifierAttempts.length, 2);
    assert.equal(a.verdict.decision, "ACCEPT");
  } finally { await rm(recovered.outRoot, { recursive: true, force: true }); }

  const exhausted = await run("review-malformed-exhausted", { trees: "1", expansions: "1" });
  try {
    assert.equal(exhausted.code, 1);
    assert.equal(exhausted.report.status, "NO_VERIFIED_CHAMPION");
    assert.ok(exhausted.report.trees[0].branches.every(branch => branch.status === "FAILED"));
    assert.ok(exhausted.report.trees[0].branches.every(branch => branch.revisions[0].verifierStatus === "FAILED"));
    assert.equal(exhausted.report.champion, null);
  } finally { await rm(exhausted.outRoot, { recursive: true, force: true }); }
});

test("failed checks plus a crashed verifier stay REJECTED, UNKNOWN, and branch FAILED", async () => {
  const r = await run("checkfail-verifier-crash", { trees: "1", expansions: "1" });
  try {
    assert.equal(r.code, 1);
    const branch = r.report.trees[0].branches.find(item => item.id === "A");
    const revision = branch.revisions[0];
    assert.equal(revision.checks.status, "FAIL");
    assert.equal(revision.verifierStatus, "FAILED");
    assert.equal(revision.verdict.decision, "UNKNOWN");
    assert.equal(revision.status, "REJECTED");
    assert.equal(branch.status, "FAILED");
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("stale verifier identity and post-check artifact changes cannot authorize selection", async () => {
  for (const mode of ["verifier-stale", "verifier-live-dialect-stale", "verifier-cross-branch", "artifact-tamper-after-check"]) {
    const r = await run(mode, { trees: "1", expansions: "1" });
    try {
      if (mode === "verifier-cross-branch") {
        assert.equal(r.code, 0, r.output);
        assert.equal(r.report.champion.branchId, "A");
        assert.ok(r.report.trees[0].branches.filter(branch => branch.id !== "A").every(branch => branch.status !== "SOLVED"));
      } else {
        assert.equal(r.code, 1);
        assert.equal(r.report.champion, null);
        assert.ok(r.report.trees[0].branches.every(branch => branch.status !== "SOLVED"));
      }
    } finally { await rm(r.outRoot, { recursive: true, force: true }); }
  }
});

test("timed-out executable checks are UNKNOWN, fail the branch, and cannot produce a champion", async () => {
  const r = await run("mixed", { trees: "1", expansions: "1", checkConfig: "check-timeout.json" });
  try {
    assert.equal(r.code, 1);
    assert.equal(r.report.status, "NO_VERIFIED_CHAMPION");
    assert.equal(r.report.champion, null);
    assert.ok(r.report.trees[0].branches.every(branch => branch.status === "FAILED"));
    assert.ok(r.report.trees[0].branches.every(branch => branch.revisions[0].checks.status === "UNKNOWN"));
    assert.ok(r.report.trees[0].branches.some(branch => /timed out/.test(branch.revisions[0].checks.error || "")));
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("malformed Docker inspect output is preserved as parser input and cannot verify a branch", async () => {
  const dockerRoot = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-fake-docker-"));
  const callLog = path.join(dockerRoot, "calls.log");
  const dockerPath = path.join(dockerRoot, "docker");
  const fakeDocker = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(callLog)}, args[0] + "\\n");
if (args[0] === "image") process.stdout.write("sha256:${"0".repeat(64)}\\n");
else if (args[0] === "inspect") process.stdout.write("{\\\"Running\\\":false,\\\"ExitCode\\\":0\\n");
else if (args[0] !== "create" && args[0] !== "start" && args[0] !== "rm") process.exitCode = 2;
`;
  await writeFile(dockerPath, fakeDocker, { mode: 0o700 });
  await chmod(dockerPath, 0o700);
  try {
    const r = await run("mixed", { trees: "1", expansions: "1", extraEnv: {
      PI_SWARM_BRANCH_COUNT: "1", PATH: dockerRoot + path.delimiter + path.join(root, "tests/mocks") + path.delimiter + process.env.PATH,
    } });
    try {
      assert.equal(r.code, 1, r.output);
      const check = r.report.trees[0].branches[0].revisions[0].checks;
      assert.equal(check.status, "UNKNOWN");
      assert.equal(check.dockerInspect.stdout, "{\"Running\":false,\"ExitCode\":0\n");
      assert.equal(check.dockerInspect.outputBytesObserved, Buffer.byteLength(check.dockerInspect.stdout));
      assert.match(check.error, /JSON|Unexpected end/);
      assert.equal(r.report.champion, null);
      const calls = (await readFile(callLog, "utf8")).trim().split(/\r?\n/);
      assert.ok(calls.includes("inspect"));
      assert.ok(calls.includes("rm"), "the failed inspect is followed by container cleanup");
    } finally { await rm(r.outRoot, { recursive: true, force: true }); }
  } finally { await rm(dockerRoot, { recursive: true, force: true }); }
});

test("a failed first tree replans from the original baseline and records exact memory receipts", async () => {
  const r = await run("replan", { trees: "2", expansions: "2" });
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.trees.length, 2);
    const [first, second] = r.report.trees;
    assert.equal(first.champion, null);
    assert.equal(first.branches.find(branch => branch.id === "A").status, "STAGNATED");
    assert.equal(first.branches.find(branch => branch.id === "C").status, "STAGNATED");
    assert.equal(first.branches.find(branch => branch.id === "D").status, "FAILED");
    assert.equal(second.plannerCalls, 1);
    assert.equal(second.memoryReceipt.priorOutcomeCount, 4);
    assert.ok(second.memoryReceipt.suppliedIds.length > 0);
    const firstTreeMemoryCount = r.report.diagnosticMemory.filter(entry => entry.treeId === "T1").length
      + r.report.verifiedMemory.filter(entry => entry.treeId === "T1").length;
    assert.equal(second.memoryReceipt.suppliedIds.length + second.memoryReceipt.omitted.length, firstTreeMemoryCount);
    const firstRevision = second.branches[0].revisions[0];
    assert.equal(firstRevision.parentRevisionId, "A0");
    assert.equal(firstRevision.parentArtifactSha256, r.report.baselineSha256);
    assert.equal(firstRevision.workspaceContinuityVerified, true);
    assert.deepEqual(firstRevision.memoryReceipt.sharedMemorySuppliedIds, []);
    assert.equal(second.branches[0].memoryReceipt.omittedMemoryIds.length, firstTreeMemoryCount);
    assert.ok(r.report.diagnosticMemory.some(entry => entry.treeId === "T1" && entry.checkStatus === "FAIL"));
    assert.ok(r.report.verifiedMemory.some(entry => entry.treeId === "T2" && entry.checkStatus === "PASS"));
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("a configured fourth expansion can solve after three distinct observed states", async () => {
  const r = await run("solve-fourth", { expansions: "4", stagnant: "1" });
  try {
    assert.equal(r.code, 0, r.output);
    const branch = r.report.trees[0].branches.find(item => item.id === "A");
    assert.equal(branch.status, "SOLVED");
    assert.equal(branch.revisions.length, 4);
    assert.deepEqual(branch.revisions.slice(0, 3).map(revision => revision.checks.status), ["FAIL", "FAIL", "FAIL"]);
    assert.equal(branch.revisions[3].status, "ACCEPTED");
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("compatibility alias is accepted and conflicting tree limits are rejected", async () => {
  const rootOut = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-config-test-"));
  const output = path.join(rootOut, "run");
  const env = { ...process.env, PATH: path.join(root, "tests/mocks") + path.delimiter + process.env.PATH,
    PI_PROVIDER: "mock", PI_MODEL: "mock", PI_SWARM_MAX_ROUNDS: "1", PI_SWARM_MAX_TREES: "2" };
  delete env.PI_SWARM_CHECK;
  const child = spawn(process.execPath, [script, path.join(fixture, "workspace"), output, "Implement task.md."], { env });
  let text = "";
  child.stderr.on("data", chunk => text += chunk);
  child.stdout.on("data", chunk => text += chunk);
  const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
  try {
    assert.equal(code, 1);
    assert.match(text, /conflicts with compatibility alias/);
  } finally { await rm(rootOut, { recursive: true, force: true }); }

  const aliasRoot = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-alias-test-"));
  const aliasOut = path.join(aliasRoot, "run");
  const aliasEnv = { ...process.env, PATH: path.join(root, "tests/mocks") + path.delimiter + process.env.PATH,
    PI_PROVIDER: "mock", PI_MODEL: "mock", SWARM_TEST_MODE: "mixed", PI_SWARM_MAX_ROUNDS: "1" };
  delete aliasEnv.PI_SWARM_MAX_TREES;
  delete aliasEnv.PI_SWARM_CHECK;
  const aliasChild = spawn(process.execPath, [script, path.join(fixture, "workspace"), aliasOut, "Implement task.md."], { env: aliasEnv });
  const aliasCode = await new Promise((resolve, reject) => { aliasChild.once("error", reject); aliasChild.once("close", resolve); });
  try {
    assert.equal(aliasCode, 1);
    const report = JSON.parse(await readFile(path.join(aliasOut, "run.json"), "utf8"));
    assert.equal(report.config.maxTrees, 1);
    assert.match(report.config.treesSource, /compatibility alias/);
  } finally { await rm(aliasRoot, { recursive: true, force: true }); }
});

test("zero stagnant-expansion threshold is rejected instead of ending every branch immediately", async () => {
  const rootOut = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-stagnant-limit-test-"));
  const output = path.join(rootOut, "run");
  const env = { ...process.env, PATH: path.join(root, "tests/mocks") + path.delimiter + process.env.PATH,
    PI_PROVIDER: "mock", PI_MODEL: "mock", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "0" };
  delete env.PI_SWARM_CHECK;
  const child = spawn(process.execPath, [script, path.join(fixture, "workspace"), output, "Implement task.md."], { env });
  let text = "";
  child.stderr.on("data", chunk => text += chunk);
  child.stdout.on("data", chunk => text += chunk);
  const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
  try {
    assert.equal(code, 1);
    assert.match(text, /PI_SWARM_MAX_STAGNANT_EXPANSIONS must be an integer >= 1/);
  } finally { await rm(rootOut, { recursive: true, force: true }); }
});

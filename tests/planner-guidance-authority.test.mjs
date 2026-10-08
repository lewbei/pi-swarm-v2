import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const runtime = process.env.PI_SWARM_AUTHORITY_RUNTIME
  ? pathToFileURL(path.resolve(process.env.PI_SWARM_AUTHORITY_RUNTIME)) : new URL("../pi_swarm.mjs", import.meta.url);
const { observeExploration, openHistoricalReplay } = await import(runtime);
const canonical = value => Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]"
  : value && typeof value === "object" ? "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}"
    : JSON.stringify(value);
const digest = value => createHash("sha256").update(value).digest("hex");
const hash = value => digest(canonical(value));
const rehash = value => { const { sha256: _, ...body } = value; value.sha256 = hash(body); };

// Preserve the real controller output unchanged. Independent mutation hashes
// below force semantic authority validation rather than a stale outer digest.
const bytes = readFileSync(new URL("./fixtures/planner-guidance-authority.json", import.meta.url));
const recorded = JSON.parse(bytes);
const provenance = JSON.parse(readFileSync(new URL("./fixtures/planner-guidance-authority.provenance.json", import.meta.url)));
const GUIDANCE = "For every approach, explicitly check strict boundaries, duplicates, and preservation of the input.";
function fixture() {
  const report = structuredClone(recorded), tree = report.trees.at(-1);
  const receipt = report.policyUpdates[0], evaluation = report.policyEvaluations[0], proposal = report.policyProposals[0];
  return { report, tree, receipt, evaluation, proposal, arms: evaluation.pairs[0].arms };
}
function rehashEvaluation(f) {
  rehash(f.evaluation);
  f.receipt.evaluation.sha256 = f.evaluation.sha256;
  rehash(f.receipt);
}
function rehashProposal(f) {
  rehash(f.proposal);
  f.evaluation.proposalSha256 = f.proposal.sha256;
  f.receipt.proposalSha256 = f.proposal.sha256;
  rehashEvaluation(f);
}
const rejects = f => assert.throws(() => observeExploration(f.report, f.tree), /policy|authority|receipt|guidance|evaluation/i);

test("planner guidance authority pins real proposal, evaluation and discovery controller records", () => {
  assert.equal(digest(bytes), "db2a1e3b1ba25ad94a6de066228e63fb2e97558a1719b13ace4df9ddfbd9099f");
  assert.equal(provenance.fixtureSha256, digest(bytes));
  assert.equal(recorded.runtimeSha256, "e7399a6d1d9fea42d49d0a52aaf9d80a4ef0f650b620be251e22eb396e51afe7");
  assert.equal(recorded.runtimeSha256, provenance.runtimeSha256);
  assert.equal(recorded.status, "VERIFIED_CANDIDATE");
  assert.equal(recorded.policyUpdates[0].decision, "DEPLOYED");
  assert.equal(recorded.policyUpdates[0].proposalMode, "planner-guidance");
  assert.deepEqual(recorded.policyProposals[0].guidance, [GUIDANCE]);
  assert.equal(recorded.champion.revisionUid, "T2/A1");
  for (const role of ["incumbent", "candidate"]) {
    const worldBytes = readFileSync(new URL("./fixtures/planner-guidance-authority-" + role + "-world.json", import.meta.url));
    const arm = recorded.policyEvaluations[0].pairs[0].arms[role];
    assert.equal(digest(worldBytes), arm.worldReceipt.sha256);
    assert.equal(worldBytes.toString("utf8"), arm.plannerWorldEvidence);
    assert.equal(provenance.worlds[role].sha256, arm.worldReceipt.sha256);
  }
});

test("planner guidance authority admits actual evaluated guidance without increasing the stagnation threshold", () => {
  const { report, tree } = fixture(), observed = observeExploration(report, tree);
  assert.equal(observed.policySha256, tree.explorationPolicy.sha256);
  assert.equal(tree.explorationPolicy.revision, 1);
  assert.deepEqual(tree.explorationPolicy.guidance, [GUIDANCE]);
  assert.equal(observed.limits.maxStagnantExpansions, 1);
  assert.equal(observed.limits.maxStagnantExpansions, report.explorationPolicy.definition.maxStagnantExpansions);
});

test("planner guidance authority rejects missing candidate delivery evidence after evaluation and receipt rehashing", () => {
  const f = fixture();
  delete f.arms.candidate.plannerGuidanceReceipt;
  rehashEvaluation(f);
  rejects(f);
});

test("planner guidance authority rejects rehashed assignments absent from the validated child world", () => {
  const f = fixture();
  f.arms.candidate.plannerAssignments[0].strategy = "foreign assignment never observed in the child world";
  f.arms.candidate.plannerAssignmentsSha256 = hash(f.arms.candidate.plannerAssignments);
  rehashEvaluation(f);
  rejects(f);
});

test("planner guidance authority rejects a foreign proposal source world after all enclosing receipt hashes are updated", () => {
  const f = fixture();
  f.proposal.worldSha256 = "0".repeat(64);
  rehashProposal(f);
  rejects(f);
});

test("planner guidance authority rejects an incorrect candidate guidance delivery scope after rehashing", () => {
  const f = fixture();
  f.arms.candidate.plannerGuidanceReceipt.scope = "provider delivery";
  rehash(f.arms.candidate.plannerGuidanceReceipt);
  rehashEvaluation(f);
  rejects(f);
});

test("planner guidance authority rejects stale discovery guidance delivery for another policy despite its valid hash", () => {
  const f = fixture();
  f.tree.plannerGuidanceReceipt.policySha256 = f.report.explorationPolicy.sha256;
  rehash(f.tree.plannerGuidanceReceipt);
  rejects(f);
});

test("planner guidance authority rejects a rehashed proposer request from a foreign configured model", () => {
  const f = fixture();
  f.proposal.attempts[0].request.configuredModel = "foreign-model";
  rehashProposal(f);
  rejects(f);
});

function replayFixture() {
  const file = new URL("./fixtures/planner-guidance-authority-T2-world.json", import.meta.url).pathname;
  const worldBytes = readFileSync(file), world = JSON.parse(worldBytes), source = recorded.trees[1].worldReceipt;
  assert.equal(digest(worldBytes), "ccddb0d784d5bb5bfb9e85fec8eb3353f020cce2751cf5f3a71f165a47442c72");
  const context = { schemaVersion: 1, runId: world.payload.runId, treeId: world.payload.treeId,
    taskSha256: world.payload.taskSha256, runtimeSha256: world.payload.runtimeSha256,
    policySha256: world.payload.policy.sha256, baselineSha256: world.payload.baselineSha256,
    checksSha256: world.payload.check.sha256 };
  return { file, world, receipt: { ...source, path: file }, context };
}

test("planner guidance historical replay accepts the exact actual guided world with its source context", async () => {
  const f = replayFixture(), replay = await openHistoricalReplay(f.file, f.receipt, f.context);
  assert.equal(replay.observe().status, "READY");
  assert.equal(replay.observe().source.policySha256, recorded.trees[1].policySha256);
  assert.equal(replay.observe().completion, null);
  assert.ok(replay.observe().limitations.some(line => line.includes("does not authorize a current solution")));
});

test("planner guidance historical replay leaves a foreign guidance policy context unobserved", async () => {
  const f = replayFixture();
  f.context.policySha256 = recorded.explorationPolicy.sha256;
  const replay = await openHistoricalReplay(f.file, f.receipt, f.context);
  assert.equal(replay.observe().status, "UNOBSERVED");
  assert.equal(replay.observe().reason, "historical_context_missing_or_changed");
  assert.equal(replay.observe().completion, null);
});

async function withAlteredWorld(mutate, inspect) {
  const f = replayFixture(), folder = await mkdtemp(path.join(os.tmpdir(), "planner-guidance-world-authority-"));
  try {
    mutate(f.world);
    f.world.payloadSha256 = hash(f.world.payload);
    const bytes = canonical(f.world) + "\n", file = path.join(folder, "world.json");
    const receipt = { ...f.receipt, path: file, payloadSha256: f.world.payloadSha256, sha256: digest(bytes) };
    await writeFile(file, bytes);
    await inspect(file, receipt, f.context);
  } finally { await rm(folder, { recursive: true, force: true }); }
}

test("planner guidance historical replay rejects missing delivery evidence even after world and receipt rehashing", async () => {
  await withAlteredWorld(world => { delete world.payload.tree.plannerGuidanceReceipt; }, async (file, receipt, context) => {
    await assert.rejects(openHistoricalReplay(file, receipt, context), /policy|guidance|world|receipt/i);
  });
});

test("planner guidance cannot authorize a recorded champion whose exact executable evidence fails", async () => {
  await withAlteredWorld(world => {
    const revision = world.payload.tree.branches[0].revisions.at(-1);
    revision.checks.status = "FAIL";
    revision.checks.exitCode = 1;
  }, async (file, receipt, context) => {
    await assert.rejects(openHistoricalReplay(file, receipt, context), /selection|check|evidence|history/i);
  });
});

const initialBytes = readFileSync(new URL("./fixtures/planner-guidance-authority-initial.json", import.meta.url));
const initialRecorded = JSON.parse(initialBytes);
test("planner guidance authority admits real explicit initial guidance without a deployment receipt", () => {
  const report = structuredClone(initialRecorded), tree = report.trees.at(-1);
  assert.equal(digest(initialBytes), "fe98f76573b4d078cb27ffe92db54245203dc84708ed8c765398f325addb4fbb");
  assert.equal(report.runtimeSha256, "e7399a6d1d9fea42d49d0a52aaf9d80a4ef0f650b620be251e22eb396e51afe7");
  assert.deepEqual(report.policyUpdates, []);
  assert.deepEqual(report.policyEvaluations, []);
  assert.deepEqual(report.explorationPolicy.guidance, [GUIDANCE]);
  assert.equal(tree.explorationPolicy.revision, 0);
  const observed = observeExploration(report, tree);
  assert.equal(observed.limits.maxStagnantExpansions, 1);
  assert.equal(observed.limits.maxStagnantExpansions, report.config.maxStagnantExpansions);
  assert.equal(report.champion, null, "configuration guidance alone does not authorize a solution");
});

test("planner guidance authority rejects a rehashed initial policy that changes the configured stagnation limit", () => {
  const report = structuredClone(initialRecorded), tree = report.trees.at(-1);
  const changed = structuredClone(report.explorationPolicy);
  changed.definition.maxStagnantExpansions = 2;
  rehash(changed);
  report.explorationPolicy = changed;
  for (const tree of report.trees) {
    tree.explorationPolicy = changed;
    tree.policySha256 = changed.sha256;
    tree.plannerGuidanceReceipt.policySha256 = changed.sha256;
    rehash(tree.plannerGuidanceReceipt);
  }
  assert.throws(() => observeExploration(report, tree), /policy|authority|guidance|limit/i);
});

test("planner guidance authority rejects an unhandled proposal mode after evaluation and receipt rehashing", () => {
  const f = fixture();
  f.receipt.proposalMode = "foreign-guidance-mode";
  f.evaluation.proposalMode = "foreign-guidance-mode";
  rehashEvaluation(f);
  rejects(f);
});

test("planner guidance authority rejects missing anchored world evidence after rehashing", () => {
  const f = fixture();
  delete f.arms.candidate.plannerWorldEvidence;
  rehashEvaluation(f);
  rejects(f);
});

test("planner guidance authority rejects invented success credit beyond the exact child-world champion", () => {
  const f = fixture();
  assert.equal(f.arms.candidate.verifiedSuccess, 1);
  f.arms.candidate.verifiedSuccess = 2;
  rehashEvaluation(f);
  rejects(f);
});

test("planner guidance authority rejects malformed model guidance despite a claimed candidate status and fresh wrapper hashes", () => {
  const f = fixture();
  f.proposal.response = JSON.stringify({ schemaVersion: 1, guidance: [42] });
  rehashProposal(f);
  rejects(f);
});

test("planner guidance authority rejects a deployment receipt whose rehashed chain points to itself", () => {
  const f = fixture();
  f.receipt.previousReceiptSha256 = f.receipt.sha256;
  rehash(f.receipt);
  rejects(f);
});

test("planner guidance authority rejects SDK attempt counts smaller than the anchored child-world requests", () => {
  const f = fixture();
  assert.equal(f.arms.candidate.sdkAttempts, 9);
  f.arms.candidate.sdkAttempts = 1;
  rehashEvaluation(f);
  rejects(f);
});

test("planner guidance authority rejects reduced token usage absent from the anchored child-world measurement", () => {
  const f = fixture();
  assert.equal(f.arms.candidate.usage.tokens.total, 9 * 15);
  f.arms.candidate.usage.tokens.total = 0;
  rehashEvaluation(f);
  rejects(f);
});

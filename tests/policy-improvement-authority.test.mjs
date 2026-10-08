import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { observeExploration } from "../pi_swarm.mjs";

// Independent canonical encoding and literal policy contract: do not borrow the
// runtime's private constructor or validator to generate an accepted witness.
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  return JSON.stringify(value);
}
const sha256 = value => createHash("sha256").update(canonical(value)).digest("hex");
function policy(config, revision = 0) {
  const body = { schemaVersion: 1, id: "fixed-four-branch-v1", revision,
    definition: { branchCount: 4, concurrentBranches: 4,
      maxTrees: config.maxTrees, maxExpansions: config.maxExpansions,
      maxStagnantExpansions: config.maxStagnantExpansions + revision, progressHistoryStates: 8,
      assignments: "one frozen planner assignment per branch per tree", revisionMode: "independent own-parent revisions",
      selection: "first terminal PASS + ACCEPT branch in planner assignment order",
      finalization: "wait for all four branches to terminate", limitsApplied: "after current revision evaluation",
      stopping: ["verified champion", "maximum trees", "repeated tree outcome",
        "one review-only tree without checks", "planning or shared infrastructure failure", "trusted-check snapshot change"] } };
  return { ...body, sha256: sha256(body) };
}

function fixture({ treeIndex = 1, revision = 0, initialThreshold = 1 } = {}) {
  const config = { maxTrees: 2, maxExpansions: 3, maxStagnantExpansions: initialThreshold };
  const currentPolicy = policy(config, revision), initialPolicy = policy(config);
  const treeId = "T" + treeIndex;
  const tree = { id: treeId, index: treeIndex, explorationPolicy: currentPolicy, policySha256: currentPolicy.sha256,
    explorationActionSchemaVersion: 1, explorationActions: [], boardFinalized: false, champion: null,
    branches: ["A", "B", "C", "D"].map(id => {
      const assignment = { approach: "literal branch " + id };
      return { id, status: "ACTIVE", finishedAt: null, assignment, assignmentSha256: sha256(assignment),
        seed: { id: id + "0", uid: treeId + "/" + id + "0", artifactSha256: "3".repeat(64) },
        revisions: [], stagnantExpansionCount: 0 };
    }) };
  const previous = { id: "T1", index: 1, explorationPolicy: initialPolicy, policySha256: initialPolicy.sha256,
    boardFinalized: true, finishedAt: "2026-10-06T00:00:00.000Z", status: "COMPLETED_NO_CHAMPION",
    worldReceipt: { schemaVersion: 1, runId: "authority-run", treeId: "T1", sha256: "6".repeat(64) } };
  const report = { runId: "authority-run", taskSha256: "1".repeat(64), baselineSha256: "3".repeat(64),
    explorationPolicy: initialPolicy, config, check: { sha256: "4".repeat(64) },
    coordinator: { explorationActions: [] }, policyEvaluations: [], policyUpdates: [],
    trees: treeIndex === 1 ? [tree] : [previous, tree] };
  return { report, tree, previous };
}

test("tree policy authority rejects a rehashed negative revision before admitting expansion", () => {
  const { report, tree } = fixture({ revision: -1, initialThreshold: 2 });
  assert.throws(() => observeExploration(report, tree), /policy|authority|revision/i);
});

test("tree policy authority keeps the first tree on the initial policy despite a valid candidate hash", () => {
  const { report, tree } = fixture({ revision: 1 });
  assert.throws(() => observeExploration(report, tree), /policy|authority|revision|receipt/i);
});

test("tree policy authority rejects a later candidate without a deployed controller receipt", () => {
  const { report, tree } = fixture({ treeIndex: 2, revision: 1 });
  assert.throws(() => observeExploration(report, tree), /policy|authority|revision|receipt/i);
});

test("tree policy authority preserves an unchanged second-tree policy without an update receipt", () => {
  const { report, tree } = fixture({ treeIndex: 2 });
  const observation = observeExploration(report, tree);
  assert.equal(observation.policySha256, report.explorationPolicy.sha256);
  assert.equal(observation.limits.maxStagnantExpansions, 1);
  assert.ok(observation.branches.every(branch => branch.canContinue));
});

const recordedBytes = readFileSync(new URL("./fixtures/policy-improvement-authority.json", import.meta.url));
const recorded = JSON.parse(recordedBytes);
function recordedFixture() {
  const report = structuredClone(recorded);
  return { report, tree: report.trees.at(-1), receipt: report.policyUpdates[0], evaluation: report.policyEvaluations[0] };
}
function rehash(value) {
  const { sha256: _, ...body } = value;
  value.sha256 = sha256(body);
}

test("tree policy authority fixture pins actual public CLI controller records", () => {
  assert.equal(createHash("sha256").update(recordedBytes).digest("hex"),
    "d50ffb85440cf72ee630def4b85c25f65a5a8df1a2f851f37f9721a0cfda13d9");
  assert.equal(recorded.status, "VERIFIED_CANDIDATE");
  assert.equal(recorded.config.maxTrees, 3);
  assert.equal(recorded.policyUpdates[0].decision, "DEPLOYED");
  assert.equal(recorded.policyEvaluations[0].pairs[0].arms.candidate.changedDecisionExercised, true);
  assert.ok(Object.values(recorded.policyEvaluations[0].pairs[0].arms)
    .every(arm => arm.historicalValidation.status === "READY"));
});

test("tree policy authority admits an actual deployed second-tree policy", () => {
  const { report, tree } = recordedFixture();
  const observation = observeExploration(report, tree);
  assert.equal(observation.policySha256, report.policyUpdates[0].nextPolicySha256);
  assert.equal(observation.limits.maxStagnantExpansions, 2);
});

for (const [label, mutate] of [
  ["foreign run", receipt => { receipt.runId = "foreign-run"; }],
  ["foreign task", receipt => { receipt.taskSha256 = "0".repeat(64); }],
  ["incorrect receipt identity", receipt => { receipt.id = "foreign-run/policy/1"; }],
  ["wrong completed tree", receipt => { receipt.fromTreeId = "T2"; receipt.nextTreeId = "T3"; }],
  ["wrong completed world", receipt => { receipt.worldSha256 = "0".repeat(64); }],
  ["wrong candidate definition", receipt => { receipt.candidate.definition.selection = "unverified fallback"; rehash(receipt.candidate); }],
  ["wrong canonical evaluation reference", receipt => { receipt.evaluation.sha256 = "0".repeat(64); }],
]) {
  test("tree policy authority rejects rehashed deployment receipt with " + label, () => {
    const { report, tree, receipt } = recordedFixture();
    mutate(receipt);
    rehash(receipt);
    assert.throws(() => observeExploration(report, tree), /policy|authority|receipt|evaluation/i);
  });
}

test("tree policy authority rejects a rehashed evaluation from a different completed tree", () => {
  const { report, tree, receipt, evaluation } = recordedFixture();
  evaluation.fromTreeId = "T9";
  rehash(evaluation);
  receipt.evaluation.sha256 = evaluation.sha256;
  rehash(receipt);
  assert.throws(() => observeExploration(report, tree), /policy|authority|receipt|evaluation/i);
});

for (const [field, value] of [["schemaVersion", 99], ["runId", "foreign-run"], ["treeId", "T9"],
  ["taskSha256", "0".repeat(64)], ["policySha256", "0".repeat(64)]]) {
  test("tree policy authority rejects a foreign completed-world receipt " + field + " with an unchanged file hash", () => {
    const { report, tree } = recordedFixture();
    report.trees[0].worldReceipt[field] = value;
    assert.throws(() => observeExploration(report, tree), /policy|authority|receipt|world/i);
  });
}

test("tree policy authority inherits an already deployed policy for a third tree without a new update", () => {
  const { report, tree: second } = recordedFixture();
  const third = { ...second, id: "T3", index: 3, status: "PLANNING", finishedAt: null,
    worldReceipt: null, boardFinalized: false, champion: null, explorationActions: [],
    branches: second.branches.map(branch => ({ id: branch.id, status: "ACTIVE", finishedAt: null,
      assignment: structuredClone(branch.assignment), assignmentSha256: branch.assignmentSha256,
      seed: { id: branch.id + "0", uid: "T3/" + branch.id + "0", artifactSha256: report.baselineSha256 },
      revisions: [], stagnantExpansionCount: 0 })) };
  report.trees.push(third);
  const observation = observeExploration(report, third);
  assert.equal(report.policyUpdates.length, 1);
  assert.equal(observation.policySha256, second.explorationPolicy.sha256);
  assert.equal(observation.limits.maxStagnantExpansions, 2);
  assert.ok(observation.branches.every(branch => branch.canContinue));
});

test("tree policy authority rejects legacy missing historical proof after evaluation and receipt rehashing", () => {
  const bytes = readFileSync(new URL("../reports/2026-10-06-dream-rsi-step-5b/before-fixtures/policy-improvement-authority.json", import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"),
    "61f7ef52137fd1c25d77752702bb590f10e37b73617f96d6c1d235c4825203ee");
  const report = JSON.parse(bytes);
  assert.ok(Object.values(report.policyEvaluations[0].pairs[0].arms).every(arm => arm.historicalValidation === undefined),
    "the preserved real caller input omitted validation; do not invent READY evidence");
  rehash(report.policyEvaluations[0]);
  report.policyUpdates[0].evaluation.sha256 = report.policyEvaluations[0].sha256;
  rehash(report.policyUpdates[0]);
  assert.throws(() => observeExploration(report, report.trees.at(-1)), /policy|authority|receipt|evaluation/i);
});

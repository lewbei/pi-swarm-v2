import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const runtime = process.env.PI_SWARM_AUTHORITY_RUNTIME
  ? pathToFileURL(path.resolve(process.env.PI_SWARM_AUTHORITY_RUNTIME)) : new URL("../pi_swarm.mjs", import.meta.url);
const { observeExploration, scoreDreamRsiObjective, openContinuationReplay } = await import(runtime);
const canonical = value => Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]"
  : value && typeof value === "object" ? "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}"
    : JSON.stringify(value);
const digest = value => createHash("sha256").update(value).digest("hex");
const hash = value => digest(canonical(value));
const rehash = value => { const { sha256: _, ...body } = value; value.sha256 = hash(body); };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != hand oracle ${expected}`);

// This accepted fixture is an untouched completed controller report. Only the
// isolated rejected copies below alter evidence and renew every enclosing hash.
const bytes = readFileSync(new URL("./fixtures/planner-equation-authority.json", import.meta.url));
const recorded = JSON.parse(bytes);
const provenance = JSON.parse(readFileSync(new URL("./fixtures/planner-equation-authority.provenance.json", import.meta.url)));
const GUIDANCE = "For every approach, explicitly check strict boundaries, duplicates, and preservation of the input.";
const WORLD_HASHES = {
  T1: "1de820f6f75d8ed19ced2de5d21960900c7b494656208feba5e89752b0be75ba",
  T2: "28c0f3c7bc4b0118b6668d6e85fac89673a997dd51ae1d8bc8c86e42a774efbb",
  incumbent: "425b3f35d5474b9347c61b7aa3d09ebf9022ee68e05c19c96d02cff297eec1c6",
  candidate: "9d118bffcd2ddfb7204faaeabc782d51babe99aa378814c75049a697260849b2",
};

function fixture() {
  const report = structuredClone(recorded), tree = report.trees.at(-1);
  const evaluation = report.policyEvaluations[0], receipt = report.policyUpdates[0];
  return { report, tree, evaluation, receipt, objective: evaluation.plannerObjective,
    pair: evaluation.pairs[0], arms: evaluation.pairs[0].arms };
}
function rehashEvaluation(f) {
  rehash(f.evaluation);
  f.receipt.evaluation.sha256 = f.evaluation.sha256;
  rehash(f.receipt);
}
function rehashObjective(f) {
  const objective = f.evaluation.plannerObjective;
  if (objective) {
    for (const trajectory of objective.trajectories) {
      for (const rows of Object.values(trajectory.arms)) {
        for (const row of rows) {
          let previousReceiptSha256 = null;
          for (const batch of row.batches) {
            batch.previousReceiptSha256 = previousReceiptSha256;
            rehash(batch); previousReceiptSha256 = batch.sha256;
          }
        }
      }
    }
    rehash(objective);
    f.receipt.plannerObjectiveSha256 = objective.sha256;
  } else f.receipt.plannerObjectiveSha256 = null;
  f.receipt.objectiveSha256 = f.evaluation.objective === undefined ? null : hash(f.evaluation.objective);
  rehashEvaluation(f);
}
function recomputeClaimedScores(f) {
  for (const role of ["incumbent", "candidate"]) {
    const worlds = f.objective.references.map((reference, index) => ({
      id: reference.id, referenceDiscoveryNodes: reference.referenceDiscoveryNodes,
      referenceBestScore: reference.referenceBestScore,
      budgetSweep: f.objective.trajectories[index].arms[role].map(
        ({ rho, discoveryNodes, bestRevealedScore, completedBatches }) =>
          ({ rho, discoveryNodes, bestRevealedScore, completedBatches })),
    }));
    f.objective[role] = scoreDreamRsiObjective({ schemaVersion: 1, lambda: f.evaluation.objective.lambda, worlds });
  }
}
function changePack(f, mutate) {
  const pack = JSON.parse(f.evaluation.inputs.packEvidence);
  mutate(pack);
  f.evaluation.inputs.packEvidence = JSON.stringify(pack);
  f.evaluation.inputs.packSha256 = digest(f.evaluation.inputs.packEvidence);
  f.report.policyImprovement.packSha256 = f.evaluation.inputs.packSha256;
}
function changeWorld(f, role, mutate) {
  const arm = f.arms[role], world = JSON.parse(arm.plannerWorldEvidence);
  mutate(world);
  world.payloadSha256 = hash(world.payload);
  arm.plannerWorldEvidence = canonical(world) + "\n";
  arm.worldReceipt.payloadSha256 = world.payloadSha256;
  arm.worldReceipt.sha256 = digest(arm.plannerWorldEvidence);
  arm.historicalValidation.worldSha256 = arm.worldReceipt.sha256;
  f.objective.references[0].sourceWorldSha256s[role] = arm.worldReceipt.sha256;
  for (const row of f.objective.trajectories[0].arms[role]) {
    for (const batch of row.batches) batch.worldSha256 = arm.worldReceipt.sha256;
  }
}
function rehashHistoricalContext(f, role) {
  const arm = f.arms[role];
  arm.historicalValidation.contextSha256 = hash({ schemaVersion: 1,
    runId: arm.worldReceipt.runId, treeId: arm.worldReceipt.treeId,
    taskSha256: f.pair.taskSha256, runtimeSha256: f.evaluation.runtimeSha256,
    policySha256: arm.policySha256, baselineSha256: arm.baselineSha256, checksSha256: arm.checksSha256 });
}
function rejects(f) {
  const { sha256: evaluationSha256, ...evaluationBody } = f.evaluation;
  const { sha256: receiptSha256, ...receiptBody } = f.receipt;
  assert.equal(evaluationSha256, hash(evaluationBody));
  assert.equal(receiptSha256, hash(receiptBody));
  assert.equal(f.receipt.evaluation.sha256, evaluationSha256);
  if (f.evaluation.plannerObjective) {
    const { sha256: objectiveSha256, ...objectiveBody } = f.evaluation.plannerObjective;
    assert.equal(objectiveSha256, hash(objectiveBody));
    assert.equal(f.receipt.plannerObjectiveSha256, objectiveSha256);
  }
  assert.throws(() => observeExploration(f.report, f.tree), /policy|authority|receipt|guidance|evaluation|objective|JSON/i);
}

test("P5: pinned pre-change runtime capture retains its ordinary continuation contract", async () => {
  const directory = new URL("../reports/2026-10-07-planner-equation-update/baseline-execution/run/", import.meta.url);
  const report = JSON.parse(readFileSync(new URL("run.json", directory)));
  assert.equal(report.runtimeSha256, "1dc88df47589abc56ccf112618d2ef2f5cbddacd7c6214c891277638d250c384");
  assert.equal(report.status, "NO_VERIFIED_CHAMPION");
  assert.equal(report.usage.measuredAttempts, 17);
  const file = new URL("trees/T1/world.json", directory).pathname;
  const { payload } = JSON.parse(readFileSync(file));
  const context = { schemaVersion: 1, runId: payload.runId, treeId: payload.treeId,
    taskSha256: payload.taskSha256, runtimeSha256: payload.runtimeSha256,
    policySha256: payload.policy.sha256, baselineSha256: payload.baselineSha256, checksSha256: payload.check.sha256 };
  const replay = await openContinuationReplay(file, { ...report.trees[0].worldReceipt, path: file }, context,
    { schemaVersion: 1, id: "stagnation-1", maxStagnantExpansions: 1 });
  for (const id of ["A", "B", "C", "D"]) {
    while (replay.observe().branches.find(branch => branch.id === id).status === "ACTIVE") {
      assert.equal(replay.step(id).status, "OBSERVED");
    }
  }
  assert.equal(replay.observe().status, "COMPLETED");
  assert.deepEqual(replay.observe().score, { verifiedSuccess: 0, recordedSdkAttempts: 17 });
  assert.equal(replay.observe().newModelCalls, 0);
  assert.equal(replay.observe().champion, null);
});

test("P4: equation authority pins untouched report bytes, runtime and every original source-world hash", () => {
  assert.equal(bytes.length, 695689);
  assert.equal(digest(bytes), "aecdc13f7287a405c1d3b5c42583e8972904aff3c3e450633b8b55d8fddd50f8");
  assert.equal(provenance.fixtureBytes, bytes.length);
  assert.equal(provenance.fixtureSha256, digest(bytes));
  assert.equal(provenance.sourceReportSha256, digest(bytes));
  assert.equal(recorded.runtimeSha256, "45f283ba5b61295ef2eff06e91ceca62a16ee766ae644754ea3eb68518cc6d70");
  assert.equal(provenance.runtimeSha256, recorded.runtimeSha256);
  assert.equal(provenance.runId, recorded.runId);
  assert.equal(recorded.status, "VERIFIED_CANDIDATE");
  assert.equal(recorded.policyUpdates[0].decision, "DEPLOYED");
  for (const tree of recorded.trees) {
    assert.equal(tree.worldReceipt.sha256, WORLD_HASHES[tree.id]);
    assert.equal(provenance.worlds[tree.id].sha256, tree.worldReceipt.sha256);
    assert.equal(provenance.worlds[tree.id].payloadSha256, tree.worldReceipt.payloadSha256);
  }
  for (const role of ["incumbent", "candidate"]) {
    const arm = recorded.policyEvaluations[0].pairs[0].arms[role], world = JSON.parse(arm.plannerWorldEvidence);
    assert.equal(digest(arm.plannerWorldEvidence), WORLD_HASHES[role]);
    assert.equal(arm.worldReceipt.sha256, WORLD_HASHES[role]);
    assert.equal(provenance.worlds[role].sha256, arm.worldReceipt.sha256);
    assert.equal(provenance.worlds[role].payloadSha256, world.payloadSha256);
    assert.equal(hash(world.payload), world.payloadSha256);
    assert.equal(world.payload.runtimeSha256, recorded.runtimeSha256);
    assert.equal(provenance.worlds[role].runId, world.payload.runId);
  }
});

test("P4: actual complete paired objective authorizes delivered next-tree guidance without artifact authority", () => {
  const f = fixture(), observed = observeExploration(f.report, f.tree);
  assert.equal(observed.policySha256, f.tree.explorationPolicy.sha256);
  assert.equal(observed.limits.maxStagnantExpansions, f.report.config.maxStagnantExpansions);
  assert.deepEqual(f.tree.explorationPolicy.guidance, [GUIDANCE]);
  assert.equal(f.objective.status, "SCORED");
  assert.equal(f.objective.solutionAuthority, false);
  assert.equal(f.objective.incumbent.solutionAuthority, false);
  assert.equal(f.objective.candidate.solutionAuthority, false);
  assert.deepEqual(f.objective.references.map(row => [row.referenceDiscoveryNodes, row.referenceBestScore]), [[12, 1]]);
  near(f.objective.incumbent.value, -7 / 200);
  near(f.objective.candidate.value, 391 / 600);
  for (const role of ["incumbent", "candidate"]) {
    assert.deepEqual(f.objective.trajectories[0].arms[role].map(row => row.rho), [0, 0.25, 0.5, 0.75, 1]);
    assert.deepEqual(f.objective.trajectories[0].arms[role].map(row => row.nodeBudget), [12, 9, 6, 3, 0]);
    assert.deepEqual(f.objective.trajectories[0].arms[role][3].revealedRevisionUids, []);
    assert.deepEqual(f.objective.trajectories[0].arms[role][3].batches, []);
  }
  assert.deepEqual([f.objective.newModelCalls, f.objective.newToolCalls, f.objective.newCheckCalls], [0, 0, 0]);
});

const objectiveMutations = [
  ["invented scalar value", f => { f.objective.candidate.value += 1; }],
  ["foreign shared reference B", f => { f.objective.references[0].referenceDiscoveryNodes = 13; recomputeClaimedScores(f); }],
  ["foreign shared reference S", f => { f.objective.references[0].referenceBestScore = 2; recomputeClaimedScores(f); }],
  ["zero reference S credited by substituting one", f => { f.objective.references[0].referenceBestScore = 0; }],
  ["unknown reference quality credited by substituting one", f => { f.objective.references[0].referenceBestScore = null; }],
  ["omitted rho", f => { f.objective.trajectories[0].arms.candidate.pop(); }],
  ["forged bounded discovery count", f => { f.objective.trajectories[0].arms.candidate[0].discoveryNodes = 3; recomputeClaimedScores(f); }],
  ["forged revealed quality", f => { f.objective.trajectories[0].arms.candidate[0].bestRevealedScore = 0; recomputeClaimedScores(f); }],
  ["forged completed batch count", f => { f.objective.trajectories[0].arms.candidate[0].completedBatches = 2; recomputeClaimedScores(f); }],
  ["foreign revealed revision UID", f => { f.objective.trajectories[0].arms.candidate[0].revealedRevisionUids[0] = "T1/A2"; }],
  ["missing batch parent", f => { delete f.objective.trajectories[0].arms.incumbent[0].batches[1].parentRevisionUids; }],
  ["foreign batch parent", f => { f.objective.trajectories[0].arms.incumbent[0].batches[1].parentRevisionUids[0] = "T1/A1"; }],
  ["foreign batch artifact", f => { f.objective.trajectories[0].arms.candidate[0].batches[0].artifactSha256s[0] = "0".repeat(64); }],
  ["foreign source action", f => { f.objective.trajectories[0].arms.candidate[0].batches[0].sourceActionSha256 = "0".repeat(64); }],
  ["initial BATCH4 split into a three-node budget", f => {
    const rows = f.objective.trajectories[0].arms.candidate, row = rows[3], batch = structuredClone(rows[0].batches[0]);
    batch.rho = row.rho; batch.nodeBudget = row.nodeBudget;
    for (const key of ["revisionUids", "artifactSha256s", "parentRevisionUids"]) batch[key] = batch[key].slice(0, 3);
    row.discoveryNodes = 3; row.bestRevealedScore = 1; row.completedBatches = 1;
    row.revealedRevisionUids = [...batch.revisionUids]; row.batches = [batch];
    recomputeClaimedScores(f);
  }],
  ["objective claims final artifact authority", f => { f.objective.solutionAuthority = true; }],
];
for (const [name, mutate] of objectiveMutations) {
  test(`P4: equation authority rejects ${name} after all objective, evaluation and receipt hashes are renewed`, () => {
    const f = fixture(); mutate(f); rehashObjective(f); rejects(f);
  });
}

test("P4: equation authority rejects a changed explicit lambda with internally recomputed scores and pack hashes", () => {
  const f = fixture();
  f.evaluation.objective.lambda = 0.2;
  f.objective.objective.lambda = 0.2;
  changePack(f, pack => { pack.objective.lambda = 0.2; });
  recomputeClaimedScores(f); rehashObjective(f); rejects(f);
});

for (const [name, mutate] of [
  ["missing evaluation objective configuration", f => { delete f.evaluation.objective; }],
  ["missing report objective configuration", f => { delete f.report.policyImprovement.objective; }],
  ["missing planner objective", f => { delete f.evaluation.plannerObjective; }],
  ["missing raw pack evidence", f => { delete f.evaluation.inputs.packEvidence; }],
  ["changed raw task pack with renewed byte hash", f => { changePack(f, pack => { pack.tasks[0].task += " FOREIGN TASK"; }); }],
  ["omitted task from the original pool", f => { f.evaluation.pairs = []; }],
  ["unmeasured additional advertised task", f => {
    changePack(f, pack => { pack.tasks.push({ ...pack.tasks[0], id: "omitted-task", task: "A different independent task." }); });
    const snapshot = structuredClone(f.evaluation.inputs.tasks[0]);
    snapshot.id = "omitted-task"; snapshot.task = "A different independent task."; snapshot.taskSha256 = digest(snapshot.task);
    f.evaluation.inputs.tasks.push(snapshot);
  }],
]) {
  test(`P4: equation authority rejects ${name} after renewed enclosing hashes`, () => {
    const f = fixture(); mutate(f); rehashObjective(f); rejects(f);
  });
}

test("P4: equation receipt markers prevent silently downgrading a schema2 deployment to schema1", () => {
  const f = fixture();
  delete f.report.policyImprovement.objective;
  delete f.evaluation.objective;
  delete f.evaluation.plannerObjective;
  delete f.evaluation.inputs.packEvidence;
  assert.ok(f.receipt.objectiveSha256 && f.receipt.plannerObjectiveSha256);
  rehashEvaluation(f); rejects(f);
});

for (const [field, value] of [
  ["schemaVersion", 2], ["treeId", "FOREIGN_TREE"],
  ["taskSha256", "0".repeat(64)], ["policySha256", "0".repeat(64)],
]) {
  test(`P4: equation authority rejects foreign source-world receipt ${field} after context and enclosing hashes are renewed`, () => {
    const f = fixture();
    f.arms.candidate.worldReceipt[field] = value;
    rehashHistoricalContext(f, "candidate");
    rehashObjective(f); rejects(f);
  });
}

for (const [name, mutate] of [
  ["missing source world witness", f => { delete f.arms.candidate.plannerWorldEvidence; }],
  ["missing source world receipt", f => { delete f.arms.candidate.worldReceipt; }],
  ["foreign source-world reference", f => { f.objective.references[0].sourceWorldSha256s.candidate = "0".repeat(64); }],
  ["foreign source task", f => { changeWorld(f, "candidate", world => { world.payload.task += " FOREIGN TASK"; world.payload.taskSha256 = digest(world.payload.task); }); }],
  ["stale source runtime", f => { changeWorld(f, "candidate", world => { world.payload.runtimeSha256 = "0".repeat(64); }); }],
  ["foreign source check", f => { changeWorld(f, "candidate", world => { world.payload.check.command = ["foreign", "check"]; }); }],
  ["changed source timeout", f => { changeWorld(f, "incumbent", world => { world.payload.check.timeoutMs += 1; }); }],
  ["changed source criterion manifest", f => { changeWorld(f, "incumbent", world => { world.payload.check.criteriaManifestSha256 = "0".repeat(64); }); }],
  ["missing exact check artifact binding", f => { changeWorld(f, "candidate", world => { delete world.payload.tree.branches[0].revisions[0].checks.artifactSha256; }); }],
  ["foreign exact approval artifact binding", f => { changeWorld(f, "candidate", world => { world.payload.tree.branches[0].revisions[0].verdict.artifactSha256 = "0".repeat(64); }); }],
  ["missing exact approval", f => { changeWorld(f, "candidate", world => { delete world.payload.tree.branches[0].revisions[0].verdict; }); }],
  ["foreign source lineage", f => { changeWorld(f, "candidate", world => { world.payload.tree.branches[0].revisions[0].parentRevisionUid = "T1/B0"; }); }],
  ["unknown source quality carrying stale numeric credit", f => { changeWorld(f, "incumbent", world => { world.payload.tree.branches[0].revisions[0].verifierStatus = "UNKNOWN"; }); }],
]) {
  test(`P4: equation authority rejects ${name} despite rehashed world, objective, evaluation and receipt wrappers`, () => {
    const f = fixture(); mutate(f); rehashObjective(f); rejects(f);
  });
}

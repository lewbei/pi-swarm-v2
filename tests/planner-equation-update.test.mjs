import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { GUIDANCE } from "./mocks/planner-guidance-sdk.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixture = path.join(root, "tests/fixtures/planner-guidance");
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != hand oracle ${expected}`);

async function runCase(name, options = {}) {
  const persisted = process.env.PI_SWARM_EQUATION_EVIDENCE_ROOT;
  const directory = persisted ? path.join(persisted, name) : await mkdtemp(path.join(os.tmpdir(), "pi-equation-update-"));
  await mkdir(directory, { recursive: true });
  const inputs = path.join(directory, "inputs"), out = path.join(directory, "run");
  await cp(fixture, inputs, { recursive: true });
  const pack = { schemaVersion: 2,
    objective: { schemaVersion: 1, id: "dream-rsi-v2-equation-1", lambda: 0.1 },
    tasks: [{ id: "independent-guidance", workspace: "workspace", check: "check.json",
      task: "GUIDANCE EVALUATION TASK. Implement task.md from this independent original baseline." }] };
  options.changePack?.(pack);
  await writeFile(path.join(inputs, "pack.json"), JSON.stringify(pack));
  const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock",
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/planner-equation-sdk.mjs"),
    PI_SWARM_MAX_TREES: "2", PI_SWARM_MAX_EXPANSIONS: "3", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1",
    PI_SWARM_CHECK: path.join(fixture, "check.json"), PI_SWARM_POLICY_IMPROVEMENT: "1",
    PI_SWARM_POLICY_PROPOSAL: "planner-guidance", PI_SWARM_POLICY_EVAL_TASKS: path.join(inputs, "pack.json"),
    ...options.env };
  delete env.PI_SWARM_MAX_ROUNDS; delete env.PI_SWARM_PLANNER_GUIDANCE;
  delete env.SWARM_TEST_OUTPUT_DIR; delete env.SWARM_TEST_GUIDANCE_CASE;
  const child = spawn(process.execPath, [path.join(root, "pi_swarm.mjs"), path.join(fixture, "workspace"), out,
    "GUIDANCE DISCOVERY TASK. Implement task.md."], { env });
  let consoleText = "";
  child.stdout.on("data", data => { consoleText += data; }); child.stderr.on("data", data => { consoleText += data; });
  const exitCode = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
  await writeFile(path.join(directory, "console.log"), consoleText);
  const report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8"));
  return { report, exitCode, consoleText, directory, persisted,
    cleanup: () => persisted ? Promise.resolve() : rm(directory, { recursive: true, force: true }) };
}

test("P1: equation score earns next-tree planner guidance through fresh source-bound evaluations", async () => {
  const run = await runCase("positive");
  try {
    const { report } = run;
    assert.equal(run.exitCode, 0, run.consoleText + report.error);
    const evaluation = report.policyEvaluations[0], objective = evaluation.plannerObjective;
    assert.equal(report.policyUpdates[0].decision, "DEPLOYED");
    assert.equal(objective.status, "SCORED");
    assert.equal(objective.mode, "FRESH_PAIRED_CAPTURE_BUDGET_REPLAY");
    assert.equal(objective.solutionAuthority, false);
    assert.deepEqual(objective.references.map(row => [row.id, row.referenceDiscoveryNodes, row.referenceBestScore]),
      [["independent-guidance", 12, 1]]);
    near(objective.incumbent.value, -7 / 200); near(objective.candidate.value, 391 / 600);
    const old = objective.trajectories[0].arms.incumbent, next = objective.trajectories[0].arms.candidate;
    assert.deepEqual(old.map(row => [row.rho, row.nodeBudget, row.discoveryNodes, row.bestRevealedScore, row.completedBatches]),
      [[0, 12, 8, 0, 5], [0.25, 9, 8, 0, 5], [0.5, 6, 6, 0, 3], [0.75, 3, 0, 0, 0], [1, 0, 0, 0, 0]]);
    assert.deepEqual(next.map(row => [row.discoveryNodes, row.bestRevealedScore, row.completedBatches]),
      [[4, 1, 1], [4, 1, 1], [4, 1, 1], [0, 0, 0], [0, 0, 0]]);
    assert.deepEqual(report.trees[1].explorationPolicy.guidance, [GUIDANCE]);
    assert.equal(report.trees[0].champion, null);
    assert.ok(report.trees[1].branches.every(branch => branch.revisions[0].checks.status === "PASS"
      && branch.revisions[0].verdict.decision === "ACCEPT"));
    for (const arm of Object.values(evaluation.pairs[0].arms)) {
      const physical = arm.usage.physicalAttemptAccounting;
      assert.equal(physical.completeness, "UNKNOWN");
      assert.equal(physical.sdkMeasuredInputTokens, arm.usage.tokens.input);
      assert.equal(physical.sdkMeasuredOutputTokens, arm.usage.tokens.output);
      assert.equal(physical.sdkMeasuredTotalTokens, arm.usage.tokens.total);
      assert.equal(physical.sdkReportedCostUsd, arm.usage.costUsd);
      assert.equal(physical.nativeAttemptInclusiveInputTokens, null);
      assert.equal(physical.nativeAttemptInclusiveOutputTokens, null);
      assert.equal(physical.nativeAttemptInclusiveTotalTokens, null);
      assert.equal(physical.nativeAttemptInclusiveSpendUsd, null);
      const invocationUsage = { ...arm.usage };
      delete invocationUsage.physicalAttemptAccounting;
      assert.deepEqual(invocationUsage, JSON.parse(arm.plannerWorldEvidence).payload.usage);
    }
    const shared = report.trees[1].plan.assignments.map(({ branch, ...assignment }) => assignment);
    assert.ok(shared.every(assignment => JSON.stringify(assignment) === JSON.stringify(shared[0])));
    assert.equal(report.usage.measuredAttempts, 55, "offline budget replays add no SDK attempts");
    assert.equal(report.usage.tokens.total, 825);
    const calls = (await readFile(path.join(report.outputDirectory, "sdk-calls.jsonl"), "utf8")).trim().split(/\n/).map(JSON.parse);
    const planner = calls.filter(call => call.role === "planner");
    assert.ok(!planner[0].prompt.includes(GUIDANCE));
    assert.equal(planner[1].prompt.split(GUIDANCE).length - 1, 1);
  } finally { await run.cleanup(); }
});

for (const [scenario, reference, incumbent, candidate, calls, reason] of [
  ["tie", [8, 1], 0.485, 0.485, [15, 10], "planner_objective_not_improved"],
  ["worse", [12, 1], 391 / 600, 93 / 200, [19, 18], "planner_objective_not_improved"],
  ["all-failure", [16, 0], null, null, [17, 17], "planner_objective_unavailable"],
]) {
  test("P3: " + scenario + " equation retains incumbent without a better complete score", async () => {
    const run = await runCase(scenario, { env: { SWARM_TEST_EQUATION_CASE: scenario } });
    try {
      const { report } = run, evaluation = report.policyEvaluations[0], objective = evaluation.plannerObjective;
      assert.equal(run.exitCode, 1, run.consoleText);
      assert.equal(report.status, "NO_VERIFIED_CHAMPION");
      assert.equal(report.error, null);
      assert.equal(report.policyUpdates[0].decision, "RETAINED");
      assert.equal(evaluation.reason, reason);
      assert.deepEqual(objective.references.map(row => [row.referenceDiscoveryNodes, row.referenceBestScore]), [reference]);
      if (incumbent === null) {
        assert.equal(objective.status, "UNAVAILABLE");
        assert.equal(objective.incumbent.value, null); assert.equal(objective.candidate.value, null);
      } else {
        assert.equal(objective.status, "SCORED");
        near(objective.incumbent.value, incumbent); near(objective.candidate.value, candidate);
      }
      const arms = evaluation.pairs[0].arms;
      assert.deepEqual([arms.incumbent.sdkAttempts, arms.candidate.sdkAttempts], calls);
      if (scenario !== "all-failure") {
        assert.equal(arms.candidate.changedDecisionExercised, true);
        assert.equal(arms.incumbent.verifiedSuccess, 1); assert.equal(arms.candidate.verifiedSuccess, 1);
        assert.ok(arms.candidate.sdkAttempts < arms.incumbent.sdkAttempts);
        assert.ok(arms.candidate.usage.tokens.total <= arms.incumbent.usage.tokens.total);
        assert.ok(arms.candidate.usage.toolCalls <= arms.incumbent.usage.toolCalls);
      }
      assert.equal(report.trees[1].explorationPolicy.sha256, report.explorationPolicy.sha256);
      assert.deepEqual(report.trees[1].explorationPolicy.guidance || [], []);
      assert.equal(report.champion, null);
    } finally { await run.cleanup(); }
  });
}

for (const [label, changePack, env] of [
  ["missing lambda", pack => { delete pack.objective.lambda; }],
  ["negative lambda", pack => { pack.objective.lambda = -1; }],
  ["wrong objective", pack => { pack.objective.id = "model-suggested-score"; }],
  ["unknown authority field", pack => { pack.objective.accept = true; }],
  ["wrong proposal mode", () => {}, { PI_SWARM_POLICY_PROPOSAL: "stagnation" }],
]) {
  test("P3: strict opt-in refuses " + label + " before model calls", async () => {
    const run = await runCase("invalid-" + label.replaceAll(" ", "-"), { changePack, env });
    try {
      assert.equal(run.exitCode, 1);
      assert.equal(run.report.status, "FAILED");
      assert.equal(run.report.trees.length, 0);
      assert.equal(run.report.usage.measuredAttempts, 0);
      assert.equal(run.report.policyEvaluations.length, 0);
    } finally { await run.cleanup(); }
  });
}

test("P3: unknown review prevents objective adoption despite cheaper verified candidate", async () => {
  const run = await runCase("unknown-review", { env: { SWARM_TEST_EQUATION_CASE: "unknown-review" } });
  try {
    const { report } = run, evaluation = report.policyEvaluations[0], objective = evaluation.plannerObjective;
    assert.equal(report.policyUpdates[0].decision, "RETAINED");
    assert.equal(evaluation.reason, "planner_objective_unavailable");
    assert.equal(objective.status, "UNAVAILABLE");
    assert.equal(objective.references[0].referenceBestScore, null);
    assert.equal(objective.incumbent.value, null); assert.equal(objective.candidate.value, null);
    const old = JSON.parse(evaluation.pairs[0].arms.incumbent.plannerWorldEvidence).payload.tree;
    assert.ok(old.branches[0].revisions.every(revision => revision.checks.status === "PASS"
      && revision.verifierStatus === "SUCCEEDED" && revision.verdict.decision === "UNKNOWN"));
    assert.ok(evaluation.pairs[0].arms.candidate.sdkAttempts < evaluation.pairs[0].arms.incumbent.sdkAttempts);
    assert.equal(report.trees[1].explorationPolicy.sha256, report.explorationPolicy.sha256);
    assert.equal(report.champion, null);
  } finally { await run.cleanup(); }
});

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixture = path.join(root, "tests/fixtures");
const script = path.join(root, "pi_swarm.mjs");
const sha256 = value => createHash("sha256").update(value).digest("hex");
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  return JSON.stringify(value);
}

function verifyReceipt(value) {
  const { sha256: actualHash, ...body } = value;
  assert.equal(actualHash, sha256(canonical(body)), "receipt binds its complete recorded evidence");
}

async function run(scenario = "win", options = {}) {
  const persisted = process.env.PI_SWARM_POLICY_EVIDENCE_ROOT;
  const outRoot = persisted ? path.resolve(persisted, options.label || scenario)
    : await mkdtemp(path.join(os.tmpdir(), "pi-swarm-policy-test-"));
  await mkdir(outRoot, { recursive: true });
  const packRoot = path.join(outRoot, "evaluation-inputs");
  await cp(path.join(fixture, "workspace"), path.join(packRoot, "workspace"), { recursive: true });
  await cp(path.join(fixture, "checks"), path.join(packRoot, "checks"), { recursive: true });
  await cp(path.join(fixture, "check.json"), path.join(packRoot, "check.json"));
  if (options.evaluationCheckCriteria) {
    const configPath = path.join(packRoot, "check.json");
    const config = JSON.parse(await readFile(configPath, "utf8"));
    config.criteria = structuredClone(options.evaluationCheckCriteria);
    await writeFile(configPath, JSON.stringify(config));
  }
  const pack = { schemaVersion: 1,
    tasks: [{ id: "independent-close-elements", workspace: "workspace", check: "check.json",
      task: "D5B EVALUATION TASK. Implement task.md using this independent evaluation baseline." }] };
  if (options.mutatePack) options.mutatePack(pack);
  await writeFile(path.join(packRoot, "tasks.json"), JSON.stringify(pack));
  const out = path.join(outRoot, "run");
  let runScript = script;
  if (options.mutation === "runtime") {
    runScript = path.join(outRoot, "runtime-copy.mjs");
    await cp(script, runScript);
    for (const module of ["nim-http-limiter.mjs", "empty-output-recovery.mjs",
      "branch-config.mjs", "process-runner.mjs", "file-tool-boundary.mjs"]) {
      await cp(path.join(root, module), path.join(outRoot, module));
    }
  }
  const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock",
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/policy-improvement-sdk.mjs"),
    PI_SWARM_MAX_TREES: "2", PI_SWARM_MAX_EXPANSIONS: "3", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1",
    PI_SWARM_CHECK: path.join(fixture, "check.json"), PI_SWARM_POLICY_IMPROVEMENT: "1",
    PI_SWARM_POLICY_EVAL_TASKS: path.join(packRoot, "tasks.json"), SWARM_TEST_POLICY_CASE: scenario,
    ...options.env };
  if (["frozen-command", "earlier-child-check"].includes(options.mutation)) env.SWARM_TEST_POLICY_MUTATION_MODE = options.mutation;
  else if (options.mutation) env.SWARM_TEST_POLICY_MUTATION_PATH = options.mutation === "runtime" ? runScript
    : options.mutation === "pack" ? path.join(packRoot, "tasks.json")
      : path.join(out, "policy-evaluations", "E1", "inputs", "independent-close-elements", "checks", "check.py");
  delete env.PI_SWARM_MAX_ROUNDS;
  delete env.SWARM_TEST_OUTPUT_DIR;
  for (const key of options.unset || []) delete env[key];
  const child = spawn(process.execPath, [runScript, path.join(fixture, "workspace"), out,
    "D5B DISCOVERY TASK. Implement task.md."], { env });
  let output = "";
  child.stdout.on("data", chunk => output += chunk);
  child.stderr.on("data", chunk => output += chunk);
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  if (persisted) await writeFile(path.join(outRoot, "cli.log"), output);
  let report;
  try { report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8")); }
  catch (error) {
    if (!options.allowMissingReport) throw new Error(`Missing run report, exit ${code}: ${output}; ${error.message}`);
  }
  return { code, outRoot, out, report, output,
    cleanup: () => persisted ? Promise.resolve() : rm(outRoot, { recursive: true, force: true }) };
}

async function callsOf(out) {
  try { return (await readFile(path.join(out, "sdk-calls.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse); }
  catch (error) { if (error.code === "ENOENT") return []; throw error; }
}

function attemptsOf(report) {
  return report.trees.flatMap(tree => [...tree.plannerAttempts, ...tree.plannerRepairAttempts,
    ...(tree.comparisonAttempts || []),
    ...tree.branches.flatMap(branch => branch.revisions.flatMap(revision => [...revision.workerAttempts, ...revision.verifierAttempts]))]);
}

async function verifyCalls(report, out, count, { nested = false, complete = true, comparisons = 0 } = {}) {
  const actualCalls = await callsOf(out);
  const attempts = attemptsOf(report);
  assert.equal(actualCalls.filter(call => call.role !== "comparator").length, count, "original execution phase count remains unchanged");
  assert.equal(actualCalls.filter(call => call.role === "comparator").length, comparisons);
  assert.equal(report.trees.flatMap(tree => tree.comparisonAttempts || []).length, comparisons);
  assert.equal(actualCalls.length, count + comparisons);
  assert.equal(attempts.length, count + comparisons);
  for (const attempt of attempts) {
    const actual = actualCalls.find(call => call.cwd === attempt.request.cwd && sha256(call.prompt) === attempt.request.promptSha256);
    assert.ok(actual, attempt.label + " binds actual SDK prompt bytes");
    assert.equal(attempt.request.promptBytes, Buffer.byteLength(actual.prompt));
    assert.deepEqual(attempt.request.tools, actual.tools);
    if (complete) assert.equal(attempt.usage.tokens.total, 15);
    assert.equal(attempt.toolCalls, 0);
    if (nested) {
      assert.equal(actual.nestedImprovement, "0", "policy evaluation cannot recursively improve itself");
      assert.equal(actual.maxTrees, "1", "each fresh evaluation arm has exactly one tree");
    }
  }
  return actualCalls;
}

test("automatic policy update evaluates fresh arms after the completed world and deploys only before the next tree", async () => {
  const r = await run();
  try {
    const [first, second] = r.report.trees;
    assert.ok(first.explorationPolicy, "Each discovery tree must freeze its actual policy; the baseline has only one global policy.");
    assert.equal(r.report.explorationPolicy.definition.maxStagnantExpansions, 1, "initial policy remains an immutable historical record");
    assert.equal(first.explorationPolicy.definition.maxStagnantExpansions, 1);
    assert.equal(first.explorationPolicy.sha256, r.report.explorationPolicy.sha256);
    assert.deepEqual(first.branches.map(branch => [branch.status, branch.revisions.length]),
      [["STAGNATED", 2], ["STAGNATED", 2], ["STAGNATED", 2], ["STAGNATED", 2]]);
    assert.equal(first.champion, null);
    assert.ok(second, "a verified update must be used in the next allowed discovery tree");
    assert.equal(second.explorationPolicy.definition.maxStagnantExpansions, 2);
    assert.equal(second.explorationPolicy.id, first.explorationPolicy.id);
    assert.equal(second.explorationPolicy.revision, first.explorationPolicy.revision + 1);
    assert.notEqual(second.explorationPolicy.sha256, first.explorationPolicy.sha256);
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.champion.treeId, "T2");
    assert.equal(r.report.champion.revisionId, "A3");
    assert.equal(second.branches[0].revisions.length, 3, "candidate must execute the formerly disallowed extra continuation");
    assert.ok(second.branches.every(branch => branch.status === "SOLVED"));
    const final = second.branches[0].revisions.at(-1);
    assert.equal(final.checks.status, "PASS");
    assert.equal(final.verdict.decision, "ACCEPT");
    assert.equal(final.verifierRecord.identity.treeId, "T2", "evaluation cannot authorize a discovery artifact");
    await verifyCalls(r.report, r.out, 30, { comparisons: 1 });
    assert.equal(r.report.policyUpdates.length, 1);
    assert.equal(r.report.policyEvaluations.length, 1);
    const receipt = r.report.policyUpdates[0];
    const evaluation = r.report.policyEvaluations[0];
    assert.equal(receipt.decision, "DEPLOYED");
    assert.equal(receipt.fromTreeId, "T1");
    assert.equal(receipt.nextTreeId, "T2");
    assert.equal(receipt.worldSha256, first.worldReceipt.sha256);
    assert.equal(receipt.nextPolicySha256, second.explorationPolicy.sha256);
    assert.equal(receipt.evaluation.id, evaluation.id);
    assert.equal(receipt.evaluation.sha256, evaluation.sha256);
    verifyReceipt(receipt);
    verifyReceipt(evaluation);
    assert.equal(evaluation.pairs.length, 1);
    const pair = evaluation.pairs[0];
    assert.equal(pair.taskId, "independent-close-elements");
    const [incumbent, candidate] = await Promise.all(["incumbent", "candidate"].map(async role => {
      const arm = pair.arms[role];
      assert.equal(arm.historicalValidation?.status, "READY", "a completed arm needs an explicitly validated replay context");
      const contents = await readFile(arm.runJsonPath, "utf8");
      assert.equal(arm.runJsonSha256, sha256(contents));
      const child = JSON.parse(contents);
      assert.equal(child.trees.length, 1);
      assert.equal(child.trees[0].explorationPolicy.definition.maxStagnantExpansions, role === "candidate" ? 2 : 1);
      assert.notEqual(child.runId, r.report.runId);
      assert.equal(child.taskSha256, pair.taskSha256);
      assert.notEqual(child.taskSha256, r.report.taskSha256);
      assert.equal(arm.sdkAttempts, role === "candidate" ? 14 : 17);
      assert.equal(arm.verifiedSuccess, role === "candidate" ? 1 : 0);
      await verifyCalls(child, path.dirname(arm.runJsonPath), role === "candidate" ? 13 : 17,
        { nested: true, comparisons: role === "candidate" ? 1 : 0 });
      assert.equal(child.usage.tokens.total, (role === "candidate" ? 14 : 17) * 15);
      return child;
    }));
    assert.equal(candidate.champion.revisionId, "A3");
    assert.equal(incumbent.champion, null);
    assert.notEqual(candidate.outputDirectory, incumbent.outputDirectory);
    assert.ok(pair.arms.candidate.changedDecisionExercised, "gate must observe the actual newly permitted A3 continuation");
    assert.equal(evaluation.usage.tokens.total, 465, "evaluation overhead includes both fresh arms and the successful arm's comparison");
    assert.equal(r.report.usage.tokens.total, 930, "overall usage includes discovery, paired evaluation and both comparisons");
    assert.equal(r.report.usage.toolCalls, 0);
    for (const tree of r.report.trees) {
      assert.equal(tree.policySha256, tree.explorationPolicy.sha256);
      assert.ok(tree.explorationActions.every(action => action.request.policySha256 === tree.policySha256));
      const worldData = JSON.parse(await readFile(tree.worldReceipt.path, "utf8"));
      assert.deepEqual(worldData.payload.policy, tree.explorationPolicy);
    }
    const events = (await readFile(path.join(r.out, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const world = events.findIndex(event => event.type === "tree_world_recorded" && event.treeId === "T1");
    const nextStart = events.findIndex(event => event.type === "tree_start" && event.treeId === "T2");
    const policy = events.findIndex(event => event.type === "policy_update_recorded" && event.decision === "DEPLOYED");
    assert.ok(world >= 0 && policy > world && nextStart > policy, "world -> evaluated decision receipt -> next discovery tree");
    assert.equal(events[policy].sha256, receipt.sha256, "persisted decision and event agree");
  } finally { await r.cleanup(); }
});

test("disabled automatic policy updates preserve fixed policy and add no evaluation calls", async () => {
  const r = await run("win", { label: "disabled", env: { PI_SWARM_POLICY_IMPROVEMENT: "0" }, unset: ["PI_SWARM_POLICY_EVAL_TASKS"] });
  try {
    assert.equal(r.code, 0, r.output);
    assert.deepEqual(r.report.policyUpdates || [], []);
    assert.deepEqual(r.report.policyEvaluations || [], []);
    assert.ok(r.report.trees.every(tree => tree.explorationPolicy.sha256 === r.report.explorationPolicy.sha256));
    assert.equal(r.report.champion.revisionId, "B1");
    await verifyCalls(r.report, r.out, 28, { comparisons: 1 });
    assert.equal(r.report.usage.tokens.total, 435);
  } finally { await r.cleanup(); }
});

test("positive provider pricing completes a fixed run and preserves measured aggregate cost", async () => {
  const r = await run("billed-cost", { env: { PI_SWARM_POLICY_IMPROVEMENT: "0" }, unset: ["PI_SWARM_POLICY_EVAL_TASKS"] });
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.status, "VERIFIED_CANDIDATE");
    assert.ok(r.report.finishedAt);
    const calls = await callsOf(r.out);
    const attempts = attemptsOf(r.report);
    assert.equal(calls.filter(call => call.role !== "comparator").length, 28);
    assert.equal(calls.filter(call => call.role === "comparator").length, 1);
    assert.equal(calls.length, 29);
    assert.equal(attempts.length, calls.length);
    assert.ok(attempts.every(attempt => attempt.usage.costUsd === 0.1));
    assert.ok(Math.abs(r.report.usage.costUsd - calls.length * 0.1) < 1e-10);
    assert.equal(r.report.usage.costSource, "provider pricing metadata");
    assert.equal(r.report.usage.tokens.total, calls.length * 15);
  } finally { await r.cleanup(); }
});

test("a crashed policy evaluation child retains the incumbent and leaves overall billed consumption unmeasured", async () => {
  const r = await run("child-crash-billed");
  const crashedTemporaryDirectories = new Set();
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.status, "VERIFIED_CANDIDATE");
    assert.equal(r.report.policyUpdates.length, 1);
    assert.equal(r.report.policyUpdates[0].decision, "RETAINED");
    assert.equal(r.report.policyUpdates[0].reason, "evaluation_incomplete_or_unmeasured");
    assert.ok(r.report.trees.every(tree => tree.explorationPolicy.definition.maxStagnantExpansions === 1));
    assert.equal(r.report.champion.revisionId, "B1");
    const evaluation = r.report.policyEvaluations[0];
    assert.equal(evaluation.status, "COMPLETED", "bounded child failure produces an explicit completed retention decision");
    for (const arm of Object.values(evaluation.pairs[0].arms)) {
      assert.equal(arm.status, "UNVERIFIED");
      assert.equal(arm.sdkAttempts, null);
      assert.match(arm.error, /incomplete|foreign/i);
      const childCalls = await callsOf(path.dirname(arm.runJsonPath));
      assert.equal(childCalls.length, 1, "fixture aborts only after recording one real child SDK prompt receipt");
      assert.equal(childCalls[0].role, "planner");
      assert.equal(childCalls[0].nestedImprovement, "0");
      const temporaryRoot = path.dirname(childCalls[0].cwd);
      assert.equal(path.dirname(temporaryRoot), os.tmpdir());
      assert.match(path.basename(temporaryRoot), /^pi-swarm-[A-Za-z0-9]+$/);
      assert.equal(path.basename(childCalls[0].cwd), "baseline");
      crashedTemporaryDirectories.add(temporaryRoot);
    }
    await verifyCalls(r.report, r.out, 28, { comparisons: 1 });
    assert.ok(attemptsOf(r.report).every(attempt => attempt.usage.costUsd === 0.1));
    assert.equal(r.report.usage.tokens.total, null);
    assert.equal(r.report.usage.tokens.measuredSubtotal, 435);
    assert.equal(r.report.usage.policyEvaluationSdkAttempts, null);
    assert.equal(r.report.usage.costUsd, null, "unobserved child consumption prevents an invented complete billing total");
    assert.match(r.report.usage.costReason, /coverage|incomplete|unmeasured|unavailable/i);
  } finally {
    for (const temporaryRoot of crashedTemporaryDirectories) await rm(temporaryRoot, { recursive: true, force: true });
    await r.cleanup();
  }
});

test("two independent evaluation tasks mirror arm order and account for all fresh paired work", async () => {
  const r = await run("win", { label: "two-task-order", mutatePack: pack => {
    pack.tasks.push({ ...pack.tasks[0], id: "second-independent-task",
      task: "D5B EVALUATION TASK. A second independently identified development task using the unchanged baseline." });
  } });
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.policyUpdates[0].decision, "DEPLOYED");
    assert.equal(r.report.champion.revisionId, "A3");
    const evaluation = r.report.policyEvaluations[0];
    assert.equal(evaluation.pairs.length, 2);
    assert.notEqual(evaluation.pairs[0].taskId, evaluation.pairs[1].taskId);
    assert.notEqual(evaluation.pairs[0].taskSha256, evaluation.pairs[1].taskSha256);
    const outputDirectories = new Set();
    for (const pair of evaluation.pairs) for (const role of ["incumbent", "candidate"]) {
      const arm = pair.arms[role];
      assert.equal(arm.sdkAttempts, role === "incumbent" ? 17 : 14);
      const child = JSON.parse(await readFile(arm.runJsonPath, "utf8"));
      assert.equal(child.taskSha256, pair.taskSha256);
      await verifyCalls(child, path.dirname(arm.runJsonPath), role === "incumbent" ? 17 : 13,
        { nested: true, comparisons: role === "candidate" ? 1 : 0 });
      outputDirectories.add(path.dirname(arm.runJsonPath));
    }
    assert.equal(outputDirectories.size, 4, "every task and arm owns a fresh output and memory directory");
    const events = (await readFile(path.join(r.out, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const order = events.filter(event => event.type === "policy_evaluation_arm_start").map(event => [event.taskId, event.role]);
    assert.deepEqual(order, [["independent-close-elements", "incumbent"], ["independent-close-elements", "candidate"],
      ["second-independent-task", "candidate"], ["second-independent-task", "incumbent"]]);
    await verifyCalls(r.report, r.out, 30, { comparisons: 1 });
    assert.equal(evaluation.usage.tokens.total, 930);
    assert.equal(r.report.usage.policyEvaluationSdkAttempts, 62);
    assert.equal(r.report.usage.discoverySdkAttempts, 31);
    assert.equal(r.report.usage.tokens.total, 1395);
  } finally { await r.cleanup(); }
});

test("fresh paired policy evaluation preserves the frozen executable criterion catalog and its evidence", async () => {
  // Both IDs deliberately execute the same existing suite: this tests catalog
  // plumbing, not independent requirement coverage or a partial-progress claim.
  const catalog = [{ id: "suite-first", command: ["python", "/checks/check.py"] },
    { id: "suite-second", command: ["python", "/checks/check.py"] }];
  const manifest = sha256(canonical(catalog));
  const r = await run("win", { label: "evaluation-criterion-catalog", evaluationCheckCriteria: catalog });
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.policyUpdates[0].decision, "DEPLOYED");
    assert.equal(r.report.champion.revisionId, "A3");
    const evaluation = r.report.policyEvaluations[0];
    assert.deepEqual(evaluation.inputs.tasks[0].check.criteria, catalog);
    assert.equal(evaluation.inputs.tasks[0].check.criteriaManifestSha256, manifest);
    const frozenCheck = JSON.parse(await readFile(evaluation.inputs.tasks[0].frozenCheckConfig, "utf8"));
    assert.deepEqual(frozenCheck.criteria, catalog, "generated child configuration cannot silently drop criteria");
    let criterionExecutions = 0;
    for (const [role, arm] of Object.entries(evaluation.pairs[0].arms)) {
      const child = JSON.parse(await readFile(arm.runJsonPath, "utf8"));
      assert.equal(arm.sdkAttempts, role === "incumbent" ? 17 : 14);
      assert.deepEqual(child.check.criteria, catalog);
      assert.equal(child.check.criteriaManifestSha256, manifest);
      const tree = child.trees[0];
      assert.equal(tree.explorationPolicy.definition.maxStagnantExpansions, role === "incumbent" ? 1 : 2);
      const world = JSON.parse(await readFile(tree.worldReceipt.path, "utf8"));
      assert.deepEqual(world.payload.policy, tree.explorationPolicy);
      assert.deepEqual(world.payload.check.criteria, catalog);
      assert.equal(world.payload.check.criteriaManifestSha256, manifest);
      for (const revision of tree.branches.flatMap(branch => branch.revisions)) {
        assert.equal(revision.checks.criteriaManifestSha256, manifest);
        assert.deepEqual(revision.checks.criteria.map(item => ({ id: item.id, command: item.command })), catalog);
        for (const criterion of revision.checks.criteria) {
          criterionExecutions++;
          assert.equal(criterion.artifactSha256, revision.artifactSha256);
          assert.equal(criterion.sourceArtifactSha256, revision.artifactSha256);
          assert.equal(criterion.checksSha256, child.check.sha256);
          assert.deepEqual(criterion.identity, { treeId: tree.id, branchId: revision.branchId, revisionId: revision.id });
          assert.equal(criterion.status, revision.checks.suiteEvidence.status);
          assert.equal(criterion.exitCode, criterion.status === "PASS" ? 0 : 1);
          assert.ok(Number.isSafeInteger(criterion.durationMs) && criterion.durationMs >= 0);
        }
      }
      await verifyCalls(child, path.dirname(arm.runJsonPath), role === "incumbent" ? 17 : 13,
        { nested: true, comparisons: role === "candidate" ? 1 : 0 });
    }
    assert.equal(criterionExecutions, 28, "14 actual evaluation revisions execute both configured criteria in addition to their suites");
    assert.equal(evaluation.usage.tokens.total, 465);
    assert.equal(r.report.usage.tokens.total, 930);
    await verifyCalls(r.report, r.out, 30, { comparisons: 1 });
  } finally { await r.cleanup(); }
});

for (const scenario of ["unexercised", "unknown-usage", "regression"]) {
  test("automatic policy gate retains incumbent for " + scenario + " paired evidence", async () => {
    const r = await run(scenario);
    try {
      assert.equal(r.code, 0, r.output);
      assert.equal(r.report.policyUpdates.length, 1);
      assert.equal(r.report.policyEvaluations.length, 1);
      assert.equal(r.report.policyUpdates[0].decision, "RETAINED");
      assert.equal(r.report.policyUpdates[0].nextPolicySha256, r.report.explorationPolicy.sha256);
      assert.ok(r.report.trees.every(tree => tree.policySha256 === r.report.explorationPolicy.sha256));
      assert.equal(r.report.champion.revisionId, "B1", "retained threshold cannot produce A3");
      assert.equal(r.report.trees[1].branches[0].revisions.length, 2);
      const pair = r.report.policyEvaluations[0].pairs[0];
      if (scenario === "unexercised") assert.equal(pair.arms.candidate.changedDecisionExercised, false);
      if (scenario === "unknown-usage") {
        assert.equal(pair.arms.candidate.usage.tokens.total, null);
        assert.equal(r.report.usage.tokens.total, null, "unknown evaluation overhead prevents an invented complete total");
        assert.ok(r.report.usage.tokens.measuredSubtotal > 0, "known discovery subtotal remains visible");
      }
      if (scenario === "regression") {
        assert.equal(pair.arms.incumbent.verifiedSuccess, 1);
        assert.equal(pair.arms.candidate.verifiedSuccess, 0);
      }
      for (const arm of Object.values(pair.arms)) {
        const calls = await callsOf(path.dirname(arm.runJsonPath));
        assert.ok(calls.length > 0);
        assert.ok(calls.every(call => call.nestedImprovement === "0" && call.maxTrees === "1"));
      }
    } finally { await r.cleanup(); }
  });
}

for (const [label, options] of [
  ["tree ceiling", { env: { PI_SWARM_MAX_TREES: "1" } }],
  ["expansion ceiling", { env: { PI_SWARM_MAX_EXPANSIONS: "2" } }],
  ["no executable discovery checks", { unset: ["PI_SWARM_CHECK"] }],
]) {
  test("automatic policy update is not proposed at " + label, async () => {
    const r = await run("win", { ...options, label: label.replaceAll(" ", "-") });
    try {
      assert.deepEqual(r.report.policyUpdates || [], []);
      assert.deepEqual(r.report.policyEvaluations || [], []);
      assert.ok(r.report.trees.every(tree => tree.policySha256 === r.report.explorationPolicy.sha256));
      if (label === "no executable discovery checks") {
        assert.equal(r.report.status, "STATIC_REVIEW_ONLY");
        assert.equal(r.report.trees.length, 1);
      }
      assert.ok((await callsOf(r.out)).every(call => !call.prompt.includes("D5B EVALUATION TASK")));
    } finally { await r.cleanup(); }
  });
}

test("a reset between repeated states cannot falsely prove the changed policy decision was exercised", async () => {
  const r = await run("reset-before-repeat", { env: { PI_SWARM_MAX_STAGNANT_EXPANSIONS: "2", PI_SWARM_MAX_EXPANSIONS: "5" } });
  try {
    assert.equal(r.code, 0, r.output);
    assert.deepEqual(r.report.trees[0].branches.map(branch => [branch.status, branch.revisions.length]),
      [["STAGNATED", 3], ["STAGNATED", 3], ["STAGNATED", 3], ["STAGNATED", 3]]);
    assert.equal(r.report.policyUpdates.length, 1);
    const evaluation = r.report.policyEvaluations[0];
    const pair = evaluation.pairs[0];
    assert.equal(pair.arms.incumbent.sdkAttempts, 25);
    assert.equal(pair.arms.candidate.sdkAttempts, 18);
    assert.equal(pair.arms.candidate.verifiedSuccess, 1);
    const candidate = JSON.parse(await readFile(pair.arms.candidate.runJsonPath, "utf8"));
    assert.deepEqual(candidate.trees[0].branches[0].revisions.map(revision => [revision.checks.status, revision.verdict.decision]),
      [["FAIL", "REJECT"], ["FAIL", "REJECT"], ["FAIL", "UNKNOWN"], ["FAIL", "UNKNOWN"], ["PASS", "ACCEPT"]]);
    assert.equal(pair.arms.candidate.changedDecisionExercised, false,
      "controller resets stagnation count on A3; A4 repeats only once, so incumbent threshold2 also permits A5");
    assert.equal(r.report.policyUpdates[0].decision, "RETAINED");
    assert.equal(r.report.policyUpdates[0].reason, "changed_decision_not_exercised");
    assert.equal(r.report.trees[1].explorationPolicy.definition.maxStagnantExpansions, 2);
  } finally { await r.cleanup(); }
});

for (const mutation of ["pack", "snapshot-check", "runtime", "frozen-command", "earlier-child-check"]) {
  test("policy integrity refuses deployment after isolated " + mutation + " mutation", async () => {
    const beforeRuntime = sha256(await readFile(script));
    const r = await run("win", { label: "mutation-" + mutation, mutation });
    try {
      assert.notEqual(r.code, 0, r.output);
      assert.equal(r.report.status, "FAILED");
      assert.equal(r.report.trees.length, 1, "integrity loss must prevent the next discovery tree");
      assert.equal(r.report.champion, null);
      assert.deepEqual(r.report.policyUpdates, [], "changed evidence cannot issue a deployment receipt");
      assert.equal(r.report.policyEvaluations.length, 1);
      assert.match(r.report.error, /changed|integrity/i);
      if (mutation === "pack") {
        const evaluation = r.report.policyEvaluations[0];
        assert.equal(evaluation.status, "FAILED", "interrupted evaluation must close when the parent run is terminal");
        assert.match(evaluation.reason, /changed/i);
        assert.ok(Number.isSafeInteger(evaluation.elapsedMs) && evaluation.elapsedMs >= 0);
        assert.ok(evaluation.usage.tokens.measuredSubtotal > 0, "measured paired work remains reported despite integrity failure");
      }
      assert.equal(sha256(await readFile(script)), beforeRuntime, "mutation fixture never changes the real runtime");
      assert.ok(r.report.policyEvaluations[0].pairs.length > 0, "mutation happens inside fresh paired evaluation");
    } finally { await r.cleanup(); }
  });
}

for (const [label, options] of [
  ["missing evaluation pack", { unset: ["PI_SWARM_POLICY_EVAL_TASKS"] }],
  ["unsupported evaluation schema", { mutatePack: pack => { pack.schemaVersion = 99; } }],
  ["foreign discovery task used for evaluation", { mutatePack: pack => { pack.tasks[0].task = "D5B DISCOVERY TASK. Implement task.md."; } }],
  ["duplicate evaluation task IDs", { mutatePack: pack => { pack.tasks.push({ ...pack.tasks[0], task: "A second independent task." }); } }],
  ["duplicate evaluation task identities", { mutatePack: pack => { pack.tasks.push({ ...pack.tasks[0], id: "second-id" }); } }],
  ["evaluation without executable checks", { mutatePack: pack => { delete pack.tasks[0].check; } }],
]) {
  test("automatic policy configuration rejects " + label + " before SDK calls", async () => {
    const r = await run("win", { ...options, label: label.replaceAll(" ", "-"), allowMissingReport: true });
    try {
      assert.notEqual(r.code, 0, r.output);
      assert.deepEqual(await callsOf(r.out), []);
      assert.match(r.output + (r.report?.error || ""), /policy|evaluation|task|schema|check/i);
    } finally { await r.cleanup(); }
  });
}


test("fresh policy evaluation credits an undecided verified pool once and validates every export", async () => {
  const r = await run("unexercised", { label: "undecided-pool", env: { SWARM_TEST_POLICY_COMPARISON_UNDECIDED: "1" } });
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.status, "VERIFIED_CANDIDATES");
    assert.equal(r.report.champion, null);
    assert.equal(r.report.coordinator.stopReason, "verified_candidates_champion_undecided");
    const evaluation = r.report.policyEvaluations[0];
    assert.equal(evaluation.status, "COMPLETED");
    for (const arm of Object.values(evaluation.pairs[0].arms)) {
      assert.equal(arm.status, "COMPLETED", arm.error);
      assert.equal(arm.verifiedSuccess, 1, "a pool earns one solution credit, not four");
      assert.equal(arm.champion, null);
      assert.equal(arm.verifiedCandidates.length, 4);
      const child = JSON.parse(await readFile(arm.runJsonPath, "utf8"));
      assert.equal(child.status, "VERIFIED_CANDIDATES");
      assert.equal(child.trees.length, 1);
      assert.equal(child.trees[0].comparisonAttempts.length, 2);
      assert.equal(arm.sdkAttempts, attemptsOf(child).length, "failed comparison effort is counted");
      for (const exported of arm.verifiedCandidates) {
        const source = child.trees[0].verifiedCandidates.find(record => record.revisionUid === exported.revisionUid);
        assert.equal(exported.sha256, source.sha256);
        assert.equal(await readFile(path.join(exported.workspace, "solution.py"), "utf8"),
          await readFile(path.join(source.workspace, "solution.py"), "utf8"));
      }
    }
    assert.notEqual(r.report.policyUpdates[0].decision, "DEPLOYED", "an unexercised change earns no deployment");
  } finally { await r.cleanup(); }
});

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { GUIDANCE } from "./mocks/planner-guidance-sdk.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixture = path.join(root, "tests/fixtures/planner-guidance");
const script = process.env.PI_SWARM_GUIDANCE_TEST_SCRIPT || path.join(root, "pi_swarm.mjs");
const sha256 = value => createHash("sha256").update(value).digest("hex");
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  return JSON.stringify(value);
}
function verifyReceipt(value) {
  const { sha256: digest, ...body } = value;
  assert.equal(digest, sha256(canonical(body)), "receipt binds its complete public evidence");
}
function attemptsWithin(value, output = []) {
  if (!value || typeof value !== "object") return output;
  if (typeof value.label === "string" && Number.isInteger(value.number) && value.status && value.request) output.push(value);
  for (const child of Object.values(value)) if (child && typeof child === "object") attemptsWithin(child, output);
  return output;
}
async function callsOf(out) {
  return (await readFile(path.join(out, "sdk-calls.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
}
async function verifyAttempts(attempts, calls) {
  assert.equal(attempts.length, calls.length, "all actual SDK calls have an attempt receipt");
  for (const attempt of attempts) {
    const actual = calls.find(call => call.cwd === attempt.request.cwd && sha256(call.prompt) === attempt.request.promptSha256);
    assert.ok(actual, "actual SDK prompt matches " + attempt.label);
    assert.equal(attempt.request.promptBytes, Buffer.byteLength(actual.prompt));
    assert.deepEqual(attempt.request.tools, actual.tools);
    assert.equal(attempt.usage.tokens.total, 15);
    assert.equal(attempt.toolCalls, 0);
  }
}

test("model-authored planner guidance crosses fresh planner inputs and earns only next-tree deployment with inclusive overhead", async () => {
  const persisted = process.env.PI_SWARM_GUIDANCE_EVIDENCE_ROOT;
  const location = persisted ? path.resolve(persisted, "positive") : await mkdtemp(path.join(os.tmpdir(), "pi-swarm-guidance-test-"));
  await mkdir(location, { recursive: true });
  const packRoot = path.join(location, "evaluation-inputs");
  await cp(fixture, packRoot, { recursive: true });
  await writeFile(path.join(packRoot, "tasks.json"), JSON.stringify({ schemaVersion: 1, tasks: [{
    id: "guidance-independent-task", workspace: "workspace", check: "check.json",
    task: "GUIDANCE EVALUATION TASK. Implement task.md from this independent original baseline." }] }));
  const out = path.join(location, "run");
  const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock",
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/planner-guidance-sdk.mjs"),
    PI_SWARM_MAX_TREES: "2", PI_SWARM_MAX_EXPANSIONS: "3", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1",
    PI_SWARM_CHECK: path.join(fixture, "check.json"), PI_SWARM_POLICY_IMPROVEMENT: "1",
    PI_SWARM_POLICY_PROPOSAL: "planner-guidance", PI_SWARM_POLICY_EVAL_TASKS: path.join(packRoot, "tasks.json") };
  delete env.PI_SWARM_MAX_ROUNDS;
  delete env.PI_SWARM_PLANNER_GUIDANCE;
  delete env.SWARM_TEST_OUTPUT_DIR;
  const child = spawn(process.execPath, [script, path.join(fixture, "workspace"), out,
    "GUIDANCE DISCOVERY TASK. Implement task.md."], { env });
  let output = "";
  child.stdout.on("data", chunk => output += chunk);
  child.stderr.on("data", chunk => output += chunk);
  const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
  if (persisted) await writeFile(path.join(location, "cli.log"), output);
  try {
    const report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8"));
    assert.ok(Array.isArray(report.policyProposals), "model-authored guidance needs its own persisted proposal ledger");
    assert.equal(code, 0, output + report.error);
    assert.equal(report.runtimeSha256, sha256(await readFile(script)));
    assert.equal(report.status, "VERIFIED_CANDIDATE");
    const [first, second] = report.trees;
    assert.deepEqual(first.branches.map(branch => [branch.status, branch.revisions.length]),
      [["STAGNATED", 2], ["STAGNATED", 2], ["STAGNATED", 2], ["STAGNATED", 2]]);
    assert.ok(!Object.hasOwn(report.explorationPolicy, "guidance"), "empty baseline adds no policy bytes");
    assert.equal(first.explorationPolicy.sha256, report.explorationPolicy.sha256);
    assert.deepEqual(second.explorationPolicy.guidance, [GUIDANCE]);
    assert.equal(second.explorationPolicy.revision, 1);
    assert.equal(second.explorationPolicy.definition.maxStagnantExpansions, 1, "guidance cannot increase branch tolerance");
    assert.deepEqual(second.branches.map(branch => [branch.status, branch.revisions.length]),
      [["SOLVED", 1], ["SOLVED", 1], ["SOLVED", 1], ["SOLVED", 1]]);
    assert.deepEqual([report.champion.treeId, report.champion.revisionId], ["T2", "A1"]);
    const champion = second.branches[0].revisions[0];
    assert.equal(champion.checks.status, "PASS");
    assert.equal(champion.verdict.decision, "ACCEPT");
    assert.equal(champion.verifierRecord.identity.treeId, "T2", "evaluation cannot authorize discovery files");

    assert.equal(report.policyProposals.length, 1);
    assert.equal(report.policyUpdates.length, 1);
    assert.equal(report.policyEvaluations.length, 1);
    const proposal = report.policyProposals[0], update = report.policyUpdates[0], evaluation = report.policyEvaluations[0];
    verifyReceipt(proposal); verifyReceipt(update); verifyReceipt(evaluation);
    assert.equal(update.decision, "DEPLOYED");
    assert.equal(update.proposalMode, "planner-guidance");
    assert.equal(update.proposalSha256, proposal.sha256);
    assert.deepEqual(update.candidate.guidance, [GUIDANCE]);
    assert.equal(update.worldSha256, first.worldReceipt.sha256);
    assert.equal(update.nextTreeId, "T2");
    assert.equal(update.nextPolicySha256, second.explorationPolicy.sha256);

    const mainCalls = await callsOf(out);
    assert.equal(mainCalls.filter(call => call.role !== "comparator").length, 27,
      "17 first tree + one proposal + nine second tree calls remain unchanged");
    assert.equal(mainCalls.filter(call => call.role === "comparator").length, 1);
    assert.equal(mainCalls.length, 28, "only the solved second tree adds a comparison call");
    const proposerCalls = mainCalls.filter(call => call.role === "proposer");
    assert.equal(proposerCalls.length, 1);
    assert.deepEqual(proposerCalls[0].tools, []);
    assert.equal(proposerCalls[0].noTools, "all");
    assert.equal(proposerCalls[0].provider, "mock");
    assert.equal(proposerCalls[0].model, "mock");
    assert.ok(proposerCalls[0].prompt.includes(first.worldReceipt.sha256), "proposal names the completed source world");
    await verifyAttempts(attemptsWithin(report.trees), mainCalls.filter(call => call.role !== "proposer"));
    await verifyAttempts(attemptsWithin(report.policyProposals), proposerCalls);
    const mainPlannerCalls = mainCalls.filter(call => call.role === "planner");
    assert.equal(mainPlannerCalls.length, 2);
    assert.ok(!mainPlannerCalls[0].prompt.includes(GUIDANCE));
    assert.equal(mainPlannerCalls[1].prompt.split(GUIDANCE).length - 1, 1, "exact guidance reaches T2 planner once");

    assert.equal(evaluation.pairs.length, 1);
    const pair = evaluation.pairs[0];
    const armReports = {};
    for (const role of ["incumbent", "candidate"]) {
      const arm = pair.arms[role];
      armReports[role] = JSON.parse(await readFile(arm.runJsonPath, "utf8"));
      const calls = await callsOf(path.dirname(arm.runJsonPath));
      assert.equal(calls.filter(call => call.role !== "comparator").length, role === "incumbent" ? 17 : 9);
      assert.equal(calls.filter(call => call.role === "comparator").length, role === "incumbent" ? 0 : 1);
      assert.equal(calls.length, role === "incumbent" ? 17 : 10);
      assert.equal(arm.sdkAttempts, calls.length);
      assert.equal(arm.verifiedSuccess, role === "incumbent" ? 0 : 1);
      assert.equal(arm.historicalValidation.status, "READY");
      assert.ok(calls.every(call => call.nestedImprovement === "0" && call.maxTrees === "1"));
      assert.ok(calls.every(call => call.stagnant === "1" && call.maxExpansions === "3"));
      assert.equal(calls.filter(call => call.role === "proposer").length, 0);
      const planner = calls.find(call => call.role === "planner");
      assert.equal(planner.prompt.split(GUIDANCE).length - 1, role === "candidate" ? 1 : 0);
      await verifyAttempts(attemptsWithin(armReports[role].trees), calls);
      assert.notEqual(armReports[role].runId, report.runId);
      assert.equal(armReports[role].trees.length, 1);
      assert.equal(armReports[role].taskSha256, pair.taskSha256);
      assert.notEqual(pair.taskSha256, report.taskSha256);
    }
    assert.equal(sha256(canonical(armReports.candidate.trees[0].plan.assignments)),
      sha256(canonical(second.plan.assignments)), "discovery uses the evaluated guided assignment fixture");
    assert.notEqual(sha256(canonical(armReports.incumbent.trees[0].plan.assignments)),
      sha256(canonical(armReports.candidate.trees[0].plan.assignments)), "normalized assignments really change");
    assert.equal(report.usage.measuredAttempts, 55, "proposal, both evaluation arms and their comparisons count in the total");
    assert.equal(report.usage.tokens.total, 825);
    assert.equal(report.usage.discoverySdkAttempts, 27);
    assert.equal(report.usage.policyEvaluationSdkAttempts, 27);
    assert.equal(report.usage.policyProposalSdkAttempts, 1);
    assert.equal(report.usage.toolCalls, 0);
    assert.equal(report.usage.toolCallMeasurement, "complete");
    assert.equal(report.usage.costUsd, null, "zero fixture prices are not measured free billing");

    for (const tree of report.trees) {
      const world = JSON.parse(await readFile(tree.worldReceipt.path, "utf8"));
      assert.deepEqual(world.payload.policy, tree.explorationPolicy);
      assert.ok(tree.explorationActions.every(action => action.request.policySha256 === tree.policySha256));
    }
    const events = (await readFile(path.join(out, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const published = events.findIndex(event => event.type === "tree_world_recorded" && event.treeId === "T1");
    const updated = events.findIndex(event => event.type === "policy_update_recorded" && event.decision === "DEPLOYED");
    const nextStarted = events.findIndex(event => event.type === "tree_start" && event.treeId === "T2");
    assert.ok(published >= 0 && updated > published && nextStarted > updated, "completed world precedes deployment and next tree");
    assert.equal(events[updated].sha256, update.sha256);
  } finally { if (!persisted) await rm(location, { recursive: true, force: true }); }
});

async function runGuidanceCase(scenario, options = {}) {
  const persisted = process.env.PI_SWARM_GUIDANCE_EVIDENCE_ROOT;
  const label = options.label || scenario;
  const location = persisted ? path.resolve(persisted, label) : await mkdtemp(path.join(os.tmpdir(), "pi-swarm-guidance-case-"));
  await mkdir(location, { recursive: true });
  const packRoot = path.join(location, "evaluation-inputs");
  await cp(fixture, packRoot, { recursive: true });
  await writeFile(path.join(packRoot, "tasks.json"), JSON.stringify({ schemaVersion: 1, tasks: [{
    id: "guidance-independent-task", workspace: "workspace", check: "check.json",
    task: "GUIDANCE EVALUATION TASK. Implement task.md from this independent original baseline." }] }));
  const out = path.join(location, "run");
  const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock",
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/planner-guidance-sdk.mjs"),
    PI_SWARM_MAX_TREES: "2", PI_SWARM_MAX_EXPANSIONS: "3", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1",
    PI_SWARM_CHECK: path.join(fixture, "check.json"), PI_SWARM_POLICY_IMPROVEMENT: "1",
    PI_SWARM_POLICY_PROPOSAL: "planner-guidance", PI_SWARM_POLICY_EVAL_TASKS: path.join(packRoot, "tasks.json"),
    SWARM_TEST_GUIDANCE_CASE: scenario, ...options.env };
  delete env.PI_SWARM_MAX_ROUNDS;
  delete env.PI_SWARM_PLANNER_GUIDANCE;
  delete env.SWARM_TEST_OUTPUT_DIR;
  if (options.initial !== undefined) {
    const configFile = path.join(location, "initial-guidance.json");
    await writeFile(configFile, typeof options.initial === "string" ? options.initial : JSON.stringify(options.initial));
    env.PI_SWARM_PLANNER_GUIDANCE = configFile;
  }
  for (const key of options.unset || []) delete env[key];
  const child = spawn(process.execPath, [script, path.join(fixture, "workspace"), out,
    "GUIDANCE DISCOVERY TASK. Implement task.md."], { env });
  let output = "";
  child.stdout.on("data", chunk => output += chunk);
  child.stderr.on("data", chunk => output += chunk);
  const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
  if (persisted) await writeFile(path.join(location, "cli.log"), output);
  let report;
  try { report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8")); }
  catch (error) { if (!options.allowMissingReport) throw new Error("Missing report: " + output + "; " + error.message); }
  let calls = [];
  try { calls = await callsOf(out); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  return { code, output, report, calls, out, location,
    cleanup: () => persisted ? Promise.resolve() : rm(location, { recursive: true, force: true }) };
}

for (const [scenario, expectedStatus] of [
  ["no-op", "NO_CHANGE"], ["normalized-unchanged", "NO_CHANGE"],
  ["malformed", "REJECTED"], ["duplicate", "REJECTED"],
  ["oversize", "REJECTED"], ["unauthorized", "REJECTED"], ["proposer-failure", "FAILED"],
]) {
  test("planner guidance retains the incumbent without evaluation for " + scenario + " proposal", async () => {
    const r = await runGuidanceCase(scenario, scenario === "normalized-unchanged"
      ? { initial: { schemaVersion: 1, guidance: [GUIDANCE] } } : {});
    try {
      assert.equal(r.code, 1, r.output);
      assert.equal(r.report.status, "NO_VERIFIED_CHAMPION", "invalid model proposal is safely handled without authorizing files");
      assert.equal(r.report.error, null);
      assert.equal(r.report.policyProposals.length, 1);
      const proposal = r.report.policyProposals[0];
      assert.equal(proposal.status, expectedStatus);
      verifyReceipt(proposal);
      assert.deepEqual(r.report.policyUpdates, []);
      assert.deepEqual(r.report.policyEvaluations, []);
      assert.equal(r.report.champion, null);
      assert.equal(r.report.trees.length, 2);
      assert.ok(r.report.trees.every(tree => tree.policySha256 === r.report.explorationPolicy.sha256));
      assert.ok(r.report.trees.every(tree => tree.explorationPolicy.definition.maxStagnantExpansions === 1));
      const proposerCalls = r.calls.filter(call => call.role === "proposer");
      assert.equal(proposerCalls.length, 1, "generic execution errors fail immediately; only empty replies are retried");
      assert.ok(proposerCalls.every(call => call.noTools === "all" && call.tools.length === 0));
      assert.equal(attemptsWithin(r.report.policyProposals).length, proposerCalls.length);
      assert.equal(r.calls.filter(call => call.role === "planner").length, 2);
      assert.equal(r.calls.filter(call => call.role === "comparator").length, 0, "unsolved trees have no eligible comparison pool");
      assert.ok(r.calls.every(call => call.nestedImprovement === "1"), "no child evaluation was started");
      if (scenario === "proposer-failure") {
        assert.ok(attemptsWithin(r.report.policyProposals).every(attempt => attempt.status === "FAILED"));
        assert.equal(r.report.usage.tokens.total, null, "unknown failed proposer consumption cannot become measured zero");
        assert.ok(r.report.usage.tokens.measuredSubtotal > 0);
      } else assert.equal(r.report.usage.tokens.total, 35 * 15, "discarded proposals still count as development work");
      if (scenario === "normalized-unchanged") assert.deepEqual(r.report.explorationPolicy.guidance, [GUIDANCE]);
    } finally { await r.cleanup(); }
  });
}

test("a delivered guidance revision with unchanged normalized assignments cannot earn deployment", async () => {
  const r = await runGuidanceCase("assignment-unchanged");
  try {
    assert.equal(r.code, 1, r.output);
    assert.equal(r.report.status, "NO_VERIFIED_CHAMPION");
    assert.equal(r.report.policyProposals.length, 1);
    verifyReceipt(r.report.policyProposals[0]);
    assert.equal(r.report.policyEvaluations.length, 1);
    assert.equal(r.report.policyUpdates.length, 1);
    assert.equal(r.report.policyUpdates[0].decision, "RETAINED");
    assert.equal(r.report.policyUpdates[0].nextPolicySha256, r.report.explorationPolicy.sha256);
    const pair = r.report.policyEvaluations[0].pairs[0];
    const childReports = {};
    for (const role of ["incumbent", "candidate"]) {
      childReports[role] = JSON.parse(await readFile(pair.arms[role].runJsonPath, "utf8"));
      const calls = await callsOf(path.dirname(pair.arms[role].runJsonPath));
      const firstPlanner = calls.find(call => call.role === "planner");
      assert.equal(firstPlanner.prompt.split(GUIDANCE).length - 1, role === "candidate" ? 1 : 0);
      assert.equal(calls.length, 17);
      assert.equal(calls.filter(call => call.role === "comparator").length, 0);
      assert.ok(calls.every(call => call.nestedImprovement === "0"));
    }
    assert.deepEqual(childReports.incumbent.trees[0].plan.assignments, childReports.candidate.trees[0].plan.assignments);
    assert.ok(r.report.trees.every(tree => tree.policySha256 === r.report.explorationPolicy.sha256));
    assert.equal(r.report.usage.measuredAttempts, 69);
    assert.equal(r.report.usage.tokens.total, 69 * 15);
  } finally { await r.cleanup(); }
});

test("a failed guidance evaluation child retains the incumbent and preserves unknown overhead", async () => {
  const r = await runGuidanceCase("child-failure");
  try {
    assert.equal(r.code, 1, r.output);
    assert.equal(r.report.status, "NO_VERIFIED_CHAMPION");
    assert.equal(r.report.error, null, "bounded child failure does not impersonate a discovery infrastructure failure");
    assert.equal(r.report.policyProposals.length, 1);
    assert.equal(r.report.policyEvaluations.length, 1);
    assert.equal(r.report.policyUpdates.length, 1);
    assert.equal(r.report.policyUpdates[0].decision, "RETAINED");
    const pair = r.report.policyEvaluations[0].pairs[0];
    assert.equal(pair.arms.incumbent.status, "COMPLETED");
    assert.equal(pair.arms.candidate.status, "UNVERIFIED");
    const childReport = JSON.parse(await readFile(pair.arms.candidate.runJsonPath, "utf8"));
    assert.equal(childReport.status, "FAILED");
    assert.equal(childReport.champion, null);
    const candidateCalls = await callsOf(path.dirname(pair.arms.candidate.runJsonPath));
    assert.equal(candidateCalls.length, 1, "generic child execution failure is not an empty-reply retry");
    assert.ok(candidateCalls.every(call => call.role === "planner" && call.nestedImprovement === "0"));
    assert.ok(attemptsWithin(childReport.trees).every(attempt => attempt.status === "FAILED"));
    assert.ok(r.report.trees.every(tree => tree.policySha256 === r.report.explorationPolicy.sha256));
    assert.equal(r.report.usage.tokens.total, null);
    assert.ok(r.report.usage.tokens.measuredSubtotal > 0);
    verifyReceipt(r.report.policyProposals[0]);
    verifyReceipt(r.report.policyEvaluations[0]);
    verifyReceipt(r.report.policyUpdates[0]);
  } finally { await r.cleanup(); }
});

test("planner format repair receives the exact evaluated guidance without changing branch limits", async () => {
  const r = await runGuidanceCase("planner-repair");
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.status, "VERIFIED_CANDIDATE");
    assert.deepEqual([r.report.champion.treeId, r.report.champion.revisionId], ["T2", "A1"]);
    assert.equal(r.report.policyUpdates[0].decision, "DEPLOYED");
    assert.equal(r.report.trees[1].plannerRepairAttempts.length, 1);
    const mainPlanners = r.calls.filter(call => call.role === "planner");
    assert.equal(mainPlanners.length, 3);
    assert.equal(mainPlanners[0].prompt.split(GUIDANCE).length - 1, 0);
    for (const call of mainPlanners.slice(1)) assert.equal(call.prompt.split(GUIDANCE).length - 1, 1);
    assert.ok(mainPlanners[2].prompt.includes("Repair the planner response format only"));
    const pair = r.report.policyEvaluations[0].pairs[0];
    const candidateCalls = await callsOf(path.dirname(pair.arms.candidate.runJsonPath));
    const candidatePlanners = candidateCalls.filter(call => call.role === "planner");
    assert.equal(candidatePlanners.length, 2);
    assert.ok(candidatePlanners[1].prompt.includes("Repair the planner response format only"));
    for (const call of candidatePlanners) assert.equal(call.prompt.split(GUIDANCE).length - 1, 1);
    assert.equal(pair.arms.incumbent.sdkAttempts, 17);
    assert.equal(pair.arms.candidate.sdkAttempts, 11);
    assert.equal(candidateCalls.filter(call => call.role !== "comparator").length, 10);
    assert.equal(candidateCalls.filter(call => call.role === "comparator").length, 1);
    assert.equal(r.calls.filter(call => call.role !== "comparator").length, 28);
    assert.equal(r.calls.filter(call => call.role === "comparator").length, 1);
    assert.equal(r.calls.length, 29);
    assert.equal(r.report.usage.measuredAttempts, 57);
    assert.equal(r.report.usage.tokens.total, 855);
    assert.equal(r.report.usage.policyProposalSdkAttempts, 1);
    assert.ok(r.report.trees.every(tree => tree.explorationPolicy.definition.maxStagnantExpansions === 1));
  } finally { await r.cleanup(); }
});

test("an empty guidance proposal retries once with the exact suffix and accounts for both measured calls", async () => {
  const r = await runGuidanceCase("proposal-empty-recovery");
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.status, "VERIFIED_CANDIDATE");
    assert.deepEqual([r.report.champion.treeId, r.report.champion.revisionId], ["T2", "A1"]);
    assert.equal(r.report.policyProposals.length, 1);
    const proposal = r.report.policyProposals[0];
    assert.equal(proposal.status, "CANDIDATE");
    assert.deepEqual(JSON.parse(proposal.response), { schemaVersion: 1, guidance: [GUIDANCE] });
    const attempts = attemptsWithin(r.report.policyProposals);
    assert.deepEqual(attempts.map(attempt => [attempt.number, attempt.status]), [[1, "EMPTY_REPLY"], [2, "SUCCEEDED"]]);
    const calls = r.calls.filter(call => call.role === "proposer");
    assert.equal(calls.length, 2);
    const suffix = "\n\nThe previous call returned no assistant text. Inspect the existing files, complete the original request, and return a nonempty final response in the requested format.";
    assert.equal(calls[1].prompt, calls[0].prompt + suffix);
    assert.ok(calls.every(call => call.noTools === "all" && call.tools.length === 0));
    await verifyAttempts(attempts, calls);
    verifyReceipt(proposal);
    assert.equal(r.report.policyUpdates[0].decision, "DEPLOYED");
    assert.equal(r.report.policyUpdates[0].proposalSha256, proposal.sha256);
    assert.equal(r.calls.filter(call => call.role !== "comparator").length, 28);
    assert.equal(r.calls.filter(call => call.role === "comparator").length, 1);
    assert.equal(r.calls.length, 29);
    assert.equal(r.report.usage.measuredAttempts, 56);
    assert.equal(r.report.usage.tokens.total, 840);
    assert.equal(r.report.usage.discoverySdkAttempts, 27);
    assert.equal(r.report.usage.policyProposalSdkAttempts, 2);
    assert.equal(r.report.usage.policyEvaluationSdkAttempts, 27);
  } finally { await r.cleanup(); }
});

for (const [label, initial] of [
  ["malformed JSON", "{"], ["unsupported schema", { schemaVersion: 9, guidance: [GUIDANCE] }],
  ["blank guidance", { schemaVersion: 1, guidance: ["  "] }],
  ["duplicate guidance", { schemaVersion: 1, guidance: [GUIDANCE, " " + GUIDANCE] }],
  ["foreign authority field", { schemaVersion: 1, guidance: [GUIDANCE], maxStagnantExpansions: 2 }],
  ["non-string guidance", { schemaVersion: 1, guidance: [42] }],
]) {
  test("invalid initial planner guidance refuses " + label + " before any SDK call", async () => {
    const r = await runGuidanceCase("positive", { label: "invalid-initial-" + label.replaceAll(" ", "-"), initial, allowMissingReport: true });
    try {
      assert.notEqual(r.code, 0);
      assert.deepEqual(r.calls, []);
      assert.match(r.output + (r.report?.error || ""), /guidance|JSON|schema|authority|malformed|string/i);
      assert.ok(!r.report?.champion);
    } finally { await r.cleanup(); }
  });
}

test("default fixed execution supplies no guidance and makes no proposer or evaluation call", async () => {
  const r = await runGuidanceCase("default", { env: { PI_SWARM_POLICY_IMPROVEMENT: "0" },
    unset: ["PI_SWARM_POLICY_EVAL_TASKS", "PI_SWARM_POLICY_PROPOSAL"] });
  try {
    assert.equal(r.code, 1, r.output);
    assert.equal(r.report.status, "NO_VERIFIED_CHAMPION");
    assert.deepEqual(r.report.policyProposals || [], []);
    assert.deepEqual(r.report.policyEvaluations, []);
    assert.deepEqual(r.report.policyUpdates, []);
    assert.ok(!Object.hasOwn(r.report.explorationPolicy, "guidance"));
    assert.equal(r.calls.length, 34);
    assert.equal(r.calls.filter(call => call.role === "comparator").length, 0);
    assert.equal(r.calls.filter(call => call.role === "proposer").length, 0);
    assert.ok(r.calls.filter(call => call.role === "planner").every(call => !call.prompt.includes(GUIDANCE)));
    assert.ok(r.report.trees.every(tree => tree.policySha256 === r.report.explorationPolicy.sha256));
    assert.equal(r.report.usage.tokens.total, 510);
  } finally { await r.cleanup(); }
});

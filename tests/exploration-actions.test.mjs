import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixture = path.join(root, "tests/fixtures");
const script = path.join(root, "pi_swarm.mjs");

const sha256 = value => createHash("sha256").update(value).digest("hex");
// Independent encoding of the frozen JSON contract, not the runtime's helper.
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  return JSON.stringify(value);
}
const api = await import(pathToFileURL(script));
const binding = { runId: "worked-run", treeId: "T1", taskSha256: "1".repeat(64), policySha256: "2".repeat(64) };
const baselineSha256 = "3".repeat(64), checksSha256 = "4".repeat(64), artifactSha256 = "5".repeat(64);

function seedFixture() {
  const tree = { id: "T1", index: 1, policySha256: binding.policySha256,
    explorationActionSchemaVersion: 1, explorationActions: [], boardFinalized: false, champion: null,
    branches: ["A", "B", "C", "D"].map(id => {
      const assignment = { approach: id + " strategy" };
      return { id, status: "ACTIVE", finishedAt: null, assignment, assignmentSha256: sha256(canonical(assignment)),
        seed: { id: id + "0", uid: "T1/" + id + "0", artifactSha256: baselineSha256 },
        revisions: [], reason: null, stagnantExpansionCount: 0 };
    }) };
  const report = { runId: binding.runId, taskSha256: binding.taskSha256, baselineSha256,
    explorationPolicy: { sha256: binding.policySha256 }, check: { sha256: checksSha256 },
    config: { maxTrees: 2, maxExpansions: 3, maxStagnantExpansions: 1 },
    coordinator: { explorationActions: [] }, trees: [tree] };
  return { report, tree };
}

function literalObservation() {
  const observation = { schemaVersion: 1, ...binding, baselineSha256, checksSha256,
    limits: { maxTrees: 2, maxExpansions: 3, maxStagnantExpansions: 1, concurrentBranches: 4 },
    branches: ["A", "B", "C", "D"].map(branchId => ({ branchId,
      assignmentSha256: sha256(canonical({ approach: branchId + " strategy" })), status: "ACTIVE",
      finished: false, busy: false, canContinue: true,
      head: { revisionId: branchId + "0", revisionUid: "T1/" + branchId + "0", revisionIndex: 0,
        artifactSha256: baselineSha256, completed: true, checkStatus: null, decision: null,
        workerStatus: null, verifierStatus: null }, stopReady: false, stopReason: null })),
    worldSha256: null, runStopReason: null, runStopped: false, infrastructureFailure: null };
  return { ...observation, sha256: sha256(canonical(observation)) };
}

function request(observation, details = {}) {
  const branch = observation.branches[0];
  return { schemaVersion: 1, runId: observation.runId, treeId: observation.treeId,
    taskSha256: observation.taskSha256, policySha256: observation.policySha256,
    observationSha256: observation.sha256, type: "CONTINUE", targets: [{ branchId: branch.branchId,
      parentRevisionUid: branch.head.revisionUid, parentArtifactSha256: branch.head.artifactSha256,
      nextRevisionIndex: branch.head.revisionIndex + 1, assignmentSha256: branch.assignmentSha256 }], ...details };
}

function completeHead(branch, overrides = {}) {
  branch.revisions = [{ id: branch.id + "1", uid: "T1/" + branch.id + "1", revisionIndex: 1,
    artifactSha256, finishedAt: "2026-10-05T00:00:00.000Z", workerStatus: "SUCCEEDED", verifierStatus: "SUCCEEDED",
    status: "REJECTED", checks: { status: "FAIL" }, verdict: { decision: "UNKNOWN" }, ...overrides }];
  return branch.revisions[0];
}

const quietLog = () => ({ event: async () => {}, save: async () => {} });

async function run(mode, { check = true, trees = "1", expansions = "3", stagnant = "1", extraEnv = {} } = {}) {
  const persisted = process.env.PI_SWARM_ACTION_EVIDENCE_ROOT;
  const outRoot = persisted ? path.resolve(persisted) : await mkdtemp(path.join(os.tmpdir(), "pi-swarm-action-test-"));
  if (persisted) await mkdir(outRoot, { recursive: true });
  const out = path.join(outRoot, "run");
  const env = { ...process.env,
    PATH: path.join(root, "tests/mocks") + path.delimiter + process.env.PATH,
    PI_PROVIDER: "mock", PI_MODEL: "mock", SWARM_TEST_MODE: mode,
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/pi-sdk.mjs"),
    PI_SWARM_MAX_TREES: trees, PI_SWARM_MAX_EXPANSIONS: expansions,
    PI_SWARM_MAX_STAGNANT_EXPANSIONS: stagnant, SWARM_TEST_OUTPUT_DIR: out,
    SWARM_TEST_RECORD_PROMPTS: "1", ...extraEnv };
  delete env.PI_SWARM_MAX_ROUNDS;
  if (check) env.PI_SWARM_CHECK = path.join(fixture, "check.json");
  else delete env.PI_SWARM_CHECK;
  const child = spawn(process.execPath, [script, path.join(fixture, "workspace"), out, "Implement task.md."], { env });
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
  catch (error) { throw new Error(`No valid run report. Exit ${code}. ${output}. ${error.message}`); }
  return { code, outRoot, out, report, output,
    cleanup: () => persisted ? Promise.resolve() : rm(outRoot, { recursive: true, force: true }) };
}

async function eventsOf(out) {
  return (await readFile(path.join(out, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
}

async function callsOf(out) {
  return (await readFile(path.join(out, "sdk-calls.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
}

function normalizedCalls(calls, report) {
  const baseline = report.trees[0].branches[0].seed.workspace;
  const normalize = value => typeof value === "string" ? value
    .replaceAll(report.outputDirectory, "<OUTPUT>")
    .replaceAll(path.dirname(baseline), "<RUN_TEMP>")
    .replace(/"durationMs":\d+/g, '"durationMs":<MEASURED_CHECK_DURATION>') : value;
  return calls.map(call => Object.fromEntries(Object.entries(call).map(([key, value]) => [key, normalize(value)])))
    .sort((left, right) => canonical(left).localeCompare(canonical(right)));
}

test("mixed CLI admits the existing independent revisions and seals terminal outcomes through exploration actions", async () => {
  const r = await run("mixed");
  try {
    assert.equal(r.code, 0, r.output);
    const tree = r.report.trees[0];
    assert.deepEqual(tree.branches.map(branch => branch.status), ["SOLVED", "SOLVED", "STAGNATED", "FAILED"]);
    assert.equal(r.report.champion.branchId, "A");
    assert.equal(r.report.champion.revisionId, "A1");
    assert.equal(tree.explorationActionSchemaVersion, 1, "completed tree declares recorded exploration actions");
    const actions = tree.explorationActions;
    assert.ok(Array.isArray(actions));
    assert.equal(actions.length, 7, "one initial batch, two continuations and four branch stops");
    assert.equal(actions[0].request.type, "BATCH");
    assert.deepEqual(actions[0].request.targets.map(target => [target.branchId, target.parentRevisionUid, target.nextRevisionIndex]),
      [["A", "T1/A0", 1], ["B", "T1/B0", 1], ["C", "T1/C0", 1], ["D", "T1/D0", 1]]);
    const continued = actions.filter(action => action.request.type === "CONTINUE");
    assert.deepEqual(continued.map(action => action.request.targets[0].branchId).sort(), ["B", "C"]);
    assert.ok(continued.every(action => action.request.targets.length === 1 && action.request.targets[0].nextRevisionIndex === 2));
    const branchStops = actions.filter(action => action.request.type === "STOP");
    assert.deepEqual(branchStops.map(action => action.request.target.branchId).sort(), ["A", "B", "C", "D"]);
    assert.ok(branchStops.every(action => action.request.scope === "branch"));
    for (const branch of tree.branches) {
      for (const revision of branch.revisions) {
        const admission = actions.find(action => action.id === revision.explorationActionId);
        assert.ok(admission, `${revision.uid} references a real admission`);
        assert.equal(admission.stage, "ADMITTED");
        const target = admission.request.targets.find(item => item.branchId === branch.id);
        assert.equal(target.parentRevisionUid, revision.parentRevisionUid);
        assert.equal(target.parentArtifactSha256, revision.parentArtifactSha256);
        assert.equal(target.nextRevisionIndex, revision.revisionIndex);
      }
    }
    assert.equal(r.report.coordinator.explorationActions.length, 1);
    const stop = r.report.coordinator.explorationActions[0];
    assert.equal(stop.request.type, "STOP");
    assert.equal(stop.request.scope, "run");
    assert.equal(stop.request.reason, "verified_champion_selected");
    assert.equal(stop.observation.worldSha256, tree.worldReceipt.sha256);
    const events = await eventsOf(r.out);
    const world = events.findIndex(event => event.type === "tree_world_recorded");
    const runStop = events.findIndex(event => event.id === stop.id);
    assert.ok(runStop > world, "run stop is recorded after immutable world publication");
    const worldData = JSON.parse(await readFile(tree.worldReceipt.path, "utf8"));
    assert.deepEqual(worldData.payload.tree.explorationActions, actions);
    const selected = events.findIndex(event => event.type === "tree_champion_selected");
    const endings = events.map((event, index) => ({ event, index })).filter(item => item.event.type === "branch_end");
    assert.equal(endings.length, 4);
    assert.ok(endings.every(item => item.index < selected), "selection retains the all-terminal gate");
    for (const ledger of [actions, r.report.coordinator.explorationActions]) {
      for (let index = 0; index < ledger.length; index++) {
        const { sha256: receiptHash, ...body } = ledger[index];
        assert.equal(receiptHash, sha256(canonical(body)), "receipt binds the exact recorded observation and request");
        const { sha256: observationHash, ...prefix } = body.observation;
        assert.equal(observationHash, sha256(canonical(prefix)));
        assert.equal(body.request.observationSha256, observationHash);
        assert.equal(body.sequence, index + 1);
        assert.equal(body.previousReceiptSha256, index === 0 ? null : ledger[index - 1].sha256);
        assert.equal(body.request.policySha256, r.report.explorationPolicy.sha256);
        assert.equal(body.observation.checksSha256, r.report.check.sha256);
        const event = events.find(event => event.id === body.id);
        assert.equal(event.sha256, receiptHash);
        for (const branch of body.observation.branches) {
          assert.deepEqual(Object.keys(branch.head).sort(), ["artifactSha256", "checkStatus", "completed", "decision",
            "revisionId", "revisionIndex", "revisionUid", "verifierStatus", "workerStatus"].sort(), "observation exposes no private prose");
        }
      }
    }
    const calls = await callsOf(r.out);
    assert.equal(calls.filter(call => call.role !== "comparator").length, 13,
      "action recording adds no SDK calls to the six-revision planner/worker/verifier fixture");
    assert.equal(calls.filter(call => call.role === "comparator").length, 1,
      "the qualified terminal pool has one separate comparison call");
    assert.equal(calls.length, 14, "inclusive effort counts the comparison exactly once");
    assert.deepEqual(["planner", "worker", "verifier"].map(role => calls.filter(call => call.role === role).length), [1, 6, 6]);
    const attempts = [...tree.plannerAttempts, ...tree.plannerRepairAttempts, ...tree.comparisonAttempts,
      ...tree.branches.flatMap(branch => branch.revisions.flatMap(revision => [...revision.workerAttempts, ...revision.verifierAttempts]))];
    assert.equal(attempts.length, calls.length);
    for (const attempt of attempts) {
      const call = calls.find(call => call.cwd === attempt.request.cwd && sha256(call.prompt) === attempt.request.promptSha256);
      assert.ok(call, attempt.label + " matches actual SDK input bytes");
      assert.equal(attempt.request.promptBytes, Buffer.byteLength(call.prompt, "utf8"));
      assert.deepEqual(attempt.request.tools, call.tools);
    }
    if (process.env.PI_SWARM_ACTION_BASELINE_ROOT) {
      const baselineOut = path.join(path.resolve(process.env.PI_SWARM_ACTION_BASELINE_ROOT), "run");
      const baselineReport = JSON.parse(await readFile(path.join(baselineOut, "run.json"), "utf8"));
      assert.deepEqual(normalizedCalls(calls, r.report), normalizedCalls(await callsOf(baselineOut), baselineReport),
        "actual SDK requests retain all content/context except output/temp paths, measured check duration and concurrent delivery order");
      assert.throws(() => api.observeExploration(baselineReport, baselineReport.trees[0]), /action-enabled/,
        "D1 records cannot invent missing exploration actions");
    }
  } finally { await r.cleanup(); }
});

test("controller observation matches a literal seed prefix and returns deeply frozen copies", () => {
  const { report, tree } = seedFixture();
  const observed = api.observeExploration(report, tree);
  assert.deepEqual(observed, literalObservation());
  assert.ok(Object.isFrozen(observed) && Object.isFrozen(observed.branches) && Object.isFrozen(observed.branches[0].head));
  const accepted = api.validateExplorationAction(observed, request(observed));
  assert.ok(Object.isFrozen(accepted) && Object.isFrozen(accepted.targets) && Object.isFrozen(accepted.targets[0]));
  assert.throws(() => { accepted.targets[0].nextRevisionIndex = 99; }, TypeError);
  tree.branches[0].seed.artifactSha256 = artifactSha256;
  tree.branches[0].assignment.approach = "changed";
  assert.equal(observed.branches[0].head.artifactSha256, baselineSha256);
  assert.equal(observed.branches[0].assignmentSha256, literalObservation().branches[0].assignmentSha256);
  assert.throws(() => api.observeExploration(report, tree), /assignment changed/);
});

test("pure gate rejects malformed, foreign, stale and authority-bearing requests without changing input", () => {
  const observed = literalObservation();
  const legal = request(observed);
  const cases = [
    ["unsupported version", action => { action.schemaVersion = 2; }],
    ["foreign run", action => { action.runId = "another-run"; }],
    ["foreign tree", action => { action.treeId = "T2"; }],
    ["foreign task", action => { action.taskSha256 = "6".repeat(64); }],
    ["foreign policy", action => { action.policySha256 = "6".repeat(64); }],
    ["stale observation", action => { action.observationSha256 = "6".repeat(64); }],
    ["wrong parent", action => { action.targets[0].parentRevisionUid = "T1/B0"; }],
    ["wrong artifact", action => { action.targets[0].parentArtifactSha256 = artifactSha256; }],
    ["wrong assignment", action => { action.targets[0].assignmentSha256 = "6".repeat(64); }],
    ["wrong revision index", action => { action.targets[0].nextRevisionIndex = 2; }],
    ["malformed artifact", action => { action.targets[0].parentArtifactSha256 = null; }],
    ["foreign branch", action => { action.targets[0].branchId = "E"; }],
    ["duplicate batch", action => { action.type = "BATCH"; action.targets.push(structuredClone(action.targets[0])); }],
    ["empty batch", action => { action.type = "BATCH"; action.targets = []; }],
    ["two-target continue", action => { action.targets.push(request(observed, { targets: [] })); }],
    ["caller supplied status", action => { action.status = "SOLVED"; }],
    ["caller supplied verdict", action => { action.targets[0].decision = "ACCEPT"; }],
    ["missing identity", action => { delete action.taskSha256; }],
    ["unknown action", action => { action.type = "SELECT_CHAMPION"; }],
  ];
  for (const [label, mutate] of cases) {
    const action = structuredClone(legal);
    mutate(action);
    const before = JSON.stringify({ observed, action });
    assert.throws(() => api.validateExplorationAction(observed, action), undefined, label);
    assert.equal(JSON.stringify({ observed, action }), before, label + " has no side effect");
  }
  const tampered = structuredClone(observed);
  tampered.checksSha256 = "6".repeat(64);
  assert.throws(() => api.validateExplorationAction(tampered, legal), /observation hash/);
  const { sha256: ignored, ...updated } = tampered;
  const foreignChecks = { ...updated, sha256: sha256(canonical(updated)) };
  assert.throws(() => api.validateExplorationAction(foreignChecks, legal), /stale/);
  assert.throws(() => api.validateExplorationAction(undefined, legal));
});

test("healthy UNKNOWN reviews can continue while controller limits and failures cannot expand", () => {
  const { report, tree } = seedFixture();
  const branch = tree.branches[0];
  const head = completeHead(branch);
  let observed = api.observeExploration(report, tree);
  const continuation = api.validateExplorationAction(observed, request(observed));
  assert.equal(continuation.targets[0].parentRevisionUid, "T1/A1");
  assert.equal(continuation.targets[0].nextRevisionIndex, 2);
  const cases = [
    ["busy", () => { branch.explorationReservation = { actionId: "existing" }; }],
    ["expansion limit", () => { report.config.maxExpansions = 1; }],
    ["stagnation limit", () => { branch.stagnantExpansionCount = 1; }],
    ["no executable checks", () => { report.check = null; }],
    ["worker failure", () => { head.workerStatus = "FAILED"; }],
    ["verifier failure", () => { head.verifierStatus = "FAILED"; }],
    ["unknown checks", () => { head.checks.status = "UNKNOWN"; }],
    ["solved revision", () => { head.status = "ACCEPTED"; head.checks.status = "PASS"; head.verdict.decision = "ACCEPT"; }],
    ["terminal branch", () => { branch.status = "SOLVED"; }],
    ["finished branch", () => { branch.finishedAt = head.finishedAt; }],
  ];
  for (const [label, mutate] of cases) {
    branch.status = "ACTIVE"; branch.finishedAt = null; branch.explorationReservation = null; branch.stagnantExpansionCount = 0;
    report.config.maxExpansions = 3; report.check = { sha256: checksSha256 };
    head.workerStatus = head.verifierStatus = "SUCCEEDED"; head.checks.status = "FAIL";
    head.status = "REJECTED"; head.verdict.decision = "UNKNOWN";
    mutate();
    observed = api.observeExploration(report, tree);
    assert.equal(observed.branches[0].canContinue, false, label);
    assert.throws(() => api.validateExplorationAction(observed, request(observed)), undefined, label);
  }
});

test("live dispatch admits one duplicate-head request synchronously and invalid batches reserve nothing", async () => {
  const { report, tree } = seedFixture();
  const observed = api.observeExploration(report, tree), action = request(observed);
  let release;
  const persisted = new Promise(resolve => { release = resolve; });
  const log = { event: async () => persisted, save: async () => {} };
  const first = api.dispatchExplorationAction(report, tree, action, log);
  assert.equal(tree.explorationActions.length, 1, "ledger and reservation precede the first await");
  assert.equal(tree.branches[0].explorationReservation.actionId, tree.explorationActions[0].id);
  await assert.rejects(api.dispatchExplorationAction(report, tree, action, log));
  assert.equal(tree.explorationActions.length, 1);
  release();
  const receipt = await first;
  assert.equal(receipt.stage, "ADMITTED");
  assert.equal(receipt.observation.branches[0].busy, false, "receipt binds the prefix before admission");
  assert.equal(api.observeExploration(report, tree).branches[0].busy, true);

  const second = seedFixture();
  const batchObservation = api.observeExploration(second.report, second.tree);
  const bTarget = request(batchObservation, { targets: [{ ...action.targets[0], branchId: "B", parentRevisionUid: "wrong" }] }).targets[0];
  const invalidBatch = request(batchObservation, { type: "BATCH", targets: [action.targets[0], bTarget] });
  const before = JSON.stringify(second);
  await assert.rejects(api.dispatchExplorationAction(second.report, second.tree, invalidBatch, quietLog()));
  assert.equal(JSON.stringify(second), before, "batch validation is atomic before any reservation");
});

test("an unfinished revision remains busy when its reservation is missing", async () => {
  const { report, tree } = seedFixture();
  const branch = tree.branches[0];
  branch.revisions.push({ id: "A1", uid: "T1/A1", revisionIndex: 1, artifactSha256: null,
    finishedAt: null, workerStatus: "RUNNING", verifierStatus: "NOT_RUN", workerSummary: "PRIVATE_PENDING_OUTPUT" });
  const observed = api.observeExploration(report, tree);
  assert.equal(observed.branches[0].busy, true, "pending controller work is busy even without a reservation");
  assert.equal(observed.branches[0].canContinue, false);
  assert.equal(observed.branches[0].head.revisionUid, "T1/A0", "pending outputs stay outside the completed prefix");
  assert.ok(!JSON.stringify(observed).includes("PRIVATE_PENDING_OUTPUT"));
  const before = JSON.stringify({ report, tree });
  await assert.rejects(api.dispatchExplorationAction(report, tree, request(observed), quietLog()));
  assert.equal(JSON.stringify({ report, tree }), before);
});

test("finished partial execution statuses cannot authorize another expansion", async t => {
  for (const [field, status] of [["workerStatus", "RUNNING"], ["workerStatus", "NOT_RUN"],
    ["verifierStatus", "RUNNING"], ["verifierStatus", "NOT_RUN"]]) {
    await t.test(field + " " + status, async () => {
      const { report, tree } = seedFixture();
      completeHead(tree.branches[0], { [field]: status });
      const observed = api.observeExploration(report, tree);
      assert.equal(observed.branches[0].canContinue, false, "continuation requires completed healthy execution and review");
      const before = JSON.stringify({ report, tree });
      await assert.rejects(api.dispatchExplorationAction(report, tree, request(observed), quietLog()));
      assert.equal(JSON.stringify({ report, tree }), before);
    });
  }
});

test("persistence failure never returns success or authorizes a later sibling command", async t => {
  for (const phase of ["event", "save"]) for (const message of ["fixture disk failure", ""]) {
    await t.test(phase + " failure " + (message ? "with message" : "without message"), async () => {
      const { report, tree } = seedFixture();
      const observed = api.observeExploration(report, tree);
      const log = { ...quietLog(), [phase]: async () => { throw new Error(message); } };
      await assert.rejects(api.dispatchExplorationAction(report, tree, request(observed), log), /persistence failed/);
      const afterFailure = api.observeExploration(report, tree);
      const sibling = afterFailure.branches.find(branch => branch.branchId === "B");
      const next = request(afterFailure, { targets: [{ branchId: "B", parentRevisionUid: sibling.head.revisionUid,
        parentArtifactSha256: sibling.head.artifactSha256, nextRevisionIndex: 1, assignmentSha256: sibling.assignmentSha256 }] });
      const before = JSON.stringify({ report, tree });
      await assert.rejects(api.dispatchExplorationAction(report, tree, next, quietLog()), /infrastructure has failed/);
      assert.equal(JSON.stringify({ report, tree }), before, "no further admissions after failed persistence");
      assert.equal(tree.branches[1].explorationReservation, undefined);
    });
  }
});

test("a changing caller property cannot become a foreign identity in the accepted snapshot", () => {
  const observed = literalObservation();
  const action = request(observed);
  let reads = 0;
  Object.defineProperty(action, "treeId", { enumerable: true,
    get() { return reads++ === 0 ? "T1" : "T2"; } });
  let accepted;
  try { accepted = api.validateExplorationAction(observed, action); }
  catch { return; } // Rejecting a non-JSON caller is also a legal outcome.
  assert.equal(accepted.treeId, "T1", "gate validates exactly the copied value it returns");
  assert.doesNotThrow(() => api.validateExplorationAction(observed, accepted), "every accepted snapshot is independently legal");
});

test("branch STOP binds a terminal head once and cannot supply solution authority", async () => {
  const { report, tree } = seedFixture();
  let observed = api.observeExploration(report, tree);
  const stop = () => request(observed, { type: "STOP", scope: "branch",
    target: { branchId: "A", headRevisionUid: observed.branches[0].head.revisionUid,
      headArtifactSha256: observed.branches[0].head.artifactSha256 }, reason: observed.branches[0].stopReason });
  const branchRequest = stop();
  delete branchRequest.targets;
  const before = JSON.stringify({ report, tree });
  await assert.rejects(api.dispatchExplorationAction(report, tree, branchRequest, quietLog()), /terminal decision/);
  assert.equal(JSON.stringify({ report, tree }), before, "an ACTIVE branch cannot be stopped early");
  const branch = tree.branches[0];
  completeHead(branch, { artifactSha256: null, workerStatus: "NOT_RUN", verifierStatus: "NOT_RUN", checks: null, verdict: null });
  branch.status = "FAILED";
  branch.reason = "revision_execution_failed: fixture setup failure";
  observed = api.observeExploration(report, tree);
  const ending = stop();
  delete ending.targets;
  assert.equal(ending.target.headArtifactSha256, null, "partial FAILED revision has no fabricated artifact hash");
  for (const mutation of [action => { action.reason = "exact_revision_passed_checks_and_review"; },
    action => { action.target.headRevisionUid = "T1/B1"; }, action => { action.target.headArtifactSha256 = artifactSha256; },
    action => { action.champion = { branchId: "A" }; }, action => { action.target.decision = "ACCEPT"; }]) {
    const bad = structuredClone(ending); mutation(bad);
    assert.throws(() => api.validateExplorationAction(observed, bad));
  }
  const receipt = await api.dispatchExplorationAction(report, tree, ending, quietLog());
  assert.equal(branch.explorationStopId, receipt.id);
  assert.equal(branch.status, "FAILED");
  assert.equal(tree.champion, null, "admission does not authorize or select a solution");
  observed = api.observeExploration(report, tree);
  const duplicate = { ...ending, observationSha256: observed.sha256 };
  await assert.rejects(api.dispatchExplorationAction(report, tree, duplicate, quietLog()));
});

test("run STOP requires every branch finished and a recorded world before sealing once", async () => {
  const { report, tree } = seedFixture();
  const runStop = observed => {
    const action = request(observed, { type: "STOP", scope: "run", reason: "verified_champion_selected" });
    delete action.targets;
    return action;
  };
  let observed = api.observeExploration(report, tree);
  await assert.rejects(api.dispatchExplorationAction(report, tree, runStop(observed), quietLog()), /recorded completed world/);
  for (const branch of tree.branches) {
    completeHead(branch);
    branch.status = "STAGNATED";
    branch.finishedAt = "2026-10-05T00:00:00.000Z";
  }
  tree.champion = { branchId: "A", revisionUid: "T1/A1" };
  observed = api.observeExploration(report, tree);
  await assert.rejects(api.dispatchExplorationAction(report, tree, runStop(observed), quietLog()), /recorded completed world/);
  tree.worldReceipt = { sha256: "6".repeat(64) };
  tree.branches[3].finishedAt = null;
  observed = api.observeExploration(report, tree);
  await assert.rejects(api.dispatchExplorationAction(report, tree, runStop(observed), quietLog()), /recorded completed world/);
  tree.branches[3].finishedAt = "2026-10-05T00:00:00.000Z";
  observed = api.observeExploration(report, tree);
  const action = runStop(observed);
  assert.throws(() => api.validateExplorationAction(observed, { ...action, reason: "maximum_trees_reached" }));
  assert.throws(() => api.validateExplorationAction(observed, { ...action, status: "VERIFIED_CANDIDATE" }));
  const receipt = await api.dispatchExplorationAction(report, tree, action, quietLog());
  assert.equal(report.coordinator.explorationActions[0].id, receipt.id);
  assert.equal(tree.explorationActions.length, 0, "run stop is separate from immutable completed-tree history");
  observed = api.observeExploration(report, tree);
  await assert.rejects(api.dispatchExplorationAction(report, tree, runStop(observed), quietLog()));
});

test("observation and receipt hashes bind redacted controller signals without private or pending prose", async () => {
  const variable = "PI_SWARM_ACTION_TEST_SECRET", previous = process.env[variable], secret = "fixture-sensitive-value";
  process.env[variable] = secret;
  try {
    const { report, tree } = seedFixture();
    const branch = tree.branches[0];
    completeHead(branch, { workerSummary: "PRIVATE_SOURCE_PROSE", diagnosis: "PRIVATE_DIAGNOSIS_PROSE" });
    branch.status = "FAILED"; branch.reason = "worker error: " + secret;
    const observed = api.observeExploration(report, tree);
    assert.ok(!JSON.stringify(observed).includes(secret));
    assert.ok(!JSON.stringify(observed).includes("PRIVATE_"));
    assert.equal(observed.branches[0].stopReason, "worker error: [REDACTED_SECRET]");
    const action = request(observed, { type: "STOP", scope: "branch", reason: observed.branches[0].stopReason,
      target: { branchId: "A", headRevisionUid: "T1/A1", headArtifactSha256: artifactSha256 } });
    delete action.targets;
    const receipt = await api.dispatchExplorationAction(report, tree, action, quietLog());
    const { sha256: receiptHash, ...body } = receipt;
    const { sha256: observedHash, ...prefix } = receipt.observation;
    assert.equal(receiptHash, sha256(canonical(body)));
    assert.equal(observedHash, sha256(canonical(prefix)));
    assert.ok(!JSON.stringify(receipt).includes(secret));
    assert.ok(Object.isFrozen(receipt.observation.branches[0].head));
    branch.reason = "a different later reason";
    assert.equal(receipt.observation.branches[0].stopReason, "worker error: [REDACTED_SECRET]");
  } finally {
    if (previous === undefined) delete process.env[variable]; else process.env[variable] = previous;
  }
});

test("action links preserve review-only, final-expansion and repaired fourth-expansion outcomes", async t => {
  for (const configuration of [
    { name: "review-only", mode: "mixed", options: { check: false }, status: "STATIC_REVIEW_ONLY", expectedA: "INTERRUPTED", expansionsA: 1 },
    { name: "last allowed expansion", mode: "mixed", options: { expansions: "1" }, status: "VERIFIED_CANDIDATE", expectedA: "SOLVED", expansionsA: 1 },
    { name: "repair fourth expansion", mode: "solve-fourth", options: { expansions: "4" }, status: "VERIFIED_CANDIDATE", expectedA: "SOLVED", expansionsA: 4 },
  ]) {
    await t.test(configuration.name, async () => {
      const r = await run(configuration.mode, configuration.options);
      try {
        assert.equal(r.report.status, configuration.status, r.output);
        const tree = r.report.trees[0], a = tree.branches[0];
        assert.equal(a.status, configuration.expectedA);
        assert.equal(a.revisions.length, configuration.expansionsA);
        for (const branch of tree.branches) {
          for (const revision of branch.revisions) {
            const admitted = tree.explorationActions.find(action => action.id === revision.explorationActionId);
            assert.ok(admitted?.request.targets.some(target => target.branchId === branch.id
              && target.nextRevisionIndex === revision.revisionIndex && target.parentRevisionUid === revision.parentRevisionUid));
          }
          const stopped = tree.explorationActions.find(action => action.request.type === "STOP" && action.request.target.branchId === branch.id);
          assert.equal(stopped.request.reason, branch.reason);
          assert.equal(stopped.request.target.headRevisionUid, branch.revisions.at(-1).uid);
        }
        const stoppedRun = r.report.coordinator.explorationActions[0];
        assert.equal(stoppedRun.request.reason, r.report.coordinator.stopReason);
        assert.equal(stoppedRun.observation.worldSha256, tree.worldReceipt.sha256);
        if (!configuration.options.check && configuration.options.check === false) {
          assert.equal(r.report.champion, null);
          assert.ok(tree.branches.every(branch => branch.revisions.length === 1));
        }
      } finally { await r.cleanup(); }
    });
  }
});

test("replanning retains separate initial batches from the unchanged baseline and no early run STOP", async () => {
  const r = await run("replan", { trees: "2", expansions: "2" });
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.trees.length, 2);
    assert.equal(r.report.trees[0].champion, null);
    assert.equal(r.report.champion.treeId, "T2");
    for (const tree of r.report.trees) {
      const batch = tree.explorationActions[0];
      assert.equal(batch.request.type, "BATCH");
      assert.equal(batch.observation.treeId, tree.id);
      assert.equal(batch.observation.worldSha256, null);
      assert.ok(batch.request.targets.every(target => target.nextRevisionIndex === 1
        && target.parentArtifactSha256 === r.report.baselineSha256 && target.parentRevisionUid.startsWith(tree.id + "/")));
    }
    assert.equal(r.report.coordinator.explorationActions.length, 1);
    assert.equal(r.report.coordinator.explorationActions[0].request.treeId, "T2");
    assert.ok(r.report.trees[1].memoryReceipt.suppliedIds.length > 0, "recording retains existing authorized cross-tree diagnostics");
  } finally { await r.cleanup(); }
});

test("live observations and run STOP cannot use an older tree after a later tree starts", async t => {
  for (const laterState of ["unfinished", "finalized without world"]) {
    await t.test(laterState, async () => {
      const { report, tree: first } = seedFixture();
      const archivedPrefix = api.observeExploration(report, first), archivedAction = request(archivedPrefix);
      report.config.maxTrees = 3;
      for (const branch of first.branches) {
        completeHead(branch, { checks: { status: "FAIL", exitCode: 1 } });
        branch.status = "STAGNATED";
        branch.finishedAt = "2026-10-05T00:00:00.000Z";
      }
      first.boardFinalized = true;
      first.evidenceBoard = first.branches.map(branch => ({ branchId: branch.id, branchStatus: "STAGNATED",
        terminalStatus: "REJECTED", terminalChecks: { status: "FAIL" }, terminalDecision: "UNKNOWN" }));
      first.worldReceipt = { sha256: "6".repeat(64) };
      const later = structuredClone(first);
      later.id = "T2"; later.index = 2; later.explorationActions = [];
      delete later.worldReceipt;
      for (const branch of later.branches) {
        branch.seed.uid = "T2/" + branch.id + "0";
        branch.revisions[0].uid = "T2/" + branch.id + "1";
        if (laterState === "unfinished") {
          branch.status = "ACTIVE"; branch.finishedAt = null;
          branch.revisions[0].finishedAt = null;
          later.boardFinalized = false;
        }
      }
      report.trees.push(later);
      report.coordinator.currentTreeId = "T2";
      assert.equal(api.observeExploration(report, later).runStopReason, null, "current tree lacks its completed world");
      assert.deepEqual(api.validateExplorationAction(archivedPrefix, archivedAction), archivedAction,
        "pure validation still accepts a genuine captured historical prefix independently of the live run");
      let stalePrefix;
      try { stalePrefix = api.observeExploration(report, first); } catch { stalePrefix = archivedPrefix; }
      const staleStop = request(stalePrefix, { type: "STOP", scope: "run", reason: "repeated_tree_outcome" });
      delete staleStop.targets;
      const before = JSON.stringify({ report, first, later });
      await assert.rejects(api.dispatchExplorationAction(report, first, staleStop, quietLog()),
        "an older world's receipt cannot stop the live run before the later world's publication");
      assert.equal(JSON.stringify({ report, first, later }), before);
      assert.throws(() => api.observeExploration(report, first), "live observation must bind the latest tree");
    });
  }
});

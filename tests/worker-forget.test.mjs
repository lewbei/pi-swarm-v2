import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { copyHistoricalArtifactForTest, relocateHistoricalReportForTest } from "./helpers/historical-paths.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const sha256 = value => createHash("sha256").update(value).digest("hex");

// Clone saved, actually checked source evidence; mutations never touch its files.
async function activeFixture(branchId = "A") {
  const report = relocateHistoricalReportForTest(JSON.parse(await readFile(path.join(root,
    "reports/2026-10-05-extraction-part-4/baseline-run/run.json"), "utf8")));
  const temp = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-worker-forget-source-test-"));
  const module = await import("../pi_swarm.mjs");
  await copyHistoricalArtifactForTest(report.check.files, path.join(temp, "checks"));
  report.check.files = path.join(temp, "checks");
  const tree = report.trees[0];
  const branch = tree.branches.find(item => item.id === branchId);
  for (const previous of branch.revisions) {
    const copied = path.join(temp, previous.id);
    await copyHistoricalArtifactForTest(previous.workspace, copied);
    previous.workspace = copied;
  }
  const parent = branch.revisions.at(-1);
  const revisionIndex = parent.revisionIndex + 1;
  const currentWorkspace = path.join(temp, branch.id + revisionIndex);
  await cp(parent.workspace, currentWorkspace, { recursive: true });
  const revision = { ...structuredClone(parent), id: branch.id + revisionIndex,
    uid: tree.id + "/" + branch.id + revisionIndex, revisionIndex,
    parentRevisionId: parent.id, parentRevisionUid: parent.uid, parentArtifactSha256: parent.artifactSha256,
    workspace: currentWorkspace, workspaceContinuityVerified: true,
    workerStatus: "RUNNING", workerSummary: null, workerAttempts: [], finishedAt: null, memoryRecalls: [],
    status: "UNKNOWN", acceptanceStatus: "UNKNOWN", artifactSha256: null, checks: null,
    verifierStatus: "NOT_RUN", verifier: null, verifierRecord: null, reviewArtifactSnapshot: null,
    verifierAttempts: [], verdict: { decision: "UNKNOWN", evidence: [], blockers: [] },
  };
  branch.revisions.push(revision);
  tree.status = "RUNNING_BRANCHES";
  tree.finishedAt = null;
  branch.status = "ACTIVE";
  branch.finishedAt = null;
  const events = [];
  let saves = 0;
  const log = { event: async (label, event) => events.push({ label, ...structuredClone(event) }),
    save: async () => { saves++; } };
  return { report, tree, branch, revision, parent, temp, module, events, log,
    saves: () => saves, dispose: () => rm(temp, { recursive: true, force: true }) };
}

function privateSource(f, revisionId, type = "info") {
  const record = f.report.memoryRecords.find(item => item.scope.kind === "worker"
    && item.provenance.branchId === f.branch.id && item.provenance.revisionId === revisionId && item.type === type);
  assert.ok(record, "worked source fixture has the requested canonical private record");
  return record;
}

test("an active worker forgets its own earlier summary while preserving creation evidence and the exact-parent diagnosis", async () => {
  const f = await activeFixture();
  try {
    const source = privateSource(f, "A1");
    const recordsBefore = structuredClone(f.report.memoryRecords);
    const diagnosisBefore = f.module.projectPrivateMemory(f.report, f.tree, f.branch, f.parent);
    assert.equal(diagnosisBefore.error, null, "the positive fixture must have its protected exact-parent diagnosis");
    const recalledBefore = await f.module.retrieveWorkerMemory(f.report, f.tree, f.branch, f.revision, { query: "Implemented" });
    assert.ok(recalledBefore.receipt.suppliedIds.includes(source.id), "the eligible source must actually be visible before forgetting");
    assert.equal(typeof f.module.createWorkerMemoryForgetTool, "function", "memory_forget needs a native public controller factory");
    const tool = f.module.createWorkerMemoryForgetTool(f);
    assert.equal(tool.name, "memory_forget");
    const result = await tool.execute("forget-own-a1", { memoryId: source.id, reason: "Earlier summary is obsolete." }, new AbortController().signal);
    assert.ok(result.details?.forgetId, "a successful native result identifies its committed lifecycle action");
    assert.equal(f.report.memoryForgetSchemaVersion, 1);
    assert.equal(f.report.memoryForgets.length, 1);
    const transition = f.report.memoryForgets[0];
    assert.equal(transition.forgetId, result.details.forgetId);
    const serialized = JSON.stringify(transition);
    for (const identity of [source.id, source.recordSha256, f.report.runId, f.report.taskSha256,
      f.tree.id, f.branch.workerId, f.revision.uid]) {
      assert.ok(serialized.includes(identity), "the transition binds authenticated identity and exact source evidence: " + identity);
    }
    assert.deepEqual(f.report.memoryRecords, recordsBefore, "forgetting must preserve immutable creation records, content and hashes");
    const forgottenEvent = f.events.find(event => event.type === "memory_forgotten" && event.forgetId === result.details.forgetId);
    assert.ok(forgottenEvent, "the committed action must have a durable lifecycle event");
    assert.ok(f.saves() >= 1, "success follows report persistence");
    const recalledAfter = await f.module.retrieveWorkerMemory(f.report, f.tree, f.branch, f.revision, { query: "Implemented" });
    assert.ok(!recalledAfter.receipt.suppliedIds.includes(source.id));
    assert.equal(recalledAfter.receipt.omitted.find(item => item.id === source.id)?.reason, "forgotten");
    const diagnosisAfter = f.module.projectPrivateMemory(f.report, f.tree, f.branch, f.parent);
    assert.equal(diagnosisAfter.error, null);
    assert.deepEqual(diagnosisAfter.suppliedPrivateMemoryIds, diagnosisBefore.suppliedPrivateMemoryIds);
    assert.equal(diagnosisAfter.suppliedRevisionDiagnosis, diagnosisBefore.suppliedRevisionDiagnosis);
  } finally { await f.dispose(); }
});

const runNode = promisify(execFile);

async function scoreboard(f) {
  const reportPath = path.join(f.temp, "run.json");
  await writeFile(reportPath, JSON.stringify(f.report));
  const { stdout } = await runNode(process.execPath, [path.join(root, "pi_swarm.mjs"), "--scoreboard", reportPath]);
  const treeOutput = stdout.slice(stdout.indexOf(f.tree.id + " ")).split(/\nT\d /, 1)[0];
  const branchRow = treeOutput.split("\n").find(line => new RegExp("^" + f.branch.id + "\\s+").test(line));
  assert.ok(branchRow, "the public scoreboard must show the active branch");
  return { count: Number(branchRow.trim().split(/\s+/)[5]), stdout };
}

test("the public scoreboard excludes forgotten summaries from active private counts without changing creation records", async () => {
  const f = await activeFixture();
  try {
    const before = await scoreboard(f);
    const recordsBefore = structuredClone(f.report.memoryRecords);
    const source = privateSource(f, "A1");
    await f.module.createWorkerMemoryForgetTool(f).execute("scoreboard-forget", { memoryId: source.id }, new AbortController().signal);
    const after = await scoreboard(f);
    assert.equal(after.count, before.count - 1, "the unchanged creation lifecycle cannot be counted as effectively active after forgetting");
    assert.deepEqual(f.report.memoryRecords, recordsBefore);
    assert.equal(f.module.projectPrivateMemory(f.report, f.tree, f.branch, f.parent).error, null);
    const ledger = f.report.memoryForgets;
    f.report.memoryForgets = ledger.map(action => ({ ...action, sourceRecordSha256: "f".repeat(64) }));
    await assert.rejects(scoreboard(f), /Invalid scoreboard report|Invalid memory forget ledger/i,
      "the public reader must fail closed on a tampered retirement ledger");
  } finally { await f.dispose(); }
});

function rehash(f, source) {
  source.recordSha256 = f.module.memoryRecordHash(source);
}

const unauthorizedSources = {
  "controller-authored diagnosis": async (f) => privateSource(f, f.parent.id, "episode"),
  "verified global fact": async (f) => f.report.memoryRecords.find(record => record.scope.kind === "global"),
  "private source of a promoted fact": async (f) => privateSource(f, f.parent.id),
  "foreign branch source": async (f) => f.report.memoryRecords.find(record => record.scope.kind === "worker" && record.provenance.branchId === "B" && record.type === "info"),
  "foreign worker scope": async (f, source) => { source.scope.workerId = "foreign-worker"; rehash(f, source); return source; },
  "foreign source author": async (f, source) => { source.createdByWorkerId = "foreign-worker"; rehash(f, source); return source; },
  "controller source author": async (f, source) => { source.createdByWorkerId = null; rehash(f, source); return source; },
  "foreign task": async (f, source) => { source.sourceTaskId = "f".repeat(64); rehash(f, source); return source; },
  "foreign run": async (f, source) => { source.provenance.runId = "foreign-run"; rehash(f, source); return source; },
  "foreign tree": async (f, source) => { source.provenance.treeId = "T2"; rehash(f, source); return source; },
  "rewritten summary": async (f, source) => { source.content = "Forged but rehashed summary"; source.contentSha256 = sha256(source.content); rehash(f, source); return source; },
  "tampered source hash": async (f, source) => { source.recordSha256 = "f".repeat(64); return source; },
  "forged source tags": async (f, source) => { source.tags = ["forged-tag"]; rehash(f, source); return source; },
  "changed private trust": async (f, source) => { source.trust = "verified"; rehash(f, source); return source; },
  "inactive creation record": async (f, source) => { source.lifecycle = "forgotten"; rehash(f, source); return source; },
  "unfinished source revision": async (f, source) => { f.branch.revisions[0].finishedAt = null; return source; },
  "current revision source": async (f, source) => { source.id = f.report.runId + "/" + f.revision.uid + "/info"; source.provenance.revisionUid = f.revision.uid; source.provenance.revisionId = f.revision.id; rehash(f, source); return source; },
  "duplicate canonical source ID": async (f, source) => { f.report.memoryRecords.push(structuredClone(source)); return source; },
  "wrong source parent": async (f, source) => { source.provenance.parentRevisionUid = "T1/B0"; rehash(f, source); return source; },
  "foreign check identity": async (f, source) => { f.branch.revisions[0].checks.identity.branchId = "B"; return source; },
  "stale source check artifact": async (f, source) => { f.branch.revisions[0].checks.sourceArtifactSha256 = "f".repeat(64); return source; },
  "missing source check evidence": async (f, source) => { f.branch.revisions[0].checks = null; return source; },
  "missing source verifier record": async (f, source) => { f.branch.revisions[0].verifierRecord = null; return source; },
  "changed trusted check files": async (f, source) => { const file = path.join(f.report.check.files, "check.py"); await writeFile(file, (await readFile(file, "utf8")) + "\n# controlled mutation\n"); return source; },
  "changed source artifact": async (f, source) => { const file = path.join(f.branch.revisions[0].workspace, "solution.py"); await writeFile(file, (await readFile(file, "utf8")) + "\n# controlled artifact mutation\n"); return source; },
  "missing source artifact": async (f, source) => { await rm(f.branch.revisions[0].workspace, { recursive: true }); return source; },
};

for (const [name, mutate] of Object.entries(unauthorizedSources)) {
  test("forgetting rejects " + name + " without creating a lifecycle transition", async () => {
    const f = await activeFixture();
    try {
      const source = await mutate(f, privateSource(f, "A1"));
      assert.ok(source, "the negative control must identify its intended source");
      const recordsBefore = structuredClone(f.report.memoryRecords);
      await assert.rejects(f.module.createWorkerMemoryForgetTool(f).execute("rejected-" + name,
        { memoryId: source.id }, new AbortController().signal));
      assert.equal(f.report.memoryForgets?.length || 0, 0);
      assert.ok(!f.events.some(event => event.type === "memory_forgotten"));
      assert.deepEqual(f.report.memoryRecords, recordsBefore);
    } finally { await f.dispose(); }
  });
}

for (const [name, params] of [
  ["missing ID", {}], ["empty ID", { memoryId: "" }], ["whitespace ID", { memoryId: "  " }],
  ["missing source", { memoryId: "no-such-memory" }],
  ["model-supplied authority", { memoryId: "SOURCE", workerId: "foreign-worker" }],
  ["nonstring reason", { memoryId: "SOURCE", reason: 12 }],
  ["reason above the UTF-8 bound", { memoryId: "SOURCE", reason: "🧠".repeat(257) }],
]) {
  test("forgetting rejects " + name + " without retiring any summary", async () => {
    const f = await activeFixture();
    try {
      const source = privateSource(f, "A1");
      const input = { ...params, ...(params.memoryId === "SOURCE" ? { memoryId: source.id } : {}) };
      await assert.rejects(f.module.createWorkerMemoryForgetTool(f).execute("invalid-input", input, new AbortController().signal));
      assert.equal(f.report.memoryForgets?.length || 0, 0);
      assert.ok(!f.events.some(event => event.type === "memory_forgotten"));
    } finally { await f.dispose(); }
  });
}

test("a reason at the 1024 UTF-8 byte boundary is retained without altering the source", async () => {
  const f = await activeFixture();
  try {
    const source = privateSource(f, "A1");
    const sourceBefore = structuredClone(source);
    const reason = "🧠".repeat(256);
    assert.equal(Buffer.byteLength(reason), 1024);
    await f.module.createWorkerMemoryForgetTool(f).execute("boundary-reason", { memoryId: source.id, reason }, new AbortController().signal);
    assert.equal(f.report.memoryForgets[0].reason, reason);
    assert.deepEqual(source, sourceBefore);
  } finally { await f.dispose(); }
});

test("a second forget request rejects the already retired source without another transition", async () => {
  const f = await activeFixture();
  try {
    const tool = f.module.createWorkerMemoryForgetTool(f);
    const memoryId = privateSource(f, "A1").id;
    await tool.execute("first-forget", { memoryId }, new AbortController().signal);
    await assert.rejects(tool.execute("second-forget", { memoryId }, new AbortController().signal), /already forgotten/i);
    assert.equal(f.report.memoryForgets.length, 1);
    assert.equal(f.events.filter(event => event.type === "memory_forgotten").length, 1);
  } finally { await f.dispose(); }
});

test("parallel duplicate calls have one commit and one rejection", async () => {
  const f = await activeFixture();
  try {
    const tool = f.module.createWorkerMemoryForgetTool(f);
    const memoryId = privateSource(f, "A1").id;
    const results = await Promise.allSettled([tool.execute("parallel-1", { memoryId }, new AbortController().signal),
      tool.execute("parallel-2", { memoryId }, new AbortController().signal)]);
    assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(results.filter(result => result.status === "rejected").length, 1);
    assert.match(results.find(result => result.status === "rejected").reason.message, /already forgotten/i);
    assert.equal(f.report.memoryForgets.length, 1);
    assert.equal(f.events.filter(event => event.type === "memory_forgotten").length, 1);
  } finally { await f.dispose(); }
});

for (const [name, change] of [
  ["stale revision", f => { f.revision.workerStatus = "SUCCEEDED"; }],
  ["finished branch", f => { f.branch.status = "SOLVED"; f.branch.finishedAt = new Date().toISOString(); }],
  ["changed bound identity", f => { f.report.runId = "foreign-run"; }],
  ["incorrect current parent", f => { f.revision.parentRevisionUid = "T1/B2"; }],
]) {
  test("a " + name + " invocation has no forget side effect", async () => {
    const f = await activeFixture();
    try {
      const tool = f.module.createWorkerMemoryForgetTool(f);
      const memoryId = privateSource(f, "A1").id;
      change(f);
      await assert.rejects(tool.execute("stale-call", { memoryId }, new AbortController().signal), /no longer active/i);
      assert.equal(f.report.memoryForgets?.length || 0, 0);
      assert.deepEqual(f.events, []);
      assert.equal(f.saves(), 0);
    } finally { await f.dispose(); }
  });
}

test("pre-aborted forgetting cannot create an action or audit side effect", async () => {
  const f = await activeFixture();
  try {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(f.module.createWorkerMemoryForgetTool(f).execute("pre-aborted", { memoryId: privateSource(f, "A1").id }, controller.signal),
      { name: "AbortError" });
    assert.equal(f.report.memoryForgets?.length || 0, 0);
    assert.deepEqual(f.events, []);
    assert.equal(f.saves(), 0);
  } finally { await f.dispose(); }
});

test("cancellation while source authorization awaits cannot commit forgetting", async () => {
  const f = await activeFixture();
  try {
    const controller = new AbortController();
    const pending = f.module.createWorkerMemoryForgetTool(f).execute("cancel-authorizing", { memoryId: privateSource(f, "A1").id }, controller.signal);
    queueMicrotask(() => controller.abort());
    await assert.rejects(pending, { name: "AbortError" });
    assert.equal(f.report.memoryForgets?.length || 0, 0);
    assert.deepEqual(f.events, []);
    assert.equal(f.saves(), 0);
  } finally { await f.dispose(); }
});

test("a persistence failure cannot return success or erase the committed creation evidence", async () => {
  const f = await activeFixture();
  try {
    const recordsBefore = structuredClone(f.report.memoryRecords);
    const log = { ...f.log, save: async () => { throw new Error("controlled report persistence failure"); } };
    await assert.rejects(f.module.createWorkerMemoryForgetTool({ ...f, log }).execute("save-failure",
      { memoryId: privateSource(f, "A1").id }, new AbortController().signal), /controlled report persistence failure/);
    assert.equal(f.report.memoryForgets.length, 1, "the documented commit remains audited after return is suppressed");
    assert.equal(f.events.filter(event => event.type === "memory_forgotten").length, 1);
    assert.deepEqual(f.report.memoryRecords, recordsBefore);
  } finally { await f.dispose(); }
});

test("cancellation after commit preserves the audited action and suppresses the success result", async () => {
  const f = await activeFixture();
  try {
    const controller = new AbortController();
    const log = { ...f.log, event: async (label, event) => {
      await f.log.event(label, event);
      if (event.type === "memory_forgotten") controller.abort();
    } };
    await assert.rejects(f.module.createWorkerMemoryForgetTool({ ...f, log }).execute("cancel-committed",
      { memoryId: privateSource(f, "A1").id }, controller.signal), { name: "AbortError" });
    assert.equal(f.report.memoryForgets.length, 1);
    assert.equal(f.events.filter(event => event.type === "memory_forgotten").length, 1);
    assert.ok(f.saves() >= 1);
    const recalled = await f.module.retrieveWorkerMemory(f.report, f.tree, f.branch, f.revision, { query: "Implemented" });
    assert.equal(recalled.receipt.omitted.find(item => item.id === privateSource(f, "A1").id)?.reason, "forgotten");
  } finally { await f.dispose(); }
});

test("a recall prepared before concurrent forgetting cannot deliver the retired note after persistence", async () => {
  const f = await activeFixture();
  let release;
  try {
    const blocked = new Promise(resolve => { release = resolve; });
    let preparedResolve;
    const prepared = new Promise(resolve => { preparedResolve = resolve; });
    const log = { ...f.log, event: async (label, event) => {
      await f.log.event(label, event);
      if (event.type === "memory_recall") { preparedResolve(); await blocked; }
    } };
    const recalled = f.module.createWorkerMemoryRecallTool({ ...f, log }).execute("recall-race", { query: "Implemented" }, new AbortController().signal);
    await prepared;
    const source = privateSource(f, "A1");
    assert.ok(f.revision.memoryRecalls[0].suppliedIds.includes(source.id), "the race must reach a prepared receipt containing this note");
    await f.module.createWorkerMemoryForgetTool(f).execute("forget-race", { memoryId: source.id }, new AbortController().signal);
    release();
    await assert.rejects(recalled, /forgotten before delivery/i);
    assert.equal(f.report.memoryForgets.length, 1);
    assert.equal(f.revision.memoryRecalls.length, 1, "the prepared receipt remains an honest preparation record");
    assert.equal(f.revision.memoryRecalls[0].outcome, "PREPARED");
  } finally { release?.(); await f.dispose(); }
});

test("the public scoreboard rejects a forget action whose invoking revision belongs to a foreign branch", async () => {
  const f = await activeFixture();
  try {
    await f.module.createWorkerMemoryForgetTool(f).execute("caller-binding", { memoryId: privateSource(f, "A1").id }, new AbortController().signal);
    assert.equal((await scoreboard(f)).count, 3, "the valid ledger must be readable before mutating caller authority");
    f.revision.branchId = "B";
    await assert.rejects(scoreboard(f), /Invalid scoreboard report|Invalid memory forget ledger/i,
      "lifecycle projection cannot authorize a recorded caller whose branch identity disagrees with the action");
  } finally { await f.dispose(); }
});

test("default forgetting records the original agent-requested reason and hashes the final redacted reason", async () => {
  const f = await activeFixture();
  const secretName = "SWARM_TEST_FORGET_SECRET", previousSecret = process.env[secretName];
  try {
    const tool = f.module.createWorkerMemoryForgetTool(f);
    const source = privateSource(f, "A1");
    await tool.execute("default-reason", { memoryId: source.id }, new AbortController().signal);
    assert.equal(f.report.memoryForgets[0].reason, "agent-requested forgetting");
    assert.equal(f.report.memoryForgets[0].recordSha256, f.module.memoryRecordHash(f.report.memoryForgets[0]));
    // C has another completed, unpromoted own info source, so the positive redaction
    // control can test a new successful action without ever modifying immutable history.
    const second = await activeFixture("C");
    try {
      const secret = "part-five-forget-synthetic-secret";
      process.env[secretName] = secret;
      await second.module.createWorkerMemoryForgetTool(second).execute("redacted-reason",
        { memoryId: privateSource(second, "C1").id, reason: "retire because " + secret }, new AbortController().signal);
      const action = second.report.memoryForgets[0];
      assert.equal(action.reason, "retire because [REDACTED_SECRET]");
      assert.ok(!JSON.stringify(action).includes(secret));
      assert.equal(action.recordSha256, second.module.memoryRecordHash(action), "redaction must occur before the immutable lifecycle action hash");
      const event = second.events.find(item => item.type === "memory_forgotten");
      assert.equal(event.recordSha256, action.recordSha256);
      assert.equal(event.reason, action.reason);
    } finally { await second.dispose(); }
  } finally {
    if (previousSecret === undefined) delete process.env[secretName]; else process.env[secretName] = previousSecret;
    await f.dispose();
  }
});

test("a continuing CLI worker calls native recall, forget and recall, then repairs with fresh verification", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-worker-forget-cli-"));
  const out = path.join(directory, "run");
  try {
    const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock", SWARM_TEST_MODE: "verifier-feedback",
      SWARM_TEST_MEMORY_FORGET: "1", SWARM_TEST_RECORD_PROMPTS: "1", SWARM_TEST_OUTPUT_DIR: out,
      PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/pi-sdk.mjs"),
      PI_SWARM_CHECK: path.join(root, "tests/fixtures/check.json"),
      PI_SWARM_MAX_TREES: "1", PI_SWARM_MAX_EXPANSIONS: "2", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1" };
    delete env.PI_SWARM_MAX_ROUNDS;
    delete env.SWARM_TEST_MEMORY_RECALL;
    const { stdout, stderr } = await runNode(process.execPath, [path.join(root, "pi_swarm.mjs"),
      path.join(root, "tests/fixtures/workspace"), out, "Implement task.md."], { env, timeout: 60000, maxBuffer: 1_000_000 });
    assert.match(stdout, /Candidate:/, stderr);
    const report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8"));
    assert.equal(report.status, "VERIFIED_CANDIDATE");
    const jsonl = async name => (await readFile(path.join(out, name), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const [calls, events, results] = await Promise.all([jsonl("sdk-calls.jsonl"), jsonl("events.jsonl"), jsonl("memory-forget-results.jsonl")]);
    for (const call of calls.filter(item => item.role === "worker")) {
      assert.deepEqual(call.tools, ["read", "write", "edit", "memory_recall", "memory_forget", "memory_remember"]);
      assert.deepEqual(call.customTools, ["memory_recall", "memory_forget", "memory_remember"]);
      assert.deepEqual(call.fileTools, ["read", "write", "edit"], "worker file tools are branch-scoped");
      assert.ok(call.prompt.includes("You may use memory_forget with a memoryId"));
    }
    for (const call of calls.filter(item => item.role !== "worker")) {
      assert.ok(!call.tools.includes("memory_recall") && !call.tools.includes("memory_forget") && !call.tools.includes("memory_remember"));
      assert.deepEqual(call.customTools, []);
      assert.deepEqual(call.fileTools, call.role === "planner" ? ["read", "grep", "find", "ls"] : [],
        call.role + " receives only its role's scoped file tools");
    }
    assert.deepEqual(results.map(result => result.phase), ["before", "forget", "after"]);
    const [before, forgotten, after] = results;
    const tree = report.trees[0], branch = tree.branches.find(item => item.id === "A");
    assert.equal(tree.status, "VERIFIED_CHAMPION");
    const source = report.memoryRecords.find(item => item.id === forgotten.args.memoryId);
    assert.ok(source);
    assert.equal(source.provenance.revisionUid, "T1/A1");
    assert.equal(source.createdByWorkerId, branch.workerId);
    assert.ok(before.text.includes(source.id));
    assert.ok(!after.text.includes(source.id));
    assert.equal(after.text, "No matching private memory found.");
    assert.equal(report.memoryForgets.length, 1);
    const transition = report.memoryForgets[0];
    assert.equal(transition.memoryId, source.id);
    assert.equal(transition.sourceRecordSha256, source.recordSha256);
    assert.equal(transition.revisionUid, "T1/A2");
    assert.equal(forgotten.details.forgetId, transition.forgetId);
    assert.equal(transition.recordSha256, (await import("../pi_swarm.mjs")).memoryRecordHash(transition));
    const creation = events.find(item => item.type === "memory_created" && item.record.id === source.id);
    assert.ok(creation);
    assert.deepEqual(source, creation.record, "the saved creation record and original creation event remain identical");
    assert.equal(source.lifecycle, "active", "effective retirement is a separate append-only projection");
    assert.ok(events.some(item => item.type === "memory_forgotten" && item.forgetId === transition.forgetId));
    assert.ok(events.some(item => item.type === "tool_execution_start" && item.toolName === "memory_forget"));
    assert.ok(events.some(item => item.type === "tool_execution_end" && item.toolName === "memory_forget" && item.isError === false));
    const a2 = branch.revisions[1];
    const omitted = a2.memoryRecalls.find(item => item.recallId === after.details.recallId);
    assert.equal(omitted.omitted.find(item => item.id === source.id)?.reason, "forgotten");
    assert.deepEqual(a2.memoryReceipt.suppliedPrivateMemoryIds,
      [report.runId + "/T1/A1/episode"], "automatic repair diagnosis remains available");
    assert.equal(a2.checks.status, "PASS");
    assert.equal(a2.verdict.decision, "ACCEPT");
    assert.equal(a2.verifierRecord.artifactSha256, a2.artifactSha256);
    assert.equal(tree.champion.revisionId, "A2");
    assert.equal(tree.boardFinalized, true);
    assert.ok(tree.branches.every(item => ["SOLVED", "STAGNATED", "FAILED", "INTERRUPTED", "DEAD_END"].includes(item.status)));
    const { stdout: board } = await runNode(process.execPath, [path.join(root, "pi_swarm.mjs"), "--scoreboard", out]);
    const row = board.split("\n").find(line => /^A\s+/.test(line));
    assert.equal(row.trim().split(/\s+/)[5], "3", "two source revisions retain four immutable records but only three effective active notes");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

const ledgerMutations = {
  "changed source check artifact": f => { f.branch.revisions[0].checks.artifactSha256 = "f".repeat(64); },
  "changed trusted check binding": f => { f.report.check.sha256 = "f".repeat(64); },
  "rehashes cannot authorize a foreign source check snapshot": f => {
    const source = privateSource(f, "A1");
    f.branch.revisions[0].checks.checksSha256 = "f".repeat(64);
    source.provenance.checkEvidenceSha256 = "f".repeat(64);
    source.recordSha256 = f.module.memoryRecordHash(source);
    f.report.memoryForgets[0].sourceRecordSha256 = source.recordSha256;
  },
  "unsupported schema": f => { f.report.memoryForgetSchemaVersion = 2; },
  "missing schema": f => { delete f.report.memoryForgetSchemaVersion; },
  "missing ledger": f => { delete f.report.memoryForgets; },
  "null action": f => { f.report.memoryForgets = [null]; },
  "changed action hash": f => { f.report.memoryForgets[0].recordSha256 = "f".repeat(64); },
  "foreign action worker": f => { f.report.memoryForgets[0].workerId = "foreign-worker"; },
  "foreign action task": f => { f.report.memoryForgets[0].taskSha256 = "f".repeat(64); },
  "foreign action run": f => { f.report.memoryForgets[0].runId = "foreign-run"; },
  "changed source evidence": f => { f.report.memoryForgets[0].sourceRecordSha256 = "f".repeat(64); },
  "foreign action source": f => { f.report.memoryForgets[0].memoryId = f.report.memoryRecords.find(item => item.scope.kind === "worker" && item.provenance.branchId === "B" && item.type === "info").id; },
  "earlier source as caller": f => { f.report.memoryForgets[0].revisionUid = "T1/A1"; },
  "duplicate action": f => { f.report.memoryForgets.push(structuredClone(f.report.memoryForgets[0])); },
  "numeric forgotten timestamp": f => { f.report.memoryForgets[0].forgottenAt = 0; },
  "wrong caller revision index": f => { f.revision.revisionIndex++; },
  "wrong source revision index": f => { f.branch.revisions[0].revisionIndex = 0; },
  "foreign caller tree": f => { f.revision.treeId = "T2"; },
  "foreign branch tree": f => { f.branch.treeId = "T2"; },
};

for (const [name, mutate] of Object.entries(ledgerMutations)) {
  test("lifecycle projection rejects " + name + " even when the action hash is recomputed", async () => {
    const f = await activeFixture();
    try {
      await f.module.createWorkerMemoryForgetTool(f).execute("ledger-control", { memoryId: privateSource(f, "A1").id }, new AbortController().signal);
      // Parsed persisted reports are mutable input to the public reader; runtime
      // creation/action snapshots stay frozen and are never changed by this test.
      f.report.memoryForgets = structuredClone(f.report.memoryForgets);
      mutate(f);
      if (name !== "changed action hash") {
        for (const action of f.report.memoryForgets || []) if (action) action.recordSha256 = f.module.memoryRecordHash(action);
      }
      await assert.rejects(scoreboard(f), /Invalid scoreboard report|Invalid memory forget ledger/i);
    } finally { await f.dispose(); }
  });
}

test("an invocation that becomes stale during asynchronous source authorization cannot commit or log forgetting", async () => {
  const f = await activeFixture();
  try {
    const pending = f.module.createWorkerMemoryForgetTool(f).execute("stale-authorizing", { memoryId: privateSource(f, "A1").id }, new AbortController().signal);
    queueMicrotask(() => { f.revision.workerStatus = "SUCCEEDED"; });
    await assert.rejects(pending, /no longer active/i);
    assert.equal(f.report.memoryForgets?.length || 0, 0);
    assert.deepEqual(f.events, []);
    assert.equal(f.saves(), 0);
  } finally { await f.dispose(); }
});

test("valid bounded input may expand after secret redaction without invalidating forgetting", async () => {
  const f = await activeFixture();
  const secretName = "PI_SWARM_FORGET_TEST_SECRET", previous = process.env[secretName];
  try {
    const secret = "xY98zTq7", reason = secret.repeat(128);
    process.env[secretName] = secret;
    assert.equal(Buffer.byteLength(reason), 1024);
    await f.module.createWorkerMemoryForgetTool(f).execute("expanded-redaction", { memoryId: privateSource(f, "A1").id, reason }, new AbortController().signal);
    assert.equal(f.report.memoryForgets[0].reason, "[REDACTED_SECRET]".repeat(128));
    assert.ok(Buffer.byteLength(f.report.memoryForgets[0].reason) > 1024);
    assert.equal(f.report.memoryForgets[0].recordSha256, f.module.memoryRecordHash(f.report.memoryForgets[0]));
    const view = await scoreboard(f);
    assert.equal(view.count, 3);
  } finally {
    if (previous === undefined) delete process.env[secretName]; else process.env[secretName] = previous;
    await f.dispose();
  }
});

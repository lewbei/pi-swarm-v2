import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { copyHistoricalArtifactForTest, relocateHistoricalReportForTest } from "./helpers/historical-paths.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const sha256 = value => createHash("sha256").update(value).digest("hex");

// Clone checked source evidence; no test mutates the saved report or artifacts.
async function activeFixture(branchId = "A") {
  const report = relocateHistoricalReportForTest(JSON.parse(await readFile(path.join(root,
    "reports/2026-10-05-extraction-part-4/baseline-run/run.json"), "utf8")));
  const temp = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-worker-remember-test-"));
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
    workerStatus: "RUNNING", workerSummary: null, workerAttempts: [], finishedAt: null,
    memoryRecalls: [], memoryRemembers: [], privateMemoryIds: [],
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

const returnedRecords = result => result.content.filter(item => item.type === "text")
  .flatMap(item => item.text.split(/\r?\n/).filter(line => line.startsWith("{")).map(JSON.parse));

test("an active worker recalls an authored note by its tag when the body has no matching token", async () => {
  const f = await activeFixture();
  try {
    const content = "Use a strict comparator for boundary values.";
    const tags = ["Tagonlyprobe"];
    const remembered = await f.module.createWorkerMemoryRememberTool(f).execute("remember-tagged", { content, tags }, new AbortController().signal);
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("recall-tagged", { query: "Tagonlyprobe" }, new AbortController().signal);
    assert.deepEqual(returnedRecords(recalled), [{ memory_id: remembered.details.memoryId,
      type: "info", scope: "worker", trust: "unverified", content }]);
    const note = f.report.memoryRecords.find(record => record.id === remembered.details.memoryId);
    assert.deepEqual(note.tags, ["Tagonlyprobe"]);
    assert.equal(note.trust, "unverified");
  } finally { await f.dispose(); }
});

const runNode = promisify(execFile);

test("a tagged same-revision note can be forgotten and no longer contributes to recall or the scoreboard", async () => {
  const f = await activeFixture();
  try {
    const remembered = await f.module.createWorkerMemoryRememberTool(f).execute("remember-tagged-retirement",
      { content: "This reference is obsolete.", tags: ["Taggedretirement"] }, new AbortController().signal);
    const note = f.report.memoryRecords.find(record => record.id === remembered.details.memoryId);
    const before = await scoreboard(f);
    const original = structuredClone(note);
    await f.module.createWorkerMemoryForgetTool(f).execute("forget-tagged-retirement",
      { memoryId: note.id }, new AbortController().signal);
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("recall-tagged-retirement",
      { query: "Taggedretirement" }, new AbortController().signal);
    assert.deepEqual(returnedRecords(recalled), []);
    assert.equal(f.revision.memoryRecalls.at(-1).omitted.find(item => item.id === note.id)?.reason, "forgotten");
    assert.equal(await scoreboard(f), before - 1);
    assert.deepEqual(note, original);
  } finally { await f.dispose(); }
});

test("tag authoring preserves literal values and copies them before asynchronous authorization", async () => {
  const f = await activeFixture();
  try {
    const tags = ["First", " SECOND ", "Case", "case", "🧠".repeat(16),
      ...Array.from({ length: 11 }, (_, i) => "slot" + i)];
    assert.equal(tags.length, 16);
    assert.equal(Buffer.byteLength(tags[4], "utf8"), 64);
    const expected = [...tags];
    const pending = f.module.createWorkerMemoryRememberTool(f).execute("remember-literal-tags",
      { content: "Literal label reference.", tags }, new AbortController().signal);
    tags[0] = "Changed after invocation";
    tags.push("extra after invocation");
    const result = await pending;
    const note = f.report.memoryRecords.find(record => record.id === result.details.memoryId);
    assert.deepEqual(note.tags, expected);
    assert.ok(Object.isFrozen(note.tags));
    assert.ok(!Object.isFrozen(tags));
    assert.equal(note.recordSha256, f.module.memoryRecordHash(note));
    assert.equal(f.revision.memoryRemembers[0].sourceRecordSha256, note.recordSha256);
    assert.deepEqual(f.events.find(event => event.type === "memory_created" && event.record.id === note.id).record.tags, expected);
  } finally { await f.dispose(); }
});

test("tag-only matches use the original weight, normalized token sets, and lexical ID ties", async () => {
  const f = await activeFixture();
  try {
    const tool = f.module.createWorkerMemoryRememberTool(f);
    const author = async (id, content, tags) => (await tool.execute(id, { content, tags }, new AbortController().signal)).details.memoryId;
    const single = await author("one-label", "Unrelated reference.", ["Needle", "NEEDLE", " ＮＥＥＤＬＥ "]);
    const body = await author("body-match", "Needle available.", []);
    const tied = await author("tied-label", "Another unrelated reference.", ["needle"]);
    const double = await author("two-labels", "Other unrelated reference.", ["Needle", "Widget"]);
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("rank-tags",
      { query: "Needle Widget" }, new AbortController().signal);
    assert.deepEqual(returnedRecords(recalled).map(record => record.memory_id), [double, single, tied, body]);
    // Two tag matches score6; repeated normalized tokens score3; a lone body token scores1.
    const one = await f.module.createWorkerMemoryRecallTool(f).execute("rank-tags-limit",
      { query: "Needle Widget", limit: 1 }, new AbortController().signal);
    assert.deepEqual(returnedRecords(one).map(record => record.memory_id), [double]);
    assert.deepEqual(f.revision.memoryRecalls.at(-1).omittedByLimit, [single, tied, body]);
  } finally { await f.dispose(); }
});

test("rehashing a tag mutation without a new authoring receipt cannot authorize recall, forgetting, or scoreboard counts", async () => {
  const f = await activeFixture();
  try {
    const remembered = await f.module.createWorkerMemoryRememberTool(f).execute("remember-tag-integrity",
      { content: "Source-linked private reference.", tags: ["Originaltag"] }, new AbortController().signal);
    const index = f.report.memoryRecords.findIndex(record => record.id === remembered.details.memoryId);
    const originalReceipt = structuredClone(f.revision.memoryRemembers[0]);
    const forged = structuredClone(f.report.memoryRecords[index]);
    forged.tags = ["Forgedtag"];
    forged.recordSha256 = f.module.memoryRecordHash(forged);
    f.report.memoryRecords[index] = forged;
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("recall-forged-tag",
      { query: "Forgedtag" }, new AbortController().signal);
    assert.deepEqual(returnedRecords(recalled), []);
    assert.equal(f.revision.memoryRecalls.at(-1).omitted.find(item => item.id === forged.id)?.reason, "note_authoring_mismatch");
    await assert.rejects(f.module.createWorkerMemoryForgetTool(f).execute("forget-forged-tag",
      { memoryId: forged.id }, new AbortController().signal), /note_authoring_mismatch/);
    await assert.rejects(scoreboard(f), /Invalid scoreboard report|authoring/i);
    assert.deepEqual(f.revision.memoryRemembers[0], originalReceipt);
  } finally { await f.dispose(); }
});

async function scoreboard(f) {
  const reportPath = path.join(f.temp, "run.json");
  await writeFile(reportPath, JSON.stringify(f.report));
  const { stdout } = await runNode(process.execPath, [path.join(root, "pi_swarm.mjs"), "--scoreboard", reportPath]);
  const treeOutput = stdout.slice(stdout.indexOf(f.tree.id + " ")).split(/\nT\d /, 1)[0];
  const branchRow = treeOutput.split("\n").find(line => new RegExp("^" + f.branch.id + "\\s+").test(line));
  assert.ok(branchRow, "the public scoreboard shows the invoking branch");
  return Number(branchRow.trim().split(/\s+/)[5]);
}

test("an active worker remembers private reference text and recalls it immediately in the same revision", async () => {
  const f = await activeFixture();
  try {
    const content = "Rememberprobe: strict threshold excludes equality.";
    assert.equal(typeof f.module.createWorkerMemoryRememberTool, "function", "memory_remember needs a native public controller factory");
    const remembered = await f.module.createWorkerMemoryRememberTool(f).execute("remember-current",
      { content }, new AbortController().signal);
    const memoryId = f.report.runId + "/" + f.revision.uid + "/remember/1";
    assert.equal(remembered.details?.memoryId, memoryId, "the native result binds the note to this run and active revision");
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("recall-current",
      { query: "Rememberprobe" }, new AbortController().signal);
    assert.deepEqual(returnedRecords(recalled).find(record => record.memory_id === memoryId),
      { memory_id: memoryId, type: "info", scope: "worker", trust: "unverified", content },
      "same-revision native recall returns the deliberately remembered text as unverified private data");
  } finally { await f.dispose(); }
});

test("an active worker forgets its same-revision note and its private count drops while creation evidence remains intact", async () => {
  const f = await activeFixture();
  try {
    const content = "Retirementprobe: this draft reference is obsolete.";
    const remembered = await f.module.createWorkerMemoryRememberTool(f).execute("remember-to-retire",
      { content }, new AbortController().signal);
    const memoryId = remembered.details.memoryId;
    const source = f.report.memoryRecords.find(record => record.id === memoryId);
    const sourceBefore = structuredClone(source);
    const authoringBefore = structuredClone(f.revision.memoryRemembers);
    const creationBefore = structuredClone(f.events.find(event => event.type === "memory_created" && event.record.id === memoryId));
    assert.ok(source && creationBefore, "positive control has committed creation evidence");
    const before = await scoreboard(f);
    await f.module.createWorkerMemoryForgetTool(f).execute("forget-current-note",
      { memoryId, reason: "Draft reference is obsolete." }, new AbortController().signal);
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("recall-retired-note",
      { query: "Retirementprobe" }, new AbortController().signal);
    assert.ok(!returnedRecords(recalled).some(record => record.memory_id === memoryId));
    const receipt = f.revision.memoryRecalls.find(item => item.recallId === recalled.details.recallId);
    assert.equal(receipt.omitted.find(item => item.id === memoryId)?.reason, "forgotten");
    assert.equal(await scoreboard(f), before - 1, "retirement changes the effective active private count");
    assert.deepEqual(source, sourceBefore, "forgetting retains immutable source bytes and hashes");
    assert.deepEqual(f.revision.memoryRemembers, authoringBefore, "forgetting retains the committed authoring receipt");
    assert.deepEqual(f.events.find(event => event.type === "memory_created" && event.record.id === memoryId), creationBefore,
      "forgetting retains the original creation event");
  } finally { await f.dispose(); }
});

test("the CLI exposes remember only to workers and persists authored notes while promoting the exact automatic summary", async () => {
  const outRoot = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-remember-cli-test-"));
  const out = path.join(outRoot, "run");
  try {
    const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock", SWARM_TEST_MODE: "verifier-feedback",
      SWARM_TEST_MEMORY_REMEMBER: "1", SWARM_TEST_RECORD_PROMPTS: "1", SWARM_TEST_OUTPUT_DIR: out,
      PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/pi-sdk.mjs"),
      PI_SWARM_CHECK: path.join(root, "tests/fixtures/check.json"),
      PI_SWARM_MAX_TREES: "1", PI_SWARM_MAX_EXPANSIONS: "2", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1" };
    delete env.PI_SWARM_MAX_ROUNDS;
    const child = spawn(process.execPath, [path.join(root, "pi_swarm.mjs"),
      path.join(root, "tests/fixtures/workspace"), out, "Implement task.md."], { env });
    let output = "";
    child.stdout.on("data", chunk => output += chunk);
    child.stderr.on("data", chunk => output += chunk);
    const code = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    assert.equal(code, 0, output);
    const report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8"));
    const jsonl = async name => (await readFile(path.join(out, name), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const [calls, events] = await Promise.all([jsonl("sdk-calls.jsonl"), jsonl("events.jsonl")]);
    const tagGuidance = "Choose short memory tags without leading or trailing spaces, e.g. BoundaryLabel.";
    const literalPriority = "If the task explicitly requires an exact tag, preserve that literal value.";
    assert.deepEqual([...new Set(calls.filter(call => call.role === "worker")
      .map(call => call.prompt.match(/BRANCH ID: ([A-D])/)[1]))].sort(), ["A", "B", "C", "D"]);
    for (const call of calls) {
      if (call.role === "worker") {
        assert.ok(call.tools.includes("memory_remember"), "worker native tool allowlist includes memory_remember");
        assert.deepEqual(call.customTools, ["memory_recall", "memory_forget", "memory_remember"]);
        assert.deepEqual(call.fileTools, ["read", "write", "edit"], "worker file tools are replaced by branch-scoped definitions");
        assert.ok(call.prompt.includes("memory_remember"), "worker instructions describe the optional native authoring tool");
        assert.ok(call.prompt.includes(tagGuidance), "every worker receives ordinary-tag guidance");
        assert.ok(call.prompt.includes(literalPriority), "explicit task-required tag literals retain priority");
      } else {
        assert.ok(!call.tools.includes("memory_remember"), call.role + " cannot author private worker notes");
        assert.deepEqual(call.customTools, [], call.role + " receives no private memory tool definitions");
        assert.deepEqual(call.fileTools, call.role === "planner" ? ["read", "grep", "find", "ls"] : [],
          call.role + " receives only its role's scoped file tools");
        assert.ok(!call.prompt.includes(tagGuidance), call.role + " does not receive worker-only tag guidance");
      }
    }
    const results = await jsonl("memory-remember-results.jsonl");
    assert.deepEqual(results.map(result => result.phase), ["remember", "immediate", "forget", "retired", "retained"],
      "the continuing worker actually invokes native remember, immediate recall, forget and omission, then retains a second note");
    const [remembered, immediate, forgotten, retired, retained] = results;
    const branch = report.trees[0].branches.find(item => item.id === "A");
    const revision = branch.revisions.find(item => item.id === "A2");
    const noteId = remembered.details.memoryId;
    const retainedId = retained.details.memoryId;
    const parsed = result => result.text.split(/\r?\n/).filter(line => line.startsWith("{")).map(JSON.parse);
    assert.deepEqual(parsed(immediate).find(record => record.memory_id === noteId),
      { memory_id: noteId, type: "info", scope: "worker", trust: "unverified",
        content: "Clirememberprobe: strict threshold excludes equality." });
    assert.ok(!parsed(retired).some(record => record.memory_id === noteId));
    assert.equal(revision.memoryRecalls.find(receipt => receipt.recallId === retired.details.recallId)
      .omitted.find(item => item.id === noteId)?.reason, "forgotten");
    assert.ok(report.memoryForgets.some(action => action.forgetId === forgotten.details.forgetId && action.memoryId === noteId));
    assert.equal(revision.memoryRemembers.length, 2);
    for (const memoryId of [noteId, retainedId]) {
      const note = report.memoryRecords.find(record => record.id === memoryId);
      assert.equal(note.origin, "worker_remember");
      assert.equal(note.trust, "unverified");
      assert.equal(note.provenance.artifactSha256, null, "completion cannot retroactively assign checked artifact authority");
      assert.equal(note.provenance.checkEvidenceSha256, null);
      assert.ok(revision.privateMemoryIds.includes(memoryId), "automatic completion retains authored private IDs");
      assert.deepEqual(events.find(event => event.type === "memory_created" && event.record.id === memoryId)?.record, note);
      assert.ok(events.some(event => event.type === "memory_remember" && event.memoryId === memoryId));
    }
    assert.equal(branch.status, "SOLVED");
    assert.equal(report.champion.revisionId, "A2");
    const promoted = report.memoryRecords.find(record => record.scope.kind === "global" && record.provenance.revisionUid === revision.uid);
    assert.ok(promoted, "an authored info record inserted first cannot prevent valid terminal promotion");
    assert.equal(promoted.provenance.sourceMemoryId, report.runId + "/" + revision.uid + "/info",
      "promotion binds the exact completed automatic summary");
    assert.ok(![noteId, retainedId].includes(promoted.provenance.sourceMemoryId));
    const { stdout } = await runNode(process.execPath, [path.join(root, "pi_swarm.mjs"), "--scoreboard", out]);
    const row = stdout.split("\n").find(line => /^A\s+/.test(line));
    assert.ok(row);
    assert.equal(Number(row.trim().split(/\s+/)[5]), 5,
      "two automatic records per revision plus one retained authored note are effectively active");
  } finally { await rm(outRoot, { recursive: true, force: true }); }
});

test("public promotion skips a failed branch with no completed revision", async () => {
  const f = await activeFixture();
  try {
    f.branch.revisions = [];
    f.branch.status = "FAILED";
    f.branch.terminalRevisionId = null;
    f.branch.finishedAt = new Date().toISOString();
    f.tree.status = "FAILED";
    f.tree.finishedAt = new Date().toISOString();
    f.tree.memoryPromotions = [];
    await f.module.promoteTreeMemory(f.tree, f.report, f.report.taskSha256, f.log);
    const result = f.tree.memoryPromotions.find(item => item.branchId === f.branch.id);
    assert.equal(result?.decision, "SKIPPED");
    assert.equal(result.revisionId, null);
    assert.equal(result.sourceMemoryId, null);
    assert.ok(result.reason, "no completed revision cannot provide verified promotion evidence");
  } finally { await f.dispose(); }
});

test("the public scoreboard rejects an authored private note after its authoring receipt is removed", async () => {
  const f = await activeFixture();
  try {
    const before = await scoreboard(f);
    await f.module.createWorkerMemoryRememberTool(f).execute("remember-scoreboard-proof",
      { content: "Scoreboardprobe: reference text requires controller authoring evidence." }, new AbortController().signal);
    assert.equal(await scoreboard(f), before + 1, "the intact committed authoring proof authorizes an active private count");
    f.revision.memoryRemembers = [];
    await assert.rejects(scoreboard(f), /Invalid scoreboard report|Invalid memory remember|authoring/i,
      "a raw private record without its committed authoring receipt cannot inflate active counts");
  } finally { await f.dispose(); }
});

for (const [name, mutate] of [
  ["missing schema", f => { delete f.report.memoryRememberSchemaVersion; }],
  ["unsupported schema", f => { f.report.memoryRememberSchemaVersion = 2; }],
  ["malformed revision ledger", f => { f.revision.memoryRemembers = {}; }],
  ["orphan receipt", f => { f.report.memoryRecords = f.report.memoryRecords.filter(record => record.origin !== "worker_remember"); }],
  ["rehash of foreign receipt authority", f => {
    const receipt = structuredClone(f.revision.memoryRemembers[0]);
    receipt.workerId = "foreign-worker";
    receipt.recordSha256 = f.module.memoryRecordHash(receipt);
    f.revision.memoryRemembers = [receipt];
  }],
]) {
  test("the public scoreboard rejects " + name + " in authored-note evidence", async () => {
    const f = await activeFixture();
    try {
      await f.module.createWorkerMemoryRememberTool(f).execute("remember-ledger-control",
        { content: "Ledgerprobe: unverified private reference." }, new AbortController().signal);
      mutate(f);
      await assert.rejects(scoreboard(f), /Invalid scoreboard report|Invalid memory remember|authoring/i);
    } finally { await f.dispose(); }
  });
}

test("the public scoreboard still reads old scoped reports with no authoring schema", async () => {
  const f = await activeFixture();
  try {
    assert.equal(f.report.memoryRememberSchemaVersion, undefined);
    assert.equal(await scoreboard(f), 4);
  } finally { await f.dispose(); }
});

test("native authoring persists distinct own unverified notes and matching committed creation evidence", async () => {
  const f = await activeFixture();
  try {
    const originalRecords = structuredClone(f.report.memoryRecords);
    const tool = f.module.createWorkerMemoryRememberTool(f);
    for (const [index, content] of ["Originprobe: first reference.", "Originprobe: second reference."].entries()) {
      const result = await tool.execute("origin-call-" + index, { content }, new AbortController().signal);
      const memoryId = f.report.runId + "/" + f.revision.uid + "/remember/" + (index + 1);
      assert.equal(result.details.memoryId, memoryId);
      const note = f.report.memoryRecords.find(record => record.id === memoryId);
      const receipt = f.revision.memoryRemembers[index];
      assert.deepEqual(note.scope, { kind: "worker", workerId: f.branch.workerId });
      assert.equal(note.origin, "worker_remember");
      assert.equal(note.type, "info");
      assert.equal(note.createdByWorkerId, f.branch.workerId);
      assert.equal(note.sourceTaskId, f.report.taskSha256);
      assert.equal(note.trust, "unverified");
      assert.equal(note.lifecycle, "active");
      assert.deepEqual(note.tags, []);
      assert.equal(note.content, content);
      assert.equal(note.contentSha256, sha256(content));
      const { recordSha256: noteHash, ...notePayload } = note;
      assert.equal(noteHash, sha256(JSON.stringify(notePayload)));
      assert.equal(receipt.sourceRecordSha256, noteHash);
      const { recordSha256: receiptHash, ...receiptPayload } = receipt;
      assert.equal(receiptHash, sha256(JSON.stringify(receiptPayload)));
      assert.equal(receipt.outcome, "COMMITTED");
      assert.equal(receipt.toolCallId, "origin-call-" + index);
      assert.equal(receipt.memoryId, memoryId);
      for (const [key, expected] of Object.entries({ runId: f.report.runId, taskSha256: f.report.taskSha256,
        treeId: f.tree.id, branchId: f.branch.id, workerId: f.branch.workerId,
        revisionId: f.revision.id, revisionUid: f.revision.uid })) assert.equal(receipt[key], expected);
      assert.equal(note.createdAt, receipt.createdAt);
      assert.equal(note.updatedAt, receipt.createdAt);
      assert.equal(note.provenance.artifactSha256, null);
      assert.equal(note.provenance.checkEvidenceSha256, null);
      assert.equal(note.provenance.parentArtifactSha256, f.revision.parentArtifactSha256);
      assert.deepEqual(f.events.find(event => event.type === "memory_created" && event.record.id === memoryId)?.record, note);
      const event = f.events.find(event => event.type === "memory_remember" && event.memoryId === memoryId);
      assert.ok(event);
      const { label, type, ...eventReceipt } = event;
      assert.deepEqual(eventReceipt, receipt);
      assert.ok(f.saves() > index, "authoring evidence persists before each successful native result");
    }
    assert.deepEqual(f.report.memoryRecords.slice(0, originalRecords.length), originalRecords);
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("origin-recall",
      { query: "Originprobe" }, new AbortController().signal);
    assert.equal(returnedRecords(recalled).length, 2);
  } finally { await f.dispose(); }
});

for (const [name, params] of [
  ["missing parameters", undefined], ["null parameters", null], ["array parameters", []],
  ["missing content", {}], ["empty content", { content: "" }], ["whitespace content", { content: " \n " }],
  ["nonstring content", { content: 12 }], ["authority injection", { content: "note", workerId: "foreign-worker" }],
  ["nonarray tags", { content: "note", tags: "tag" }],
  ["sparse tags", { content: "note", tags: Array(1) }],
  ["explicit undefined tags", { content: "note", tags: undefined }],
  ["null tags", { content: "note", tags: null }],
  ["nonstring tag", { content: "note", tags: ["valid", 1] }],
  ["empty tag", { content: "note", tags: [""] }],
  ["blank tag", { content: "note", tags: [" \n\t "] }],
  ["exact duplicate tags", { content: "note", tags: ["same", "same"] }],
  ["too many tags", { content: "note", tags: Array.from({ length: 17 }, (_, i) => "tag" + i) }],
  ["tag above the ASCII byte bound", { content: "note", tags: ["x".repeat(65)] }],
  ["tag above the multibyte bound", { content: "note", tags: ["🧠".repeat(17)] }],
  ["content above the UTF-8 bound", { content: "🧠".repeat(1001) }],
]) {
  test("native authoring rejects " + name + " without any creation side effect", async () => {
    const f = await activeFixture();
    try {
      const recordsBefore = structuredClone(f.report.memoryRecords);
      await assert.rejects(f.module.createWorkerMemoryRememberTool(f).execute("invalid-remember", params, new AbortController().signal));
      assert.deepEqual(f.report.memoryRecords, recordsBefore);
      assert.deepEqual(f.revision.memoryRemembers, []);
      assert.deepEqual(f.revision.privateMemoryIds, []);
      assert.deepEqual(f.events, []);
      assert.equal(f.saves(), 0);
    } finally { await f.dispose(); }
  });
}

test("changed trusted-check files reject native authoring before commit", async () => {
  const f = await activeFixture();
  try {
    const recordsBefore = structuredClone(f.report.memoryRecords);
    const file = path.join(f.report.check.files, "check.py");
    await writeFile(file, (await readFile(file, "utf8")) + "\n# controlled copied-check mutation\n");
    await assert.rejects(f.module.createWorkerMemoryRememberTool(f).execute("changed-check",
      { content: "Checkprobe: reference." }, new AbortController().signal), /Trusted checks changed/i);
    assert.deepEqual(f.report.memoryRecords, recordsBefore);
    assert.deepEqual(f.revision.memoryRemembers, []);
    assert.deepEqual(f.events, []);
    assert.equal(f.saves(), 0);
  } finally { await f.dispose(); }
});

test("a first-revision worker remembers, recalls and forgets its note against the seed parent", async () => {
  const f = await activeFixture();
  try {
    const workspace = path.join(f.temp, "first-revision");
    await cp(path.join(root, "tests/fixtures/workspace"), workspace, { recursive: true });
    Object.assign(f.revision, { id: "A1", uid: "T1/A1", revisionIndex: 1, workspace,
      parentRevisionId: f.branch.seed.id, parentRevisionUid: f.branch.seed.uid,
      parentArtifactSha256: f.branch.seed.artifactSha256 });
    f.branch.revisions = [f.revision];
    f.report.memoryRecords = f.report.memoryRecords.filter(record => record.provenance.branchId !== f.branch.id);
    const result = await f.module.createWorkerMemoryRememberTool(f).execute("seed-note",
      { content: "Seedprobe: first revision reference." }, new AbortController().signal);
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("seed-recall",
      { query: "Seedprobe" }, new AbortController().signal);
    assert.ok(returnedRecords(recalled).some(record => record.memory_id === result.details.memoryId));
    await f.module.createWorkerMemoryForgetTool(f).execute("seed-forget", { memoryId: result.details.memoryId }, new AbortController().signal);
    assert.equal(await scoreboard(f), 0, "a seed-parent forget action is accepted by the public lifecycle reader");
    const after = await f.module.createWorkerMemoryRecallTool(f).execute("seed-after", { query: "Seedprobe" }, new AbortController().signal);
    assert.ok(!returnedRecords(after).some(record => record.memory_id === result.details.memoryId));
    await assert.rejects(f.module.createWorkerMemoryForgetTool(f).execute("seed-duplicate-forget",
      { memoryId: result.details.memoryId }, new AbortController().signal), /already forgotten/i);
  } finally { await f.dispose(); }
});

for (const tags of [[], ["Priorlabel"]]) {
test("an authored " + (tags.length ? "tagged" : "untagged") + " note remains unverified and can be recalled and forgotten by the next own revision", async () => {
  const f = await activeFixture();
  try {
    const next = f.revision, source = f.parent, completedSource = structuredClone(source);
    f.branch.revisions.pop();
    source.workerStatus = "RUNNING";
    source.finishedAt = null;
    f.revision = source;
    const result = await f.module.createWorkerMemoryRememberTool(f).execute("before-completion",
      { content: "Priorprobe: retained reference remains unverified.", tags }, new AbortController().signal);
    const note = f.report.memoryRecords.find(record => record.id === result.details.memoryId);
    const noteBefore = structuredClone(note);
    Object.assign(source, completedSource);
    f.branch.revisions.push(next);
    f.revision = next;
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("next-own-recall",
      { query: tags[0] || "Priorprobe" }, new AbortController().signal);
    assert.ok(returnedRecords(recalled).some(record => record.memory_id === note.id && record.trust === "unverified"));
    assert.deepEqual(note, noteBefore, "completion never fills a note's null final artifact/check authority");
    source.finishedAt = null;
    const unfinished = await f.module.createWorkerMemoryRecallTool(f).execute("unfinished-prior",
      { query: tags[0] || "Priorprobe" }, new AbortController().signal);
    assert.ok(!returnedRecords(unfinished).some(record => record.memory_id === note.id));
    assert.equal(f.revision.memoryRecalls.find(receipt => receipt.recallId === unfinished.details.recallId)
      .omitted.find(item => item.id === note.id)?.reason, "source_revision_not_completed");
    source.finishedAt = completedSource.finishedAt;
    await f.module.createWorkerMemoryForgetTool(f).execute("next-own-forget", { memoryId: note.id }, new AbortController().signal);
    assert.deepEqual(note, noteBefore);
  } finally { await f.dispose(); }
});
}

const noteMutations = {
  "changed tags with unchanged authoring receipt": (f, note) => { note.tags = ["Authorityprobe"]; },
  "content bytes": (f, note) => { note.content = "Forged content"; },
  "rehash of changed content": (f, note) => { note.content = "Forged content"; note.contentSha256 = sha256(note.content); },
  "foreign run": (f, note) => { note.provenance.runId = "foreign-run"; },
  "foreign task": (f, note) => { note.sourceTaskId = "f".repeat(64); },
  "foreign tree": (f, note) => { note.provenance.treeId = "T2"; },
  "foreign branch": (f, note) => { note.provenance.branchId = "B"; },
  "foreign worker": (f, note) => { note.scope.workerId = "foreign-worker"; },
  "foreign author": (f, note) => { note.createdByWorkerId = "foreign-worker"; },
  "verified trust": (f, note) => { note.trust = "verified"; },
  "completed-summary namespace": (f, note) => { note.id = f.report.runId + "/" + f.revision.uid + "/info"; },
  "future source": (f, note) => { note.provenance.revisionId = "A4"; note.provenance.revisionUid = "T1/A4"; },
  "false final-artifact authority": (f, note) => { note.provenance.artifactSha256 = "f".repeat(64); },
  "changed authoring receipt": (f, note) => { f.revision.memoryRemembers[0].sourceRecordSha256 = "f".repeat(64); },
};

for (const [name, mutate] of Object.entries(noteMutations)) {
  test("native recall excludes and forgetting rejects an authored note with " + name, async () => {
    const f = await activeFixture();
    try {
      const result = await f.module.createWorkerMemoryRememberTool(f).execute("authority-note",
        { content: "Authorityprobe: own unverified reference." }, new AbortController().signal);
      const index = f.report.memoryRecords.findIndex(record => record.id === result.details.memoryId);
      const note = structuredClone(f.report.memoryRecords[index]);
      f.revision.memoryRemembers = structuredClone(f.revision.memoryRemembers);
      mutate(f, note);
      if (name !== "content bytes") note.recordSha256 = f.module.memoryRecordHash(note);
      f.report.memoryRecords[index] = note;
      const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("authority-recall",
        { query: "Authorityprobe" }, new AbortController().signal);
      assert.ok(!returnedRecords(recalled).some(record => record.memory_id === note.id));
      assert.ok(f.revision.memoryRecalls.find(receipt => receipt.recallId === recalled.details.recallId)
        .omitted.some(item => item.id === note.id && typeof item.reason === "string"));
      await assert.rejects(f.module.createWorkerMemoryForgetTool(f).execute("authority-forget", { memoryId: note.id }, new AbortController().signal));
      assert.equal(f.report.memoryForgets?.length || 0, 0);
    } finally { await f.dispose(); }
  });
}

for (const [name, mutate] of [
  ["completed revision", f => { f.revision.workerStatus = "SUCCEEDED"; }],
  ["finished branch", f => { f.branch.status = "SOLVED"; }],
  ["changed bound run", f => { f.report.runId = "foreign-run"; }],
  ["changed parent", f => { f.revision.parentRevisionUid = "T1/B2"; }],
]) {
  test("a " + name + " cannot commit native authoring", async () => {
    const f = await activeFixture();
    try {
      const tool = f.module.createWorkerMemoryRememberTool(f);
      const recordsBefore = structuredClone(f.report.memoryRecords);
      mutate(f);
      await assert.rejects(tool.execute("stale-authoring", { content: "Staleprobe: reference." }, new AbortController().signal), /no longer active/i);
      assert.deepEqual(f.report.memoryRecords, recordsBefore);
      assert.deepEqual(f.revision.memoryRemembers, []);
      assert.deepEqual(f.events, []);
      assert.equal(f.saves(), 0);
    } finally { await f.dispose(); }
  });
}

for (const [name, interrupt] of [
  ["pre-aborted", (f, controller) => controller.abort()],
  ["cancelled during trusted-check authorization", (f, controller) => queueMicrotask(() => controller.abort())],
  ["stale during trusted-check authorization", f => queueMicrotask(() => { f.revision.workerStatus = "SUCCEEDED"; })],
]) {
  test("authoring " + name + " has no creation or audit side effect", async () => {
    const f = await activeFixture();
    try {
      const recordsBefore = structuredClone(f.report.memoryRecords);
      const controller = new AbortController();
      interrupt(f, controller);
      await assert.rejects(f.module.createWorkerMemoryRememberTool(f).execute("interrupted-authoring",
        { content: "Interruptprobe: reference." }, controller.signal));
      assert.deepEqual(f.report.memoryRecords, recordsBefore);
      assert.deepEqual(f.revision.memoryRemembers, []);
      assert.deepEqual(f.events, []);
      assert.equal(f.saves(), 0);
    } finally { await f.dispose(); }
  });
}

for (const [name, makeLog] of [
  ["persistence failure", f => ({ ...f.log, save: async () => { throw new Error("controlled remember persistence failure"); } })],
  ["postcommit cancellation", (f, controller) => ({ ...f.log, event: async (label, event) => {
    await f.log.event(label, event);
    if (event.type === "memory_created") controller.abort();
  } })],
]) {
  test("authoring " + name + " suppresses success while retaining committed creation evidence", async () => {
    const f = await activeFixture();
    try {
      const controller = new AbortController();
      const log = makeLog(f, controller);
      await assert.rejects(f.module.createWorkerMemoryRememberTool({ ...f, log }).execute("committed-but-not-returned",
        { content: "Committedprobe: reference." }, controller.signal));
      assert.equal(f.revision.memoryRemembers.length, 1);
      const receipt = f.revision.memoryRemembers[0];
      const note = f.report.memoryRecords.find(record => record.id === receipt.memoryId);
      assert.ok(note);
      assert.equal(receipt.outcome, "COMMITTED");
      assert.equal(receipt.sourceRecordSha256, note.recordSha256);
      assert.deepEqual(f.events.find(event => event.type === "memory_created" && event.record.id === note.id)?.record, note);
      assert.ok(f.events.some(event => event.type === "memory_remember" && event.memoryId === note.id));
    } finally { await f.dispose(); }
  });
}

test("parallel distinct authoring calls allocate two unique notes and receipts", async () => {
  const f = await activeFixture();
  try {
    const tool = f.module.createWorkerMemoryRememberTool(f);
    const results = await Promise.all([tool.execute("parallel-note-one", { content: "Parallelprobe: first." }, new AbortController().signal),
      tool.execute("parallel-note-two", { content: "Parallelprobe: second." }, new AbortController().signal)]);
    assert.equal(new Set(results.map(result => result.details.memoryId)).size, 2);
    assert.equal(f.revision.memoryRemembers.length, 2);
    assert.equal(f.events.filter(event => event.type === "memory_created").length, 2);
    assert.equal(f.events.filter(event => event.type === "memory_remember").length, 2);
  } finally { await f.dispose(); }
});

test("parallel duplicate tool calls commit one note and reject the replay", async () => {
  const f = await activeFixture();
  try {
    const tool = f.module.createWorkerMemoryRememberTool(f);
    const results = await Promise.allSettled([tool.execute("duplicate-native-call", { content: "Duplicateprobe: first." }, new AbortController().signal),
      tool.execute("duplicate-native-call", { content: "Duplicateprobe: second." }, new AbortController().signal)]);
    assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(results.filter(result => result.status === "rejected").length, 1);
    assert.match(results.find(result => result.status === "rejected").reason.message, /already committed/i);
    assert.equal(f.revision.memoryRemembers.length, 1);
    assert.equal(f.events.filter(event => event.type === "memory_created").length, 1);
    assert.equal(f.events.filter(event => event.type === "memory_remember").length, 1);
    await assert.rejects(tool.execute("duplicate-native-call", { content: "replay" }, new AbortController().signal), /already committed/i);
  } finally { await f.dispose(); }
});

for (const toolCallId of [undefined, "", "  "]) {
  test("native authoring rejects an invalid tool call ID " + JSON.stringify(toolCallId), async () => {
    const f = await activeFixture();
    try {
      const recordsBefore = structuredClone(f.report.memoryRecords);
      await assert.rejects(f.module.createWorkerMemoryRememberTool(f).execute(toolCallId,
        { content: "Callidprobe: reference." }, new AbortController().signal), /tool call ID/i);
      assert.deepEqual(f.report.memoryRecords, recordsBefore);
      assert.deepEqual(f.revision.memoryRemembers, []);
      assert.deepEqual(f.events, []);
    } finally { await f.dispose(); }
  });
}

test("a note at the 4000 UTF-8 byte boundary is stored exactly and omitted when the recall wrapper exceeds its budget", async () => {
  const f = await activeFixture();
  try {
    const content = "🧠".repeat(1000);
    assert.equal(Buffer.byteLength(content, "utf8"), 4000);
    const result = await f.module.createWorkerMemoryRememberTool(f).execute("exact-byte-boundary", { content }, new AbortController().signal);
    const note = f.report.memoryRecords.find(record => record.id === result.details.memoryId);
    assert.equal(note.content, content, "valid storage content is not truncated to fit recall context");
    assert.equal(note.contentSha256, sha256(content));
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("boundary-recall", { query: "🧠" }, new AbortController().signal);
    assert.ok(!returnedRecords(recalled).some(record => record.memory_id === note.id));
    const receipt = f.revision.memoryRecalls.find(item => item.recallId === recalled.details.recallId);
    assert.equal(receipt.omitted.find(item => item.id === note.id)?.reason, "memory_byte_budget");
    assert.ok(Buffer.byteLength(recalled.content[0].text, "utf8") <= 4096);
  } finally { await f.dispose(); }
});

test("authoring hashes final redacted content and native recall preserves those stored bytes", async () => {
  const f = await activeFixture();
  const name = "SWARM_TEST_REMEMBER_SECRET", previous = process.env[name];
  try {
    const secret = "part-six-remember-synthetic-secret";
    process.env[name] = secret;
    const result = await f.module.createWorkerMemoryRememberTool(f).execute("redacted-note",
      { content: "Redactionprobe: " + secret }, new AbortController().signal);
    const note = f.report.memoryRecords.find(record => record.id === result.details.memoryId);
    assert.equal(note.content, "Redactionprobe: [REDACTED_SECRET]");
    assert.equal(note.contentSha256, sha256(note.content));
    const { recordSha256, ...payload } = note;
    assert.equal(recordSha256, sha256(JSON.stringify(payload)));
    assert.ok(!JSON.stringify(f.events).includes(secret));
    const before = structuredClone(note);
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("redacted-recall", { query: "Redactionprobe" }, new AbortController().signal);
    assert.equal(returnedRecords(recalled).find(record => record.memory_id === note.id)?.content, note.content);
    assert.deepEqual(note, before);
    assert.equal(f.revision.memoryRecalls.find(receipt => receipt.recallId === recalled.details.recallId).returnedTextSha256,
      sha256(recalled.content[0].text));
  } finally {
    if (previous === undefined) delete process.env[name]; else process.env[name] = previous;
    await f.dispose();
  }
});

test("redaction expansion above the content bound rejects instead of truncating a note", async () => {
  const f = await activeFixture();
  const name = "SWARM_TEST_REMEMBER_EXPANSION_SECRET", previous = process.env[name];
  try {
    process.env[name] = "abcDEFgh";
    const content = "abcDEFgh".repeat(500);
    assert.equal(Buffer.byteLength(content, "utf8"), 4000);
    const recordsBefore = structuredClone(f.report.memoryRecords);
    await assert.rejects(f.module.createWorkerMemoryRememberTool(f).execute("expanded-redaction", { content }, new AbortController().signal), /Redacted.*byte limit/i);
    assert.deepEqual(f.report.memoryRecords, recordsBefore);
    assert.deepEqual(f.revision.memoryRemembers, []);
    assert.deepEqual(f.events, []);
    assert.equal(f.saves(), 0);
  } finally {
    if (previous === undefined) delete process.env[name]; else process.env[name] = previous;
    await f.dispose();
  }
});

test("tag hashes and creation evidence bind the final redacted values", async () => {
  const f = await activeFixture();
  const name = "SWARM_TEST_REMEMBER_TAG_SECRET", previous = process.env[name];
  try {
    const secret = "part-seven-tag-synthetic-secret";
    process.env[name] = secret;
    const remembered = await f.module.createWorkerMemoryRememberTool(f).execute("remember-redacted-tags",
      { content: "Public reference.", tags: ["Publictag", secret] }, new AbortController().signal);
    const note = f.report.memoryRecords.find(record => record.id === remembered.details.memoryId);
    assert.deepEqual(note.tags, ["Publictag", "[REDACTED_SECRET]"]);
    const { recordSha256, ...payload } = note;
    assert.equal(recordSha256, sha256(JSON.stringify(payload)));
    assert.equal(f.revision.memoryRemembers[0].sourceRecordSha256, recordSha256);
    assert.ok(!JSON.stringify(f.events).includes(secret));
    assert.deepEqual(f.events.find(event => event.type === "memory_created" && event.record.id === note.id).record, note);
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("recall-redacted-tags",
      { query: "Publictag" }, new AbortController().signal);
    assert.deepEqual(returnedRecords(recalled), [{ memory_id: note.id, type: "info", scope: "worker", trust: "unverified", content: note.content }]);
  } finally {
    if (previous === undefined) delete process.env[name]; else process.env[name] = previous;
    await f.dispose();
  }
});

for (const mode of ["byte expansion", "duplicate collision"]) {
  test("redacted tag " + mode + " rejects before creation", async () => {
    const f = await activeFixture();
    const name = "SWARM_TEST_REMEMBER_TAG_BOUND_SECRET", previous = process.env[name];
    try {
      const secret = "abcDEFgh";
      process.env[name] = secret;
      const tags = mode === "byte expansion" ? [secret.repeat(8)] : [secret, "[REDACTED_SECRET]"];
      if (mode === "byte expansion") assert.equal(Buffer.byteLength(tags[0], "utf8"), 64);
      const recordsBefore = structuredClone(f.report.memoryRecords);
      await assert.rejects(f.module.createWorkerMemoryRememberTool(f).execute("remember-redacted-tag-rejection",
        { content: "Safe reference.", tags }, new AbortController().signal), /Redacted.*tags/);
      assert.deepEqual(f.report.memoryRecords, recordsBefore);
      assert.deepEqual(f.revision.memoryRemembers, []);
      assert.deepEqual(f.events, []);
      assert.equal(f.saves(), 0);
    } finally {
      if (previous === undefined) delete process.env[name]; else process.env[name] = previous;
      await f.dispose();
    }
  });
}

test("tag matches retain the eight-entry and 4096-byte rendered recall limits", async () => {
  const f = await activeFixture();
  try {
    const tool = f.module.createWorkerMemoryRememberTool(f);
    const ids = [];
    for (let i = 0; i < 9; i++) ids.push((await tool.execute("tag-limit-" + i,
      { content: "Small reference.", tags: ["Countlabel"] }, new AbortController().signal)).details.memoryId);
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("recall-tag-count",
      { query: "Countlabel", limit: 50 }, new AbortController().signal);
    assert.deepEqual(returnedRecords(recalled).map(record => record.memory_id), [...ids].sort().slice(0, 8));
    assert.deepEqual(f.revision.memoryRecalls.at(-1).omittedByLimit, [...ids].sort().slice(8));
    const huge = await tool.execute("tag-byte-limit",
      { content: "x".repeat(3900), tags: ["Bytelabel"] }, new AbortController().signal);
    const omitted = await f.module.createWorkerMemoryRecallTool(f).execute("recall-tag-bytes",
      { query: "Bytelabel" }, new AbortController().signal);
    assert.deepEqual(returnedRecords(omitted), []);
    assert.equal(f.revision.memoryRecalls.at(-1).omitted.find(item => item.id === huge.details.memoryId)?.reason, "memory_byte_budget");
    assert.ok(Buffer.byteLength(omitted.content[0].text, "utf8") <= 4096);
  } finally { await f.dispose(); }
});

test("changing current coding files does not confer artifact authority or prevent recall of an own authored note", async () => {
  const f = await activeFixture();
  try {
    const result = await f.module.createWorkerMemoryRememberTool(f).execute("mutable-workspace-note",
      { content: "Workspaceprobe: reference before the next file edit." }, new AbortController().signal);
    const note = f.report.memoryRecords.find(record => record.id === result.details.memoryId);
    const before = structuredClone(note);
    const file = path.join(f.revision.workspace, "solution.py");
    await writeFile(file, (await readFile(file, "utf8")) + "\n# controlled current-workspace edit\n");
    const recalled = await f.module.createWorkerMemoryRecallTool(f).execute("mutable-workspace-recall", { query: "Workspaceprobe" }, new AbortController().signal);
    assert.ok(returnedRecords(recalled).some(record => record.memory_id === note.id && record.trust === "unverified"));
    assert.deepEqual(note, before);
    assert.equal(note.provenance.artifactSha256, null);
    assert.equal(note.provenance.checkEvidenceSha256, null);
  } finally { await f.dispose(); }
});

test("native recall cannot deliver a same-revision note forgotten while its prepared receipt is persisted", async () => {
  const f = await activeFixture();
  let release;
  try {
    const result = await f.module.createWorkerMemoryRememberTool(f).execute("race-note",
      { content: "Raceprobe: reference to retire before delivery." }, new AbortController().signal);
    const blocked = new Promise(resolve => { release = resolve; });
    let preparedResolve;
    const prepared = new Promise(resolve => { preparedResolve = resolve; });
    const log = { ...f.log, event: async (label, event) => {
      await f.log.event(label, event);
      if (event.type === "memory_recall") { preparedResolve(); await blocked; }
    } };
    const pending = f.module.createWorkerMemoryRecallTool({ ...f, log }).execute("recall-note-race",
      { query: "Raceprobe" }, new AbortController().signal);
    pending.catch(() => {});
    await prepared;
    assert.ok(f.revision.memoryRecalls[0].suppliedIds.includes(result.details.memoryId), "the blocked callback prepared the intended note");
    await f.module.createWorkerMemoryForgetTool(f).execute("forget-note-race", { memoryId: result.details.memoryId }, new AbortController().signal);
    release();
    await assert.rejects(pending, /forgotten before delivery/i);
    assert.equal(f.revision.memoryRecalls[0].outcome, "PREPARED");
    assert.equal(f.report.memoryForgets.length, 1);
  } finally { release?.(); await f.dispose(); }
});

test("the public scoreboard rejects a reserved remembered-note ID after its origin and authoring evidence are stripped", async () => {
  const f = await activeFixture();
  try {
    const before = await scoreboard(f);
    const result = await f.module.createWorkerMemoryRememberTool(f).execute("stripped-origin-note",
      { content: "Strippedprobe: this remembered reference requires authoring evidence." }, new AbortController().signal);
    assert.equal(await scoreboard(f), before + 1, "the intact authored note is counted by the public reader");
    const index = f.report.memoryRecords.findIndex(record => record.id === result.details.memoryId);
    const note = structuredClone(f.report.memoryRecords[index]);
    delete note.origin;
    note.recordSha256 = f.module.memoryRecordHash(note);
    f.report.memoryRecords[index] = note;
    f.revision.memoryRemembers = [];
    delete f.report.memoryRememberSchemaVersion;
    await assert.rejects(scoreboard(f), /Invalid scoreboard report|Invalid memory remember|authoring/i,
      "a reserved remembered-note ID cannot become an ordinary scoped record by stripping its origin and proof");
  } finally { await f.dispose(); }
});

for (const [name, mutate] of [
  ["reserved ID despite changed origin and removed authoring provenance", (f, note) => {
    note.origin = "automatic_summary";
    delete note.provenance.rememberId;
    delete note.provenance.toolCallId;
  }],
  ["authoring provenance despite changed ID and removed origin", (f, note) => {
    note.id = f.report.runId + "/" + f.revision.uid + "/info";
    delete note.origin;
  }],
]) {
  test("the public scoreboard identifies an orphan authored note by " + name, async () => {
    const f = await activeFixture();
    try {
      const before = await scoreboard(f);
      const result = await f.module.createWorkerMemoryRememberTool(f).execute("orphan-discriminator-note",
        { content: "Discriminatorprobe: remembered reference requires authoring proof." }, new AbortController().signal);
      assert.equal(await scoreboard(f), before + 1);
      const index = f.report.memoryRecords.findIndex(record => record.id === result.details.memoryId);
      const note = structuredClone(f.report.memoryRecords[index]);
      mutate(f, note);
      note.recordSha256 = f.module.memoryRecordHash(note);
      f.report.memoryRecords[index] = note;
      f.revision.memoryRemembers = [];
      delete f.report.memoryRememberSchemaVersion;
      await assert.rejects(scoreboard(f), /Invalid scoreboard report|Invalid memory remember|authoring/i,
        "each surviving authoring discriminator independently requires a committed receipt");
    } finally { await f.dispose(); }
  });
}

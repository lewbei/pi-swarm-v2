import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { expectedAuthoredTags, expectedContent, expectedQuery,
  inspectWorkerOrdinaryTagsRun } from "./diagnostics/check-worker-ordinary-tags-run.mjs";
import { copyHistoricalRunForTest } from "./helpers/historical-paths.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const positiveDir = path.resolve(process.env.PI_SWARM_ORDINARY_TAGS_EVIDENCE_DIR
  || path.join(root, "reports/2026-10-05-extraction-part-9/live-2"));
const positiveSourceDir = path.resolve(process.env.PI_SWARM_ORDINARY_TAGS_SOURCE_DIR || path.dirname(positiveDir));
const normalize = value => value.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
const digest = value => createHash("sha256").update(value).digest("hex");
const unsignedHash = record => { const { recordSha256, ...unsigned } = record; return digest(JSON.stringify(unsigned)); };
const textContent = message => typeof message.content === "string" ? message.content
  : (message.content || []).map(item => item.text || "").join("");

async function inspectModeRestoredRun(directory, sourceDir) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "pi-ordinary-tags-mode-copy-"));
  try {
    const copy = await copyHistoricalRunForTest(directory, path.join(temporary, "evidence"));
    return await inspectWorkerOrdinaryTagsRun(copy, sourceDir);
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

function wireCalls(request) {
  const calls = new Map();
  for (const chunk of request.chunks) for (const choice of chunk.choices || []) for (const part of choice.delta?.tool_calls || []) {
    const call = calls.get(part.index) || { id: "", name: "", arguments: "" };
    if (part.id) call.id = part.id;
    call.name += part.function?.name || "";
    call.arguments += part.function?.arguments || "";
    calls.set(part.index, call);
  }
  return [...calls.values()].map(call => ({ ...call, arguments: JSON.parse(call.arguments) }));
}

test("the separate ordinary-tag inspector retains exact frozen literals and a tag-only query", () => {
  assert.deepEqual(expectedAuthoredTags, ["Part9TagOnlyProbe", "BoundaryLabel"]);
  assert.equal(expectedQuery, "Part9TagOnlyProbe");
  assert.equal(expectedContent, "This unverified private note exists only to exercise native save, recall and retirement.");
  assert.ok(!normalize(expectedContent).includes(normalize(expectedQuery)));
});

// These are immutable ACTUAL failed traces, not synthetic positive fixtures.
// Rejection proves they cannot borrow the new ordinary-tag contract's acceptance.
for (const relative of ["reports/2026-10-05-extraction-part-8/live",
  "reports/2026-10-05-extraction-part-8-retry/live-1", "reports/2026-10-05-extraction-part-8-retry/live-2"]) {
  test("the ordinary-tag inspector rejects retained failed trace " + relative, async () => {
    const directory = path.join(root, relative);
    const report = JSON.parse(await readFile(path.join(directory, "run/run.json"), "utf8"));
    const source = report.memoryRecords.find(record => record.id === report.runId + "/T1/A2/remember/1");
    assert.ok(source);
    assert.equal(source.content, expectedContent);
    assert.throws(() => assert.deepEqual(source.tags, expectedAuthoredTags), { code: "ERR_ASSERTION" });
    await assert.rejects(inspectModeRestoredRun(directory, path.dirname(directory)),
      error => error.code === "ERR_ASSERTION" && error.actual === "FAILED" && error.expected === "SOLVED",
    "The full inspector also rejects missing A2 repair/acceptance before its exact ordinary-tag gate");
  });
}

test("the retained first ordinary-tag run proves save and first tag-only recall but rejects its incomplete lifecycle", async () => {
  const sourceDir = path.join(root, "reports/2026-10-05-extraction-part-9");
  const directory = path.join(sourceDir, "live");
  const report = JSON.parse(await readFile(path.join(directory, "run/run.json"), "utf8"));
  const events = (await readFile(path.join(directory, "run/events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  const branch = report.trees[0].branches.find(item => item.id === "A");
  const revision = branch.revisions.find(item => item.id === "A2");
  const source = report.memoryRecords.find(record => record.id === report.runId + "/T1/A2/remember/1");
  const receipt = revision.memoryRemembers.find(item => item.memoryId === source.id);
  assert.equal(source.content, expectedContent);
  assert.deepEqual(source.tags, expectedAuthoredTags);
  assert.equal(source.trust, "unverified");
  assert.deepEqual(source.scope, { kind: "worker", workerId: branch.workerId });
  assert.equal(source.recordSha256, unsignedHash(source));
  assert.equal(source.contentSha256, digest(expectedContent));
  assert.equal(receipt.recordSha256, unsignedHash(receipt));
  assert.equal(receipt.sourceRecordSha256, source.recordSha256);
  assert.equal(receipt.outcome, "COMMITTED");
  assert.deepEqual(events.find(event => event.type === "memory_created" && event.record.id === source.id).record, source);
  const committed = events.find(event => event.type === "memory_remember" && event.rememberId === receipt.rememberId);
  for (const key of Object.keys(receipt)) assert.deepEqual(committed[key], receipt[key]);
  assert.equal(revision.memoryRecalls.length, 1);
  const recall = revision.memoryRecalls[0];
  assert.equal(recall.querySha256, digest(expectedQuery));
  assert.deepEqual(recall.suppliedIds, [source.id]);
  const loggedRecall = events.find(event => event.type === "memory_recall" && event.recallId === recall.recallId);
  for (const key of Object.keys(recall)) assert.deepEqual(loggedRecall[key], recall[key]);
  const traces = await Promise.all((await readdir(path.join(directory, "trace"))).filter(name => name.endsWith(".json"))
    .map(async name => JSON.parse(await readFile(path.join(directory, "trace", name), "utf8"))));
  const trace = traces.find(item => item.identity.role === "worker" && item.identity.revision === "A2"
    && item.events.some(event => event.type === "tool_execution_end" && event.result.details?.rememberId === receipt.rememberId));
  const calls = trace.requests.flatMap(wireCalls);
  assert.deepEqual(calls.map(call => call.name), ["memory_remember", "memory_recall"]);
  assert.equal(calls[0].id, receipt.toolCallId);
  assert.deepEqual(calls[0].arguments, { content: expectedContent, tags: expectedAuthoredTags });
  assert.equal(calls[1].id, recall.toolCallId);
  assert.equal(calls[1].arguments.query, expectedQuery);
  for (const call of calls) {
    assert.ok(trace.events.some(event => event.type === "tool_execution_start" && event.toolName === call.name
      && JSON.stringify(event.args) === JSON.stringify(call.arguments)));
    const native = trace.events.find(event => event.type === "tool_execution_end" && event.toolName === call.name && !event.isError);
    assert.ok(native);
    const text = textContent(native.result);
    assert.ok(trace.requests.some(request => request.responseStatus === 200 && request.chunks.length > 0
      && request.payload.messages.some(message => message.role === "tool" && message.tool_call_id === call.id
        && textContent(message) === text)), "Each actual completed native result reaches a later successful provider request");
    if (call.name === "memory_recall") {
      assert.equal(recall.returnedTextSha256, digest(text));
      const records = /MEMORY RECORDS:\n([\s\S]*)\nEND MEMORY REFERENCE DATA$/.exec(text)[1].split("\n").map(JSON.parse);
      assert.deepEqual(records.map(record => record.memory_id), [source.id]);
      assert.equal(records[0].content, expectedContent);
      assert.equal(records[0].trust, "unverified");
    }
  }
  assert.deepEqual(report.memoryForgets, []);
  assert.equal(branch.status, "FAILED");
  assert.equal(revision.workerStatus, "FAILED");
  assert.equal(report.champion.branchId, "B");
  const finalRequest = trace.requests.at(-1), finalOutcome = trace.events.filter(event => event.type === "message_end").at(-1).message;
  assert.equal(finalRequest.responseStatus, 200);
  assert.deepEqual(finalRequest.payload.tools.map(tool => tool.function.name), ["memory_forget"]);
  assert.deepEqual(finalOutcome.content, []);
  assert.equal(finalOutcome.stopReason, "stop");
  assert.ok(Number.isFinite(finalOutcome.usage.totalTokens));
  await assert.rejects(inspectModeRestoredRun(directory, sourceDir),
    error => error.code === "ERR_ASSERTION" && error.actual === "FAILED" && error.expected === "SOLVED",
  "Successful save and one lookup cannot replace forget, omission or fresh A2 repair/acceptance");
});

test("the actual ordinary-tag lifecycle ends with exact A2 repair, fresh acceptance and independently checked A2 champion", async () => {
  const result = await inspectModeRestoredRun(positiveDir, positiveSourceDir);
  const report = JSON.parse(await readFile(path.join(positiveDir, "run/run.json"), "utf8"));
  const branch = report.trees[0].branches.find(item => item.id === "A");
  const revision = branch.revisions.at(-1);
  assert.equal(revision.id, "A2", "O3 requires A2's own final repair and approval");
  assert.equal(branch.status, "SOLVED");
  assert.equal(revision.workerStatus, "SUCCEEDED");
  assert.equal(revision.checks.status, "PASS");
  assert.match(revision.checks.stdout, /PASS 116\/116/);
  assert.equal(revision.verifierStatus, "SUCCEEDED");
  assert.equal(revision.verdict.decision, "ACCEPT");
  assert.equal(revision.verifierRecord.artifactSha256, revision.artifactSha256);
  assert.deepEqual([report.champion.treeId, report.champion.branchId, report.champion.revisionUid], ["T1", "A", "T1/A2"]);
  assert.equal(report.champion.sha256, revision.artifactSha256);
  assert.equal(result.acceptance, "PASS");
  assert.equal(result.sourceCurrentlyMatches, false,
    "The preserved Part 9 runtime receipt remains bound to its historical source, not the newer engineering runtime");
  assert.deepEqual(result.authoredTags, expectedAuthoredTags);
  assert.equal(result.tagOnlyQuery, expectedQuery);
  assert.equal(result.tagOnlyLookupVerified, true);
  assert.equal(result.nativeTaggedSchemaVerified, true);
  assert.equal(result.transitions.length, 1);
  assert.equal(result.transitions[0].sourceMemoryId, report.runId + "/T1/A2/remember/1");
  assert.equal(result.transitions[0].nativeResultsReturnedToModel, true);
  assert.equal(result.championReplayVerified, true);
  assert.equal(result.selectionAfterAllTerminal, true);
});

// Tamper ONLY copies of the actual positive run. Original traces, source,
// workspaces, checked artifacts and live provider calls remain untouched.
async function rejectsPositiveCopy(mutate, expected) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "pi-ordinary-tags-inspector-"));
  try {
    const copy = path.join(temporary, "evidence");
    await copyHistoricalRunForTest(positiveDir, copy);
    const report = JSON.parse(await readFile(path.join(copy, "run/run.json"), "utf8"));
    const events = (await readFile(path.join(copy, "run/events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const traces = await Promise.all((await readdir(path.join(copy, "trace"))).filter(name => name.endsWith(".json"))
      .map(async name => ({ name, value: JSON.parse(await readFile(path.join(copy, "trace", name), "utf8")) })));
    const revision = report.trees[0].branches.find(branch => branch.id === "A").revisions.find(item => item.id === "A2");
    const note = report.memoryRecords.find(record => record.id === report.runId + "/T1/A2/remember/1");
    const receipt = revision.memoryRemembers.find(item => item.memoryId === note.id);
    const trace = traces.find(item => item.value.identity.role === "worker" && item.value.identity.revision === "A2"
      && item.value.events.some(event => event.type === "tool_execution_end" && event.toolName === "memory_remember"
        && !event.isError && event.result.details?.rememberId === receipt.rememberId)).value;
    const before = revision.memoryRecalls.find(item => item.suppliedIds.includes(note.id));
    const after = revision.memoryRecalls.find(item => item.omitted.some(omission => omission.id === note.id && omission.reason === "forgotten"));
    assert.ok(before && after);
    await mutate({ report, events, traces, trace, copy, revision, note, receipt, before, after });
    await writeFile(path.join(copy, "run/run.json"), JSON.stringify(report));
    await writeFile(path.join(copy, "run/events.jsonl"), events.map(event => JSON.stringify(event)).join("\n") + "\n");
    for (const item of traces) await writeFile(path.join(copy, "trace", item.name), JSON.stringify(item.value));
    await assert.rejects(inspectWorkerOrdinaryTagsRun(copy, positiveSourceDir), expected);
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

function resealNote(report, events, note, receipt) {
  note.recordSha256 = unsignedHash(note);
  receipt.sourceRecordSha256 = note.recordSha256;
  receipt.recordSha256 = unsignedHash(receipt);
  events.find(event => event.type === "memory_created" && event.record.id === note.id).record = structuredClone(note);
  Object.assign(events.find(event => event.type === "memory_remember" && event.rememberId === receipt.rememberId), receipt);
  const action = report.memoryForgets.find(item => item.memoryId === note.id);
  action.sourceRecordSha256 = note.recordSha256;
  action.recordSha256 = unsignedHash(action);
  Object.assign(events.find(event => event.type === "memory_forgotten" && event.forgetId === action.forgetId), action);
}

function replaceRecallQuery(trace, callId, query) {
  let changed = 0;
  for (const request of trace.requests) {
    const original = wireCalls(request).find(call => call.id === callId);
    if (original) {
      const parts = request.chunks.flatMap(chunk => chunk.choices || [])
        .flatMap(choice => choice.delta?.tool_calls || []).filter(part => part.id === callId);
      assert.equal(parts.length, 1);
      assert.deepEqual(JSON.parse(parts[0].function.arguments), original.arguments,
        "Target the actual complete native argument chunk in this retained trace");
      parts[0].function.arguments = JSON.stringify({ ...original.arguments, query });
      changed++;
    }
    for (const message of request.payload.messages) for (const call of message.tool_calls || []) if (call.id === callId) {
      call.function.arguments = JSON.stringify({ ...JSON.parse(call.function.arguments), query });
    }
  }
  assert.equal(changed, 1);
  for (const event of trace.events) {
    if (event.type === "tool_execution_start" && event.toolName === "memory_recall" && event.args.query === expectedQuery) event.args.query = query;
    if (event.type === "message_end") for (const item of event.message.content) if (item.type === "toolCall" && item.id === callId) item.arguments.query = query;
  }
}

test("missing canary tags reject despite mutually consistent source, receipt and forget hashes", async () => {
  await rejectsPositiveCopy(({ report, events, note, receipt }) => {
    note.tags = [];
    resealNote(report, events, note, receipt);
  }, /Expected values to be strictly deep-equal/);
});

test("a different literal query rejects despite matching normalized lookup and consistent native/controller evidence", async () => {
  await rejectsPositiveCopy(({ trace, events, before, after }) => {
    const query = expectedQuery.toLowerCase();
    assert.notEqual(query, expectedQuery);
    assert.equal(normalize(query), normalize(expectedQuery));
    for (const receipt of [before, after]) {
      replaceRecallQuery(trace, receipt.toolCallId, query);
      receipt.querySha256 = digest(query);
      Object.assign(events.find(event => event.type === "memory_recall" && event.recallId === receipt.recallId), receipt);
    }
  }, /The actual first native query is the literal tag-only query/);
});

test("a rehashed stale authoring receipt cannot replace its linked actual source hash", async () => {
  await rejectsPositiveCopy(({ events, receipt }) => {
    receipt.sourceRecordSha256 = "0".repeat(64);
    receipt.recordSha256 = unsignedHash(receipt);
    Object.assign(events.find(event => event.type === "memory_remember" && event.rememberId === receipt.rememberId), receipt);
  }, /Expected values to be strictly equal/);
});

test("a committed ordinary-tag receipt requires an actual successful native remember result", async () => {
  await rejectsPositiveCopy(({ trace, receipt }) => {
    trace.events = trace.events.filter(event => !(event.type === "tool_execution_end" && event.toolName === "memory_remember"
      && event.result.details?.rememberId === receipt.rememberId));
  }, /Every committed note has actual native SDK success evidence/);
});

test("a native ordinary-tag result requires successful later model delivery", async () => {
  await rejectsPositiveCopy(({ trace, receipt }) => {
    for (const request of trace.requests) request.payload.messages = request.payload.messages
      .filter(message => message.tool_call_id !== receipt.toolCallId);
  }, /Native result reaches an actual successful later provider request/);
});

test("a changed exported artifact cannot retain champion replay acceptance", async () => {
  await rejectsPositiveCopy(async ({ copy }) => {
    const file = path.join(copy, "run/champion/solution.py");
    await writeFile(file, await readFile(file, "utf8") + "\n# copied artifact mutation\n");
  }, /Expected values to be strictly equal/);
});

test("a stale actual verifier response cannot borrow the current A2 approval", async () => {
  await rejectsPositiveCopy(({ report, traces }) => {
    const branch = report.trees[0].branches.find(item => item.id === "A");
    const current = branch.revisions.find(item => item.id === "A2"), first = branch.revisions.find(item => item.id === "A1");
    const verifier = traces.find(item => item.value.identity.role === "verifier" && item.value.identity.revision === "A2").value;
    const stale = text => text.replace("REVISION: A2", "REVISION: A1").replace(current.artifactSha256, first.artifactSha256);
    for (const request of verifier.requests) for (const chunk of request.chunks) for (const choice of chunk.choices || []) {
      if (choice.delta?.content) choice.delta.content = stale(choice.delta.content);
    }
    for (const event of verifier.events) if (event.type === "message_end" && event.message?.role === "assistant") {
      for (const content of event.message.content) if (content.type === "text") content.text = stale(content.text);
    }
  }, /Actual selected verifier verdict binds the exact recorded acceptance/);
});

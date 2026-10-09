import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { inspectWorkerRememberRun } from "./diagnostics/check-worker-remember-run.mjs";
import { inspectWorkerTagsRun } from "./diagnostics/check-worker-tags-run.mjs";
import { copyHistoricalRunForTest } from "./helpers/historical-paths.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const expectedTags = ["Part8TagOnlyProbe", " boundary label "];
const historicalSource = path.join(root, "reports/2026-10-05-extraction-part-6");
const liveDir = path.resolve(process.env.PI_SWARM_TAGS_EVIDENCE_DIR
  || path.join(root, "reports/2026-10-05-extraction-part-8/live"));
const sourceDir = path.resolve(process.env.PI_SWARM_TAGS_SOURCE_DIR || path.dirname(liveDir));
const expectedContent = "This unverified private note exists only to exercise native save, recall and retirement.";
const digest = value => createHash("sha256").update(value).digest("hex");
const unsignedHash = record => { const { recordSha256, ...unsigned } = record; return digest(JSON.stringify(unsigned)); };
const textContent = value => typeof value.content === "string" ? value.content
  : (value.content || []).map(item => item.text || "").join("");

async function withModeRestoredRun(directory, inspect) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "pi-tags-run-mode-copy-"));
  try {
    const copy = await copyHistoricalRunForTest(directory, path.join(temporary, "evidence"));
    return await inspect(copy);
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

test("an explicitly requested authored-tag gate rejects the historical untagged positive fixture", async () => {
  await withModeRestoredRun(path.join(historicalSource, "live-preflight"), copy =>
    assert.rejects(inspectWorkerRememberRun(copy, historicalSource, expectedTags), /Expected values to be strictly deep-equal/));
});

test("the retained failed Part8 authoring shows a model tag mismatch with matching native controller evidence", async () => {
  const report = JSON.parse(await readFile(path.join(liveDir, "run/run.json"), "utf8"));
  const source = report.memoryRecords.find(record => record.origin === "worker_remember" && record.provenance.revisionUid === "T1/A2");
  assert.ok(source);
  const branch = report.trees[0].branches.find(item => item.id === "A");
  const revision = branch.revisions.find(item => item.id === "A2");
  const receipt = revision.memoryRemembers.find(item => item.memoryId === source.id);
  assert.equal(source.content, expectedContent);
  assert.deepEqual(source.tags, ["Part8TagOnlyProbe", " boundary label ]]"]);
  assert.throws(() => assert.deepEqual(source.tags, expectedTags), { code: "ERR_ASSERTION" },
    "The isolated literal-tag expectation rejects the actual saved tags");
  assert.equal(source.recordSha256, unsignedHash(source));
  assert.equal(source.contentSha256, digest(expectedContent));
  assert.equal(receipt.recordSha256, unsignedHash(receipt));
  assert.equal(receipt.sourceRecordSha256, source.recordSha256);
  assert.equal(receipt.outcome, "COMMITTED");
  assert.equal(source.trust, "unverified");
  assert.equal(source.scope.workerId, branch.workerId);
  assert.equal(source.provenance.artifactSha256, null);
  assert.equal(source.provenance.checkEvidenceSha256, null);

  const traces = await Promise.all((await readdir(path.join(liveDir, "trace"))).filter(name => name.endsWith(".json"))
    .map(async name => JSON.parse(await readFile(path.join(liveDir, "trace", name), "utf8"))));
  const trace = traces.find(item => item.identity.role === "worker" && item.identity.revision === "A2"
    && item.events.some(event => event.type === "tool_execution_end" && event.toolName === "memory_remember" && !event.isError));
  assert.ok(trace);
  const native = [];
  for (const request of trace.requests) {
    const calls = new Map();
    for (const chunk of request.chunks) for (const choice of chunk.choices || []) for (const part of choice.delta?.tool_calls || []) {
      const call = calls.get(part.index) || { id: "", name: "", arguments: "" };
      if (part.id) call.id = part.id;
      call.name += part.function?.name || "";
      call.arguments += part.function?.arguments || "";
      calls.set(part.index, call);
    }
    native.push(...[...calls.values()].map(call => ({ ...call, arguments: JSON.parse(call.arguments), request })));
  }
  const call = native.find(item => item.id === receipt.toolCallId && item.name === "memory_remember");
  assert.ok(call);
  assert.deepEqual(call.arguments, { content: expectedContent, tags: source.tags });
  assert.throws(() => assert.deepEqual(call.arguments.tags, expectedTags), { code: "ERR_ASSERTION" },
    "The isolated literal-tag expectation rejects the actual provider arguments");
  assert.ok(trace.events.some(event => event.type === "tool_execution_start" && event.toolName === "memory_remember"
    && JSON.stringify(event.args) === JSON.stringify(call.arguments)));
  const result = trace.events.find(event => event.type === "tool_execution_end" && event.toolName === "memory_remember"
    && !event.isError && event.result.details?.rememberId === receipt.rememberId).result;
  assert.deepEqual(result.details, { rememberId: receipt.rememberId, memoryId: source.id });
  assert.ok(trace.requests.some(request => request.responseStatus === 200 && request.chunks.length > 0
    && request.payload.messages.some(message => message.role === "tool" && message.tool_call_id === receipt.toolCallId
      && textContent(message) === textContent(result))), "The actual native saved-note result reaches a successful subsequent request");
  const schema = call.request.payload.tools.find(tool => tool.function?.name === "memory_remember").function.parameters;
  assert.deepEqual(schema.required, ["content"]);
  assert.deepEqual(schema.properties.tags, { type: "array", maxItems: 16, uniqueItems: true,
    items: { type: "string", minLength: 1, maxLength: 64 } });
  const events = (await readFile(path.join(liveDir, "run/events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  assert.deepEqual(events.find(event => event.type === "memory_created" && event.record.id === source.id).record, source);
  const committed = events.find(event => event.type === "memory_remember" && event.rememberId === receipt.rememberId);
  for (const key of Object.keys(receipt)) assert.deepEqual(committed[key], receipt[key]);
  assert.equal(branch.status, "FAILED");
  assert.equal(revision.workerStatus, "FAILED");
  assert.deepEqual(revision.memoryRecalls, []);
  assert.equal(report.memoryForgets.length, 0);
  assert.ok(!native.some(item => ["memory_recall", "memory_forget"].includes(item.name)),
    "The failed authoring preflight supplies no evidence for the remaining lifecycle");
});

test("the full tagged inspector rejects the retained incomplete Part8 diagnostic", async () => {
  await withModeRestoredRun(liveDir, copy =>
    assert.rejects(inspectWorkerTagsRun(copy, sourceDir), /Expected values to be strictly equal/));
});

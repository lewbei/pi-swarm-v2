import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { inspectWorkerRememberRun } from "./diagnostics/check-worker-remember-run.mjs";
import { copyHistoricalRunForTest } from "./helpers/historical-paths.mjs";
import { HISTORICAL_CHECKOUT_ROOT, resolveHistoricalArtifactPath } from "./helpers/historical-paths.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = path.join(root, "reports/2026-10-05-extraction-part-6");
const original = path.join(sourceDir, "live-preflight");

test("historical artifact paths relocate only from the exact archived checkout root", () => {
  const archived = path.join(HISTORICAL_CHECKOUT_ROOT,
    "reports/2026-10-05-extraction-part-6/live-preflight/run/run.json");
  assert.equal(resolveHistoricalArtifactPath(archived), path.join(root,
    "reports/2026-10-05-extraction-part-6/live-preflight/run/run.json"));
  assert.equal(resolveHistoricalArtifactPath("/var/tmp/unrelated-fixture/run.json"),
    "/var/tmp/unrelated-fixture/run.json");
});
const digest = value => createHash("sha256").update(value).digest("hex");
const hashRecord = record => { const { recordSha256, ...unsigned } = record; return digest(JSON.stringify(unsigned)); };
const tagSchema = { type: "array", maxItems: 16, uniqueItems: true,
  items: { type: "string", minLength: 1, maxLength: 64 } };

// A synthetic UNIT fixture only: retain the historical accepted diagnostic and
// add an unrelated own note. This never represents another hosted model run.
async function withUnrelatedNote(check, mutate = () => {}) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "pi-tags-scope-unit-"));
  try {
    const copy = path.join(temporary, "synthetic-unit-evidence");
    await copyHistoricalRunForTest(original, copy);
    const report = JSON.parse(await readFile(path.join(copy, "run/run.json"), "utf8"));
    const events = (await readFile(path.join(copy, "run/events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const names = await readdir(path.join(copy, "trace"));
    const traces = await Promise.all(names.filter(name => name.endsWith(".json"))
      .map(async name => ({ name, trace: JSON.parse(await readFile(path.join(copy, "trace", name), "utf8")) })));
    const trace = traces.find(item => item.trace.identity.role === "worker" && item.trace.identity.revision === "A2").trace;
    const revision = report.trees[0].branches[0].revisions[1];
    const canary = report.memoryRecords.find(record => record.origin === "worker_remember");
    const source = structuredClone(canary), receipt = structuredClone(revision.memoryRemembers[0]);
    const rememberId = revision.uid + "/remember/2", callId = "synthetic-unit-unrelated-native-call";
    source.id = report.runId + "/" + rememberId;
    source.content = "Unrelated private note for the inspector scope unit fixture.";
    source.contentSha256 = digest(source.content);
    source.tags = ["UnrelatedScopeNote"];
    source.provenance.rememberId = rememberId;
    source.provenance.toolCallId = callId;
    source.recordSha256 = hashRecord(source);
    Object.assign(receipt, { rememberId, toolCallId: callId, memoryId: source.id, sourceRecordSha256: source.recordSha256 });
    receipt.recordSha256 = hashRecord(receipt);
    revision.memoryRemembers.push(receipt);
    revision.privateMemoryIds.push(source.id);
    report.memoryRecords.push(source);
    events.push({ ...events.find(event => event.type === "memory_created" && event.record.id === canary.id), record: source });
    events.push({ ...events.find(event => event.type === "memory_remember"), ...receipt });
    const args = { content: source.content, tags: source.tags };
    const request = trace.requests[0];
    const wire = request.chunks.flatMap(chunk => chunk.choices || [])
      .find(choice => choice.delta?.tool_calls?.length).delta.tool_calls;
    wire.push({ id: callId, type: "function", index: 1,
      function: { name: "memory_remember", arguments: JSON.stringify(args) } });
    const outcome = trace.events.find(event => event.type === "message_end");
    outcome.message.content.push({ type: "toolCall", id: callId, name: "memory_remember", arguments: args });
    const result = { content: [{ type: "text", text: "Remembered unverified private note: " + source.id }],
      details: { rememberId, memoryId: source.id } };
    trace.events.splice(3, 0, { type: "tool_execution_start", toolName: "memory_remember", args },
      { type: "tool_execution_end", toolName: "memory_remember", isError: false, result });
    for (const [index, turn] of trace.requests.entries()) {
      for (const tool of turn.payload.tools || []) if (tool.function?.name === "memory_remember") {
        tool.function.parameters.properties.tags = structuredClone(tagSchema);
      }
      if (index) turn.payload.messages.push({ role: "tool", tool_call_id: callId, content: result.content[0].text });
    }
    report.usage.toolCalls++;
    revision.workerAttempts[0].toolCalls++;
    await mutate({ report, events, trace, source, receipt, args, request, result, canary });
    await writeFile(path.join(copy, "run/run.json"), JSON.stringify(report));
    await writeFile(path.join(copy, "run/events.jsonl"), events.map(event => JSON.stringify(event)).join("\n") + "\n");
    for (const item of traces) await writeFile(path.join(copy, "trace", item.name), JSON.stringify(item.trace));
    await check(copy, canary.id);
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

test("scoped literal expectations accept a valid unrelated tagged authored note", async () => {
  await withUnrelatedNote(async (copy, canaryId) => {
    const result = await inspectWorkerRememberRun(copy, sourceDir, [], canaryId);
    assert.equal(result.acceptance, "PASS");
    assert.equal(result.authoredNoteCount, 2);
    assert.deepEqual(result.transitions.map(item => item.sourceMemoryId), [canaryId]);
    assert.equal(result.privateCounts.find(item => item.branchId === "A").active, 5);
  });
});

test("historical default expectations still reject an unrelated tagged note", async () => {
  await withUnrelatedNote(copy => assert.rejects(inspectWorkerRememberRun(copy, sourceDir), /Expected values to be strictly deep-equal/));
});

test("a missing or stale canary ID cannot authorize the scoped diagnostic", async () => {
  await withUnrelatedNote(async (copy, canaryId) => {
    await assert.rejects(inspectWorkerRememberRun(copy, sourceDir, [], canaryId + "-missing"), /requested canary ID/);
    await assert.rejects(inspectWorkerRememberRun(copy, sourceDir, [], "stale-run/T1/A2/remember/1"), /requested canary ID/);
  });
});

test("an unrelated note cannot substitute for the first A2 canary", async () => {
  await withUnrelatedNote((copy, canaryId) => assert.rejects(
    inspectWorkerRememberRun(copy, sourceDir, ["UnrelatedScopeNote"], canaryId.replace(/\/1$/, "/2")), /requested canary ID/));
});

test("unrelated source tags cannot diverge from their own raw native arguments", async () => {
  await withUnrelatedNote((copy, canaryId) => assert.rejects(inspectWorkerRememberRun(copy, sourceDir, [], canaryId),
    /Expected values to be strictly deep-equal/), ({ source, receipt, events }) => {
    source.tags = ["DifferentLiteralTag"];
    source.recordSha256 = hashRecord(source);
    receipt.sourceRecordSha256 = source.recordSha256;
    receipt.recordSha256 = hashRecord(receipt);
    Object.assign(events.find(event => event.type === "memory_remember" && event.rememberId === receipt.rememberId), receipt);
  });
});

test("unrelated authored tags retain their byte bounds", async () => {
  await withUnrelatedNote((copy, canaryId) => assert.rejects(inspectWorkerRememberRun(copy, sourceDir, [], canaryId),
    /Unrelated authored tags/), ({ source, receipt }) => {
    source.tags = ["x".repeat(65)];
    source.recordSha256 = hashRecord(source);
    receipt.sourceRecordSha256 = source.recordSha256;
    receipt.recordSha256 = hashRecord(receipt);
  });
});

test("unrelated native results require successful subsequent delivery", async () => {
  await withUnrelatedNote((copy, canaryId) => assert.rejects(inspectWorkerRememberRun(copy, sourceDir, [], canaryId),
    /Native result reaches an actual successful later provider request/), ({ trace, receipt }) => {
    for (const request of trace.requests) request.payload.messages = request.payload.messages
      .filter(message => message.tool_call_id !== receipt.toolCallId);
  });
});

test("scoped authoring retains the actual bounded optional-tag declaration", async () => {
  await withUnrelatedNote((copy, canaryId) => assert.rejects(inspectWorkerRememberRun(copy, sourceDir, [], canaryId),
    /Every scoped authored note retains the bounded optional-tag schema/), ({ request }) => {
    request.payload.tools.find(tool => tool.function?.name === "memory_remember").function.parameters.properties.tags.maxItems = 17;
  });
});

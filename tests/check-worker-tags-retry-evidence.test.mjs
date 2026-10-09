// Read-only tests of retained ACTUAL failed retries and separate wire probes.
// Passing these tests confirms the failure classification, not L1-L4 success.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { expectedAuthoredTags, expectedContent, inspectWorkerTagsRun } from "./diagnostics/check-worker-tags-run.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const evidenceRoot = path.join(root, "reports/2026-10-05-extraction-part-8-retry");
const digest = value => createHash("sha256").update(value).digest("hex");
const unsignedHash = record => { const { recordSha256, ...unsigned } = record; return digest(JSON.stringify(unsigned)); };
const textContent = message => typeof message.content === "string" ? message.content
  : (message.content || []).map(item => item.text || "").join("");
const tagSchema = { type: "array", maxItems: 16, uniqueItems: true,
  items: { type: "string", minLength: 1, maxLength: 64 } };

function wireCalls(request) {
  const calls = new Map();
  for (const chunk of request.chunks) for (const choice of chunk.choices || []) for (const part of choice.delta?.tool_calls || []) {
    const call = calls.get(part.index) || { id: "", name: "", arguments: "" };
    if (part.id) call.id = part.id;
    call.name += part.function?.name || "";
    call.arguments += part.function?.arguments || "";
    calls.set(part.index, call);
  }
  return [...calls.values()].map(call => ({ ...call, parsed: JSON.parse(call.arguments), request }));
}

async function loadRetry(number) {
  const directory = path.join(evidenceRoot, "live-" + number);
  const report = JSON.parse(await readFile(path.join(directory, "run/run.json"), "utf8"));
  const events = (await readFile(path.join(directory, "run/events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  const traces = await Promise.all((await readdir(path.join(directory, "trace"))).filter(name => name.endsWith(".json"))
    .map(async name => JSON.parse(await readFile(path.join(directory, "trace", name), "utf8"))));
  const branch = report.trees[0].branches.find(item => item.id === "A");
  const revision = branch.revisions.find(item => item.id === "A2");
  const source = report.memoryRecords.find(record => record.id === report.runId + "/T1/A2/remember/1");
  const receipt = revision.memoryRemembers.find(item => item.memoryId === source.id);
  const trace = traces.find(item => item.identity.role === "worker" && item.identity.branch === "A"
    && item.identity.revision === "A2" && item.events.some(event => event.type === "tool_execution_end"
      && event.toolName === "memory_remember" && !event.isError && event.result.details?.rememberId === receipt.rememberId));
  assert.ok(trace);
  return { directory, report, events, branch, revision, source, receipt, trace };
}

for (const number of [1, 2]) {
  test(`retry ${number} preserves actual mismatched native tags through callback, record, receipt and model delivery`, async () => {
    const { report, events, branch, revision, source, receipt, trace } = await loadRetry(number);
    const wrongTags = [expectedAuthoredTags[0], expectedAuthoredTags[1] + '"]'];
    assert.equal(source.content, expectedContent);
    assert.deepEqual(source.tags, wrongTags);
    assert.equal(expectedAuthoredTags[1].length, 16);
    assert.deepEqual([...source.tags[1]].slice(-2), ['"', "]"]);
    assert.throws(() => assert.deepEqual(source.tags, expectedAuthoredTags), { code: "ERR_ASSERTION" },
      "The isolated exact literal-tag acceptance gate rejects the retained saved note");
    assert.equal(source.recordSha256, unsignedHash(source));
    assert.equal(source.contentSha256, digest(expectedContent));
    assert.equal(receipt.recordSha256, unsignedHash(receipt));
    assert.equal(receipt.sourceRecordSha256, source.recordSha256);
    assert.equal(receipt.outcome, "COMMITTED");
    assert.equal(receipt.rememberId, "T1/A2/remember/1");
    assert.equal(receipt.memoryId, source.id);
    assert.equal(source.type, "info");
    assert.equal(source.origin, "worker_remember");
    assert.equal(source.trust, "unverified");
    assert.deepEqual(source.scope, { kind: "worker", workerId: branch.workerId });
    assert.equal(source.createdByWorkerId, branch.workerId);
    assert.equal(source.sourceTaskId, report.taskSha256);
    assert.equal(source.provenance.artifactSha256, null);
    assert.equal(source.provenance.checkEvidenceSha256, null);
    for (const [key, value] of Object.entries({ runId: report.runId, treeId: "T1", branchId: "A", revisionId: "A2",
      revisionUid: revision.uid, rememberId: receipt.rememberId, toolCallId: receipt.toolCallId })) {
      assert.equal(source.provenance[key], value);
      assert.equal(receipt[key], value);
    }
    assert.deepEqual(events.filter(event => event.type === "memory_created" && event.record.id === source.id).map(event => event.record), [source]);
    const committed = events.filter(event => event.type === "memory_remember" && event.rememberId === receipt.rememberId);
    assert.equal(committed.length, 1);
    for (const key of Object.keys(receipt)) assert.deepEqual(committed[0][key], receipt[key]);

    const calls = trace.requests.flatMap(wireCalls);
    assert.equal(calls.length, 1);
    const call = calls[0];
    assert.equal(call.id, receipt.toolCallId);
    assert.equal(call.name, "memory_remember");
    assert.deepEqual(call.parsed, { content: expectedContent, tags: wrongTags });
    assert.throws(() => assert.deepEqual(call.parsed.tags, expectedAuthoredTags), { code: "ERR_ASSERTION" },
      "The literal mismatch already exists in actual upstream tool-call arguments");
    const starts = trace.events.filter(event => event.type === "tool_execution_start");
    assert.equal(starts.length, 1);
    assert.equal(starts[0].toolName, "memory_remember");
    assert.deepEqual(starts[0].args, call.parsed);
    const sdkCall = trace.events.filter(event => event.type === "message_end").flatMap(event => event.message.content)
      .find(item => item.type === "toolCall" && item.id === call.id);
    assert.deepEqual(sdkCall.arguments, call.parsed);
    const native = trace.events.find(event => event.type === "tool_execution_end" && event.toolName === "memory_remember");
    assert.equal(native.isError, false);
    assert.deepEqual(native.result.details, { rememberId: receipt.rememberId, memoryId: source.id });
    assert.equal(textContent(native.result), "Remembered unverified private note: " + source.id);
    const delivered = trace.requests.flatMap(request => request.payload.messages)
      .filter(message => message.role === "tool" && message.tool_call_id === call.id);
    assert.ok(delivered.length > 0 && delivered.every(message => textContent(message) === textContent(native.result)));
    assert.ok(trace.requests.some(request => request.responseStatus === 200 && request.chunks.length > 0
      && request.payload.messages.some(message => message.role === "tool" && message.tool_call_id === call.id
        && textContent(message) === textContent(native.result))), "The saved-note native result reaches a subsequent successful actual provider request");
    const schema = call.request.payload.tools.find(tool => tool.function?.name === "memory_remember").function.parameters;
    assert.deepEqual(Object.keys(schema.properties).sort(), ["content", "tags"]);
    assert.deepEqual(schema.required, ["content"]);
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(schema.properties.tags, tagSchema);
    const frozenHash = (await readFile(path.join(evidenceRoot, "runtime.sha256"), "utf8")).trim().split(/\s+/)[0];
    assert.equal(digest(await readFile(path.join(evidenceRoot, "runtime.source.txt"))), frozenHash);
    const historicalManifest = JSON.parse(await readFile(path.join(evidenceRoot, "final-manifest.json"), "utf8"));
    assert.equal(historicalManifest["pi_swarm.mjs"].before, frozenHash);
    assert.equal(historicalManifest["pi_swarm.mjs"].after, frozenHash,
      "The archived retry receipt remains bound to its original runtime source");
    const currentRuntimeHash = digest(await readFile(path.join(root, "pi_swarm.mjs")));
    assert.notEqual(currentRuntimeHash, frozenHash,
      "Historical retry evidence and the current engineering runtime are separate source identities");
  });

  test(`retry ${number} has no tagged lifecycle and cannot borrow its independent B champion's acceptance`, async () => {
    const { directory, report, branch, revision, trace } = await loadRetry(number);
    assert.equal(report.status, "VERIFIED_CANDIDATE");
    assert.equal(branch.status, "FAILED");
    assert.equal(revision.workerStatus, "FAILED");
    assert.deepEqual(revision.memoryRecalls, []);
    assert.deepEqual(report.memoryForgets, []);
    assert.ok(!trace.events.some(event => ["memory_recall", "memory_forget"].includes(event.toolName)));
    assert.equal(report.champion.branchId, "B");
    assert.equal(report.champion.revisionId, number === 1 ? "B1" : "B2");
    const replay = JSON.parse(await readFile(path.join(directory, "champion-replay.json"), "utf8"));
    assert.equal(replay.acceptance, "PASS");
    assert.equal(replay.exitCode, 0);
    assert.match(replay.stdout, /PASS 116\/116/);
    assert.deepEqual(replay.hashesBefore, replay.hashesAfter);
    assert.equal(replay.hashesAfter.champion, report.champion.sha256);
    assert.equal(replay.hashesAfter.checks, report.check.sha256);
    assert.equal(replay.argv[replay.argv.indexOf("--network") + 1], "none");
    await assert.rejects(inspectWorkerTagsRun(directory, evidenceRoot), error => error.code === "ERR_ASSERTION"
      && error.actual === "FAILED" && error.expected === "SOLVED",
    "The full inspector rejects at A2 repair eligibility before its literal tag gate; the first test isolates that mismatch");
  });
}

for (const [name, tags] of [["simple-tags", ["alpha", "beta"]], ["single-tag", ["alpha"]]]) {
  test(`${name} is correct requested argument-generation wire evidence without native execution`, async () => {
    const probe = JSON.parse(await readFile(path.join(evidenceRoot, "probe-" + name + ".json"), "utf8"));
    assert.match(probe.scope, /probe only; no native execution or memory\/solution authority/);
    assert.equal(probe.status, 200);
    assert.equal(probe.error, null);
    const calls = wireCalls(probe);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].name, "memory_remember");
    assert.deepEqual(calls[0].parsed, { content: "probe", tags });
    assert.deepEqual(probe.nativeCalls[0].parsed, calls[0].parsed);
    assert.equal(probe.nativeCalls[0].arguments, calls[0].arguments);
    assert.equal(probe.exact, false, "The generic script's comparison is to the whitespace canary, not this probe's requested values");
    assert.notDeepEqual(calls[0].parsed.tags, expectedAuthoredTags);
    assert.ok(!Object.hasOwn(probe, "events") && !Object.hasOwn(probe, "memoryRecords") && !Object.hasOwn(probe, "memoryRemembers"),
      "Wire-only probes carry no native callback, persisted note, receipt or lifecycle proof");
  });
}

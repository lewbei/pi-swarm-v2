// Retained ACTUAL wire probes and one incomplete native diagnostic. Probe
// responses carry no SDK/native authority; no completed whitespace lifecycle.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { expectedAuthoredTags, expectedContent, inspectWorkerTagsRun } from "./diagnostics/check-worker-tags-run.mjs";
import { copyHistoricalArtifactForTest, resolveHistoricalArtifactPath } from "./helpers/historical-paths.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDir = path.join(root, "reports/2026-10-05-extraction-part-10");
const schema = { type: "object", properties: { content: { type: "string", minLength: 1, maxLength: 4000 },
  tags: { type: "array", maxItems: 16, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 64 } } },
  required: ["content"], additionalProperties: false };
const codepoints = value => [...value].map(character => character.codePointAt(0));
const digest = value => createHash("sha256").update(value).digest("hex");
const unsignedHash = record => { const { recordSha256, ...unsigned } = record; return digest(JSON.stringify(unsigned)); };
const textContent = message => typeof message.content === "string" ? message.content
  : (message.content || []).map(item => item.text || "").join("");
const first = expectedAuthoredTags[0], boundary = expectedAuthoredTags[1];
const variants = [
  ["stream-auto", [first, boundary + '"]']],
  ["nonstream-auto", [first, boundary + '"]']],
  ["stream-named-choice", ['"' + first + '"', '"' + boundary + '"']],
  ["nonstream-named-choice", [first, boundary + '"]']],
  ["gemma-native-format-stream-auto", [first, boundary + "]}]"]],
  ["gemma-native-format-nonstream-auto", [first, boundary + "]}]"]],
  ["gemma-native-newlines-stream-auto", [first, boundary + "]}]"]],
  ["gemma-native-tags-first-stream-auto", [first, boundary + "]}]"]],
  ["gemma-native-complete-call-stream-auto", [first, boundary + "]"]],
];

function actualCalls(probe) {
  if (!probe.payload.stream) return probe.responseBody.choices.flatMap(choice => choice.message?.tool_calls || [])
    .map(call => ({ id: call.id, name: call.function.name, arguments: call.function.arguments,
      parsed: JSON.parse(call.function.arguments) }));
  const calls = new Map();
  for (const chunk of probe.chunks) for (const choice of chunk.choices || []) for (const part of choice.delta?.tool_calls || []) {
    const call = calls.get(part.index) || { id: "", name: "", arguments: "" };
    if (part.id) call.id = part.id;
    call.name += part.function?.name || "";
    call.arguments += part.function?.arguments || "";
    calls.set(part.index, call);
  }
  return [...calls.values()].map(call => ({ ...call, parsed: JSON.parse(call.arguments) }));
}

for (const [name, wrongTags] of variants) test(name + " retains wrong exact tags in actual wire under the unchanged generic schema", async () => {
  const probe = JSON.parse(await readFile(path.join(evidenceDir, "probe-" + name + ".json"), "utf8"));
  assert.equal(probe.name, name);
  assert.match(probe.scope, /Direct NVIDIA response only\. No SDK execution, memory, repair, review, or champion authority/);
  assert.equal(probe.status, 200);
  assert.equal(probe.error, null);
  assert.ok(Number.isFinite(probe.elapsedMs) && probe.elapsedMs >= 0);
  assert.equal(probe.payload.model, "google/diffusiongemma-26b-a4b-it");
  assert.equal(probe.payload.stream, !name.includes("nonstream"));
  assert.deepEqual(probe.expected, { content: expectedContent, tags: expectedAuthoredTags });
  assert.deepEqual(codepoints(boundary), [32, 98, 111, 117, 110, 100, 97, 114, 121, 32, 108, 97, 98, 101, 108, 32]);
  assert.equal(probe.payload.tools.length, 1);
  assert.equal(probe.payload.tools[0].type, "function");
  assert.equal(probe.payload.tools[0].function.name, "memory_remember");
  assert.deepEqual(probe.payload.tools[0].function.parameters, schema,
    "No enum, const, narrowed generic tag schema or substituted authority is used");
  assert.deepEqual(probe.payload.tool_choice, name.includes("named-choice")
    ? { type: "function", function: { name: "memory_remember" } } : undefined);
  const prompt = probe.payload.messages.filter(message => message.role === "user").map(textContent).join("\n");
  assert.ok(prompt.includes(expectedContent) && prompt.includes(first));
  assert.ok(prompt.includes(boundary) || (prompt.includes("prepend one ASCII space U+0020")
    && prompt.includes("append one ASCII space U+0020") && prompt.split("\n").includes("boundary label")),
  "The actual prompt requests the untrimmed exact boundary label");
  const calls = actualCalls(probe);
  assert.deepEqual(probe.nativeCalls, calls, "Stored summaries are bound to independently reconstructed actual response bytes");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "memory_remember");
  assert.ok(calls[0].id);
  assert.deepEqual(calls[0].parsed, { content: expectedContent, tags: wrongTags });
  assert.deepEqual(probe.boundaryCodepoints, codepoints(wrongTags[1]));
  assert.throws(() => assert.deepEqual(calls[0].parsed.tags, expectedAuthoredTags), { code: "ERR_ASSERTION" },
    "Actual upstream values fail the frozen literal tag comparator before any SDK/native execution");
  assert.equal(probe.exact, false);
  for (const field of ["events", "memoryRecords", "memoryRemembers", "memoryRecalls", "memoryForgets", "trees", "champion"]) {
    assert.ok(!Object.hasOwn(probe, field), "Wire probe supplies no controller/native/lifecycle proof: " + field);
  }
});

async function loadNativeRun() {
  const directory = path.join(evidenceDir, "live");
  const report = JSON.parse(await readFile(path.join(directory, "run/run.json"), "utf8"));
  const events = (await readFile(path.join(directory, "run/events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  const traces = await Promise.all((await readdir(path.join(directory, "trace"))).filter(name => name.endsWith(".json"))
    .map(async name => JSON.parse(await readFile(path.join(directory, "trace", name), "utf8"))));
  const tree = report.trees[0], branch = tree.branches.find(item => item.id === "A");
  const revision = branch.revisions.find(item => item.id === "A2");
  const note = report.memoryRecords.find(record => record.id === report.runId + "/T1/A2/remember/1");
  const receipt = revision.memoryRemembers.find(item => item.memoryId === note.id);
  const trace = traces.find(item => item.identity.role === "worker" && item.identity.branch === "A" && item.identity.revision === "A2"
    && item.events.some(event => event.type === "tool_execution_end" && event.toolName === "memory_remember"
      && !event.isError && event.result.details?.rememberId === receipt.rememberId));
  assert.ok(trace);
  return { directory, report, events, traces, tree, branch, revision, note, receipt, trace };
}

test("the actual full diagnostic preserves wrong19 native tags through SDK callback, committed own record and result delivery", async () => {
  const { report, events, branch, revision, note, receipt, trace } = await loadNativeRun();
  const wrongTags = [first, boundary + "]}]"];
  assert.deepEqual(note.tags, wrongTags);
  assert.equal(note.tags[1].length, 19);
  assert.deepEqual(codepoints(note.tags[1]), [...codepoints(boundary), 93, 125, 93]);
  assert.equal(note.content, expectedContent);
  assert.equal(note.origin, "worker_remember");
  assert.equal(note.type, "info");
  assert.equal(note.trust, "unverified");
  assert.equal(note.lifecycle, "active");
  assert.deepEqual(note.scope, { kind: "worker", workerId: branch.workerId });
  assert.equal(note.createdByWorkerId, branch.workerId);
  assert.equal(note.sourceTaskId, report.taskSha256);
  assert.equal(note.recordSha256, unsignedHash(note));
  assert.equal(note.contentSha256, digest(expectedContent));
  assert.equal(receipt.recordSha256, unsignedHash(receipt));
  assert.equal(receipt.sourceRecordSha256, note.recordSha256);
  assert.equal(receipt.outcome, "COMMITTED");
  for (const [key, value] of Object.entries({ runId: report.runId, treeId: "T1", branchId: "A", revisionId: "A2",
    revisionUid: revision.uid, rememberId: "T1/A2/remember/1", toolCallId: receipt.toolCallId })) {
    assert.equal(note.provenance[key], value);
    assert.equal(receipt[key], value);
  }
  assert.equal(note.provenance.artifactSha256, null);
  assert.equal(note.provenance.checkEvidenceSha256, null);
  assert.deepEqual(events.filter(event => event.type === "memory_created" && event.record.id === note.id).map(event => event.record), [note]);
  const committed = events.filter(event => event.type === "memory_remember" && event.rememberId === receipt.rememberId);
  assert.equal(committed.length, 1);
  for (const key of Object.keys(receipt)) assert.deepEqual(committed[0][key], receipt[key]);
  const calls = trace.requests.flatMap(actualCalls);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].id, receipt.toolCallId);
  assert.equal(calls[0].name, "memory_remember");
  assert.deepEqual(calls[0].parsed, { content: expectedContent, tags: wrongTags });
  assert.deepEqual(trace.requests[0].payload.tools[0].function.parameters, schema);
  const starts = trace.events.filter(event => event.type === "tool_execution_start");
  assert.equal(starts.length, 1);
  assert.equal(starts[0].toolName, "memory_remember");
  assert.deepEqual(starts[0].args, calls[0].parsed);
  const sdkCall = trace.events.filter(event => event.type === "message_end").flatMap(event => event.message.content)
    .find(item => item.type === "toolCall" && item.id === receipt.toolCallId);
  assert.deepEqual(sdkCall.arguments, calls[0].parsed);
  const native = trace.events.find(event => event.type === "tool_execution_end" && event.toolName === "memory_remember");
  assert.equal(native.isError, false);
  assert.deepEqual(native.result.details, { rememberId: receipt.rememberId, memoryId: note.id });
  const text = "Remembered unverified private note: " + note.id;
  assert.equal(textContent(native.result), text);
  assert.ok(trace.requests.some(request => request.responseStatus === 200 && request.chunks.length > 0
    && request.payload.messages.some(message => message.role === "tool" && message.tool_call_id === receipt.toolCallId
      && textContent(message) === text)), "Actual native saved-note result reaches a later successful provider request");
  assert.ok(trace.requests.flatMap(request => request.payload.messages).filter(message => message.role === "tool"
    && message.tool_call_id === receipt.toolCallId).every(message => textContent(message) === text));
  assert.throws(() => assert.deepEqual(note.tags, expectedAuthoredTags), { code: "ERR_ASSERTION" });
  assert.throws(() => assert.deepEqual(calls[0].parsed.tags, expectedAuthoredTags), { code: "ERR_ASSERTION" },
    "The isolated16literal gate rejects the actual19character value already present upstream");
});

test("the full failed whitespace branch has no recall, forget, repair or verified authority and strict inspection rejects it", async () => {
  const { directory, report, traces, branch, revision, note, trace } = await loadNativeRun();
  assert.equal(report.status, "VERIFIED_CANDIDATE");
  assert.equal(branch.status, "FAILED");
  assert.equal(branch.terminalRevisionId, "A2");
  assert.equal(revision.workerStatus, "FAILED");
  assert.equal(revision.status, "REJECTED");
  assert.equal(revision.acceptanceStatus, "REJECTED");
  assert.deepEqual(revision.memoryRecalls, []);
  assert.deepEqual(report.memoryForgets, []);
  assert.deepEqual(trace.events.filter(event => event.type === "tool_execution_start").map(event => event.toolName), ["memory_remember"]);
  for (const item of branch.revisions) {
    assert.equal(item.checks.status, "FAIL");
    assert.equal(item.checks.exitCode, 1);
    assert.equal(item.verdict.decision, "REJECT");
    assert.equal(item.verifierRecord.decision, "REJECT");
  }
  assert.equal(revision.workspaceContinuityVerified, true);
  assert.equal(revision.artifactSha256, branch.revisions[0].artifactSha256);
  assert.equal(revision.artifactSha256, revision.parentArtifactSha256);
  assert.equal(await readFile(path.join(resolveHistoricalArtifactPath(revision.workspace), "solution.py"), "utf8"),
    await readFile(path.join(resolveHistoricalArtifactPath(branch.revisions[0].workspace), "solution.py"), "utf8"));
  assert.ok(report.verifiedMemory.every(record => record.source.branchId !== "A"));
  assert.ok(!report.memoryRecords.some(record => record.trust === "verified"
    && (record.provenance.branchId === "A" || record.provenance.sourceMemoryId === note.id)));
  for (const other of traces.filter(item => item.identity.role !== "worker")) for (const request of other.requests) {
    assert.ok(!(request.payload.tools || []).some(tool => ["memory_remember", "memory_recall", "memory_forget"].includes(tool.function?.name)));
    for (const message of request.payload.messages.filter(item => ["system", "user"].includes(item.role))) {
      assert.ok(!textContent(message).includes(note.id) && !textContent(message).includes(note.content),
        "Private authored evidence does not leak into planner/verifier controller contexts");
    }
  }
  await assert.rejects(inspectWorkerTagsRun(directory, evidenceDir),
    error => error.code === "ERR_ASSERTION" && error.actual === "FAILED" && error.expected === "SOLVED",
  "Full inspection rejects absent A2 repair/acceptance before tags; the preceding test isolates the native literal mismatch");
});

async function fingerprint(directory) {
  const hash = createHash("sha256");
  async function visit(current) {
    for (const name of (await readdir(current)).sort()) {
      const file = path.join(current, name), info = await lstat(file);
      assert.ok(info.isDirectory() || info.isFile());
      hash.update(JSON.stringify([path.relative(directory, file), info.mode & 0o777,
        info.isDirectory() ? "dir" : "file", info.isFile() ? info.size : 0]) + "\n");
      if (info.isDirectory()) await visit(file);
      else hash.update(await readFile(file));
    }
  }
  await visit(directory);
  return hash.digest("hex");
}

test("separate C1 acceptance waits for all terminal branches and binds unchanged independently replayed champion/check hashes", async () => {
  const { directory, report, events, traces, tree } = await loadNativeRun();
  assert.deepEqual(tree.branches.map(branch => [branch.id, branch.status]),
    [["A", "FAILED"], ["B", "STAGNATED"], ["C", "SOLVED"], ["D", "SOLVED"]]);
  const ended = events.map((event, index) => ({ event, index })).filter(item => item.event.type === "branch_end");
  assert.equal(ended.length, 4);
  assert.deepEqual(ended.map(item => [item.event.treeId, item.event.branchId]).sort(), [["T1", "A"], ["T1", "B"], ["T1", "C"], ["T1", "D"]]);
  for (const { event } of ended) {
    const branch = tree.branches.find(item => item.id === event.branchId);
    assert.equal(event.status, branch.status);
    assert.equal(event.terminalRevisionId, branch.revisions.at(-1).id);
  }
  const boards = events.map((event, index) => ({ event, index })).filter(item => item.event.type === "evidence_board_finalized");
  const selections = events.map((event, index) => ({ event, index })).filter(item => item.event.type === "tree_champion_selected");
  assert.equal(boards.length, 1);
  assert.equal(selections.length, 1);
  assert.ok(ended.every(item => item.index < boards[0].index) && boards[0].index < selections[0].index);
  assert.equal(tree.boardFinalized, true);
  assert.deepEqual(tree.evidenceBoard.map(row => row.branchId), ["A", "B", "C", "D"]);
  const eligible = tree.evidenceBoard.filter(row => row.branchStatus === "SOLVED" && row.terminalStatus === "ACCEPTED"
    && row.terminalChecks.status === "PASS" && row.terminalDecision === "ACCEPT");
  assert.deepEqual(eligible.map(row => row.terminalRevisionUid), ["T1/C1", "T1/D1"]);
  assert.equal(eligible[0].terminalRevisionUid, report.champion.revisionUid);
  assert.deepEqual([selections[0].event.treeId, selections[0].event.branchId, selections[0].event.revisionId], ["T1", "C", "C1"]);
  assert.equal(selections[0].event.artifactSha256, report.champion.sha256);
  const revision = tree.branches.find(branch => branch.id === "C").revisions.at(-1);
  assert.equal(revision.uid, "T1/C1");
  assert.equal(revision.checks.status, "PASS");
  assert.match(revision.checks.stdout, /PASS 116\/116/);
  assert.equal(revision.verdict.decision, "ACCEPT");
  assert.deepEqual(revision.verifierRecord.identity, { treeId: "T1", branchId: "C", revisionId: "C1" });
  assert.equal(revision.verifierRecord.artifactSha256, revision.artifactSha256);
  assert.equal(revision.checks.artifactSha256, revision.artifactSha256);
  assert.equal(report.champion.sha256, revision.artifactSha256);
  const verifier = traces.filter(trace => trace.identity.role === "verifier" && trace.identity.branch === "C" && trace.identity.revision === "C1")
    .flatMap(trace => {
      const outcomes = trace.events.filter(event => event.type === "message_end" && event.message?.role === "assistant");
      return trace.requests.map((request, index) => ({ request, outcome: outcomes[index]?.message }));
    }).filter(item => item.request.responseStatus === 200 && item.outcome && item.outcome.stopReason !== "error")
    .sort((left, right) => left.outcome.timestamp - right.outcome.timestamp).at(-1);
  assert.ok(verifier);
  const raw = verifier.request.chunks.flatMap(chunk => chunk.choices || []).map(choice => choice.delta?.content || "").join("");
  assert.equal(raw, textContent(verifier.outcome));
  for (const line of ["DECISION: ACCEPT", "TREE: T1", "BRANCH: C", "REVISION: C1", "ARTIFACT_SHA256: " + revision.artifactSha256]) {
    assert.ok(raw.split(/\r?\n/).includes(line));
  }
  const replay = JSON.parse(await readFile(path.join(directory, "champion-replay.json"), "utf8"));
  assert.equal(replay.acceptance, "PASS");
  assert.equal(replay.exitCode, 0);
  assert.match(replay.stdout, /PASS 116\/116/);
  assert.deepEqual(replay.hashesBefore, replay.hashesAfter);
  assert.equal(replay.hashesAfter.champion, report.champion.sha256);
  assert.equal(replay.hashesAfter.checks, report.check.sha256);
  const temporary = await mkdtemp(path.join(os.tmpdir(), "pi-whitespace-probe-mode-copy-"));
  try {
    const champion = await copyHistoricalArtifactForTest(path.join(directory, "run/champion"),
      path.join(temporary, "champion"));
    const checks = await copyHistoricalArtifactForTest(path.join(directory, "run/checks"),
      path.join(temporary, "checks"));
    assert.equal(await fingerprint(champion), report.champion.sha256);
    assert.equal(await fingerprint(checks), report.check.sha256);
  } finally { await rm(temporary, { recursive: true, force: true }); }
  assert.equal(replay.argv[replay.argv.indexOf("--network") + 1], "none");
  assert.ok(replay.argv.includes("--read-only"));
  const sourceHash = (await readFile(path.join(evidenceDir, "runtime.sha256"), "utf8")).trim().split(/\s+/)[0];
  assert.equal(digest(await readFile(path.join(evidenceDir, "runtime.source.txt"))), sourceHash);
  assert.equal(replay.runtimeSha256, sourceHash);
  assert.notEqual(digest(await readFile(path.join(root, "pi_swarm.mjs"))), sourceHash,
    "the historical whitespace receipt and current engineering runtime are separate source identities");
});

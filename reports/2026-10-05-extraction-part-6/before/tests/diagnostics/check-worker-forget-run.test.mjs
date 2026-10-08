import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { inspectWorkerForgetRun } from "./check-worker-forget-run.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sourceDir = path.join(root, "reports/2026-10-05-extraction-part-5");
const liveDir = path.join(sourceDir, "live-preflight");
const digest = value => createHash("sha256").update(value).digest("hex");
const unsignedHash = record => { const { recordSha256, ...unsigned } = record; return digest(JSON.stringify(unsigned)); };

// Mutate copies of actual retained evidence; original runtime/artifact files are
// never edited. Absolute workspace paths remain read-only references.
async function rejectsCopy(mutate, expected) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "pi-forget-inspector-"));
  try {
    const copy = path.join(temporary, "evidence");
    await cp(liveDir, copy, { recursive: true });
    const reportPath = path.join(copy, "run/run.json");
    const eventsPath = path.join(copy, "run/events.jsonl");
    const report = JSON.parse(await readFile(reportPath, "utf8"));
    const events = (await readFile(eventsPath, "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const traces = await Promise.all((await readdir(path.join(copy, "trace"))).filter(name => name.endsWith(".json"))
      .map(async name => ({ name, value: JSON.parse(await readFile(path.join(copy, "trace", name), "utf8")) })));
    const trace = traces.find(item => item.value.identity.role === "worker" && item.value.identity.revision === "A2").value;
    await mutate({ report, events, trace, traces, copy });
    await writeFile(reportPath, JSON.stringify(report));
    await writeFile(eventsPath, events.map(item => JSON.stringify(item)).join("\n") + "\n");
    for (const item of traces) await writeFile(path.join(copy, "trace", item.name), JSON.stringify(item.value));
    await assert.rejects(inspectWorkerForgetRun(copy, sourceDir), expected);
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

test("the frozen live preflight satisfies F6 with native forgetting, real repair and fresh exact verification", async () => {
  const result = await inspectWorkerForgetRun(liveDir, sourceDir);
  assert.equal(result.acceptance, "PASS");
  assert.equal(result.sourceSha256, "07265e83bac4e2f26b5b24e74a2b4f71571c762deec7effcd8c1e6e5357fcf22");
  assert.equal(result.nativeProviderWireVerified, true);
  assert.equal(result.immutableMemoryCreationEvents, true);
  assert.equal(result.selectionAfterAllTerminal, true);
  assert.equal(result.transitions.length, 1);
  assert.equal(result.transitions[0].revisionUid, "T1/A2");
  assert.equal(result.privateCounts.find(item => item.branchId === "A").active, 3);
});

test("a solution native call ID cannot borrow another write's success", async () => {
  await rejectsCopy(({ trace }) => {
    const actual = trace.requests.flatMap(request => request.payload.messages)
      .find(message => message.role === "tool" && message.content === "Successfully wrote to solution.py");
    assert.ok(actual);
    let changed = false;
    for (const request of trace.requests) for (const chunk of request.chunks) for (const choice of chunk.choices || []) {
      for (const call of choice.delta?.tool_calls || []) {
        if (call.id === actual.tool_call_id) {
          call.id += "-tampered"; changed = true;
        }
      }
    }
    assert.equal(changed, true, "Actual retained solution write was targeted");
  }, /Real native write\/edit must repair/);
});

test("an errored solution write cannot borrow the successful answer write", async () => {
  await rejectsCopy(({ trace }) => {
    const result = trace.events.find(event => event.type === "tool_execution_end" && event.toolName === "write"
      && event.result.content[0].text === "Successfully wrote to solution.py");
    assert.ok(result);
    result.isError = true;
    assert.ok(trace.events.some(event => event.type === "tool_execution_end" && event.toolName === "write" && !event.isError));
  }, /Real native write\/edit must repair/);
});

test("a missing SDK token measurement cannot count as measured zero", async () => {
  await rejectsCopy(({ trace, report }) => {
    const outcome = trace.events.find(event => event.type === "message_end" && event.message?.role === "assistant");
    report.usage.tokens.total -= outcome.message.usage.totalTokens;
    delete outcome.message.usage;
  }, /Complete token totals require actual finite SDK measurements/);
});

test("a tool result appearing only in a failed provider request is not confirmed delivery", async () => {
  await rejectsCopy(({ report, trace }) => {
    const callId = report.trees[0].branches[0].revisions[1].memoryRecalls[1].toolCallId;
    const index = trace.requests.findIndex(request => request.payload.messages.some(message => message.tool_call_id === callId));
    assert.ok(index >= 0 && index < trace.requests.length - 1);
    for (const request of trace.requests.slice(index + 1)) {
      request.payload.messages = request.payload.messages.filter(message => message.tool_call_id !== callId);
    }
    trace.requests[index].responseStatus = null;
    trace.requests[index].chunks = [];
    const outcome = trace.events.filter(event => event.type === "message_end" && event.message?.role === "assistant")[index];
    outcome.message.stopReason = "error";
    outcome.message.errorMessage = "Diagnostic copy: provider failed before response hook";
  }, /Native result reaches an actual successful later provider request/);
});

test("a rehashed forget ledger cannot replace the immutable source hash", async () => {
  await rejectsCopy(({ report, events }) => {
    const action = report.memoryForgets[0];
    action.sourceRecordSha256 = "0".repeat(64);
    action.recordSha256 = unsignedHash(action);
    Object.assign(events.find(event => event.type === "memory_forgotten"), action);
  }, /Expected values to be strictly equal/);
});

test("rehashing rewritten source content cannot change its creation history", async () => {
  await rejectsCopy(({ report }) => {
    const source = report.memoryRecords.find(record => record.id === report.memoryForgets[0].memoryId);
    source.content += "\nTampered creation content.";
    source.contentSha256 = digest(source.content);
    source.recordSha256 = unsignedHash(source);
  }, /Forgetting preserves creation content, identity and hashes/);
});

test("saved recall receipts alone cannot establish native provider delivery", async () => {
  await rejectsCopy(({ report, trace }) => {
    const callId = report.trees[0].branches[0].revisions[1].memoryRecalls[1].toolCallId;
    for (const request of trace.requests) request.payload.messages = request.payload.messages
      .filter(message => message.tool_call_id !== callId);
  }, /Native result reaches an actual successful later provider request/);
});

test("consistent foreign recall bytes and receipts cannot cross worker ownership", async () => {
  await rejectsCopy(({ report, trace, events }) => {
    const revision = report.trees[0].branches[0].revisions[1];
    const receipt = revision.memoryRecalls[1];
    const foreign = report.memoryRecords.find(record => record.type === "info" && record.scope.kind === "worker"
      && record.provenance.branchId === "B");
    assert.ok(foreign && receipt.snapshotMemoryIds.includes(foreign.id));
    const first = trace.events.find(event => event.type === "tool_execution_end" && event.toolName === "memory_recall"
      && event.result.details.recallId === revision.memoryRecalls[0].recallId).result.content[0].text;
    const record = { memory_id: foreign.id, type: "info", scope: "worker", trust: "unverified", content: foreign.content };
    const text = first.slice(0, first.indexOf("MEMORY RECORDS:\n") + "MEMORY RECORDS:\n".length)
      + JSON.stringify(record) + "\nEND MEMORY REFERENCE DATA";
    receipt.suppliedIds = [foreign.id];
    receipt.eligibleMemoryIds = [foreign.id];
    receipt.contextUtf8Bytes = Buffer.byteLength(text);
    receipt.promptSectionSha256 = receipt.returnedTextSha256 = digest(text);
    receipt.omitted = receipt.omitted.filter(item => item.id !== foreign.id);
    Object.assign(events.find(event => event.type === "memory_recall" && event.recallId === receipt.recallId), receipt);
    trace.events.find(event => event.type === "tool_execution_end" && event.toolName === "memory_recall"
      && event.result.details.recallId === receipt.recallId).result.content[0].text = text;
    for (const request of trace.requests) for (const message of request.payload.messages) {
      if (message.role === "tool" && message.tool_call_id === receipt.toolCallId) message.content = text;
    }
  }, /Recall supplies only the caller's private records/);
});

const identityControls = [
  ["a foreign parent revision", report => { report.trees[0].branches[0].revisions[1].parentRevisionUid = "T1/B1"; },
    /Expected values to be strictly equal/],
  ["foreign check identity", report => { report.trees[0].branches[0].revisions[1].checks.identity.branchId = "B"; },
    /Expected values to be strictly deep-equal/],
  ["stale artifact approval", report => {
    report.trees[0].branches[0].revisions[1].verifierRecord.artifactSha256 = report.trees[0].branches[0].revisions[0].artifactSha256;
  }, /Fresh acceptance binds the exact checked artifact/],
  ["a foreign tree champion", report => { report.champion.treeId = "T2"; }, /Expected values to be strictly equal/],
];
for (const [label, mutate, expected] of identityControls) test("the inspector rejects " + label, async () => {
  await rejectsCopy(({ report }) => mutate(report), expected);
});

test("champion selection cannot precede the completed evidence board", async () => {
  await rejectsCopy(({ events }) => {
    const selection = events.splice(events.findIndex(event => event.type === "tree_champion_selected"), 1)[0];
    events.splice(events.findIndex(event => event.type === "evidence_board_finalized"), 0, selection);
  }, /Selection waits for all four terminal branches/);
});

test("an independent replay hash change invalidates exported champion evidence", async () => {
  await rejectsCopy(async ({ copy }) => {
    const file = path.join(copy, "champion-replay.json");
    const replay = JSON.parse(await readFile(file, "utf8"));
    replay.hashesAfter.champion = "0".repeat(64);
    await writeFile(file, JSON.stringify(replay));
  }, /Expected values to be strictly equal/);
});

test("a stale actual verifier approval cannot borrow the current report ACCEPT", async () => {
  await rejectsCopy(({ report, traces }) => {
    const verifier = traces.find(item => item.value.identity.role === "verifier" && item.value.identity.revision === "A2").value;
    const current = report.trees[0].branches[0].revisions[1], first = report.trees[0].branches[0].revisions[0];
    const stale = text => text.replace("REVISION: A2", "REVISION: A1").replace(current.artifactSha256, first.artifactSha256);
    for (const request of verifier.requests) for (const chunk of request.chunks) for (const choice of chunk.choices || []) {
      if (choice.delta?.content) choice.delta.content = stale(choice.delta.content);
    }
    for (const event of verifier.events) if (event.type === "message_end" && event.message?.role === "assistant") {
      for (const content of event.message.content) if (content.type === "text") content.text = stale(content.text);
    }
  }, /Actual selected verifier verdict binds the exact recorded acceptance/);
});

test("the selected verifier must actually receive the current revision prompt", async () => {
  await rejectsCopy(({ traces }) => {
    const verifier = traces.find(item => item.value.identity.role === "verifier" && item.value.identity.revision === "A2").value;
    for (const request of verifier.requests) for (const message of request.payload.messages) if (message.role === "user") {
      for (const content of message.content) if (content.type === "text") content.text = content.text.replace("REVISION ID: A2", "REVISION ID: A1");
    }
  }, /Actual selected verifier prompt identifies the exact current revision/);
});

test("four terminal events cannot substitute a duplicated branch identity", async () => {
  await rejectsCopy(({ events }) => {
    events.find(event => event.type === "branch_end" && event.branchId === "C").branchId = "A";
  }, /Terminal events identify all four distinct branches/);
});

test("the actual selection event must identify the recorded champion", async () => {
  await rejectsCopy(({ events }) => {
    events.find(event => event.type === "tree_champion_selected").revisionId = "A1";
  }, /Selection event identifies the exact recorded champion/);
});

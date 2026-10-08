import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { inspectWorkerRememberRun } from "./check-worker-remember-run.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const liveDir = path.resolve(process.env.PI_SWARM_REMEMBER_EVIDENCE_DIR
  || path.join(root, "reports/2026-10-05-extraction-part-6/live-preflight"));
const sourceDir = path.resolve(process.env.PI_SWARM_REMEMBER_SOURCE_DIR || path.dirname(liveDir));
const digest = value => createHash("sha256").update(value).digest("hex");
const unsignedHash = record => { const { recordSha256, ...unsigned } = record; return digest(JSON.stringify(unsigned)); };
const textContent = value => typeof value.content === "string" ? value.content
  : (value.content || []).map(item => item.text || "").join("");

function solutionCall(trace) {
  for (const request of trace.requests) {
    const calls = new Map();
    for (const chunk of request.chunks) for (const choice of chunk.choices || []) {
      for (const part of choice.delta?.tool_calls || []) {
        const call = calls.get(part.index) || { id: "", name: "", arguments: "" };
        if (part.id) call.id = part.id;
        call.name += part.function?.name || "";
        call.arguments += part.function?.arguments || "";
        calls.set(part.index, call);
      }
    }
    for (const call of calls.values()) if (["write", "edit"].includes(call.name)) {
      try { call.arguments = JSON.parse(call.arguments); } catch { continue; }
      if (path.basename(call.arguments.path || "") === "solution.py"
        && trace.requests.some(turn => turn.payload.messages.some(message => message.role === "tool"
          && message.tool_call_id === call.id && textContent(message).includes("solution.py")))) return call;
    }
  }
  assert.fail("Actual retained solution write/edit must exist");
}

// Mutate copies of actual retained evidence; original runtime/artifact files are
// never edited. Absolute workspace paths remain read-only references.
async function rejectsCopy(mutate, expected) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "pi-remember-inspector-"));
  try {
    const copy = path.join(temporary, "evidence");
    await cp(liveDir, copy, { recursive: true });
    const reportPath = path.join(copy, "run/run.json");
    const eventsPath = path.join(copy, "run/events.jsonl");
    const report = JSON.parse(await readFile(reportPath, "utf8"));
    const events = (await readFile(eventsPath, "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const traces = await Promise.all((await readdir(path.join(copy, "trace"))).filter(name => name.endsWith(".json"))
      .map(async name => ({ name, value: JSON.parse(await readFile(path.join(copy, "trace", name), "utf8")) })));
    const trace = traces.find(item => item.value.identity.role === "worker" && item.value.identity.revision === "A2"
      && item.value.events.some(event => event.type === "tool_execution_end" && event.toolName === "memory_remember"
        && !event.isError)).value;
    await mutate({ report, events, trace, traces, copy });
    await writeFile(reportPath, JSON.stringify(report));
    await writeFile(eventsPath, events.map(item => JSON.stringify(item)).join("\n") + "\n");
    for (const item of traces) await writeFile(path.join(copy, "trace", item.name), JSON.stringify(item.value));
    await assert.rejects(inspectWorkerRememberRun(copy, sourceDir), expected);
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

test("the frozen live preflight satisfies R6 with native authoring, real repair and fresh exact verification", async () => {
  const result = await inspectWorkerRememberRun(liveDir, sourceDir);
  assert.equal(result.acceptance, "PASS");
  assert.equal(result.sourceSha256, (await readFile(path.join(sourceDir, "runtime.sha256"), "utf8")).trim().split(/\s+/)[0]);
  assert.equal(result.nativeProviderWireVerified, true);
  assert.equal(result.immutableMemoryCreationEvents, true);
  assert.equal(result.immutableAuthoringReceipts, true);
  assert.ok(result.authoredNoteCount > 0);
  assert.equal(result.selectionAfterAllTerminal, true);
  assert.ok(result.transitions.length > 0);
  assert.equal(result.transitions[0].revisionUid, "T1/A2");
  assert.ok(result.transitions[0].rememberId.startsWith("T1/A2/remember/"));
});

test("a solution native call ID cannot borrow another write's success", async () => {
  await rejectsCopy(({ trace }) => {
    const actual = solutionCall(trace);
    let changed = false;
    for (const request of trace.requests) for (const chunk of request.chunks) for (const choice of chunk.choices || []) {
      for (const call of choice.delta?.tool_calls || []) {
        if (call.id === actual.id) {
          call.id += "-tampered"; changed = true;
        }
      }
    }
    assert.equal(changed, true, "Actual retained solution write was targeted");
  }, /Real native write\/edit must repair/);
});

test("an errored solution write cannot borrow the successful answer write", async () => {
  await rejectsCopy(({ trace }) => {
    const results = trace.events.filter(event => event.type === "tool_execution_end" && ["write", "edit"].includes(event.toolName)
      && textContent(event.result).includes("solution.py"));
    assert.ok(results.length > 0);
    for (const result of results) result.isError = true;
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
    assert.ok(foreign);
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

function authoredNote(report) {
  const note = report.memoryRecords.find(record => record.origin === "worker_remember"
    && record.provenance.revisionUid === "T1/A2");
  assert.ok(note);
  const revision = report.trees[0].branches.find(branch => branch.id === "A").revisions.find(item => item.id === "A2");
  const receipt = revision.memoryRemembers.find(item => item.memoryId === note.id);
  assert.ok(receipt);
  return { note, revision, receipt };
}

// Keep source/event/receipt/action hashes mutually consistent so these attacks
// challenge controller authority and native bytes beyond simple hash damage.
function resealNote(report, events, note, receipt) {
  note.contentSha256 = digest(note.content);
  note.recordSha256 = unsignedHash(note);
  receipt.sourceRecordSha256 = note.recordSha256;
  receipt.recordSha256 = unsignedHash(receipt);
  events.find(event => event.type === "memory_created" && event.record.id === note.id).record = structuredClone(note);
  Object.assign(events.find(event => event.type === "memory_remember" && event.rememberId === receipt.rememberId), receipt);
  const action = report.memoryForgets.find(item => item.memoryId === note.id);
  if (action) {
    action.sourceRecordSha256 = note.recordSha256;
    action.recordSha256 = unsignedHash(action);
    Object.assign(events.find(event => event.type === "memory_forgotten" && event.forgetId === action.forgetId), action);
  }
}

test("a private authored note cannot survive a missing authoring receipt", async () => {
  await rejectsCopy(({ report }) => {
    authoredNote(report).revision.memoryRemembers = [];
  }, /The real model must author a native private note|strictly equal/);
});

test("a rehashed authoring receipt cannot replace its source hash", async () => {
  await rejectsCopy(({ report, events }) => {
    const { receipt } = authoredNote(report);
    receipt.sourceRecordSha256 = "0".repeat(64);
    receipt.recordSha256 = unsignedHash(receipt);
    Object.assign(events.find(event => event.type === "memory_remember" && event.rememberId === receipt.rememberId), receipt);
  }, /Expected values to be strictly equal/);
});

test("a rehashed current note cannot borrow completed artifact authority", async () => {
  await rejectsCopy(({ report, events }) => {
    const { note, revision, receipt } = authoredNote(report);
    note.provenance.artifactSha256 = revision.artifactSha256;
    note.provenance.checkEvidenceSha256 = report.check.sha256;
    resealNote(report, events, note, receipt);
  }, /Authored reference text has no final-artifact authority/);
});

test("rewritten creation and receipts cannot change actual native remember content", async () => {
  await rejectsCopy(({ report, events }) => {
    const { note, receipt } = authoredNote(report);
    note.content += " Tampered remembered text.";
    resealNote(report, events, note, receipt);
  }, /Expected values to be strictly equal/);
});

test("consistent source hashes cannot give an authored note foreign worker scope", async () => {
  await rejectsCopy(({ report, events }) => {
    const { note, receipt } = authoredNote(report);
    note.scope.workerId = report.trees[0].branches.find(branch => branch.id === "B").workerId;
    resealNote(report, events, note, receipt);
  }, /Expected values to be strictly deep-equal/);
});

test("a manual note cannot become a verified promotion source", async () => {
  await rejectsCopy(({ report, events }) => {
    const { note } = authoredNote(report);
    const fact = report.memoryRecords.find(record => record.scope.kind === "global"
      && record.provenance.revisionUid === "T1/A2");
    assert.ok(fact);
    fact.provenance.sourceMemoryId = note.id;
    fact.recordSha256 = unsignedHash(fact);
    events.find(event => event.type === "memory_created" && event.record.id === fact.id).record = structuredClone(fact);
  }, /Authored notes cannot become verified promotion sources/);
});

test("remember wire arguments require a real native SDK callback start", async () => {
  await rejectsCopy(({ report, trace }) => {
    const removed = trace.events.filter(event => event.type === "tool_execution_start" && event.toolName === "memory_remember").length;
    assert.ok(removed > 0);
    trace.events = trace.events.filter(event => !(event.type === "tool_execution_start" && event.toolName === "memory_remember"));
    report.usage.toolCalls -= removed;
  }, /Native remember wire arguments reach an actual SDK callback/);
});

test("a committed receipt cannot borrow an errored remember result", async () => {
  await rejectsCopy(({ trace }) => {
    for (const event of trace.events) if (event.type === "tool_execution_end" && event.toolName === "memory_remember") event.isError = true;
  }, /Every committed note has actual native SDK success evidence/);
});

test("a committed remember receipt requires successful later provider delivery", async () => {
  await rejectsCopy(({ report, trace }) => {
    const { receipt } = authoredNote(report);
    for (const request of trace.requests) request.payload.messages = request.payload.messages
      .filter(message => message.tool_call_id !== receipt.toolCallId);
  }, /Native result reaches an actual successful later provider request/);
});

test("the verifier cannot receive private authored note data in an otherwise exact review prompt", async () => {
  await rejectsCopy(({ report, traces }) => {
    const { note } = authoredNote(report);
    const verifier = traces.find(item => item.value.identity.role === "verifier" && item.value.identity.revision === "A2").value;
    for (const request of verifier.requests) {
      const message = request.payload.messages.find(item => item.role === "user"
        && textContent(item).startsWith("You are an independent read-only verifier for one exact swarm revision."));
      assert.ok(message);
      const leaked = "\nAUTHORED PRIVATE NOTE:\n" + note.id + "\n" + note.content;
      if (typeof message.content === "string") message.content += leaked;
      else message.content.push({ type: "text", text: leaked });
    }
  }, /Planner and verifier controller contexts cannot receive authored private note IDs or content/);
});

test("the planner cannot receive private authored note data in controller context", async () => {
  await rejectsCopy(({ report, traces }) => {
    const { note } = authoredNote(report);
    const planner = traces.find(item => item.value.identity.role === "planner").value;
    const message = planner.requests[0].payload.messages.find(item => item.role === "user");
    assert.ok(message);
    if (typeof message.content === "string") message.content += "\n" + note.id + "\n" + note.content;
    else message.content.push({ type: "text", text: "\n" + note.id + "\n" + note.content });
  }, /Planner and verifier controller contexts cannot receive authored private note IDs or content/);
});

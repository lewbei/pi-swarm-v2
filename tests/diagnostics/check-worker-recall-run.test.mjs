import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { inspectWorkerRecallRun } from "./check-worker-recall-run.mjs";

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = path.join(project, "reports/2026-10-05-extraction-part-4");
const live = path.join(source, "live");
const digest = value => createHash("sha256").update(value).digest("hex");
const json = async file => JSON.parse(await readFile(file, "utf8"));

async function changedCopy(change, message) {
  const copy = await mkdtemp(path.join(os.tmpdir(), "pi-worker-recall-inspector-"));
  try {
    await cp(path.join(live, "run"), path.join(copy, "run"), { recursive: true });
    await cp(path.join(live, "trace"), path.join(copy, "trace"), { recursive: true });
    const reportFile = path.join(copy, "run/run.json");
    const report = await json(reportFile);
    const eventFile = path.join(copy, "run/events.jsonl");
    const events = (await readFile(eventFile, "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const traceFiles = (await readdir(path.join(copy, "trace"))).filter(name => name.endsWith(".json"))
      .map(name => path.join(copy, "trace", name));
    const traces = await Promise.all(traceFiles.map(json));
    await change({ report, events, traces });
    await writeFile(reportFile, JSON.stringify(report));
    await writeFile(eventFile, events.map(event => JSON.stringify(event)).join("\n") + "\n");
    for (const [index, file] of traceFiles.entries()) await writeFile(file, JSON.stringify(traces[index]));
    await assert.rejects(inspectWorkerRecallRun(copy, source), error =>
      error.code === "ERR_ASSERTION" && message.test(error.message));
  } finally {
    await rm(copy, { recursive: true, force: true });
  }
}

function continuingRecall(fixture) {
  const branch = fixture.report.trees[0].branches.find(item => item.id === "A");
  const revision = branch.revisions.find(item => item.id === "A2");
  assert.ok(revision, "Saved live evidence requires actual continuing A2");
  const receipt = revision.memoryRecalls.find(item => item.suppliedIds.length > 0);
  assert.ok(receipt, "Saved live A2 requires a nonempty own-note recall");
  const trace = fixture.traces.find(item => item.identity.role === "worker"
    && item.identity.tree === revision.treeId && item.identity.revision === revision.id
    && item.events.some(event => event.result?.details?.recallId === receipt.recallId));
  assert.ok(trace);
  const result = trace.events.find(event => event.type === "tool_execution_end"
    && event.toolName === "memory_recall" && event.result?.details?.recallId === receipt.recallId);
  assert.ok(result && !result.isError);
  return { branch, revision, receipt, trace, result };
}

test("recorded real Pi SDK recall and controlled repair pass independent acceptance", async () => {
  const result = await inspectWorkerRecallRun(live, source);
  assert.equal(result.acceptance, "PASS");
  assert.ok(result.recalls.some(item => item.revisionUid === "T1/A2" && item.suppliedIds.length > 0));
  assert.equal(result.immutableMemoryEvents, true);
  assert.equal(result.selectionAfterAllTerminal, true);
  assert.equal(result.championCopyMatches, true);
  assert.equal(result.branches.length, 4);
});

test("correct receipts without actual native result delivery fail closed", async () => {
  await changedCopy(fixture => {
    const { receipt, trace } = continuingRecall(fixture);
    for (const request of trace.requests) {
      if (request.payload) request.payload.messages = request.payload.messages.filter(message =>
        !(message.role === "tool" && message.tool_call_id === receipt.toolCallId));
    }
  }, /Native tool output must return to a subsequent actual provider request/);
});

test("a changed receipt hash cannot authorize actual returned memory bytes", async () => {
  await changedCopy(fixture => {
    continuingRecall(fixture).receipt.returnedTextSha256 = "0".repeat(64);
  }, /Expected values to be strictly equal/);
});

test("fresh hashes and delivery cannot authorize a sibling private memory ID", async () => {
  await changedCopy(fixture => {
    const { receipt, trace, result } = continuingRecall(fixture);
    const foreign = fixture.report.memoryRecords.find(record => record.scope.kind === "worker"
      && record.provenance.treeId === "T1" && record.provenance.branchId === "B" && record.type === "episode");
    assert.ok(foreign, "Positive foreign-ID control needs a real sibling record");
    const oldId = receipt.suppliedIds[0];
    const oldText = result.result.content.map(item => item.text || "").join("");
    const newText = oldText.split("\n").map(line => {
      if (!line.startsWith('{"memory_id":')) return line;
      const entry = JSON.parse(line);
      return entry.memory_id !== oldId ? line : JSON.stringify({ memory_id: foreign.id,
        type: foreign.type, scope: "worker", trust: "unverified", content: foreign.content });
    }).join("\n");
    assert.notEqual(newText, oldText);
    receipt.suppliedIds = receipt.suppliedIds.map(id => id === oldId ? foreign.id : id);
    receipt.returnedTextSha256 = digest(newText);
    receipt.promptSectionSha256 = digest(newText);
    receipt.contextUtf8Bytes = Buffer.byteLength(newText, "utf8");
    result.result.content = [{ type: "text", text: newText }];
    for (const request of trace.requests) {
      for (const message of request.payload?.messages || []) {
        if (message.role === "tool" && message.tool_call_id === receipt.toolCallId) message.content = newText;
      }
    }
    for (const event of fixture.events.filter(item => item.type === "memory_recall" && item.recallId === receipt.recallId)) {
      for (const key of ["suppliedIds", "returnedTextSha256", "promptSectionSha256", "contextUtf8Bytes"]) {
        event[key] = receipt[key];
      }
    }
  }, /record && record.scope.workerId/);
});

test("a changed private creation event fails against the unchanged canonical source", async () => {
  await changedCopy(fixture => {
    const created = fixture.events.find(event => event.type === "memory_created" && event.record.scope.kind === "worker");
    assert.ok(created);
    created.record.content += "\nChanged after creation.";
  }, /Recall cannot mutate memory source records or creation events/);
});

test("stale verifier approval cannot authorize the selected exact artifact", async () => {
  await changedCopy(fixture => {
    const branch = fixture.report.trees[0].branches.find(item => item.id === fixture.report.champion.branchId);
    branch.revisions.at(-1).verdict.artifactSha256 = "0".repeat(64);
  }, /Acceptance must bind the exact checked artifact/);
});

test("champion selection before the terminal evidence board fails closed", async () => {
  await changedCopy(fixture => {
    const index = fixture.events.findIndex(event => event.type === "tree_champion_selected");
    assert.ok(index >= 0);
    const [selected] = fixture.events.splice(index, 1);
    fixture.events.unshift(selected);
  }, /boardIndex >= 0 && selected\[0\]\.index > boardIndex/);
});

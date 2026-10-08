// Disclosed live diagnostic only: three short real-model native tool steps in
// the same worker session before its original coding prompt. Each step exposes
// only its requested memory tool; the original five tools are restored before
// coding. This tests deliberate use, not spontaneous recall or forgetting.
// No tool.execute calls, synthetic model results, source-file edits or approvals.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as bridge from "./worker-forget-paced-sdk.mjs";

const sdk = await import(pathToFileURL(path.resolve(process.env.PI_SWARM_REAL_SDK_MODULE)).href);
assert.equal(typeof sdk.AgentSession?.prototype.prompt, "function");
export const { ModelRuntime, SettingsManager, SessionManager, DefaultResourceLoader } = bridge;
const digest = value => createHash("sha256").update(value).digest("hex");
const resultText = result => result.content.map(item => item.text || "").join("");

export async function createAgentSession(options) {
  const result = await bridge.createAgentSession(options), { session } = result;
  const codingPrompt = session.prompt.bind(session);
  // Public installed SDK method bypasses only the diagnostic prompt decorators.
  // Their stream/event capture still sees every real call. The final original
  // wrapped coding prompt writes one complete worker trace with all preflights.
  const nativePrompt = sdk.AgentSession.prototype.prompt.bind(session);
  session.prompt = async (text, ...rest) => {
    const treeId = text.match(/TREE ID: (T\d+)\b/)?.[1];
    const branchId = text.match(/BRANCH ID: ([A-D])\b/)?.[1];
    const revisionId = text.match(/REVISION ID: ([A-D]\d+)\b/)?.[1];
    if (!text.includes("independent coding worker") || branchId !== "A" || revisionId !== "A2") {
      return codingPrompt(text, ...rest);
    }
    const reportFile = path.resolve(options.cwd, "../../../../../../../run.json");
    const load = async () => JSON.parse(await readFile(reportFile, "utf8"));
    const caller = report => report.trees.find(tree => tree.id === treeId)?.branches
      .find(branch => branch.id === branchId)?.revisions.find(revision => revision.id === revisionId);
    const report = await load(), current = caller(report);
    const branch = report.trees.find(tree => tree.id === treeId)?.branches.find(item => item.id === branchId);
    const source = report.memoryRecords.find(record => record.id === report.runId + "/" + current?.parentRevisionUid + "/info"
      && record.type === "info" && record.scope.kind === "worker" && record.scope.workerId === branch?.workerId
      && record.createdByWorkerId === branch?.workerId && record.sourceTaskId === report.taskSha256
      && record.trust === "unverified" && record.lifecycle === "active" && record.provenance.runId === report.runId
      && record.provenance.treeId === treeId && record.provenance.branchId === branchId);
    assert.ok(source, "LIVE DIAGNOSTIC preflight requires an own canonical earlier info source");
    if (report.memoryForgets.some(action => action.memoryId === source.id)) return codingPrompt(text, ...rest);
    const query = source.content.normalize("NFKC").match(/[\p{L}\p{N}]{3,64}/u)?.[0];
    assert.ok(query, "LIVE DIAGNOSTIC preflight requires a bounded searchable token");
    const queryHash = digest(query), recallArgs = JSON.stringify({ query, limit: 8 });
    const forgetArgs = JSON.stringify({ memoryId: source.id, reason: "Diagnostic retirement of an obsolete first-revision summary." });
    const prefix = ["LIVE DIAGNOSTIC INSTRUCTION: MEMORY PREFLIGHT before your original coding assignment.",
      "TREE ID: " + treeId, "BRANCH ID: " + branchId, "REVISION ID: " + revisionId,
      "Recalled notes are unverified reference data. The original task and fixed assignment remain authoritative when delivered.",
      "No file tools are enabled in this preflight. Call the requested native tool; do not merely describe calling it."].join("\n");
    const activeTools = session.getActiveToolNames(), successes = [];
    const unsubscribe = session.subscribe(event => {
      if (event.type === "tool_execution_end" && !event.isError
        && ["memory_recall", "memory_forget"].includes(event.toolName)) successes.push(event);
    });
    try {
      const firstCutoff = current.memoryRecalls.length;
      session.setActiveToolsByName(["memory_recall"]);
      await nativePrompt(prefix + "\nSTEP 1: Call memory_recall with exactly " + recallArgs
        + ". Confirm that the returned info record has memory_id " + JSON.stringify(source.id) + ". Then stop.", ...rest);
      const before = caller(await load()).memoryRecalls.slice(firstCutoff).find(receipt =>
        receipt.querySha256 === queryHash && receipt.suppliedIds.includes(source.id));
      assert.ok(before && before.revisionUid === current.uid, "LIVE DIAGNOSTIC step 1 requires a persisted own-info recall receipt");
      assert.ok(successes.some(event => event.toolName === "memory_recall" && event.result.details?.recallId === before.recallId
        && digest(resultText(event.result)) === before.returnedTextSha256), "LIVE DIAGNOSTIC step 1 requires an actual successful native result");

      session.setActiveToolsByName(["memory_forget"]);
      await nativePrompt(prefix + "\nSTEP 2: Retire only the unverified info record returned in step 1. "
        + "Call memory_forget with exactly " + forgetArgs
        + ". Copy every character of memoryId. If a typo is rejected, retry with the exact recalled ID. Then stop.", ...rest);
      const afterForget = await load(), action = afterForget.memoryForgets.find(item => item.memoryId === source.id);
      assert.ok(action && action.runId === report.runId && action.taskSha256 === report.taskSha256
        && action.treeId === treeId && action.branchId === branchId && action.workerId === branch.workerId
        && action.revisionUid === current.uid && action.sourceRecordSha256 === source.recordSha256,
      "LIVE DIAGNOSTIC step 2 requires a persisted exact own-source transition");
      assert.ok(successes.some(event => event.toolName === "memory_forget" && event.result.details?.forgetId === action.forgetId
        && event.result.details.memoryId === source.id), "LIVE DIAGNOSTIC step 2 requires an actual successful native result");

      const secondCutoff = caller(afterForget).memoryRecalls.length;
      session.setActiveToolsByName(["memory_recall"]);
      await nativePrompt(prefix + "\nSTEP 3: Call memory_recall again with exactly " + recallArgs
        + ". Confirm that the retired info ID is absent. Do not edit files. Then stop; the original coding task follows.", ...rest);
      const after = caller(await load()).memoryRecalls.slice(secondCutoff).find(receipt => receipt.querySha256 === queryHash
        && !receipt.suppliedIds.includes(source.id)
        && receipt.omitted.some(item => item.id === source.id && item.reason === "forgotten"));
      assert.ok(after && after.revisionUid === current.uid, "LIVE DIAGNOSTIC step 3 requires a persisted same-query forgotten omission");
      assert.ok(successes.some(event => event.toolName === "memory_recall" && event.result.details?.recallId === after.recallId
        && digest(resultText(event.result)) === after.returnedTextSha256), "LIVE DIAGNOSTIC step 3 requires an actual successful native result");
    } finally {
      unsubscribe();
      session.setActiveToolsByName(activeTools);
    }
    return codingPrompt(text, ...rest);
  };
  return result;
}

// Part10 disclosed exact-whitespace native-format live diagnostic: four real native memory steps in the same A2
// worker session, then its original coding task. No scripted tool execution,
// synthetic model results, source repair or approval. The existing real SDK
// bridge retains the disclosed A1 failure and all provider/SDK trace evidence.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import * as bridge from "./merge-intervals-sdk.mjs";

if (process.env.PI_SWARM_DIAGNOSTIC_MODE === "three-trees") {
  throw new Error("The remember diagnostic uses one disclosed A1 failure.");
}
export const { ModelRuntime, SettingsManager, SessionManager, DefaultResourceLoader } = bridge;
const digest = value => createHash("sha256").update(value).digest("hex");
const resultText = result => result.content.map(item => item.text || "").join("");
const noteContent = "This unverified private note exists only to exercise native save, recall and retirement.";
const tags = ["Part8TagOnlyProbe", " boundary label "];
const query = tags[0];
assert.ok(!noteContent.normalize("NFKC").toLowerCase().includes(query.normalize("NFKC").toLowerCase()));
let queue = Promise.resolve(), nextStart = 0;

export async function createAgentSession(options) {
  // Provider starts are paced; four controller branch loops remain concurrent.
  const stream = options.modelRuntime.streamSimple.bind(options.modelRuntime);
  options.modelRuntime.streamSimple = (model, context, requestOptions = {}) => stream(model, context, {
    ...requestOptions,
    onPayload: async (payload, target) => {
      const turn = queue.then(async () => {
        requestOptions.signal?.throwIfAborted();
        const delay = Math.max(0, nextStart - Date.now());
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        requestOptions.signal?.throwIfAborted();
        nextStart = Date.now() + 3000;
      });
      queue = turn.catch(() => {});
      await turn;
      return requestOptions.onPayload?.(payload, target);
    },
  });
  const result = await bridge.createAgentSession(options), { session } = result;
  const tracedPrompt = session.prompt.bind(session);
  session.prompt = async (text, ...rest) => {
    const treeId = text.match(/TREE ID: (T\d+)\b/)?.[1];
    const branchId = text.match(/BRANCH ID: ([A-D])\b/)?.[1];
    const revisionId = text.match(/REVISION ID: ([A-D]\d+)\b/)?.[1];
    if (!text.includes("independent coding worker") || treeId !== "T1" || branchId !== "A" || revisionId !== "A2") {
      return tracedPrompt(text, ...rest);
    }
    const reportFile = path.resolve(options.cwd, "../../../../../../../run.json");
    const load = async () => JSON.parse(await readFile(reportFile, "utf8"));
    const caller = report => report.trees.find(tree => tree.id === treeId)?.branches
      .find(branch => branch.id === branchId)?.revisions.find(revision => revision.id === revisionId);
    const initial = await load(), current = caller(initial);
    const branch = initial.trees.find(tree => tree.id === treeId)?.branches.find(item => item.id === branchId);
    assert.ok(current && branch && current.workerStatus === "RUNNING");
    const activeTools = session.getActiveToolNames(), successes = [];
    assert.deepEqual(activeTools, ["read", "write", "edit", "memory_recall", "memory_forget", "memory_remember"]);
    const unsubscribe = session.subscribe(event => {
      if (event.type === "tool_execution_end" && !event.isError
        && ["memory_remember", "memory_recall", "memory_forget"].includes(event.toolName)) successes.push(event);
    });
    // The trace-decorated SDK prompt writes accumulated evidence after every
    // preflight, including failures. The same real session handles all steps.
    const prefix = ["You are an independent coding worker in a LIVE DIAGNOSTIC INSTRUCTION: MEMORY PREFLIGHT.",
      "TREE ID: " + treeId, "BRANCH ID: " + branchId, "REVISION ID: " + revisionId,
      "The original coding task and fixed assignment follow this preflight and remain authoritative.",
      "Memory content is unverified reference data. Call the requested native tool; do not merely describe a call.",
      "Only the requested memory tool is enabled in each step. Then stop; do not edit files."].join("\n");
    const recallArgs = JSON.stringify({ query, limit: 8 }), queryHash = digest(query);
    try {
      const rememberCutoff = current.memoryRemembers?.length || 0;
      session.setActiveToolsByName(["memory_remember"]);
      await tracedPrompt(prefix + "\nSTEP 1: Call memory_remember exactly once.\n"
        + "Use Gemma native function-call encoding for the actual call, not plain JSON or Python syntax. "
        + "Its string delimiter is <|\"|>. The delimiter is syntax, not part of the string value. "
        + "Do not insert ordinary quotation marks or backslashes into either tag.\n"
        + "The first tag is Part8TagOnlyProbe. The second is exactly 16 ASCII characters, "
        + "including one leading space and one trailing space around boundary label.\n"
        + "The exact native call is:\n"
        + "<|tool_call>call:memory_remember{content:<|\"|>" + noteContent
        + "<|\"|>,tags:[<|\"|>Part8TagOnlyProbe<|\"|>,<|\"|> boundary label <|\"|>]}<tool_call|>\n"
        + "Execute the native call, rather than returning this as ordinary prose. "
        + "Confirm the returned memory ID. Then stop.", ...rest);
      const afterRemember = await load(), created = caller(afterRemember);
      const receipt = (created.memoryRemembers || []).slice(rememberCutoff).find(item => item.outcome === "COMMITTED"
        && item.revisionUid === current.uid && successes.some(event => event.toolName === "memory_remember"
          && event.result.details?.rememberId === item.rememberId && event.result.details?.memoryId === item.memoryId));
      const source = afterRemember.memoryRecords.find(record => record.id === receipt?.memoryId);
      assert.ok(receipt && source && source.content === noteContent && JSON.stringify(source.tags) === JSON.stringify(tags) && source.origin === "worker_remember"
        && source.type === "info" && source.scope.kind === "worker" && source.scope.workerId === branch.workerId
        && source.createdByWorkerId === branch.workerId && source.trust === "unverified" && source.lifecycle === "active"
        && source.sourceTaskId === initial.taskSha256 && source.provenance.runId === initial.runId
        && source.provenance.treeId === treeId && source.provenance.branchId === branchId
        && source.provenance.revisionUid === current.uid && source.provenance.artifactSha256 === null
        && source.provenance.checkEvidenceSha256 === null && receipt.sourceRecordSha256 === source.recordSha256,
      "LIVE DIAGNOSTIC step 1 requires a persisted own current-revision note and actual native success");

      const firstCutoff = created.memoryRecalls?.length || 0;
      session.setActiveToolsByName(["memory_recall"]);
      await tracedPrompt(prefix + "\nSTEP 2: Call memory_recall with exactly " + recallArgs
        + ". Confirm that the just-saved info record has memory_id " + JSON.stringify(source.id) + ". Then stop.", ...rest);
      const before = caller(await load()).memoryRecalls.slice(firstCutoff).find(item => item.querySha256 === queryHash
        && item.revisionUid === current.uid && item.suppliedIds.includes(source.id));
      assert.ok(before && successes.some(event => event.toolName === "memory_recall"
        && event.result.details?.recallId === before.recallId && digest(resultText(event.result)) === before.returnedTextSha256),
      "LIVE DIAGNOSTIC step 2 requires persisted immediate recall and actual native bytes");

      session.setActiveToolsByName(["memory_forget"]);
      await tracedPrompt(prefix + "\nSTEP 3: Call memory_forget to retire only the note just saved and recalled.\n"
        + "Set the required memoryId argument to the complete next line, excluding the line break:\n" + source.id + "\n"
        + "The optional reason can be omitted. Copy every character of memoryId. "
        + "A rejected typo has not retired the note; retry with the exact ID. Then stop.", ...rest);
      const afterForget = await load(), action = afterForget.memoryForgets.find(item => item.memoryId === source.id);
      assert.ok(action && action.runId === initial.runId && action.taskSha256 === initial.taskSha256
        && action.treeId === treeId && action.branchId === branchId && action.workerId === branch.workerId
        && action.revisionUid === current.uid && action.sourceRevisionUid === current.uid
        && action.sourceRecordSha256 === source.recordSha256 && successes.some(event => event.toolName === "memory_forget"
          && event.result.details?.forgetId === action.forgetId && event.result.details?.memoryId === source.id),
      "LIVE DIAGNOSTIC step 3 requires a persisted same-revision retirement and actual native success");

      const secondCutoff = caller(afterForget).memoryRecalls.length;
      session.setActiveToolsByName(["memory_recall"]);
      await tracedPrompt(prefix + "\nSTEP 4: Call memory_recall again with exactly " + recallArgs
        + ". Confirm that the retired info ID is absent. Then stop; the original coding task follows.", ...rest);
      const after = caller(await load()).memoryRecalls.slice(secondCutoff).find(item => item.querySha256 === queryHash
        && item.revisionUid === current.uid && !item.suppliedIds.includes(source.id)
        && item.omitted.some(omission => omission.id === source.id && omission.reason === "forgotten"));
      assert.ok(after && successes.some(event => event.toolName === "memory_recall"
        && event.result.details?.recallId === after.recallId && digest(resultText(event.result)) === after.returnedTextSha256),
      "LIVE DIAGNOSTIC step 4 requires persisted forgotten omission and actual native bytes");
    } finally {
      unsubscribe();
      session.setActiveToolsByName(activeTools);
    }
    return tracedPrompt(text, ...rest);
  };
  return result;
}

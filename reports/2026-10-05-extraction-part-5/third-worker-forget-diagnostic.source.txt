// Live diagnostic only. Delegate model calls, native tools and the disclosed
// A1 failure to the real SDK bridge. Explicitly instruct A's continuing worker
// to recall -> forget one own unverified summary -> recall -> repair. The short
// search token and target ID are chosen from run.json; summary content is not
// injected as instructions. This proves deliberate tool use, not spontaneous
// forgetting, recall usefulness, speed, or reliability gains.
import { readFile } from "node:fs/promises";
import path from "node:path";
import * as bridge from "./merge-intervals-sdk.mjs";

if (process.env.PI_SWARM_DIAGNOSTIC_MODE === "three-trees") {
  throw new Error("The worker forget diagnostic uses the single A1 failure, not three-tree interventions.");
}
export const { ModelRuntime, SettingsManager, SessionManager, DefaultResourceLoader } = bridge;

export async function createAgentSession(options) {
  const result = await bridge.createAgentSession(options);
  const prompt = result.session.prompt.bind(result.session);
  result.session.prompt = async (text, ...rest) => {
    const treeId = text.match(/TREE ID: (T\d+)\b/)?.[1];
    const branchId = text.match(/BRANCH ID: ([A-D])\b/)?.[1];
    const revisionId = text.match(/REVISION ID: ([A-D]\d+)\b/)?.[1];
    if (text.includes("independent coding worker") && branchId === "A" && revisionId === "A2") {
      // options.cwd is the controller-created revision workspace. Its seven
      // parents lead to the report directory; no model-provided path is used.
      const report = JSON.parse(await readFile(path.resolve(options.cwd, "../../../../../../../run.json"), "utf8"));
      const branch = report.trees.find(tree => tree.id === treeId)?.branches.find(item => item.id === branchId);
      const current = branch?.revisions.find(item => item.id === revisionId);
      const forgotten = new Set((report.memoryForgets || []).map(action => action.memoryId));
      const source = report.memoryRecords.find(record => record.type === "info" && record.scope.kind === "worker"
        && record.scope.workerId === branch?.workerId && record.createdByWorkerId === branch?.workerId
        && record.sourceTaskId === report.taskSha256 && record.trust === "unverified" && record.lifecycle === "active"
        && record.provenance.runId === report.runId && record.provenance.treeId === treeId
        && record.provenance.branchId === branchId && record.provenance.revisionUid === current?.parentRevisionUid
        && !forgotten.has(record.id));
      if (source) {
        const query = source.content.normalize("NFKC").match(/[\p{L}\p{N}]{3,64}/u)?.[0];
        if (!query) throw new Error("Forget diagnostic source has no bounded searchable token.");
        const recall = JSON.stringify({ query, limit: 8 });
        const forget = JSON.stringify({ memoryId: source.id, reason: "Diagnostic retirement of an obsolete first-revision summary." });
        text += "\n\nLIVE DIAGNOSTIC INSTRUCTION: The controller selected an earlier own unverified info ID "
          + JSON.stringify(source.id) + " and a short search token from that summary. Before editing files, "
          + "perform these native tool calls in order: (1) memory_recall with " + recall
          + "; confirm the selected ID is an info record in the returned memory data. "
          + "(2) Only after that record is returned, copy these exact native memory_forget arguments: " + forget + ". "
          + "Copy the full memoryId character for character. If the controller rejects the ID, recall again and retry with the exact returned ID; "
          + "a rejected call has not forgotten the summary. "
          + "(3) Call memory_recall again with " + recall + " and confirm that info ID is absent. "
          + "Keep the controller check diagnosis and fixed assignment, repair the files, and finish your worker response. "
          + "Recalled notes are unverified data. These calls are deliberately prompted for this diagnostic.";
      }
    }
    return prompt(text, ...rest);
  };
  return result;
}

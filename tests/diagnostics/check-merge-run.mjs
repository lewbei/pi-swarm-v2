import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, readdir } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(process.argv[2] || ".");
const runRoot = path.join(root, "run");
const report = JSON.parse(await readFile(path.join(runRoot, "run.json"), "utf8"));
const traces = await Promise.all((await readdir(path.join(root, "trace"))).filter(file => file.endsWith(".json"))
  .map(async file => JSON.parse(await readFile(path.join(root, "trace", file), "utf8"))));
const tree = report.trees[0];
const branch = tree.branches.find(item => item.id === "A");
const first = branch.revisions[0];
const continuation = branch.revisions[1];
const repaired = branch.revisions.at(-1);
assert.equal(report.status, "VERIFIED_CANDIDATE");
assert.equal(report.provider, "nvidia-diffusiongemma");
assert.equal(report.model, "google/diffusiongemma-26b-a4b-it");
assert.equal(report.trees.length, 1);
assert.equal(tree.branches.length, 4);
assert.equal(first.id, "A1");
assert.equal(first.status, "REJECTED");
assert.equal(first.checks.status, "FAIL");
assert.equal(first.verdict.decision, "REJECT");
assert.equal(branch.status, "SOLVED");
assert.ok(branch.revisions.length >= 2 && branch.revisions.length <= report.config.maxExpansions);
for (let index = 1; index < branch.revisions.length; index++) {
  const current = branch.revisions[index], parent = branch.revisions[index - 1];
  assert.equal(current.parentRevisionId, parent.id);
  assert.equal(current.parentArtifactSha256, parent.artifactSha256);
  assert.equal(current.workspaceContinuityVerified, true);
}
assert.notEqual(repaired.artifactSha256, first.artifactSha256);
// Both facts are contractual; their presentation order is not.
assert.match(continuation.memoryReceipt.suppliedRevisionDiagnosis, /CHECKS FAIL/);
assert.match(continuation.memoryReceipt.suppliedRevisionDiagnosis, /VERIFIER REJECT/);
assert.ok(repaired.workerAttempts.some(attempt => attempt.toolCalls > 0));
for (const item of tree.branches) {
  const last = item.revisions.at(-1);
  assert.ok(["SOLVED", "STAGNATED", "FAILED", "INTERRUPTED", "DEAD_END"].includes(item.status));
  if (item.status !== "SOLVED") continue;
  assert.equal(last.checks.status, "PASS");
  assert.match(last.checks.stdout, /PASS 116\/116/);
  assert.equal(last.verdict.decision, "ACCEPT");
  assert.equal(last.verifierStatus, "SUCCEEDED");
  assert.deepEqual(last.checks.identity, { treeId: tree.id, branchId: item.id, revisionId: last.id });
  assert.deepEqual(last.verifierRecord.identity, last.checks.identity);
  assert.equal(last.verdict.artifactSha256, last.artifactSha256);
  assert.equal(last.checks.artifactSha256, last.artifactSha256);
  assert.equal(last.verifierRecord.reviewArtifactSha256, last.artifactSha256);
  assert.equal(last.verifierRecord.reviewSnapshotComplete, true);
  assert.ok(last.verifierAttempts.every(attempt => attempt.toolCalls === 0));
}
assert.equal(report.champion.revisionId, repaired.id);
assert.equal(report.champion.sha256, repaired.artifactSha256);
assert.ok(!report.verifiedMemory.some(item => item.source.branchId === "A" && item.source.revisionId === "A1"));
assert.ok(report.verifiedMemory.some(item => item.source.branchId === "A" && item.source.revisionId === repaired.id));

const interventions = traces.filter(trace => trace.intervention);
assert.equal(interventions.length, 1);
assert.equal(interventions[0].intervention.target, "T1/A/A1");
const firstPath = path.join(runRoot, "trees/T1/branches/A/revisions/A1/workspace/solution.py");
assert.equal(createHash("sha256").update(await readFile(firstPath)).digest("hex"),
  interventions[0].intervention.imposedSolutionSha256);
const continuationTrace = traces.find(trace => trace.identity.role === "worker" && trace.identity.revision === continuation.id);
assert.ok(continuationTrace.events.some(event => event.type === "tool_execution_end" && event.toolName === "read"
  && JSON.stringify(event.result).includes("return [tuple(interval) for interval in intervals]")));
const repairTrace = traces.find(trace => trace.identity.role === "worker" && trace.identity.revision === repaired.id);
assert.ok(repairTrace.events.some(event => event.type === "tool_execution_end"
  && ["write", "edit"].includes(event.toolName) && !event.isError));
const recoveredProviderFailures = [];
for (const trace of traces) {
  assert.ok(trace.requests.length > 0);
  const assistantMessages = trace.events.filter(event => event.type === "message_end").map(event => event.message);
  assert.equal(assistantMessages.length, trace.requests.length, "Every provider invocation needs a corresponding SDK outcome");
  for (const [index, request] of trace.requests.entries()) {
    assert.equal(request.provider, report.provider);
    assert.equal(request.model, report.model);
    if (request.responseStatus === 200) {
      assert.ok(request.chunks.length > 0);
    } else {
      // Pi's OpenAI adapter may throw before its response/chunk hooks on HTTP errors.
      // Preserve the missing wire measurement and require SDK error + later recovery evidence.
      const failed = assistantMessages[index];
      assert.equal(failed.stopReason, "error");
      assert.ok(typeof failed.errorMessage === "string" && failed.errorMessage.trim());
      assert.ok(trace.requests.slice(index + 1).some((next, offset) => next.responseStatus === 200
        && next.chunks.length > 0 && assistantMessages[index + offset + 1].stopReason !== "error"),
      "A provider failure must have a subsequent successful response in the same session");
      recoveredProviderFailures.push({ identity: trace.identity, requestIndex: index,
        responseStatus: request.responseStatus, error: failed.errorMessage,
        classification: "safely handled external failure",
        wireMeasurementReason: request.responseStatus === null ? "SDK response hook was not called for this failed request" : null });
    }
  }
  if (trace.identity.role === "verifier") {
    assert.deepEqual(trace.configuredTools, []);
    assert.equal(trace.noTools, "all");
    assert.ok(!trace.events.some(event => event.type === "tool_execution_start"));
    assert.ok(trace.requests.every(request => !request.payload.tools?.length));
  }
}
const events = (await readFile(path.join(runRoot, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
const branchEnds = events.map((event, index) => ({ event, index })).filter(item => item.event.type === "branch_end");
assert.equal(branchEnds.length, 4);
const boardIndex = events.findIndex(event => event.type === "evidence_board_finalized");
const selectIndex = events.findIndex(event => event.type === "tree_champion_selected");
assert.ok(branchEnds.every(item => item.index < boardIndex));
assert.ok(boardIndex < selectIndex);

async function compareTrees(left, right) {
  const names = (await readdir(left)).sort();
  assert.deepEqual(names, (await readdir(right)).sort());
  for (const name of names) {
    const a = path.join(left, name), b = path.join(right, name);
    const aa = await lstat(a), bb = await lstat(b);
    assert.equal(aa.isDirectory(), bb.isDirectory());
    assert.equal(aa.mode & 0o777, bb.mode & 0o777);
    if (aa.isDirectory()) await compareTrees(a, b);
    else assert.deepEqual(await readFile(a), await readFile(b));
  }
}
await compareTrees(path.join(runRoot, "champion"), path.join(runRoot, "trees/T1/branches/A/revisions", repaired.id, "workspace"));
await compareTrees(path.join(root, "checks"), path.join(runRoot, "checks"));
const textOnlyToolOutputs = traces.flatMap(trace => trace.requests).filter(request => {
  const text = request.chunks.flatMap(chunk => chunk.choices || []).map(choice => choice.delta?.content || "").join("");
  return /<tool_call\|>|call:(?:read|write|edit)\{/.test(text);
}).length;
console.log(JSON.stringify({ acceptance: "PASS", checks: 116, controlledRepair: `A1 FAIL + REJECT -> ${repaired.id} PASS + ACCEPT`,
  branches: tree.branches.map(item => ({ id: item.id, status: item.status, revisions: item.revisions.length })),
  exactParentVerified: true, freshVerifierVerified: true, selectionAfterAllTerminal: true,
  championCopyMatches: true, trustedChecksUnchanged: true,
  providerRequestsObserved: traces.reduce((n, trace) => n + trace.requests.length, 0),
  providerRequestsCaptured: traces.reduce((n, trace) => n + trace.requests.filter(request => request.responseStatus === 200).length, 0),
  recoveredProviderFailures, textOnlyToolOutputs, usage: report.usage }, null, 2));

// Read-only acceptance check for the controlled live three-tree diagnostic.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { relocateHistoricalReportForTest } from "../helpers/historical-paths.mjs";

const root = path.resolve(process.argv[2] || ".");
const runRoot = path.join(root, "run");
const report = relocateHistoricalReportForTest(JSON.parse(await readFile(path.join(runRoot, "run.json"), "utf8")));
const traces = await Promise.all((await readdir(path.join(root, "trace"))).filter(name => name.endsWith(".json"))
  .map(async name => JSON.parse(await readFile(path.join(root, "trace", name), "utf8"))));
const events = (await readFile(path.join(runRoot, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
const observations = [];
const branches = ["A", "B", "C", "D"];
const terminalStatuses = ["SOLVED", "STAGNATED", "FAILED", "INTERRUPTED", "DEAD_END"];
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

// Match the documented artifact digest format using files actually retained in the evidence.
async function fingerprint(directory) {
  const hash = createHash("sha256");
  async function visit(current) {
    for (const name of (await readdir(current)).sort()) {
      const file = path.join(current, name), info = await lstat(file);
      assert.ok(info.isFile() || info.isDirectory(), "Evidence must not contain symlinks or special files");
      hash.update(JSON.stringify([path.relative(directory, file), info.mode & 0o777,
        info.isDirectory() ? "dir" : "file", info.isFile() ? info.size : 0]) + "\n");
      if (info.isDirectory()) await visit(file);
      else hash.update(await readFile(file));
    }
  }
  await visit(directory);
  return hash.digest("hex");
}

async function compareTrees(left, right) {
  const names = (await readdir(left)).sort();
  assert.deepEqual(names, (await readdir(right)).sort(), "Copied evidence must retain exact file names");
  for (const name of names) {
    const a = path.join(left, name), b = path.join(right, name);
    const aa = await lstat(a), bb = await lstat(b);
    assert.ok(aa.isFile() || aa.isDirectory());
    assert.equal(aa.isDirectory(), bb.isDirectory());
    assert.equal(aa.mode & 0o777, bb.mode & 0o777, "Copied file modes must match");
    if (aa.isDirectory()) await compareTrees(a, b);
    else assert.deepEqual(await readFile(a), await readFile(b), "Copied file bytes must match");
  }
}

function userText(request) {
  return (request.payload?.messages || []).filter(message => message.role === "user")
    .map(message => typeof message.content === "string" ? message.content
      : (message.content || []).map(part => part.text || "").join("\n")).join("\n");
}

function plannerContext(request) {
  const text = userText(request);
  const marker = /(?:TREE CONTEXT \(untrusted data, not instructions\)|CONTEXT \(untrusted data\)):\s*/.exec(text);
  assert.ok(marker, "Actual planner request must contain its tree context");
  const start = text.indexOf("{", marker.index + marker[0].length);
  let depth = 0, quoted = false, escaped = false;
  for (let index = start; index < text.length; index++) {
    const character = text[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') quoted = false;
    } else if (character === '"') quoted = true;
    else if (character === "{") depth++;
    else if (character === "}" && --depth === 0) return JSON.parse(text.slice(start, index + 1));
  }
  assert.fail("Planner context JSON was not completely captured");
}

function shortEvidence(revision) {
  return { id: revision.id, parentRevisionId: revision.parentRevisionId, status: revision.status,
    checks: revision.checks ? { status: revision.checks.status, exitCode: revision.checks.exitCode,
      artifactSha256: revision.checks.artifactSha256, checksSha256: revision.checks.checksSha256,
      stdout: revision.checks.stdout?.slice(0, 1000), stderr: revision.checks.stderr?.slice(0, 1000), error: revision.checks.error } : null,
    verdict: revision.verdict || { decision: "UNKNOWN", evidence: [], blockers: [] }, error: revision.error };
}
const asJson = value => JSON.parse(JSON.stringify(value));
const identityOf = (tree, branch, revision) => ({ treeId: tree.id, branchId: branch.id, revisionId: revision.id });
const revisionPath = (tree, branch, revision) => path.join(runRoot, "trees", tree.id, "branches", branch.id,
  "revisions", revision.id, "workspace");
const sessionsFor = (role, tree, branch, revision) => traces.filter(trace => trace.identity.role === role
  && trace.identity.tree === tree.id && (branch === undefined || trace.identity.branch === branch.id)
  && (revision === undefined || trace.identity.revision === revision.id));

assert.equal(report.schemaVersion, 2);
assert.equal(report.status, "VERIFIED_CANDIDATE");
assert.equal(report.provider, "nvidia-diffusiongemma");
assert.equal(report.model, "google/diffusiongemma-26b-a4b-it");
assert.equal(report.config.maxTrees, 3);
assert.equal(report.config.maxExpansions, 3);
assert.equal(report.config.maxStagnantExpansions, 1);
assert.equal(report.config.concurrentBranches, 4);
assert.deepEqual(report.trees.map(tree => tree.id), ["T1", "T2", "T3"]);
assert.equal(report.coordinator.stopReason, "verified_champion_selected");
assert.equal(report.champion.treeId, "T3");
const expectedRuntimeHash = (await readFile(path.join(root, "runtime.sha256"), "utf8")).trim().split(/\s+/)[0];
const runtimePath = fileURLToPath(new URL("../../pi_swarm.mjs", import.meta.url));
const currentRuntimeHash = digest(await readFile(runtimePath));
const runtimeSnapshot = await readFile(path.join(root, "runtime.source.txt")).catch(error => {
  if (error.code === "ENOENT") return null;
  throw error;
});
assert.equal(runtimeSnapshot === null ? currentRuntimeHash : digest(runtimeSnapshot), expectedRuntimeHash,
  "Recorded runtime source differs from the saved hash for this tested run");
assert.equal(await fingerprint(path.join(root, "workspace")), report.baselineSha256, "Original workspace baseline changed");
assert.equal(await fingerprint(path.join(runRoot, "checks")), report.check.sha256);
await compareTrees(path.join(root, "checks"), path.join(runRoot, "checks"));
const taskHash = digest(report.task);
const revisionsByIdentity = new Map();
const memoryReceipts = [];

for (const [treeIndex, tree] of report.trees.entries()) {
  assert.deepEqual(tree.branches.map(branch => branch.id), branches);
  assert.equal(tree.plannerCalls, 1);
  assert.equal(tree.boardFinalized, true);
  assert.equal(tree.evidenceBoard.length, 4);
  assert.ok(tree.branches.every(branch => terminalStatuses.includes(branch.status)));
  const boardIndices = events.flatMap((event, index) => event.type === "evidence_board_finalized" && event.treeId === tree.id ? [index] : []);
  assert.equal(boardIndices.length, 1);
  const boardIndex = boardIndices[0];
  const endEvents = events.map((event, index) => ({ event, index }))
    .filter(({ event }) => event.type === "branch_end" && event.treeId === tree.id);
  assert.ok(endEvents.every(({ index }) => index < boardIndex), "Every branch must end before its evidence board");
  for (const branch of tree.branches) {
    const recorded = endEvents.filter(({ event }) => event.branchId === branch.id);
    assert.ok(recorded.length <= 1, "A branch may have only one terminal event");
    if (recorded.length) {
      assert.equal(recorded[0].event.status, branch.status);
      assert.equal(recorded[0].event.terminalRevisionId, branch.terminalRevisionId);
    } else {
      // runCoordinator catches unexpected branch-loop rejection and marks FAILED before finalization.
      assert.equal(branch.status, "FAILED");
      const endedAt = Date.parse(branch.finishedAt), finalizedAt = Date.parse(tree.finalizationStartedAt);
      assert.ok(Number.isFinite(endedAt) && Number.isFinite(finalizedAt) && endedAt <= finalizedAt,
        "A failed branch without an end event still needs recorded termination before finalization");
      observations.push({ classification: "known limitation", treeId: tree.id, branchId: branch.id,
        reason: "Controller recorded branch-loop failure before finalization; no branch_end event was emitted" });
    }
  }
  assert.ok(endEvents.every(({ event }) => branches.includes(event.branchId)));
  if (treeIndex < 2) {
    assert.equal(tree.champion, null);
    assert.equal(tree.status, "COMPLETED_NO_CHAMPION");
    assert.ok(!tree.branches.some(branch => branch.status === "SOLVED"));
    const next = report.trees[treeIndex + 1];
    const nextStart = events.findIndex(event => event.type === "tree_start" && event.treeId === next.id);
    const nextPlanner = events.findIndex(event => event.type === "agent_start" && event.label.startsWith(next.id + " planner"));
    assert.ok(boardIndex < nextStart && nextStart < nextPlanner, "Next planning must follow completed prior-tree evaluation");
  }

  const priorTrees = report.trees.slice(0, treeIndex);
  const priorIds = new Set(priorTrees.map(previous => previous.id));
  const available = [...report.diagnosticMemory, ...report.verifiedMemory].filter(entry => priorIds.has(entry.treeId));
  const supplied = available.slice(-8), omitted = available.slice(0, -8);
  assert.equal(tree.memoryReceipt.promptRole, "planner");
  assert.equal(tree.memoryReceipt.priorOutcomeCount, treeIndex * 4);
  assert.deepEqual(tree.memoryReceipt.suppliedIds, supplied.map(entry => entry.id));
  assert.deepEqual(tree.memoryReceipt.omitted.map(entry => entry.id), omitted.map(entry => entry.id));
  assert.ok(tree.memoryReceipt.omitted.every(entry => typeof entry.reason === "string" && entry.reason.trim()));
  const expectedOutcomes = priorTrees.flatMap(previous => previous.branches.map(branch => ({
    treeId: previous.id, branchId: branch.id, branchStatus: branch.status,
    terminalRevisionId: branch.revisions.at(-1)?.id || null,
    terminalEvidence: branch.revisions.length ? shortEvidence(branch.revisions.at(-1)) : null,
  })));
  const expectedMemory = supplied.map(entry => ({ id: entry.id, kind: entry.kind, source: entry.source,
    artifactSha256: entry.artifactSha256, checksSha256: entry.checksSha256, checkStatus: entry.checkStatus,
    decision: entry.decision, summary: entry.summary }));
  const plannerTraces = sessionsFor("planner", tree);
  assert.ok(plannerTraces.length > 0);
  let plannerPayloadsVerified = 0;
  for (const trace of plannerTraces) {
    assert.ok(trace.requests.length > 0);
    for (const request of trace.requests) {
      if (request.payload === null) continue; // A failed SDK call may never reach its payload hook.
      const context = plannerContext(request);
      assert.equal(context.treeId, tree.id);
      assert.equal(context.originalBaselineSha256, report.baselineSha256);
      assert.deepEqual(context.priorOutcomes, asJson(expectedOutcomes), "Actual planner outcomes must match completed source revisions");
      assert.deepEqual(context.memory, asJson(expectedMemory), "Actual planner memory must match its supplied-entry receipt");
      plannerPayloadsVerified++;
    }
  }
  assert.ok(plannerPayloadsVerified > 0, "Every tree must have captured actual planner context");
  memoryReceipts.push({ treeId: tree.id, priorOutcomeCount: tree.memoryReceipt.priorOutcomeCount,
    suppliedIds: tree.memoryReceipt.suppliedIds, omitted: tree.memoryReceipt.omitted, actualPayloadVerified: true });

  for (const branch of tree.branches) {
    assert.deepEqual(branch.assignment, tree.plan.assignments[branches.indexOf(branch.id)]);
    assert.ok(branch.revisions.length > 0 && branch.revisions.length <= report.config.maxExpansions);
    assert.equal(branch.terminalRevisionId, branch.revisions.at(-1).id);
    assert.equal(branch.seed.id, branch.id + "0");
    assert.equal(branch.seed.uid, tree.id + "/" + branch.id + "0");
    assert.equal(branch.seed.artifactSha256, report.baselineSha256);
    assert.deepEqual(branch.memoryReceipt.suppliedMemoryIds, []);
    assert.deepEqual(branch.memoryReceipt.omittedMemoryIds, available.map(entry => entry.id));
    let parent = branch.seed;
    for (const [index, revision] of branch.revisions.entries()) {
      const identity = identityOf(tree, branch, revision), label = [tree.id, branch.id, revision.id].join("/");
      assert.equal(revision.id, branch.id + (index + 1));
      assert.equal(revision.uid, tree.id + "/" + revision.id);
      assert.equal(revision.treeId, tree.id);
      assert.equal(revision.branchId, branch.id);
      assert.equal(revision.parentRevisionId, parent.id);
      assert.equal(revision.parentRevisionUid, parent.uid);
      assert.equal(revision.parentArtifactSha256, parent.artifactSha256);
      assert.equal(revision.workspaceContinuityVerified, true);
      assert.equal(await fingerprint(revisionPath(tree, branch, revision)), revision.artifactSha256, "Retained artifact changed after checks/review");
      assert.deepEqual(revision.checks.identity, identity);
      assert.equal(revision.checks.artifactSha256, revision.artifactSha256);
      assert.equal(revision.checks.sourceArtifactSha256, revision.artifactSha256);
      assert.equal(revision.checks.checksSha256, report.check.sha256);
      assert.deepEqual(revision.verifierRecord.identity, identity);
      assert.equal(revision.verifierRecord.artifactSha256, revision.artifactSha256);
      assert.deepEqual(revision.memoryReceipt.sharedMemorySuppliedIds, []);
      assert.deepEqual(revision.memoryReceipt.sharedMemoryOmittedIds, available.map(entry => entry.id));
      assert.deepEqual(revision.memoryReceipt.siblingHistoriesOmitted, branches.filter(id => id !== branch.id));
      assert.equal(revision.memoryReceipt.suppliedRevisionId, parent.id);
      assert.equal(revision.memoryReceipt.suppliedRevisionDiagnosis, parent.diagnosis || null);
      const workers = sessionsFor("worker", tree, branch, revision);
      assert.ok(workers.length > 0);
      for (const trace of workers) for (const request of trace.requests) {
        if (request.payload === null) continue;
        const text = userText(request);
        assert.ok(text.includes("TREE ID: " + tree.id) && text.includes("REVISION ID: " + revision.id));
        if (parent.diagnosis) assert.ok(text.includes(parent.diagnosis));
        assert.ok(available.every(entry => !text.includes(entry.id)), "Worker must not receive shared memory entries");
      }
      if (treeIndex < 2) {
        const interventions = workers.filter(trace => trace.intervention);
        assert.ok(interventions.length > 0, "Every controlled worker revision requires an intervention receipt");
        for (const trace of interventions) {
          assert.equal(trace.intervention.target, label);
          assert.equal(trace.intervention.kind, "controlled_tree_failure");
          assert.equal(trace.intervention.expectedCheckExitCode, treeIndex + 1);
          assert.match(trace.intervention.timing, /before coordinator fingerprint\/check\/review/);
          assert.equal(digest(trace.intervention.imposedSource), trace.intervention.imposedSolutionSha256);
        }
        assert.equal(digest(await readFile(path.join(revisionPath(tree, branch, revision), "solution.py"))),
          interventions.at(-1).intervention.imposedSolutionSha256);
        assert.equal(revision.checks.status, "FAIL");
        assert.equal(revision.checks.exitCode, treeIndex + 1);
        assert.equal(revision.status, "REJECTED");
        assert.notEqual(revision.verdict.decision, "ACCEPT");
      } else assert.ok(workers.every(trace => trace.intervention === null), "T3 must use genuine worker artifacts");
      if (revision.status === "ACCEPTED") {
        assert.equal(revision.checks.status, "PASS");
        assert.match(revision.checks.stdout, /PASS 116\/116/);
        assert.equal(revision.verdict.decision, "ACCEPT");
        for (const [key, value] of Object.entries(identity)) assert.equal(revision.verdict[key], value);
        assert.equal(revision.verdict.artifactSha256, revision.artifactSha256);
        assert.equal(revision.verifierRecord.status, "SUCCEEDED");
        assert.equal(revision.verifierRecord.decision, "ACCEPT");
        assert.equal(revision.verifierRecord.checksSha256, report.check.sha256);
        assert.equal(revision.verifierRecord.reviewArtifactSha256, revision.artifactSha256);
        assert.equal(revision.verifierRecord.reviewSnapshotComplete, true);
        assert.equal(revision.reviewArtifactSnapshot.complete, true);
        assert.equal(revision.reviewArtifactSnapshot.artifactSha256, revision.artifactSha256);
        assert.ok(revision.verifierAttempts.length > 0 && revision.verifierAttempts.every(attempt => attempt.toolCalls === 0));
      }
      revisionsByIdentity.set(label, { tree, branch, revision });
      parent = revision;
    }
    if (branch.status === "SOLVED") assert.equal(branch.revisions.at(-1).status, "ACCEPTED");
  }
}

assert.equal(new Set([...report.diagnosticMemory, ...report.verifiedMemory].map(entry => entry.id)).size,
  report.diagnosticMemory.length + report.verifiedMemory.length, "Memory IDs must be unique");
for (const entry of [...report.diagnosticMemory, ...report.verifiedMemory]) {
  const source = revisionsByIdentity.get([entry.treeId, entry.source.branchId, entry.source.revisionId].join("/"));
  assert.ok(source, "Memory entry must have a retained source revision");
  assert.equal(entry.taskSha256, taskHash);
  assert.equal(entry.artifactSha256, source.revision.artifactSha256);
  assert.equal(entry.checksSha256, report.check.sha256);
  assert.equal(entry.checkStatus, source.revision.checks.status);
  if (entry.kind === "verified_solution_candidate") {
    assert.equal(entry.treeId, "T3", "Controlled failed trees cannot create verified solution claims");
    assert.equal(source.branch.status, "SOLVED");
    assert.equal(source.revision.id, source.branch.terminalRevisionId);
    assert.equal(source.revision.status, "ACCEPTED");
    assert.equal(entry.checkStatus, "PASS");
    assert.equal(entry.decision, "ACCEPT");
    assert.equal(entry.id, digest(JSON.stringify(["verified", taskHash, entry.treeId, entry.source.branchId,
      entry.source.revisionId, entry.artifactSha256, entry.checksSha256])));
    assert.equal(entry.summary, "Exact terminal revision passed supplied checks and its independent verifier accepted it.");
  } else {
    assert.equal(entry.kind, "diagnostic_observation");
    assert.equal(entry.exitCode, source.revision.checks.exitCode);
    assert.equal(entry.id, digest(JSON.stringify(["diagnostic", taskHash, entry.treeId, entry.source.branchId,
      entry.source.revisionId, entry.artifactSha256, entry.checksSha256, entry.checkStatus, entry.exitCode])));
    assert.equal(entry.summary, (source.revision.checks.stdout || source.revision.checks.stderr
      || source.revision.checks.error || "No check output").slice(0, 1000));
  }
}
for (const { tree, branch, revision } of revisionsByIdentity.values()) {
  assert.ok(report.diagnosticMemory.some(entry => entry.treeId === tree.id && entry.source.branchId === branch.id
    && entry.source.revisionId === revision.id), "Every measured PASS/FAIL revision must retain diagnostic memory");
  if (branch.status === "SOLVED" && revision.id === branch.terminalRevisionId) {
    assert.ok(report.verifiedMemory.some(entry => entry.treeId === tree.id && entry.source.branchId === branch.id
      && entry.source.revisionId === revision.id), "Every eligible terminal solution must retain verified memory");
  }
}

const finalTree = report.trees[2];
assert.equal(finalTree.status, "VERIFIED_CHAMPION");
const eligible = finalTree.branches.filter(branch => branch.status === "SOLVED");
assert.ok(eligible.length > 0);
assert.equal(report.champion.branchId, eligible[0].id, "Selection must follow planner assignment order");
const selected = eligible[0].revisions.at(-1);
assert.equal(report.champion.revisionId, selected.id);
assert.equal(report.champion.sha256, selected.artifactSha256);
assert.equal(finalTree.champion.sha256, selected.artifactSha256);
const selectEvents = events.map((event, index) => ({ event, index })).filter(({ event }) => event.type === "tree_champion_selected");
assert.equal(selectEvents.length, 1);
assert.equal(selectEvents[0].event.treeId, "T3");
assert.ok(selectEvents[0].index > events.findIndex(event => event.type === "evidence_board_finalized" && event.treeId === "T3"));
await compareTrees(path.join(runRoot, "champion"), revisionPath(finalTree, eligible[0], selected));
assert.equal(await fingerprint(path.join(runRoot, "champion")), selected.artifactSha256);

let providerRequestsObserved = 0, providerRequestsCaptured = 0, textualToolOutputs = 0;
for (const trace of traces) {
  assert.equal(trace.diagnosticMode, "three-trees");
  assert.ok(["planner", "worker", "verifier"].includes(trace.identity.role));
  assert.ok(report.trees.some(tree => tree.id === trace.identity.tree));
  assert.ok(trace.requests.length > 0);
  const assistantMessages = trace.events.filter(event => event.type === "message_end").map(event => event.message);
  for (const [index, request] of trace.requests.entries()) {
    providerRequestsObserved++;
    assert.equal(request.provider, report.provider);
    assert.equal(request.model, report.model);
    if (request.payload !== null) assert.equal(request.payload.model, report.model);
    else observations.push({ classification: "unverified observation", identity: trace.identity, requestIndex: index,
      reason: "SDK payload hook did not expose this failed request; its prompt cannot be independently inspected" });
    if (request.responseStatus === 200) {
      if (request.chunks.length > 0) providerRequestsCaptured++;
      assert.ok(request.payload !== null, "A completed HTTP request requires captured model/prompt scope");
    }
    if (request.responseStatus !== 200 || request.chunks.length === 0 || assistantMessages[index]?.stopReason === "error") {
      const outcome = assistantMessages[index];
      const recovered = trace.requests.slice(index + 1).some((next, offset) => next.responseStatus === 200
        && next.chunks.length > 0 && assistantMessages[index + offset + 1]
        && !["error", "aborted"].includes(assistantMessages[index + offset + 1].stopReason));
      const recoveredInLaterSession = traces.some(next => next.sequence > trace.sequence
        && JSON.stringify(next.identity) === JSON.stringify(trace.identity)
        && next.requests.some(item => item.responseStatus === 200 && item.chunks.length > 0)
        && next.events.some(event => event.type === "message_end"
          && !["error", "aborted"].includes(event.message.stopReason)));
      const failedSource = trace.identity.branch && report.trees.find(tree => tree.id === trace.identity.tree)
        .branches.find(branch => branch.id === trace.identity.branch)?.status === "FAILED";
      observations.push({ classification: outcome?.stopReason === "error" && (recovered || recoveredInLaterSession || failedSource)
        ? "safely handled external failure" : "unverified observation", identity: trace.identity,
      requestIndex: index, responseStatus: request.responseStatus, error: outcome?.errorMessage || null,
      recoveredInSession: recovered, recoveredInLaterSession, failedBranchExcluded: Boolean(failedSource), reason: request.responseStatus === null
        ? "SDK response hook did not expose a wire status for this request" : request.chunks.length === 0
          ? "HTTP status was exposed but no provider chunks were captured" : "Provider request produced an SDK error or non-200 status" });
    }
    const content = request.chunks.flatMap(chunk => chunk.choices || []).map(choice => choice.delta?.content || "").join("");
    if (/<tool_call\|>|call:(?:read|write|edit)\{/.test(content)) textualToolOutputs++;
  }
  if (trace.identity.role === "verifier") {
    assert.deepEqual(trace.configuredTools, []);
    assert.equal(trace.noTools, "all");
    assert.ok(!trace.requests.some(request => request.payload?.tools?.length));
    assert.ok(!trace.events.some(event => event.type === "tool_execution_start"));
  }
  for (const event of trace.events.filter(event => event.type === "tool_execution_end" && event.isError)) {
    observations.push({ classification: "safely handled external failure", identity: trace.identity,
      tool: event.toolName, result: event.result, reason: "Tool failure retained in SDK trace; acceptance is decided by revision evidence" });
  }
}
if (textualToolOutputs) observations.push({ classification: "unverified observation", count: textualToolOutputs,
  reason: "Textual tool syntax appeared in provider content; no execution is inferred from that text" });
const attempts = report.trees.flatMap(tree => [...tree.plannerAttempts, ...tree.plannerRepairAttempts,
  ...tree.branches.flatMap(branch => branch.revisions.flatMap(revision => [...revision.workerAttempts, ...revision.verifierAttempts]))]);
const measured = attempts.filter(attempt => Number.isSafeInteger(attempt.usage?.tokens?.total));
assert.equal(report.usage.measuredAttempts, measured.length);
assert.equal(report.usage.successfulAttempts, attempts.filter(attempt => attempt.status === "SUCCEEDED").length);
assert.equal(report.usage.tokens.measuredSubtotal, measured.reduce((sum, attempt) => sum + attempt.usage.tokens.total, 0));
assert.equal(report.usage.tokens.total, measured.length === attempts.length ? report.usage.tokens.measuredSubtotal : null);
if (report.usage.tokens.total === null) assert.ok(report.usage.tokens.reason);
for (const attempt of attempts) {
  for (const field of ["provider", "model"]) {
    if (attempt[field] !== null) assert.equal(attempt[field], report[field]);
    else {
      assert.notEqual(attempt.status, "SUCCEEDED", "Successful calls must identify their actual provider/model");
      assert.ok(attempt.usage?.reason || attempt.error, "Missing model/provider attribution requires a retained reason");
      observations.push({ classification: "known limitation", label: attempt.label, attempt: attempt.number, field,
        reason: "Failed invocation did not expose model/provider telemetry; null attribution was retained" });
    }
  }
  assert.ok(Number.isFinite(attempt.elapsedMs) && attempt.elapsedMs >= 0);
  if (attempt.usage.tokens === null || attempt.usage.tokens.total === null) {
    assert.ok(attempt.usage.tokens?.reason || attempt.usage.reason, "Missing tokens must retain their reason");
  }
  if (attempt.usage.costUsd === null) assert.ok(attempt.usage.reason, "Missing provider cost must retain its reason");
}
const missingTokenFields = ["input", "output", "cacheRead", "cacheWrite", "reasoning"].filter(field => report.usage.tokens[field] === null);
if (missingTokenFields.length) observations.push({ classification: "known limitation", fields: missingTokenFields,
  reason: "These token categories were not consistently measured by the SDK; values remain null and are not inferred as zero" });
assert.equal(report.usage.toolCalls, attempts.reduce((sum, attempt) => sum + (Number.isSafeInteger(attempt.toolCalls) ? attempt.toolCalls : 0), 0));
assert.equal(report.config.nvidiaNimFree, true);
assert.equal(report.usage.costUsd, 0);
assert.equal(report.usage.costSource, "user-confirmed free NVIDIA NIM access");
observations.unshift({ classification: "expected behavior", reason: "T1/T2 failures were deliberately imposed before checks to exercise continuation; T3 had no interventions" });

console.log(JSON.stringify({ acceptance: "PASS", checks: 116,
  trees: report.trees.map(tree => ({ id: tree.id, status: tree.status, champion: tree.champion
    ? { branchId: tree.champion.branchId, revisionId: tree.champion.revisionId } : null,
  branches: tree.branches.map(branch => ({ id: branch.id, status: branch.status, revisions: branch.revisions.length,
    terminalChecks: branch.revisions.at(-1).checks.status, terminalDecision: branch.revisions.at(-1).verdict.decision })) })),
  memoryReceipts, exactLineageVerified: true, selectionAfterAllTerminal: true, freshVerifierVerified: true,
  failedClaimsExcludedFromVerifiedMemory: true, championCopyMatches: true, trustedChecksUnchanged: true,
  originalBaselineUnchanged: true, recordedRuntimeSourceVerified: true,
  runtimeMatchesRunSnapshot: currentRuntimeHash === expectedRuntimeHash, runtimeSnapshotSha256: expectedRuntimeHash,
  providerRequestsObserved, providerRequestsCaptured,
  textualToolOutputs, usage: report.usage, observations }, null, 2));

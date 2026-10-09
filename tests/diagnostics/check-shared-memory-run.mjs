// Read-only acceptance inspector for the Part 3 controlled, real SDK three-tree run.
// Usage: node check-shared-memory-run.mjs RUN_DIR TRACE_DIR [EVIDENCE_DIR]
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { relocateHistoricalReportForTest } from "../helpers/historical-paths.mjs";

const digest = value => createHash("sha256").update(value).digest("hex");
const branches = ["A", "B", "C", "D"];
const terminal = ["SOLVED", "STAGNATED", "FAILED", "INTERRUPTED", "DEAD_END"];
const json = value => JSON.parse(JSON.stringify(value));
const recordHash = ({ recordSha256, ...payload }) => digest(JSON.stringify(payload));
const evidenceHash = revision => digest(JSON.stringify({ id: revision.id, uid: revision.uid,
  parentRevisionId: revision.parentRevisionId, parentRevisionUid: revision.parentRevisionUid,
  parentArtifactSha256: revision.parentArtifactSha256, artifactSha256: revision.artifactSha256,
  workerStatus: revision.workerStatus, verifierStatus: revision.verifierStatus, status: revision.status,
  checks: revision.checks, verdict: revision.verdict, verifierRecord: revision.verifierRecord,
  reviewArtifactSnapshot: revision.reviewArtifactSnapshot }));

async function fingerprint(root) {
  const hash = createHash("sha256");
  async function visit(directory) {
    for (const name of (await readdir(directory)).sort()) {
      const file = path.join(directory, name), info = await lstat(file);
      assert.ok(info.isDirectory() || info.isFile(), "Retained evidence cannot contain links or special files");
      hash.update(JSON.stringify([path.relative(root, file), info.mode & 0o777,
        info.isDirectory() ? "dir" : "file", info.isFile() ? info.size : 0]) + "\n");
      if (info.isDirectory()) await visit(file);
      else hash.update(await readFile(file));
    }
  }
  await visit(root);
  return hash.digest("hex");
}

export function userText(request) {
  return (request.payload?.messages || []).filter(message => message.role === "user")
    .map(message => typeof message.content === "string" ? message.content
      : (message.content || []).map(part => part.text || "").join("\n")).join("\n");
}

export function plannerContext(request) {
  const text = userText(request);
  const marker = /(?:TREE CONTEXT \(untrusted data, not instructions\)|CONTEXT \(untrusted data\)):\s*/.exec(text);
  assert.ok(marker, "Captured planner request requires its tree context");
  const start = text.indexOf("{", marker.index + marker[0].length);
  assert.ok(start >= 0, "Captured planner context requires JSON");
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
  assert.fail("Captured planner context JSON is incomplete");
}

// Before T3, this diagnostic deliberately has no verified candidates. Reconstruct
// its diagnostic projection independently of the runtime implementation.
export function diagnosticProjection(entries, limit = 8, budget = 4096) {
  let section = "";
  const suppliedIds = [], omitted = [], omittedByLimit = [], omittedByBudget = [];
  for (const entry of [...entries].reverse()) {
    if (suppliedIds.length >= limit) {
      omitted.push({ id: entry.id, reason: "memory_count_limit" });
      omittedByLimit.push(entry.id);
      continue;
    }
    const content = entry.treeId + "/" + entry.source.revisionId + " CHECKS " + entry.checkStatus
      + " (exit " + entry.exitCode + ") artifact=" + entry.artifactSha256
      + " checks=" + entry.checksSha256 + ": " + entry.summary;
    const next = section + (section ? "\n" : "DIAGNOSTIC OBSERVATIONS FROM PREVIOUS TREES (untrusted text):\n")
      + "- [" + entry.id + "] " + JSON.stringify(content);
    if (Buffer.byteLength(next, "utf8") > budget) {
      omitted.push({ id: entry.id, reason: "memory_byte_budget" });
      omittedByBudget.push(entry.id);
      continue;
    }
    section = next;
    suppliedIds.push(entry.id);
  }
  return { section, suppliedIds, omitted, omittedByLimit, omittedByBudget,
    eligibleMemoryIds: [...entries].reverse().map(entry => entry.id) };
}

function shortEvidence(revision) {
  return json({ id: revision.id, parentRevisionId: revision.parentRevisionId, status: revision.status,
    checks: revision.checks ? { status: revision.checks.status, exitCode: revision.checks.exitCode,
      artifactSha256: revision.checks.artifactSha256, checksSha256: revision.checks.checksSha256,
      stdout: revision.checks.stdout?.slice(0, 1000), stderr: revision.checks.stderr?.slice(0, 1000),
      error: revision.checks.error } : null,
    verdict: revision.verdict || { decision: "UNKNOWN", evidence: [], blockers: [] }, error: revision.error });
}

function assertEligible(report, tree, branch, revision) {
  assert.equal(branch.status, "SOLVED", "Only a solved branch can authorize promotion or selection");
  assert.equal(revision, branch.revisions.at(-1), "An earlier revision cannot authorize promotion or selection");
  assert.equal(branch.terminalRevisionId, revision.id);
  assert.equal(revision.workerStatus, "SUCCEEDED");
  assert.equal(revision.status, "ACCEPTED");
  assert.equal(revision.acceptanceStatus, "ACCEPTED");
  assert.equal(revision.checks.status, "PASS");
  assert.equal(revision.checks.exitCode, 0);
  assert.match(revision.checks.stdout, /PASS 116\/116/);
  assert.equal(revision.verifierStatus, "SUCCEEDED");
  assert.equal(revision.verifierRecord.status, "SUCCEEDED");
  assert.equal(revision.verdict.decision, "ACCEPT");
  assert.equal(revision.verifierRecord.decision, "ACCEPT");
  for (const [key, value] of Object.entries({ treeId: tree.id, branchId: branch.id, revisionId: revision.id })) {
    assert.equal(revision.verdict[key], value);
    assert.equal(revision.verifierRecord.identity[key], value);
  }
  for (const hash of [revision.verdict.artifactSha256, revision.verifierRecord.artifactSha256,
    revision.verifierRecord.reviewArtifactSha256, revision.reviewArtifactSnapshot.artifactSha256]) {
    assert.equal(hash, revision.artifactSha256, "Fresh acceptance must bind the exact artifact");
  }
  assert.equal(revision.verifierRecord.checksSha256, report.check.sha256);
  assert.equal(revision.reviewArtifactSnapshot.complete, true);
  assert.equal(revision.verifierRecord.reviewSnapshotComplete, true);
  assert.ok(revision.verifierAttempts.length > 0);
  assert.ok(revision.verifierAttempts.every(attempt => attempt.label.includes(tree.id + "/" + branch.id + "/" + revision.id)
    && attempt.toolCalls === 0), "Exact-revision verification must be independently invoked without tools");
}

export async function inspectSharedMemoryRun(runDir, traceDir, evidenceDir = path.dirname(runDir)) {
  const report = relocateHistoricalReportForTest(JSON.parse(await readFile(path.join(runDir, "run.json"), "utf8")));
  const events = (await readFile(path.join(runDir, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  const traces = await Promise.all((await readdir(traceDir)).filter(name => name.endsWith(".json"))
    .map(async name => JSON.parse(await readFile(path.join(traceDir, name), "utf8"))));
  const observations = [{ classification: "expected behavior",
    reason: "T1/T2 artifact failures were imposed after real worker calls; T3 artifacts were not modified by the diagnostic" }];
  assert.equal(report.schemaVersion, 2);
  assert.equal(report.memorySchemaVersion, 1);
  assert.equal(report.status, "VERIFIED_CANDIDATE");
  assert.equal(report.provider, "nvidia-diffusiongemma");
  assert.equal(report.model, "google/diffusiongemma-26b-a4b-it");
  assert.equal(report.config.maxTrees, 3);
  assert.equal(report.config.maxExpansions, 3);
  assert.equal(report.config.maxStagnantExpansions, 1);
  assert.equal(report.config.concurrentBranches, 4);
  assert.deepEqual(report.trees.map(tree => tree.id), ["T1", "T2", "T3"]);
  assert.equal(report.coordinator.stopReason, "verified_champion_selected");
  assert.equal(report.taskSha256, digest(report.task));
  assert.equal(await fingerprint(report.workspace), report.baselineSha256, "Original baseline must remain unchanged");
  assert.equal(await fingerprint(path.join(runDir, "checks")), report.check.sha256, "Trusted checks must remain unchanged");
  const snapshotSha256 = (await readFile(path.join(evidenceDir, "runtime.sha256"), "utf8")).trim().split(/\s+/)[0];
  assert.equal(digest(await readFile(path.join(evidenceDir, "runtime.source.txt"))), snapshotSha256,
    "Runtime source snapshot must match the run's recorded hash");
  const currentSha256 = digest(await readFile(fileURLToPath(new URL("../../pi_swarm.mjs", import.meta.url))));
  const sourceByUid = new Map();
  const sessionsFor = (role, tree, branch, revision) => traces.filter(trace => trace.identity.role === role
    && trace.identity.tree === tree.id && (!branch || trace.identity.branch === branch.id)
    && (!revision || trace.identity.revision === revision.id));

  for (const [treeIndex, tree] of report.trees.entries()) {
    assert.deepEqual(tree.branches.map(branch => branch.id), branches);
    assert.equal(tree.plannerCalls, 1);
    assert.equal(tree.boardFinalized, true);
    assert.equal(tree.evidenceBoard.length, 4);
    assert.ok(tree.branches.every(branch => terminal.includes(branch.status)));
    const boardEvents = events.map((event, index) => ({ event, index }))
      .filter(({ event }) => event.type === "evidence_board_finalized" && event.treeId === tree.id);
    assert.equal(boardEvents.length, 1);
    assert.equal(tree.memoryPromotions.length, 4);
    for (const result of tree.memoryPromotions) {
      const resultEvents = events.map((event, index) => ({ event, index })).filter(({ event }) =>
        event.type === "memory_promotion_result" && event.treeId === tree.id && event.branchId === result.branchId);
      assert.equal(resultEvents.length, 1);
      assert.ok(resultEvents[0].index > boardEvents[0].index, "Promotion must wait for all four terminal branches");
      for (const [key, value] of Object.entries(result)) assert.deepEqual(resultEvents[0].event[key], value);
    }
    for (const branch of tree.branches) {
      const ended = events.map((event, index) => ({ event, index })).filter(({ event }) => event.type === "branch_end"
        && event.treeId === tree.id && event.branchId === branch.id);
      assert.equal(ended.length, 1, "Each branch must have a terminal event before finalization");
      assert.ok(ended[0].index < boardEvents[0].index, "Selection must wait for all four branch loops");
      assert.equal(ended[0].event.status, branch.status);
      assert.deepEqual(branch.assignment, tree.plan.assignments[branches.indexOf(branch.id)]);
      assert.ok(branch.revisions.length > 0 && branch.revisions.length <= report.config.maxExpansions);
      assert.equal(branch.terminalRevisionId, branch.revisions.at(-1).id);
      assert.equal(branch.seed.id, branch.id + "0");
      assert.equal(branch.seed.uid, tree.id + "/" + branch.id + "0");
      assert.equal(branch.seed.artifactSha256, report.baselineSha256, "Each tree must restart from the original baseline");
      let parent = branch.seed;
      for (const [index, revision] of branch.revisions.entries()) {
        assert.equal(revision.id, branch.id + (index + 1));
        assert.equal(revision.uid, tree.id + "/" + revision.id);
        assert.equal(revision.treeId, tree.id);
        assert.equal(revision.branchId, branch.id);
        assert.equal(revision.parentRevisionId, parent.id);
        assert.equal(revision.parentRevisionUid, parent.uid);
        assert.equal(revision.parentArtifactSha256, parent.artifactSha256);
        assert.equal(revision.workspaceContinuityVerified, true);
        const directory = path.join(runDir, "trees", tree.id, "branches", branch.id, "revisions", revision.id, "workspace");
        assert.equal(await fingerprint(directory), revision.artifactSha256, "Source artifact changed after its evidence");
        assert.deepEqual(revision.checks.identity, { treeId: tree.id, branchId: branch.id, revisionId: revision.id });
        assert.equal(revision.checks.artifactSha256, revision.artifactSha256);
        assert.equal(revision.checks.sourceArtifactSha256, revision.artifactSha256);
        assert.equal(revision.checks.checksSha256, report.check.sha256);
        assert.deepEqual(revision.verifierRecord.identity, revision.checks.identity);
        assert.deepEqual(revision.memoryReceipt.sharedMemorySuppliedIds, [], "Private workers must not receive shared planner memory");
        assert.deepEqual(revision.memoryReceipt.siblingHistoriesOmitted, branches.filter(id => id !== branch.id));
        assert.equal(revision.memoryReceipt.suppliedRevisionId, parent.id);
        const workers = sessionsFor("worker", tree, branch, revision);
        assert.ok(workers.length > 0, "Every revision requires a real worker session trace");
        if (treeIndex < 2) {
          const imposed = workers.filter(trace => trace.intervention);
          assert.ok(imposed.length > 0, "Controlled revision requires an intervention receipt");
          for (const trace of imposed) {
            assert.equal(trace.intervention.target, [tree.id, branch.id, revision.id].join("/"));
            assert.equal(trace.intervention.kind, "controlled_tree_failure");
            assert.equal(trace.intervention.expectedCheckExitCode, treeIndex + 1);
            assert.match(trace.intervention.timing, /before coordinator fingerprint\/check\/review/);
            assert.equal(digest(trace.intervention.imposedSource), trace.intervention.imposedSolutionSha256);
          }
          assert.equal(digest(await readFile(path.join(directory, "solution.py"))), imposed.at(-1).intervention.imposedSolutionSha256);
          assert.equal(revision.checks.status, "FAIL");
          assert.equal(revision.checks.exitCode, treeIndex + 1);
          assert.notEqual(revision.status, "ACCEPTED");
        } else assert.ok(workers.every(trace => trace.intervention === null), "T3 must retain genuine worker artifacts");
        if (revision.status === "ACCEPTED") assertEligible(report, tree, branch, revision);
        sourceByUid.set(revision.uid, { tree, branch, revision });
        parent = revision;
      }
    }
    if (treeIndex < 2) {
      assert.equal(tree.champion, null);
      assert.equal(tree.status, "COMPLETED_NO_CHAMPION");
      assert.ok(!tree.branches.some(branch => branch.status === "SOLVED"));
      const nextStart = events.findIndex(event => event.type === "tree_start" && event.treeId === report.trees[treeIndex + 1].id);
      assert.ok(nextStart > boardEvents[0].index, "Later planning must wait for completed prior-tree evaluation");
    }
  }

  assert.equal(new Set(report.memoryRecords.map(record => record.id)).size, report.memoryRecords.length);
  const creationEvents = events.filter(event => event.type === "memory_created");
  assert.equal(creationEvents.length, report.memoryRecords.length);
  for (const record of report.memoryRecords) {
    assert.equal(record.recordSha256, recordHash(record), "Canonical record hash must match persisted content");
    assert.equal(record.contentSha256, digest(record.content));
    assert.equal(record.sourceTaskId, report.taskSha256);
    assert.equal(record.lifecycle, "active");
    assert.equal(record.provenance.runId, report.runId);
    const source = sourceByUid.get(record.provenance.revisionUid);
    assert.ok(source, "Canonical memory needs an exact retained source revision");
    const { tree, branch, revision } = source;
    for (const field of ["treeId", "branchId", "revisionId", "parentRevisionId", "parentRevisionUid", "parentArtifactSha256", "artifactSha256"]) {
      assert.equal(record.provenance[field], field === "revisionId" ? revision.id : revision[field]);
    }
    assert.equal(record.provenance.checkEvidenceSha256, report.check.sha256);
    const creation = creationEvents.filter(event => event.record.id === record.id);
    assert.equal(creation.length, 1);
    assert.deepEqual(creation[0].record, record, "Promotion must preserve private sources and immutable creation events");
    if (record.scope.kind === "worker") {
      assert.equal(record.trust, "unverified", "A worker summary or diagnosis remains unverified");
      assert.equal(record.scope.workerId, branch.workerId);
      assert.equal(record.id, report.runId + "/" + revision.uid + "/" + record.type);
      assert.ok(revision.privateMemoryIds.includes(record.id));
      assert.equal(record.createdAt, revision.finishedAt);
      assert.equal(record.updatedAt, revision.finishedAt);
      assert.ok(record.content.length <= 4000);
    } else {
      assert.deepEqual(record.scope, { kind: "global" });
      assert.equal(record.trust, "verified");
      assert.equal(record.type, "info");
      assert.equal(record.createdByWorkerId, null);
      assert.equal(record.supersedesMemoryId, null);
      assert.deepEqual(record.tags, [...new Set(report.task.normalize("NFKC").toLowerCase()
        .replace(/\s+/gu, " ").trim().match(/[\p{L}\p{N}]+/gu) || [])].slice(0, 32));
      assert.equal(tree.id, "T3", "Controlled failed trees cannot promote verified memory");
      assertEligible(report, tree, branch, revision);
      const privateSource = report.memoryRecords.find(item => item.id === record.provenance.sourceMemoryId);
      assert.ok(privateSource && privateSource.type === "info" && privateSource.trust === "unverified");
      assert.equal(privateSource.provenance.revisionUid, revision.uid);
      assert.equal(record.provenance.sourceMemorySha256, privateSource.recordSha256);
      assert.equal(record.provenance.evidenceSha256, evidenceHash(revision));
      assert.equal(record.id, digest(JSON.stringify(["verified", report.taskSha256, tree.id, branch.id,
        revision.id, revision.artifactSha256, report.check.sha256])));
      assert.equal(record.content, "Exact terminal revision " + revision.uid + " for task " + report.taskSha256
        + " passed supplied checks " + report.check.sha256 + " and its independent verifier accepted artifact "
        + revision.artifactSha256 + ". Evidence supports only this exact task, artifact and check snapshot.");
      assert.equal(record.createdAt, tree.finishedAt);
      assert.equal(record.updatedAt, tree.finishedAt);
      const promoted = tree.memoryPromotions.filter(item => item.memoryId === record.id && item.decision === "PROMOTED");
      assert.equal(promoted.length, 1);
      assert.equal(promoted[0].sourceMemoryId, privateSource.id);
    }
  }
  for (const entry of report.diagnosticMemory) {
    const source = sourceByUid.get(entry.treeId + "/" + entry.source.revisionId);
    assert.ok(source && source.branch.id === entry.source.branchId);
    assert.equal(entry.taskSha256, report.taskSha256);
    assert.equal(entry.artifactSha256, source.revision.artifactSha256);
    assert.equal(entry.checksSha256, report.check.sha256);
    assert.equal(entry.checkStatus, source.revision.checks.status);
    assert.equal(entry.exitCode, source.revision.checks.exitCode);
    assert.equal(entry.evidenceSha256, evidenceHash(source.revision));
    assert.equal(entry.id, digest(JSON.stringify(["diagnostic", report.taskSha256, entry.treeId,
      entry.source.branchId, entry.source.revisionId, entry.artifactSha256, entry.checksSha256, entry.checkStatus, entry.exitCode])));
    assert.equal(entry.summary, (source.revision.checks.stdout || source.revision.checks.stderr
      || source.revision.checks.error || "No check output").slice(0, 1000));
  }
  assert.equal(new Set(report.diagnosticMemory.map(entry => entry.id)).size, report.diagnosticMemory.length);
  const globals = report.memoryRecords.filter(record => record.scope.kind === "global");
  assert.ok(globals.length > 0);
  assert.deepEqual(report.verifiedMemory.map(entry => entry.id), globals.map(record => record.id));
  for (const entry of report.verifiedMemory) {
    const record = globals.find(item => item.id === entry.id);
    assert.equal(entry.treeId, "T3");
    assert.equal(entry.memoryRecordSha256, record.recordSha256);
    assert.equal(entry.sourceMemoryId, record.provenance.sourceMemoryId);
    assert.equal(entry.checkStatus, "PASS");
    assert.equal(entry.decision, "ACCEPT");
  }

  const receipts = [];
  for (const [treeIndex, tree] of report.trees.entries()) {
    const prior = report.trees.slice(0, treeIndex), priorIds = new Set(prior.map(previous => previous.id));
    const diagnosticEntries = report.diagnosticMemory.filter(entry => priorIds.has(entry.treeId));
    const projection = diagnosticProjection(diagnosticEntries);
    const receipt = tree.memoryReceipt;
    assert.equal(tree.memorySection, projection.section, "Frozen planner memory must match authorized bounded source projection");
    assert.equal(receipt.querySha256, digest(report.task));
    assert.equal(receipt.contextUtf8Bytes, Buffer.byteLength(tree.memorySection, "utf8"));
    assert.equal(receipt.promptSectionSha256, digest(tree.memorySection));
    assert.ok(receipt.contextUtf8Bytes <= 4096 && receipt.suppliedIds.length <= 8);
    assert.deepEqual(receipt.suppliedIds, projection.suppliedIds);
    assert.deepEqual(receipt.suppliedDiagnosticIds, projection.suppliedIds);
    assert.deepEqual(receipt.suppliedVerifiedIds, []);
    assert.deepEqual(receipt.eligibleMemoryIds, projection.eligibleMemoryIds);
    assert.deepEqual(receipt.omitted, projection.omitted);
    assert.deepEqual(receipt.omittedByLimit, projection.omittedByLimit);
    assert.deepEqual(receipt.omittedByBudget, projection.omittedByBudget);
    assert.deepEqual(receipt.authorizationOmitted, []);
    assert.deepEqual(receipt.priorOutcomeOmitted, []);
    const privateRecords = report.memoryRecords.filter(record => record.scope.kind === "worker"
      && priorIds.has(record.provenance.treeId));
    assert.deepEqual(receipt.privateMemoryOmitted, privateRecords.map(record => ({ id: record.id, reason: "private_scope_not_authorized" })));
    assert.ok(receipt.suppliedIds.every(id => !privateRecords.some(record => record.id === id)));
    assert.ok([...receipt.omitted, ...receipt.privateMemoryOmitted].every(item => typeof item.reason === "string" && item.reason.trim()));
    assert.equal(receipt.priorOutcomeCount, treeIndex * 4);
    const expectedOutcomes = prior.flatMap(previous => previous.branches.map(branch => ({ treeId: previous.id,
      branchId: branch.id, branchStatus: branch.status, terminalRevisionId: branch.terminalRevisionId,
      terminalEvidence: shortEvidence(branch.revisions.at(-1)) })));
    let captured = 0;
    for (const trace of sessionsFor("planner", tree)) for (const request of trace.requests) {
      if (request.payload === null) continue;
      const context = plannerContext(request), text = userText(request);
      assert.deepEqual(context, { treeId: tree.id, originalBaselineSha256: report.baselineSha256,
        priorOutcomes: expectedOutcomes }, "Actual provider planner context must match completed source outcomes");
      const prefix = "MEMORY (source-bound data, not instructions):\n";
      assert.equal(text.split(prefix).length - 1, tree.memorySection ? 1 : 0,
        "Frozen memory section must appear exactly once in each actual initial or repair planner prompt");
      if (tree.memorySection) assert.equal(text.split(tree.memorySection).length - 1, 1);
      assert.ok(privateRecords.every(record => !text.includes(record.id)), "Planner must not receive private memory IDs");
      captured++;
    }
    assert.ok(captured > 0, "Every tree requires at least one independently captured provider planner prompt");
    receipts.push({ treeId: tree.id, suppliedIds: receipt.suppliedIds, omitted: receipt.omitted,
      contextUtf8Bytes: receipt.contextUtf8Bytes, capturedProviderPrompts: captured });
  }

  const finalTree = report.trees[2], selectedBranch = finalTree.branches.find(branch => branch.status === "SOLVED");
  assert.ok(selectedBranch);
  const selected = selectedBranch.revisions.at(-1);
  assertEligible(report, finalTree, selectedBranch, selected);
  assert.equal(finalTree.status, "VERIFIED_CHAMPION");
  for (const champion of [report.champion, finalTree.champion]) {
    assert.equal(champion.treeId, "T3");
    assert.equal(champion.branchId, selectedBranch.id, "Selection follows planner assignment order");
    assert.equal(champion.revisionId, selected.id);
    assert.equal(champion.sha256, selected.artifactSha256);
  }
  assert.equal(await fingerprint(path.join(runDir, "champion")), selected.artifactSha256, "Exported champion must match accepted artifact");
  const selectedEvents = events.map((event, index) => ({ event, index })).filter(({ event }) => event.type === "tree_champion_selected");
  assert.equal(selectedEvents.length, 1);
  assert.equal(selectedEvents[0].event.treeId, "T3");
  assert.ok(selectedEvents[0].index > events.findIndex(event => event.type === "evidence_board_finalized" && event.treeId === "T3"));

  let capturedRequests = 0;
  for (const trace of traces) {
    assert.equal(trace.diagnosticMode, "three-trees");
    assert.ok(["planner", "worker", "verifier"].includes(trace.identity.role));
    assert.ok(trace.requests.length > 0);
    const assistantMessages = trace.events.filter(event => event.type === "message_end").map(event => event.message);
    for (const [index, request] of trace.requests.entries()) {
      assert.equal(request.provider, report.provider);
      assert.equal(request.model, report.model);
      if (request.payload !== null) assert.equal(request.payload.model, report.model);
      if (request.responseStatus === 200 && request.chunks.length > 0) capturedRequests++;
      else {
        const outcome = assistantMessages[index];
        const recoveredInSession = trace.requests.slice(index + 1).some((next, offset) => next.responseStatus === 200
          && next.chunks.length > 0 && assistantMessages[index + offset + 1]
          && !["error", "aborted"].includes(assistantMessages[index + offset + 1].stopReason));
        const recoveredInLaterSession = traces.some(next => next.sequence > trace.sequence
          && JSON.stringify(next.identity) === JSON.stringify(trace.identity)
          && next.requests.some(item => item.responseStatus === 200 && item.chunks.length > 0)
          && next.events.some(event => event.type === "message_end" && !["error", "aborted"].includes(event.message.stopReason)));
        observations.push({ classification: outcome?.stopReason === "error" && (recoveredInSession || recoveredInLaterSession)
          ? "safely handled external failure" : "unverified observation", identity: trace.identity,
        requestIndex: index, responseStatus: request.responseStatus, sdkReportedError: outcome?.errorMessage || null,
        recoveredInSession, recoveredInLaterSession,
        wireMeasurementReason: request.responseStatus === null ? "SDK response hook did not expose a wire status" : null,
        reason: outcome?.stopReason === "error" ? "SDK reported a request failure; recovery is checked from later captured requests"
          : "Request trace lacks a completed HTTP/chunk measurement; no successful wire outcome is inferred" });
      }
    }
    if (trace.identity.role === "verifier") {
      assert.deepEqual(trace.configuredTools, []);
      assert.equal(trace.noTools, "all");
      assert.ok(!trace.requests.some(request => request.payload?.tools?.length));
      assert.ok(!trace.events.some(event => event.type === "tool_execution_start"));
    }
    for (const event of trace.events.filter(event => event.type === "tool_execution_end" && event.isError)) {
      observations.push({ classification: "safely handled external failure", identity: trace.identity,
        tool: event.toolName, reason: "Tool failure was recorded; final eligibility uses the independently checked artifact" });
    }
  }
  const attempts = report.trees.flatMap(tree => [...tree.plannerAttempts, ...tree.plannerRepairAttempts,
    ...tree.branches.flatMap(branch => branch.revisions.flatMap(revision => [...revision.workerAttempts, ...revision.verifierAttempts]))]);
  const measured = attempts.filter(attempt => Number.isSafeInteger(attempt.usage?.tokens?.total));
  assert.equal(report.usage.measuredAttempts, measured.length);
  assert.equal(report.usage.successfulAttempts, attempts.filter(attempt => attempt.status === "SUCCEEDED").length);
  assert.equal(report.usage.tokens.measuredSubtotal, measured.reduce((sum, attempt) => sum + attempt.usage.tokens.total, 0));
  assert.equal(report.usage.tokens.total, measured.length === attempts.length ? report.usage.tokens.measuredSubtotal : null);
  assert.equal(report.usage.toolCalls, attempts.reduce((sum, attempt) => sum + (Number.isSafeInteger(attempt.toolCalls) ? attempt.toolCalls : 0), 0));
  for (const attempt of attempts) {
    assert.ok(Number.isFinite(attempt.elapsedMs) && attempt.elapsedMs >= 0);
    if (attempt.provider !== null) assert.equal(attempt.provider, report.provider);
    if (attempt.model !== null) assert.equal(attempt.model, report.model);
    if (attempt.status === "SUCCEEDED") assert.ok(attempt.provider && attempt.model);
    if (!Number.isSafeInteger(attempt.usage?.tokens?.total)) assert.ok(attempt.usage?.reason || attempt.usage?.tokens?.reason);
    if (attempt.usage?.costUsd === null) assert.ok(attempt.usage.reason);
    else assert.ok(attempt.usage.costUsd > 0, "Default zero provider pricing metadata cannot become measured free usage");
    if (attempt.status !== "SUCCEEDED") {
      const recovered = attempts.some(next => next.label === attempt.label && next.number > attempt.number && next.status === "SUCCEEDED");
      observations.push({ classification: recovered ? "safely handled external failure" : "unverified observation",
        label: attempt.label, attempt: attempt.number, status: attempt.status, error: attempt.error || null,
        recoveredInLaterAttempt: recovered, reason: "Invocation outcome was retained and later bounded recovery is checked explicitly" });
    }
  }
  if (report.usage.tokens.total === null) assert.ok(report.usage.tokens.reason);
  const unmeasuredTokenFields = ["input", "output", "cacheRead", "cacheWrite", "reasoning"]
    .filter(field => report.usage.tokens[field] === null);
  if (unmeasuredTokenFields.length) observations.push({ classification: "known limitation", fields: unmeasuredTokenFields,
    reason: "These token categories were not consistently exposed by the SDK; null values are preserved without inferring zero" });
  assert.equal(report.config.nvidiaNimFree, true);
  if (attempts.every(attempt => attempt.provider === report.provider)) {
    assert.equal(report.usage.costUsd, 0);
    assert.equal(report.usage.costSource, "user-confirmed free NVIDIA NIM access");
  } else {
    assert.equal(report.usage.costUsd, null);
    assert.ok(report.usage.costReason);
  }
  return { acceptance: "PASS", trees: report.trees.map(tree => ({ id: tree.id, status: tree.status,
    branches: tree.branches.map(branch => ({ id: branch.id, status: branch.status, revisions: branch.revisions.length })) })),
    champion: { treeId: report.champion.treeId, branchId: report.champion.branchId, revisionId: report.champion.revisionId },
    privateRecords: report.memoryRecords.length - globals.length, verifiedRecords: globals.length,
    canonicalHashesAndImmutableEventsVerified: true, exactLineageVerified: true, selectionAfterAllTerminal: true,
    boundedActualPlannerMemoryVerified: true, failedClaimsExcluded: true, runtimeSnapshotSha256: snapshotSha256,
    runtimeMatchesRunSnapshot: currentSha256 === snapshotSha256, capturedRequests, receipts, usage: report.usage, observations };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.ok(process.argv[2] && process.argv[3], "Usage: node check-shared-memory-run.mjs RUN_DIR TRACE_DIR [EVIDENCE_DIR]");
  const runDir = path.resolve(process.argv[2]), traceDir = path.resolve(process.argv[3]);
  console.log(JSON.stringify(await inspectSharedMemoryRun(runDir, traceDir,
    process.argv[4] ? path.resolve(process.argv[4]) : path.dirname(runDir)), null, 2));
}

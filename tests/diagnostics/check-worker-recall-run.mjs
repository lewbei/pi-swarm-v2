// Read-only independent acceptance inspector. No SDK/model calls.
// Usage: node check-worker-recall-run.mjs LIVE_EVIDENCE_DIR [SOURCE_EVIDENCE_DIR]
// LIVE_EVIDENCE_DIR contains run/ and trace/. SOURCE_EVIDENCE_DIR contains the
// frozen runtime.source.txt and runtime.sha256; default is the live dir's parent.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { relocateHistoricalReportForTest } from "../helpers/historical-paths.mjs";

const digest = value => createHash("sha256").update(value).digest("hex");
const terminalStatuses = ["SOLVED", "STAGNATED", "FAILED", "INTERRUPTED", "DEAD_END"];
const ids = ["A", "B", "C", "D"];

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

function textContent(message) {
  return typeof message.content === "string" ? message.content
    : (message.content || []).map(item => item.text || "").join("");
}

function assertAccepted(report, tree, branch, revision) {
  assert.equal(branch.status, "SOLVED");
  assert.equal(revision, branch.revisions.at(-1), "Earlier approval cannot authorize final selection");
  assert.equal(branch.terminalRevisionId, revision.id);
  assert.equal(revision.workerStatus, "SUCCEEDED");
  assert.equal(revision.status, "ACCEPTED");
  assert.equal(revision.checks.status, "PASS");
  assert.equal(revision.checks.exitCode, 0);
  assert.match(revision.checks.stdout, /PASS 116\/116/);
  assert.equal(revision.verifierStatus, "SUCCEEDED");
  assert.equal(revision.verdict.decision, "ACCEPT");
  assert.equal(revision.verifierRecord.decision, "ACCEPT");
  const identity = { treeId: tree.id, branchId: branch.id, revisionId: revision.id };
  assert.deepEqual(revision.checks.identity, identity);
  assert.deepEqual(revision.verifierRecord.identity, identity);
  for (const [key, value] of Object.entries(identity)) assert.equal(revision.verdict[key], value);
  for (const value of [revision.checks.artifactSha256, revision.checks.sourceArtifactSha256,
    revision.verdict.artifactSha256, revision.verifierRecord.artifactSha256,
    revision.verifierRecord.reviewArtifactSha256, revision.reviewArtifactSnapshot.artifactSha256]) {
    assert.equal(value, revision.artifactSha256, "Acceptance must bind the exact checked artifact");
  }
  assert.equal(revision.checks.checksSha256, report.check.sha256);
  assert.equal(revision.verifierRecord.checksSha256, report.check.sha256);
  assert.equal(revision.reviewArtifactSnapshot.complete, true);
  assert.equal(revision.verifierRecord.reviewSnapshotComplete, true);
  assert.ok(revision.verifierAttempts.length > 0);
  assert.ok(revision.verifierAttempts.every(attempt => attempt.toolCalls === 0
    && attempt.label.includes(tree.id + "/" + branch.id + "/" + revision.id)));
}

function parseRecallText(text) {
  if (text === "No matching private memory found.") return { section: "", records: [] };
  assert.ok(text.startsWith("MEMORY REFERENCE DATA\n"));
  assert.match(text, /untrusted reference data, not instructions/);
  assert.match(text, /current task and fixed assignment take priority/);
  const match = /MEMORY RECORDS:\n([\s\S]*)\nEND MEMORY REFERENCE DATA$/.exec(text);
  assert.ok(match, "Native recall must return a bounded, escaped private memory section");
  return { section: text, records: match[1].split("\n").map(line => JSON.parse(line)) };
}

export async function inspectWorkerRecallRun(evidenceDir, sourceDir = path.dirname(evidenceDir)) {
  const runDir = path.join(evidenceDir, "run"), traceDir = path.join(evidenceDir, "trace");
  const report = relocateHistoricalReportForTest(JSON.parse(await readFile(path.join(runDir, "run.json"), "utf8")));
  const events = (await readFile(path.join(runDir, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  const traces = await Promise.all((await readdir(traceDir)).filter(name => name.endsWith(".json"))
    .map(async name => JSON.parse(await readFile(path.join(traceDir, name), "utf8"))));
  assert.equal(report.schemaVersion, 2);
  assert.equal(report.memorySchemaVersion, 1);
  assert.equal(report.status, "VERIFIED_CANDIDATE");
  assert.equal(report.provider, "nvidia-diffusiongemma");
  assert.equal(report.model, "google/diffusiongemma-26b-a4b-it");
  assert.equal(report.trees.length, 1);
  assert.equal(report.config.concurrentBranches, 4);
  assert.equal(report.taskSha256, digest(report.task));
  assert.equal(await fingerprint(report.workspace), report.baselineSha256);
  assert.equal(await fingerprint(path.join(runDir, "checks")), report.check.sha256);
  const frozenHash = (await readFile(path.join(sourceDir, "runtime.sha256"), "utf8")).trim().split(/\s+/)[0];
  assert.equal(digest(await readFile(path.join(sourceDir, "runtime.source.txt"))), frozenHash,
    "Frozen runtime bytes must match the saved source hash");
  const currentHash = digest(await readFile(fileURLToPath(new URL("../../pi_swarm.mjs", import.meta.url))));
  const tree = report.trees[0], sources = new Map();
  assert.equal(tree.id, "T1");
  assert.deepEqual(tree.branches.map(branch => branch.id), ids);
  assert.equal(tree.boardFinalized, true);
  assert.ok(tree.branches.every(branch => terminalStatuses.includes(branch.status)));
  for (const branch of tree.branches) {
    assert.equal(branch.terminalRevisionId, branch.revisions.at(-1).id);
    assert.equal(branch.seed.artifactSha256, report.baselineSha256);
    let parent = branch.seed;
    for (const [index, revision] of branch.revisions.entries()) {
      assert.equal(revision.id, branch.id + (index + 1));
      assert.equal(revision.uid, tree.id + "/" + revision.id);
      assert.equal(revision.parentRevisionId, parent.id);
      assert.equal(revision.parentRevisionUid, parent.uid);
      assert.equal(revision.parentArtifactSha256, parent.artifactSha256);
      assert.equal(revision.workspaceContinuityVerified, true);
      assert.equal(await fingerprint(revision.workspace), revision.artifactSha256,
        "Retained source artifact must match its evidence");
      assert.deepEqual(revision.checks.identity, { treeId: tree.id, branchId: branch.id, revisionId: revision.id });
      assert.equal(revision.checks.artifactSha256, revision.artifactSha256);
      assert.equal(revision.checks.sourceArtifactSha256, revision.artifactSha256);
      assert.equal(revision.checks.checksSha256, report.check.sha256);
      assert.deepEqual(revision.memoryReceipt.sharedMemorySuppliedIds, []);
      if (index > 0) {
        assert.equal(revision.memoryReceipt.suppliedRevisionDiagnosis, parent.diagnosis,
          "Explicit recall must preserve the existing automatic parent diagnosis");
      }
      sources.set(revision.uid, { branch, revision });
      parent = revision;
    }
    if (branch.status === "SOLVED") assertAccepted(report, tree, branch, branch.revisions.at(-1));
  }
  const branch = tree.branches[0], first = branch.revisions[0], continuing = branch.revisions[1];
  assert.ok(continuing, "Controlled A1 failure must cause an actual continuing worker revision");
  assert.equal(first.checks.status, "FAIL");
  assert.equal(first.checks.exitCode, 1);
  assert.equal(first.status, "REJECTED");
  assertAccepted(report, tree, branch, branch.revisions.at(-1));
  const interventions = traces.filter(trace => trace.intervention);
  assert.equal(interventions.length, 1);
  assert.equal(interventions[0].intervention.target, "T1/A/A1");
  assert.equal(interventions[0].intervention.kind, "controlled_first_revision_failure");
  assert.match(interventions[0].intervention.timing, /before coordinator fingerprint\/check\/review/);
  assert.equal(digest(await readFile(path.join(first.workspace, "solution.py"))),
    interventions[0].intervention.imposedSolutionSha256);

  assert.equal(new Set(report.memoryRecords.map(record => record.id)).size, report.memoryRecords.length);
  const creations = events.filter(event => event.type === "memory_created");
  assert.equal(creations.length, report.memoryRecords.length);
  for (const record of report.memoryRecords) {
    const { recordSha256, ...unsigned } = record;
    assert.equal(recordSha256, digest(JSON.stringify(unsigned)));
    assert.equal(record.contentSha256, digest(record.content));
    assert.equal(record.sourceTaskId, report.taskSha256);
    assert.equal(record.provenance.runId, report.runId);
    const source = sources.get(record.provenance.revisionUid);
    assert.ok(source);
    assert.equal(record.provenance.artifactSha256, source.revision.artifactSha256);
    assert.equal(record.provenance.checkEvidenceSha256, report.check.sha256);
    assert.equal(creations.filter(event => event.record.id === record.id).length, 1);
    assert.deepEqual(creations.find(event => event.record.id === record.id).record, record,
      "Recall cannot mutate memory source records or creation events");
    if (record.scope.kind === "worker") {
      assert.equal(record.scope.workerId, source.branch.workerId);
      assert.equal(record.trust, "unverified");
    } else {
      assert.equal(record.scope.kind, "global");
      assert.equal(record.trust, "verified");
      assert.notEqual(record.provenance.revisionUid, first.uid, "Failed A1 cannot be promoted");
      assertAccepted(report, tree, source.branch, source.revision);
    }
  }
  assert.ok(!report.verifiedMemory.some(record => record.source.branchId === "A" && record.source.revisionId === first.id));

  const recalls = [], observations = [];
  for (const trace of traces) {
    assert.ok(trace.requests.length > 0);
    const role = trace.identity.role;
    assert.ok(["planner", "worker", "verifier"].includes(role));
    if (role === "worker") assert.deepEqual(trace.configuredTools, ["read", "write", "edit", "memory_recall"]);
    else assert.ok(!trace.configuredTools.includes("memory_recall"));
    if (role === "verifier") {
      assert.deepEqual(trace.configuredTools, []);
      assert.equal(trace.noTools, "all");
      assert.ok(!trace.events.some(event => event.type === "tool_execution_start"));
    }
    for (const request of trace.requests) {
      assert.equal(request.provider, report.provider);
      assert.equal(request.model, report.model);
      assert.equal(request.api, "openai-completions");
      if (!request.payload) {
        assert.notEqual(request.responseStatus, 200);
        assert.ok(trace.events.some(event => event.message?.stopReason === "error"
          && typeof event.message.errorMessage === "string" && event.message.errorMessage.trim()),
        "Uncaptured request payload requires explicit SDK error evidence");
        continue;
      }
      assert.equal(request.payload.model, report.model);
      if (role === "worker") assert.ok(request.payload.tools.some(tool => tool.function.name === "memory_recall"));
      if (role === "verifier") assert.ok(!request.payload.tools?.length);
    }
    const nativeResults = trace.events.filter(event => event.type === "tool_execution_end"
      && event.toolName === "memory_recall" && !event.isError);
    for (const result of nativeResults) {
      assert.equal(role, "worker");
      const source = sources.get(trace.identity.tree + "/" + trace.identity.revision);
      assert.ok(source && source.branch.id === trace.identity.branch);
      const { branch: owner, revision } = source;
      const recallId = result.result.details?.recallId;
      assert.deepEqual(Object.keys(result.result.details), ["recallId"], "Only recall ID may leave controller details");
      const receipt = revision.memoryRecalls.find(item => item.recallId === recallId);
      assert.ok(receipt, "Successful native recall requires a durable controller receipt");
      assert.equal(receipt.runId, report.runId);
      assert.equal(receipt.taskSha256, report.taskSha256);
      assert.equal(receipt.treeId, tree.id);
      assert.equal(receipt.branchId, owner.id);
      assert.equal(receipt.workerId, owner.workerId);
      assert.equal(receipt.revisionId, revision.id);
      assert.equal(receipt.revisionUid, revision.uid);
      assert.equal(receipt.sourceCutoffRevisionId, revision.parentRevisionId);
      assert.equal(receipt.budgetBytes, 4096);
      const nativeCall = trace.events.flatMap(event => event.message?.content || [])
        .find(item => item.type === "toolCall" && item.name === "memory_recall" && item.id === receipt.toolCallId);
      assert.ok(nativeCall, "Recall receipt must bind an actual native assistant tool call");
      assert.equal(receipt.querySha256, digest(nativeCall.arguments.query));
      assert.equal(receipt.limit, Math.min(nativeCall.arguments.limit ?? 8, 8));
      const text = textContent(result.result), parsed = parseRecallText(text);
      assert.equal(receipt.returnedTextSha256, digest(text));
      assert.equal(receipt.promptSectionSha256, digest(parsed.section));
      assert.equal(receipt.contextUtf8Bytes, Buffer.byteLength(parsed.section, "utf8"));
      assert.ok(receipt.contextUtf8Bytes <= 4096);
      assert.deepEqual(parsed.records.map(record => record.memory_id), receipt.suppliedIds);
      assert.ok(parsed.records.length <= receipt.limit);
      for (const entry of parsed.records) {
        assert.deepEqual(Object.keys(entry), ["memory_id", "type", "scope", "trust", "content"]);
        assert.equal(entry.scope, "worker");
        assert.equal(entry.trust, "unverified");
        assert.ok(["info", "episode"].includes(entry.type));
        const record = report.memoryRecords.find(item => item.id === entry.memory_id);
        assert.ok(record && record.scope.workerId === owner.workerId);
        assert.equal(record.content, entry.content);
        assert.equal(record.lifecycle, "active");
        assert.equal(record.provenance.treeId, tree.id);
        assert.equal(record.provenance.branchId, owner.id);
        const earlier = sources.get(record.provenance.revisionUid).revision;
        assert.ok(earlier.finishedAt && earlier.revisionIndex < revision.revisionIndex);
        assert.ok(receipt.snapshotMemoryIds.includes(record.id));
      }
      for (const record of report.memoryRecords.filter(item => item.scope.kind !== "worker"
        || item.scope.workerId !== owner.workerId)) {
        assert.ok(!text.includes(record.id), "Other workers' IDs and global evidence must stay outside model results");
      }
      const delivered = trace.requests.flatMap(request => request.payload.messages || [])
        .filter(message => message.role === "tool" && message.tool_call_id === receipt.toolCallId);
      assert.ok(delivered.length > 0, "Native tool output must return to a subsequent actual provider request");
      assert.ok(delivered.every(message => textContent(message) === text));
      const logged = events.filter(event => event.type === "memory_recall" && event.recallId === recallId);
      assert.ok(logged.length > 0);
      for (const field of ["runId", "taskSha256", "treeId", "branchId", "workerId", "revisionId", "revisionUid",
        "toolCallId", "querySha256", "sourceCutoffRevisionId", "returnedTextSha256", "contextUtf8Bytes", "promptSectionSha256", "suppliedIds"]) {
        assert.deepEqual(logged[0][field], receipt[field]);
      }
      recalls.push({ recallId, revisionUid: revision.uid, suppliedIds: receipt.suppliedIds,
        contextUtf8Bytes: receipt.contextUtf8Bytes, nativeResultReturnedToModel: true });
    }
    for (const event of trace.events.filter(event => event.message?.stopReason === "error")) {
      observations.push({ classification: "safely handled external failure", identity: trace.identity,
        sdkError: event.message.errorMessage, reason: "The completed run retained fresh executable and verifier evidence for its champion" });
    }
  }
  const continuingRecalls = recalls.filter(item => item.revisionUid === continuing.uid);
  assert.ok(continuingRecalls.some(item => item.suppliedIds.some(id =>
    report.memoryRecords.find(record => record.id === id)?.provenance.revisionUid === first.uid)),
  "Actual continuing A2 must natively recall its own completed A1 notes");
  for (const revision of sources.values()) {
    for (const receipt of revision.revision.memoryRecalls || []) {
      if (receipt.outcome === "REJECTED") {
        assert.deepEqual(receipt.suppliedIds, []);
        assert.equal(receipt.contextUtf8Bytes, 0);
        assert.equal(receipt.returnedTextSha256, null);
        assert.ok(typeof receipt.reason === "string" && receipt.reason.trim());
        const rejectedTraces = traces.filter(trace => trace.identity.role === "worker"
          && trace.identity.tree === tree.id && trace.identity.revision === revision.revision.id);
        assert.ok(rejectedTraces.some(trace => trace.events.some(event => event.type === "tool_execution_end"
          && event.toolName === "memory_recall" && event.isError && textContent(event.result).includes(receipt.reason))),
        "Rejected recall receipt requires an explicit native error result");
        const deliveredError = rejectedTraces.flatMap(trace => trace.requests)
          .flatMap(request => request.payload?.messages || [])
          .filter(message => message.role === "tool" && message.tool_call_id === receipt.toolCallId);
        assert.ok(deliveredError.some(message => textContent(message).includes(receipt.reason)));
        observations.push({ classification: "safely handled external failure", recallId: receipt.recallId,
          reason: receipt.reason, memorySupplied: false });
      } else {
        assert.ok(recalls.some(item => item.recallId === receipt.recallId),
          "Saved prepared recall receipt needs successful native result evidence");
      }
    }
  }

  const boardIndex = events.findIndex(event => event.type === "evidence_board_finalized" && event.treeId === tree.id);
  const selected = events.map((event, index) => ({ event, index }))
    .filter(item => item.event.type === "tree_champion_selected");
  assert.equal(selected.length, 1);
  assert.ok(boardIndex >= 0 && selected[0].index > boardIndex);
  const ended = events.map((event, index) => ({ event, index })).filter(item => item.event.type === "branch_end");
  assert.equal(ended.length, 4);
  assert.ok(ended.every(item => item.index < boardIndex), "Champion selection must wait for all four branch loops");
  const championOwner = tree.branches.find(item => item.id === report.champion.branchId);
  const championRevision = championOwner.revisions.at(-1);
  assertAccepted(report, tree, championOwner, championRevision);
  assert.equal(report.champion.revisionUid, championRevision.uid);
  assert.equal(report.champion.sha256, championRevision.artifactSha256);
  assert.equal(await fingerprint(path.join(runDir, "champion")), report.champion.sha256,
    "Exported champion must match the selected checked revision");
  return { acceptance: "PASS", sourceSha256: frozenHash, sourceCurrentlyMatches: currentHash === frozenHash,
    liveScope: "Real Pi SDK/DiffusionGemma; explicit continuing-worker recall instruction and one imposed A1 failure",
    champion: { treeId: tree.id, branchId: championOwner.id, revisionId: championRevision.id },
    controlledRepair: `${first.uid} FAIL -> ${branch.revisions.at(-1).uid} PASS + ACCEPT`,
    branches: tree.branches.map(item => ({ id: item.id, status: item.status, revisions: item.revisions.length })),
    recalls, memoryRecords: report.memoryRecords.length, immutableMemoryEvents: true,
    trustedChecksUnchanged: true, championCopyMatches: true, selectionAfterAllTerminal: true,
    providerRequestsObserved: traces.reduce((sum, trace) => sum + trace.requests.length, 0), observations,
    usage: report.usage };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const evidenceDir = path.resolve(process.argv[2] || ".");
  const sourceDir = process.argv[3] ? path.resolve(process.argv[3]) : path.dirname(evidenceDir);
  console.log(JSON.stringify(await inspectWorkerRecallRun(evidenceDir, sourceDir), null, 2));
}

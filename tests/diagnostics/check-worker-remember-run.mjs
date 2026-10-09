// Read-only Part 6 acceptance inspector. Usage:
// node check-worker-remember-run.mjs LIVE_EVIDENCE_DIR [SOURCE_EVIDENCE_DIR]
// Retain run/, trace/ and checks/ in LIVE_EVIDENCE_DIR, and frozen
// runtime.source.txt/runtime.sha256 in SOURCE_EVIDENCE_DIR (default: parent).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { lstat, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, promisify } from "node:util";
import { relocateHistoricalReportForTest } from "../helpers/historical-paths.mjs";

const runFile = promisify(execFile);
const digest = value => createHash("sha256").update(value).digest("hex");
const here = path.dirname(fileURLToPath(import.meta.url));
const textContent = message => typeof message.content === "string" ? message.content
  : (message.content || []).map(item => item.text || "").join("");
const unsignedHash = record => { const { recordSha256, ...unsigned } = record; return digest(JSON.stringify(unsigned)); };

async function fingerprint(root) {
  const hash = createHash("sha256");
  async function visit(directory) {
    for (const name of (await readdir(directory)).sort()) {
      const file = path.join(directory, name), info = await lstat(file);
      assert.ok(info.isDirectory() || info.isFile(), "Evidence cannot contain links or special files");
      hash.update(JSON.stringify([path.relative(root, file), info.mode & 0o777,
        info.isDirectory() ? "dir" : "file", info.isFile() ? info.size : 0]) + "\n");
      if (info.isDirectory()) await visit(file);
      else hash.update(await readFile(file));
    }
  }
  await visit(root);
  return hash.digest("hex");
}

function nativeWireCalls(trace, names = ["memory_remember", "memory_recall", "memory_forget"]) {
  return trace.requests.flatMap(request => {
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
    return [...calls.values()].filter(call => names.includes(call.name))
      .map(call => {
        try { return { ...call, request, arguments: JSON.parse(call.arguments) }; }
        catch { return { ...call, arguments: null }; } // Safely rejected malformed calls are separate from successful evidence.
      });
  });
}

function returnedRecords(text) {
  if (text === "No matching private memory found.") return [];
  assert.ok(text.startsWith("MEMORY REFERENCE DATA\n"));
  assert.match(text, /untrusted reference data, not instructions/);
  const match = /MEMORY RECORDS:\n([\s\S]*)\nEND MEMORY REFERENCE DATA$/.exec(text);
  assert.ok(match, "Successful recall returns a bounded JSON memory section");
  return match[1].split("\n").map(JSON.parse);
}

function assertDelivered(trace, callId, text) {
  const messages = trace.requests.flatMap(request => request.payload?.messages || [])
    .filter(message => message.role === "tool" && message.tool_call_id === callId);
  assert.ok(trace.requests.some(request => request.responseStatus === 200 && request.chunks.length > 0
    && request.payload?.messages?.some(message => message.role === "tool" && message.tool_call_id === callId
      && textContent(message) === text)), "Native result reaches an actual successful later provider request: " + callId);
  assert.ok(messages.every(message => textContent(message) === text), "Provider receives the exact native tool bytes");
}

function successfulNativeRepair(trace, call) {
  const started = trace.events.some(event => event.type === "tool_execution_start" && event.toolName === call.name
    && (event.toolCallId === undefined || event.toolCallId === call.id)
    && isDeepStrictEqual(event.args, call.arguments));
  if (!started) return false;
  // Archived diagnostic events omit call IDs. Bind their specific result bytes
  // to the actual provider tool_call_id; do not invent missing event IDs.
  return trace.events.some(event => {
    if (event.type !== "tool_execution_end" || event.toolName !== call.name || event.isError
      || (event.toolCallId !== undefined && event.toolCallId !== call.id)) return false;
    const text = textContent(event.result);
    if (call.name === "write" && text !== "Successfully wrote to " + call.arguments.path) return false;
    const delivered = trace.requests.flatMap(request => request.payload?.messages || [])
      .filter(message => message.role === "tool" && message.tool_call_id === call.id);
    return delivered.length > 0 && delivered.every(message => textContent(message) === text)
      && trace.requests.some(request => request.responseStatus === 200 && request.chunks.length > 0
        && request.payload?.messages?.some(message => message.role === "tool" && message.tool_call_id === call.id
          && textContent(message) === text));
  });
}

function assertAccepted(report, tree, branch, revision) {
  assert.equal(branch.status, "SOLVED");
  assert.equal(revision, branch.revisions.at(-1), "Only the final revision authorizes selection");
  assert.equal(branch.terminalRevisionId, revision.id);
  assert.equal(revision.workerStatus, "SUCCEEDED");
  assert.equal(revision.status, "ACCEPTED");
  assert.equal(revision.acceptanceStatus, "ACCEPTED");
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
    assert.equal(value, revision.artifactSha256, "Fresh acceptance binds the exact checked artifact");
  }
  assert.equal(revision.checks.checksSha256, report.check.sha256);
  assert.equal(revision.verifierRecord.checksSha256, report.check.sha256);
  assert.equal(revision.reviewArtifactSnapshot.complete, true);
  assert.equal(revision.verifierRecord.reviewSnapshotComplete, true);
  assert.ok(revision.verifierAttempts.length > 0);
  assert.ok(revision.verifierAttempts.every(attempt => attempt.toolCalls === 0
    && attempt.label.includes(tree.id + "/" + branch.id + "/" + revision.id)));
}

function assertSelectedVerifier(report, traces, tree, branch, revision, repairedSource) {
  const candidates = [];
  for (const trace of traces.filter(item => item.identity.role === "verifier" && item.identity.tree === tree.id
    && item.identity.branch === branch.id && item.identity.revision === revision.id)) {
    const outcomes = trace.events.filter(event => event.type === "message_end" && event.message?.role === "assistant");
    for (const [index, request] of trace.requests.entries()) {
      const outcome = outcomes[index]?.message;
      if (request.responseStatus === 200 && request.chunks.length && outcome && outcome.stopReason !== "error") {
        candidates.push({ request, outcome });
      }
    }
  }
  // Earlier provider errors/malformed reviews may recover. The final actual
  // successful response must be the exact accepted review, not an earlier one.
  const final = candidates.sort((left, right) => left.outcome.timestamp - right.outcome.timestamp).at(-1);
  assert.ok(final, "Selected revision has an actual successful verifier response");
  const prompt = final.request.payload.messages.filter(message => message.role === "user").map(textContent)
    .find(text => text.startsWith("You are an independent read-only verifier for one exact swarm revision."));
  assert.ok(prompt && ["TREE ID: " + tree.id, "BRANCH ID: " + branch.id, "REVISION ID: " + revision.id,
    "REVISION UID: " + revision.uid, "PARENT REVISION ID: " + revision.parentRevisionId]
    .every(line => prompt.split("\n").includes(line)), "Actual selected verifier prompt identifies the exact current revision");
  assert.ok(prompt.includes("ARTIFACT_SHA256: " + revision.artifactSha256));
  assert.ok(prompt.includes("TASK:\n" + report.task + "\nCHECK EVIDENCE"));
  assert.ok(prompt.includes("ARTIFACT SNAPSHOT STATUS:\nCOMPLETE\n"));
  assert.ok(prompt.includes("--- FILE: solution.py ---\n" + repairedSource + "\n"));
  const checkText = /CHECK EVIDENCE \(source-linked to this exact revision\):\n([^\n]+)/.exec(prompt)?.[1];
  assert.ok(checkText);
  assert.deepEqual(JSON.parse(checkText), { ...revision.checks, stdout: revision.checks.stdout.slice(0, 12_000),
    outputTruncated: revision.checks.stdout.length > 12_000 });
  const raw = final.request.chunks.flatMap(chunk => chunk.choices || [])
    .filter(choice => choice.index === 0).map(choice => choice.delta?.content || "").join("");
  assert.equal(raw, textContent(final.outcome), "Actual verifier wire and SDK outcome are identical");
  const lines = raw.trim().replace(/^<\|channel>thought\s*<channel\|>\s*/, "").split(/\r?\n/);
  const field = key => lines.filter(line => line.startsWith(key + ":")).map(line => line.slice(key.length + 1).trim());
  for (const [key, value] of Object.entries({ DECISION: "ACCEPT", TREE: tree.id, BRANCH: branch.id,
    REVISION: revision.id, ARTIFACT_SHA256: revision.artifactSha256 })) {
    assert.deepEqual(field(key), [value], "Actual selected verifier verdict binds the exact recorded acceptance");
  }
  assert.deepEqual(field("EVIDENCE"), revision.verdict.evidence);
  assert.deepEqual(field("BLOCKER"), ["None"]);
  assert.equal(lines.at(-1), "END_REVIEW");
}

async function inspectCore(report, traces, events, evidenceDir, sourceHash) {
  // The archived merge inspector requires a specific read of the imposed bad
  // source. Frozen F6 permits repair from inherited files and check diagnosis;
  // preserve that archived inspector and check F6 directly here.
  assert.equal(report.status, "VERIFIED_CANDIDATE");
  assert.equal(report.provider, "nvidia-diffusiongemma");
  assert.equal(report.model, "google/diffusiongemma-26b-a4b-it");
  assert.equal(report.taskSha256, digest(report.task));
  assert.equal(report.config.concurrentBranches, 4);
  assert.equal(report.trees.length, 1);
  const tree = report.trees[0], branch = tree.branches[0], first = branch.revisions[0], repaired = branch.revisions.at(-1);
  assert.deepEqual(tree.branches.map(item => item.id), ["A", "B", "C", "D"]);
  assert.equal(tree.boardFinalized, true);
  for (const owner of tree.branches) {
    assert.ok(["SOLVED", "STAGNATED", "FAILED", "INTERRUPTED", "DEAD_END"].includes(owner.status));
    assert.equal(owner.terminalRevisionId, owner.revisions.at(-1).id);
    assert.equal(owner.seed.artifactSha256, report.baselineSha256);
    let parent = owner.seed;
    for (const [index, revision] of owner.revisions.entries()) {
      assert.equal(revision.id, owner.id + (index + 1));
      assert.equal(revision.uid, tree.id + "/" + revision.id);
      assert.equal(revision.parentRevisionId, parent.id);
      assert.equal(revision.parentRevisionUid, parent.uid);
      assert.equal(revision.parentArtifactSha256, parent.artifactSha256);
      assert.equal(revision.workspaceContinuityVerified, true);
      assert.deepEqual(revision.verifierRecord.identity, revision.checks.identity);
      if (index > 0) assert.equal(revision.memoryReceipt.suppliedRevisionDiagnosis, parent.diagnosis);
      parent = revision;
    }
    if (owner.status === "SOLVED") assertAccepted(report, tree, owner, owner.revisions.at(-1));
  }
  assert.equal(first.id, "A1");
  assert.equal(first.status, "REJECTED");
  assert.equal(first.checks.status, "FAIL");
  assert.equal(first.checks.exitCode, 1);
  assert.equal(first.verdict.decision, "REJECT");
  assert.ok(branch.revisions.length >= 2 && branch.revisions.length <= report.config.maxExpansions);
  assertAccepted(report, tree, branch, repaired);
  assert.notEqual(repaired.artifactSha256, first.artifactSha256);
  const interventions = traces.filter(trace => trace.intervention);
  assert.equal(interventions.length, 1);
  assert.equal(interventions[0].intervention.kind, "controlled_first_revision_failure");
  assert.equal(interventions[0].intervention.target, "T1/A/A1");
  assert.match(interventions[0].intervention.timing, /before coordinator fingerprint\/check\/review/);
  assert.equal(digest(await readFile(path.join(first.workspace, "solution.py"))), interventions[0].intervention.imposedSolutionSha256);
  const repairedSource = await readFile(path.join(repaired.workspace, "solution.py"), "utf8");
  assert.ok(traces.some(trace => trace.identity.role === "worker" && trace.identity.tree === tree.id
    && trace.identity.branch === branch.id && trace.identity.revision === repaired.id
    && nativeWireCalls(trace, ["write", "edit"]).some(call => typeof call.arguments?.path === "string"
      && path.resolve(repaired.workspace, call.arguments.path) === path.join(repaired.workspace, "solution.py")
      && (call.name === "edit" || call.arguments.content === repairedSource)
      && successfulNativeRepair(trace, call))),
  "Real native write/edit must repair the inherited solution");
  assertSelectedVerifier(report, traces, tree, branch, repaired, repairedSource);
  assert.equal(report.champion.treeId, tree.id);
  assert.equal(report.champion.branchId, branch.id);
  assert.equal(report.champion.revisionId, repaired.id);
  assert.equal(report.champion.revisionUid, repaired.uid);
  assert.equal(report.champion.sha256, repaired.artifactSha256);
  const ended = events.map((event, index) => ({ event, index })).filter(item => item.event.type === "branch_end");
  const boardIndex = events.findIndex(event => event.type === "evidence_board_finalized");
  const selected = events.map((event, index) => ({ event, index })).filter(item => item.event.type === "tree_champion_selected");
  assert.equal(ended.length, 4);
  assert.deepEqual(ended.map(item => [item.event.treeId, item.event.branchId]).sort(),
    tree.branches.map(item => [tree.id, item.id]).sort(), "Terminal events identify all four distinct branches");
  for (const { event } of ended) {
    const owner = tree.branches.find(item => item.id === event.branchId);
    assert.equal(event.status, owner.status);
    assert.equal(event.terminalRevisionId, owner.terminalRevisionId);
  }
  assert.equal(selected.length, 1);
  assert.equal(events[boardIndex].treeId, tree.id);
  assert.equal(events[boardIndex].branchCount, tree.branches.length);
  assert.deepEqual(Object.fromEntries(["treeId", "branchId", "revisionId", "artifactSha256"]
    .map(key => [key, selected[0].event[key]])), { treeId: report.champion.treeId, branchId: report.champion.branchId,
    revisionId: report.champion.revisionId, artifactSha256: report.champion.sha256 },
  "Selection event identifies the exact recorded champion");
  assert.ok(ended.every(item => item.index < boardIndex));
  assert.ok(boardIndex < selected[0].index, "Selection waits for all four terminal branches");
  assert.ok(!report.verifiedMemory.some(item => item.source.branchId === "A" && item.source.revisionId === first.id));
  assert.ok(report.verifiedMemory.some(item => item.source.branchId === "A" && item.source.revisionId === repaired.id));
  const replay = JSON.parse(await readFile(path.join(evidenceDir, "champion-replay.json"), "utf8"));
  assert.equal(replay.acceptance, "PASS");
  assert.equal(replay.exitCode, 0);
  assert.match(replay.stdout, /PASS 116\/116/);
  assert.equal(replay.runtimeSha256, sourceHash);
  assert.equal(replay.expectedChampionSha256, report.champion.sha256);
  assert.equal(replay.expectedChecksSha256, report.check.sha256);
  for (const hashes of [replay.hashesBefore, replay.hashesAfter]) {
    assert.equal(hashes.champion, report.champion.sha256);
    assert.equal(hashes.checks, report.check.sha256);
  }
  assert.ok(replay.argv.includes(report.check.imageId));
  assert.equal(replay.argv[replay.argv.indexOf("--network") + 1], "none");
  const recoveredProviderFailures = [];
  for (const trace of traces) {
    assert.ok(trace.requests.length > 0);
    const messages = trace.events.filter(event => event.type === "message_end" && event.message?.role === "assistant")
      .map(event => event.message);
    assert.ok(messages.every(message => Number.isFinite(message.usage?.totalTokens) && message.usage.totalTokens >= 0),
      "Complete token totals require actual finite SDK measurements");
    assert.equal(messages.length, trace.requests.length, "Each provider invocation has its SDK outcome");
    for (const [index, request] of trace.requests.entries()) {
      assert.equal(request.provider, report.provider);
      assert.equal(request.model, report.model);
      assert.equal(request.api, "openai-completions");
      if (request.responseStatus === 200) assert.ok(request.chunks.length > 0);
      else {
        assert.equal(messages[index].stopReason, "error");
        assert.ok(typeof messages[index].errorMessage === "string" && messages[index].errorMessage.trim());
        assert.ok(trace.requests.slice(index + 1).some((next, offset) => next.responseStatus === 200
          && messages[index + offset + 1].stopReason !== "error"), "SDK failure needs successful recovery evidence");
        recoveredProviderFailures.push({ identity: trace.identity, requestIndex: index, responseStatus: request.responseStatus,
          error: messages[index].errorMessage, classification: "safely handled external failure",
          wireMeasurementReason: request.responseStatus === null ? "SDK response hook was not called" : null });
      }
      if (trace.identity.role === "verifier") assert.ok(!request.payload?.tools?.length);
    }
    if (trace.identity.role === "verifier") {
      assert.deepEqual(trace.configuredTools, []);
      assert.equal(trace.noTools, "all");
      assert.ok(!trace.events.some(event => event.type === "tool_execution_start"));
    }
  }
  assert.equal(report.usage.measuredAttempts, traces.length);
  assert.equal(report.usage.toolCalls, traces.reduce((sum, trace) => sum
    + trace.events.filter(event => event.type === "tool_execution_start").length, 0));
  assert.equal(report.usage.tokens.total, traces.reduce((sum, trace) => sum + trace.events
    .filter(event => event.type === "message_end" && event.message?.role === "assistant")
    .reduce((subtotal, event) => subtotal + event.message.usage.totalTokens, 0), 0));
  if (report.config.nvidiaNimFree) {
    assert.equal(report.usage.costUsd, 0);
    assert.equal(report.usage.costSource, "user-confirmed free NVIDIA NIM access");
  }
  return { controlledRepair: `A1 FAIL + REJECT -> ${repaired.id} PASS + ACCEPT`, selectionAfterAllTerminal: true, recoveredProviderFailures };
}

export async function inspectWorkerRememberRun(evidenceDir, sourceDir = path.dirname(evidenceDir), expectedAuthoredTags = [], canaryMemoryId) {
  const runDir = path.join(evidenceDir, "run");
  const report = relocateHistoricalReportForTest(JSON.parse(await readFile(path.join(runDir, "run.json"), "utf8")));
  const events = (await readFile(path.join(runDir, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  const traces = await Promise.all((await readdir(path.join(evidenceDir, "trace"))).filter(name => name.endsWith(".json"))
    .map(async name => JSON.parse(await readFile(path.join(evidenceDir, "trace", name), "utf8"))));
  const sourceHash = (await readFile(path.join(sourceDir, "runtime.sha256"), "utf8")).trim().split(/\s+/)[0];
  assert.equal(digest(await readFile(path.join(sourceDir, "runtime.source.txt"))), sourceHash);
  const runtime = path.resolve(here, "../../pi_swarm.mjs");
  const sourceCurrentlyMatches = digest(await readFile(runtime)) === sourceHash;
  const core = await inspectCore(report, traces, events, evidenceDir, sourceHash);
  assert.equal(report.schemaVersion, 2);
  assert.equal(report.memorySchemaVersion, 1);
  assert.equal(report.memoryForgetSchemaVersion, 1);
  assert.equal(report.memoryRememberSchemaVersion, 1);
  assert.ok(report.memoryForgets.length > 0, "A real native forget must commit");
  assert.equal(await fingerprint(report.workspace), report.baselineSha256);
  assert.equal(await fingerprint(path.join(runDir, "checks")), report.check.sha256);
  assert.equal(await fingerprint(path.join(runDir, "champion")), report.champion.sha256);

  const sources = new Map();
  for (const tree of report.trees) for (const branch of tree.branches) for (const revision of branch.revisions) {
    assert.equal(await fingerprint(revision.workspace), revision.artifactSha256);
    assert.deepEqual(revision.checks.identity, { treeId: tree.id, branchId: branch.id, revisionId: revision.id });
    assert.equal(revision.checks.artifactSha256, revision.artifactSha256);
    assert.equal(revision.checks.sourceArtifactSha256, revision.artifactSha256);
    assert.equal(revision.checks.checksSha256, report.check.sha256);
    sources.set(revision.uid, { tree, branch, revision });
  }
  const creations = events.filter(event => event.type === "memory_created");
  assert.equal(creations.length, report.memoryRecords.length);
  assert.equal(new Set(report.memoryRecords.map(record => record.id)).size, report.memoryRecords.length);
  for (const record of report.memoryRecords) {
    assert.equal(record.recordSha256, unsignedHash(record));
    assert.equal(record.contentSha256, digest(record.content));
    assert.equal(record.sourceTaskId, report.taskSha256);
    assert.equal(record.provenance.runId, report.runId);
    const owner = sources.get(record.provenance.revisionUid);
    assert.ok(owner);
    if (record.origin === "worker_remember") {
      assert.equal(record.provenance.artifactSha256, null, "Authored reference text has no final-artifact authority");
      assert.equal(record.provenance.checkEvidenceSha256, null);
    } else {
      assert.equal(record.provenance.artifactSha256, owner.revision.artifactSha256);
      assert.equal(record.provenance.checkEvidenceSha256, report.check.sha256);
    }
    const creation = creations.filter(event => event.record.id === record.id);
    assert.equal(creation.length, 1);
    assert.deepEqual(creation[0].record, record, "Forgetting preserves creation content, identity and hashes");
  }

  const authored = new Map();
  for (const { tree, branch, revision } of sources.values()) {
    for (const [index, receipt] of (revision.memoryRemembers || []).entries()) {
      const source = report.memoryRecords.find(record => record.id === receipt.memoryId);
      assert.ok(source && source.origin === "worker_remember");
      assert.equal(receipt.rememberId, revision.uid + "/remember/" + (index + 1));
      assert.equal(source.id, report.runId + "/" + receipt.rememberId);
      assert.equal(receipt.recordSha256, unsignedHash(receipt));
      assert.equal(receipt.sourceRecordSha256, source.recordSha256);
      assert.equal(receipt.outcome, "COMMITTED");
      for (const [key, value] of Object.entries({ runId: report.runId, taskSha256: report.taskSha256,
        treeId: tree.id, branchId: branch.id, workerId: branch.workerId, revisionId: revision.id,
        revisionUid: revision.uid })) assert.equal(receipt[key], value);
      assert.equal(source.type, "info");
      assert.deepEqual(source.scope, { kind: "worker", workerId: branch.workerId });
      assert.equal(source.createdByWorkerId, branch.workerId);
      assert.equal(source.trust, "unverified");
      assert.equal(source.lifecycle, "active");
      assert.equal(source.supersedesMemoryId, null);
      if (canaryMemoryId === undefined || source.id === canaryMemoryId) assert.deepEqual(source.tags, expectedAuthoredTags);
      else {
        assert.ok(Array.isArray(source.tags) && source.tags.length <= 16 && new Set(source.tags).size === source.tags.length
          && source.tags.every(tag => typeof tag === "string" && tag.trim() && Buffer.byteLength(tag, "utf8") <= 64),
        "Unrelated authored tags retain their own bounded literal schema");
      }
      assert.ok(source.content.trim() && Buffer.byteLength(source.content, "utf8") <= 4000);
      assert.equal(source.createdAt, receipt.createdAt);
      assert.equal(source.updatedAt, receipt.createdAt);
      assert.ok(Number.isFinite(Date.parse(receipt.createdAt))
        && Date.parse(receipt.createdAt) <= Date.parse(revision.finishedAt));
      assert.deepEqual(source.provenance, { runId: report.runId, treeId: tree.id, branchId: branch.id,
        revisionId: revision.id, revisionUid: revision.uid, parentRevisionId: revision.parentRevisionId,
        parentRevisionUid: revision.parentRevisionUid, parentArtifactSha256: revision.parentArtifactSha256,
        artifactSha256: null, checkEvidenceSha256: null, rememberId: receipt.rememberId, toolCallId: receipt.toolCallId });
      assert.ok(revision.privateMemoryIds.includes(source.id), "Completion retains deliberately authored note IDs");
      assert.ok(!authored.has(source.id));
      assert.ok(!report.memoryRecords.some(record => record.scope.kind === "global"
        && record.provenance.sourceMemoryId === source.id), "Authored notes cannot become verified promotion sources");
      const logs = events.filter(event => event.type === "memory_remember" && event.rememberId === receipt.rememberId);
      assert.equal(logs.length, 1);
      for (const key of Object.keys(receipt)) assert.deepEqual(logs[0][key], receipt[key]);
      const trace = traces.find(item => item.identity.role === "worker" && item.identity.tree === tree.id
        && item.identity.branch === branch.id && item.identity.revision === revision.id
        && item.events.some(event => event.type === "tool_execution_end" && event.toolName === "memory_remember"
          && !event.isError && event.result.details?.rememberId === receipt.rememberId));
      assert.ok(trace, "Every committed note has actual native SDK success evidence");
      const call = nativeWireCalls(trace).find(item => item.name === "memory_remember" && item.id === receipt.toolCallId);
      assert.ok(call?.arguments);
      assert.ok(trace.events.some(event => event.type === "tool_execution_start" && event.toolName === call.name
        && (event.toolCallId === undefined || event.toolCallId === call.id) && isDeepStrictEqual(event.args, call.arguments)),
      "Native remember wire arguments reach an actual SDK callback");
      assert.equal(call.arguments.content, source.content);
      const tags = canaryMemoryId !== undefined && source.id !== canaryMemoryId ? source.tags : expectedAuthoredTags;
      const includeTags = tags.length || (canaryMemoryId !== undefined && source.id !== canaryMemoryId && Object.hasOwn(call.arguments, "tags"));
      assert.deepEqual(call.arguments, { content: source.content, ...(includeTags ? { tags } : {}) });
      if (canaryMemoryId !== undefined) {
        const schema = call.request.payload.tools.find(tool => tool.function?.name === "memory_remember")?.function.parameters;
        assert.ok(schema, "Every scoped authored note has its actual native declaration");
        assert.deepEqual(Object.keys(schema.properties).sort(), ["content", "tags"]);
        assert.deepEqual(schema.required, ["content"]);
        assert.equal(schema.additionalProperties, false);
        assert.deepEqual(schema.properties.content, { type: "string", minLength: 1, maxLength: 4000 });
        assert.deepEqual(schema.properties.tags, { type: "array", maxItems: 16, uniqueItems: true,
          items: { type: "string", minLength: 1, maxLength: 64 } }, "Every scoped authored note retains the bounded optional-tag schema");
      }
      const eventIndex = trace.events.findIndex(event => event.type === "tool_execution_end"
        && event.toolName === "memory_remember" && !event.isError && event.result.details?.rememberId === receipt.rememberId);
      assert.deepEqual(trace.events[eventIndex].result.details, { rememberId: receipt.rememberId, memoryId: source.id });
      assert.equal(textContent(trace.events[eventIndex].result), "Remembered unverified private note: " + source.id);
      assertDelivered(trace, call.id, textContent(trace.events[eventIndex].result));
      authored.set(source.id, { source, receipt, trace, eventIndex });
    }
  }
  assert.ok(authored.size > 0, "The real model must author a native private note");
  assert.equal(authored.size, report.memoryRecords.filter(record => record.origin === "worker_remember").length);
  if (canaryMemoryId !== undefined) {
    const canary = authored.get(canaryMemoryId);
    assert.ok(canary && canary.receipt.revisionUid === "T1/A2" && canary.receipt.rememberId === "T1/A2/remember/1",
      "The requested canary ID identifies the current A2 first committed native note");
  }
  for (const trace of traces.filter(item => item.identity.role !== "worker")) {
    for (const request of trace.requests) for (const message of request.payload?.messages || []) {
      if (!["system", "user"].includes(message.role)) continue;
      const prompt = textContent(message);
      for (const { source } of authored.values()) assert.ok(!prompt.includes(source.id) && !prompt.includes(source.content),
        "Planner and verifier controller contexts cannot receive authored private note IDs or content");
    }
  }

  const recalls = [];
  for (const trace of traces) {
    if (trace.identity.role === "worker") assert.deepEqual(trace.configuredTools,
      ["read", "write", "edit", "memory_recall", "memory_forget", "memory_remember"]);
    else assert.ok(!trace.configuredTools.some(tool => ["memory_remember", "memory_recall", "memory_forget"].includes(tool)));
    const wireCalls = nativeWireCalls(trace);
    for (const [eventIndex, event] of trace.events.entries()) {
      if (event.type !== "tool_execution_end" || event.toolName !== "memory_recall" || event.isError) continue;
      const owner = sources.get(trace.identity.tree + "/" + trace.identity.revision);
      assert.ok(owner && owner.branch.id === trace.identity.branch && trace.identity.role === "worker");
      const receipt = owner.revision.memoryRecalls.find(item => item.recallId === event.result.details?.recallId);
      assert.ok(receipt, "Successful native recall has a saved controller receipt");
      const call = wireCalls.find(item => item.name === "memory_recall" && item.id === receipt.toolCallId);
      assert.ok(call?.arguments, "Recall has valid native provider tool_calls wire evidence");
      assert.equal(receipt.querySha256, digest(call.arguments.query));
      for (const [key, value] of Object.entries({ runId: report.runId, taskSha256: report.taskSha256,
        treeId: owner.tree.id, branchId: owner.branch.id, workerId: owner.branch.workerId,
        revisionId: owner.revision.id, revisionUid: owner.revision.uid,
        sourceCutoffRevisionId: owner.revision.parentRevisionId })) assert.equal(receipt[key], value);
      const text = textContent(event.result), records = returnedRecords(text);
      assert.equal(receipt.returnedTextSha256, digest(text));
      assert.equal(receipt.contextUtf8Bytes, records.length ? Buffer.byteLength(text, "utf8") : 0);
      assert.ok(receipt.contextUtf8Bytes <= 4096);
      assert.deepEqual(records.map(record => record.memory_id), receipt.suppliedIds);
      for (const entry of records) {
        const record = report.memoryRecords.find(item => item.id === entry.memory_id);
        assert.ok(record && record.scope.kind === "worker" && record.scope.workerId === owner.branch.workerId,
          "Recall supplies only the caller's private records");
        assert.equal(record.trust, "unverified");
        assert.equal(entry.trust, "unverified");
        assert.equal(record.content, entry.content);
        assert.equal(record.provenance.treeId, owner.tree.id);
        assert.equal(record.provenance.branchId, owner.branch.id);
        const source = sources.get(record.provenance.revisionUid).revision;
        assert.ok(source.revisionIndex <= owner.revision.revisionIndex);
        if (source === owner.revision) assert.ok(authored.has(record.id), "Only receipt-bound authored notes allow immediate recall");
        else assert.ok(source.finishedAt && Date.parse(source.finishedAt) <= Date.parse(owner.revision.finishedAt));
      }
      for (const record of report.memoryRecords.filter(item => item.scope.kind !== "worker"
        || item.scope.workerId !== owner.branch.workerId)) assert.ok(!text.includes(record.id));
      assertDelivered(trace, receipt.toolCallId, text);
      const logged = events.find(item => item.type === "memory_recall" && item.recallId === receipt.recallId);
      assert.ok(logged);
      for (const key of Object.keys(receipt)) assert.deepEqual(logged[key], receipt[key]);
      recalls.push({ trace, eventIndex, receipt, text });
    }
  }

  const forgotten = new Set(), transitions = [];
  for (const [index, action] of report.memoryForgets.entries()) {
    assert.equal(action.forgetId, report.runId + "/forget/" + (index + 1));
    assert.equal(action.recordSha256, unsignedHash(action));
    assert.equal(action.runId, report.runId);
    assert.equal(action.taskSha256, report.taskSha256);
    assert.ok(!forgotten.has(action.memoryId), "A source can be retired only once");
    forgotten.add(action.memoryId);
    const source = report.memoryRecords.find(record => record.id === action.memoryId);
    const owner = sources.get(action.revisionUid), previous = sources.get(action.sourceRevisionUid);
    assert.ok(source && owner && previous);
    assert.equal(source.type, "info");
    assert.equal(source.scope.kind, "worker");
    assert.equal(source.scope.workerId, owner.branch.workerId);
    assert.equal(source.createdByWorkerId, owner.branch.workerId);
    assert.equal(source.trust, "unverified");
    assert.equal(source.lifecycle, "active", "Creation lifecycle stays unchanged; transition controls recall");
    assert.equal(source.recordSha256, action.sourceRecordSha256);
    assert.equal(source.provenance.revisionUid, action.sourceRevisionUid);
    assert.equal(owner.branch, previous.branch);
    assert.equal(action.treeId, owner.tree.id);
    assert.equal(action.branchId, owner.branch.id);
    assert.equal(action.workerId, owner.branch.workerId);
    assert.equal(action.revisionId, owner.revision.id);
    if (source.origin === "worker_remember") {
      assert.ok(authored.has(source.id));
      assert.ok(previous.revision.revisionIndex <= owner.revision.revisionIndex);
      assert.ok(Date.parse(authored.get(source.id).receipt.createdAt) <= Date.parse(action.forgottenAt));
      if (previous.revision !== owner.revision) {
        assert.ok(previous.revision.finishedAt && Date.parse(previous.revision.finishedAt) <= Date.parse(action.forgottenAt));
      }
    } else {
      assert.ok(previous.revision.finishedAt && previous.revision.revisionIndex < owner.revision.revisionIndex);
      assert.ok(Date.parse(previous.revision.finishedAt) <= Date.parse(action.forgottenAt));
    }
    assert.ok(Date.parse(action.forgottenAt) <= Date.parse(owner.revision.finishedAt));
    assert.ok(!report.memoryRecords.some(record => record.scope.kind === "global"
      && record.provenance.sourceMemoryId === source.id), "Verified fact sources remain protected");
    const logs = events.filter(event => event.type === "memory_forgotten" && event.forgetId === action.forgetId);
    assert.equal(logs.length, 1);
    for (const key of Object.keys(action)) assert.deepEqual(logs[0][key], action[key]);
    const trace = traces.find(item => item.identity.role === "worker" && item.identity.tree === action.treeId
      && item.identity.branch === action.branchId && item.identity.revision === action.revisionId
      && item.events.some(event => event.type === "tool_execution_end" && event.toolName === "memory_forget"
        && !event.isError && event.result.details?.forgetId === action.forgetId));
    assert.ok(trace, "Committed forget has a successful actual native callback result");
    const call = nativeWireCalls(trace).find(item => item.id === action.toolCallId && item.name === "memory_forget");
    assert.ok(call?.arguments, "Forget has valid native provider tool_calls wire evidence");
    assert.equal(call.arguments.memoryId, source.id);
    assert.ok(Object.keys(call.arguments).every(key => ["memoryId", "reason"].includes(key)));
    assert.equal(action.reason, call.arguments.reason ?? "agent-requested forgetting");
    const eventIndex = trace.events.findIndex(event => event.type === "tool_execution_end" && event.toolName === "memory_forget"
      && !event.isError && event.result.details?.forgetId === action.forgetId);
    const result = trace.events[eventIndex].result;
    assert.deepEqual(result.details, { forgetId: action.forgetId, memoryId: source.id });
    assertDelivered(trace, action.toolCallId, textContent(result));
    if (source.origin === "worker_remember" && action.sourceRevisionUid === "T1/A2" && action.revisionUid === "T1/A2"
      && (canaryMemoryId === undefined || source.id === canaryMemoryId)) {
      const before = recalls.find(item => item.trace === trace && item.eventIndex < eventIndex
        && item.receipt.suppliedIds.includes(source.id));
      const after = recalls.find(item => item.trace === trace && item.eventIndex > eventIndex
        && item.receipt.querySha256 === before?.receipt.querySha256
        && item.receipt.omitted.some(omission => omission.id === source.id && omission.reason === "forgotten"));
      const remembered = authored.get(source.id);
      assert.ok(before && after && remembered.trace === trace && remembered.eventIndex < before.eventIndex,
        "A2 actually saves own info, immediately recalls it, forgets it, then recalls the same query with omission in one session");
      assert.ok(!after.text.includes(source.id));
      assert.ok(trace.requests.some(request => request.payload?.messages.some(message =>
        textContent(message).includes("LIVE DIAGNOSTIC INSTRUCTION"))), "Explicit diagnostic instructions are disclosed");
      const parent = sources.get(owner.revision.parentRevisionUid).revision;
      assert.equal(owner.revision.memoryReceipt.suppliedRevisionDiagnosis, parent.diagnosis);
      const episode = report.memoryRecords.find(record => record.type === "episode" && record.scope.kind === "worker"
        && record.provenance.revisionUid === parent.uid);
      assert.ok(episode && owner.revision.memoryReceipt.suppliedPrivateMemoryIds.includes(episode.id));
      assert.equal(episode.createdByWorkerId, null);
      assert.ok(!forgotten.has(episode.id), "The exact-parent controller diagnosis remains available");
      const repairedSource = await readFile(path.join(owner.revision.workspace, "solution.py"), "utf8");
      assert.ok(nativeWireCalls(trace, ["write", "edit"]).some(call => typeof call.arguments?.path === "string"
        && path.resolve(owner.revision.workspace, call.arguments.path) === path.join(owner.revision.workspace, "solution.py")
        && (call.name === "edit" || call.arguments.content === repairedSource) && successfulNativeRepair(trace, call)
        && trace.events.slice(after.eventIndex + 1).some(event => event.type === "tool_execution_start"
          && event.toolName === call.name && isDeepStrictEqual(event.args, call.arguments))),
      "The same real worker session repairs the inherited source after its four memory steps");
      transitions.push({ forgetId: action.forgetId, sourceMemoryId: source.id, revisionUid: action.revisionUid,
        rememberId: remembered.receipt.rememberId,
        beforeRecallId: before.receipt.recallId, afterRecallId: after.receipt.recallId,
        nativeResultsReturnedToModel: true, protectedParentDiagnosis: true });
    }
  }
  assert.ok(transitions.length > 0, "The controlled A2 worker has a verified same-session authored-note lifecycle");
  const scoreboard = await runFile(process.execPath, [runtime, "--scoreboard", runDir], { maxBuffer: 1024 * 1024 });
  const privateCounts = report.trees[0].branches.map(branch => {
    const expected = report.memoryRecords.filter(record => record.scope.kind === "worker" && record.scope.workerId === branch.workerId
      && record.lifecycle === "active" && !forgotten.has(record.id)).length;
    const line = scoreboard.stdout.split(/\r?\n/).find(row => new RegExp("^" + branch.id + "\\s+\\d+\\s+").test(row));
    assert.ok(line, "Public scoreboard has a branch row");
    assert.equal(Number(line.trim().split(/\s+/)[5]), expected, "Active private counts exclude forgotten summaries");
    return { branchId: branch.id, active: expected };
  });
  return { acceptance: "PASS", sourceSha256: sourceHash, sourceCurrentlyMatches,
    liveScope: "Real Pi SDK/DiffusionGemma; disclosed same-session remember/recall/forget/recall and imposed A1 failure",
    controlledRepair: core.controlledRepair, championCopyMatches: true, championReplayVerified: true, trustedChecksUnchanged: true,
    selectionAfterAllTerminal: core.selectionAfterAllTerminal, transitions, privateCounts,
    immutableMemoryCreationEvents: true, immutableAuthoringReceipts: true, authoredNoteCount: authored.size,
    nativeProviderWireVerified: true,
    recoveredProviderFailures: core.recoveredProviderFailures, usage: report.usage };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const evidenceDir = path.resolve(process.argv[2] || ".");
  const sourceDir = process.argv[3] ? path.resolve(process.argv[3]) : path.dirname(evidenceDir);
  console.log(JSON.stringify(await inspectWorkerRememberRun(evidenceDir, sourceDir), null, 2));
}

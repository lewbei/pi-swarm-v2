import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

// Frozen public CLI worlds, actual captured initial requests, and their executed
// sources are development fixtures. These tests do not launch models or checks.
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixture = path.join(root, "tests/fixtures/champion-undecided-authority");
const script = process.env.PI_SWARM_UNDECIDED_AUTHORITY_RUNTIME || path.join(root, "pi_swarm.mjs");
const api = await import(pathToFileURL(script));
const provenance = JSON.parse(await readFile(path.join(fixture, "provenance.json"), "utf8"));
const sha256 = value => createHash("sha256").update(value).digest("hex");
const canonicalValue = value => Array.isArray(value) ? value.map(canonicalValue)
  : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalValue(value[key])])) : value;
const canonical = value => JSON.stringify(canonicalValue(value));
const hash = value => sha256(canonical(value));
const examples = new Map();
const inputFields = ["scope", "promptSha256", "promptBytes", "cwd", "tools", "configuredProvider", "configuredModel", "configuredThinking"];

async function example(name) {
  if (!examples.has(name)) examples.set(name, (async () => {
    const file = path.join(fixture, name + "-world.json");
    const bytes = await readFile(file), world = JSON.parse(bytes);
    const captured = JSON.parse(await readFile(path.join(fixture, name + "-receipt.json"), "utf8"));
    const requestBytes = await readFile(path.join(fixture, name + "-requests.json"));
    const requests = JSON.parse(requestBytes);
    const source = await readFile(path.join(fixture, provenance.cases[name].sourceSnapshot));
    assert.equal(sha256(bytes), provenance.cases[name].worldSha256);
    assert.equal(sha256(bytes), captured.sha256, "actual independent CLI receipt anchors unchanged world bytes");
    assert.equal(sha256(source), world.payload.runtimeSha256, "frozen execution source is independent of the current runtime");
    assert.equal(sha256(requestBytes), provenance.cases[name].requestSha256);
    assert.equal(requests.length, world.payload.tree.comparisonAttempts.length);
    requests.forEach((request, index) => {
      const attempt = world.payload.tree.comparisonAttempts[index];
      assert.equal(sha256(request.prompt), attempt.request.promptSha256);
      assert.equal(Buffer.byteLength(request.prompt), attempt.request.promptBytes);
      assert.deepEqual(request.tools, []);
      assert.equal(request.noTools, "all");
      assert.equal(attempt.request.promptSubmitted, true);
    });
    const receipt = { ...captured, path: file };
    return { world, file, receipt, context: contextFor(world), requests };
  })());
  return examples.get(name);
}

function contextFor(world) {
  const payload = world.payload;
  return { schemaVersion: 1, runId: payload.runId, treeId: payload.treeId,
    taskSha256: payload.taskSha256, runtimeSha256: payload.runtimeSha256,
    policySha256: payload.policy.sha256, baselineSha256: payload.baselineSha256, checksSha256: payload.check.sha256 };
}

function witnesses(action, payload) {
  return (action.request.targets || []).map(target => {
    const revisionUid = payload.treeId + "/" + target.branchId + target.nextRevisionIndex;
    const revision = payload.tree.branches.find(branch => branch.id === target.branchId).revisions.find(item => item.uid === revisionUid);
    const request = revision.workerAttempts[0].request;
    return { revisionUid, sha256: hash(Object.fromEntries(inputFields.map(key => [key, request[key]]))) };
  });
}

function rehashSelection(tree) {
  const { sha256: ignored, ...body } = tree.selection;
  tree.selection.sha256 = hash(body);
}

async function withChangedWorld(name, mutate, check) {
  const captured = await example(name), world = structuredClone(captured.world);
  mutate(world);
  world.payloadSha256 = hash(world.payload);
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-undecided-authority-"));
  const file = path.join(directory, "world.json"), bytes = canonical(world) + "\n";
  const receipt = { ...captured.receipt, path: file, policySha256: world.payload.policy.sha256,
    payloadSha256: world.payloadSha256, sha256: sha256(bytes) };
  try {
    await writeFile(file, bytes);
    await check({ world, file, receipt, context: contextFor(world) });
  } finally { await rm(directory, { recursive: true, force: true }); }
}

for (const name of ["unknown", "unknown-empty", "winner"]) {
  test(`frozen actual ${name} outcome remains readable without current-source pins or artifact access`, async () => {
    const captured = await example(name);
    const world = await api.readTreeWorld(captured.file, captured.receipt);
    const replay = await api.openHistoricalReplay(captured.file, captured.receipt, captured.context);
    assert.equal(replay.observe().status, "READY");
    for (const action of world.payload.tree.explorationActions) {
      assert.equal(replay.step(action.request, witnesses(action, world.payload)).status, "OBSERVED_EXACT");
    }
    assert.equal(replay.observe().status, "COMPLETED");
    assert.equal(replay.observe().completion.recordedSelection.kind, name === "winner" ? "WINNER" : "UNKNOWN");
    if (name !== "winner") {
      assert.equal(replay.observe().completion.recordedChampion, null);
      assert.equal(replay.observe().completion.recordedVerifiedCandidates.length, 4);
    }
  });
}

test("historical pool success earns one credit under criterion revision three and counts comparison recovery", async () => {
  const captured = await example("unknown-empty");
  const comparison = await api.compareHistoricalPolicies(captured.file, captured.receipt, captured.context, []);
  const tree = captured.world.payload.tree;
  const attempts = [...tree.plannerAttempts, ...tree.plannerRepairAttempts, ...tree.comparisonAttempts,
    ...tree.branches.flatMap(branch => branch.revisions.flatMap(revision => [...revision.workerAttempts, ...revision.verifierAttempts]))];
  assert.equal(comparison.criterion.revision, 3);
  assert.equal(comparison.traces[0].status, "COMPLETED");
  assert.equal(comparison.traces[0].score.verifiedSuccess, 1);
  assert.equal(comparison.traces[0].score.recordedSdkAttempts, attempts.length);
  assert.equal(comparison.traces[0].measurements.attemptsByRole.comparator, 2);
});

const invalidUnknown = [
  ["missing candidate", tree => { tree.verifiedCandidates.pop(); }],
  ["duplicate candidate", tree => { tree.verifiedCandidates[1] = structuredClone(tree.verifiedCandidates[0]); }],
  ["foreign candidate identity", tree => { tree.verifiedCandidates[0].revisionUid = "foreign/A1"; }],
  ["changed candidate hash", tree => { tree.verifiedCandidates[0].sha256 = "0".repeat(64); }],
  ["foreign candidate workspace", tree => { tree.verifiedCandidates[0].workspace += "/foreign"; }],
  ["earlier B revision", tree => {
    const branch = tree.branches.find(item => item.id === "B"), earlier = branch.revisions[0];
    Object.assign(tree.verifiedCandidates.find(item => item.branchId === "B"), { revisionId: earlier.id, revisionUid: earlier.uid,
      sha256: earlier.artifactSha256, workspace: earlier.workspace });
  }],
  ["stale own-parent lineage", tree => { tree.branches.find(item => item.id === "B").revisions.at(-1).parentRevisionUid = "T1/A1"; }],
  ["failed executable checks", tree => { const revision = tree.branches[0].revisions.at(-1); revision.checks.status = "FAIL"; revision.checks.exitCode = 1; }],
  ["malformed review failure", tree => { tree.branches[0].revisions.at(-1).verifierRecord.status = "FAILED"; }],
  ["foreign branch review", tree => { tree.branches[0].revisions.at(-1).verifierRecord.identity.branchId = "B"; }],
  ["stale review artifact", tree => { tree.branches[0].revisions.at(-1).verifierRecord.artifactSha256 = "0".repeat(64); }],
  ["missing comparison response", tree => { tree.comparisonResponses = []; }],
  ["missing comparison attempts", tree => { tree.comparisonAttempts = []; }],
  ["missing exact request", tree => { delete tree.comparisonAttempts[0].request; }],
  ["stale request hash", tree => { tree.comparisonAttempts[0].request.promptSha256 = "0".repeat(64); }],
  ["wrong request label", tree => { tree.comparisonAttempts[0].label = "T2 comparison"; }],
  ["invalid attempt number", tree => { tree.comparisonAttempts[0].number = 0; }],
  ["unfinished comparison", tree => { tree.comparisonAttempts[0].finishedAt = null; }],
  ["unsubmitted successful comparison", tree => { tree.comparisonAttempts[0].request.promptSubmitted = false; }],
  ["comparison tool authority", tree => { tree.comparisonAttempts[0].request.tools = ["read"]; }],
  ["comparison native tool use", tree => { tree.comparisonAttempts[0].toolCalls = 1; }],
  ["fabricated selected candidate", tree => { tree.selection.selectedCandidateId = tree.selection.candidates[0].candidateId; rehashSelection(tree); }],
  ["fabricated ranking top ID", tree => { tree.selection.topCandidateIds = [tree.selection.candidates[0].candidateId]; rehashSelection(tree); }],
  ["changed comparison reason", tree => { tree.selection.reason = "This candidate is superior."; rehashSelection(tree); }],
];
for (const [label, mutate] of invalidUnknown) {
  test(`UNKNOWN world rejects ${label} even after outer hashes are resealed`, async () => {
    await withChangedWorld("unknown", world => mutate(world.payload.tree), async changed => {
      await assert.rejects(api.openHistoricalReplay(changed.file, changed.receipt, changed.context),
        /comparison|selection|pool|candidate|request|review|binding|history/i);
    });
  });
}

test("UNKNOWN world rejects trusted check substitution after outer hashes are resealed", async () => {
  await withChangedWorld("unknown", world => { world.payload.check.sha256 = "0".repeat(64); }, async changed => {
    await assert.rejects(api.openHistoricalReplay(changed.file, changed.receipt, changed.context), /comparison|selection|check|scope/i);
  });
});

test("a genuine valid WINNER receipt cannot be rewritten as an undecided verified pool", async () => {
  await withChangedWorld("winner", world => {
    const tree = world.payload.tree;
    tree.status = "VERIFIED_CANDIDATES"; tree.champion = null;
    tree.verifiedCandidates = tree.selection.candidates.map(candidate => {
      const branch = tree.branches.find(item => item.revisions.at(-1).uid === candidate.revisionUid), revision = branch.revisions.at(-1);
      return { treeId: tree.id, branchId: branch.id, revisionId: revision.id, revisionUid: revision.uid,
        sha256: revision.artifactSha256, workspace: revision.workspace };
    });
    Object.assign(tree.selection, { kind: "UNKNOWN", topCandidateIds: [], selectedCandidateId: null,
      reason: "Comparison returned UNKNOWN; no supported comparative outcome" });
    rehashSelection(tree);
  }, async changed => {
    await assert.rejects(api.openHistoricalReplay(changed.file, changed.receipt, changed.context), /supported ranking cannot become UNKNOWN/i);
  });
});

test("old comparative policy cannot silently acquire undecided-pool success semantics", async () => {
  await withChangedWorld("unknown", world => {
    const payload = world.payload, tree = payload.tree, policy = payload.policy;
    policy.definition.selection = policy.definition.selection.replace("; preserve verified candidates when comparison is undecided", "");
    policy.definition.stopping = policy.definition.stopping.filter(item => item !== "verified candidates with champion undecided");
    const { sha256: ignored, ...body } = policy; policy.sha256 = hash(body);
    tree.explorationPolicy = structuredClone(policy); tree.policySha256 = policy.sha256;
    tree.selection.rule = policy.definition.selection; rehashSelection(tree);
  }, async changed => {
    await assert.rejects(api.openHistoricalReplay(changed.file, changed.receipt, changed.context), /requires its recorded controller authority/i);
  });
});

test("an actual empty comparison recovery cannot claim its first request was never submitted", async () => {
  const captured = await example("unknown-empty");
  assert.deepEqual(captured.world.payload.tree.comparisonAttempts.map(attempt => [attempt.number, attempt.status]),
    [[1, "EMPTY_REPLY"], [2, "SUCCEEDED"]]);
  await withChangedWorld("unknown-empty", world => {
    world.payload.tree.comparisonAttempts[0].request.promptSubmitted = false;
  }, async changed => {
    await assert.rejects(api.openHistoricalReplay(changed.file, changed.receipt, changed.context), /comparison|request|submitted|selection/i);
  });
});

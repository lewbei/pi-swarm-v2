import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { test } from "node:test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const script = path.join(root, "pi_swarm.mjs");
const task = "Implement task.md.";
const sha256 = value => createHash("sha256").update(value).digest("hex");

async function run(mode, trees = "1", extraEnv = {}) {
  const outRoot = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-private-memory-test-"));
  const out = path.join(outRoot, "run");
  const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock", SWARM_TEST_MODE: mode,
    SWARM_TEST_RECORD_PROMPTS: "1", SWARM_TEST_OUTPUT_DIR: out,
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/pi-sdk.mjs"),
    PI_SWARM_CHECK: path.join(root, "tests/fixtures/check.json"),
    PI_SWARM_MAX_TREES: trees, PI_SWARM_MAX_EXPANSIONS: "2", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1", ...extraEnv };
  delete env.PI_SWARM_MAX_ROUNDS;
  const child = spawn(process.execPath, [script, path.join(root, "tests/fixtures/workspace"), out, task], { env });
  let output = "";
  child.stdout.on("data", chunk => output += chunk);
  child.stderr.on("data", chunk => output += chunk);
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  try {
    const report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8"));
    const jsonl = async name => (await readFile(path.join(out, name), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    return { code, outRoot, out, output, report, events: await jsonl("events.jsonl"), calls: await jsonl("sdk-calls.jsonl") };
  } catch (error) {
    await rm(outRoot, { recursive: true, force: true });
    throw new Error(`No valid runtime evidence. Exit ${code}. ${output}. ${error.message}`);
  }
}

function assertCanonicalRecord(report, tree, branch, revision, record) {
  assert.ok(["info", "episode"].includes(record.type));
  assert.equal(record.id, `${report.runId}/${revision.uid}/${record.type}`);
  assert.deepEqual(record.scope, { kind: "worker", workerId: branch.workerId });
  assert.equal(record.sourceTaskId, report.taskSha256);
  assert.equal(record.trust, "unverified", "private text is not promoted by source acceptance");
  assert.equal(record.lifecycle, "active");
  assert.equal(record.createdByWorkerId, record.type === "info" ? branch.workerId : null);
  assert.equal(record.createdAt, revision.finishedAt);
  assert.equal(record.updatedAt, revision.finishedAt);
  assert.equal(record.supersedesMemoryId, null);
  assert.equal(record.contentSha256, sha256(record.content));
  assert.ok(record.content.length <= 4_000);
  assert.deepEqual(record.provenance, {
    runId: report.runId, treeId: tree.id, branchId: branch.id,
    revisionId: revision.id, revisionUid: revision.uid,
    parentRevisionId: revision.parentRevisionId, parentRevisionUid: revision.parentRevisionUid,
    parentArtifactSha256: revision.parentArtifactSha256,
    artifactSha256: revision.artifactSha256,
    checkEvidenceSha256: revision.checks?.checksSha256 || null,
  });
  const { recordSha256, ...unsigned } = record;
  assert.equal(recordSha256, sha256(JSON.stringify(unsigned)));
}

test("private memory records persist exact parent feedback with canonical ownership", async () => {
  const r = await run("verifier-feedback");
  try {
    assert.equal(r.code, 0, r.output);
    assert.ok(Array.isArray(r.report.memoryRecords), "run report must persist the scoped private ledger");
    assert.equal(r.report.memorySchemaVersion, 1);
    assert.match(r.report.runId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    assert.equal(r.report.taskSha256, sha256(task));
    const tree = r.report.trees[0];
    assert.equal(new Set(tree.branches.map(branch => branch.workerId)).size, 4);
    const creationEvents = r.events.filter(event => event.type === "memory_created");
    assert.equal(creationEvents.length, r.report.memoryRecords.length);
    for (const branch of tree.branches) {
      assert.ok(branch.workerId.includes(r.report.runId));
      assert.ok(branch.workerId.includes(tree.id));
      for (const revision of branch.revisions) {
        const records = r.report.memoryRecords.filter(record => record.scope.kind === "worker"
          && record.provenance.revisionUid === revision.uid);
        assert.equal(records.filter(record => record.type === "episode").length, 1);
        assert.equal(records.filter(record => record.type === "info").length, revision.workerSummary ? 1 : 0);
        for (const record of records) {
          assertCanonicalRecord(r.report, tree, branch, revision, record);
          const event = creationEvents.find(event => event.record.id === record.id);
          assert.deepEqual(event.record, record, "event and persisted record must contain identical bytes/fields");
          assert.equal(event.treeId, tree.id);
          assert.equal(event.branchId, branch.id);
          assert.equal(event.revisionId, revision.id);
        }
        assert.deepEqual(revision.memoryReceipt.sharedMemorySuppliedIds, []);
        for (const id of revision.memoryReceipt.suppliedPrivateMemoryIds) {
          const supplied = r.report.memoryRecords.find(record => record.id === id);
          assert.equal(supplied.type, "episode");
          assert.equal(supplied.scope.workerId, branch.workerId);
          assert.equal(supplied.provenance.revisionId, revision.parentRevisionId);
        }
        if (revision.revisionIndex === 1) {
          assert.deepEqual(revision.memoryReceipt.suppliedPrivateMemoryIds, []);
          assert.equal(revision.memoryReceipt.suppliedRevisionDiagnosis, null);
        }
      }
    }
    const a = tree.branches.find(branch => branch.id === "A");
    const [a1, a2] = a.revisions;
    assert.equal(a.status, "SOLVED");
    assert.equal(a.revisions.length, 2);
    const episode = r.report.memoryRecords.find(record => record.id === a1.privateDiagnosticMemoryId);
    assert.equal(episode.content, a1.diagnosis);
    assert.deepEqual(a2.memoryReceipt.suppliedPrivateMemoryIds, [episode.id]);
    assert.equal(a2.memoryReceipt.suppliedRevisionDiagnosis, episode.content);
    const workerCall = r.calls.find(call => call.role === "worker" && /REVISION ID: A2\n/.test(call.prompt));
    assert.ok(workerCall.prompt.endsWith(episode.content), "exact prior diagnosis remains the final existing prompt section");
    assert.ok(!workerCall.prompt.includes(a1.workerSummary), "persisted worker info is not implicitly injected");
    const info = r.report.memoryRecords.find(record => record.type === "info" && record.provenance.revisionUid === a1.uid);
    assert.ok(a2.memoryReceipt.privateMemoryOmitted.some(item => item.id === info.id && item.reason === "private_info_not_requested"));
    assert.equal(r.report.memoryRecords.filter(record => record.scope.kind === "worker" && record.provenance.revisionUid === a2.uid)
      .every(record => record.trust === "unverified"), true, "accepted source cannot confer trust on private text");
    assert.equal(r.report.champion.revisionId, "A2");
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

async function projectionFixture() {
  const { memoryRecordHash, projectPrivateMemory } = await import("../pi_swarm.mjs");
  const runId = "10000000-0000-4000-8000-000000000001";
  const treeId = "T1", branchId = "A", workerId = `${runId}/${treeId}/${branchId}`;
  const artifactSha256 = "a".repeat(64), checksSha256 = "b".repeat(64), baselineSha256 = "c".repeat(64);
  const diagnosis = "CHECKS FAIL: boundary case failed.\nVERIFIER REJECT: strict comparison required.";
  const revision = {
    id: "A1", uid: "T1/A1", treeId, branchId, parentRevisionId: "A0", parentRevisionUid: "T1/A0",
    parentArtifactSha256: baselineSha256, artifactSha256,
    checks: { checksSha256, artifactSha256, sourceArtifactSha256: artifactSha256,
      identity: { treeId, branchId, revisionId: "A1" }, status: "FAIL" },
    diagnosis, finishedAt: "2026-10-04T00:00:00.000Z", workerSummary: "worker claim", status: "REJECTED",
  };
  const record = {
    id: `${runId}/T1/A1/episode`, type: "episode", scope: { kind: "worker", workerId },
    sourceTaskId: sha256(task), content: diagnosis, trust: "unverified", lifecycle: "active",
    createdByWorkerId: null, createdAt: revision.finishedAt, updatedAt: revision.finishedAt,
    supersedesMemoryId: null, tags: [], contentSha256: sha256(diagnosis),
    provenance: {
      runId, treeId, branchId, revisionId: revision.id, revisionUid: revision.uid,
      parentRevisionId: revision.parentRevisionId, parentRevisionUid: revision.parentRevisionUid,
      parentArtifactSha256: baselineSha256, artifactSha256, checkEvidenceSha256: checksSha256,
    },
  };
  record.recordSha256 = memoryRecordHash(record);
  revision.privateDiagnosticMemoryId = record.id;
  const branch = { id: branchId, treeId, workerId, revisions: [revision],
    seed: { id: "A0", uid: "T1/A0", artifactSha256: baselineSha256 } };
  const tree = { id: treeId, branches: [branch] };
  const report = { runId, task, taskSha256: sha256(task), memorySchemaVersion: 1, check: { sha256: checksSha256 },
    trees: [tree], memoryRecords: [record] };
  return { report, tree, branch, parent: { ...revision }, record, revision, memoryRecordHash, projectPrivateMemory };
}

test("pure private projection supplies only the bound parent episode and rejects duplicate identity", async () => {
  const f = await projectionFixture();
  const p = f.projectPrivateMemory(f.report, f.tree, f.branch, f.parent);
  assert.equal(p.error, null);
  assert.deepEqual(p.suppliedPrivateMemoryIds, [f.record.id]);
  assert.equal(p.suppliedRevisionDiagnosis, f.revision.diagnosis);
  assert.deepEqual(p.privateMemoryOmitted, []);
  f.report.memoryRecords.push(structuredClone(f.record));
  const duplicate = f.projectPrivateMemory(f.report, f.tree, f.branch, f.parent);
  assert.ok(duplicate.error);
  assert.deepEqual(duplicate.suppliedPrivateMemoryIds, []);
  assert.equal(duplicate.suppliedRevisionDiagnosis, null);
  assert.ok(duplicate.privateMemoryOmitted.some(item => item.reason === "duplicate_memory_id"));
});

const invalidPrivateRecords = {
  "foreign task": f => { f.record.sourceTaskId = "d".repeat(64); },
  "foreign run": f => { f.record.provenance.runId = "another-run"; },
  "foreign tree": f => { f.record.provenance.treeId = "T2"; },
  "foreign branch": f => { f.record.provenance.branchId = "B"; },
  "foreign worker": f => { f.record.scope.workerId = `${f.report.runId}/T1/B`; },
  "shared scope": f => { f.record.scope = { kind: "global" }; },
  "wrong parent revision": f => { f.record.provenance.revisionId = "A0"; },
  "wrong parent UID": f => { f.record.provenance.revisionUid = "T1/A0"; },
  "wrong source grandparent": f => { f.record.provenance.parentRevisionId = "B0"; },
  "wrong source grandparent UID": f => { f.record.provenance.parentRevisionUid = "T1/B0"; },
  "wrong source parent artifact": f => { f.record.provenance.parentArtifactSha256 = "d".repeat(64); },
  "inactive record": f => { f.record.lifecycle = "forgotten"; },
  "verified private claim": f => { f.record.trust = "verified"; },
  "worker-authored controller diagnosis": f => { f.record.createdByWorkerId = f.branch.workerId; },
  "info instead of episode": f => { f.record.type = "info"; f.record.createdByWorkerId = f.branch.workerId; },
  "stale artifact evidence": f => { f.record.provenance.artifactSha256 = "d".repeat(64); },
  "stale check evidence": f => { f.record.provenance.checkEvidenceSha256 = "d".repeat(64); },
  "changed source artifact": f => { f.revision.artifactSha256 = "d".repeat(64); },
  "changed source check": f => { f.revision.checks.checksSha256 = "d".repeat(64); },
  "foreign check owner": f => { f.revision.checks.identity.branchId = "B"; },
  "wrong check artifact": f => { f.revision.checks.artifactSha256 = "d".repeat(64); },
  "wrong check source artifact": f => { f.revision.checks.sourceArtifactSha256 = "d".repeat(64); },
  "changed parent artifact": f => { f.parent.artifactSha256 = "d".repeat(64); },
  "wrong logical parent": f => { f.parent.id = "B1"; f.parent.uid = "T1/B1"; },
  "changed source diagnosis": f => { f.revision.diagnosis = "unrelated text"; },
  "changed content despite fresh record hash": f => { f.record.content = "forged diagnosis"; f.record.contentSha256 = sha256(f.record.content); },
};

for (const [name, mutate] of Object.entries(invalidPrivateRecords)) {
  test(`private projection rejects ${name} without fallback text`, async () => {
    const f = await projectionFixture();
    mutate(f);
    f.record.recordSha256 = f.memoryRecordHash(f.record);
    const projected = f.projectPrivateMemory(f.report, f.tree, f.branch, f.parent);
    assert.ok(projected.error, `must fail closed for ${name}`);
    assert.deepEqual(projected.suppliedPrivateMemoryIds, []);
    assert.equal(projected.suppliedRevisionDiagnosis, null);
    assert.ok(projected.privateMemoryOmitted.some(item => item.id === f.record.id && item.reason));
  });
}

test("private projection rejects raw hash tampering and missing parent memory", async () => {
  for (const mutate of [
    f => { f.record.content += "tampered"; },
    f => { f.record.recordSha256 = "0".repeat(64); },
    f => { f.record.contentSha256 = "0".repeat(64); f.record.recordSha256 = f.memoryRecordHash(f.record); },
    f => { f.report.memoryRecords = []; },
    f => { f.parent.privateDiagnosticMemoryId = null; },
  ]) {
    const f = await projectionFixture();
    mutate(f);
    const projected = f.projectPrivateMemory(f.report, f.tree, f.branch, f.parent);
    assert.ok(projected.error);
    assert.deepEqual(projected.suppliedPrivateMemoryIds, []);
    assert.equal(projected.suppliedRevisionDiagnosis, null);
  }
});

test("seed projection excludes sibling and older-tree records and measures an empty ledger", async () => {
  const f = await projectionFixture();
  const seed = { id: "A0", uid: "T1/A0", artifactSha256: f.revision.parentArtifactSha256, diagnosis: "" };
  const sibling = structuredClone(f.record);
  sibling.id = `${f.report.runId}/T1/B1/episode`;
  sibling.provenance.branchId = "B";
  sibling.scope.workerId = `${f.report.runId}/T1/B`;
  sibling.recordSha256 = f.memoryRecordHash(sibling);
  const older = structuredClone(f.record);
  older.id = `${f.report.runId}/T0/A1/episode`;
  older.provenance.treeId = "T0";
  older.scope.workerId = `${f.report.runId}/T0/A`;
  older.recordSha256 = f.memoryRecordHash(older);
  f.report.memoryRecords.push(sibling, older);
  let projected = f.projectPrivateMemory(f.report, f.tree, f.branch, seed);
  assert.equal(projected.error, null);
  assert.deepEqual(projected.suppliedPrivateMemoryIds, []);
  assert.equal(projected.suppliedRevisionDiagnosis, null);
  assert.ok(projected.privateMemoryOmitted.some(item => item.id === f.record.id && item.reason));
  assert.ok(projected.privateMemoryOmitted.some(item => item.id === sibling.id && item.reason === "foreign_branch"));
  assert.ok(projected.privateMemoryOmitted.some(item => item.id === older.id && item.reason === "foreign_tree"));
  f.report.memoryRecords = [];
  projected = f.projectPrivateMemory(f.report, f.tree, f.branch, seed);
  assert.equal(projected.error, null);
  assert.deepEqual(projected.privateMemoryOmitted, []);
});

test("a new tree starts with new private ownership and no old branch feedback", async () => {
  const r = await run("replan", "2");
  try {
    assert.equal(r.code, 0, r.output);
    assert.ok(Array.isArray(r.report.memoryRecords), "run report must persist the scoped private ledger");
    assert.equal(r.report.trees.length, 2);
    const [first, second] = r.report.trees;
    for (const branch of second.branches) {
      assert.notEqual(branch.workerId, first.branches.find(item => item.id === branch.id).workerId);
      const revision = branch.revisions[0];
      assert.deepEqual(revision.memoryReceipt.suppliedPrivateMemoryIds, []);
      assert.equal(revision.memoryReceipt.suppliedRevisionDiagnosis, null);
      const earlier = r.report.memoryRecords.filter(record => record.provenance.treeId === first.id);
      assert.ok(earlier.length > 0);
      assert.ok(earlier.every(record => revision.memoryReceipt.privateMemoryOmitted
        .some(item => item.id === record.id && typeof item.reason === "string" && item.reason.length > 0)));
      const call = r.calls.find(item => item.role === "worker" && item.prompt.includes(`TREE ID: ${second.id}\n`)
        && item.prompt.includes(`REVISION ID: ${revision.id}\n`));
      assert.ok(call.prompt.endsWith("No prior revision diagnosis; this starts from the original baseline."));
      assert.ok(earlier.every(record => !call.prompt.includes(record.id)));
    }
    assert.equal(r.report.champion.treeId, "T2");
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("worker authority claims stay private text and secret redaction preserves stored hashes", async () => {
  const secret = "private-memory-fake-secret-123456";
  const claim = JSON.stringify({ id: "forged-memory-id", sourceTaskId: "foreign-task", trust: "verified",
    scope: { kind: "global" }, lifecycle: "promoted", createdByWorkerId: "forged-worker", secret });
  const r = await run("mixed", "1", { SWARM_TEST_WORKER_SUMMARY: claim, SWARM_TEST_SECRET: secret });
  try {
    assert.equal(r.code, 0, r.output);
    assert.ok(Array.isArray(r.report.memoryRecords));
    const branch = r.report.trees[0].branches.find(item => item.id === "A");
    const revision = branch.revisions[0];
    assert.equal(revision.status, "ACCEPTED");
    const info = r.report.memoryRecords.find(record => record.type === "info" && record.provenance.revisionUid === revision.uid);
    assertCanonicalRecord(r.report, r.report.trees[0], branch, revision, info);
    assert.match(info.content, /"trust":"verified"/);
    assert.match(info.content, /\[REDACTED_SECRET\]/);
    assert.ok(!info.content.includes(secret));
    assert.notEqual(info.id, "forged-memory-id");
    assert.equal(info.trust, "unverified");
    const event = r.events.find(item => item.type === "memory_created" && item.record.id === info.id);
    assert.deepEqual(event.record, info);
    assert.ok(r.report.memoryRecords.filter(record => record.scope.kind === "worker").every(record => record.trust === "unverified"));
    assert.ok(r.report.memoryRecords.filter(record => record.scope.kind === "global")
      .every(record => record.trust === "verified" && !record.content.includes(claim)
        && record.provenance.sourceMemoryId !== "forged-memory-id"));
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("bounding a redacted note preserves whole markers and stored hashes", async () => {
  const r = await run("mixed", "1", { SWARM_TEST_WORKER_SUMMARY: "x".repeat(16) + "REDACTED".repeat(500),
    SWARM_TEST_SECRET: "REDACTED" });
  try {
    assert.equal(r.code, 0, r.output);
    const tree = r.report.trees[0], branch = tree.branches.find(item => item.id === "A"), revision = branch.revisions[0];
    const info = r.report.memoryRecords.find(record => record.type === "info" && record.provenance.revisionUid === revision.uid);
    assertCanonicalRecord(r.report, tree, branch, revision, info);
    assert.match(info.content, /(?:\[REDACTED_SECRET\])+\n\[truncated\]$/);
    assert.deepEqual(r.events.find(event => event.type === "memory_created" && event.record.id === info.id).record, info);
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("controller truncation text is redacted before the final content hash", async () => {
  const r = await run("mixed", "1", { SWARM_TEST_WORKER_SUMMARY: "x".repeat(5_000), SWARM_TEST_SECRET: "truncated" });
  try {
    assert.equal(r.code, 0, r.output);
    const tree = r.report.trees[0], branch = tree.branches.find(item => item.id === "A"), revision = branch.revisions[0];
    const info = r.report.memoryRecords.find(record => record.type === "info" && record.provenance.revisionUid === revision.uid);
    assertCanonicalRecord(r.report, tree, branch, revision, info);
    assert.ok(!info.content.includes("truncated"));
    assert.deepEqual(r.events.find(event => event.type === "memory_created" && event.record.id === info.id).record, info);
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("secret replacement cannot expand private content past its persisted bound", async () => {
  const secret = "12345678";
  const r = await run("mixed", "1", { SWARM_TEST_WORKER_SUMMARY: secret.repeat(500), PART2_REVIEW_SECRET: secret });
  try {
    assert.equal(r.code, 0, r.output);
    const info = r.report.memoryRecords.find(record => record.type === "info");
    assert.ok(info.content.length <= 4_000, `redacted private content exceeded bound: ${info.content.length}`);
    assert.ok(!info.content.includes(secret));
    const branch = r.report.trees[0].branches.find(item => item.id === info.provenance.branchId);
    const revision = branch.revisions.find(item => item.id === info.provenance.revisionId);
    assertCanonicalRecord(r.report, r.report.trees[0], branch, revision, info);
    const child = spawn(process.execPath, [script, "--scoreboard", r.out]);
    let output = "";
    child.stdout.on("data", chunk => output += chunk);
    child.stderr.on("data", chunk => output += chunk);
    const code = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    assert.equal(code, 0, output);
    assert.match(output, /Private: active scoped worker records/);
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

test("redacted parent diagnosis remains bounded and can be projected without secret leakage", async () => {
  const f = await projectionFixture();
  const name = "PART2_MEMORY_UNIT_SECRET", previous = process.env[name], secret = "12345678";
  process.env[name] = secret;
  try {
    f.revision.diagnosis = secret.repeat(500);
    f.parent.diagnosis = f.revision.diagnosis;
    f.record.content = "[REDACTED_SECRET]".repeat(Math.floor(3_986 / "[REDACTED_SECRET]".length)) + "\n[truncated]";
    f.record.contentSha256 = sha256(f.record.content);
    f.record.recordSha256 = f.memoryRecordHash(f.record);
    const projected = f.projectPrivateMemory(f.report, f.tree, f.branch, f.parent);
    assert.equal(projected.error, null);
    assert.deepEqual(projected.suppliedPrivateMemoryIds, [f.record.id]);
    assert.equal(projected.suppliedRevisionDiagnosis, f.record.content);
    assert.ok(projected.suppliedRevisionDiagnosis.length <= 4_000);
    assert.ok(!projected.suppliedRevisionDiagnosis.includes(secret));
  } finally {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  }
});

test("redaction marker text stays stable across canonical creation and persistence", async () => {
  const r = await run("mixed", "1", { SWARM_TEST_WORKER_SUMMARY: "worker says REDACTED", SWARM_TEST_SECRET: "REDACTED" });
  try {
    assert.equal(r.code, 0, r.output);
    const info = r.report.memoryRecords.find(record => record.type === "info");
    const branch = r.report.trees[0].branches.find(item => item.id === info.provenance.branchId);
    const revision = branch.revisions.find(item => item.id === info.provenance.revisionId);
    assertCanonicalRecord(r.report, r.report.trees[0], branch, revision, info);
    assert.equal(info.content, "worker says [REDACTED_SECRET]");
    const event = r.events.find(item => item.type === "memory_created" && item.record.id === info.id);
    assert.deepEqual(event.record, info);
  } finally { await rm(r.outRoot, { recursive: true, force: true }); }
});

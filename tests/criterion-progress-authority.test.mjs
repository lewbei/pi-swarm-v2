import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { lstat, mkdtemp, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const runtime = process.env.PI_SWARM_AUTHORITY_RUNTIME
  ? pathToFileURL(path.resolve(process.env.PI_SWARM_AUTHORITY_RUNTIME)) : new URL("../pi_swarm.mjs", import.meta.url);
const { observeExploration, projectPrivateMemory, promoteTreeMemory, retrievePlannerMemory, memoryRecordHash } = await import(runtime);
const runNode = promisify(execFile);
const digest = value => createHash("sha256").update(value).digest("hex");
const canonical = value => Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]"
  : value && typeof value === "object" ? "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}"
    : JSON.stringify(value);

// Use actual controller/Docker records as the positive witness. Mutations below
// alter only the one named authority field; never invent successful evidence.
const bytes = readFileSync(new URL("./fixtures/criterion-progress-authority.json", import.meta.url));
const recorded = JSON.parse(bytes);
const provenance = JSON.parse(readFileSync(new URL("./fixtures/criterion-progress-authority.provenance.json", import.meta.url)));
const fixture = () => {
  const report = structuredClone(recorded), tree = report.trees.at(-1);
  return { report, tree, branch: tree.branches[0], revision: tree.branches[0].revisions.at(-1) };
};

test("criterion authority fixture pins a real completed public CLI/Docker run", () => {
  assert.equal(createHash("sha256").update(bytes).digest("hex"), provenance.fixtureSha256);
  assert.equal(recorded.runtimeSha256, provenance.runtimeSha256);
  assert.equal(recorded.status, "VERIFIED_CANDIDATE");
  assert.equal(recorded.champion.revisionId, "A3");
  assert.equal(recorded.trees[0].branches[0].revisions.length, 3);
});

test("criterion authority admits unchanged actual controller records", () => {
  const { report, tree } = fixture();
  const observed = observeExploration(report, tree);
  assert.equal(observed.branches[0].head.revisionId, "A3");
  assert.equal(observed.branches[0].head.checkStatus, "PASS");
  assert.equal(observed.runStopReason, "verified_champion_selected");
});

test("criterion authority rejects a cross-branch criterion identity in an otherwise valid actual revision", () => {
  const { report, tree, revision } = fixture();
  revision.checks.criteria[0].identity.branchId = "B";
  assert.throws(() => observeExploration(report, tree), /criterion|criteria|evidence|authority/i);
});

for (const [name, mutate] of [
  ["foreign tree", f => { f.revision.checks.criteria[0].identity.treeId = "T2"; }],
  ["stale revision", f => { f.revision.checks.criteria[0].identity.revisionId = "A2"; }],
  ["foreign artifact", f => { f.revision.checks.criteria[0].artifactSha256 = f.branch.revisions[0].artifactSha256; }],
  ["foreign source artifact", f => { f.revision.checks.criteria[0].sourceArtifactSha256 = f.branch.revisions[0].artifactSha256; }],
  ["foreign check snapshot", f => { f.revision.checks.criteria[0].checksSha256 = "0".repeat(64); }],
  ["foreign pinned image", f => { f.revision.checks.criteria[0].imageId = "sha256:" + "0".repeat(64); }],
  ["changed executable command", f => { f.revision.checks.criteria[0].command = ["python", "/checks/check_double.py"]; }],
  ["missing criterion", f => { f.revision.checks.criteria.pop(); }],
  ["duplicate criterion", f => { f.revision.checks.criteria.push(structuredClone(f.revision.checks.criteria[0])); }],
  ["foreign criterion ID", f => { f.revision.checks.criteria[0].id = "foreign"; }],
  ["missing measured criteria", f => { delete f.revision.checks.criteria; }],
  ["missing frozen catalog", f => { delete f.revision.checks.criteriaCatalog; }],
  ["rehashed foreign catalog", f => {
    f.revision.checks.criteriaCatalog = [{ id: "foreign", command: ["true"] }];
    f.revision.checks.criteriaManifestSha256 = digest(canonical(f.revision.checks.criteriaCatalog));
  }],
  ["changed criterion manifest hash", f => { f.revision.checks.criteriaManifestSha256 = "0".repeat(64); }],
  ["changed run criterion manifest hash", f => { f.report.check.criteriaManifestSha256 = "0".repeat(64); }],
  ["PASS with nonzero criterion exit", f => { f.revision.checks.criteria[0].exitCode = 1; }],
  ["missing criterion exit", f => { delete f.revision.checks.criteria[0].exitCode; }],
  ["invalid criterion status", f => { f.revision.checks.criteria[0].status = "VERIFIED"; }],
  ["aggregate PASS despite measured criterion FAIL", f => { f.revision.checks.criteria[0].status = "FAIL"; f.revision.checks.criteria[0].exitCode = 1; }],
  ["suite PASS with nonzero exit", f => { f.revision.checks.suiteEvidence.exitCode = 1; }],
  ["foreign suite artifact", f => { f.revision.checks.suiteEvidence.artifactSha256 = f.branch.revisions[0].artifactSha256; }],
  ["foreign suite check snapshot", f => { f.revision.checks.suiteEvidence.checksSha256 = "0".repeat(64); }],
  ["changed suite command", f => { f.revision.checks.suiteEvidence.command = ["true"]; }],
  ["invalid composite exit source", f => { f.revision.checks.exitCodeSource = "foreign"; }],
]) {
  test("criterion authority rejects " + name + " before constructing a public observation", () => {
    const f = fixture();
    mutate(f);
    assert.throws(() => observeExploration(f.report, f.tree), /criterion|criteria|evidence|authority/i);
  });
}

test("criterion authority treats measured criterion result ordering as the same valid state", () => {
  const { report, tree, revision } = fixture();
  revision.checks.criteria.reverse();
  assert.equal(observeExploration(report, tree).branches[0].head.checkStatus, "PASS");
});

test("criterion authority protects own-parent private diagnosis without discarding its valid positive control", () => {
  const { report, tree, branch } = fixture(), parent = branch.revisions[1];
  const positive = projectPrivateMemory(report, tree, branch, parent);
  assert.equal(positive.error, null);
  assert.deepEqual(positive.suppliedPrivateMemoryIds, [parent.privateDiagnosticMemoryId]);
  parent.checks.criteria[0].identity.branchId = "B";
  const negative = projectPrivateMemory(report, tree, branch, parent);
  assert.ok(negative.error);
  assert.ok(!negative.suppliedPrivateMemoryIds.includes(parent.privateDiagnosticMemoryId));
  assert.ok(negative.privateMemoryOmitted.some(item => item.id === parent.privateDiagnosticMemoryId && item.reason));
});

const log = { event: async () => {}, save: async () => {} };
test("criterion authority refuses new verified promotion for cross-branch criterion evidence", async () => {
  const { report, tree, revision } = fixture();
  report.memoryRecords = report.memoryRecords.filter(record => record.scope.kind !== "global");
  report.verifiedMemory = [];
  tree.memoryPromotions = [];
  revision.checks.criteria[0].identity.branchId = "B";
  await promoteTreeMemory(tree, report, report.taskSha256, log);
  assert.ok(!report.memoryRecords.some(record => record.scope.kind === "global" && record.provenance.revisionUid === revision.uid));
  assert.ok(tree.memoryPromotions.some(result => result.branchId === "A" && result.decision === "REJECTED" && result.reason));
});

// Independent encoding of the existing public memory evidence record. Rehashing
// forces the semantic authority gate, rather than relying on a stale digest.
function evidenceHash(revision) {
  return digest(JSON.stringify({ id: revision.id, uid: revision.uid,
    parentRevisionId: revision.parentRevisionId, parentRevisionUid: revision.parentRevisionUid,
    parentArtifactSha256: revision.parentArtifactSha256, artifactSha256: revision.artifactSha256,
    workerStatus: revision.workerStatus, verifierStatus: revision.verifierStatus, status: revision.status,
    checks: revision.checks, verdict: revision.verdict, verifierRecord: revision.verifierRecord,
    reviewArtifactSnapshot: revision.reviewArtifactSnapshot }));
}

test("criterion authority excludes rehashed cross-branch evidence from shared and diagnostic planner recall",
  { skip: process.env.PI_SWARM_VERIFICATION_PROFILE === "current_engineering"
    ? "replayed only in the historical_reproduction profile" : false }, async () => {
  const { report, tree, revision } = fixture(), target = { id: "T2", index: 2 };
  const archivedChecksPath = path.resolve(report.check.files);
  assert.ok(archivedChecksPath.replaceAll("\\", "/").endsWith(
    "/reports/2026-10-06-progress-and-guidance/c-tracer-green/run/checks"),
  "historical replay must retain its original trusted-check snapshot path");
  try {
    await lstat(archivedChecksPath);
  } catch (error) {
    if (error?.code === "ENOENT" && path.resolve(error.path || "") === archivedChecksPath) {
      assert.fail(`ENOENT: no such file or directory, lstat '${error.path}' (absence independently verified)`);
    }
    throw error;
  }
  const shared = report.memoryRecords.find(record => record.scope.kind === "global" && record.provenance.revisionUid === revision.uid);
  const diagnostic = report.diagnosticMemory.find(entry => entry.treeId === tree.id && entry.source.branchId === "A" && entry.source.revisionId === revision.id);
  const positive = await retrievePlannerMemory(report, target, report.task, { limit: 20, budgetBytes: 30000 });
  assert.ok(positive.receipt.suppliedVerifiedIds.includes(shared.id));
  assert.ok(positive.receipt.suppliedDiagnosticIds.includes(diagnostic.id));
  revision.checks.criteria[0].identity.branchId = "B";
  shared.provenance.evidenceSha256 = evidenceHash(revision);
  shared.recordSha256 = memoryRecordHash(shared);
  diagnostic.evidenceSha256 = evidenceHash(revision);
  const negative = await retrievePlannerMemory(report, target, report.task, { limit: 20, budgetBytes: 30000 });
  for (const id of [shared.id, diagnostic.id]) {
    assert.ok(!negative.receipt.suppliedIds.includes(id), "invalid criterion cannot enter planner context");
    assert.ok(negative.receipt.authorizationOmitted.some(item => item.id === id && item.reason));
  }
});

test("criterion authority scoreboard does not show forged criterion evidence as verified or eligible", async () => {
  const { report, revision } = fixture();
  const folder = await mkdtemp(path.join(os.tmpdir(), "criterion-scoreboard-authority-"));
  const file = path.join(folder, "run.json");
  try {
    await writeFile(file, JSON.stringify(report));
    const positive = await runNode(process.execPath, [runtime.pathname, "--scoreboard", file]);
    assert.match(positive.stdout, /^A\s+3\s+yes\s+yes\s/m);
    assert.match(positive.stdout, /Champion: A\/A3/);
    revision.checks.criteria[0].identity.branchId = "B";
    await writeFile(file, JSON.stringify(report));
    const negative = await runNode(process.execPath, [runtime.pathname, "--scoreboard", file]);
    assert.match(negative.stdout, /^A\s+3\s+(?:no|\?)\s+(?:no|\?)\s/m);
    assert.doesNotMatch(negative.stdout, /Champion: A\/A3/);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

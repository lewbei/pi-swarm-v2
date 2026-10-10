import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, lstat, writeFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";

const laneDir = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(laneDir, "../..");
const nodeBin = process.execPath;
const sourceManifestPath = path.join(repo, "reports/2026-10-10-final-source-offline-verification/FINAL_SOURCE_IDENTITY.json");
const runtimePath = path.join(repo, "pi_swarm.mjs");
const sdkMockPath = path.join(repo, "tests/mocks/criterion-progress-sdk.mjs");
const fixtureRoot = path.join(repo, "tests/fixtures/criterion-progress");
const sha256 = value => createHash("sha256").update(value).digest("hex");
const canonical = value => Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]"
  : value && typeof value === "object" ? "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}"
    : JSON.stringify(value);

const { retrievePlannerMemory, memoryRecordHash } = await import(pathToFileURL(runtimePath));

async function treeFingerprint(root) {
  const hash = createHash("sha256");
  async function visit(dir) {
    for (const name of (await readdir(dir)).sort()) {
      const file = path.join(dir, name), info = await lstat(file), relative = path.relative(root, file);
      hash.update(JSON.stringify([relative, info.mode & 0o777, info.isDirectory() ? "dir" : "file", info.isFile() ? info.size : 0]) + "\n");
      if (info.isDirectory()) await visit(file);
      else if (info.isFile()) hash.update(await readFile(file));
      else throw new Error("Generated fixture contains an unsupported path: " + relative);
    }
  }
  await visit(root);
  return hash.digest("hex");
}

async function sourceIdentity(manifestPath) {
  const manifestBytes = await readFile(manifestPath), manifest = JSON.parse(manifestBytes);
  for (const entry of manifest.files) {
    const bytes = await readFile(path.join(repo, entry.path));
    const info = await lstat(path.join(repo, entry.path));
    assert.equal(sha256(bytes), entry.sha256, "source file hash changed: " + entry.path);
    assert.equal(bytes.length, entry.bytes, "source file size changed: " + entry.path);
    assert.equal((info.mode & 0o777).toString(8).padStart(4, "0"), entry.mode, "source file mode changed: " + entry.path);
  }
  assert.equal(sha256(canonical(manifest.files)), manifest.sourceIdentitySha256);
  return { manifest, manifestSha256: sha256(manifestBytes) };
}

function evidenceHash(revision) {
  // The generated run contains no redacted secrets; this independently encodes the runtime's public evidence fields.
  return sha256(JSON.stringify({ id: revision.id, uid: revision.uid,
    parentRevisionId: revision.parentRevisionId, parentRevisionUid: revision.parentRevisionUid,
    parentArtifactSha256: revision.parentArtifactSha256, artifactSha256: revision.artifactSha256,
    workerStatus: revision.workerStatus, verifierStatus: revision.verifierStatus, status: revision.status,
    checks: revision.checks, verdict: revision.verdict, verifierRecord: revision.verifierRecord,
    reviewArtifactSnapshot: revision.reviewArtifactSnapshot }));
}

test("fresh offline criterion run rejects rehashed cross-branch evidence from planner recall", { timeout: 300_000 }, async () => {
  const identity = await sourceIdentity(sourceManifestPath);
  const runtimeBytes = await readFile(runtimePath);
  const mockBytes = await readFile(sdkMockPath);
  assert.equal(sha256(runtimeBytes), identity.manifest.runtimeSha256);

  const generatedRoot = path.join(laneDir, "generated");
  await mkdir(generatedRoot, { recursive: true });
  const fixtureDir = await mkdtemp(path.join(generatedRoot, "criterion-memory-run-"));
  const trustedInputDir = path.join(fixtureDir, "trusted-inputs");
  const localChecks = path.join(trustedInputDir, "checks");
  await mkdir(trustedInputDir, { recursive: true });
  await cp(path.join(fixtureRoot, "checks"), localChecks, { recursive: true });
  const checkConfig = JSON.parse(await readFile(path.join(fixtureRoot, "check.json"), "utf8"));
  checkConfig.files = "./checks";
  const checkConfigPath = path.join(trustedInputDir, "check.json");
  await writeFile(checkConfigPath, JSON.stringify(checkConfig, null, 2) + "\n");
  const baseline = path.join(fixtureDir, "baseline");
  await cp(path.join(fixtureRoot, "workspace"), baseline, { recursive: true });
  const outputDir = path.join(fixtureDir, "run");
  const task = await readFile(path.join(baseline, "task.md"), "utf8");

  const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock",
    PI_SWARM_SDK_MODULE: sdkMockPath, PI_SWARM_MAX_TREES: "1", PI_SWARM_MAX_EXPANSIONS: "3",
    PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1", PI_SWARM_POLICY_IMPROVEMENT: "0",
    PI_SWARM_CHECK: checkConfigPath, SWARM_TEST_CRITERION_CASE: "progress" };
  for (const key of ["NVIDIA_API_KEY", "OPENAI_API_KEY", "NIM_API_KEY", "PI_API_KEY", "PI_SWARM_MAX_ROUNDS",
    "PI_SWARM_POLICY_EVAL_TASKS", "SWARM_TEST_OUTPUT_DIR"]) delete env[key];

  const cliLogPath = path.join(fixtureDir, "cli.stdout-stderr.log");
  const cliLog = createWriteStream(cliLogPath);
  const child = spawn(nodeBin, [runtimePath, baseline, outputDir, task], { cwd: repo, env });
  child.stdout.pipe(cliLog);
  child.stderr.pipe(cliLog);
  const exitCode = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  await new Promise(resolve => cliLog.end(resolve));
  const cliLogBytes = await readFile(cliLogPath);
  assert.equal(exitCode, 0, "offline CLI failed; bounded log tail: " + cliLogBytes.toString("utf8").slice(-2500));

  const reportPath = path.join(outputDir, "run.json");
  const reportBytes = await readFile(reportPath);
  const report = JSON.parse(reportBytes);
  assert.equal(report.runtimeSha256, sha256(runtimeBytes), "run must bind the exact current runtime");
  assert.equal(report.check.sha256, await treeFingerprint(report.check.files), "controller check snapshot must fingerprint its actual copied files");
  assert.equal(report.check.sha256, await treeFingerprint(localChecks), "fresh trusted inputs must match the copied execution snapshot");
  assert.equal(report.check.criteria.length, 2);
  assert.equal(report.check.criteriaManifestSha256, sha256(canonical(report.check.criteria)));
  assert.equal(report.status, "VERIFIED_CANDIDATE");

  const tree = report.trees[0];
  const branch = tree.branches.find(item => item.id === "A");
  const revision = branch.revisions.at(-1);
  const shared = report.memoryRecords.find(record => record.scope.kind === "global"
    && record.provenance.revisionUid === revision.uid);
  const diagnostic = report.diagnosticMemory.find(entry => entry.treeId === tree.id
    && entry.source.branchId === branch.id && entry.source.revisionId === revision.id);
  assert.ok(shared, "fresh run must create a verified terminal fact for the positive control");
  assert.ok(diagnostic, "fresh run must create a measured diagnostic observation for the positive control");
  const targetTree = { id: "T2", index: tree.index + 1 };
  const positive = await retrievePlannerMemory(report, targetTree, report.task, { limit: 20, budgetBytes: 30_000 });
  assert.ok(positive.receipt.suppliedVerifiedIds.includes(shared.id));
  assert.ok(positive.receipt.suppliedDiagnosticIds.includes(diagnostic.id));

  const priorEvidenceHash = evidenceHash(revision);
  revision.checks.criteria[0].identity.branchId = "B";
  const rehashedEvidence = evidenceHash(revision);
  assert.notEqual(rehashedEvidence, priorEvidenceHash);
  shared.provenance.evidenceSha256 = rehashedEvidence;
  shared.recordSha256 = memoryRecordHash(shared);
  diagnostic.evidenceSha256 = rehashedEvidence;
  assert.equal(shared.recordSha256, memoryRecordHash(shared), "forged source record hash is internally fresh");

  const negative = await retrievePlannerMemory(report, targetTree, report.task, { limit: 20, budgetBytes: 30_000 });
  for (const [id, expectedReason] of [[shared.id, "source_lineage_invalid"], [diagnostic.id, "criterion_evidence_invalid"]]) {
    assert.ok(!negative.receipt.suppliedIds.includes(id), "rehashed cross-branch criterion evidence must not enter planner context");
    assert.ok(negative.receipt.authorizationOmitted.some(item => item.id === id && item.reason === expectedReason),
      "current authority layer must name the exclusion for each evidence kind: "
        + JSON.stringify(negative.receipt.authorizationOmitted.filter(item => [shared.id, diagnostic.id].includes(item.id))));
  }

  const receipt = {
    schemaVersion: 1,
    generatedAtUtc: new Date().toISOString(),
    sourceIdentitySha256: identity.manifest.sourceIdentitySha256,
    sourceIdentityManifestSha256: identity.manifestSha256,
    sourceFileCount: identity.manifest.sourceFileCount,
    runtimeSha256: sha256(runtimeBytes),
    currentSourceTestSha256: sha256(await readFile(fileURLToPath(import.meta.url))),
    sdkMockSha256: sha256(mockBytes),
    fixture: { taskSha256: sha256(task), checkConfigSha256: sha256(await readFile(checkConfigPath)),
      originalCheckConfigSha256: sha256(await readFile(path.join(fixtureRoot, "check.json"))),
      trustedChecksSha256: await treeFingerprint(localChecks), image: report.check.image, imageId: report.check.imageId },
    execution: { node: nodeBin, nodeVersion: process.version,
      command: [nodeBin, runtimePath, baseline, outputDir, "<task.md contents>"],
      provider: "mock", sdkModule: sdkMockPath, dockerNetwork: "none", runId: report.runId,
      reportPath, reportSha256: sha256(reportBytes), cliLogPath, cliLogSha256: sha256(cliLogBytes), exitCode },
    result: { status: report.status, treeId: tree.id, branchId: branch.id, revisionId: revision.id,
      positiveSharedId: shared.id, positiveDiagnosticId: diagnostic.id,
      positiveSuppliedIds: positive.receipt.suppliedIds,
      mutatedCriterionId: revision.checks.criteria[0].id, mutatedIdentityBranchId: "B",
      rehashedEvidenceSha256: rehashedEvidence, negativeAuthorizationOmitted: negative.receipt.authorizationOmitted
        .filter(item => [shared.id, diagnostic.id].includes(item.id)) }
  };
  await writeFile(path.join(fixtureDir, "current-source-authority-receipt.json"), JSON.stringify(receipt, null, 2) + "\n");
  assert.equal(receipt.execution.reportSha256, sha256(await readFile(receipt.execution.reportPath)));
});

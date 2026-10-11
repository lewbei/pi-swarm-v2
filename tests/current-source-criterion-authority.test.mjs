import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import { pinnedOfflineDockerImage } from "../scripts/offline-docker-image.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const nodeBin = process.execPath;
const runtimePath = process.env.PI_SWARM_CURRENT_AUTHORITY_RUNTIME
  ? path.resolve(process.env.PI_SWARM_CURRENT_AUTHORITY_RUNTIME) : path.join(repo, "pi_swarm.mjs");
const testPath = fileURLToPath(import.meta.url);
const sdkMockPath = path.join(repo, "tests/mocks/criterion-progress-sdk.mjs");
const fixtureRoot = path.join(repo, "tests/fixtures/criterion-progress");
const sha256 = value => createHash("sha256").update(value).digest("hex");
const canonical = value => Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]"
  : value && typeof value === "object" ? "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}"
    : JSON.stringify(value);

async function treeFingerprint(root) {
  const hash = createHash("sha256");
  async function visit(dir) {
    for (const name of (await readdir(dir)).sort()) {
      const file = path.join(dir, name), info = await lstat(file), relative = path.relative(root, file);
      hash.update(JSON.stringify([relative, info.mode & 0o777, info.isDirectory() ? "dir" : "file", info.isFile() ? info.size : 0]) + "\n");
      if (info.isDirectory()) await visit(file);
      else if (info.isFile()) hash.update(await readFile(file));
      else throw new Error("Generated trusted inputs contain an unsupported path: " + relative);
    }
  }
  await visit(root);
  return hash.digest("hex");
}

async function bindSourceManifest(runtimeBytes, mockBytes, testBytes) {
  const manifestPath = process.env.PI_SWARM_CURRENT_SOURCE_IDENTITY_FILE;
  if (!manifestPath) return { sourceIdentitySha256: null, sourceIdentityManifestSha256: null };
  const bytes = await readFile(manifestPath), manifest = JSON.parse(bytes);
  assert.equal(sha256(canonical(manifest.files)), manifest.sourceIdentitySha256, "source manifest identity must verify");
  const expectedFiles = new Map([
    ["pi_swarm.mjs", runtimeBytes],
    ["tests/mocks/criterion-progress-sdk.mjs", mockBytes],
    ["tests/current-source-criterion-authority.test.mjs", testBytes],
  ]);
  for (const [name, sourceBytes] of expectedFiles) {
    const entry = manifest.files.find(item => item.path === name);
    assert.ok(entry, "source identity must include " + name);
    assert.equal(entry.sha256, sha256(sourceBytes), "source identity must bind " + name);
    assert.equal(entry.bytes, sourceBytes.length, "source identity must bind byte count for " + name);
  }
  return { sourceIdentitySha256: manifest.sourceIdentitySha256,
    sourceIdentityManifestSha256: sha256(bytes), sourceFileCount: manifest.sourceFileCount };
}

function memoryEvidenceHash(revision) {
  return sha256(JSON.stringify({ id: revision.id, uid: revision.uid,
    parentRevisionId: revision.parentRevisionId, parentRevisionUid: revision.parentRevisionUid,
    parentArtifactSha256: revision.parentArtifactSha256, artifactSha256: revision.artifactSha256,
    workerStatus: revision.workerStatus, verifierStatus: revision.verifierStatus, status: revision.status,
    checks: revision.checks, verdict: revision.verdict, verifierRecord: revision.verifierRecord,
    reviewArtifactSnapshot: revision.reviewArtifactSnapshot }));
}

test("fresh current-source CLI and Docker evidence rejects rehashed cross-branch criterion memory", { timeout: 300_000 }, async () => {
  const [runtimeBytes, mockBytes, testBytes] = await Promise.all([
    readFile(runtimePath), readFile(sdkMockPath), readFile(testPath),
  ]);
  const sourceIdentity = await bindSourceManifest(runtimeBytes, mockBytes, testBytes);
  const { retrievePlannerMemory, memoryRecordHash } = await import(pathToFileURL(runtimePath).href + `?source=${sha256(runtimeBytes)}`);

  const evidencePath = process.env.PI_SWARM_CURRENT_AUTHORITY_EVIDENCE_DIR;
  const preserveEvidence = Boolean(evidencePath);
  const root = evidencePath ? path.resolve(evidencePath) : await mkdtemp(path.join(os.tmpdir(), "pi-swarm-current-authority-"));
  let cliChild = null;
  try {
    if (preserveEvidence) await mkdir(root, { recursive: false, mode: 0o700 });
    const trustedInputDir = path.join(root, "trusted-inputs");
    const localChecks = path.join(trustedInputDir, "checks");
    await mkdir(trustedInputDir, { recursive: true, mode: 0o700 });
    await cp(path.join(fixtureRoot, "checks"), localChecks, { recursive: true });
    const checkConfig = JSON.parse(await readFile(path.join(fixtureRoot, "check.json"), "utf8"));
    checkConfig.files = "./checks";
    const checkConfigPath = path.join(trustedInputDir, "check.json");
    await writeFile(checkConfigPath, JSON.stringify(checkConfig, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    const baseline = path.join(root, "baseline");
    await cp(path.join(fixtureRoot, "workspace"), baseline, { recursive: true });
    const outputDir = path.join(root, "run");
    const task = await readFile(path.join(baseline, "task.md"), "utf8");
    const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock", PI_SWARM_SDK_MODULE: sdkMockPath,
      PI_SWARM_MAX_TREES: "1", PI_SWARM_MAX_EXPANSIONS: "3", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1",
      PI_SWARM_POLICY_IMPROVEMENT: "0", PI_SWARM_CHECK: checkConfigPath, SWARM_TEST_CRITERION_CASE: "progress" };
    for (const key of ["NVIDIA_API_KEY", "OPENAI_API_KEY", "NIM_API_KEY", "PI_API_KEY", "PI_SWARM_MAX_ROUNDS",
      "PI_SWARM_POLICY_EVAL_TASKS", "SWARM_TEST_OUTPUT_DIR"]) delete env[key];

    const cliLogPath = path.join(root, "cli.stdout-stderr.log");
    const cliLog = createWriteStream(cliLogPath, { flags: "wx", mode: 0o600 });
    cliChild = spawn(nodeBin, [runtimePath, baseline, outputDir, task], { cwd: repo, env });
    cliChild.stdout.pipe(cliLog);
    cliChild.stderr.pipe(cliLog);
    const exitCode = await new Promise((resolve, reject) => {
      cliChild.once("error", reject);
      cliChild.once("close", resolve);
    });
    cliChild = null;
    await new Promise(resolve => cliLog.end(resolve));
    const cliLogBytes = await readFile(cliLogPath);
    assert.equal(exitCode, 0, "offline CLI failed; bounded log tail: " + cliLogBytes.toString("utf8").slice(-2500));

    const reportPath = path.join(outputDir, "run.json");
    const reportBytes = await readFile(reportPath), report = JSON.parse(reportBytes);
    assert.equal(report.runtimeSha256, sha256(runtimeBytes), "run must bind the exact current runtime bytes");
    assert.equal(report.status, "VERIFIED_CANDIDATE");
    assert.equal(report.check.image, checkConfig.image);
    assert.ok([pinnedOfflineDockerImage.indexDigest, pinnedOfflineDockerImage.platformManifestDigest,
      pinnedOfflineDockerImage.configDigest].includes(report.check.imageId),
    "check image ID must be one of the exact pinned OCI identities; found " + report.check.imageId);
    assert.equal(report.check.sha256, await treeFingerprint(report.check.files), "run must bind its copied trusted check files");
    assert.equal(report.check.sha256, await treeFingerprint(localChecks), "execution snapshot must match current trusted inputs");
    assert.equal(report.check.criteria.length, 2);
    assert.equal(report.check.criteriaManifestSha256, sha256(canonical(report.check.criteria)));

    const sdkCalls = (await readFile(path.join(outputDir, "sdk-calls.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    assert.ok(sdkCalls.length > 0);
    assert.ok(sdkCalls.every(call => call.provider === "mock" && call.model === "mock"), "all model calls must use the deterministic mock");
    const tree = report.trees[0];
    const branch = tree.branches.find(item => item.id === "A");
    const revision = branch.revisions.at(-1);
    const shared = report.memoryRecords.find(record => record.scope.kind === "global"
      && record.provenance.revisionUid === revision.uid);
    const diagnostic = report.diagnosticMemory.find(entry => entry.treeId === tree.id
      && entry.source.branchId === branch.id && entry.source.revisionId === revision.id);
    assert.ok(shared, "fresh actual execution must create the verified-memory positive control");
    assert.ok(diagnostic, "fresh actual execution must create the diagnostic-memory positive control");
    const targetTree = { id: "T2", index: tree.index + 1 };
    const positive = await retrievePlannerMemory(report, targetTree, report.task, { limit: 20, budgetBytes: 30_000 });
    assert.ok(positive.receipt.suppliedVerifiedIds.includes(shared.id));
    assert.ok(positive.receipt.suppliedDiagnosticIds.includes(diagnostic.id));

    const originalEvidenceSha256 = memoryEvidenceHash(revision);
    revision.checks.criteria[0].identity.branchId = "B";
    const rehashedEvidenceSha256 = memoryEvidenceHash(revision);
    assert.notEqual(rehashedEvidenceSha256, originalEvidenceSha256);
    shared.provenance.evidenceSha256 = rehashedEvidenceSha256;
    shared.recordSha256 = memoryRecordHash(shared);
    diagnostic.evidenceSha256 = rehashedEvidenceSha256;
    assert.equal(shared.recordSha256, memoryRecordHash(shared), "the forged shared record has a fresh self-hash");

    const negative = await retrievePlannerMemory(report, targetTree, report.task, { limit: 20, budgetBytes: 30_000 });
    const exclusions = [[shared.id, "source_lineage_invalid"], [diagnostic.id, "criterion_evidence_invalid"]];
    for (const [id, reason] of exclusions) {
      assert.ok(!negative.receipt.suppliedIds.includes(id), "invalid criterion evidence must not enter planner context");
      assert.ok(negative.receipt.authorizationOmitted.some(item => item.id === id && item.reason === reason),
        "current authority layer must explain the exclusion for " + id);
    }

    const evidenceReceipt = { schemaVersion: 1, createdAtUtc: new Date().toISOString(), ...sourceIdentity,
      sourceRuntimeSha256: sha256(runtimeBytes), sourceTestSha256: sha256(testBytes), sdkMockSha256: sha256(mockBytes),
      fixture: { taskSha256: sha256(task), checkConfigSha256: sha256(await readFile(checkConfigPath)),
        trustedChecksSha256: await treeFingerprint(localChecks) },
      execution: { node: nodeBin, nodeVersion: process.version, provider: "mock", dockerNetwork: "none",
        dockerImageId: report.check.imageId, runId: report.runId, reportPath, reportSha256: sha256(reportBytes),
        cliLogPath, cliLogSha256: sha256(cliLogBytes), exitCode },
      result: { status: report.status, treeId: tree.id, branchId: branch.id, revisionId: revision.id,
        positiveSharedId: shared.id, positiveDiagnosticId: diagnostic.id, positiveSuppliedIds: positive.receipt.suppliedIds,
        mutatedCriterionId: revision.checks.criteria[0].id, mutatedIdentityBranchId: "B",
        originalEvidenceSha256, rehashedEvidenceSha256,
        negativeAuthorizationOmitted: negative.receipt.authorizationOmitted.filter(item => exclusions.some(([id]) => id === item.id)) } };
    await writeFile(path.join(root, "current-source-authority-receipt.json"), JSON.stringify(evidenceReceipt, null, 2) + "\n",
      { mode: 0o600, flag: "wx" });
    assert.equal(evidenceReceipt.execution.reportSha256, sha256(await readFile(evidenceReceipt.execution.reportPath)));
  } finally {
    if (cliChild) cliChild.kill("SIGTERM");
    if (!preserveEvidence) await rm(root, { recursive: true, force: true });
  }
});

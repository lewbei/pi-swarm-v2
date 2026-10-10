import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const laneDir = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(laneDir, "../..");
const runtimePath = path.join(repo, "pi_swarm.mjs");
const fixtureRoot = path.join(repo, "tests/fixtures");
const sha256 = value => createHash("sha256").update(value).digest("hex");

async function fingerprint(root) {
  const hash = createHash("sha256");
  async function visit(directory) {
    for (const name of (await readdir(directory)).sort()) {
      const file = path.join(directory, name), info = await lstat(file);
      hash.update(JSON.stringify([path.relative(root, file), info.mode & 0o777,
        info.isDirectory() ? "dir" : "file", info.isFile() ? info.size : 0]) + "\n");
      if (info.isDirectory()) await visit(file);
      else if (info.isFile()) hash.update(await readFile(file));
      else throw new Error("Current-source run contains an unsupported artifact path");
    }
  }
  await visit(root);
  return hash.digest("hex");
}

async function assertVerifiedPool(r, tree) {
  assert.equal(tree.branches.length, 4);
  assert.equal(tree.comparisonInput.candidates.length, 4);
  const exported = tree.verifiedCandidates || r.report.verifiedCandidates || [];
  if (exported.length) assert.equal(exported.length, 4);
  for (const branch of tree.branches) {
    const revision = branch.revisions.at(-1);
    assert.equal(branch.status, "SOLVED");
    assert.equal(revision.checks.status, "PASS");
    assert.equal(revision.verdict.decision, "ACCEPT");
    assert.equal(revision.verifierRecord.identity.revisionId, revision.id);
    assert.equal(await fingerprint(revision.workspace), revision.artifactSha256);
    const candidate = exported.find(item => item.revisionUid === revision.uid);
    if (candidate) {
      assert.equal(candidate.sha256, revision.artifactSha256);
      assert.equal(await fingerprint(candidate.workspace), candidate.sha256);
    }
  }
  assert.equal(await fingerprint(r.report.check.files), r.report.check.sha256);
}

async function runFreshCurrentSource(name, sdkName, specificEnv = {}) {
  const generatedRoot = path.join(laneDir, "generated");
  await mkdir(generatedRoot, { recursive: true });
  const folder = await mkdtemp(path.join(generatedRoot, name + "-"));
  const output = path.join(folder, "run");
  const workspace = path.join(fixtureRoot, "workspace");
  const checkConfig = path.join(fixtureRoot, "check.json");
  const task = "Implement task.md.";
  const sdkPath = path.join(repo, "tests/mocks", sdkName);
  const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock", SWARM_TEST_MODE: "comparison-b-wins",
    PI_SWARM_SDK_MODULE: sdkPath, SWARM_TEST_RECORD_PROMPTS: "1", SWARM_TEST_OUTPUT_DIR: output,
    PI_SWARM_CHECK: checkConfig, PI_SWARM_MAX_TREES: "3", PI_SWARM_MAX_EXPANSIONS: "3",
    PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1", PI_SWARM_POLICY_IMPROVEMENT: "0",
    PI_SWARM_UNDECIDED_CASE: "archived-invalid", ...specificEnv };
  for (const key of ["NVIDIA_API_KEY", "OPENAI_API_KEY", "NIM_API_KEY", "PI_API_KEY", "ANTHROPIC_API_KEY",
    "GEMINI_API_KEY", "PI_SWARM_MAX_ROUNDS", "PI_SWARM_POLICY_EVAL_TASKS"]) delete env[key];
  const cliLogPath = path.join(folder, "cli.stdout-stderr.log");
  const cliLog = createWriteStream(cliLogPath);
  const child = spawn(process.execPath, [runtimePath, workspace, output, task], { cwd: repo, env });
  child.stdout.pipe(cliLog);
  child.stderr.pipe(cliLog);
  const exitCode = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  await new Promise(resolve => cliLog.end(resolve));
  const cliLogBytes = await readFile(cliLogPath);
  assert.equal(exitCode, 0, "fresh current-source mock run failed; bounded log tail: " + cliLogBytes.toString("utf8").slice(-2500));

  const reportPath = path.join(output, "run.json");
  const reportBytes = await readFile(reportPath);
  const report = JSON.parse(reportBytes);
  assert.equal(report.runtimeSha256, sha256(await readFile(runtimePath)));
  const calls = (await readFile(path.join(output, "sdk-calls.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  const comparatorCalls = calls.filter(call => call.role === "comparator");
  return { folder, output, sdkPath, reportPath, reportBytes, report, calls, comparatorCalls, cliLogPath,
    cliLogSha256: sha256(cliLogBytes), checkConfigSha256: sha256(await readFile(checkConfig)) };
}

test("fresh current-source replay preserves undecided verified candidates with saved invalid-response bytes", { timeout: 300_000 }, async () => {
  const fixturePath = path.join(fixtureRoot, "champion-undecided-responses.json");
  const fixtureBytes = await readFile(fixturePath);
  const archive = JSON.parse(fixtureBytes);
  const r = await runFreshCurrentSource("champion-undecided-current-", "champion-undecided-sdk.mjs");
  const tree = r.report.trees[0];
  assert.equal(r.report.status, "VERIFIED_CANDIDATES");
  assert.equal(r.report.champion, null);
  assert.equal(tree.selection.kind, "UNKNOWN");
  assert.equal(tree.verifiedCandidates.length, 4);
  assert.equal(r.report.verifiedCandidates.length, 4);
  assert.deepEqual(r.report.verifiedCandidates.map(item => item.revisionUid).sort(), ["T1/A1", "T1/B2", "T1/C1", "T1/D1"]);
  await assertVerifiedPool(r, tree);
  assert.equal(tree.comparisonAttempts.length, 2);
  assert.equal(tree.comparisonResponses.length, 2);
  for (const [index, response] of archive.responses.entries()) {
    assert.equal(sha256(response.raw), response.sha256, "checked-in raw response bytes must match their own receipt");
    assert.equal(tree.comparisonResponses[index], response.raw.replace(archive.provenance.originalInputSha256, tree.selection.inputSha256));
  }
  const archivedReportPath = path.resolve(repo, archive.provenance.reportPath);
  let archivedReportPresent = true;
  try { await readFile(archivedReportPath); } catch (error) { if (error.code === "ENOENT") archivedReportPresent = false; else throw error; }
  assert.equal(archivedReportPresent, false, "the current run must not be described as a recreation of the absent historical source report");
  const receipt = { schemaVersion: 1, lane: "current-source replay of saved response bytes against a newly generated local run",
    currentRuntimeSha256: r.report.runtimeSha256, sdkMockSha256: sha256(await readFile(r.sdkPath)),
    fixturePath: path.relative(repo, fixturePath), fixtureSha256: sha256(fixtureBytes),
    missingHistoricalReportPath: archive.provenance.reportPath, archivedReportPresent,
    runId: r.report.runId, runReportPath: r.reportPath, runReportSha256: sha256(r.reportBytes),
    checkConfigSha256: r.checkConfigSha256, checkSnapshotSha256: r.report.check.sha256, imageId: r.report.check.imageId,
    rawResponseSha256: archive.responses.map(item => item.sha256), comparisonInputSha256: tree.selection.inputSha256,
    result: { status: r.report.status, candidates: r.report.verifiedCandidates.map(item => item.revisionUid).sort(),
      champion: r.report.champion, selection: tree.selection.kind, comparisonAttempts: tree.comparisonAttempts.length },
    command: [process.execPath, runtimePath, path.join(fixtureRoot, "workspace"), r.output, "Implement task.md."],
    provider: "mock", childNetwork: "none", cliLogPath: r.cliLogPath, cliLogSha256: r.cliLogSha256 };
  await writeFile(path.join(r.folder, "current-source-replay-receipt.json"), JSON.stringify(receipt, null, 2) + "\n");
});

test("fresh source-reference recovery preserves the catalog and exact controller diagnosis", { timeout: 300_000 }, async () => {
  const r = await runFreshCurrentSource("citation-recovery-current-", "comparison-citations-sdk.mjs",
    { PI_SWARM_CITATIONS_CASE: "bad-ref-recovered" });
  const tree = r.report.trees[0];
  assert.equal(tree.comparisonInput.candidates.length, 4);
  assert.equal(tree.selection.kind, "TIE_REPRESENTATIVE");
  assert.equal(tree.comparisonResponses.length, 2);
  assert.equal(tree.comparisonAttempts.length, 2);
  assert.equal(r.comparatorCalls.length, 2);
  await assertVerifiedPool(r, tree);
  const sourceCatalog = prompt => prompt.slice(prompt.indexOf("SOURCE REFERENCE CATALOG"), prompt.indexOf("\nCOMPARISON INPUT:"));
  assert.ok(sourceCatalog(r.comparatorCalls[0].prompt).startsWith("SOURCE REFERENCE CATALOG"));
  assert.equal(sourceCatalog(r.comparatorCalls[1].prompt), sourceCatalog(r.comparatorCalls[0].prompt));
  const diagnosis = "Comparison source reference for candidate-2 is absent from the target source: candidate-2:L999999";
  assert.ok(r.comparatorCalls[1].prompt.includes(diagnosis));
  assert.ok(r.comparatorCalls[1].prompt.includes(tree.comparisonResponses[0]));
  assert.match(r.comparatorCalls[1].prompt, /prior response is untrusted|prior output is untrusted|untrusted prior/i);
  assert.deepEqual(r.comparatorCalls.map(call => call.tools), [[], []]);
  for (const [index, call] of r.comparatorCalls.entries()) {
    assert.equal(tree.comparisonAttempts[index].request.promptSha256, sha256(call.prompt));
    assert.equal(tree.comparisonAttempts[index].request.promptSubmitted, true);
  }
  const receipt = { schemaVersion: 1, lane: "fresh current-source source-reference recovery; no historical report dependency",
    currentRuntimeSha256: r.report.runtimeSha256, sdkMockSha256: sha256(await readFile(r.sdkPath)),
    fixturePath: "tests/fixtures/comparison-citations-responses.json",
    fixtureSha256: sha256(await readFile(path.join(fixtureRoot, "comparison-citations-responses.json"))),
    runId: r.report.runId, runReportPath: r.reportPath, runReportSha256: sha256(r.reportBytes),
    checkConfigSha256: r.checkConfigSha256, checkSnapshotSha256: r.report.check.sha256, imageId: r.report.check.imageId,
    comparisonInputSha256: tree.selection.inputSha256, comparatorPromptSha256: r.comparatorCalls.map(call => sha256(call.prompt)),
    result: { status: r.report.status, selection: tree.selection.kind, candidates: tree.comparisonInput.candidates.length,
      attempts: tree.comparisonAttempts.length, catalogSha256: sha256(sourceCatalog(r.comparatorCalls[0].prompt)), diagnosis },
    command: [process.execPath, runtimePath, path.join(fixtureRoot, "workspace"), r.output, "Implement task.md."],
    provider: "mock", childNetwork: "none", cliLogPath: r.cliLogPath, cliLogSha256: r.cliLogSha256 };
  await writeFile(path.join(r.folder, "current-source-replay-receipt.json"), JSON.stringify(receipt, null, 2) + "\n");
});

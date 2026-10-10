import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { closeSync, openSync } from "node:fs";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const laneDir = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(laneDir, "../..");
const nodeBin = "/workspace/.cloud-setup/node-download/node-v22.23.1-linux-x64/bin/node";
const manifestPath = path.join(repo, "reports/2026-10-10-final-source-offline-verification/FINAL_SOURCE_IDENTITY.json");
const runtimePath = path.join(repo, "pi_swarm.mjs");
const rawDir = path.join(laneDir, "raw-receipts");
const sha256 = value => createHash("sha256").update(value).digest("hex");
const canonical = value => Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]"
  : value && typeof value === "object" ? "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}"
    : JSON.stringify(value);

async function verifyManifest() {
  const bytes = await readFile(manifestPath), manifest = JSON.parse(bytes);
  for (const entry of manifest.files) {
    const target = path.join(repo, entry.path);
    const file = await readFile(target), info = await stat(target);
    assert.equal(sha256(file), entry.sha256, "source file changed: " + entry.path);
    assert.equal(file.length, entry.bytes, "source file size changed: " + entry.path);
    assert.equal((info.mode & 0o777).toString(8).padStart(4, "0"), entry.mode, "source file mode changed: " + entry.path);
  }
  assert.equal(sha256(canonical(manifest.files)), manifest.sourceIdentitySha256);
  assert.equal(sha256(await readFile(runtimePath)), manifest.runtimeSha256);
  return { manifest, bytesSha256: sha256(bytes) };
}

function parseTapSummary(log) {
  const read = key => Number(log.match(new RegExp("^# " + key + " (\\d+)$", "m"))?.[1] || 0);
  return { tests: read("tests"), pass: read("pass"), fail: read("fail"), cancelled: read("cancelled"), skipped: read("skipped"), todo: read("todo") };
}

async function runOne(name, args, excludedTests = []) {
  const logPath = path.join(rawDir, name + ".stdout.tap");
  const fd = openSync(logPath, "w");
  let exitCode;
  try {
    const child = spawn(nodeBin, args, { cwd: repo, env: safeEnv(), stdio: ["ignore", fd, fd] });
    exitCode = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
  } finally { closeSync(fd); }
  const bytes = await readFile(logPath), log = bytes.toString("utf8"), tap = parseTapSummary(log);
  const status = exitCode === 0 && tap.fail === 0 && tap.cancelled === 0 ? "PASS" : "FAIL";
  const result = { name, command: [nodeBin, ...args], status, exitCode, tap, excludedTests,
    rawLog: path.relative(repo, logPath), rawLogBytes: bytes.length, rawLogSha256: sha256(bytes), tail: log.split(/\r?\n/).slice(-18) };
  process.stdout.write(`${status} ${name}: ${tap.pass}/${tap.tests} pass, ${tap.skipped} skipped, ${tap.fail} fail\n`);
  if (status !== "PASS") process.stderr.write(result.tail.join("\n") + "\n");
  return result;
}

function safeEnv() {
  const env = { ...process.env };
  for (const key of ["NVIDIA_API_KEY", "OPENAI_API_KEY", "NIM_API_KEY", "PI_API_KEY", "ANTHROPIC_API_KEY",
    "GEMINI_API_KEY", "PI_SWARM_MAX_ROUNDS", "PI_SWARM_POLICY_EVAL_TASKS", "SWARM_TEST_OUTPUT_DIR"]) delete env[key];
  return env;
}

const source = await verifyManifest();
assert.equal(process.version, "v22.23.1", "runner must use the recorded Node 22.23.1 runtime");
await mkdir(rawDir, { recursive: true });

const suites = [];
suites.push(await runOne("current-source-comparison", ["--test",
  "reports/2026-10-10-current-source-validation/current-source-comparison.test.mjs"]));
suites.push(await runOne("criterion-progress-current", ["--test", "tests/criterion-progress.test.mjs"]));
suites.push(await runOne("shared-memory-current", ["--test", "tests/shared-memory.test.mjs"]));
suites.push(await runOne("criterion-memory-authority-current", ["--test",
  "reports/2026-10-10-current-source-validation/current-source-authority.test.mjs"]));

const receiptFiles = [];
for (const name of await readdir(path.join(laneDir, "generated"))) {
  for (const receiptName of ["current-source-authority-receipt.json", "current-source-replay-receipt.json"]) {
    const candidate = path.join(laneDir, "generated", name, receiptName);
    try { const info = await stat(candidate); receiptFiles.push({ path: candidate, mtimeMs: info.mtimeMs }); } catch {}
  }
}
assert.ok(receiptFiles.some(file => file.path.endsWith("current-source-authority-receipt.json")), "fresh criterion planner-memory receipt must exist");
assert.ok(receiptFiles.some(file => file.path.endsWith("current-source-replay-receipt.json")), "fresh comparison run receipts must exist");
const integrationReceipts = [];
const dockerImageIds = new Set();
for (const file of receiptFiles) {
  const bytes = await readFile(file.path);
  const value = JSON.parse(bytes);
  integrationReceipts.push({ path: path.relative(repo, file.path), sha256: sha256(bytes), runId: value.runId });
  if (value.fixture?.imageId) dockerImageIds.add(value.fixture.imageId);
  if (value.imageId) dockerImageIds.add(value.imageId);
}

const failures = suites.filter(item => item.status !== "PASS");
const summary = {
  schemaVersion: 1,
  createdAtUtc: new Date().toISOString(),
  lane: "current-source offline deterministic validation; historical artifact lane remains separately blocked",
  source: { identityManifest: path.relative(repo, manifestPath), identityManifestSha256: source.bytesSha256,
    sourceIdentitySha256: source.manifest.sourceIdentitySha256, sourceFileCount: source.manifest.sourceFileCount,
    runtimeSha256: source.manifest.runtimeSha256, branch: source.manifest.branch, baseCommit: source.manifest.baseCommit },
  executor: { node: nodeBin, nodeVersion: process.version, dockerRequired: true,
    dockerImageIds: [...dockerImageIds],
    childNetwork: "none", provider: "mock", providerCredentialsRemoved: true },
  historicalLane: { status: "BLOCKED_PRESERVED", suiteCount: 3,
    blockedSuiteSummarySha256: sha256(await readFile(path.join(repo, "reports/2026-10-10-final-source-offline-verification/COMPOSITE_SUMMARY.json"))),
    note: "Current-source runs below validate overlapping contracts; they do not recreate the missing historical reports or change the original BLOCKED labels.",
    filterAttempt: "Node 22 applied --test-name-pattern to test-file discovery in this invocation, so historical tests still ran; preserved under INITIAL_FILTER_ATTEMPT_SUMMARY.json and raw-receipts." },
  suites,
  currentRunReceipts: integrationReceipts,
  totals: suites.reduce((sum, item) => { for (const key of ["tests", "pass", "fail", "cancelled", "skipped", "todo"]) sum[key] += item.tap[key]; return sum; },
    { tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 }),
  status: failures.length ? "FAIL" : "PASS"
};
const summaryPath = path.join(laneDir, "CURRENT_SOURCE_VALIDATION_SUMMARY.json");
await writeFile(summaryPath, JSON.stringify(summary, null, 2) + "\n");
process.stdout.write(`Current-source lane ${summary.status}: ${summary.totals.pass} pass, ${summary.totals.skipped} skipped, ${summary.totals.fail} fail; summary ${path.relative(repo, summaryPath)}\n`);
if (failures.length) process.exitCode = 1;

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, openSync } from "node:fs";
import { lstat, mkdir, readFile, readlink, readdir, realpath, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const offlineGuard = path.join(repo, "scripts/offline-network-guard.mjs");
const dockerImage = "python:3.11-slim";
const expectedDockerImageId = "sha256:274d131132dbdc6058ed77088525d77adaf0749a6d99f2cf7d42feb9a10737c8";
const expectedSdkPackageSha256 = "248decde30021109984def7ddc8f7bf4caf21ef04910a1303ab19604206c1bd5";
const expectedSdkEntrySha256 = "5482298b995db935f7b96f5d6056fa1c36ac6fc80456be594ef65b83c62b0d30";
const knownBlocked = new Map([
  ["tests/champion-undecided.test.mjs", { tests: 21, pass: 20, fail: 1,
    reason: "historical report artifact is unavailable in this checkout" }],
  ["tests/comparison-citations.test.mjs", { tests: 32, pass: 30, fail: 2,
    reason: "historical report artifact is unavailable in this checkout" }],
  ["tests/criterion-progress-authority.test.mjs", { tests: 32, pass: 31, fail: 1,
    reason: "historical trusted-check snapshot is unavailable in this checkout" }],
]);
const sha256 = value => createHash("sha256").update(value).digest("hex");
const canonical = value => Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]"
  : value && typeof value === "object" ? "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}"
    : JSON.stringify(value);

function parseOutputDirectory(argv) {
  if (argv.length !== 2 || argv[0] !== "--output" || !argv[1]) {
    throw new Error("Usage: npm run verify:offline -- --output NEW_DIRECTORY_OUTSIDE_REPOSITORY");
  }
  return path.resolve(argv[1]);
}

function runSmall(command, args, { trim = true } = {}) {
  const result = spawnSync(command, args, { cwd: repo, encoding: "utf8", timeout: 30_000,
    env: { PATH: process.env.PATH || "/usr/bin:/bin", HOME: os.tmpdir() } });
  if (result.error || result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${result.error?.message || result.stderr.trim() || result.status}`);
  const value = result.stdout || result.stderr || "";
  return trim ? value.trim() : value;
}

async function sourceIdentity() {
  const listing = runSmall("git", ["ls-files", "--cached", "-z"], { trim: false });
  const names = [...new Set(listing.split("\0").filter(name => name && !name.startsWith("reports/")))].sort();
  const entries = [];
  for (const name of names) {
    const absolute = path.join(repo, name);
    const info = await lstat(absolute);
    let bytes, mode;
    if (info.isSymbolicLink()) {
      bytes = Buffer.from(await readlink(absolute));
      mode = "120000";
    } else if (info.isFile()) {
      bytes = await readFile(absolute);
      mode = (info.mode & 0o111) ? "100755" : "100644";
    } else continue;
    entries.push({ path: name.split(path.sep).join("/"), sha256: sha256(bytes), bytes: bytes.length,
      mode });
  }
  const sorted = entries.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  return { entries: sorted, sourceFileCount: sorted.length, sourceIdentitySha256: sha256(canonical(sorted)),
    identityMethod: "SHA-256 of canonical JSON for sorted tracked non-report {path,sha256,bytes,mode} entries; mode normalized to Git executable semantics" };
}

async function checkSdk() {
  const sdkEntry = process.env.PI_SWARM_REAL_SDK_MODULE
    ? await realpath(path.resolve(process.env.PI_SWARM_REAL_SDK_MODULE))
    : fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"));
  const packagePath = path.resolve(path.dirname(sdkEntry), "../package.json");
  const [packageBytes, entryBytes] = await Promise.all([readFile(packagePath), readFile(sdkEntry)]);
  const packageJson = JSON.parse(packageBytes.toString("utf8"));
  if (packageJson.version !== "1.0.4" || sha256(packageBytes) !== expectedSdkPackageSha256
    || sha256(entryBytes) !== expectedSdkEntrySha256) {
    throw new Error("Installed Pi SDK must match @earendil-works/pi-coding-agent 1.0.4 frozen package and entry hashes");
  }
  return { package: packageJson.name, version: packageJson.version, entry: sdkEntry,
    packageSha256: sha256(packageBytes), entrySha256: sha256(entryBytes) };
}

async function preflight() {
  if (process.version !== "v22.23.1") throw new Error(`Node v22.23.1 required; found ${process.version} at ${process.execPath}`);
  if (process.platform !== "linux" || os.arch() !== "x64") throw new Error(`Linux x86_64 required for the pinned Docker image; found ${process.platform}/${os.arch()}`);
  const sdk = await checkSdk();
  const python = runSmall("python3", ["--version"]);
  const dockerVersion = runSmall("docker", ["version", "--format", "{{.Client.Version}} / {{.Server.Version}}"]);
  const imageId = runSmall("docker", ["image", "inspect", dockerImage, "--format", "{{.Id}}"]);
  if (imageId !== expectedDockerImageId) throw new Error(`Docker image ${dockerImage} must resolve to ${expectedDockerImageId}; found ${imageId}`);
  return { node: process.version, nodeExecutable: process.execPath, sdk, python, dockerVersion,
    dockerImage, dockerImageId: imageId, providerCredentialsPassed: false,
    childProviderNetwork: "denied by scripts/offline-network-guard.mjs; test Docker containers use --network none" };
}

function safeTestEnvironment(outputDirectory, sdk) {
  const home = path.join(outputDirectory, "isolated-home");
  return { PATH: [path.dirname(process.execPath), process.env.PATH || "/usr/bin:/bin"].join(path.delimiter),
    HOME: home, TMPDIR: process.env.TMPDIR || os.tmpdir(), LANG: "C.UTF-8", LC_ALL: "C.UTF-8", CI: "1",
    NODE_OPTIONS: `--import=${pathToFileURL(offlineGuard).href}`,
    PI_SWARM_REAL_SDK_MODULE: sdk.entry, PI_SWARM_REAL_SDK_EXPECTED_ENTRY: sdk.entry,
    PI_SWARM_NIM_SMOKE_GUARD: pathToFileURL(offlineGuard).href };
}

function tapCounts(log) {
  const read = key => Number(log.match(new RegExp(`^(?:ℹ|#) ${key} (\\d+)$`, "m"))?.[1] || 0);
  return { tests: read("tests"), pass: read("pass"), fail: read("fail"), cancelled: read("cancelled"),
    skipped: read("skipped"), todo: read("todo") };
}

function boundedTail(log) {
  return log.split(/\r?\n/).filter(Boolean).slice(-12).map(line => line.slice(0, 240));
}

async function runSuite(suite, outputDirectory, env) {
  const name = suite.replaceAll("/", "--");
  const logPath = path.join(outputDirectory, name + ".tap.log");
  const fd = openSync(logPath, "wx", 0o600);
  let exitCode = null, spawnError = null;
  try {
    const child = spawn(process.execPath, ["--test", suite], { cwd: repo, env, stdio: ["ignore", fd, fd] });
    exitCode = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
  } catch (error) { spawnError = error instanceof Error ? error.message : String(error); }
  finally { closeSync(fd); }
  const bytes = await readFile(logPath);
  const log = bytes.toString("utf8");
  const counts = tapCounts(log);
  let status = "PASS", blockerReason = null;
  const expected = knownBlocked.get(suite);
  if (spawnError || exitCode === null) status = "NOTRUN";
  else if (expected && counts.tests === expected.tests && counts.pass === expected.pass && counts.fail === expected.fail
    && counts.cancelled === 0 && exitCode !== 0) {
    status = "BLOCKED";
    blockerReason = expected.reason;
  } else if (exitCode !== 0 || counts.fail > 0 || counts.cancelled > 0 || counts.tests === 0) status = "FAIL";
  return { suite, status, blockerReason, exitCode, spawnError, counts, command: [process.execPath, "--test", suite],
    rawLog: path.basename(logPath), rawLogBytes: bytes.length, rawLogSha256: sha256(bytes), tail: boundedTail(log) };
}

async function main() {
  const outputDirectory = parseOutputDirectory(process.argv.slice(2));
  const relativeOutput = path.relative(repo, outputDirectory);
  if (relativeOutput === "" || (!relativeOutput.startsWith("..") && !path.isAbsolute(relativeOutput))) {
    throw new Error("Verification output must be outside the repository to keep source identity stable");
  }
  await mkdir(outputDirectory, { recursive: false, mode: 0o700 });
  const initialSource = await sourceIdentity();
  await writeFile(path.join(outputDirectory, "FINAL_SOURCE_IDENTITY.json"), JSON.stringify({ schemaVersion: 1,
    capturedAtUtc: new Date().toISOString(), repo, sourceFileCount: initialSource.sourceFileCount,
    sourceIdentitySha256: initialSource.sourceIdentitySha256, identityMethod: initialSource.identityMethod,
    files: initialSource.entries }, null, 2) + "\n", { mode: 0o600, flag: "wx" });

  let executor = null, preflightError = null, suites = [];
  try { executor = await preflight(); } catch (error) { preflightError = error instanceof Error ? error.message : String(error); }
  if (executor) {
    const testDirectory = path.join(repo, "tests");
    const testFiles = (await readdir(testDirectory)).filter(name => name.endsWith(".test.mjs"))
      .map(name => `tests/${name}`).sort();
    await mkdir(path.join(outputDirectory, "isolated-home"), { recursive: true, mode: 0o700 });
    const env = safeTestEnvironment(outputDirectory, executor.sdk);
    for (const suite of testFiles) {
      const result = await runSuite(suite, outputDirectory, env);
      suites.push(result);
      process.stdout.write(`${result.status} ${suite}: ${result.counts.pass}/${result.counts.tests} pass, ${result.counts.fail} fail\n`);
    }
  } else {
    const testFiles = (await readdir(path.join(repo, "tests"))).filter(name => name.endsWith(".test.mjs")).sort();
    suites = testFiles.map(name => ({ suite: `tests/${name}`, status: "NOTRUN", blockerReason: preflightError,
      exitCode: null, spawnError: null, counts: { tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 },
      command: null, rawLog: null, rawLogBytes: 0, rawLogSha256: null, tail: [] }));
  }
  let finalSource = null, sourceError = null;
  try { finalSource = await sourceIdentity(); } catch (error) { sourceError = error instanceof Error ? error.message : String(error); }
  const sourceUnchanged = !!finalSource && finalSource.sourceIdentitySha256 === initialSource.sourceIdentitySha256;
  const counts = suites.reduce((total, suite) => { total[suite.status]++; return total; },
    { PASS: 0, BLOCKED: 0, FAIL: 0, NOTRUN: 0 });
  let status = counts.FAIL || sourceError || !sourceUnchanged ? "FAIL" : counts.NOTRUN ? "NOTRUN"
    : counts.BLOCKED ? "BLOCKED" : "PASS";
  const report = { schemaVersion: 1, createdAtUtc: new Date().toISOString(), status,
    source: { sourceIdentitySha256: initialSource.sourceIdentitySha256, sourceFileCount: initialSource.sourceFileCount,
      finalSourceIdentitySha256: finalSource?.sourceIdentitySha256 || null, sourceUnchanged,
      identityManifest: "FINAL_SOURCE_IDENTITY.json" },
    executor, preflightError, sourceError, suiteCount: suites.length, suiteStatusCounts: counts, suites,
    outputs: { summary: "OFFLINE_VERIFICATION_REPORT.json", sourceIdentity: "FINAL_SOURCE_IDENTITY.json",
      rawTestLogs: "one <suite>.tap.log per suite" },
    exitCodeMeaning: { PASS: "all suites passed", BLOCKED: "only preserved exact historical blockers occurred; exit 2",
      FAIL: "unexpected failure or source changed; exit 1", NOTRUN: "preflight could not establish reproducible executor; exit 1" } };
  await writeFile(path.join(outputDirectory, "OFFLINE_VERIFICATION_REPORT.json"), JSON.stringify(report, null, 2) + "\n",
    { mode: 0o600, flag: "wx" });
  process.stdout.write(`Offline verification ${status}: ${counts.PASS} PASS, ${counts.BLOCKED} BLOCKED, ${counts.FAIL} FAIL, ${counts.NOTRUN} NOTRUN\n`);
  process.stdout.write(`Source ${initialSource.sourceIdentitySha256}; evidence ${outputDirectory}\n`);
  if (status !== "PASS") process.exitCode = status === "BLOCKED" ? 2 : 1;
}

try { await main(); }
catch (error) {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + "\n");
  process.exitCode = 1;
}

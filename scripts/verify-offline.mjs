import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, openSync } from "node:fs";
import { lstat, mkdir, readFile, readlink, readdir, realpath, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { classifySuiteResult, historicalTestSuites, overallVerificationStatus, testNamePatternForProfile } from "./offline-suite-classifier.mjs";
import { checkTestCallbackFiles } from "./check-test-callbacks.mjs";
import { pinnedOfflineDockerImage, pinnedOfflineDockerImageProblem } from "./offline-docker-image.mjs";
import { findPiSdkEntry } from "../pi_swarm.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const offlineGuard = path.join(repo, "scripts/offline-network-guard.mjs");
const dockerImage = pinnedOfflineDockerImage.reference;
const expectedSdkPackageSha256 = "248decde30021109984def7ddc8f7bf4caf21ef04910a1303ab19604206c1bd5";
const expectedSdkEntrySha256 = "5482298b995db935f7b96f5d6056fa1c36ac6fc80456be594ef65b83c62b0d30";
const sha256 = value => createHash("sha256").update(value).digest("hex");
const canonical = value => Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]"
  : value && typeof value === "object" ? "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}"
    : JSON.stringify(value);

export function parseOutputDirectory(argv = []) {
  const args = Array.isArray(argv) ? argv : [];
  if (args.length === 0) {
    return path.join(os.tmpdir(), "pi-swarm-offline-" + Date.now() + "-" + randomBytes(4).toString("hex"));
  }
  if (args.length === 2 && args[0] === "--output") {
    if (!args[1] || args[1].startsWith("-")) {
      throw new Error("Usage: node pi_swarm.mjs --verify-offline [--output NEW_DIRECTORY_OUTSIDE_REPOSITORY]");
    }
    return path.resolve(args[1]);
  }
  if (args.length === 1 && typeof args[0] === "string" && args[0].startsWith("--output=")) {
    const dir = args[0].slice("--output=".length);
    if (!dir) {
      throw new Error("Usage: node pi_swarm.mjs --verify-offline [--output NEW_DIRECTORY_OUTSIDE_REPOSITORY]");
    }
    return path.resolve(dir);
  }
  throw new Error("Usage: node pi_swarm.mjs --verify-offline [--output NEW_DIRECTORY_OUTSIDE_REPOSITORY]");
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
  let sdkEntry;
  if (process.env.PI_SWARM_REAL_SDK_MODULE) {
    sdkEntry = await realpath(path.resolve(process.env.PI_SWARM_REAL_SDK_MODULE));
  } else {
    try {
      sdkEntry = await realpath(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent")));
    } catch {
      sdkEntry = await realpath(await findPiSdkEntry());
    }
  }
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
  let imageInspection;
  try {
    imageInspection = JSON.parse(runSmall("docker", ["image", "inspect", dockerImage, "--format", "{{json .}}"]));
  } catch (error) {
    const inspectionProblem = pinnedOfflineDockerImageProblem(null);
    throw new Error(`Docker image ${dockerImage} inspection failed: ${error.message}; ${inspectionProblem}`);
  }
  const dockerImageProblem = pinnedOfflineDockerImageProblem(imageInspection);
  if (dockerImageProblem) throw new Error(`Docker image ${dockerImage} is not the pinned offline image: ${dockerImageProblem}`);
  return { node: process.version, nodeExecutable: process.execPath, sdk, python, dockerVersion,
    dockerImage, dockerImageId: imageInspection.Id, dockerImageRepoDigests: imageInspection.RepoDigests,
    dockerImageOs: imageInspection.Os, dockerImageArchitecture: imageInspection.Architecture,
    dockerImageIndexDigest: pinnedOfflineDockerImage.indexDigest,
    dockerImagePlatformManifestDigest: pinnedOfflineDockerImage.platformManifestDigest,
    dockerImageConfigDigest: pinnedOfflineDockerImage.configDigest, providerCredentialsPassed: false,
    childProviderNetwork: "denied by scripts/offline-network-guard.mjs; test Docker containers use --network none" };
}

function safeTestEnvironment(outputDirectory, sdk) {
  const home = path.join(outputDirectory, "isolated-home");
  return { PATH: [path.dirname(process.execPath), process.env.PATH || "/usr/bin:/bin"].join(path.delimiter),
    HOME: home, TMPDIR: process.env.TMPDIR || os.tmpdir(), LANG: "C.UTF-8", LC_ALL: "C.UTF-8", CI: "1",
    NODE_OPTIONS: `--import=${pathToFileURL(offlineGuard).href}`,
    PI_SWARM_CURRENT_AUTHORITY_EVIDENCE_DIR: path.join(outputDirectory, "current-source-criterion-authority"),
    PI_SWARM_CURRENT_SOURCE_IDENTITY_FILE: path.join(outputDirectory, "FINAL_SOURCE_IDENTITY.json"),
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

async function runSuite(suite, profile, outputDirectory, env) {
  const name = profile + "--" + suite.replaceAll("/", "--");
  const logPath = path.join(outputDirectory, name + ".tap.log");
  const fd = openSync(logPath, "wx", 0o600);
  let exitCode = null, spawnError = null;
  const pattern = testNamePatternForProfile(suite, profile);
  const args = ["--test", "--test-reporter=tap", ...(pattern ? [`--test-name-pattern=${pattern}`] : []), suite];
  try {
    const child = spawn(process.execPath, args, { cwd: repo, env, stdio: ["ignore", fd, fd] });
    exitCode = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
  } catch (error) { spawnError = error instanceof Error ? error.message : String(error); }
  finally { closeSync(fd); }
  const bytes = await readFile(logPath);
  const log = bytes.toString("utf8");
  const counts = tapCounts(log);
  const classification = classifySuiteResult({ suite, profile, exitCode, spawnError, counts, log });
  return { suite, profile, ...classification, exitCode, spawnError, counts, command: [process.execPath, ...args],
    rawLog: path.basename(logPath), rawLogBytes: bytes.length, rawLogSha256: sha256(bytes), tail: boundedTail(log) };
}

function statusCounts(suites) {
  return suites.reduce((total, suite) => { total[suite.status]++; return total; },
    { PASS: 0, BLOCKED: 0, FAIL: 0, NOTRUN: 0 });
}

function profileStatus(counts, sourceProblem = false) {
  if (counts.FAIL || sourceProblem) return "FAIL";
  if (counts.NOTRUN) return "NOTRUN";
  if (counts.BLOCKED) return "BLOCKED";
  return "PASS";
}

function notRunSuite(suite, profile, reason) {
  return { suite, profile, status: "NOTRUN", blockerReason: reason, exitCode: null, spawnError: null,
    counts: { tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 }, command: null,
    rawLog: null, rawLogBytes: 0, rawLogSha256: null, tail: [] };
}

export async function runOfflineVerificationCli(argv = process.argv.slice(2)) {
  const outputDirectory = parseOutputDirectory(argv);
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

  const callbackFindings = checkTestCallbackFiles(path.join(repo, "tests"));
  const testCallbackError = callbackFindings.length
    ? "callback-less tests: " + callbackFindings.map(item => `${item.file}: ${item.name}`).join(", ")
    : null;
  let executor = null, preflightError = null;
  let currentSuites = [], historicalSuites = [];
  try { executor = await preflight(); } catch (error) { preflightError = error instanceof Error ? error.message : String(error); }
  if (executor && !testCallbackError) {
    const testDirectory = path.join(repo, "tests");
    const testFiles = (await readdir(testDirectory)).filter(name => name.endsWith(".test.mjs"))
      .map(name => `tests/${name}`).sort();
    const historyFiles = historicalTestSuites();
    await mkdir(path.join(outputDirectory, "isolated-home"), { recursive: true, mode: 0o700 });
    const baseEnv = safeTestEnvironment(outputDirectory, executor.sdk);
    const currentEnv = { ...baseEnv, PI_SWARM_VERIFICATION_PROFILE: "current_engineering" };
    const historicalEnv = { ...baseEnv, PI_SWARM_VERIFICATION_PROFILE: "historical_reproduction" };
    for (const suite of testFiles) {
      const result = await runSuite(suite, "current_engineering", outputDirectory, currentEnv);
      currentSuites.push(result);
      process.stdout.write(`${result.status} current_engineering ${suite}: ${result.counts.pass}/${result.counts.tests} pass, ${result.counts.fail} fail\n`);
    }
    for (const suite of historyFiles) {
      const result = await runSuite(suite, "historical_reproduction", outputDirectory, historicalEnv);
      historicalSuites.push(result);
      process.stdout.write(`${result.status} historical_reproduction ${suite}: ${result.counts.pass}/${result.counts.tests} pass, ${result.counts.fail} fail\n`);
    }
  } else {
    const testFiles = (await readdir(path.join(repo, "tests"))).filter(name => name.endsWith(".test.mjs")).sort();
    currentSuites = testFiles.map(name => notRunSuite(`tests/${name}`, "current_engineering", testCallbackError || preflightError));
    historicalSuites = historicalTestSuites().map(suite => notRunSuite(suite, "historical_reproduction", preflightError));
  }
  let finalSource = null, sourceError = null;
  try { finalSource = await sourceIdentity(); } catch (error) { sourceError = error instanceof Error ? error.message : String(error); }
  const sourceUnchanged = !!finalSource && finalSource.sourceIdentitySha256 === initialSource.sourceIdentitySha256;
  const currentCounts = statusCounts(currentSuites), historicalCounts = statusCounts(historicalSuites);
  const currentStatus = profileStatus(currentCounts, sourceError || !sourceUnchanged || testCallbackError);
  const historicalStatus = profileStatus(historicalCounts);
  const status = overallVerificationStatus(currentStatus, historicalStatus);
  const report = { schemaVersion: 3, createdAtUtc: new Date().toISOString(), status,
    source: { sourceIdentitySha256: initialSource.sourceIdentitySha256, sourceFileCount: initialSource.sourceFileCount,
      finalSourceIdentitySha256: finalSource?.sourceIdentitySha256 || null, sourceUnchanged,
      identityManifest: "FINAL_SOURCE_IDENTITY.json" },
    executor, preflightError, sourceError, testCallbackError,
    profiles: {
      current_engineering: { status: currentStatus, suiteCount: currentSuites.length, suiteStatusCounts: currentCounts, suites: currentSuites },
      historical_reproduction: { status: historicalStatus, suiteCount: historicalSuites.length,
        suiteStatusCounts: historicalCounts, suites: historicalSuites },
    },
    suiteCount: currentSuites.length, suiteStatusCounts: currentCounts, suites: currentSuites,
    outputs: { summary: "OFFLINE_VERIFICATION_REPORT.json", sourceIdentity: "FINAL_SOURCE_IDENTITY.json",
      currentRawTestLogs: "current_engineering--<suite>.tap.log",
      historicalRawTestLogs: "historical_reproduction--<suite>.tap.log" },
    exitCodeMeaning: { PASS: "all current engineering suites passed and historical suites either passed or matched the exact archived missing-input blockers; exit 0",
      FAIL: "unexpected current or historical suite failure, or source changed; exit 1",
      NOTRUN: "preflight or a required suite could not establish reproducible execution; exit 1",
      BLOCKED: "current engineering profile is blocked; exit 1",
      historicalProfile: "reported separately; only exact archived missing-input BLOCKED results are exempt from overall failure" } };
  await writeFile(path.join(outputDirectory, "OFFLINE_VERIFICATION_REPORT.json"), JSON.stringify(report, null, 2) + "\n",
    { mode: 0o600, flag: "wx" });
  process.stdout.write(`Overall ${status}\n`);
  process.stdout.write(`Current engineering ${currentStatus}: ${currentCounts.PASS} PASS, ${currentCounts.BLOCKED} BLOCKED, ${currentCounts.FAIL} FAIL, ${currentCounts.NOTRUN} NOTRUN\n`);
  process.stdout.write(`Historical reproduction ${historicalStatus}: ${historicalCounts.PASS} PASS, ${historicalCounts.BLOCKED} BLOCKED, ${historicalCounts.FAIL} FAIL, ${historicalCounts.NOTRUN} NOTRUN\n`);
  process.stdout.write(`Source ${initialSource.sourceIdentitySha256}; evidence ${outputDirectory}\n`);
  if (status !== "PASS") {
    process.exitCode = 1;
  } else {
    process.exitCode = 0;
  }
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    await runOfflineVerificationCli();
  } catch (error) {
    process.stderr.write((error instanceof Error ? error.message : String(error)) + "\n");
    process.exitCode = 1;
  }
}

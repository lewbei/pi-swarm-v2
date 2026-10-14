import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { acquireNimRunLock, findPiSdkEntry, installNimHttpLimiter, readNimLimiterSettings, readNimRunBudgetSettings } from "../pi_swarm.mjs";
import { runNimSessionSmoke } from "../scripts/nim-session-smoke.mjs";
import { test } from "node:test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const sdkEntry = process.env.PI_SWARM_REAL_SDK_MODULE || await findPiSdkEntry();
process.env.PI_SWARM_REAL_SDK_MODULE = sdkEntry;
const smokeDriver = path.join(root, "scripts/nim-session-smoke.mjs");
const smokeGuard = process.env.PI_SWARM_NIM_SMOKE_GUARD
  || pathToFileURL(path.join(root, "scripts/offline-network-guard.mjs")).href;

function redactEvidenceText(text) {
  return text
    .replaceAll("offline-nim-secret-fixture", "[REDACTED]")
    .replaceAll("https://integrate.api.nvidia.com/v1", "[REDACTED_ENDPOINT]")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+\/-]+=*/gi, "$1[REDACTED]")
    .replace(/((?:apiKey|NVIDIA_API_KEY)\s*[:=]\s*)["']?[^"',\s}]+/gi, "$1[REDACTED]");
}

async function run(mode) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-nim-sdk-limiter-"));
  const workspace = path.join(directory, "workspace"), agentDir = path.join(directory, "agent"),
    output = path.join(directory, "run"), receiptPath = path.join(directory, "offline-receipts.jsonl");
  let consoleText = "", exitCode = null;
  try {
    await mkdir(workspace);
    await mkdir(agentDir);
    await writeFile(path.join(workspace, "task.md"), "Offline NIM retry regression fixture.\n");
    await writeFile(path.join(agentDir, "models.json"), JSON.stringify({ providers: {
      "nvidia-diffusiongemma": { baseUrl: "https://integrate.api.nvidia.com/v1", api: "openai-completions",
        apiKey: "offline-nim-secret-fixture", models: [{ id: "fixture", name: "Offline NIM fixture",
          reasoning: false, input: ["text"], contextWindow: 32000, maxTokens: 1000 }] },
    } }));
    const preload = path.join(root, "tests/fixtures/nim-offline-fetch-preload.mjs");
    const inheritedNodeOptions = process.env.NODE_OPTIONS || "";
    const env = { ...process.env, PI_PROVIDER: "nvidia-diffusiongemma", PI_MODEL: "fixture",
      PI_CODING_AGENT_DIR: agentDir,
      PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/nim-http-limiter-sdk.mjs"),
      PI_SWARM_REAL_SDK_MODULE: path.resolve(sdkEntry),
      SWARM_NIM_MODE: mode, SWARM_NIM_RECEIPTS: receiptPath,
      PI_SWARM_NIM_MAX_429_RETRIES: "1", PI_SWARM_NIM_BACKOFF_BASE_MS: "0",
      PI_SWARM_NIM_BACKOFF_MAX_MS: "0", PI_SWARM_NIM_REQUESTS_PER_MINUTE: "10",
      PI_SWARM_NIM_MAX_INFLIGHT: "1", PI_SWARM_MAX_TREES: "1",
      PI_SWARM_MAX_EXPANSIONS: "1", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1",
      NODE_OPTIONS: [inheritedNodeOptions, "--import=" + preload].filter(Boolean).join(" ") };
    delete env.PI_SWARM_CHECK;
    delete env.PI_SWARM_MAX_ROUNDS;
    delete env.NVIDIA_API_KEY;
    delete env.PI_THINKING;
    const child = spawn(process.execPath, [path.join(root, "pi_swarm.mjs"), workspace, output,
      "Inspect task.md and return a shared plan."], { env, cwd: directory });
    child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => { consoleText += chunk; });
    child.stderr.on("data", chunk => { consoleText += chunk; });
    exitCode = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    const report = JSON.parse(await readFile(path.join(output, "run.json"), "utf8"));
    const receipts = (await readFile(receiptPath, "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const eventText = await readFile(path.join(output, "events.jsonl"), "utf8");
    return { exitCode, report, receipts, eventText, consoleText };
  } finally {
    try {
      const evidenceRoot = process.env.LOCAL_NIM_SDK_EVIDENCE_ROOT;
      if (evidenceRoot) {
        const evidenceDir = path.join(evidenceRoot, mode);
        await mkdir(evidenceDir, { recursive: true });
        for (const [source, name] of [
          [path.join(output, "run.json"), "run.json"],
          [path.join(output, "events.jsonl"), "events.jsonl"],
          [receiptPath, "offline-receipts.jsonl"],
        ]) {
          try {
            const contents = await readFile(source, "utf8");
            await writeFile(path.join(evidenceDir, name), redactEvidenceText(contents), { mode: 0o600 });
          } catch (error) {
            if (error?.code !== "ENOENT") throw error;
            await writeFile(path.join(evidenceDir, `${name}.missing.json`),
              JSON.stringify({ available: false, reason: "source_missing" }) + "\n", { mode: 0o600 });
          }
        }
        await writeFile(path.join(evidenceDir, "console.txt"), redactEvidenceText(consoleText), { mode: 0o600 });
        await writeFile(path.join(evidenceDir, "run-meta.json"),
          JSON.stringify({ mode, exitCode }) + "\n", { mode: 0o600 });
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}

function smokeNodeOptions() {
  if (!smokeGuard) throw new Error("Set PI_SWARM_NIM_SMOKE_GUARD to the saved deny-network preload");
  const current = process.env.NODE_OPTIONS || "";
  return current.includes(smokeGuard) ? current : [current, `--import=${smokeGuard}`].filter(Boolean).join(" ");
}

async function runSmokeChild({ name, directory, mode = "--offline-test", env: overrides = {}, onDispatch = null }) {
  const childDirectory = directory || await mkdtemp(path.join(os.tmpdir(), `pi-nim-smoke-${name}-`));
  await mkdir(childDirectory, { recursive: true });
  const outputPath = path.join(childDirectory, `${name}.receipt.json`);
  const fetchPath = overrides.PI_SWARM_NIM_SMOKE_TEST_RECEIPT || path.join(childDirectory, `${name}.fake-fetch.jsonl`);
  const env = { ...process.env, PI_SWARM_REAL_SDK_MODULE: path.resolve(sdkEntry),
    PI_SWARM_NIM_SMOKE_GUARD: smokeGuard, NODE_OPTIONS: smokeNodeOptions(), ...overrides };
  if (mode === "--offline-test") {
    env.PI_SWARM_NIM_SMOKE_TEST_RECEIPT ??= fetchPath;
    env.PI_SWARM_NIM_SMOKE_TEST_STREAM_DELAY_MS ??= "200";
  }
  for (const key of ["NVIDIA_API_KEY", "PI_SWARM_RUN_OWNER_TOKEN", "PI_SWARM_RUN_LOCK_PATH", "PI_SWARM_NIM_LIMITER_SOCKET",
    "PI_SWARM_PARENT_RUN_ID", "PI_SWARM_RUN_STARTED_MONOTONIC_MS"]) {
    if (!Object.hasOwn(overrides, key)) delete env[key];
  }
  let stdout = "", stderr = "";
  const child = spawn(process.execPath, [smokeDriver, mode, outputPath], { cwd: root, env });
  child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
  child.stdout.on("data", chunk => { stdout += chunk; });
  child.stderr.on("data", chunk => { stderr += chunk; });
  const closePromise = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (exitCode, signal) => resolve({ exitCode, signal }));
  });
  if (onDispatch) {
    while (true) {
      let dispatchRows = [];
      try { dispatchRows = (await readFile(fetchPath, "utf8")).trim().split(/\r?\n/).filter(Boolean).map(JSON.parse); }
      catch (error) { if (error?.code !== "ENOENT") throw error; }
      if (dispatchRows.length) { await onDispatch(dispatchRows[0], { childDirectory, outputPath, fetchPath }); break; }
      const closed = await Promise.race([closePromise.then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 5))]);
      if (closed) break;
    }
  }
  const result = await closePromise;
  let receipt = null, fakeFetch = [];
  try { receipt = JSON.parse(await readFile(outputPath, "utf8")); }
  catch (error) { if (error?.code !== "ENOENT") throw error; }
  let journalText = "";
  try { journalText = await readFile(outputPath + ".events.jsonl", "utf8"); }
  catch (error) { if (error?.code !== "ENOENT") throw error; }
  try { fakeFetch = (await readFile(fetchPath, "utf8")).trim().split(/\r?\n/).filter(Boolean).map(JSON.parse); }
  catch (error) { if (error?.code !== "ENOENT") throw error; }
  const evidenceRoot = process.env.LOCAL_NIM_SDK_EVIDENCE_ROOT;
  if (evidenceRoot) {
    const evidenceDir = path.join(evidenceRoot, "smoke-driver", name);
    await mkdir(evidenceDir, { recursive: true });
    for (const [file, contents] of [["stdout.log", stdout], ["stderr.log", stderr],
      ["receipt.json", receipt ? JSON.stringify(receipt, null, 2) + "\n" : ""],
      ["fake-fetch.jsonl", fakeFetch.map(row => JSON.stringify(row)).join("\n") + (fakeFetch.length ? "\n" : "")],
      ["receipt-events.jsonl", journalText]]) {
      await writeFile(path.join(evidenceDir, file), redactEvidenceText(contents), { mode: 0o600 });
    }
    await writeFile(path.join(evidenceDir, "meta.json"), JSON.stringify({ ...result, mode, receiptAvailable: !!receipt,
      fakeDispatchCount: fakeFetch.length }) + "\n", { mode: 0o600 });
  }
  return { ...result, stdout, stderr, receipt, fakeFetch, journalText, outputPath, fetchPath, childDirectory };
}

async function withLivePreflightEnvironment(overrides, callback) {
  const keys = new Set([
    ...Object.keys(process.env).filter(key => key.startsWith("PI_SWARM_NIM_SMOKE_TEST_")),
    "PI_SWARM_ALLOW_LIVE_NIM_SMOKE", "NVIDIA_API_KEY", "PI_SWARM_RUN_OWNER_TOKEN",
    "PI_SWARM_RUN_LOCK_PATH", "PI_SWARM_NIM_LIMITER_SOCKET", "PI_SWARM_PARENT_RUN_ID",
    "PI_SWARM_RUN_STARTED_MONOTONIC_MS",
  ]);
  const previous = new Map([...keys].map(key => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, { PI_SWARM_ALLOW_LIVE_NIM_SMOKE: "I_AUTHORIZE_ONE_NIM_REQUEST", ...overrides });
  try {
    const outputPath = path.join(os.tmpdir(), `pi-nim-live-preflight-${randomUUID()}.receipt.json`);
    await callback(outputPath);
  } finally {
    for (const key of keys) {
      if (previous.get(key) === undefined) delete process.env[key];
      else process.env[key] = previous.get(key);
    }
  }
}

async function withSharedSmokeBroker(name, maxAttempts, callback, options = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), `pi-nim-smoke-shared-${name}-`));
  const runId = randomUUID();
  const startedAtMonotonicMs = Number(process.hrtime.bigint()) / 1_000_000;
  const lockPath = path.join(directory, "owner.lock");
  const lease = await acquireNimRunLock({ lockPath, runId });
  const env = { ...process.env,
    PI_SWARM_NIM_MAX_RUN_ATTEMPTS: String(maxAttempts), PI_SWARM_MAX_RUN_ELAPSED_MS: "120000",
    PI_SWARM_NIM_REQUESTS_PER_MINUTE: "10", PI_SWARM_NIM_MAX_INFLIGHT: "1",
    PI_SWARM_NIM_MAX_429_RETRIES: "0", PI_SWARM_NIM_MIN_SPACING_MS: "0",
    PI_SWARM_NIM_BACKOFF_BASE_MS: "25", PI_SWARM_NIM_BACKOFF_MAX_MS: "500",
    PI_SWARM_NIM_POLL_INTERVAL_MS: "5", PI_SWARM_REAL_SDK_MODULE: path.resolve(sdkEntry),
    PI_SWARM_NIM_SMOKE_GUARD: smokeGuard, PI_SWARM_NIM_SMOKE_TEST_STREAM_DELAY_MS: "250",
    NODE_OPTIONS: smokeNodeOptions(),
    ...(options.env || {}) };
  for (const key of ["PI_SWARM_NIM_LIMITER_SOCKET", "PI_SWARM_RUN_OWNER_TOKEN", "PI_SWARM_RUN_LOCK_PATH",
    "PI_SWARM_PARENT_RUN_ID", "PI_SWARM_RUN_STARTED_MONOTONIC_MS"]) delete env[key];
  const settings = Object.freeze({ ...readNimLimiterSettings(env), ...(options.settings || {}) });
  env.PI_SWARM_NIM_REQUESTS_PER_MINUTE = String(settings.requestsPerMinute);
  env.PI_SWARM_NIM_MAX_INFLIGHT = String(settings.maxInflight);
  env.PI_SWARM_NIM_MAX_429_RETRIES = String(settings.max429Retries);
  env.PI_SWARM_NIM_MIN_SPACING_MS = String(settings.minSpacingMs);
  env.PI_SWARM_NIM_BACKOFF_BASE_MS = String(settings.backoffBaseMs);
  env.PI_SWARM_NIM_BACKOFF_MAX_MS = String(settings.backoffMaxMs);
  env.PI_SWARM_NIM_POLL_INTERVAL_MS = String(settings.pollIntervalMs);
  env.PI_SWARM_NIM_SMOKE_TEST_WINDOW_MS = String(settings.windowMs);
  const budget = readNimRunBudgetSettings(env);
  let installation = null, data, operationError = null, reconciliation = null, reconcileError = null;
  try {
    installation = await installNimHttpLimiter({ env, settings, budget, runId, startedAtMonotonicMs });
    env.PI_SWARM_RUN_LOCK_PATH = lockPath;
    env.PI_SWARM_RUN_OWNER_TOKEN = lease.ownerToken;
    env.PI_SWARM_PARENT_RUN_ID = runId;
    env.PI_SWARM_RUN_STARTED_MONOTONIC_MS = String(startedAtMonotonicMs);
    data = await callback({ directory, env, runId, startedAtMonotonicMs, lockPath, lease, installation });
  } catch (error) {
    operationError = error;
  } finally {
    if (installation) {
      try { reconciliation = await installation.limiter.reconcile(); }
      catch (error) { reconcileError = error; }
      try { await installation.close(); }
      catch (error) { reconcileError ||= error; }
    }
  }
  const unknown = reconciliation?.attempts?.some(item => ["OUTCOME_UNKNOWN", "SUBMISSION_UNKNOWN"].includes(item.outcome)) === true;
  const settled = !installation ? true
    : reconciliation?.snapshot?.inflight === 0 && reconciliation.reservations?.length === 0 && !unknown && !reconcileError;
  let ownerLeaseReleased = false;
  if (settled) { await lease.release(); ownerLeaseReleased = true; }
  const evidenceRoot = process.env.LOCAL_NIM_SDK_EVIDENCE_ROOT;
  if (evidenceRoot) {
    const evidenceDir = path.join(evidenceRoot, "smoke-driver", `shared-${name}`);
    await mkdir(evidenceDir, { recursive: true });
    const summary = { runId, rootSettings: settings, rootBudget: budget,
      reconciliation: reconciliation ? { status: reconciliation.status, counts: reconciliation.counts,
        inflight: reconciliation.snapshot?.inflight, reservationCount: reconciliation.reservations?.length,
        attempts: reconciliation.attempts?.map(item => ({ httpAttemptId: item.httpAttemptId, sdkInvocationId: item.sdkInvocationId,
          status: item.status, outcome: item.outcome, retryOfHttpAttemptId: item.retryOfHttpAttemptId })) } : null,
      ownerLeaseReleased, operationError: operationError?.message || null, reconcileError: reconcileError?.message || null, data };
    await writeFile(path.join(evidenceDir, "broker-reconciliation.json"), JSON.stringify(summary, null, 2) + "\n", { mode: 0o600 });
  }
  if (ownerLeaseReleased) await rm(directory, { recursive: true, force: true });
  if (operationError) throw operationError;
  if (reconcileError) throw reconcileError;
  return { data, reconciliation, ownerLeaseReleased, directory };
}

test("actual Pi SDK NIM 429s use only the bounded shared HTTP retries", async () => {
  const result = await run("rate-limit");
  assert.equal(result.exitCode, 1, result.consoleText);
  const attempts = result.report.trees[0].plannerAttempts;
  assert.equal(attempts.length, 1, "exhausted NIM error must not enter empty-response recovery");
  assert.equal(attempts[0].status, "FAILED");
  assert.equal(result.receipts.filter(item => item.type === "fetch").length, 2,
    "initial request plus one limiter retry; no SDK retry is layered on top");
  const retrySettings = result.receipts.find(item => item.type === "sdk_retry_settings");
  assert.deepEqual(retrySettings.agent, { enabled: false, maxRetries: 0, baseDelayMs: 25, maxAgentDelayMs: 50 });
  assert.deepEqual(retrySettings.provider, { maxRetries: 0, maxRetryDelayMs: 250 });
  assert.ok(result.receipts.filter(item => item.type === "sdk_stream_options").every(item => item.maxRetries === 0));
  assert.equal(result.receipts.filter(item => item.type === "fetch")
    .every(item => item.hostname === "integrate.api.nvidia.com" && item.method === "POST"), true);
  assert.ok(result.eventText.includes('"type":"nim_http_429_retry"'));
  assert.ok(result.eventText.includes('"type":"nim_http_fetch_invoked"'));
  assert.ok(!result.eventText.includes("offline-nim-secret-fixture"));
  assert.ok(!result.eventText.includes("https://integrate.api.nvidia.com"));
  assert.ok(!result.eventText.includes("Inspect task.md and return"));
});

test("native fetch transport diagnostics retain only an allowlisted cause code", async () => {
  const result = await run("transport-failure");
  assert.equal(result.exitCode, 1, result.consoleText);
  assert.equal(result.receipts.filter(item => item.type === "fetch").length, 1);
  const events = result.eventText.split(/\r?\n/).filter(Boolean).map(JSON.parse);
  const transportError = events.find(item => item.type === "nim_http_transport_error");
  assert.ok(transportError);
  assert.equal(transportError.errorType, "FetchError");
  assert.equal(transportError.errorCode, "ECONNRESET");
  assert.equal(transportError.status, undefined, "a fetch rejection has no HTTP response status");
  assert.ok(!result.eventText.includes("offline fixture transport failure"));
  assert.ok(!result.eventText.includes("offline-nim-secret-fixture"));
  assert.ok(!result.eventText.includes("https://integrate.api.nvidia.com"));
});

test("NIM HTTP 200 empty response still gets exactly one runtime recovery", async () => {
  const result = await run("empty");
  assert.equal(result.exitCode, 1, result.consoleText);
  const attempts = result.report.trees[0].plannerAttempts;
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts.map(attempt => attempt.status), ["EMPTY_REPLY", "EMPTY_REPLY"]);
  assert.equal(result.receipts.filter(item => item.type === "fetch").length, 2);
  assert.ok(!result.eventText.includes("offline-nim-secret-fixture"));
  assert.ok(!result.eventText.includes("https://integrate.api.nvidia.com"));
});

test("the dedicated offline smoke uses installed Pi SDK 1.0.4 through the production NIM controller", async () => {
  const result = await runSmokeChild({ name: "installed-sdk-success" });
  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(result.receipt.status, "PASS");
  assert.equal(result.receipt.requestState, "SETTLED");
  assert.equal(result.receipt.nativeDispatches, 1);
  assert.equal(result.receipt.providerRetriesDisabled, true);
  assert.equal(result.receipt.toolExecutions, 0);
  assert.equal(result.receipt.responseMatches, true);
  assert.equal(result.receipt.ownerLeaseReleased, true);
  assert.equal(result.receipt.sdk.version, "1.0.4");
  assert.equal(result.receipt.limiter.requestsPerMinute, 10);
  assert.equal(result.receipt.limiter.maxInflight, 1);
  assert.equal(result.receipt.limiter.max429Retries, 0);
  assert.equal(result.receipt.limiter.minSpacingMs, 6_000);
  assert.equal(result.receipt.limiter.maxHttpAttempts, 1);
  assert.equal(result.receipt.limiter.maxElapsedMs, 120_000);
  assert.equal(result.receipt.transport.inflight, 0);
  assert.equal(result.receipt.transport.activeReservations, 0);
  assert.equal(result.receipt.transport.attempts.length, 1);
  assert.equal(result.fakeFetch.length, 1);
  assert.equal(result.fakeFetch[0].hostname, "integrate.api.nvidia.com");
  assert.equal(result.fakeFetch[0].method, "POST");
  assert.equal(result.fakeFetch[0].redirect, "error");
  assert.equal(result.receipt.source.guard.mode, "offline-network-deny-preload");
  assert.match(result.receipt.source.guard.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(result.receipt.requestTransitions.map(row => row.state), ["PREPARED", "SUBMITTED", "SETTLED"]);
  const journalEvents = result.journalText.trim().split(/\r?\n/).map(JSON.parse);
  assert.deepEqual(journalEvents.filter(row => row.type === "REQUEST_STATE").map(row => row.state),
    ["PREPARED", "SUBMITTED", "SETTLED"]);
  assert.equal(journalEvents.filter(row => row.type === "HTTP_DISPATCH_INVOKED").length, 1);
  assert.equal(journalEvents.at(-1).type, "OWNER_LEASE_RELEASED");
  assert.equal(result.receipt.transitionJournal.eventCount, journalEvents.length);
  const reportText = JSON.stringify(result.receipt);
  assert.ok(!reportText.includes("Return exactly PI_SWARM_NIM_SMOKE_OK."));
  assert.ok(!reportText.includes("offline-nim-smoke-fixture"));
  assert.ok(!reportText.includes("offline-nim-secret-fixture"));
  assert.ok(!result.stdout.includes("PI_SWARM_NIM_SMOKE_OK"));
});

test("smoke preflight rejects unapproved live calls, unsupported strict ceilings, and retry overrides before dispatch", async () => {
  const live = await runSmokeChild({ name: "live-opt-in-required", mode: "--live-one-request",
    env: { PI_SWARM_ALLOW_LIVE_NIM_SMOKE: "" } });
  assert.equal(live.exitCode, 1);
  assert.match(live.stderr, /Live smoke is disabled/);
  assert.equal(live.receipt, null);
  assert.equal(live.fakeFetch.length, 0);

  for (const [name, inherited] of [
    ["inherited-parent-run-id", { PI_SWARM_PARENT_RUN_ID: "parent-run" }],
    ["inherited-parent-deadline", { PI_SWARM_RUN_STARTED_MONOTONIC_MS: "123.0" }],
  ]) {
    await withLivePreflightEnvironment(inherited, async outputPath => {
      await assert.rejects(runNimSessionSmoke({ mode: "live", outputPath }),
        /Live smoke must start as a standalone run/);
    });
  }

  const tokenCeiling = await runSmokeChild({ name: "strict-token-ceiling-preflight",
    env: { PI_SWARM_MAX_TOTAL_TOKENS: "100" } });
  assert.equal(tokenCeiling.exitCode, 1);
  assert.match(tokenCeiling.stderr, /Strict token or spend ceiling is unsupported/);
  assert.equal(tokenCeiling.receipt, null);
  assert.equal(tokenCeiling.fakeFetch.length, 0);

  const unsafeRetryOverride = await runSmokeChild({ name: "retry-override-preflight",
    env: { PI_SWARM_NIM_MAX_429_RETRIES: "1" } });
  assert.equal(unsafeRetryOverride.exitCode, 1);
  assert.match(unsafeRetryOverride.stderr, /Unsafe smoke limit overrides/);
  assert.equal(unsafeRetryOverride.receipt, null);
  assert.equal(unsafeRetryOverride.fakeFetch.length, 0);
});

test("offline smoke rejects a wrong endpoint before submission and never repeats an empty response", async () => {
  const wrongHost = await runSmokeChild({ name: "wrong-endpoint-preflight",
    env: { PI_SWARM_NIM_SMOKE_TEST_BASE_URL: "https://wrong.invalid/v1" } });
  assert.equal(wrongHost.exitCode, 1);
  assert.equal(wrongHost.receipt.status, "FAIL");
  assert.equal(wrongHost.receipt.promptSubmitted, false);
  assert.equal(wrongHost.receipt.nativeDispatches, 0);
  assert.equal(wrongHost.receipt.ownerLeaseReleased, true);
  assert.equal(wrongHost.fakeFetch.length, 0);

  const wrongScheme = await runSmokeChild({ name: "wrong-scheme-preflight",
    env: { PI_SWARM_NIM_SMOKE_TEST_BASE_URL: "http://integrate.api.nvidia.com/v1" } });
  assert.equal(wrongScheme.receipt.promptSubmitted, false);
  assert.equal(wrongScheme.receipt.nativeDispatches, 0);
  assert.equal(wrongScheme.fakeFetch.length, 0);

  const empty = await runSmokeChild({ name: "single-empty-response",
    env: { PI_SWARM_NIM_SMOKE_TEST_SCENARIO: "empty" } });
  assert.equal(empty.exitCode, 1);
  assert.equal(empty.receipt.status, "FAIL");
  assert.equal(empty.receipt.promptSubmitted, true);
  assert.equal(empty.receipt.nativeDispatches, 1);
  assert.equal(empty.receipt.toolExecutions, 0);
  assert.equal(empty.receipt.ownerLeaseReleased, true);
  assert.equal(empty.fakeFetch.length, 1, "an empty but completed response cannot trigger a second SDK submission");

  const malformed = await runSmokeChild({ name: "single-malformed-response",
    env: { PI_SWARM_NIM_SMOKE_TEST_SCENARIO: "malformed" } });
  assert.equal(malformed.exitCode, 1);
  assert.equal(malformed.receipt.status, "FAIL");
  assert.equal(malformed.receipt.nativeDispatches, 1);
  assert.equal(malformed.receipt.ownerLeaseReleased, true);
  assert.equal(malformed.fakeFetch.length, 1, "malformed output cannot cause a second physical dispatch");
});

test("two installed-SDK child processes share one production broker, stream permit, and root attempt budget", async () => {
  const result = await withSharedSmokeBroker("two-child-shared-budget", 2, async ({ env }) => {
    const [first, second] = await Promise.all([
      runSmokeChild({ name: "child-a", env }),
      runSmokeChild({ name: "child-b", env }),
    ]);
    const third = await runSmokeChild({ name: "child-over-budget", env });
    return { children: [first, second, third].map(child => ({ exitCode: child.exitCode,
      receipt: child.receipt, fakeFetch: child.fakeFetch })) };
  }, { settings: { minSpacingMs: 100, windowMs: 5_000 }, env: { PI_SWARM_NIM_SMOKE_TEST_STREAM_DELAY_MS: "250" } });
  assert.equal(result.ownerLeaseReleased, true);
  const [first, second, third] = result.data.children;
  for (const child of [first, second]) {
    assert.equal(child.exitCode, 0);
    assert.equal(child.receipt.status, "PASS");
    assert.equal(child.receipt.nativeDispatches, 1);
    assert.equal(child.receipt.toolExecutions, 0);
    assert.equal(child.receipt.providerRetriesDisabled, true);
    assert.equal(child.receipt.transport.inflight, 0);
    assert.equal(child.receipt.transport.activeReservations, 0);
    assert.equal(child.fakeFetch.length, 1);
  }
  const invokes = [first, second].map(child => child.receipt.events.find(event => event.type === "nim_http_fetch_invoked"));
  assert.ok(invokes.every(event => event && event.inflight === 1));
  assert.deepEqual(invokes.map(event => event.requestsInWindow).sort(), [1, 2]);
  const startTimes = invokes.map(event => event.invokedAtMonotonicMs).sort((a, b) => a - b);
  assert.ok(startTimes[1] - startTimes[0] >= 100, "the shared controller enforces the scaled dispatch spacing");
  assert.equal(result.reconciliation.snapshot.inflight, 0);
  assert.equal(result.reconciliation.reservations.length, 0);
  assert.equal(result.reconciliation.attempts.length, 2);
  assert.equal(third.exitCode, 1);
  assert.equal(third.receipt.nativeDispatches, 0);
  assert.equal(third.fakeFetch.length, 0, "a second child cannot exceed the inherited root attempt budget");
});

test("an installed-SDK 429 Retry-After cooldown gates another child without stacked SDK retries", async () => {
  const result = await withSharedSmokeBroker("shared-retry-after-cooldown", 2, async ({ env, directory }) => {
    let nextPromise;
    const limitedDirectory = path.join(directory, "rate-limited-child");
    const limitedPromise = runSmokeChild({ name: "rate-limited-child", directory: limitedDirectory, env: {
      ...env, PI_SWARM_NIM_SMOKE_TEST_SCENARIO: "rate-limit", PI_SWARM_NIM_SMOKE_TEST_RETRY_AFTER: "3.0",
      PI_SWARM_NIM_SMOKE_TEST_429_DELAY_MS: "250" },
    onDispatch: async (_dispatch, { outputPath }) => {
      const deadline = Date.now() + 5_000;
      let cooldownStarted = false;
      while (Date.now() < deadline && !cooldownStarted) {
        try {
          const receipt = JSON.parse(await readFile(outputPath, "utf8"));
          cooldownStarted = receipt.events?.some(event => event.type === "nim_http_response"
            && event.status === 429 && Number.isFinite(event.blockedUntilMs));
        } catch (error) {
          if (error?.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
        }
        if (!cooldownStarted) await new Promise(resolve => setTimeout(resolve, 5));
      }
      assert.equal(cooldownStarted, true, "the first child must record shared 429 cooldown before the next request starts");
      nextPromise = runSmokeChild({ name: "after-cooldown-child", env });
    } });
    const limited = await limitedPromise;
    const next = await nextPromise;
    return { limited: { exitCode: limited.exitCode, receipt: limited.receipt, fakeFetch: limited.fakeFetch },
      next: { exitCode: next.exitCode, receipt: next.receipt, fakeFetch: next.fakeFetch } };
  }, { settings: { minSpacingMs: 0, windowMs: 5_000 } });
  assert.equal(result.ownerLeaseReleased, true);
  const { limited, next } = result.data;
  assert.equal(limited.receipt.nativeDispatches, 1);
  assert.equal(limited.receipt.providerRetriesDisabled, true);
  assert.equal(limited.receipt.limiter.max429Retries, 0);
  assert.equal(limited.fakeFetch.length, 1, "the 429 receives no Pi SDK retry");
  assert.equal(next.exitCode, 0);
  assert.equal(next.receipt.status, "PASS");
  assert.equal(next.receipt.nativeDispatches, 1);
  assert.equal(next.fakeFetch.length, 1);
  assert.ok(next.receipt.events.some(event => event.type === "nim_http_queued" && event.reason === "cooldown"));
  const [firstDispatch, secondDispatch] = [limited, next].map(child => child.fakeFetch[0].atMonotonicMs);
  assert.ok(secondDispatch - firstDispatch >= 2_700, "Retry-After seconds are observed by the shared broker");
  assert.equal(result.reconciliation.attempts.length, 2);
  assert.ok(result.reconciliation.attempts.every(attempt => !attempt.retryOfHttpAttemptId));
});

test("an SDK request deadline cancels its active fake stream and records the terminal request state", async () => {
  const result = await withSharedSmokeBroker("deadline-active-stream", 1, async ({ env }) => {
    const child = await runSmokeChild({ name: "deadline-child", env: {
      // Allow asynchronous SDK/broker admission before exercising an active-stream deadline.
      ...env, PI_SWARM_NIM_SMOKE_TEST_STREAM_DELAY_MS: "5000",
      PI_SWARM_NIM_SMOKE_TEST_SESSION_DEADLINE_MS: "1000" } });
    return { exitCode: child.exitCode, receipt: child.receipt, fakeFetch: child.fakeFetch };
  }, { settings: { minSpacingMs: 0, windowMs: 5_000 } });
  const child = result.data;
  assert.equal(child.receipt.promptSubmitted, true);
  assert.ok(child.fakeFetch.length <= 1);
  assert.equal(child.receipt.providerRetriesDisabled, true);
  assert.ok(["FAIL", "UNKNOWN"].includes(child.receipt.status));
  assert.equal(child.receipt.nativeDispatches, 1);
  assert.equal(child.receipt.errorCode, "NIM_SMOKE_DEADLINE");
  assert.equal(child.receipt.requestState, "SETTLED");
  assert.equal(child.receipt.ownerLeaseReleased, "inherited-owner");
  assert.equal(result.reconciliation.snapshot.inflight, 0);
  assert.equal(result.reconciliation.reservations.length, 0);
  assert.equal(result.ownerLeaseReleased, true, "the canceled stream is terminal before the owner lease is released");
});

test("transport failures and redirects remain uncertain after one physical dispatch", async () => {
  for (const scenario of ["transport-failure", "redirect"]) {
    const result = await withSharedSmokeBroker(`${scenario}-unknown`, 1, async ({ env }) => {
      const child = await runSmokeChild({ name: `${scenario}-child`, env: {
        ...env, PI_SWARM_NIM_SMOKE_TEST_SCENARIO: scenario } });
      return { exitCode: child.exitCode, receipt: child.receipt, fakeFetch: child.fakeFetch };
    });
    const child = result.data;
    assert.equal(child.exitCode, 1);
    assert.equal(child.receipt.nativeDispatches, 1);
    assert.equal(child.fakeFetch.length, 1);
    assert.equal(child.receipt.status, "UNKNOWN");
    assert.equal(child.receipt.requestState, "OUTCOME_UNKNOWN");
    assert.ok(child.receipt.transport.uncertainAttempts >= 1);
    assert.equal(result.ownerLeaseReleased, false, "uncertain submissions keep the shared owner lease for review");
    const transportError = child.receipt.events.find(event => event.type === "nim_http_transport_error");
    assert.ok(transportError);
    assert.equal(transportError.errorType, "FetchError");
    assert.equal(transportError.errorCode, scenario === "transport-failure" ? "ECONNRESET" : null);
    assert.ok(!JSON.stringify(child.receipt).includes("offline fixture transport failure"));
    if (scenario === "redirect") assert.equal(child.fakeFetch[0].redirect, "error");
  }
});

test("an unavailable inherited broker fails before the Pi SDK can dispatch", async () => {
  const result = await withSharedSmokeBroker("missing-broker", 1, async ({ env, directory }) => {
    const child = await runSmokeChild({ name: "missing-broker-child", env: {
      ...env, PI_SWARM_NIM_LIMITER_SOCKET: path.join(directory, "missing.sock") } });
    return { exitCode: child.exitCode, stderr: child.stderr, receipt: child.receipt, fakeFetch: child.fakeFetch };
  });
  assert.equal(result.ownerLeaseReleased, true);
  assert.equal(result.data.exitCode, 1);
  assert.match(result.data.receipt.errorCode, /NIM_SMOKE_FAILED/);
  assert.equal(result.data.receipt.promptSubmitted, false);
  assert.equal(result.data.receipt.nativeDispatches, 0);
  assert.equal(result.data.fakeFetch.length, 0);
  assert.equal(result.reconciliation.attempts.length, 0);
});

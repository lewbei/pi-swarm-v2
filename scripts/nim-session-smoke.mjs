#!/usr/bin/env node

import { appendFile, chmod, lstat, mkdtemp, open, readFile, readdir, readlink, realpath, rm, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { acquireNimRunLock, disablePiSdkRetries, installNimHttpLimiter, isNimModel,
  readNimLimiterSettings, readNimRunBudgetSettings, verifyNimRunLockJoin } from "../pi_swarm.mjs";

const LIVE_OPT_IN = "I_AUTHORIZE_ONE_NIM_REQUEST";
const LIVE_OPT_IN_ENV = "PI_SWARM_ALLOW_LIVE_NIM_SMOKE";
const PROVIDER = "nvidia-diffusiongemma";
const MODEL = "google/diffusiongemma-26b-a4b-it";
const API = "openai-completions";
const BASE_URL = "https://integrate.api.nvidia.com/v1";
const HOST = "integrate.api.nvidia.com";
const PROMPT = "Return exactly PI_SWARM_NIM_SMOKE_OK.";
const EXPECTED_REPLY = "PI_SWARM_NIM_SMOKE_OK";
const RUN_ATTEMPTS = 1;
const RUN_DEADLINE_MS = 120_000;
const CLEANUP_GRACE_MS = 2_000;

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function sdkDistributionIdentity(root) {
  const rows = [];
  async function visit(directory, relative) {
    const info = await lstat(directory);
    const mode = (info.mode & 0o777).toString(8).padStart(4, "0");
    if (info.isSymbolicLink()) {
      const target = await readlink(directory);
      rows.push([relative || ".", "symlink", mode, Buffer.byteLength(target), sha256(Buffer.from(target))]);
      return;
    }
    if (info.isDirectory()) {
      rows.push([relative || ".", "directory", mode, 0, null]);
      for (const name of (await readdir(directory)).sort()) {
        await visit(path.join(directory, name), relative ? `${relative}/${name}` : name);
      }
      return;
    }
    if (!info.isFile()) throw new Error("Installed SDK distribution has an unsupported filesystem entry");
    const bytes = await readFile(directory);
    rows.push([relative, "file", mode, bytes.length, sha256(bytes)]);
  }
  await visit(root, "");
  const digest = createHash("sha256");
  for (const row of rows) digest.update(JSON.stringify(row) + "\n");
  return { sha256: digest.digest("hex"), fileCount: rows.filter(row => row[1] === "file").length,
    directoryCount: rows.filter(row => row[1] === "directory").length };
}

async function offlineGuardIdentity(mode) {
  if (mode !== "offline-test") return { mode: "ambient-live-egress-policy", path: null, sha256: null };
  const configuredPath = process.env.PI_SWARM_NIM_SMOKE_GUARD;
  if (!configuredPath) throw new Error("Offline smoke requires PI_SWARM_NIM_SMOKE_GUARD and the saved deny-network preload");
  const configuredGuardPath = configuredPath.startsWith("file:")
    ? fileURLToPath(configuredPath) : path.resolve(configuredPath);
  const guardPath = await realpath(configuredGuardPath);
  const normalizedOptions = (process.env.NODE_OPTIONS || "").replaceAll("\\ ", " ");
  if (!normalizedOptions.includes(guardPath)) throw new Error("Offline smoke guard path is not present in NODE_OPTIONS");
  return { mode: "offline-network-deny-preload", path: guardPath, sha256: sha256(await readFile(guardPath)) };
}

function setErrorCode(error, code) {
  error.code = code;
  return error;
}

function checkNodeVersion() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 19)) {
    throw new Error("The NIM smoke requires Node.js 22.19.0 or newer");
  }
}

function liveSettings(env) {
  // Parse existing settings first so malformed values and unsupported strict
  // token/spend ceilings fail closed, then impose this driver's small limits.
  const configuredBudget = readNimRunBudgetSettings(env);
  const configuredLimiter = readNimLimiterSettings(env);
  const unsafe = [];
  if (env.PI_SWARM_NIM_MAX_RUN_ATTEMPTS !== undefined && configuredBudget.maxHttpAttempts > RUN_ATTEMPTS) unsafe.push("PI_SWARM_NIM_MAX_RUN_ATTEMPTS");
  if (env.PI_SWARM_MAX_RUN_ELAPSED_MS !== undefined && configuredBudget.maxElapsedMs > RUN_DEADLINE_MS) unsafe.push("PI_SWARM_MAX_RUN_ELAPSED_MS");
  if (env.PI_SWARM_NIM_MAX_429_RETRIES !== undefined && configuredLimiter.max429Retries > 0) unsafe.push("PI_SWARM_NIM_MAX_429_RETRIES");
  if (env.PI_SWARM_NIM_REQUESTS_PER_MINUTE !== undefined && configuredLimiter.requestsPerMinute > 10) unsafe.push("PI_SWARM_NIM_REQUESTS_PER_MINUTE");
  if (env.PI_SWARM_NIM_MAX_INFLIGHT !== undefined && configuredLimiter.maxInflight > 1) unsafe.push("PI_SWARM_NIM_MAX_INFLIGHT");
  if (env.PI_SWARM_NIM_MIN_SPACING_MS !== undefined && configuredLimiter.minSpacingMs < 6_000) unsafe.push("PI_SWARM_NIM_MIN_SPACING_MS");
  if (unsafe.length) throw new Error("Unsafe smoke limit overrides are not allowed: " + unsafe.join(", "));
  return {
    budget: Object.freeze({ ...configuredBudget,
      maxHttpAttempts: Math.min(RUN_ATTEMPTS, configuredBudget.maxHttpAttempts),
      maxElapsedMs: Math.min(RUN_DEADLINE_MS, configuredBudget.maxElapsedMs),
      source: "single-request-smoke", tokenCeiling: null, outputTokenCeiling: null,
      spendCeilingUsd: null, unavailableCeilings: ["input_tokens", "output_tokens", "total_tokens", "spend_usd"] }),
    settings: Object.freeze({ ...configuredLimiter,
      requestsPerMinute: Math.min(10, configuredLimiter.requestsPerMinute),
      maxInflight: 1, max429Retries: 0,
      minSpacingMs: Math.max(6_000, configuredLimiter.minSpacingMs),
      windowMs: 60_000 }),
  };
}

function fixtureFetch(receiptPath = process.env.PI_SWARM_NIM_SMOKE_TEST_RECEIPT, scenario = "success") {
  return async (input, init = {}) => {
    const value = input instanceof Request ? input.url : String(input);
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname.toLowerCase() !== HOST) {
      throw setErrorCode(new Error("Offline smoke transport rejected a non-NIM request"), "OFFLINE_ROUTE_REJECTED");
    }
    if (receiptPath) await appendFile(receiptPath, JSON.stringify({ type: "fake_dispatch", pid: process.pid,
      hostname: url.hostname, method: init.method || (input instanceof Request ? input.method : "GET"),
      redirect: init.redirect || null, atMonotonicMs: Number(process.hrtime.bigint()) / 1_000_000 }) + "\n", { mode: 0o600 });
    if (scenario === "transport-failure") {
      const cause = Object.assign(new Error("offline fixture transport failure cause"), { code: "ECONNRESET" });
      throw new TypeError("offline fixture transport failure", { cause });
    }
    if (scenario === "redirect") {
      if (init.redirect !== "error") throw new Error("Production controller did not reject redirects");
      throw new TypeError("offline fixture rejected a redirect under redirect:error");
    }
    if (scenario === "rate-limit") {
      const delayMs = Number(process.env.PI_SWARM_NIM_SMOKE_TEST_429_DELAY_MS || 0);
      if (delayMs > 0) await sleep(delayMs);
      return new Response(JSON.stringify({ title: "Too Many Requests" }), { status: 429,
        headers: { "content-type": "application/json", "retry-after": process.env.PI_SWARM_NIM_SMOKE_TEST_RETRY_AFTER || "0.1" } });
    }
    if (scenario === "malformed") return new Response("data: {not-json}\n\ndata: [DONE]\n\n", { status: 200,
      headers: { "content-type": "text/event-stream" } });
    const frames = [
      { id: "offline-smoke", choices: [{ index: 0, delta: { content: scenario === "empty" ? "" : EXPECTED_REPLY }, finish_reason: null }] },
      { id: "offline-smoke", choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        usage: { prompt_tokens: 6, completion_tokens: 1, total_tokens: 7 } },
    ].map(frame => "data: " + JSON.stringify(frame) + "\n\n").join("") + "data: [DONE]\n\n";
    const bytes = new TextEncoder().encode(frames);
    let streamTimer;
    let streamAbort;
    const body = new ReadableStream({
      start(controller) {
        // Hold the production limiter permit through a real asynchronous stream.
        const delayMs = Number(process.env.PI_SWARM_NIM_SMOKE_TEST_STREAM_DELAY_MS || 125);
        streamAbort = () => {
          clearTimeout(streamTimer);
          try { controller.error(new DOMException("Offline fixture stream cancelled", "AbortError")); } catch { /* Stream already settled. */ }
        };
        init.signal?.addEventListener("abort", streamAbort, { once: true });
        streamTimer = setTimeout(() => {
          init.signal?.removeEventListener("abort", streamAbort);
          controller.enqueue(bytes);
          controller.close();
        }, delayMs);
      },
      cancel() {
        clearTimeout(streamTimer);
        init.signal?.removeEventListener("abort", streamAbort);
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  };
}

async function findSdkEntry() {
  const override = process.env.PI_SWARM_REAL_SDK_MODULE || process.env.PI_SWARM_SDK_MODULE;
  if (override) {
    const candidate = await realpath(path.resolve(override));
    if (!(await lstat(candidate)).isFile()) throw new Error("Configured Pi SDK entry is not a file");
    return candidate;
  }
  try {
    const resolved = await realpath(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent")));
    if ((await lstat(resolved)).isFile()) return resolved;
  } catch {
    // Fall back to searching PATH when local node_modules is absent.
  }
  for (const directory of (process.env.PATH || "").split(path.delimiter)) {
    if (!directory) continue;
    let executable;
    try { executable = await realpath(path.join(directory, "pi")); }
    catch (error) { if (error?.code === "ENOENT" || error?.code === "ENOTDIR") continue; throw error; }
    let candidate = path.dirname(executable);
    for (;;) {
      try {
        const manifest = JSON.parse(await readFile(path.join(candidate, "package.json"), "utf8"));
        if (manifest.name === "@earendil-works/pi-coding-agent") {
          return path.resolve(candidate, manifest.exports?.["."]?.import || manifest.main || "dist/index.js");
        }
      } catch (error) { if (error?.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error; }
      const parent = path.dirname(candidate);
      if (parent === candidate) break;
      candidate = parent;
    }
  }
  throw new Error("Cannot locate the installed Pi SDK; set PI_SWARM_REAL_SDK_MODULE to its verified entry file");
}

async function makeAgentDir(apiKey, baseUrl = BASE_URL) {
  const agentDir = await mkdtemp(path.join(tmpdir(), "pi-swarm-nim-smoke-agent-"));
  await chmod(agentDir, 0o700);
  const models = { providers: { [PROVIDER]: { baseUrl, api: API, apiKey,
    models: [{ id: MODEL, name: "DiffusionGemma 26B A4B IT", reasoning: true,
      input: ["text"], contextWindow: 262_144, maxTokens: 32_768 }] } } };
  await writeFile(path.join(agentDir, "models.json"), JSON.stringify(models), { mode: 0o600, flag: "wx" });
  return agentDir;
}

function assistantText(message) {
  return (Array.isArray(message?.content) ? message.content : [])
    .filter(part => part?.type === "text" && typeof part.text === "string")
    .map(part => part.text).join("");
}

function validateModel(model) {
  if (!isNimModel(model) || model.provider !== PROVIDER || model.id !== MODEL || model.api !== API) {
    throw new Error("The smoke only supports the configured NVIDIA DiffusionGemma NIM model");
  }
  const url = new URL(model.baseUrl || model.baseURL || "");
  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== HOST) {
    throw new Error("The resolved smoke model is not configured for the supported NVIDIA NIM host");
  }
}

function safeErrorCode(error) {
  return /^[A-Z0-9_]{2,40}$/.test(error?.code || "") ? error.code
    : error?.name === "AbortError" ? "ABORT_ERR" : "NIM_SMOKE_FAILED";
}

async function createReceiptHandle(outputPath, receipt) {
  const target = path.resolve(outputPath);
  const parent = path.dirname(target);
  const parentInfo = await lstat(parent);
  if (!parentInfo.isDirectory() || parentInfo.isSymbolicLink()) throw new Error("Smoke receipt parent must be a real directory");
  const handle = await open(target, "wx", 0o600);
  const update = async value => {
    const bytes = Buffer.from(JSON.stringify(value, null, 2) + "\n");
    await handle.truncate(0);
    let offset = 0;
    while (offset < bytes.length) {
      const result = await handle.write(bytes, offset, bytes.length - offset, offset);
      if (result.bytesWritten < 1) throw new Error("Smoke receipt write made no progress");
      offset += result.bytesWritten;
    }
    await handle.sync();
  };
  try { await update(receipt); }
  catch (error) { await handle.close(); throw error; }
  return { path: target, update, close: () => handle.close() };
}

async function createTransitionJournal(outputPath) {
  const target = path.resolve(outputPath) + ".events.jsonl";
  const handle = await open(target, "wx", 0o600);
  let offset = 0;
  return { path: target, async append(event) {
    const bytes = Buffer.from(JSON.stringify(event) + "\n");
    let written = 0;
    while (written < bytes.length) {
      const result = await handle.write(bytes, written, bytes.length - written, offset + written);
      if (result.bytesWritten < 1) throw new Error("Smoke transition journal write made no progress");
      written += result.bytesWritten;
    }
    offset += written;
    await handle.sync();
  }, close: () => handle.close() };
}

export async function runNimSessionSmoke({ mode, outputPath }) {
  if (!new Set(["live", "offline-test"]).has(mode)) throw new Error("Unknown NIM smoke mode");
  if (mode === "live" && process.env[LIVE_OPT_IN_ENV] !== LIVE_OPT_IN) {
    throw new Error(`Live smoke is disabled; set ${LIVE_OPT_IN_ENV}=${LIVE_OPT_IN} and invoke --live-one-request`);
  }
  checkNodeVersion();
  const inheritedRunContext = ["PI_SWARM_RUN_OWNER_TOKEN", "PI_SWARM_RUN_LOCK_PATH", "PI_SWARM_NIM_LIMITER_SOCKET",
    "PI_SWARM_PARENT_RUN_ID", "PI_SWARM_RUN_STARTED_MONOTONIC_MS"];
  if (mode === "live" && inheritedRunContext.some(key => Object.hasOwn(process.env, key))) {
    throw new Error("Live smoke must start as a standalone run, not join an inherited NIM run");
  }
  if (mode === "live" && (!process.env.NVIDIA_API_KEY || !process.env.NVIDIA_API_KEY.trim())) {
    throw new Error("Live smoke requires NVIDIA_API_KEY through the approved secret environment");
  }
  if (mode === "live" && Object.keys(process.env).some(key => key.startsWith("PI_SWARM_NIM_SMOKE_TEST_"))) {
    throw new Error("Offline smoke test controls cannot be used in live mode");
  }

  const ambientFetch = globalThis.fetch;
  const startedAt = new Date().toISOString();
  const startedAtMonotonicMs = Number(process.hrtime.bigint()) / 1_000_000;
  const runId = process.env.PI_SWARM_PARENT_RUN_ID || randomUUID();
  const inheritedStartedAt = process.env.PI_SWARM_RUN_STARTED_MONOTONIC_MS;
  const brokerStartedAtMonotonicMs = inheritedStartedAt === undefined ? startedAtMonotonicMs : Number(inheritedStartedAt);
  if (!Number.isFinite(brokerStartedAtMonotonicMs) || brokerStartedAtMonotonicMs < 0) {
    throw new Error("Inherited NIM broker start time is invalid");
  }
  let budget;
  let settings;
  if (mode === "offline-test" && process.env.PI_SWARM_NIM_LIMITER_SOCKET) {
    budget = readNimRunBudgetSettings(process.env);
    settings = readNimLimiterSettings(process.env);
    if (settings.max429Retries !== 0 || settings.maxInflight !== 1) {
      throw new Error("Inherited offline smoke broker must disable retries and allow one active stream");
    }
  } else {
    const configured = liveSettings(process.env);
    budget = configured.budget;
    settings = configured.settings;
  }
  if (mode === "offline-test" && process.env.PI_SWARM_NIM_SMOKE_TEST_WINDOW_MS !== undefined) {
    const testWindowMs = Number(process.env.PI_SWARM_NIM_SMOKE_TEST_WINDOW_MS);
    if (!Number.isSafeInteger(testWindowMs) || testWindowMs < 1 || testWindowMs > 60_000) {
      throw new Error("Offline smoke test window must be an integer from 1 through 60000 ms");
    }
    settings = Object.freeze({ ...settings, windowMs: testWindowMs });
  }
  const scenario = mode === "offline-test" ? process.env.PI_SWARM_NIM_SMOKE_TEST_SCENARIO || "success" : null;
  const offlinePromptDeadline = mode === "offline-test" && process.env.PI_SWARM_NIM_SMOKE_TEST_SESSION_DEADLINE_MS !== undefined
    ? Number(process.env.PI_SWARM_NIM_SMOKE_TEST_SESSION_DEADLINE_MS) : budget.maxElapsedMs;
  if (!Number.isSafeInteger(offlinePromptDeadline) || offlinePromptDeadline < 1 || offlinePromptDeadline > budget.maxElapsedMs) {
    throw new Error("Offline smoke session deadline must fit inside the inherited run budget");
  }
  if (mode === "offline-test") {
    if (!["success", "empty", "malformed", "rate-limit", "transport-failure", "redirect"].includes(scenario)) {
      throw new Error("Unknown offline smoke fixture scenario");
    }
    globalThis.fetch = fixtureFetch(undefined, scenario);
  }
  const sourceBytes = await readFile(new URL(import.meta.url));
  const limiterBytes = await readFile(new URL("../pi_swarm.mjs", import.meta.url));
  const sdkEntry = await findSdkEntry();
  const sdkPackagePath = path.resolve(path.dirname(sdkEntry), "../package.json");
  const sdkPackageBytes = await readFile(sdkPackagePath);
  const sdkPackage = JSON.parse(sdkPackageBytes.toString("utf8"));
  const sdkDistribution = await sdkDistributionIdentity(path.dirname(sdkPackagePath));
  const guard = await offlineGuardIdentity(mode);
  const testBaseUrl = mode === "offline-test" ? process.env.PI_SWARM_NIM_SMOKE_TEST_BASE_URL || BASE_URL : BASE_URL;
  const sanitizedModelSettings = { provider: PROVIDER, id: MODEL, api: API, baseUrl: testBaseUrl,
    reasoning: true, input: ["text"], contextWindow: 262_144, maxTokens: 32_768 };
  const sanitizedModelSettingsSha256 = sha256(Buffer.from(JSON.stringify(sanitizedModelSettings)));
  const limiterSettingsSha256 = sha256(Buffer.from(JSON.stringify({ settings, budget })));
  if (mode === "live" && sdkPackage.version !== "1.0.4") {
    throw new Error("Live smoke requires the source-verified Pi SDK version 1.0.4");
  }
  let lockLease = null;
  let joinedLock = null;
  let installation = null;
  let agentDir = null;
  let session = null;
  let promptPromise = null;
  let promptSettled = false;
  let unresolvedPrompt = false;
  let timedOut = false;
  let promptSubmitted = false;
  let invocationId = randomUUID();
  let dispatches = 0;
  let providerRetriesDisabled = false;
  let toolExecutions = 0;
  let assistantResponse = "";
  let assistantMessageEnds = 0;
  let agentEnds = 0;
  const eventReceipts = [];
  const usageRows = [];
  let unsubscribe = () => {};
  let receiptHandle = null;
  let transitionJournal = null;
  let transitionJournalFailed = false;
  let releaseOwnerAfterReceipt = false;
  const requestTransitions = [];
  const envBefore = Object.fromEntries(["PI_OFFLINE", "PI_PROVIDER", "PI_MODEL", "PI_CODING_AGENT_DIR",
    "PI_SWARM_NIM_LIMITER_SOCKET"].map(key => [key, process.env[key]]));
  const controller = new AbortController();
  const requestContext = { runId, sdkInvocationId: invocationId, label: "single-session NIM smoke",
    provider: PROVIDER, model: MODEL, api: API, signal: controller.signal };
  const receipt = { schemaVersion: 1, status: "FAIL", mode: mode === "live" ? "live-explicit-opt-in" : "offline-fake-transport",
    runId, invocationId, startedAt, finishedAt: null, promptSha256: sha256(PROMPT), promptBytes: Buffer.byteLength(PROMPT),
    model: { provider: PROVIDER, id: MODEL, api: API, host: new URL(testBaseUrl).hostname },
    modelSettingsSha256: sanitizedModelSettingsSha256,
    node: process.version, sdk: { version: sdkPackage.version, entrySha256: sha256(await readFile(sdkEntry)),
      packageManifestSha256: sha256(sdkPackageBytes), distributionSha256: sdkDistribution.sha256,
      fileCount: sdkDistribution.fileCount, directoryCount: sdkDistribution.directoryCount },
    source: { driverSha256: sha256(sourceBytes), limiterSha256: sha256(limiterBytes),
      limiterSettingsSha256, guard },
    limiter: { requestsPerMinute: settings.requestsPerMinute, maxInflight: settings.maxInflight,
      max429Retries: settings.max429Retries, minSpacingMs: settings.minSpacingMs,
      maxHttpAttempts: budget.maxHttpAttempts, maxElapsedMs: budget.maxElapsedMs,
      sessionAbortMs: offlinePromptDeadline,
      tokenCeiling: null, spendCeilingUsd: null, unsupportedCeilings: ["input_tokens", "output_tokens", "total_tokens", "spend_usd"] },
    fixtureScenario: mode === "offline-test" ? scenario : null,
    requestState: "PREPARED", promptSubmitted: false, nativeDispatches: null, providerRetriesDisabled: false,
    toolExecutions: null, responseMatches: false,
    usage: { status: "UNKNOWN", inputTokens: null, outputTokens: null, totalTokens: null },
    events: eventReceipts, requestTransitions, ownerLock: null, transport: null, ownerLeaseReleased: null, errorCode: null };
  let timer;
  receiptHandle = await createReceiptHandle(outputPath, receipt);
  try { transitionJournal = await createTransitionJournal(outputPath); }
  catch (error) { await receiptHandle.close(); throw error; }
  const recordRequestState = async (state, reason = null) => {
    const transition = { state, at: new Date().toISOString(), monotonicMs: Number(process.hrtime.bigint()) / 1_000_000 };
    if (reason) transition.reason = reason;
    await transitionJournal.append({ type: "REQUEST_STATE", ...transition });
    requestTransitions.push(transition);
    receipt.requestState = state;
    await receiptHandle.update(receipt);
  };
  try {
    await recordRequestState("PREPARED");
    const userSuffix = typeof process.getuid === "function" ? String(process.getuid()) : "local";
    if (process.env.PI_SWARM_RUN_OWNER_TOKEN || process.env.PI_SWARM_RUN_LOCK_PATH) {
      joinedLock = await verifyNimRunLockJoin({ lockPath: process.env.PI_SWARM_RUN_LOCK_PATH,
        ownerToken: process.env.PI_SWARM_RUN_OWNER_TOKEN });
      if (!process.env.PI_SWARM_NIM_LIMITER_SOCKET) throw new Error("Inherited smoke run has no shared NIM broker socket");
    } else {
      const defaultLockName = mode === "offline-test"
        ? `pi-swarm-nim-run-${userSuffix}-${sha256(path.resolve(outputPath)).slice(0, 12)}.owner`
        : `pi-swarm-nim-run-${userSuffix}.owner`;
      const lockPath = process.env.PI_SWARM_NIM_LOCK_PATH
        ? path.resolve(process.env.PI_SWARM_NIM_LOCK_PATH)
        : path.join(tmpdir(), defaultLockName);
      lockLease = await acquireNimRunLock({ lockPath, runId });
    }
    receipt.ownerLock = lockLease ? { scope: "local-top-level", path: lockLease.lockPath, ownerPid: lockLease.metadata.pid }
      : { scope: "inherited-owner", path: joinedLock.lockPath, ownerPid: joinedLock.ownerPid };
    await receiptHandle.update(receipt);
    const installEnv = process.env;
    installation = await installNimHttpLimiter({ env: installEnv, settings, budget, runId,
      startedAtMonotonicMs: brokerStartedAtMonotonicMs,
      onEvent: async (event, context) => {
        const acceptedEvents = new Set(["nim_http_permit_granted", "nim_http_attempt_reserved", "nim_http_fetch_dispatching",
          "nim_http_fetch_invoked", "nim_http_response", "nim_http_429_retry", "nim_http_queued",
          "nim_http_transport_error", "nim_http_attempt_terminal", "nim_http_reservation_terminal"]);
        if (acceptedEvents.has(event.type)) {
          const fields = ["httpAttemptId", "retryOfHttpAttemptId", "reservationId", "attempt", "retry", "reason", "waitMs",
            "queueWaitMs", "inflight", "maxInflight", "requestsInWindow", "maxRequestsPerMinute", "reservedAtMonotonicMs",
            "invokedAtMonotonicMs", "status", "retryAfterMs", "backoffWaitMs", "blockedUntilMs", "outcome", "terminalReason",
            "errorType", "errorCode"];
          const recorded = Object.fromEntries(fields.filter(key => Object.hasOwn(event, key)).map(key => [key, event[key]]));
          eventReceipts.push({ type: event.type, runId: event.runId || runId,
            sdkInvocationId: event.sdkInvocationId || context?.sdkInvocationId || null, ...recorded });
        }
        if (event.type === "nim_http_fetch_invoked") {
          dispatches++;
          receipt.nativeDispatches = dispatches;
          receipt.lastDispatchAt = new Date().toISOString();
          try {
            await transitionJournal.append({ type: "HTTP_DISPATCH_INVOKED", at: receipt.lastDispatchAt,
              httpAttemptId: event.httpAttemptId || null, retryOfHttpAttemptId: event.retryOfHttpAttemptId || null,
              sdkInvocationId: event.sdkInvocationId || context?.sdkInvocationId || null,
              invokedAtMonotonicMs: event.invokedAtMonotonicMs || null, attempt: event.attempt || null });
          } catch {
            transitionJournalFailed = true;
            receipt.errorCode ||= "NIM_SMOKE_JOURNAL_FAILED";
          }
        }
        if (acceptedEvents.has(event.type)) {
          try { await receiptHandle.update(receipt); }
          catch {
            transitionJournalFailed = true;
            receipt.errorCode ||= "NIM_SMOKE_JOURNAL_FAILED";
          }
        }
      } });
    if (!installation.socketAvailable) throw new Error("Shared NIM broker unavailable; smoke prompt was not submitted");

    const apiKey = mode === "live" ? process.env.NVIDIA_API_KEY : "offline-nim-smoke-fixture";
    agentDir = await makeAgentDir(apiKey, testBaseUrl);
    process.env.PI_OFFLINE = "1";
    process.env.PI_PROVIDER = PROVIDER;
    process.env.PI_MODEL = MODEL;
    process.env.PI_CODING_AGENT_DIR = agentDir;
    const sdk = await installation.limiter.runWithContext(requestContext, () => import(pathToFileURL(sdkEntry).href));
    const modelRuntime = await installation.limiter.runWithContext(requestContext, () => sdk.ModelRuntime.create({
      authPath: path.join(agentDir, "auth.json"), modelsPath: path.join(agentDir, "models.json"), refreshOnCreate: false,
    }));
    const model = modelRuntime.getModel(PROVIDER, MODEL);
    if (!model) throw new Error("Configured NIM smoke model is unavailable in the installed SDK");
    validateModel(model);
    const settingsManager = sdk.SettingsManager.create(process.cwd(), agentDir, { projectTrusted: true });
    disablePiSdkRetries(settingsManager);
    providerRetriesDisabled = true;
    receipt.providerRetriesDisabled = true;
    const resourceLoader = new sdk.DefaultResourceLoader({ cwd: process.cwd(), agentDir, settingsManager,
      noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true });
    const created = await installation.limiter.runWithContext(requestContext, () => sdk.createAgentSession({
      cwd: process.cwd(), agentDir, modelRuntime, model, noTools: "all", tools: [], resourceLoader,
      sessionManager: sdk.SessionManager.inMemory(process.cwd()), settingsManager,
    }));
    session = created.session;
    unsubscribe = session.subscribe(event => {
      if (event.type === "tool_execution_start" || event.type === "tool_execution_end") toolExecutions++;
      if (event.type === "message_end" && event.message?.role === "assistant") {
        assistantMessageEnds++;
        assistantResponse += assistantText(event.message);
        if (event.message?.usage && typeof event.message.usage === "object") usageRows.push(event.message.usage);
        if (event.message?.stopReason === "toolUse" || event.message?.content?.some(part => part?.type === "toolCall")) {
          toolExecutions++;
        }
      }
      if (event.type === "agent_end") agentEnds++;
    });
    requestContext.provider = model.provider;
    requestContext.model = model.id;
    requestContext.api = model.api;
    await recordRequestState("SUBMITTED");
    promptSubmitted = true;
    receipt.promptSubmitted = true;
    await receiptHandle.update(receipt);
    promptPromise = installation.limiter.runWithContext(requestContext, () => session.prompt(PROMPT))
      .finally(() => { promptSettled = true; });
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort(new Error("NIM smoke deadline reached"));
        try { Promise.resolve(session?.abort?.()).catch(() => {}); } catch { /* Keep the deadline outcome unknown. */ }
        reject(setErrorCode(new Error("NIM smoke deadline reached"), "NIM_SMOKE_DEADLINE"));
      }, offlinePromptDeadline);
      timer.unref?.();
    });
    await Promise.race([promptPromise, timeoutPromise]);
  } catch (error) {
    receipt.errorCode ||= safeErrorCode(error);
    if (promptSubmitted && !promptPromise) transitionJournalFailed = true;
  } finally {
    clearTimeout(timer);
    if (promptPromise && !promptSettled) {
      controller.abort(new Error("NIM smoke cleanup"));
      await Promise.race([promptPromise.catch(() => {}), sleep(CLEANUP_GRACE_MS)]);
      if (!promptSettled) unresolvedPrompt = true;
    }
    unsubscribe();
    if (session) {
      try { await Promise.race([Promise.resolve(session.dispose()), sleep(CLEANUP_GRACE_MS)]); }
      catch { /* Final broker reconciliation decides whether the lease is safe to release. */ }
    }
    if (installation) {
      try {
        const transport = await installation.limiter.reconcile();
        const attempts = Array.isArray(transport.attempts) ? transport.attempts.map(item => ({
          httpAttemptId: item.httpAttemptId || null, retryOfHttpAttemptId: item.retryOfHttpAttemptId || null,
          sdkInvocationId: item.sdkInvocationId || null, status: Number.isSafeInteger(item.status) ? item.status : null,
          outcome: typeof item.outcome === "string" ? item.outcome : null,
          submittedAtMonotonicMs: Number.isFinite(item.submittedAtMonotonicMs) ? item.submittedAtMonotonicMs : null,
          terminalAtMonotonicMs: Number.isFinite(item.terminalAtMonotonicMs) ? item.terminalAtMonotonicMs : null,
        })) : null;
        const uncertainAttempts = attempts?.filter(item => ["OUTCOME_UNKNOWN", "SUBMISSION_UNKNOWN"].includes(item.outcome)).length ?? null;
        receipt.transport = { status: transport.status, dispatches: transport.counts?.actualAcknowledgedHttpAttempts ?? null,
          possibleSubmissions: transport.counts?.possibleSubmissionHttpAttempts ?? null,
          chargedAttempts: transport.counts?.chargedHttpAttempts ?? null,
          inflight: transport.snapshot?.inflight ?? null,
          activeReservations: transport.activeReservations?.length ?? null,
          terminalReservations: transport.terminalReservations?.length ?? null, uncertainAttempts, attempts };
        const settled = transport.snapshot?.inflight === 0 && transport.activeReservations?.length === 0
          && !unresolvedPrompt && uncertainAttempts === 0 && !transitionJournalFailed;
        if (!settled && !receipt.errorCode) receipt.errorCode = "NIM_SMOKE_TRANSPORT_UNRESOLVED";
        await installation.close();
        releaseOwnerAfterReceipt = Boolean(lockLease && settled);
        if (lockLease) receipt.ownerLeaseReleased = false;
        else receipt.ownerLeaseReleased = "inherited-owner";
      } catch (error) {
        receipt.errorCode ||= safeErrorCode(error);
        if (lockLease) receipt.ownerLeaseReleased = false;
      }
    } else if (lockLease) {
      releaseOwnerAfterReceipt = !promptSubmitted;
      receipt.ownerLeaseReleased = false;
    } else if (joinedLock) receipt.ownerLeaseReleased = "inherited-owner";
    if (agentDir) await rm(agentDir, { recursive: true, force: true }).catch(() => {});
    globalThis.fetch = ambientFetch;
    for (const [key, value] of Object.entries(envBefore)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    receipt.nativeDispatches = dispatches;
    receipt.providerRetriesDisabled = providerRetriesDisabled;
    const finalRequestState = unresolvedPrompt || (receipt.transport?.uncertainAttempts || 0) > 0
      || (receipt.transport && (receipt.transport.inflight !== 0 || receipt.transport.activeReservations !== 0))
      ? "OUTCOME_UNKNOWN" : promptSubmitted && promptSettled ? "SETTLED" : promptSubmitted ? "SUBMITTED" : "PREPARED";
    if (receipt.requestState !== finalRequestState) {
      try { await recordRequestState(finalRequestState, timedOut ? "deadline_or_cancellation" : null); }
      catch (error) {
        transitionJournalFailed = true;
        receipt.errorCode ||= "NIM_SMOKE_JOURNAL_FAILED";
        receipt.requestState = "OUTCOME_UNKNOWN";
      }
    }
    receipt.toolExecutions = toolExecutions;
    receipt.responseMatches = assistantResponse === EXPECTED_REPLY && assistantMessageEnds > 0 && agentEnds > 0;
    const usage = usageRows.at(-1) || {};
    const inputTokens = Number.isSafeInteger(usage.input) ? usage.input : null;
    const outputTokens = Number.isSafeInteger(usage.output) ? usage.output : null;
    const totalTokens = Number.isSafeInteger(usage.total) ? usage.total : null;
    receipt.usage = { status: inputTokens !== null && outputTokens !== null && totalTokens !== null ? "MEASURED" : "UNKNOWN",
      inputTokens, outputTokens, totalTokens };
    receipt.finishedAt = new Date().toISOString();
    const cleanTransport = receipt.transport?.inflight === 0 && receipt.transport?.activeReservations === 0;
    const cleanOwner = receipt.ownerLeaseReleased === true || receipt.ownerLeaseReleased === "inherited-owner";
    receipt.status = promptSubmitted && !timedOut && receipt.nativeDispatches === 1 && receipt.responseMatches
      && receipt.toolExecutions === 0 && providerRetriesDisabled && cleanTransport && cleanOwner && !receipt.errorCode
      ? "PASS" : unresolvedPrompt || (promptSubmitted && !promptSettled) || receipt.ownerLeaseReleased === false
        || (receipt.transport?.uncertainAttempts || 0) > 0
        || (receipt.transport && (receipt.transport.inflight !== 0 || receipt.transport.activeReservations !== 0))
        ? "UNKNOWN" : "FAIL";
  }
  try {
    await receiptHandle.update(receipt);
    if (releaseOwnerAfterReceipt && lockLease) {
      await transitionJournal.append({ type: "OWNER_LEASE_RELEASE_INTENT", at: new Date().toISOString(),
        runId, ownerPid: lockLease.metadata.pid });
      await lockLease.release();
      receipt.ownerLeaseReleased = true;
      await transitionJournal.append({ type: "OWNER_LEASE_RELEASED", at: new Date().toISOString(),
        runId, ownerPid: lockLease.metadata.pid });
      const cleanTransport = receipt.transport?.inflight === 0 && receipt.transport?.activeReservations === 0;
      receipt.status = promptSubmitted && !timedOut && receipt.nativeDispatches === 1 && receipt.responseMatches
        && receipt.toolExecutions === 0 && providerRetriesDisabled && cleanTransport && !receipt.errorCode
        ? "PASS" : (receipt.transport?.uncertainAttempts || 0) > 0 ? "UNKNOWN" : "FAIL";
    }
    const journalBytes = await readFile(transitionJournal.path);
    receipt.transitionJournal = { path: transitionJournal.path, sha256: sha256(journalBytes),
      eventCount: journalBytes.toString("utf8").split(/\r?\n/).filter(Boolean).length };
    await receiptHandle.update(receipt);
  } catch (error) {
    receipt.errorCode ||= safeErrorCode(error);
    if (lockLease && releaseOwnerAfterReceipt && receipt.ownerLeaseReleased !== true) receipt.ownerLeaseReleased = false;
    receipt.status = receipt.ownerLeaseReleased === false ? "UNKNOWN" : "FAIL";
    try { await receiptHandle.update(receipt); } catch { /* The transition journal is the durable fallback. */ }
  } finally {
    await transitionJournal.close();
    await receiptHandle.close();
  }
  return receipt;
}

function printUsage() {
  process.stdout.write("Usage: node scripts/nim-session-smoke.mjs --live-one-request RECEIPT.json\n"
    + `Live mode requires ${LIVE_OPT_IN_ENV}=${LIVE_OPT_IN}, NVIDIA_API_KEY, and the installed SDK entry.\n`
    + "It sends one fixed prompt with no tools, one physical attempt maximum, and a 120-second deadline.\n"
    + "Token and spend ceilings are unsupported and cause a preflight failure when requested.\n"
    + "Offline regression: node scripts/nim-session-smoke.mjs --offline-test RECEIPT.json\n");
}

async function main() {
  const [modeArg, outputPath, ...extra] = process.argv.slice(2);
  if (modeArg === "--help" || modeArg === "-h") { printUsage(); return; }
  if (extra.length || !outputPath || !["--live-one-request", "--offline-test"].includes(modeArg)) {
    printUsage();
    process.exitCode = 2;
    return;
  }
  const mode = modeArg === "--live-one-request" ? "live" : "offline-test";
  const receipt = await runNimSessionSmoke({ mode, outputPath });
  process.stdout.write(`${receipt.status} ${path.resolve(outputPath)}\n`);
  if (receipt.status !== "PASS") process.exitCode = 1;
}

const entryPath = process.argv[1] ? await realpath(process.argv[1]).catch(() => null) : null;
if (entryPath && pathToFileURL(entryPath).href === import.meta.url) main().catch(error => {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + "\n");
  process.exitCode = 1;
});

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setImmediate as nextTurn } from "node:timers/promises";
import { test } from "node:test";
import {
  acquireNimRunLock,
  createNimHttpLimiter,
  createNimHttpLimiterBroker,
  parseProcStatIdentity,
  parseRetryAfter,
  readNimLimiterSettings,
  readNimRunBudgetSettings,
  validateInheritedNimBrokerSnapshot,
} from "../nim-http-limiter.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const CLOCK_WALL_MS = 1_800_000_000_000;

function limiterSettings(overrides = {}) {
  return {
    ...readNimLimiterSettings({
      PI_SWARM_NIM_REQUESTS_PER_MINUTE: "10",
      PI_SWARM_NIM_MAX_INFLIGHT: "1",
      PI_SWARM_NIM_MAX_429_RETRIES: "0",
      PI_SWARM_NIM_BACKOFF_BASE_MS: "0",
      PI_SWARM_NIM_BACKOFF_MAX_MS: "0",
      PI_SWARM_NIM_POLL_INTERVAL_MS: "1",
      PI_SWARM_NIM_MIN_SPACING_MS: "0",
    }),
    ...overrides,
  };
}

function makeBroker({ settings = limiterSettings(), budget = {}, now = { value: 0 }, runId = "run-offline" } = {}) {
  return createNimHttpLimiterBroker({
    settings,
    budget: { maxHttpAttempts: 200, maxElapsedMs: 60_000, ...budget },
    runId,
    startedAtMonotonicMs: 0,
    nowMonotonicMs: () => now.value,
    wallNowMs: () => CLOCK_WALL_MS,
    random: () => 0,
  });
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

async function waitFor(predicate, description) {
  for (let turn = 0; turn < 500; turn++) {
    if (predicate()) return;
    await nextTurn();
  }
  assert.fail("Timed out waiting for " + description);
}

async function waitForLockOwnerRecord({ child, lockPath, expectedRunId, diagnostics }) {
  const deadline = process.hrtime.bigint() + 5_000_000_000n;
  let lastRecord = "<lock record not present>";
  while (process.hrtime.bigint() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      assert.fail("Lock owner exited before publishing its record: " + diagnostics() + "\n" + lastRecord);
    }
    try {
      const record = JSON.parse(await readFile(lockPath, "utf8"));
      lastRecord = JSON.stringify(record);
      if (record.pid === child.pid && record.runId === expectedRunId) {
        assert.equal(child.exitCode, null, "lock owner remains live after its record appears");
        assert.equal(child.signalCode, null, "lock owner has not received a signal");
        assert.equal(typeof record.ownerToken, "string");
        assert.ok(record.ownerToken.length > 0);
        assert.equal(typeof record.hostname, "string");
        assert.ok(record.hostname.length > 0);
        assert.equal(typeof record.bootId, "string");
        assert.ok(record.bootId.length > 0);
        assert.ok(record.processStartTime !== undefined && record.processStartTime !== null);
        return record;
      }
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  assert.fail("Timed out after 5 seconds waiting for matching lock owner metadata: " + diagnostics() + "\n" + lastRecord);
}

function pendingBody() {
  return new ReadableStream({ start() {}, cancel() {} });
}

test("Retry-After accepts seconds and HTTP dates while rejecting date-like invalid values", () => {
  assert.equal(parseRetryAfter("1.25", CLOCK_WALL_MS), 1_250);
  assert.equal(parseRetryAfter(new Date(CLOCK_WALL_MS + 5_000).toUTCString(), CLOCK_WALL_MS), 5_000);
  assert.equal(parseRetryAfter(new Date(CLOCK_WALL_MS - 5_000).toUTCString(), CLOCK_WALL_MS), 0);
  assert.equal(parseRetryAfter("-1", CLOCK_WALL_MS), null);
  assert.equal(parseRetryAfter("1/2/2026", CLOCK_WALL_MS), null);
});

test("rolling-window capacity allows a burst while minimum spacing independently paces attempts", async () => {
  const parsedDefault = readNimLimiterSettings({});
  assert.equal(parsedDefault.requestsPerMinute, 10);
  assert.equal(parsedDefault.windowMs, 60_000);
  assert.equal(parsedDefault.minSpacingMs, 6_000);

  const now = { value: 0 };
  const pacedSettings = limiterSettings({ requestsPerMinute: 3, minSpacingMs: 100 });
  const pacedBroker = makeBroker({ settings: pacedSettings, now });
  const pacedTimes = [];
  const paced = createNimHttpLimiter({
    broker: pacedBroker,
    settings: pacedSettings,
    nowMonotonicMs: () => now.value,
    sleep: async ms => { now.value += ms; },
    fetchImpl: async () => { pacedTimes.push(now.value); return new Response("offline"); },
  });
  for (let index = 0; index < 3; index++) await (await paced.fetch(URL)).text();
  assert.deepEqual(pacedTimes, [0, 100, 200]);

  const delayedNow = { value: 0 };
  const delayedSettings = limiterSettings({ requestsPerMinute: 3, maxInflight: 1, minSpacingMs: 100 });
  const delayedBroker = makeBroker({ settings: delayedSettings, now: delayedNow });
  const delayedTimes = [];
  let delayedFirstReservation = false;
  const delayed = createNimHttpLimiter({
    broker: delayedBroker,
    settings: delayedSettings,
    nowMonotonicMs: () => delayedNow.value,
    sleep: async ms => { delayedNow.value += ms; },
    onEvent: event => {
      if (event.type === "nim_http_attempt_reserved" && !delayedFirstReservation) {
        delayedFirstReservation = true;
        delayedNow.value += 150;
      }
    },
    fetchImpl: async () => { delayedTimes.push(delayedNow.value); return new Response("offline"); },
  });
  await (await delayed.fetch(URL)).text();
  await (await delayed.fetch(URL)).text();
  assert.deepEqual(delayedTimes, [150, 250],
    "minimum spacing is anchored to the actual native invocation after a delayed reservation log");

  const burstSettings = limiterSettings({ requestsPerMinute: 10, minSpacingMs: 0 });
  const burstNow = { value: 0 };
  const burstBroker = makeBroker({ settings: burstSettings, now: burstNow });
  const burstTimes = [];
  const burst = createNimHttpLimiter({ broker: burstBroker, settings: burstSettings,
    nowMonotonicMs: () => burstNow.value, sleep: async ms => { burstNow.value += ms; },
    fetchImpl: async () => { burstTimes.push(burstNow.value); return new Response("offline"); } });
  for (let index = 0; index < 10; index++) await (await burst.fetch(URL)).text();
  assert.deepEqual(burstTimes, Array(10).fill(0), "the rolling window still admits its initial ten-request burst when spacing is disabled");
});

test("inherited broker snapshots bind child runs to the parent's run identity, settings, and budgets", () => {
  const settings = readNimLimiterSettings({
    PI_SWARM_NIM_REQUESTS_PER_MINUTE: "7",
    PI_SWARM_NIM_MAX_INFLIGHT: "2",
    PI_SWARM_NIM_MAX_429_RETRIES: "4",
    PI_SWARM_NIM_BACKOFF_BASE_MS: "20",
    PI_SWARM_NIM_BACKOFF_MAX_MS: "300",
    PI_SWARM_NIM_POLL_INTERVAL_MS: "5",
    PI_SWARM_NIM_MIN_SPACING_MS: "100",
  });
  const budget = readNimRunBudgetSettings({
    PI_SWARM_NIM_MAX_RUN_ATTEMPTS: "20",
    PI_SWARM_MAX_RUN_ELAPSED_MS: "5000",
  });
  const env = { PI_SWARM_PARENT_RUN_ID: "parent-run", PI_SWARM_RUN_STARTED_MONOTONIC_MS: "1234" };
  const snapshot = {
    runId: "parent-run",
    startedAtMonotonicMs: 1234,
    maxHttpAttempts: budget.maxHttpAttempts,
    maxElapsedMs: budget.maxElapsedMs,
    maxRequestsPerMinute: settings.requestsPerMinute,
    windowMs: settings.windowMs,
    maxInflight: settings.maxInflight,
    minSpacingMs: settings.minSpacingMs,
    max429Retries: settings.max429Retries,
    backoffBaseMs: settings.backoffBaseMs,
    backoffMaxMs: settings.backoffMaxMs,
    pollIntervalMs: settings.pollIntervalMs,
  };
  assert.equal(validateInheritedNimBrokerSnapshot(snapshot, { settings, budget, env }), true);

  for (const [field, value] of [
    ["runId", "independent-child-run"],
    ["maxInflight", 3],
    ["maxHttpAttempts", 21],
    ["maxElapsedMs", 5001],
  ]) {
    assert.throws(() => validateInheritedNimBrokerSnapshot({ ...snapshot, [field]: value }, { settings, budget, env }),
      error => error.code === "NIM_CONTROLLER_MISMATCH" && error.message.includes(field));
  }
});

test("contending roles reserve a whole-run HTTP attempt ceiling atomically", async () => {
  const settings = limiterSettings({ maxInflight: 8 });
  const now = { value: 0 };
  const broker = makeBroker({ settings, budget: { maxHttpAttempts: 2, maxElapsedMs: 60_000 }, now });
  const queuedFetches = [];
  const fakeFetch = () => new Promise(resolve => {
    queuedFetches.push(resolve);
  });
  const limiter = createNimHttpLimiter({ broker, settings, nowMonotonicMs: () => now.value,
    sleep: async ms => { now.value += ms; }, fetchImpl: fakeFetch });
  const failures = [];
  const roles = ["planner", "worker", "verifier", "proposal", "evaluation", "worker", "verifier", "worker"];
  const calls = roles.map((role, index) => limiter.runWithContext({
    runId: "run-offline", role, treeId: "T1", branchId: "ABCD"[index % 4], sdkInvocationId: "sdk-" + index,
    provider: "nvidia-diffusiongemma",
  }, async () => (await limiter.fetch(URL)).text()).catch(error => {
    failures.push(error);
    throw error;
  }));
  const settledCalls = Promise.allSettled(calls);

  await waitFor(() => queuedFetches.length === 2 || failures.length === roles.length,
    "either two reserved fetches or a terminal result for every contender");
  if (queuedFetches.length !== 2) {
    assert.fail("No contending request reached fake fetch: "
      + failures.map(error => error?.code + ": " + error?.message).join(" | "));
  }
  await waitFor(() => failures.length === roles.length - 2, "all over-budget contenders to fail before fetch");
  assert.equal(queuedFetches.length, 2, "only the two reserved attempts reached fake native fetch");
  for (const resolve of queuedFetches) resolve(new Response("offline"));
  const results = await settledCalls;
  assert.equal(results.filter(result => result.status === "fulfilled").length, 2);
  assert.equal(results.filter(result => result.status === "rejected").length, roles.length - 2);

  const report = await broker.reconcile();
  assert.equal(report.attempts.length, 2);
  assert.equal(new Set(report.attempts.map(attempt => attempt.httpAttemptId)).size, 2);
});

test("run deadline stops a contender waiting behind an active response stream", async () => {
  const now = { value: 0 };
  const settings = limiterSettings({ maxInflight: 1, pollIntervalMs: 2 });
  const broker = makeBroker({ settings, budget: { maxHttpAttempts: 2, maxElapsedMs: 5 }, now });
  let fetchCalls = 0;
  const limiter = createNimHttpLimiter({
    broker,
    settings,
    nowMonotonicMs: () => now.value,
    sleep: async ms => { now.value += ms; },
    fetchImpl: async () => { fetchCalls++; return new Response(pendingBody()); },
  });
  const first = await limiter.fetch(URL);
  await assert.rejects(limiter.fetch(URL), error => /deadline/i.test(error.message)
    || error.code === "NIM_RUN_DEADLINE");
  assert.equal(fetchCalls, 1, "deadline prevents another native fetch while the first response is still active");
  await first.body.cancel("end offline stream");
  const report = await broker.reconcile();
  assert.equal(report.attempts.length, 1);
});

test("HTTP retries have stable invocation identity, unique attempt IDs, and direct retry parentage", async () => {
  const settings = limiterSettings({ max429Retries: 2 });
  const now = { value: 0 };
  const broker = makeBroker({ settings, budget: { maxHttpAttempts: 3 }, now });
  const events = [];
  let fetchCalls = 0;
  const limiter = createNimHttpLimiter({ broker, settings,
    nowMonotonicMs: () => now.value, sleep: async ms => { now.value += ms; },
    onEvent: event => events.push(event),
    fetchImpl: async () => {
      fetchCalls++;
      return fetchCalls < 3
        ? new Response("limited", { status: 429, headers: { "retry-after": "0" } })
        : new Response("offline");
    },
  });
  const response = await limiter.runWithContext({ runId: "run-offline", taskSha256: "a".repeat(64), arm: "A",
    treeId: "T1", role: "worker", branchId: "A", revisionId: "A1", sdkInvocationId: "sdk-17",
    provider: "nvidia-diffusiongemma", model: "offline-fixture" }, () => limiter.fetch(URL));
  assert.equal(await response.text(), "offline");

  const attempts = events.filter(event => event.type === "nim_http_fetch_invoked");
  assert.equal(attempts.length, 3);
  const ids = attempts.map(event => event.httpAttemptId);
  assert.ok(ids.every(id => typeof id === "string" && id.length > 0));
  assert.equal(new Set(ids).size, 3, "each physical HTTP attempt gets its own identity");
  assert.deepEqual(attempts.map(event => event.retryOfHttpAttemptId ?? null), [null, ids[0], ids[1]]);
  assert.ok(attempts.every(event => event.sdkInvocationId === "sdk-17"));

  const report = await broker.reconcile();
  assert.deepEqual(report.attempts.map(attempt => attempt.httpAttemptId), ids);
  assert.ok(report.attempts.every(attempt => attempt.outcome === "RESPONSE_RECEIVED"));
  assert.ok(report.attempts.every(attempt => attempt.usage === undefined || attempt.usage === null),
    "the HTTP layer cannot invent SDK token usage");
});

test("reconciliation separates a reserved-but-unsubmitted attempt from an invoked unknown outcome", async () => {
  const broker = makeBroker();
  const permit = await broker.acquire({ pid: process.pid });
  assert.equal(permit.granted, true);
  const reservation = await broker.start(permit.id, { runId: "run-offline", role: "worker" });
  assert.equal(reservation.started, true);

  const reserved = await broker.reconcile();
  assert.equal(reserved.attempts.length, 0, "a reservation is not an HTTP submission");
  assert.equal(reserved.reservations.length, 1);
  assert.equal(reserved.activeReservations.length, 1);
  assert.equal(reserved.reservations[0].reservationId, reservation.reservationId);
  assert.equal(reserved.reservations[0].state, "RESERVED_NOT_SUBMITTED");

  await broker.markInvoked(permit.id, { invokedAtMs: 0, httpAttemptId: "http-offline-1", retryOfHttpAttemptId: null });
  const submitted = await broker.reconcile();
  assert.equal(submitted.reservations.length, 0);
  assert.equal(submitted.activeReservations.length, 0);
  assert.equal(submitted.attempts.length, 1);
  assert.equal(submitted.attempts[0].httpAttemptId, "http-offline-1");
  assert.equal(submitted.attempts[0].outcome, "OUTCOME_UNKNOWN");
  await broker.release(permit.id);
});

test("known pre-call cancellation is terminal, clears the reservation, and refunds attempt capacity", async () => {
  const broker = makeBroker({ budget: { maxHttpAttempts: 1 } });
  const permit = await broker.acquire({ pid: process.pid });
  assert.equal(permit.granted, true);
  const reservation = await broker.start(permit.id, { runId: "run-offline", role: "worker" });
  assert.equal(reservation.started, true);

  const cancelled = await broker.cancelBeforeInvoke(permit.id);
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.terminalReservation.state, "CANCELLED_BEFORE_SUBMISSION");
  await broker.release(permit.id);
  const reconciled = await broker.reconcile();
  assert.equal(reconciled.reservations.length, 0, "known pre-call cancellation does not leave an active permit");
  assert.equal(reconciled.activeReservations.length, 0);
  assert.equal(reconciled.terminalReservations.length, 1);
  assert.equal(reconciled.terminalReservations[0].state, "CANCELLED_BEFORE_SUBMISSION");
  assert.equal(reconciled.possibleAttempts.length, 0);
  assert.equal(reconciled.counts.actualAcknowledgedHttpAttempts, 0);
  assert.equal(reconciled.counts.possibleSubmissionHttpAttempts, 0);
  assert.equal(reconciled.counts.chargedHttpAttempts, 0);

  const nextPermit = await broker.acquire({ pid: process.pid });
  assert.equal(nextPermit.granted, true, "capacity is reusable only after known pre-call cancellation");
  const nextReservation = await broker.start(nextPermit.id, { runId: "run-offline", role: "verifier" });
  assert.equal(nextReservation.started, true);
  await broker.cancelBeforeInvoke(nextPermit.id);
  await broker.release(nextPermit.id);
});

test("caller death after start authorization charges a possible submission without an invoke acknowledgement", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-nim-attempt-crash-"));
  const lockPath = path.join(directory, "owner.lock");
  const holderScript = path.join(root, "tests/fixtures/nim-run-lock-holder.mjs");
  const now = { value: 0 };
  const settings = limiterSettings({ maxInflight: 1 });
  const broker = makeBroker({ settings, budget: { maxHttpAttempts: 1 }, now });
  let child;
  try {
    child = spawn(process.execPath, [holderScript, lockPath], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    const ownerRecord = await waitForLockOwnerRecord({ child, lockPath, expectedRunId: "offline-crash-owner",
      diagnostics: () => "stdout=" + stdout + " stderr=" + stderr });
    assert.equal(ownerRecord.pid, child.pid);

    const permit = await broker.acquire({ pid: child.pid });
    assert.equal(permit.granted, true);
    const reservation = await broker.start(permit.id, { runId: "run-offline", role: "worker", sdkInvocationId: "sdk-crash" });
    assert.equal(reservation.started, true);

    child.kill("SIGKILL");
    await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    child = null;

    const report = await broker.reconcile();
    assert.equal(report.attempts.length, 0, "no markInvoked acknowledgement was recorded");
    assert.equal(report.activeReservations.length, 0);
    assert.equal(report.counts.actualAcknowledgedHttpAttempts, 0);
    assert.equal(report.counts.possibleSubmissionHttpAttempts, 1);
    assert.equal(report.counts.chargedHttpAttempts, 1, "uncertain submission still consumes the run ceiling");
    assert.equal(report.possibleAttempts.length, 1);
    assert.equal(report.reservations.filter(item => item.state === "SUBMISSION_UNKNOWN").length, 1);
    assert.equal(report.reservations.find(item => item.reservationId === reservation.reservationId).state,
      "SUBMISSION_UNKNOWN");

    const next = await broker.acquire({ pid: process.pid });
    const denial = next.granted ? await broker.start(next.id, { runId: "run-offline", role: "verifier" }) : next;
    assert.equal(denial.reason, "attempt_limit", "unknown submission is not refunded for a later caller");
    assert.equal(denial.terminal, true);
    if (next.granted) await broker.release(next.id);
  } finally {
    child?.kill("SIGKILL");
    await rm(directory, { recursive: true, force: true });
  }
});

test("a retry consumes the remaining whole-run attempt reservation", async () => {
  const settings = limiterSettings({ max429Retries: 4 });
  const now = { value: 0 };
  const broker = makeBroker({ settings, budget: { maxHttpAttempts: 2 }, now });
  let fetchCalls = 0;
  const limiter = createNimHttpLimiter({ broker, settings,
    nowMonotonicMs: () => now.value, sleep: async ms => { now.value += ms; },
    fetchImpl: async () => {
    fetchCalls++;
    return new Response("limited", { status: 429, headers: { "retry-after": "0" } });
  } });
  await assert.rejects(limiter.fetch(URL), error => /attempt/i.test(error.message)
    || error.code === "NIM_RUN_ATTEMPT_LIMIT");
  assert.equal(fetchCalls, 2, "initial HTTP request and one retry consume the two-attempt whole-run budget");
  const report = await broker.reconcile();
  assert.equal(report.attempts.length, 2);
});

test("active cancellation reaches native fetch and leaves a submitted outcome explicitly unresolved", async () => {
  const settings = limiterSettings();
  const now = { value: 0 };
  const broker = makeBroker({ settings, now });
  const started = deferred();
  const abortAcknowledged = deferred();
  let fetchCalls = 0;
  const limiter = createNimHttpLimiter({ broker, settings,
    nowMonotonicMs: () => now.value, sleep: async ms => { now.value += ms; },
    fetchImpl: (_input, init) => {
    fetchCalls++;
    started.resolve();
    return new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => {
      abortAcknowledged.resolve();
      reject(Object.assign(new Error("fake transport observed abort"), { name: "AbortError" }));
    }, { once: true }));
  } });
  const controller = new AbortController();
  const pending = limiter.fetch(URL, { signal: controller.signal });
  await started.promise;
  controller.abort("offline cancellation fixture");
  await abortAcknowledged.promise;
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(fetchCalls, 1);

  const report = await broker.reconcile();
  assert.equal(report.attempts.length, 1);
  assert.equal(report.attempts[0].outcome, "OUTCOME_UNKNOWN");
});

test("unsupported strict token and spend ceilings fail preflight before an SDK prompt", async () => {
  for (const [name, value] of [
    ["PI_SWARM_MAX_TOTAL_TOKENS", "100"],
    ["PI_SWARM_MAX_OUTPUT_TOKENS", "50"],
    ["PI_SWARM_MAX_SPEND_USD", "0.01"],
  ]) {
    assert.throws(() => readNimRunBudgetSettings({ [name]: value }), error =>
      error.message.includes(name) && /unsupported/i.test(error.message));
  }

  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-nim-preflight-"));
  const workspace = path.join(directory, "workspace");
  const output = path.join(directory, "output");
  const receiptPath = path.join(directory, "provider-boundary.jsonl");
  const diagnosticPath = path.join(directory, "preflight-error.txt");
  const diagnosticPreload = path.join(directory, "capture-preflight-error.cjs");
  try {
    await mkdir(workspace);
    await writeFile(path.join(workspace, "task.md"), "Offline preflight fixture.\n");
    await writeFile(diagnosticPreload, [
      "const fs = require('node:fs');",
      "const originalError = console.error.bind(console);",
      "console.error = (...values) => {",
      "  const line = values.map(value => typeof value === 'string' ? value : String(value)).join(' ');",
      "  if (/PI_SWARM_MAX_TOTAL_TOKENS|unsupported/i.test(line)) {",
      "    fs.appendFileSync(process.env.SWARM_NIM_PREFLIGHT_DIAGNOSTIC, line + '\\n');",
      "  }",
      "  originalError(...values);",
      "};",
    ].join("\n") + "\n");
    const env = {
      PATH: process.env.PATH,
      HOME: directory,
      TMPDIR: directory,
      PI_PROVIDER: "nvidia-diffusiongemma", PI_MODEL: "fixture",
      PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/nim-preflight-sdk.mjs"),
      PI_SWARM_MAX_TOTAL_TOKENS: "100",
      SWARM_NIM_PREFLIGHT_RECEIPT: receiptPath,
      SWARM_NIM_PREFLIGHT_DIAGNOSTIC: diagnosticPath,
      SWARM_TEST_OUTPUT_DIR: output,
      NODE_OPTIONS: [process.env.NODE_OPTIONS || "", "--require=" + diagnosticPreload].filter(Boolean).join(" "),
    };
    const result = spawnSync(process.execPath, [path.join(root, "pi_swarm.mjs"), workspace, output,
      "Inspect task.md and return a shared plan."], { cwd: directory, env, encoding: "utf8", timeout: 10_000 });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    const diagnostic = await readFile(diagnosticPath, "utf8");
    assert.match(diagnostic, /PI_SWARM_MAX_TOTAL_TOKENS/i, "the CLI reports the exact unsupported setting");
    assert.match(diagnostic, /unsupported/i, "the CLI preserves why this strict ceiling cannot be enforced");
    await assert.rejects(readFile(receiptPath), { code: "ENOENT" },
      "the fake SDK records neither session creation nor provider fetch before preflight rejects");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("top-level run lock refuses a second live owner and clean release permits reacquisition", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-nim-run-lock-"));
  const lockPath = path.join(directory, "top-level.lock");
  let owner;
  let reacquired;
  try {
    owner = await acquireNimRunLock({ lockPath, runId: "run-owner" });
    const record = JSON.parse(await readFile(lockPath, "utf8"));
    assert.equal(record.runId, "run-owner");
    const oldCreatedAt = typeof record.createdAt === "number" ? 946684800000 : "2000-01-01T00:00:00.000Z";
    await writeFile(lockPath, JSON.stringify({ ...record, createdAt: oldCreatedAt }) + "\n");
    await assert.rejects(acquireNimRunLock({ lockPath, runId: "run-live-contender" }), /owned|active|lock/i,
      "an old timestamp alone does not evict a matching live process identity");

    await owner.release();
    await owner.release();
    owner = null;
    await assert.rejects(stat(lockPath), { code: "ENOENT" });
    reacquired = await acquireNimRunLock({ lockPath, runId: "run-after-clean-release" });
    assert.equal(JSON.parse(await readFile(lockPath, "utf8")).runId, "run-after-clean-release");
  } finally {
    await reacquired?.release();
    await owner?.release();
    await rm(directory, { recursive: true, force: true });
  }
});

test("top-level run lock recovers after owner crash and serializes concurrent stale reclaim", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-nim-run-lock-crash-"));
  const lockPath = path.join(directory, "top-level.lock");
  const holderScript = path.join(root, "tests/fixtures/nim-run-lock-holder.mjs");
  let child;
  let reclaimed;
  try {
    child = spawn(process.execPath, [holderScript, lockPath], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    const staleRecord = await waitForLockOwnerRecord({ child, lockPath, expectedRunId: "offline-crash-owner",
      diagnostics: () => "stdout=" + stdout + " stderr=" + stderr });
    assert.equal(staleRecord.pid, child.pid);
    child.kill("SIGKILL");
    await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    child = null;

    const claims = await Promise.allSettled([
      acquireNimRunLock({ lockPath, runId: "reclaimer-a" }),
      acquireNimRunLock({ lockPath, runId: "reclaimer-b" }),
    ]);
    const successes = claims.filter(claim => claim.status === "fulfilled").map(claim => claim.value);
    const failures = claims.filter(claim => claim.status === "rejected");
    assert.equal(successes.length, 1, "only one contender can claim the recovered lock");
    assert.equal(failures.length, 1);
    reclaimed = successes[0];
    assert.equal(JSON.parse(await readFile(lockPath, "utf8")).ownerToken, reclaimed.ownerToken);
  } finally {
    child?.kill("SIGKILL");
    await reclaimed?.release();
    await rm(directory, { recursive: true, force: true });
  }
});

test("owner process identity treats zombies as terminated without confusing PID reuse", () => {
  const statFor = (state, startTicks) => `321 (worker process with ) in its name) ${state} ${[
    ...Array(18).fill("0"), String(startTicks),
  ].join(" ")}`;
  assert.equal(parseProcStatIdentity(statFor("S", 424242)), "424242");
  assert.equal(parseProcStatIdentity(statFor("Z", 424242)), null, "a zombie has no active owner process");
  assert.equal(parseProcStatIdentity(statFor("X", 424242)), null, "a dead process has no active owner process");
  assert.equal(parseProcStatIdentity("not a proc stat record"), null);
});

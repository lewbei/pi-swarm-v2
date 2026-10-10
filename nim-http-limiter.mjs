import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { chmod, link, mkdir, mkdtemp, open, readFile, rename, rm, stat, unlink } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import path from "node:path";
import { createServer, connect } from "node:net";

export const NIM_LIMITER_SOCKET_ENV = "PI_SWARM_NIM_LIMITER_SOCKET";

const DEFAULTS = Object.freeze({
  requestsPerMinute: 10,
  maxInflight: 1,
  max429Retries: 3,
  backoffBaseMs: 1_000,
  backoffMaxMs: 30_000,
  pollIntervalMs: 25,
  windowMs: 60_000,
  minSpacingMs: 6_000,
});
const RUN_BUDGET_DEFAULTS = Object.freeze({ maxHttpAttempts: 200, maxElapsedMs: 3_600_000 });
const MAX_429_RETRIES = 20;
const MAX_INFLIGHT = 1_000;
const MAX_RATE = 10_000;
const MAX_BACKOFF_MS = 24 * 60 * 60 * 1_000;
const NIM_HOST = "integrate.api.nvidia.com";
const BROKER_METHODS = new Set(["acquire", "start", "markInvoked", "cancelBeforeInvoke", "observe", "release", "snapshot", "reconcile"]);
const SAFE_TRANSPORT_ERROR_CODES = new Set(["ABORT_ERR", "EACCES", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET",
  "EHOSTDOWN", "EHOSTUNREACH", "EPIPE", "ENETDOWN", "ENETRESET", "ENETUNREACH", "ENOTFOUND", "ETIMEDOUT"]);

function safeTransportErrorCode(error) {
  let current = error;
  for (let depth = 0; current && depth < 4; depth++, current = current.cause) {
    if (SAFE_TRANSPORT_ERROR_CODES.has(current.code)) return current.code;
  }
  return null;
}

function parseIntegerSetting(env, name, fallback, min, max) {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) throw new Error(name + " must be an integer in range");
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(name + " must be an integer in range");
  return value;
}

export function readNimLimiterSettings(env = process.env) {
  const settings = {
    requestsPerMinute: parseIntegerSetting(env, "PI_SWARM_NIM_REQUESTS_PER_MINUTE", DEFAULTS.requestsPerMinute, 1, MAX_RATE),
    maxInflight: parseIntegerSetting(env, "PI_SWARM_NIM_MAX_INFLIGHT", DEFAULTS.maxInflight, 1, MAX_INFLIGHT),
    max429Retries: parseIntegerSetting(env, "PI_SWARM_NIM_MAX_429_RETRIES", DEFAULTS.max429Retries, 0, MAX_429_RETRIES),
    backoffBaseMs: parseIntegerSetting(env, "PI_SWARM_NIM_BACKOFF_BASE_MS", DEFAULTS.backoffBaseMs, 0, MAX_BACKOFF_MS),
    backoffMaxMs: parseIntegerSetting(env, "PI_SWARM_NIM_BACKOFF_MAX_MS", DEFAULTS.backoffMaxMs, 0, MAX_BACKOFF_MS),
    pollIntervalMs: parseIntegerSetting(env, "PI_SWARM_NIM_POLL_INTERVAL_MS", DEFAULTS.pollIntervalMs, 1, 10_000),
    windowMs: 60_000,
    minSpacingMs: parseIntegerSetting(env, "PI_SWARM_NIM_MIN_SPACING_MS", DEFAULTS.minSpacingMs, 0, MAX_BACKOFF_MS),
  };
  return Object.freeze(settings);
}

export function readNimRunBudgetSettings(env = process.env) {
  const unsupportedStrictLimits = ["PI_SWARM_MAX_TOTAL_TOKENS", "PI_SWARM_MAX_OUTPUT_TOKENS", "PI_SWARM_MAX_SPEND_USD"]
    .filter(name => env[name] !== undefined && env[name] !== "");
  if (unsupportedStrictLimits.length) {
    throw new Error("Strict token or spend ceiling is unsupported without validated provider capacity and pricing: "
      + unsupportedStrictLimits.join(", "));
  }
  return Object.freeze({
    maxHttpAttempts: parseIntegerSetting(env, "PI_SWARM_NIM_MAX_RUN_ATTEMPTS", RUN_BUDGET_DEFAULTS.maxHttpAttempts, 1, 1_000_000),
    maxElapsedMs: parseIntegerSetting(env, "PI_SWARM_MAX_RUN_ELAPSED_MS", RUN_BUDGET_DEFAULTS.maxElapsedMs, 1, 7 * 24 * 60 * 60 * 1_000),
    source: env.PI_SWARM_NIM_MAX_RUN_ATTEMPTS !== undefined || env.PI_SWARM_MAX_RUN_ELAPSED_MS !== undefined
      ? "user-configured" : "offline-engineering-defaults",
    tokenCeiling: null,
    outputTokenCeiling: null,
    spendCeilingUsd: null,
    unavailableCeilings: ["input_tokens", "output_tokens", "total_tokens", "spend_usd"],
  });
}

export function parseRetryAfter(value, wallNowMs = Date.now()) {
  if (typeof value !== "string" || !value.trim()) return null;
  const trimmed = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const milliseconds = Number(trimmed) * 1_000;
    return Number.isFinite(milliseconds) ? milliseconds : null;
  }
  if (!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(trimmed)) return null;
  const timestamp = Date.parse(trimmed);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toUTCString() !== trimmed) return null;
  return Math.max(0, timestamp - wallNowMs);
}

const monotonicNowMs = () => Number(process.hrtime.bigint()) / 1_000_000;

function makeAbortError() {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

function sleepWithAbort(ms, signal, sleep) {
  if (signal?.aborted) return Promise.reject(makeAbortError());
  if (!signal) return Promise.resolve(sleep(ms));
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      if (error) reject(error);
      else resolve();
    };
    const onAbort = () => finish(makeAbortError());
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) onAbort();
    else Promise.resolve().then(() => sleep(ms)).then(() => finish(), finish);
  });
}

function linkedAbortController(signal) {
  const controller = new AbortController();
  const forwardAbort = () => controller.abort(signal?.reason);
  if (signal?.aborted) forwardAbort();
  else signal?.addEventListener("abort", forwardAbort, { once: true });
  return {
    signal: controller.signal,
    abort(reason) { if (!controller.signal.aborted) controller.abort(reason); },
    cleanup() { signal?.removeEventListener("abort", forwardAbort); },
  };
}

function processIsAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

export function createNimHttpLimiterBroker(options = {}) {
  const settings = { ...DEFAULTS, ...(options.settings || options) };
  const budgetOptions = options.budget || options;
  const now = options.nowMonotonicMs || monotonicNowMs;
  const random = options.random || Math.random;
  const active = new Map();
  const attempts = [];
  const lifecycleAttempts = [];
  const possibleAttempts = [];
  const reservations = [];
  const attemptsByPermit = new Map();
  let pendingStarts = 0;
  let blockedUntilMs = 0;
  let backoffLevel = 0;
  let nextAllowedAtMs = Number.NEGATIVE_INFINITY;
  let serial = Promise.resolve();
  const startedAtMonotonicMs = Number.isFinite(options.startedAtMonotonicMs) ? options.startedAtMonotonicMs : now();
  const maxElapsedMs = Number.isSafeInteger(budgetOptions.maxElapsedMs) && budgetOptions.maxElapsedMs > 0
    ? budgetOptions.maxElapsedMs : RUN_BUDGET_DEFAULTS.maxElapsedMs;
  const maxHttpAttempts = Number.isSafeInteger(budgetOptions.maxHttpAttempts) && budgetOptions.maxHttpAttempts > 0
    ? budgetOptions.maxHttpAttempts : RUN_BUDGET_DEFAULTS.maxHttpAttempts;
  const runId = typeof options.runId === "string" ? options.runId : null;

  function chargedAttemptCount() {
    return lifecycleAttempts.length + possibleAttempts.length + pendingStarts;
  }

  function recordPossibleSubmission(permit, nowMs, reason) {
    if (!permit?.pendingStart) return null;
    pendingStarts = Math.max(0, pendingStarts - 1);
    permit.pendingStart = false;
    const reservation = reservations.find(item => item.reservationId === permit.reservationId);
    if (!reservation || reservation.state !== "RESERVED_NOT_SUBMITTED") return null;
    reservation.state = "SUBMISSION_UNKNOWN";
    reservation.terminalAtMonotonicMs = nowMs;
    reservation.terminalReason = reason;
    reservation.outcome = "SUBMISSION_UNKNOWN";
    reservation.possibleAtMonotonicMs = nowMs;
    // The native call may have happened after authorization and before the
    // owner died or lost its broker acknowledgement. Charge it conservatively
    // at detection time for the rolling window.
    let index = attempts.findIndex(timestamp => timestamp > nowMs);
    if (index < 0) index = attempts.length;
    attempts.splice(index, 0, nowMs);
    nextAllowedAtMs = Math.max(nextAllowedAtMs, nowMs + settings.minSpacingMs);
    const possibleAttempt = {
      httpAttemptId: permit.context?.httpAttemptId || null,
      retryOfHttpAttemptId: permit.context?.retryOfHttpAttemptId || null,
      reservationId: permit.reservationId,
      runId,
      outcome: "SUBMISSION_UNKNOWN",
      possibleOnly: true,
      possibleAtMonotonicMs: nowMs,
      reason,
      ...permit.context,
    };
    possibleAttempts.push(possibleAttempt);
    return { reservation: { ...reservation }, attempt: { ...possibleAttempt } };
  }

  function locked(action) {
    const previous = serial;
    let release;
    serial = new Promise(resolve => { release = resolve; });
    return previous.then(action).finally(release);
  }

  function prune(nowMs) {
    const cutoff = nowMs - settings.windowMs;
    while (attempts.length && attempts[0] <= cutoff) attempts.shift();
    for (const [id, permit] of active) {
      if (!processIsAlive(permit.pid)) {
        if (permit.pendingStart) {
          recordPossibleSubmission(permit, nowMs, "owner_died_before_dispatch_acknowledgement");
        }
        const attempt = attemptsByPermit.get(id);
        if (attempt && attempt.outcome === "SUBMITTED") {
          attempt.outcome = "OUTCOME_UNKNOWN";
          attempt.terminalAtMonotonicMs = nowMs;
        }
        const submittedReservation = permit.reservationId
          && reservations.find(item => item.reservationId === permit.reservationId);
        if (submittedReservation && submittedReservation.state === "SUBMITTED") {
          submittedReservation.state = "SUBMITTED_TERMINAL";
          submittedReservation.terminalAtMonotonicMs = nowMs;
          submittedReservation.outcome = attempt?.outcome || "OUTCOME_UNKNOWN";
        }
        attemptsByPermit.delete(id);
        active.delete(id);
      }
    }
  }

  function terminalDenial(nowMs) {
    if (nowMs >= startedAtMonotonicMs + maxElapsedMs) return { reason: "deadline", terminal: true };
    if (chargedAttemptCount() >= maxHttpAttempts) return { reason: "attempt_limit", terminal: true };
    return null;
  }

  function snapshotUnsafe(nowMs) {
    prune(nowMs);
    return {
      requestsInWindow: attempts.length,
      reservedInWindow: pendingStarts,
      inflight: active.size,
      blockedUntilMs,
      backoffLevel,
      maxRequestsPerMinute: settings.requestsPerMinute,
      windowMs: settings.windowMs,
      maxInflight: settings.maxInflight,
      minSpacingMs: settings.minSpacingMs,
      max429Retries: settings.max429Retries,
      backoffBaseMs: settings.backoffBaseMs,
      backoffMaxMs: settings.backoffMaxMs,
      pollIntervalMs: settings.pollIntervalMs,
      runId,
      maxHttpAttempts,
      maxElapsedMs,
      httpAttempts: lifecycleAttempts.length,
      actualAcknowledgedHttpAttempts: lifecycleAttempts.length,
      possibleSubmissionHttpAttempts: possibleAttempts.length,
      chargedHttpAttempts: chargedAttemptCount(),
      startedAtMonotonicMs,
      deadlineAtMonotonicMs: startedAtMonotonicMs + maxElapsedMs,
      elapsedMs: Math.max(0, nowMs - startedAtMonotonicMs),
    };
  }

  function rateWaitMs(nowMs) {
    if (attempts.length >= settings.requestsPerMinute) {
      return Math.max(1, attempts[0] + settings.windowMs - nowMs);
    }
    return settings.pollIntervalMs;
  }

  return {
    async acquire({ pid = process.pid } = {}) {
      return locked(() => {
        const nowMs = now();
        prune(nowMs);
        const denial = terminalDenial(nowMs);
        if (denial) return { granted: false, ...denial, ...snapshotUnsafe(nowMs) };
        const cooldownMs = Math.max(0, blockedUntilMs - nowMs);
        if (cooldownMs > 0) return { granted: false, reason: "cooldown", waitMs: cooldownMs };
        if (active.size >= settings.maxInflight) return { granted: false, reason: "inflight", waitMs: settings.pollIntervalMs };
        if (attempts.length + pendingStarts >= settings.requestsPerMinute) {
          return { granted: false, reason: "rate", waitMs: rateWaitMs(nowMs) };
        }
        const id = randomUUID();
        active.set(id, { pid, grantedAtMs: nowMs, startedAtMs: null, context: {} });
        return { granted: true, id, grantedAtMs: nowMs, inflight: active.size };
      });
    },
    async start(id, context = {}) {
      return locked(() => {
        const nowMs = now();
        prune(nowMs);
        const permit = active.get(id);
        if (!permit) return { started: false, reason: "permit-expired", waitMs: 1 };
        const denial = terminalDenial(nowMs);
        if (denial) return { started: false, granted: false, ...denial, ...snapshotUnsafe(nowMs) };
        const cooldownMs = Math.max(0, blockedUntilMs - nowMs);
        if (cooldownMs > 0) return { started: false, reason: "cooldown", waitMs: cooldownMs };
        const spacingWaitMs = Math.max(0, nextAllowedAtMs - nowMs);
        if (spacingWaitMs > 0) return { started: false, reason: "min-spacing", waitMs: spacingWaitMs };
        if (settings.minSpacingMs > 0 && pendingStarts > 0) {
          return { started: false, reason: "dispatch-pending", waitMs: settings.pollIntervalMs };
        }
        if (attempts.length + pendingStarts >= settings.requestsPerMinute) {
          return { started: false, reason: "rate", waitMs: rateWaitMs(nowMs) };
        }
        pendingStarts++;
        const reservationId = randomUUID();
        permit.pendingStart = true;
        permit.reservationId = reservationId;
        permit.reservedAtMs = nowMs;
        permit.context = { ...context };
        nextAllowedAtMs = nowMs + settings.minSpacingMs;
        const reservation = { reservationId, runId, state: "RESERVED_NOT_SUBMITTED", reservedAtMonotonicMs: nowMs,
          terminalAtMonotonicMs: null, context: { ...context } };
        reservations.push(reservation);
        return { started: true, reservationId, reservedAtMs: nowMs, reservedAtMonotonicMs: nowMs,
          ...snapshotUnsafe(nowMs) };
      });
    },
    async cancelBeforeInvoke(id) {
      return locked(() => {
        const nowMs = now();
        const permit = active.get(id);
        if (!permit?.pendingStart) return { cancelled: false, ...snapshotUnsafe(nowMs) };
        pendingStarts = Math.max(0, pendingStarts - 1);
        permit.pendingStart = false;
        const reservation = reservations.find(item => item.reservationId === permit.reservationId);
        if (reservation && reservation.state === "RESERVED_NOT_SUBMITTED") {
          reservation.state = "CANCELLED_BEFORE_SUBMISSION";
          reservation.terminalAtMonotonicMs = nowMs;
          reservation.terminalReason = "client_acknowledged_preinvoke_cancellation";
        }
        return { cancelled: true, terminalReservation: reservation ? { ...reservation } : null,
          ...snapshotUnsafe(nowMs) };
      });
    },
    async markInvoked(id, metadata = {}) {
      if (Number.isFinite(metadata)) metadata = { invokedAtMs: metadata };
      const { invokedAtMs, httpAttemptId = randomUUID(), retryOfHttpAttemptId = null, ...context } = metadata || {};
      return locked(() => {
        const nowMs = now();
        const permit = active.get(id);
        if (!permit || !permit.pendingStart) throw new Error("NIM limiter dispatch reservation is missing");
        pendingStarts = Math.max(0, pendingStarts - 1);
        permit.pendingStart = false;
        const actualAt = Number.isFinite(invokedAtMs) ? Math.max(permit.reservedAtMs, Math.min(invokedAtMs, nowMs)) : nowMs;
        permit.startedAtMs = actualAt;
        nextAllowedAtMs = Math.max(nextAllowedAtMs, actualAt + settings.minSpacingMs);
        let index = attempts.findIndex(timestamp => timestamp > actualAt);
        if (index < 0) index = attempts.length;
        attempts.splice(index, 0, actualAt);
        const reservation = reservations.find(item => item.reservationId === permit.reservationId);
        if (reservation) {
          reservation.state = "SUBMITTED";
          reservation.submittedAtMonotonicMs = actualAt;
          reservation.httpAttemptId = httpAttemptId;
        }
        const attempt = { httpAttemptId, retryOfHttpAttemptId, runId, outcome: "SUBMITTED",
          preparedAtMonotonicMs: permit.context?.preparedAtMonotonicMs ?? permit.grantedAtMs,
          queuedAtMonotonicMs: permit.grantedAtMs, reservedAtMonotonicMs: permit.reservedAtMs,
          submittedAtMonotonicMs: actualAt, responseAtMonotonicMs: null, terminalAtMonotonicMs: null,
          status: null, ...permit.context, ...context };
        lifecycleAttempts.push(attempt);
        attemptsByPermit.set(id, attempt);
        const state = snapshotUnsafe(nowMs);
        return { invoked: true, httpAttemptId, invokedAtMs: actualAt, ...state };
      });
    },
    async observe(id, { status, retryAfterMs = null } = {}) {
      return locked(() => {
        const nowMs = now();
        const permit = active.get(id);
        if (!permit) return { observed: false, ...snapshotUnsafe(nowMs) };
        const attempt = attemptsByPermit.get(id);
        if (attempt) {
          attempt.responseAtMonotonicMs = nowMs;
          attempt.status = Number.isInteger(status) ? status : null;
          attempt.outcome = Number.isInteger(status) ? "RESPONSE_RECEIVED" : "OUTCOME_UNKNOWN";
        }
        const reservation = permit.reservationId && reservations.find(item => item.reservationId === permit.reservationId);
        if (reservation && reservation.state === "SUBMITTED") {
          reservation.responseAtMonotonicMs = nowMs;
          reservation.outcome = Number.isInteger(status) ? "RESPONSE_RECEIVED" : "OUTCOME_UNKNOWN";
        }
        if (status === 429) {
          backoffLevel++;
          const exponential = settings.backoffBaseMs === 0 ? 0
            : Math.min(settings.backoffBaseMs * (2 ** Math.min(backoffLevel - 1, 30)), settings.backoffMaxMs);
          const jitteredBackoffMs = exponential === 0 ? 0 : Math.floor(exponential * (0.5 + random() * 0.5));
          const backoffWaitMs = Math.max(jitteredBackoffMs, Number.isFinite(retryAfterMs) ? Math.max(0, retryAfterMs) : 0);
          blockedUntilMs = Math.max(blockedUntilMs, nowMs + backoffWaitMs);
          return { observed: true, status, retryAfterMs, jitteredBackoffMs, backoffWaitMs,
            ...snapshotUnsafe(nowMs) };
        }
        if (Number.isInteger(status) && status >= 200 && status < 300) backoffLevel = 0;
        return { observed: true, status: Number.isInteger(status) ? status : null,
          backoffWaitMs: 0, ...snapshotUnsafe(nowMs) };
      });
    },
    async release(id) {
      return locked(() => {
        const nowMs = now();
        const permit = active.get(id);
        let terminalReservation = null;
        if (permit?.pendingStart) {
          const possible = recordPossibleSubmission(permit, nowMs, "released_without_preinvoke_cancellation_acknowledgement");
          terminalReservation = possible?.reservation || null;
        }
        const attempt = attemptsByPermit.get(id);
        const submittedReservation = permit?.reservationId
          && reservations.find(item => item.reservationId === permit.reservationId);
        if (submittedReservation && submittedReservation.state === "SUBMITTED") {
          submittedReservation.state = "SUBMITTED_TERMINAL";
          submittedReservation.terminalAtMonotonicMs = nowMs;
          submittedReservation.outcome = attempt?.outcome === "SUBMITTED" ? "OUTCOME_UNKNOWN" : attempt?.outcome || "OUTCOME_UNKNOWN";
        }
        if (attempt && attempt.outcome === "SUBMITTED") {
          attempt.outcome = "OUTCOME_UNKNOWN";
          attempt.terminalAtMonotonicMs = nowMs;
        } else if (attempt) attempt.terminalAtMonotonicMs = nowMs;
        attemptsByPermit.delete(id);
        active.delete(id);
        return { ...snapshotUnsafe(now()), terminalAttempt: attempt ? { ...attempt } : null, terminalReservation };
      });
    },
    async snapshot() {
      return locked(() => snapshotUnsafe(now()));
    },
    async reconcile() {
      return locked(() => {
        const nowMs = now();
        prune(nowMs);
        const elapsedMs = Math.max(0, nowMs - startedAtMonotonicMs);
        const status = nowMs >= startedAtMonotonicMs + maxElapsedMs ? "DEADLINE"
          : chargedAttemptCount() >= maxHttpAttempts ? "ATTEMPT_LIMIT" : "ACTIVE";
        return { status, runId, startedAtMonotonicMs, deadlineAtMonotonicMs: startedAtMonotonicMs + maxElapsedMs,
          elapsedMs, limits: { maxHttpAttempts, maxElapsedMs, requestsPerMinute: settings.requestsPerMinute,
            maxInflight: settings.maxInflight, minSpacingMs: settings.minSpacingMs,
            max429Retries: settings.max429Retries, backoffBaseMs: settings.backoffBaseMs,
            backoffMaxMs: settings.backoffMaxMs, pollIntervalMs: settings.pollIntervalMs, windowMs: settings.windowMs },
          attempts: lifecycleAttempts.map(item => ({ ...item, outcome: item.outcome === "SUBMITTED" ? "OUTCOME_UNKNOWN" : item.outcome })),
          possibleAttempts: possibleAttempts.map(item => ({ ...item })),
          counts: { actualAcknowledgedHttpAttempts: lifecycleAttempts.length,
            possibleSubmissionHttpAttempts: possibleAttempts.length, chargedHttpAttempts: chargedAttemptCount() },
          reservations: reservations.filter(item => ["RESERVED_NOT_SUBMITTED", "SUBMISSION_UNKNOWN"].includes(item.state))
            .map(item => ({ ...item })),
          activeReservations: reservations.filter(item => item.state === "RESERVED_NOT_SUBMITTED").map(item => ({ ...item })),
          terminalReservations: reservations.filter(item => item.state !== "RESERVED_NOT_SUBMITTED").map(item => ({ ...item })),
          snapshot: snapshotUnsafe(nowMs) };
      });
    },
  };
}

function serializeError(error) {
  return { name: error?.name === "AbortError" ? "AbortError" : "Error", message: "NIM limiter broker operation failed" };
}

function invokeBroker(method, args, broker) {
  if (method === "acquire") return broker.acquire(args);
  if (method === "start") return broker.start(args.id, args.context);
  if (method === "markInvoked") return broker.markInvoked(args.id, args.metadata);
  if (method === "cancelBeforeInvoke") return broker.cancelBeforeInvoke(args.id);
  if (method === "observe") return broker.observe(args.id, args);
  if (method === "release") return broker.release(args.id);
  if (method === "reconcile") return broker.reconcile();
  return broker.snapshot();
}

function respond(socket, request, broker) {
  const { id, method, args = {} } = request;
  if (!BROKER_METHODS.has(method)) {
    socket.end(JSON.stringify({ id, error: { name: "Error", message: "Unknown broker operation" } }) + "\n");
    return;
  }
  Promise.resolve(invokeBroker(method, args, broker)).then(result => {
    socket.end(JSON.stringify({ id, result }) + "\n");
  }, error => {
    socket.end(JSON.stringify({ id, error: serializeError(error) }) + "\n");
  });
}

export async function startNimHttpLimiterBroker({ settings = readNimLimiterSettings(), budget, directory, ...clockOptions } = {}) {
  const ownsDirectory = !directory;
  const brokerDirectory = directory || await mkdtemp(path.join(tmpdir(), "pi-nim-limit-"));
  const socketPath = path.join(brokerDirectory, "limiter.sock");
  const broker = createNimHttpLimiterBroker({ ...settings, ...budget, ...clockOptions });
  const server = createServer(socket => {
    let data = "";
    socket.setEncoding("utf8");
    socket.on("data", chunk => {
      data += chunk;
      const newline = data.indexOf("\n");
      if (newline < 0) return;
      const line = data.slice(0, newline);
      try { respond(socket, JSON.parse(line), broker); }
      catch { socket.end(JSON.stringify({ error: { name: "Error", message: "Invalid broker request" } }) + "\n"); }
    });
    socket.on("error", () => {});
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, resolve);
  });
  await chmod(socketPath, 0o600);
  return {
    socketPath,
    broker,
    async close() {
      await new Promise(resolve => server.close(() => resolve()));
      await rm(socketPath, { force: true });
      if (ownsDirectory) await rm(brokerDirectory, { recursive: true, force: true });
    },
  };
}

export function connectNimHttpLimiterBroker(socketPath) {
  if (typeof socketPath !== "string" || !socketPath) throw new Error("NIM limiter broker socket is missing");
  let sequence = 0;
  const call = (method, args = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const socket = connect(socketPath);
    let buffer = "";
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error);
      else resolve(result);
    };
    socket.setTimeout(5_000, () => finish(new Error("NIM limiter broker timed out")));
    socket.once("connect", () => socket.write(JSON.stringify({ id, method, args }) + "\n"));
    socket.on("data", chunk => {
      buffer += chunk.toString("utf8");
      const newline = buffer.indexOf("\n");
      if (newline < 0) return;
      let reply;
      try { reply = JSON.parse(buffer.slice(0, newline)); }
      catch { finish(new Error("NIM limiter broker returned invalid data")); return; }
      if (reply.id !== id) { finish(new Error("NIM limiter broker response identity changed")); return; }
      if (reply.error) {
        const error = new Error(reply.error.message || "NIM limiter broker failed");
        error.name = reply.error.name || "Error";
        finish(error);
      } else finish(null, reply.result);
    });
    socket.once("error", () => finish(new Error("NIM limiter broker is unavailable")));
    socket.once("end", () => {
      if (!settled) finish(new Error("NIM limiter broker closed without a response"));
    });
  });
  return Object.freeze({
    acquire: args => call("acquire", args),
    start: (id, context = {}) => call("start", { id, context }),
    markInvoked: (id, metadata = {}) => call("markInvoked", { id, metadata }),
    cancelBeforeInvoke: id => call("cancelBeforeInvoke", { id }),
    observe: (id, response) => call("observe", { id, ...response }),
    release: id => call("release", { id }),
    snapshot: () => call("snapshot"),
    reconcile: () => call("reconcile"),
  });
}

export function validateInheritedNimBrokerSnapshot(observed, { settings, budget, env } = {}) {
  const expectedStartedAt = Number(env?.PI_SWARM_RUN_STARTED_MONOTONIC_MS);
  const expected = {
    runId: env?.PI_SWARM_PARENT_RUN_ID,
    startedAtMonotonicMs: expectedStartedAt,
    maxHttpAttempts: budget?.maxHttpAttempts,
    maxElapsedMs: budget?.maxElapsedMs,
    maxRequestsPerMinute: settings?.requestsPerMinute,
    windowMs: settings?.windowMs,
    maxInflight: settings?.maxInflight,
    minSpacingMs: settings?.minSpacingMs,
    max429Retries: settings?.max429Retries,
    backoffBaseMs: settings?.backoffBaseMs,
    backoffMaxMs: settings?.backoffMaxMs,
    pollIntervalMs: settings?.pollIntervalMs,
  };
  const mismatched = Object.entries(expected).filter(([key, value]) => value === undefined
    || !Object.is(observed?.[key], value)).map(([key]) => key);
  if (!Number.isFinite(expectedStartedAt) || mismatched.length) {
    const error = new Error("Inherited NIM broker identity or settings do not match the verified run controller"
      + (mismatched.length ? ": " + mismatched.join(", ") : ""));
    error.code = "NIM_CONTROLLER_MISMATCH";
    throw error;
  }
  return true;
}

function requestUrl(input) {
  try {
    const value = input instanceof Request ? input.url : input instanceof URL ? input.href : String(input);
    return new URL(value);
  } catch {
    return null;
  }
}

function isNimRequest(input, context) {
  const url = requestUrl(input);
  if (!url || url.protocol !== "https:") return false;
  return url.hostname.toLowerCase() === NIM_HOST;
}

const IDENTITY_FIELDS = Object.freeze(["runId", "parentRunId", "taskSha256", "arm", "treeId", "role", "branchId",
  "revisionId", "sdkInvocationId", "sdkRetryOf", "guidanceSha256", "policySha256", "sourceSha256",
  "configurationSha256", "provider", "model", "api", "label"]);

function safeAttemptContext(context = {}) {
  const safe = {};
  for (const field of IDENTITY_FIELDS) {
    const value = context[field];
    if (typeof value === "string" && value.length > 0 && value.length <= 256) safe[field] = value;
  }
  return safe;
}

function replayableBody(body) {
  return body == null || typeof body === "string" || body instanceof ArrayBuffer
    || ArrayBuffer.isView(body) || body instanceof Blob || body instanceof URLSearchParams
    || (typeof FormData !== "undefined" && body instanceof FormData);
}

function copyResponseMetadata(source, target) {
  for (const name of ["url", "redirected", "type"]) {
    try { Object.defineProperty(target, name, { configurable: true, value: source[name] }); }
    catch { /* The standard Response fields remain usable if metadata is read-only. */ }
  }
  return target;
}

export function createNimHttpLimiter({ broker, fetchImpl = globalThis.fetch, settings = readNimLimiterSettings(), allowNimFetch = true,
  requireSdkContext = false, nowMonotonicMs = monotonicNowMs, wallNowMs = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  onEvent = () => {} } = {}) {
  if (!broker || typeof broker.acquire !== "function" || typeof broker.start !== "function") {
    throw new Error("NIM HTTP limiter requires a shared broker");
  }
  if (typeof fetchImpl !== "function") throw new Error("NIM HTTP limiter requires fetch");
  const contextStorage = new AsyncLocalStorage();

  async function emit(event) {
    const context = contextStorage.getStore() || {};
    const safeContext = { ...safeAttemptContext(context), label: typeof context.label === "string" ? context.label : "NIM HTTP" };
    const eventIdentity = safeAttemptContext(context);
    delete eventIdentity.label;
    await onEvent({ ...eventIdentity, ...event }, safeContext);
  }

  async function getPermit(signal) {
    const waitingSince = nowMonotonicMs();
    let lastQueuedReason = null;
    for (;;) {
      if (signal?.aborted) throw makeAbortError();
      const result = await broker.acquire({ pid: process.pid });
      if (signal?.aborted) {
        if (result.granted) await broker.release(result.id);
        throw makeAbortError();
      }
      if (result.granted) return { ...result, queueWaitMs: Math.max(0, nowMonotonicMs() - waitingSince) };
      if (result.terminal) {
        const error = new Error("NIM run transport denied: " + result.reason);
        error.code = result.reason === "deadline" ? "NIM_RUN_DEADLINE" : "NIM_RUN_ATTEMPT_LIMIT";
        throw error;
      }
      if (result.reason !== lastQueuedReason) {
        lastQueuedReason = result.reason;
        await emit({ type: "nim_http_queued", reason: result.reason, waitMs: Math.max(0, result.waitMs),
          requestsInWindow: (await broker.snapshot()).requestsInWindow,
          maxRequestsPerMinute: settings.requestsPerMinute, maxInflight: settings.maxInflight });
      }
      await sleepWithAbort(Math.max(1, Math.min(result.waitMs, settings.pollIntervalMs)), signal, sleep);
    }
  }

  async function startAttempt(permitId, signal, context) {
    for (;;) {
      if (signal?.aborted) throw makeAbortError();
      const result = await broker.start(permitId, context);
      if (result.started) return result;
      if (result.terminal) return result;
      await emit({ type: "nim_http_queued", reason: result.reason, waitMs: Math.max(0, result.waitMs),
        requestsInWindow: result.requestsInWindow ?? 0,
        maxRequestsPerMinute: settings.requestsPerMinute, maxInflight: settings.maxInflight });
      await sleepWithAbort(Math.max(1, Math.min(result.waitMs, settings.pollIntervalMs)), signal, sleep);
    }
  }

  async function fetchNim(input, init) {
    if (!allowNimFetch) {
      const error = new Error("Shared NIM broker socket is unavailable; native provider submission is blocked");
      error.code = "NIM_CONTROLLER_UNAVAILABLE";
      throw error;
    }
    // Build the effective request once so Request + init overrides survive a
    // retry. Standard request properties live on this template; nonstandard
    // transport options remain in init and are forwarded for every attempt.
    const requestTemplate = input instanceof Request ? new Request(input, init) : null;
    const callerSignal = init?.signal || requestTemplate?.signal;
    const runSignal = contextStorage.getStore()?.signal;
    const signal = callerSignal && runSignal && typeof AbortSignal.any === "function"
      ? AbortSignal.any([callerSignal, runSignal]) : callerSignal || runSignal;
    let retries = 0;
    let retryOfHttpAttemptId = null;
    const mayReplay = !!requestTemplate || replayableBody(init?.body);
    for (;;) {
      if (signal?.aborted) throw makeAbortError();
      const permit = await getPermit(signal);
      const attemptSignal = linkedAbortController(signal);
      const httpAttemptId = randomUUID();
      const safeContext = safeAttemptContext(contextStorage.getStore() || {});
      let releasePromise;
      let transferred = false;
      let nativeCallStarted = false;
      let settledResponse;
      let responseReceived;
      let trackedResponse;
      const release = () => releasePromise ||= (async () => {
        if (!nativeCallStarted && typeof broker.cancelBeforeInvoke === "function") {
          const cancellation = await broker.cancelBeforeInvoke(permit.id);
          if (cancellation.terminalReservation) await emit({ type: "nim_http_reservation_terminal",
            reservationId: cancellation.terminalReservation.reservationId,
            terminalReason: cancellation.terminalReservation.terminalReason,
            terminalAtMonotonicMs: cancellation.terminalReservation.terminalAtMonotonicMs });
        }
        const state = await broker.release(permit.id);
        if (state.terminalReservation) await emit({ type: "nim_http_reservation_terminal",
          reservationId: state.terminalReservation.reservationId,
          terminalReason: state.terminalReservation.terminalReason,
          terminalAtMonotonicMs: state.terminalReservation.terminalAtMonotonicMs });
        if (state.terminalAttempt) await emit({ type: "nim_http_attempt_terminal",
          httpAttemptId: state.terminalAttempt.httpAttemptId,
          retryOfHttpAttemptId: state.terminalAttempt.retryOfHttpAttemptId,
          outcome: state.terminalAttempt.outcome, status: state.terminalAttempt.status,
          terminalAtMonotonicMs: state.terminalAttempt.terminalAtMonotonicMs });
        return state;
      })().finally(attemptSignal.cleanup);
      try {
        await emit({ type: "nim_http_permit_granted", queueWaitMs: permit.queueWaitMs,
          inflight: permit.inflight, maxInflight: settings.maxInflight });
        const started = await startAttempt(permit.id, signal, { ...safeContext,
          preparedAtMonotonicMs: nowMonotonicMs(), httpAttemptId, retryOfHttpAttemptId });
        if (started.terminal) {
          const error = new Error("NIM run transport denied: " + started.reason);
          error.code = started.reason === "deadline" ? "NIM_RUN_DEADLINE" : "NIM_RUN_ATTEMPT_LIMIT";
          throw error;
        }
        if (signal?.aborted) throw makeAbortError();
        await emit({ type: "nim_http_attempt_reserved", httpAttemptId, retryOfHttpAttemptId,
          reservationId: started.reservationId, reservedAtMonotonicMs: started.reservedAtMonotonicMs,
          maxHttpAttempts: started.maxHttpAttempts, httpAttempts: started.httpAttempts });
        const attemptInput = requestTemplate ? requestTemplate.clone() : input;
        // The effective Request owns standard overrides (including the body).
        // Preserve custom native-fetch init options such as dispatcher/agent,
        // but do not replace a fresh Request clone's body with the source body.
        const attemptInit = { ...(init || {}), signal: attemptSignal.signal };
        attemptInit.redirect = "error";
        if (requestTemplate) delete attemptInit.body;
        await emit({ type: "nim_http_fetch_dispatching", httpAttemptId, retryOfHttpAttemptId,
          reservationId: started.reservationId, state: "DISPATCHING" });
        if (signal?.aborted) throw makeAbortError();
        const preDispatchNowMs = nowMonotonicMs();
        if (Number.isFinite(started.deadlineAtMonotonicMs) && preDispatchNowMs >= started.deadlineAtMonotonicMs) {
          const error = new Error("NIM run transport denied: deadline");
          error.code = "NIM_RUN_DEADLINE";
          throw error;
        }
        const invokedAtMs = preDispatchNowMs;
        let pendingResponse;
        nativeCallStarted = true;
        try { pendingResponse = fetchImpl(attemptInput, attemptInit); }
        catch (error) { pendingResponse = Promise.reject(error); }
        // Attach rejection handling before broker IPC or async logging can
        // yield, so a fast fetch rejection is never temporarily unhandled.
        settledResponse = Promise.resolve(pendingResponse).then(
          response => ({ response }), error => ({ error }));
        const invocation = await broker.markInvoked(permit.id, { invokedAtMs, httpAttemptId, retryOfHttpAttemptId,
          ...safeContext });
        await emit({ type: "nim_http_attempt_submitted", httpAttemptId, retryOfHttpAttemptId,
          reservedAtMonotonicMs: started.reservedAtMs,
          requestsInWindow: invocation.requestsInWindow, reservedInWindow: invocation.reservedInWindow,
          maxRequestsPerMinute: settings.requestsPerMinute });
        await emit({ type: "nim_http_fetch_invoked", httpAttemptId, retryOfHttpAttemptId,
          attempt: retries + 1, retry: retries > 0,
          invokedAtMonotonicMs: invocation.invokedAtMs, requestsInWindow: invocation.requestsInWindow,
          maxRequestsPerMinute: settings.requestsPerMinute, inflight: invocation.inflight,
          maxInflight: settings.maxInflight, queueWaitMs: permit.queueWaitMs });
        let response;
        try {
          const settled = await settledResponse;
          if (settled.error) throw settled.error;
          response = settled.response;
          responseReceived = response;
        } catch (error) {
          await broker.observe(permit.id, { status: null });
          await emit({ type: "nim_http_transport_error", attempt: retries + 1,
            errorType: error?.name === "AbortError" ? "AbortError" : "FetchError",
            errorCode: safeTransportErrorCode(error) });
          await release();
          throw error;
        }

        const retryAfterMs = response.status === 429
          ? parseRetryAfter(response.headers.get("retry-after"), wallNowMs()) : null;
        const observation = await broker.observe(permit.id, { status: response.status, retryAfterMs });
        await emit({ type: "nim_http_response", httpAttemptId, retryOfHttpAttemptId,
          attempt: retries + 1, status: response.status,
          requestsInWindow: observation.requestsInWindow, inflight: observation.inflight,
          retryAfterMs, backoffWaitMs: observation.backoffWaitMs,
          blockedUntilMs: observation.blockedUntilMs });

        trackedResponse = trackResponse(response, release, attemptSignal.signal);
        if (response.status === 429 && retries < settings.max429Retries && mayReplay) {
          retries++;
          retryOfHttpAttemptId = httpAttemptId;
          await trackedResponse.cancel("NIM rate-limit response will be retried");
          trackedResponse = null;
          await emit({ type: "nim_http_429_retry", retry: retries, max429Retries: settings.max429Retries,
            retryAfterMs, backoffWaitMs: observation.backoffWaitMs, requestsInWindow: observation.requestsInWindow });
          continue;
        }
        if (response.status === 429 && retries < settings.max429Retries && !mayReplay) {
          await emit({ type: "nim_http_429_retry_skipped", attempt: retries + 1, reason: "request_body_not_replayable" });
        }
        if (response.status >= 400) {
          const context = contextStorage.getStore();
          if (context?.sdkInvocationId) context.nativeHttpError = true;
        }
        transferred = true;
        return trackedResponse.response;
      } catch (error) {
        // If broker/logging fails after native fetch was invoked, stop transport
        // work and drain/cancel any response before releasing its in-flight slot.
        attemptSignal.abort(error);
        if (trackedResponse) {
          try { await trackedResponse.cancel(error); } catch { /* Preserve the original failure. */ }
        } else if (responseReceived) {
          try { await responseReceived.body?.cancel(error); } catch { /* Preserve the original failure. */ }
        } else if (settledResponse) {
          const settled = await settledResponse;
          if (settled.response) {
            try { await settled.response.body?.cancel(error); } catch { /* Preserve the original failure. */ }
          }
        }
        await release();
        throw error;
      } finally {
        if (!transferred) await release();
      }
    }
  }

  function fetch(input, init) {
    const context = contextStorage.getStore();
    if (requireSdkContext && !context?.sdkInvocationId) {
      const error = new Error("Untracked native HTTP is blocked while the Pi SDK transport controller is installed");
      error.code = "UNTRACKED_PROVIDER_ROUTE";
      return Promise.reject(error);
    }
    if (isNimRequest(input, context)) {
      if (context?.sdkInvocationId && !/^nvidia(?:-|$)/i.test(context.provider || "")) {
        context.unsupportedProviderRoute = true;
        const error = new Error("Configured SDK provider does not match the supported NVIDIA NIM route");
        error.code = "UNSUPPORTED_PROVIDER_ROUTE";
        return Promise.reject(error);
      }
      return fetchNim(input, init).catch(error => {
        if (context?.sdkInvocationId) context.nativeRequestFailed = true;
        throw error;
      });
    }
    {
      if (context?.provider || context?.sdkInvocationId) {
        context.unsupportedProviderRoute = true;
        const error = new Error("Native HTTP provider route is outside the supported NVIDIA NIM controller");
        error.code = "UNSUPPORTED_PROVIDER_ROUTE";
        return Promise.reject(error);
      }
      return fetchImpl(input, init);
    }
  }

  return Object.freeze({
    fetch,
    runWithContext(context, action) { return contextStorage.run(context || {}, action); },
    snapshot: () => broker.snapshot(),
    reconcile: () => broker.reconcile?.() || broker.snapshot(),
  });
}

function trackResponse(source, releasePermit, signal) {
  if (!source.body) {
    const response = copyResponseMetadata(source, new Response(null, {
      status: source.status, statusText: source.statusText, headers: source.headers,
    }));
    void releasePermit().catch(() => {});
    return { response, cancel: async () => {} };
  }
  const reader = source.body.getReader();
  let releasePromise;
  const release = () => releasePromise ||= releasePermit().finally(() => signal?.removeEventListener("abort", abort));
  const abort = () => {
    void reader.cancel(signal?.reason).catch(() => {}).then(release).catch(() => {});
  };
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        const { value, done } = await reader.read();
        if (done) {
          controller.close();
          await release();
        } else controller.enqueue(value);
      } catch (error) {
        controller.error(error);
        await release();
      }
    },
    async cancel(reason) {
      try { await reader.cancel(reason); }
      finally { await release(); }
    },
  });
  if (signal) {
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  }
  const response = copyResponseMetadata(source, new Response(stream, {
    status: source.status, statusText: source.statusText, headers: source.headers,
  }));
  return {
    response,
    async cancel(reason) {
      try { await response.body?.cancel(reason); }
      finally { await release(); }
    },
  };
}

export async function installNimHttpLimiter({ env = process.env, settings = readNimLimiterSettings(env), budget = readNimRunBudgetSettings(env),
  runId = null, startedAtMonotonicMs, onEvent = () => {} } = {}) {
  const originalFetch = globalThis.fetch;
  let server = null;
  let broker;
  let owner = false;
  let socketAvailable = false;
  let socketUnavailableCode = null;
  const inheritedSocket = env[NIM_LIMITER_SOCKET_ENV];
  const hasOwnerToken = typeof env.PI_SWARM_RUN_OWNER_TOKEN === "string" && env.PI_SWARM_RUN_OWNER_TOKEN.length > 0;
  const hasOwnerPath = typeof env.PI_SWARM_RUN_LOCK_PATH === "string" && env.PI_SWARM_RUN_LOCK_PATH.length > 0;
  if (hasOwnerToken !== hasOwnerPath) throw new Error("Inherited NIM transport requires both owner-lock path and token");
  if ((hasOwnerToken || hasOwnerPath) && !inheritedSocket) {
    throw new Error("Inherited NIM owner lease requires its shared broker socket; a fresh controller is not allowed");
  }
  if (inheritedSocket && !(hasOwnerToken && hasOwnerPath)) {
    throw new Error("Inherited NIM broker socket has no verified owner-lock lease");
  }
  if (inheritedSocket) {
    broker = connectNimHttpLimiterBroker(inheritedSocket);
    const observed = await broker.snapshot();
    validateInheritedNimBrokerSnapshot(observed, { settings, budget, env });
    socketAvailable = true;
  }
  else {
    try {
      server = await startNimHttpLimiterBroker({ settings, budget, runId, startedAtMonotonicMs });
      broker = server.broker;
      env[NIM_LIMITER_SOCKET_ENV] = server.socketPath;
      owner = true;
      socketAvailable = true;
    } catch (error) {
      if (hasOwnerToken || hasOwnerPath) throw new Error("Inherited NIM controller is unavailable; child transport cannot safely start");
      socketUnavailableCode = /^[A-Z0-9_]{2,40}$/.test(error?.code || "") ? error.code : "UNKNOWN";
      broker = createNimHttpLimiterBroker({ ...settings, ...budget, runId, startedAtMonotonicMs });
    }
  }
  const limiter = createNimHttpLimiter({ broker, settings, fetchImpl: originalFetch,
    allowNimFetch: socketAvailable, requireSdkContext: true, onEvent });
  globalThis.fetch = limiter.fetch;
  return {
    limiter,
    broker,
    owner,
    socketAvailable,
    socketUnavailableCode,
    budget,
    async close() {
      if (globalThis.fetch === limiter.fetch) globalThis.fetch = originalFetch;
      if (owner) {
        if (env[NIM_LIMITER_SOCKET_ENV] === server.socketPath) delete env[NIM_LIMITER_SOCKET_ENV];
        await server.close();
      }
    },
  };
}

async function readBootId() {
  try { return (await readFile("/proc/sys/kernel/random/boot_id", "utf8")).trim(); }
  catch { return null; }
}

export function parseProcStatIdentity(statText) {
  if (typeof statText !== "string") return null;
  const closing = statText.lastIndexOf(")");
  if (closing < 0) return null;
  const fields = statText.slice(closing + 2).trim().split(/\s+/);
  if (["Z", "X", "x"].includes(fields[0])) return null;
  const startTicks = fields[19]; // /proc stat field 22; fields here start with original field 3.
  return /^\d+$/.test(startTicks || "") ? startTicks : null;
}

async function processStartIdentity(pid = process.pid) {
  try {
    const statText = await readFile(`/proc/${pid}/stat`, "utf8");
    return parseProcStatIdentity(statText);
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ESRCH") return null;
    throw error;
  }
}

async function readLockRecord(lockPath) {
  try {
    const [bytes, info] = await Promise.all([readFile(lockPath, "utf8"), stat(lockPath)]);
    const record = JSON.parse(bytes);
    if (record?.schemaVersion !== 1 || typeof record.ownerToken !== "string" || !Number.isSafeInteger(record.pid)
      || typeof record.hostname !== "string" || typeof record.bootId !== "string"
      || typeof record.processStartTime !== "string") throw new Error("NIM owner lock record is malformed");
    return { record, dev: info.dev, ino: info.ino };
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function claimReaper(lockPath) {
  const claimPath = lockPath + ".reclaim";
  let handle;
  try { handle = await open(claimPath, "wx", 0o600); }
  catch (error) {
    if (error?.code === "EEXIST") throw new Error("NIM owner lock is held or ownership recovery is already in progress");
    throw error;
  }
  const token = randomUUID();
  await handle.writeFile(JSON.stringify({ schemaVersion: 1, token, pid: process.pid }) + "\n");
  await handle.close();
  return async () => {
    try {
      const claim = JSON.parse(await readFile(claimPath, "utf8"));
      if (claim?.token === token) await unlink(claimPath);
    } catch (error) { if (error?.code !== "ENOENT") throw error; }
  };
}

async function publishLockRecord(lockPath, record) {
  const temporary = `${lockPath}.${record.pid}.${record.ownerToken}.tmp`;
  const handle = await open(temporary, "wx", 0o600);
  try {
    await handle.writeFile(JSON.stringify(record) + "\n");
    await handle.sync();
  } finally { await handle.close(); }
  try {
    await link(temporary, lockPath);
    return true;
  } catch (error) {
    if (error?.code === "EEXIST") return false;
    throw error;
  } finally { await unlink(temporary).catch(() => {}); }
}

async function ownerIsProvenStale(record, currentBootId, currentHost) {
  if (record.hostname !== currentHost) return false;
  if (!currentBootId || !record.bootId) return false;
  if (record.bootId !== currentBootId) return true;
  const observedStart = await processStartIdentity(record.pid);
  if (observedStart === null) return true;
  return observedStart !== record.processStartTime;
}

export async function acquireNimRunLock({ lockPath, runId = randomUUID() } = {}) {
  if (typeof lockPath !== "string" || !path.isAbsolute(lockPath)) throw new Error("NIM owner lock requires an absolute path");
  const bootId = await readBootId();
  if (!bootId) throw new Error("NIM owner lock cannot verify the local boot identity");
  const record = { schemaVersion: 1, ownerToken: randomUUID(), runId, pid: process.pid,
    hostname: hostname(), bootId, processStartTime: await processStartIdentity(), createdAt: new Date().toISOString() };
  if (!record.processStartTime) throw new Error("NIM owner lock cannot verify this process identity");
  const parent = path.dirname(lockPath);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  if (await publishLockRecord(lockPath, record)) return makeOwnerLease(lockPath, record);

  const releaseReaper = await claimReaper(lockPath);
  try {
    const existing = await readLockRecord(lockPath);
    if (!existing) {
      if (await publishLockRecord(lockPath, record)) return makeOwnerLease(lockPath, record);
      throw new Error("NIM owner lock changed while acquiring; retry in a new run");
    }
    if (!(await ownerIsProvenStale(existing.record, bootId, hostname()))) {
      throw new Error("Another Pi Swarm run owns the local NIM transport lock");
    }
    const latest = await readLockRecord(lockPath);
    if (!latest || latest.dev !== existing.dev || latest.ino !== existing.ino
      || latest.record.ownerToken !== existing.record.ownerToken) {
      throw new Error("NIM owner lock changed during stale-owner verification; recovery failed closed");
    }
    const quarantine = `${lockPath}.stale.${existing.record.ownerToken}.${randomUUID()}`;
    await rename(lockPath, quarantine);
    const moved = await readLockRecord(quarantine);
    if (moved?.record.ownerToken !== existing.record.ownerToken) {
      throw new Error("NIM stale-owner quarantine identity changed; recovery failed closed");
    }
    await rm(quarantine, { force: true });
    if (!(await publishLockRecord(lockPath, record))) {
      throw new Error("A new NIM owner won the stale-lock recovery race; current run stopped");
    }
    return makeOwnerLease(lockPath, record);
  } finally { await releaseReaper(); }
}

function makeOwnerLease(lockPath, record) {
  let released = false;
  return Object.freeze({ lockPath, ownerToken: record.ownerToken, runId: record.runId,
    metadata: Object.freeze({ ...record }),
    async release() {
      if (released) return;
      const releaseReaper = await claimReaper(lockPath);
      try {
        const current = await readLockRecord(lockPath);
        if (!current || current.record.ownerToken !== record.ownerToken || current.record.pid !== record.pid
          || current.record.processStartTime !== record.processStartTime) {
          throw new Error("NIM owner lock identity changed; refusing to remove another owner's lock");
        }
        const recheck = await readLockRecord(lockPath);
        if (!recheck || recheck.dev !== current.dev || recheck.ino !== current.ino
          || recheck.record.ownerToken !== record.ownerToken) {
          throw new Error("NIM owner lock changed during release; refusing unsafe cleanup");
        }
        await unlink(lockPath);
        released = true;
      } finally { await releaseReaper(); }
    },
  });
}

export async function verifyNimRunLockJoin({ lockPath, ownerToken } = {}) {
  if (typeof lockPath !== "string" || !path.isAbsolute(lockPath) || typeof ownerToken !== "string") {
    throw new Error("Inherited NIM run lock identity is missing");
  }
  const current = await readLockRecord(lockPath);
  if (!current || current.record.ownerToken !== ownerToken) throw new Error("Inherited NIM run lock owner token does not match");
  if (!(await processIsAlive(current.record.pid)) || await processStartIdentity(current.record.pid) !== current.record.processStartTime) {
    throw new Error("Inherited NIM run lock owner process is no longer live");
  }
  return Object.freeze({ lockPath, ownerToken, runId: current.record.runId, ownerPid: current.record.pid });
}

export function disablePiSdkRetries(settingsManager) {
  if (!settingsManager || typeof settingsManager.getRetrySettings !== "function"
    || typeof settingsManager.getProviderRetrySettings !== "function") {
    throw new Error("Pi SDK settings manager does not expose retry settings");
  }
  const agentSettings = settingsManager.getRetrySettings();
  const providerSettings = settingsManager.getProviderRetrySettings();
  settingsManager.getRetrySettings = () => ({ ...agentSettings, enabled: false, maxRetries: 0 });
  settingsManager.getProviderRetrySettings = () => ({ ...providerSettings, maxRetries: 0 });
  return settingsManager;
}

export function isNimModel(model) {
  if (!model || typeof model !== "object") return false;
  if (/^nvidia(?:-|$)/i.test(model.provider || "")) return true;
  try { return new URL(model.baseUrl || model.baseURL).hostname.toLowerCase() === NIM_HOST; }
  catch { return false; }
}

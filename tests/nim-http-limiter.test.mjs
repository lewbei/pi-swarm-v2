import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import {
  createNimHttpLimiter,
  createNimHttpLimiterBroker,
  disablePiSdkRetries,
  parseRetryAfter,
  readNimLimiterSettings,
  startNimHttpLimiterBroker,
} from "../pi_swarm.mjs";

const NIM_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const settings = (overrides = {}) => ({
  requestsPerMinute: 10,
  maxInflight: 1,
  max429Retries: 1,
  backoffBaseMs: 0,
  backoffMaxMs: 0,
  pollIntervalMs: 2,
  windowMs: 60_000,
  minSpacingMs: 0,
  ...overrides,
});

function pendingBody() {
  return new ReadableStream({
    start() {},
    cancel() {},
  });
}

test("NIM limiter defaults are configurable and reject invalid limits", () => {
  assert.deepEqual(readNimLimiterSettings({}), {
    requestsPerMinute: 10,
    maxInflight: 1,
    max429Retries: 3,
    backoffBaseMs: 1000,
    backoffMaxMs: 30_000,
    pollIntervalMs: 25,
    windowMs: 60_000,
    minSpacingMs: 6_000,
  });
  assert.deepEqual(readNimLimiterSettings({
    PI_SWARM_NIM_REQUESTS_PER_MINUTE: "6",
    PI_SWARM_NIM_MAX_INFLIGHT: "2",
    PI_SWARM_NIM_MAX_429_RETRIES: "0",
    PI_SWARM_NIM_BACKOFF_BASE_MS: "25",
    PI_SWARM_NIM_BACKOFF_MAX_MS: "100",
  }), {
    requestsPerMinute: 6,
    maxInflight: 2,
    max429Retries: 0,
    backoffBaseMs: 25,
    backoffMaxMs: 100,
    pollIntervalMs: 25,
    windowMs: 60_000,
    minSpacingMs: 6_000,
  });
  assert.throws(() => readNimLimiterSettings({ PI_SWARM_NIM_MAX_INFLIGHT: "0" }), /MAX_INFLIGHT/);
  assert.throws(() => readNimLimiterSettings({ PI_SWARM_NIM_MAX_429_RETRIES: "-1" }), /MAX_429_RETRIES/);
});

test("Retry-After accepts seconds and HTTP dates without the exponential cap shortening it", async () => {
  const wallNow = 1_800_000_000_000;
  assert.equal(parseRetryAfter("1.25", wallNow), 1250);
  assert.equal(parseRetryAfter(new Date(wallNow + 2500).toUTCString(), wallNow), 2000);
  assert.equal(parseRetryAfter("yesterday", wallNow), null);

  const broker = createNimHttpLimiterBroker({
    ...settings({ backoffBaseMs: 10, backoffMaxMs: 20 }),
    nowMonotonicMs: () => 100,
    wallNowMs: () => wallNow,
    random: () => 0,
  });
  const permit = await broker.acquire({ pid: process.pid });
  await broker.start(permit.id);
  await broker.markInvoked(permit.id, 100);
  const cooldown = await broker.observe(permit.id, { status: 429, retryAfterMs: 5000 });
  assert.equal(cooldown.retryAfterMs, 5000);
  assert.ok(cooldown.backoffWaitMs >= 5000);
  assert.ok(cooldown.blockedUntilMs >= 5100);
  await broker.release(permit.id);
});

test("exponential backoff and reset are shared across role clients", async () => {
  let now = 1_000;
  const shared = createNimHttpLimiterBroker({ ...settings({ max429Retries: 0,
    backoffBaseMs: 100, backoffMaxMs: 150, pollIntervalMs: 10 }),
  nowMonotonicMs: () => now, wallNowMs: () => 1_800_000_000_000, random: () => 0.99 });
  const waits = [];
  const client = (label, status) => {
    const limiter = createNimHttpLimiter({ broker: shared,
      settings: settings({ max429Retries: 0, backoffBaseMs: 100, backoffMaxMs: 150, pollIntervalMs: 10 }),
      nowMonotonicMs: () => now, sleep: async ms => { now += ms; },
      onEvent: event => { if (event.type === "nim_http_response") waits.push(event.backoffWaitMs); },
      fetchImpl: async () => new Response(status === 429 ? "limited" : "ok", { status,
        headers: status === 429 ? { "retry-after": "0" } : {} })
    });
    return { fetch: (...args) => limiter.runWithContext({ label, provider: "nvidia-diffusiongemma" },
      () => limiter.fetch(...args)) };
  };
  const first = await client("planner", 429);
  await (await first.fetch(NIM_URL)).text();
  const second = await client("worker", 429);
  await (await second.fetch(NIM_URL)).text();
  const success = await client("verifier", 200);
  await (await success.fetch(NIM_URL)).text();
  const afterReset = await client("proposal", 429);
  await (await afterReset.fetch(NIM_URL)).text();
  assert.deepEqual(waits, [99, 149, 0, 99]);
});

test("each bounded 429 retry is a new shared rate admission for every role", async () => {
  let now = 0;
  const broker = createNimHttpLimiterBroker({
    ...settings({ requestsPerMinute: 2, windowMs: 80 }),
    nowMonotonicMs: () => now,
    wallNowMs: () => 1_800_000_000_000,
    random: () => 0,
  });
  const events = [];
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (calls.length === 1) return new Response("limited", { status: 429, headers: { "retry-after": "0" } });
    return new Response("ok", { status: 200 });
  };
  const limiter = createNimHttpLimiter({ broker, fetchImpl, settings: settings({ requestsPerMinute: 2, windowMs: 80 }),
    nowMonotonicMs: () => now, sleep: async ms => { now += ms; }, onEvent: event => events.push(event) });

  const worker = limiter.runWithContext({ label: "T1/A/A1 worker", provider: "nvidia-diffusiongemma" }, async () =>
    (await limiter.fetch(NIM_URL)).text());
  const verifier = limiter.runWithContext({ label: "T1/A/A1 verifier", provider: "nvidia-diffusiongemma" }, async () =>
    (await limiter.fetch(NIM_URL)).text());
  assert.deepEqual(await Promise.all([worker, verifier]), ["ok", "ok"]);
  assert.equal(calls.length, 3, "one initial request, one bounded retry, then the other role's request");
  const attempts = events.filter(event => event.type === "nim_http_fetch_invoked");
  assert.deepEqual(attempts.map(event => event.requestsInWindow), [1, 2, 2]);
  assert.equal(events.filter(event => event.type === "nim_http_429_retry").length, 1);
  assert.ok(events.some(event => event.type === "nim_http_queued" && event.reason === "rate"));
});

test("exhausted 429 retries stop at the configured total and non-429 failures do not retry", async () => {
  let calls = 0;
  const broker = createNimHttpLimiterBroker(settings({ maxInflight: 2 }));
  const limiter = createNimHttpLimiter({ broker, settings: settings({ max429Retries: 2 }),
    fetchImpl: async () => { calls++; return new Response("limited", { status: 429, headers: { "retry-after": "0" } }); } });
  const finalResponse = await limiter.fetch(NIM_URL);
  assert.equal(finalResponse.status, 429);
  assert.equal(calls, 3, "the initial request plus two retries are the exact bound");
  await finalResponse.body.cancel();

  calls = 0;
  const non429 = createNimHttpLimiter({ broker: createNimHttpLimiterBroker(settings()),
    settings: settings({ max429Retries: 4 }), fetchImpl: async () => {
      calls++;
      return new Response("unavailable", { status: 503 });
    } });
  const response = await non429.fetch(NIM_URL);
  assert.equal(response.status, 503);
  await response.text();
  assert.equal(calls, 1, "the limiter retries 429 only");
});

test("Request init overrides and native transport options survive bounded replay", async () => {
  const broker = createNimHttpLimiterBroker(settings());
  const dispatcher = { offlineMarker: true };
  const caller = new AbortController();
  const original = new Request(NIM_URL, { method: "PUT", headers: { "x-original": "discarded" }, body: "old-body" });
  const inputInit = { method: "POST", headers: { "x-effective": "yes", "content-type": "text/plain" },
    body: "effective-body", signal: caller.signal, dispatcher };
  const observed = [];
  const limiter = createNimHttpLimiter({ broker, settings: settings(), fetchImpl: async (input, init) => {
    observed.push({ method: input.method, headers: [...input.headers], body: await input.clone().text(),
      inputSignal: input.signal, initSignal: init.signal, initBodyPresent: Object.hasOwn(init, "body"),
      dispatcher: init.dispatcher });
    return observed.length === 1
      ? new Response("limited", { status: 429, headers: { "retry-after": "0" } })
      : new Response("done");
  } });

  const response = await limiter.fetch(original, inputInit);
  assert.equal(await response.text(), "done");
  assert.equal(observed.length, 2);
  assert.ok(observed.every(item => item.method === "POST"));
  assert.ok(observed.every(item => item.body === "effective-body"));
  assert.ok(observed.every(item => Object.fromEntries(item.headers)["x-effective"] === "yes"));
  assert.ok(observed.every(item => Object.fromEntries(item.headers)["x-original"] === undefined
    && item.dispatcher === dispatcher));
  assert.ok(observed.every(item => !item.initBodyPresent), "effective Request body is cloned, not reused from init");
  assert.ok(observed.every(item => item.initSignal !== caller.signal));
});

test("aborting while queued releases no extra fetch slot", async () => {
  const broker = createNimHttpLimiterBroker(settings());
  let calls = 0;
  const limiter = createNimHttpLimiter({ broker, settings: settings(), fetchImpl: async () => {
    calls++;
    return calls === 1 ? new Response(pendingBody()) : new Response("unexpected");
  } });
  const first = await limiter.fetch(NIM_URL);
  const controller = new AbortController();
  const waiting = limiter.fetch(NIM_URL, { signal: controller.signal });
  await delay(10);
  controller.abort();
  await assert.rejects(waiting, { name: "AbortError" });
  await first.body.cancel();
  assert.equal(calls, 1);
  assert.equal((await broker.snapshot()).inflight, 0);
});

test("aborting during shared retry cooldown stops replay but preserves the cooldown", async () => {
  let now = 0;
  const broker = createNimHttpLimiterBroker({ ...settings(), nowMonotonicMs: () => now,
    wallNowMs: () => 1_800_000_000_000, random: () => 0 });
  const controller = new AbortController();
  let calls = 0;
  const limiter = createNimHttpLimiter({ broker, settings: settings({ backoffBaseMs: 10, backoffMaxMs: 10 }),
    nowMonotonicMs: () => now, sleep: async ms => { now += ms; },
    onEvent: event => { if (event.type === "nim_http_429_retry") controller.abort(); },
    fetchImpl: async () => { calls++; return new Response("limited", { status: 429,
      headers: { "retry-after": "0.1" } }); } });
  await assert.rejects(limiter.fetch(NIM_URL, { signal: controller.signal }), { name: "AbortError" });
  assert.equal(calls, 1);
  assert.ok((await broker.snapshot()).blockedUntilMs >= 100);
  assert.equal((await broker.snapshot()).inflight, 0);
});

test("Request plus init overrides remain intact when its 429 retry is aborted", async () => {
  const broker = createNimHttpLimiterBroker({ ...settings(), wallNowMs: () => 1_800_000_000_000,
    random: () => 0 });
  const controller = new AbortController();
  const source = new Request(NIM_URL, { method: "PUT", headers: { "x-source": "discarded" }, body: "source-body" });
  const init = { method: "POST", headers: { "x-effective": "yes", "content-type": "text/plain" },
    body: "effective-body", signal: controller.signal, agent: { marker: true } };
  const requests = [];
  const limiter = createNimHttpLimiter({ broker, settings: settings(),
    onEvent: event => { if (event.type === "nim_http_429_retry") controller.abort(); },
    fetchImpl: async (input, requestInit) => {
      requests.push({ method: input.method, headers: [...input.headers], body: await input.clone().text(),
        signal: requestInit.signal, agent: requestInit.agent });
      return new Response("limited", { status: 429, headers: { "retry-after": "0.1" } });
    } });
  await assert.rejects(limiter.fetch(source, init), { name: "AbortError" });
  assert.equal(requests.length, 1, "aborting after the first 429 prevents replay");
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].body, "effective-body");
  assert.equal(Object.fromEntries(requests[0].headers)["x-effective"], "yes");
  assert.equal(Object.fromEntries(requests[0].headers)["x-source"], undefined);
  assert.deepEqual(requests[0].agent, init.agent);
  assert.notEqual(requests[0].signal, controller.signal);
  assert.ok((await broker.snapshot()).blockedUntilMs > 0);
  assert.equal((await broker.snapshot()).inflight, 0);
});

test("SDK retry loops are disabled on the per-session settings instance", () => {
  const settingsManager = {
    getRetrySettings: () => ({ enabled: true, maxRetries: 3, delay: 25 }),
    getProviderRetrySettings: () => ({ maxRetries: 7, maxRetryDelayMs: 1_000 }),
  };
  assert.equal(disablePiSdkRetries(settingsManager), settingsManager);
  assert.deepEqual(settingsManager.getRetrySettings(), { enabled: false, maxRetries: 0, delay: 25 });
  assert.deepEqual(settingsManager.getProviderRetrySettings(), { maxRetries: 0, maxRetryDelayMs: 1_000 });
});

test("fast fetch rejection is observed before delayed log callbacks", async () => {
  const broker = createNimHttpLimiterBroker(settings());
  let unhandled = null;
  const captureUnhandled = error => { unhandled = error; };
  process.on("unhandledRejection", captureUnhandled);
  const limiter = createNimHttpLimiter({ broker, settings: settings(),
    onEvent: async event => { if (event.type === "nim_http_attempt_submitted") await delay(15); },
    fetchImpl: () => Promise.reject(new Error("offline fetch fixture")) });
  try {
    await assert.rejects(limiter.fetch(NIM_URL), /offline fetch fixture/);
    await delay(20);
    assert.equal(unhandled, null);
    assert.equal((await broker.snapshot()).inflight, 0);
  } finally {
    process.off("unhandledRejection", captureUnhandled);
  }
});

test("rate accounting timestamps the synchronous native fetch call before delayed logging", async () => {
  let now = 0;
  const broker = createNimHttpLimiterBroker({ ...settings({ requestsPerMinute: 1, windowMs: 100 }),
    nowMonotonicMs: () => now });
  const fetchAt = [];
  let invocationEvents = 0;
  const limiter = createNimHttpLimiter({ broker, settings: settings({ requestsPerMinute: 1, windowMs: 100 }),
    nowMonotonicMs: () => now,
    sleep: async ms => { now += ms; },
    onEvent: event => {
      if (event.type === "nim_http_attempt_submitted" && ++invocationEvents === 1) now = 99;
    },
    fetchImpl: async () => { fetchAt.push(now); return new Response("ok"); } });
  await (await limiter.fetch(NIM_URL)).text();
  await (await limiter.fetch(NIM_URL)).text();
  assert.deepEqual(fetchAt, [0, 100], "delayed post-dispatch logging cannot make physical calls look older");
});

test("a failed log sink cancels an invoked fetch before releasing its permit", async () => {
  const broker = createNimHttpLimiterBroker(settings());
  let fetchAborted = false;
  const limiter = createNimHttpLimiter({ broker, settings: settings(),
    onEvent: async event => { if (event.type === "nim_http_attempt_submitted") throw new Error("offline log sink"); },
    fetchImpl: (_input, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        fetchAborted = true;
        reject(Object.assign(new Error("aborted fake fetch"), { name: "AbortError" }));
      }, { once: true });
    }) });
  await assert.rejects(limiter.fetch(NIM_URL), /offline log sink/);
  assert.equal(fetchAborted, true);
  assert.equal((await broker.snapshot()).inflight, 0);

  const beforeDispatchBroker = createNimHttpLimiterBroker(settings());
  let calls = 0;
  const beforeDispatch = createNimHttpLimiter({ broker: beforeDispatchBroker, settings: settings(),
    onEvent: async event => { if (event.type === "nim_http_permit_granted") throw new Error("offline early log sink"); },
    fetchImpl: async () => { calls++; return new Response("unexpected"); } });
  await assert.rejects(beforeDispatch.fetch(NIM_URL), /offline early log sink/);
  assert.equal(calls, 0);
  assert.equal((await beforeDispatchBroker.snapshot()).inflight, 0,
    "a failed pre-dispatch log callback also releases its newly granted permit");
});

test("a streaming response holds the shared in-flight slot through EOF or cancellation", async () => {
  const broker = createNimHttpLimiterBroker(settings());
  let calls = 0;
  const limiter = createNimHttpLimiter({ broker, settings: settings(), fetchImpl: async () => {
    calls++;
    return calls === 1 ? new Response(pendingBody(), { status: 200 }) : new Response("second", { status: 200 });
  } });

  const first = await limiter.fetch(NIM_URL);
  const secondPending = limiter.fetch(NIM_URL);
  await delay(15);
  assert.equal(calls, 1, "headers do not release the in-flight permit");
  await first.body.cancel("fixture cancellation");
  const second = await secondPending;
  assert.equal(await second.text(), "second");
  assert.equal(calls, 2);
  assert.equal((await broker.snapshot()).inflight, 0);
});

test("429 cooldown survives exhausted retries and cancellation and gates other roles", async () => {
  let now = 0;
  const broker = createNimHttpLimiterBroker({
    ...settings({ max429Retries: 0, backoffBaseMs: 1, backoffMaxMs: 1 }),
    nowMonotonicMs: () => now,
    wallNowMs: () => 1_800_000_000_000,
    random: () => 0,
  });
  const events = [];
  const limiter = createNimHttpLimiter({ broker, settings: settings({ max429Retries: 0 }),
    nowMonotonicMs: () => now, sleep: async ms => { now += ms; }, onEvent: event => events.push(event),
    fetchImpl: async () => new Response(pendingBody(), { status: 429, headers: { "retry-after": "0.05" } }) });

  const limited = await limiter.runWithContext({ label: "planner", provider: "nvidia-diffusiongemma" }, () => limiter.fetch(NIM_URL));
  assert.equal(limited.status, 429);
  await limited.body.cancel("caller cancelled terminal response");
  const state = await broker.snapshot();
  assert.equal(state.inflight, 0);
  assert.ok(state.blockedUntilMs - now >= 50, "cancelling the response cannot clear Retry-After cooldown");

  let secondStarted = false;
  const next = createNimHttpLimiter({ broker, settings: settings({ max429Retries: 0 }), nowMonotonicMs: () => now,
    sleep: async ms => { now += now === 0 ? Math.max(0, ms - 1) : ms; },
    fetchImpl: async () => { secondStarted = true; assert.ok(now >= 50); return new Response("ok"); } });
  const response = await next.runWithContext({ label: "verifier", provider: "nvidia-diffusiongemma" }, () => next.fetch(NIM_URL));
  assert.equal(secondStarted, true);
  assert.ok(events.some(event => event.type === "nim_http_response" && event.status === 429));
  await response.text();
});

test("early timer wake rechecks the monotonic deadline before invoking fetch", async () => {
  let now = 0;
  const broker = createNimHttpLimiterBroker({
    ...settings({ requestsPerMinute: 1, windowMs: 100 }),
    nowMonotonicMs: () => now,
    wallNowMs: () => 1_800_000_000_000,
  });
  let fetchCalls = 0;
  const firstLimiter = createNimHttpLimiter({ broker, settings: settings({ requestsPerMinute: 1, windowMs: 100 }),
    nowMonotonicMs: () => now, fetchImpl: async () => { fetchCalls++; return new Response("first"); } });
  await (await firstLimiter.fetch(NIM_URL)).text();

  const sleeps = [];
  const secondLimiter = createNimHttpLimiter({ broker, settings: settings({ requestsPerMinute: 1, windowMs: 100, pollIntervalMs: 1000 }),
    nowMonotonicMs: () => now,
    sleep: async ms => { sleeps.push(ms); now += sleeps.length === 1 ? Math.max(0, ms - 1) : ms; },
    fetchImpl: async () => { fetchCalls++; return new Response("second"); } });
  await (await secondLimiter.fetch(NIM_URL)).text();
  assert.deepEqual(sleeps.slice(0, 2), [100, 1], "the first early wake must be denied and rechecked");
  assert.equal(fetchCalls, 2);
  assert.ok(now >= 100);
});

test("separate development child processes share one broker and request counter", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-nim-limiter-test-"));
  let owner;
  try {
    owner = await startNimHttpLimiterBroker({ settings: settings({ maxInflight: 1 }) , directory });
    const script = path.resolve("tests/fixtures/nim-limiter-child.mjs");
    const env = { ...process.env, PI_SWARM_NIM_LIMITER_SOCKET: owner.socketPath,
      PI_SWARM_NIM_REQUESTS_PER_MINUTE: "10", PI_SWARM_NIM_MAX_INFLIGHT: "1",
      PI_SWARM_NIM_MAX_429_RETRIES: "0" };
    const runChild = () => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [script], { cwd: process.cwd(), env, stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "", stderr = "";
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("offline child timed out after 10s"));
      }, 10_000);
      child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
      child.stdout.on("data", chunk => stdout += chunk); child.stderr.on("data", chunk => stderr += chunk);
      child.once("error", error => { clearTimeout(timer); reject(error); });
      child.once("close", code => {
        clearTimeout(timer);
        if (code !== 0) return reject(new Error("offline child failed: " + stderr + stdout));
        try { resolve(JSON.parse(stdout.trim())); }
        catch (error) { reject(new Error(`offline child returned invalid JSON: ${error.message}; stderr=${stderr}`)); }
      });
    });
    const [first, second] = await Promise.all([runChild(), runChild()]);
    const starts = [first, second].map(result => result.events.find(event => event.type === "nim_http_fetch_invoked"));
    assert.deepEqual(starts.map(event => event.requestsInWindow).sort(), [1, 2]);
    assert.ok(starts.every(event => event.inflight === 1));
    assert.ok([first, second].every(result => result.body === "offline"));
    assert.ok(!JSON.stringify([first, second]).includes(NIM_URL), "request logs omit raw URLs");
  } finally {
    await owner?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("startAttempt deduplicates nim_http_queued across min-spacing poll ticks", async () => {
  let now = 0;
  const cfg = settings({ minSpacingMs: 100, pollIntervalMs: 10 });
  const broker = createNimHttpLimiterBroker({
    ...cfg,
    nowMonotonicMs: () => now,
    wallNowMs: () => 1_800_000_000_000,
  });
  const events = [];
  const limiter = createNimHttpLimiter({
    broker,
    settings: cfg,
    nowMonotonicMs: () => now,
    sleep: async ms => { now += ms; },
    onEvent: event => events.push(event),
    fetchImpl: async () => new Response("ok"),
  });
  await (await limiter.fetch(NIM_URL)).text();
  await (await limiter.fetch(NIM_URL)).text();
  const minSpacingEvents = events.filter(event => event.type === "nim_http_queued" && event.reason === "min-spacing");
  assert.equal(minSpacingEvents.length, 1, "min-spacing wait across 10 poll ticks must emit only one nim_http_queued event");
  assert.equal(now, 100);
});


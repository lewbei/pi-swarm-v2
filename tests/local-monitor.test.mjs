import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  buildSnapshot,
  createLocalMonitorServer,
  deriveStreamState,
  loadSnapshot,
  parseArgs,
  readBoundedJsonl,
  readOptionalJson,
  redactText,
  sanitizeForDisplay,
} from "../scripts/local-monitor-server.mjs";

const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "fixtures/local-monitor/synthetic");
const MONITOR_MODULE_URL = pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../scripts/local-monitor-server.mjs")).href;

function createFifo(t, fifoPath) {
  if (process.platform === "win32") {
    t.skip("POSIX FIFOs are unavailable on Windows");
    return false;
  }
  const result = spawnSync("mkfifo", [fifoPath], { encoding: "utf8" });
  if (result.error?.code === "ENOENT") {
    t.skip("mkfifo is unavailable on this system");
    return false;
  }
  assert.equal(result.status, 0, result.stderr || "mkfifo failed");
  return true;
}

function invokeReaderInChild(readerName, stateField, expectedState, fifoPath) {
  const source = `import { ${readerName} } from ${JSON.stringify(MONITOR_MODULE_URL)};\n`
    + `const result = await ${readerName}(process.env.PI_SWARM_FIFO_PATH);\n`
    + `if (result.${stateField} !== ${JSON.stringify(expectedState)}) process.exitCode = 1;\n`;
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const child = spawn(process.execPath, ["--input-type=module", "--eval", source], {
      env: { ...process.env, PI_SWARM_FIFO_PATH: fifoPath },
      stdio: "ignore",
    });
    child.once("error", finish);
    child.once("close", (code, signal) => {
      if (code !== 0) finish(new Error(`${readerName} child failed (code=${code}, signal=${signal})`));
      else finish();
    });
    timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error(`${readerName} did not return from a FIFO within 2 seconds`));
    }, 2000);
  });
}

async function assertFifoIsRejected(t, readerName, stateField, expectedState) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-monitor-fifo-"));
  const fifoPath = path.join(directory, "input.fifo");
  try {
    if (!createFifo(t, fifoPath)) return;
    await invokeReaderInChild(readerName, stateField, expectedState, fifoPath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function requestWithHost(port, host) {
  return new Promise((resolve, reject) => {
    const request = httpRequest({ hostname: "127.0.0.1", port, path: "/api/snapshot", headers: { host } }, response => {
      response.resume();
      response.once("end", () => resolve(response.statusCode));
    });
    request.once("error", reject);
    request.end();
  });
}

async function readFixture() {
  const [runText, eventsText, journalText, manifestText, accountingText] = await Promise.all([
    readFile(path.join(FIXTURE, "run.json"), "utf8"),
    readFile(path.join(FIXTURE, "events.jsonl"), "utf8"),
    readFile(path.join(FIXTURE, "attempt-journal.jsonl"), "utf8"),
    readFile(path.join(FIXTURE, "RUN_MANIFEST.json"), "utf8"),
    readFile(path.join(FIXTURE, "accounting.json"), "utf8"),
  ]);
  return {
    run: JSON.parse(runText),
    events: eventsText.trim().split("\n").map(JSON.parse),
    journal: journalText.trim().split("\n").map(JSON.parse),
    manifest: JSON.parse(manifestText),
    accounting: JSON.parse(accountingText),
  };
}

test("redaction removes auth headers, keys, bearer values, and environment fields", () => {
  const source = {
    headers: { Authorization: "Bearer fixture-secret-bearer", "Content-Type": "application/json" },
    api_key: "fixture-api-secret",
    NVIDIA_API_KEY: "nvapi-0123456789abcdefghijklmnop",
    environment: { PI_PROVIDER_TOKEN: "fixture-provider-secret" },
    prompt: "PI_PROVIDER_TOKEN=fixture-env-secret; API key: fixture-inline-secret",
    details: "secret=fixture-unkeyed-secret",
    nested: { result: "Authorization: Bearer fixture-secret-bearer" },
  };
  const output = JSON.stringify(sanitizeForDisplay(source));
  for (const secret of ["fixture-secret-bearer", "fixture-array-header", "fixture-api-secret", "nvapi-0123456789",
    "fixture-env-secret", "fixture-provider-secret", "fixture-inline-secret", "fixture-unkeyed-secret"]) {
    assert.equal(output.includes(secret), false, `secret leaked: ${secret}`);
  }
  assert.match(output, /\[REDACTED\]/);
  assert.match(output, /application\/json/);
  const arrayHeaders = JSON.stringify(sanitizeForDisplay({ headers: [["authorization", "Bearer fixture-array-header"], ["content-type", "application/json"]] }));
  assert.equal(arrayHeaders.includes("fixture-array-header"), false);
  assert.doesNotMatch(redactText("https://user:pass@example.test/path"), /user:pass/);
});

test("JSONL reader tails large logs within byte and row bounds", async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-monitor-large-log-"));
  const file = path.join(temp, "events.jsonl");
  const rows = Array.from({ length: 60_000 }, (_, index) => JSON.stringify({ n: index, type: "fixture" })).join("\n") + "\n";
  const { writeFile } = await import("node:fs/promises");
  await writeFile(file, rows);
  const parsed = await readBoundedJsonl(file, { maxBytes: 4096, maxRows: 7, maxRowBytes: 1024 });
  assert.equal(parsed.bytesRead, 4096);
  assert.equal(parsed.rows.length, 7);
  assert.equal(parsed.rows.at(-1).n, 59_999);
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.sourceBytes > parsed.bytesRead, true);
});

test("bounded JSON reads use one handle and reject growth after the initial stat", async () => {
  const source = Buffer.from("1234567890");
  let openCalls = 0;
  let statCalls = 0;
  let bytesRead = 0;
  let closeCalls = 0;
  const result = await readOptionalJson("growing.json", {
    maxBytes: 8,
    openFile: async () => {
      openCalls++;
      return {
        stat: async () => {
          statCalls++;
          return { size: 2, isFile: () => true };
        },
        read: async (buffer, bufferOffset, length, position) => {
          const count = Math.min(length, source.length - position);
          if (count > 0) source.copy(buffer, bufferOffset, position, position + count);
          bytesRead += count;
          return { bytesRead: count };
        },
        close: async () => { closeCalls++; },
      };
    },
  });
  assert.deepEqual(result, { state: "too-large", value: null });
  assert.equal(openCalls, 1);
  assert.equal(statCalls, 1);
  assert.equal(bytesRead, 9, "the bounded reader reads at most the limit plus one byte to detect growth");
  assert.equal(closeCalls, 1);
});

test("JSON reader rejects a FIFO without blocking", { timeout: 5000 }, async t => {
  await assertFifoIsRejected(t, "readOptionalJson", "state", "invalid-or-unavailable");
});

test("JSONL reader rejects a FIFO without blocking", { timeout: 5000 }, async t => {
  await assertFifoIsRejected(t, "readBoundedJsonl", "status", "unavailable");
});

test("freshness keeps replay historical and distinguishes recent, stale, and unknown live tails", () => {
  const now = Date.parse("2026-10-10T07:01:00.000Z");
  assert.equal(deriveStreamState("replay", "2026-10-10T06:00:00Z", now).freshness, "historical");
  assert.equal(deriveStreamState("live-tail", "2026-10-10T07:00:55Z", now, 10_000).freshness, "recent");
  assert.equal(deriveStreamState("live-tail", "2026-10-10T07:00:40Z", now, 10_000).freshness, "stale");
  assert.equal(deriveStreamState("live-tail", null, now).freshness, "unknown");
});

test("missing cancellation fields stay unknown while an explicit event is observed", () => {
  const missing = buildSnapshot({ run: { status: "RUNNING" }, mode: "replay", nowMs: Date.parse("2026-10-10T07:00:00Z") });
  assert.equal(missing.run.cancellation.observed, null);
  const recorded = buildSnapshot({ run: { status: "FAILED" }, events: [
    { at: "2026-10-10T07:00:00Z", type: "run_cancelled", reason: "SIGINT", signal: "SIGINT" },
  ], mode: "replay", nowMs: Date.parse("2026-10-10T07:00:01Z") });
  assert.equal(recorded.run.cancellation.observed, true);
  assert.equal(recorded.run.cancellation.signal, "SIGINT");
});

test("synthetic offline snapshot exposes roles, messages, tool outcomes, checker, budget, cancellation, and unknown usage safely", async () => {
  const fixture = await readFixture();
  const snapshot = buildSnapshot({ ...fixture, mode: "replay", sourceLabel: "Synthetic offline fixture", nowMs: Date.parse("2026-10-10T07:02:00Z") });
  assert.equal(snapshot.stream.freshness, "historical");
  assert.equal(snapshot.stream.sourceLabel, "Synthetic offline fixture");
  assert.equal(snapshot.run.status, "FAILED");
  assert.equal(snapshot.run.cancellation.observed, true);
  assert.equal(snapshot.run.roles.includes("worker"), true);
  assert.equal(snapshot.run.roles.includes("policy_proposal"), true);
  assert.equal(snapshot.run.roles.includes("planner"), true);
  assert.equal(snapshot.run.trees[0].branches[0].revisions[0].verifierStatus, "NOT_RUN");
  assert.equal(snapshot.attempts[0].prompt.state, "recorded");
  assert.equal(snapshot.attempts[1].role, "policy_proposal");
  assert.equal(snapshot.attempts[1].scope, "P1");
  assert.equal(snapshot.attempts[2].role, "planner");
  assert.equal(snapshot.attempts[2].scope, "E1 / fixture-eval / incumbent");
  const summaryEvent = snapshot.events.find(event => event.type === "message_end");
  assert.equal(summaryEvent.providerSummary, "Provider supplied this short summary.");
  assert.equal(Object.hasOwn(summaryEvent.details.message, "reasoning"), false);
  assert.equal(Object.hasOwn(summaryEvent.details.message, "reasoning_trace"), false);
  assert.equal(Object.hasOwn(summaryEvent.details.message, "reasoning_content"), false);
  assert.equal(Object.hasOwn(summaryEvent.details.message, "reasoning_delta"), false);
  assert.equal(snapshot.events.find(event => event.type === "tool_execution_end").isError, true);
  assert.deepEqual(snapshot.budget, { total: 24, charged: 1, remaining: 23, dispatched: 1 });
  assert.equal(snapshot.checker.status, "BLOCKED");
  assert.equal(snapshot.run.usage.tokens.total, null);
  const serialized = JSON.stringify(snapshot);
  for (const secret of ["demo-token-should-redact", "fixture-secret-value", "fixture-secret-bearer", "fixture-result-secret",
    "hidden synthetic chain of thought", "hidden raw trace", "hidden raw content", "hidden raw delta", "hidden top-level chain of thought"]) {
    assert.equal(serialized.includes(secret), false, `snapshot leaked ${secret}`);
  }
  assert.equal(serialized.includes("/tmp/synthetic/workspace"), false);
});

const replayRunDirectory = process.env.PI_SWARM_LOCAL_MONITOR_REPLAY_RUN_DIRECTORY;
const replayJournalFile = process.env.PI_SWARM_LOCAL_MONITOR_REPLAY_JOURNAL_FILE;
const replayManifestFile = process.env.PI_SWARM_LOCAL_MONITOR_REPLAY_MANIFEST_FILE;
const replayAccountingFile = process.env.PI_SWARM_LOCAL_MONITOR_REPLAY_ACCOUNTING_FILE;
const hasReplayInputs = [replayRunDirectory, replayJournalFile, replayManifestFile, replayAccountingFile]
  .every(value => typeof value === "string" && value.length > 0);

test("optional saved replay loads as historical without filling missing evidence", { skip: !hasReplayInputs }, async () => {
  const snapshot = await loadSnapshot({
    runDirectory: path.resolve(replayRunDirectory),
    journalFile: path.resolve(replayJournalFile),
    manifestFile: path.resolve(replayManifestFile),
    accountingFile: path.resolve(replayAccountingFile),
    mode: "replay",
    sourceLabel: "Saved historical replay",
    nowMs: Date.parse("2026-10-10T07:02:00Z"),
  });
  assert.equal(snapshot.stream.freshness, "historical");
  assert.equal(snapshot.stream.sourceLabel, "Saved historical replay");
  assert.equal(typeof snapshot.run.status, "string");
  assert.equal(Array.isArray(snapshot.events), true);
  assert.equal(snapshot.attempts.every(attempt => typeof attempt.role === "string"), true);
  assert.equal(snapshot.run.usage.tokens.total === null || Number.isSafeInteger(snapshot.run.usage.tokens.total), true);
});

test("server is loopback-only, read-only, local-asset only, and redacts its API response", async (t) => {
  const server = createLocalMonitorServer({
    runDirectory: FIXTURE,
    journalFile: path.join(FIXTURE, "attempt-journal.jsonl"),
    manifestFile: path.join(FIXTURE, "RUN_MANIFEST.json"),
    accountingFile: path.join(FIXTURE, "accounting.json"),
    mode: "replay",
    sourceLabel: "Synthetic offline fixture",
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  assert.equal(server.address().address, "127.0.0.1");
  const port = server.address().port;
  const page = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(page.headers.get("access-control-allow-origin"), null);
  const response = await fetch(`http://127.0.0.1:${port}/api/snapshot`);
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.equal(body.includes("fixture-secret-bearer"), false);
  assert.equal(await requestWithHost(port, `attacker.example:${port}`), 403,
    "loopback sockets with a DNS-rebinding Host header are denied");
  assert.equal(await requestWithHost(port, `localhost:${port}`), 200,
    "a port-matched loopback Host is accepted");
  const write = await fetch(`http://127.0.0.1:${port}/api/snapshot`, { method: "POST" });
  assert.equal(write.status, 405);
  const unknown = await fetch(`http://127.0.0.1:${port}/filesystem`);
  assert.equal(unknown.status, 404);
});

test("CLI accepts replay/live-tail and rejects arbitrary host binding", () => {
  const parsed = parseArgs(["--run", FIXTURE, "--mode", "live-tail", "--port", "4321", "--source-label", "Synthetic offline fixture"]);
  assert.equal(parsed.mode, "live-tail");
  assert.equal(parsed.port, 4321);
  assert.equal(parsed.sourceLabel, "Synthetic offline fixture");
  assert.throws(() => parseArgs(["--run", FIXTURE, "--host", "0.0.0.0"]));
});

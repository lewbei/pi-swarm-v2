import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { buildTimelineModel, formatTimelineDuration, formatTimelineTick, rememberTimelineScroll, timelineDurationHitHeightPx, timelineDurationHitTopPx, timelineLane } from "../public/local-monitor-timeline.mjs";
import { attemptDisclosureIdentity, bindDisclosureState, mergeConversationRecords } from "../public/local-monitor-conversations.mjs";
import { isCurrentSnapshotResponse, ledgerPageWindow } from "../public/local-monitor-state.mjs";
import {
  buildSnapshot,
  createLocalMonitorServer,
  deriveStreamState,
  loadSnapshot,
  loadSessions,
  parseArgs,
  readBoundedJsonl,
  readOptionalJson,
  redactText,
  resolveMonitorConfig,
  sanitizeForDisplay,
} from "../scripts/local-monitor-server.mjs";

const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "fixtures/local-monitor/synthetic");
const PROJECTION_UI_FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "fixtures/local-monitor/projection-ui");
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

test("timeline sorts by saved event time, breaks ties by source order, and removes exact reconnect duplicates", () => {
  const shared = { eventId: "event-shared", at: "2026-10-10T07:00:02.000Z", arrivalAt: "2026-10-10T07:00:04.000Z",
    type: "tool_execution_end", toolName: "read", branchId: "B", result: { ok: true } };
  const snapshot = buildSnapshot({ run: { runId: "run-ordering", status: "RUNNING" }, mode: "replay",
    events: [
      { at: "2026-10-10T07:00:03.000Z", type: "late" },
      { at: "2026-10-10T07:00:01.000Z", type: "tie_first" },
      { at: "2026-10-10T07:00:02.000Z", type: "middle" },
      { at: "2026-10-10T07:00:01.000Z", type: "tie_second" },
      shared,
      structuredClone(shared),
    ],
    journal: [structuredClone(shared), { at: "2026-10-10T07:00:01.000Z", type: "journal_tie" }],
    nowMs: Date.parse("2026-10-10T07:01:00.000Z") });

  assert.deepEqual(snapshot.events.map(event => event.type), [
    "tie_first", "tie_second", "journal_tie", "middle", "tool_execution_end", "late",
  ]);
  assert.equal(new Set(snapshot.events.map(event => event.eventKey)).size, snapshot.events.length);
  const sharedEvent = snapshot.events.find(event => event.type === "tool_execution_end");
  assert.equal(sharedEvent.at, "2026-10-10T07:00:02.000Z");
  assert.equal(sharedEvent.arrivalAt, "2026-10-10T07:00:04.000Z");
  assert.equal(sharedEvent.stream, "run-events");
  assert.equal(sharedEvent.arrivalSequence, 5);
  assert.equal(snapshot.log.combinedCount, 6);

  const genericIds = buildSnapshot({ run: { runId: "run-generic-id" }, mode: "replay", events: [
    { id: "record-1", at: "2026-10-10T07:00:01Z", type: "worker_update", status: "RUNNING" },
    { id: "record-1", at: "2026-10-10T07:00:02Z", type: "worker_update", status: "COMPLETED" },
  ] });
  assert.equal(genericIds.events.length, 2, "a generic record id must not erase distinct saved events");
});

test("horizontal timeline always has Input, Model, and Tools lanes and classifies saved records", () => {
  assert.equal(timelineLane({ type: "system_prompt" }).key, "input");
  assert.equal(timelineLane({ type: "message_end", message: { role: "user" } }).key, "input");
  assert.equal(timelineLane({ type: "message_end", messages: [{ role: "user", content: "question" }] }).key, "input");
  assert.equal(timelineLane({ type: "message_end", messages: [{ role: "system", content: "instructions" }] }).key, "input");
  assert.equal(timelineLane({ type: "message_end", message: { role: "assistant" } }).key, "model");
  assert.equal(timelineLane({ type: "request_attempt" }).key, "model");
  assert.equal(timelineLane({ type: "tool_execution_start", toolName: "read" }).key, "tools");

  const model = buildTimelineModel([
    { eventKey: "input-a", at: "2026-10-10T07:00:00Z", type: "message_end", message: { role: "user" }, treeId: "T1", branchId: "A" },
    { eventKey: "input-b", at: "2026-10-10T07:00:00Z", type: "message_end", message: { role: "user" }, treeId: "T1", branchId: "B" },
    { eventKey: "worker-a-start", at: "2026-10-10T07:00:01Z", type: "agent_start", treeId: "T1", branchId: "A", revisionId: "A1", role: "worker" },
    { eventKey: "worker-b-start", at: "2026-10-10T07:00:02Z", type: "agent_start", treeId: "T1", branchId: "B", revisionId: "B1", role: "worker" },
    { eventKey: "worker-a-end", at: "2026-10-10T07:00:03Z", type: "agent_end", treeId: "T1", branchId: "A", revisionId: "A1", role: "worker" },
    { eventKey: "worker-b-end", at: "2026-10-10T07:00:04Z", type: "agent_end", treeId: "T1", branchId: "B", revisionId: "B1", role: "worker" },
    { eventKey: "tool-a-start", at: "2026-10-10T07:00:05Z", type: "tool_execution_start", treeId: "T1", branchId: "A", revisionId: "A1", toolCallId: "shared-call" },
    { eventKey: "tool-b-start", at: "2026-10-10T07:00:05Z", type: "tool_execution_start", treeId: "T1", branchId: "B", revisionId: "B1", toolCallId: "shared-call" },
    { eventKey: "tool-b-end", at: "2026-10-10T07:00:06Z", type: "tool_execution_end", treeId: "T1", branchId: "B", revisionId: "B1", toolCallId: "shared-call" },
    { eventKey: "tool-a-end", at: "2026-10-10T07:00:07Z", type: "tool_execution_end", treeId: "T1", branchId: "A", revisionId: "A1", toolCallId: "shared-call" },
  ]);
  assert.deepEqual(model.lanes.map(({ key, label }) => [key, label]), [
    ["input", "Input"], ["model", "Model"], ["tools", "Tools"],
  ]);
  assert.equal(model.lanes.length, 3);
  const inputLane = model.lanes[0];
  assert.equal(inputLane.pointGroups.length, 1, "co-timed inputs share a compact marker");
  assert.deepEqual(inputLane.pointGroups[0].items.map(item => item.event.eventKey), ["input-a", "input-b"]);
  assert.equal(inputLane.heightPx, 24, "shared lanes stay compact regardless of marker density");
  assert.deepEqual(model.spans.map(span => [span.kind, span.event.branchId, span.durationMs]), [
    ["agent", "A", 2000], ["agent", "B", 2000], ["tool", "B", 1000], ["tool", "A", 2000],
  ], "duration matching remains scoped to each branch while tracks are shared");
  assert.equal(model.spans.every(span => span.laneKey === "model" || span.laneKey === "tools"), true);
});

test("horizontal timeline positions event markers from saved timestamps", () => {
  const model = buildTimelineModel([
    { eventKey: "first", at: "2026-10-10T07:00:00Z", type: "run_start" },
    { eventKey: "last", at: "2026-10-10T07:00:30Z", type: "run_end" },
  ]);
  assert.equal(model.timedEvents[0].xPx, 12);
  assert.equal(model.timedEvents[1].xPx, model.widthPx - 12);
  assert.equal(model.ticks.length >= 2, true);
});

test("horizontal timeline separates named agents that share a role and branch", () => {
  const model = buildTimelineModel([
    { eventKey: "worker-one-start", at: "2026-10-10T07:00:00Z", type: "agent_start", treeId: "T1", branchId: "A", revisionId: "A1", role: "worker", agent: "worker-1" },
    { eventKey: "worker-two-end", at: "2026-10-10T07:00:01Z", type: "agent_end", treeId: "T1", branchId: "A", revisionId: "A1", role: "worker", agent: "worker-2" },
  ]);
  assert.equal(model.lanes.length, 3);
  assert.equal(model.lanes.find(lane => lane.key === "model").events.length, 2);
  assert.equal(model.spans.length, 0, "an end from another agent must not complete a start");
});

test("recorded intervals remain visible without an event timestamp and incomplete ends stay unknown", () => {
  const model = buildTimelineModel([
    { eventKey: "untimed-interval", type: "request_attempt", details: { startedAt: "2026-10-10T07:00:00Z", finishedAt: "2026-10-10T07:00:02Z" } },
    { eventKey: "untimed-pending", type: "request_attempt", details: { startedAt: "2026-10-10T07:00:03Z" } },
    { eventKey: "timed-pending", at: "2026-10-10T07:00:05Z", type: "request_attempt", details: { startedAt: "2026-10-10T07:00:04Z" } },
  ]);
  assert.deepEqual(model.spans.map(span => [span.eventKey, span.durationMs]), [["untimed-interval", 2000]]);
  assert.deepEqual(model.pending.map(item => item.key), ["untimed-pending", "timed-pending"]);
  assert.equal(model.untimedEvents.find(item => item.key === "untimed-pending").endPending, true);
  assert.equal(model.timedEvents.find(item => item.key === "timed-pending").endPending, true);
  assert.equal(model.untimedEvents.every(item => item.atMs === null), true, "recorded interval endpoints must not invent an event timestamp");
});

test("Fit run uses the available track width and retains inset endpoints", () => {
  const events = [
    { at: "2026-10-10T07:00:00Z", type: "run_start" },
    { at: "2026-10-10T12:00:00Z", type: "run_end" },
  ];
  const desktop = buildTimelineModel(events, { fitWidth: 480 });
  const mobile = buildTimelineModel(events, { fitWidth: 120 });
  assert.equal(desktop.widthPx, 480);
  assert.equal(mobile.widthPx, 120);
  assert.equal(mobile.ticks.length, 2, "a narrow overview must not crowd the axis with intermediate labels");
  for (const model of [desktop, mobile]) {
    assert.equal(model.timedEvents[0].xPx > 0, true);
    assert.equal(model.timedEvents.at(-1).xPx < model.widthPx, true);
  }
});

test("duration pairing prefers exact IDs and leaves ambiguous starts unresolved", () => {
  const start = (key, second, toolCallId) => ({ eventKey: key, at: `2026-10-10T07:00:0${second}Z`, type: "tool_execution_start", toolCallId });
  const end = toolCallId => ({ eventKey: "end", at: "2026-10-10T07:00:02Z", type: "tool_execution_end", toolCallId });
  const exact = buildTimelineModel([start("A", 0, "A"), start("B", 1), end("A")]);
  assert.deepEqual(exact.spans.map(span => [span.eventKey, span.durationMs]), [["A", 2000]]);
  assert.deepEqual(exact.pending.map(item => item.key), ["B"]);
  for (const events of [
    [start("A", 0), start("B", 1), end()],
    [start("A", 0), start("B", 1), end("A")],
    [start("A", 0, "A"), start("B", 1, "A"), end("A")],
  ]) {
    const ambiguous = buildTimelineModel(events);
    assert.equal(ambiguous.spans.length, 0);
    assert.equal(ambiguous.pending.length, 2);
    assert.equal(ambiguous.unmatchedEnds.length, 1);
  }
  assert.equal(buildTimelineModel([start("only", 0), end("A")]).spans[0].eventKey, "only");
});

test("zooming out from Fit shrinks long-run desktop and mobile tracks", () => {
  const events = [{ at: "2026-10-10T07:00:00Z", type: "run_start" }, { at: "2026-10-11T07:00:00Z", type: "run_end" }];
  for (const fitWidth of [487, 119]) {
    const fitted = buildTimelineModel(events, { fitWidth });
    const zoomed = buildTimelineModel(events, { zoom: (fitted.widthPx / fitted.baseWidthPx) * 0.8 });
    assert.equal(Math.abs(zoomed.widthPx - fitWidth * 0.8) < 0.001, true);
    assert.equal(zoomed.widthPx < fitted.widthPx, true);
  }
});

test("event selection saves the current auto-scrolled position before rerender", () => {
  const view = { timelineInitialized: true, timelineScrollTop: 900, timelineScrollLeft: 700 };
  rememberTimelineScroll(view, { scrollTop: 120, scrollLeft: 18 });
  assert.equal(view.timelineScrollTop, 120);
  assert.equal(view.timelineScrollLeft, 18);
  assert.equal(view.timelineInitialized, true);
});

test("identical saved records without event IDs keep their separate source occurrences", () => {
  const row = { at: "2026-10-10T07:00:01Z", type: "tool_execution_start", role: "worker", toolName: "read" };
  const snapshot = buildSnapshot({ run: { runId: "run-repeated-records" }, events: [row, structuredClone(row)], journal: [structuredClone(row)] });
  assert.equal(snapshot.events.length, 3);
  assert.equal(new Set(snapshot.events.map(event => event.eventKey)).size, 3);
  assert.deepEqual(snapshot.events.map(event => [event.stream, event.arrivalSequence]), [["run-events", 1], ["run-events", 2], ["attempt-journal", 1]]);
});

test("duration bars require recorded paired or explicit start and end timestamps", () => {
  const model = buildTimelineModel([
    { eventKey: "agent-start", at: "2026-10-10T07:00:00Z", type: "agent_start", treeId: "T1", branchId: "A", revisionId: "A1", role: "worker" },
    { eventKey: "agent-end", at: "2026-10-10T07:00:02Z", type: "agent_end", treeId: "T1", branchId: "A", revisionId: "A1", role: "worker" },
    { eventKey: "explicit-span", at: "2026-10-10T07:00:08Z", type: "request_attempt", role: "planner", details: {
      startedAt: "2026-10-10T07:00:03Z", finishedAt: "2026-10-10T07:00:08Z",
    } },
    { eventKey: "point-only", at: "2026-10-10T07:00:09Z", type: "exploration_action", treeId: "T1" },
  ]);
  assert.deepEqual(model.spans.map(span => [span.kind, span.durationMs]), [["agent", 2000], ["recorded", 5000]]);
  assert.deepEqual(model.pending, []);
  const pending = buildTimelineModel([
    { eventKey: "started", at: "2026-10-10T07:00:00Z", type: "turn_start", role: "worker" },
  ]);
  assert.equal(pending.spans.length, 0);
  assert.deepEqual(pending.pending.map(item => item.key), ["started"]);
  assert.equal(pending.timedEvents[0].endPending, true);
});

test("horizontal timeline separates overlapping duration bars without shifting their time intervals", () => {
  const model = buildTimelineModel([
    { eventKey: "agent-start", at: "2026-10-10T07:00:00Z", type: "agent_start", treeId: "T1", role: "planner" },
    { eventKey: "recorded-overlap", at: "2026-10-10T07:00:09Z", type: "request_attempt", treeId: "T1", role: "planner", details: {
      startedAt: "2026-10-10T07:00:01Z", finishedAt: "2026-10-10T07:00:11Z",
    } },
    { eventKey: "agent-end", at: "2026-10-10T07:00:10Z", type: "agent_end", treeId: "T1", role: "planner" },
    { eventKey: "recorded-later", at: "2026-10-10T07:00:14Z", type: "request_attempt", treeId: "T1", role: "planner", details: {
      startedAt: "2026-10-10T07:00:12Z", finishedAt: "2026-10-10T07:00:13Z",
    } },
  ]);
  const spans = [...model.spans].sort((left, right) => left.startXPx - right.startXPx);
  assert.deepEqual(spans.map(({ startMs, endMs, durationMs }) => [startMs, endMs, durationMs]), [
    [Date.parse("2026-10-10T07:00:00Z"), Date.parse("2026-10-10T07:00:10Z"), 10_000],
    [Date.parse("2026-10-10T07:00:01Z"), Date.parse("2026-10-10T07:00:11Z"), 10_000],
    [Date.parse("2026-10-10T07:00:12Z"), Date.parse("2026-10-10T07:00:13Z"), 1_000],
  ], "vertical sublanes must preserve each recorded start, end, and duration");
  assert.equal(spans[0].endXPx > spans[1].startXPx, true, "first two duration intervals overlap horizontally");
  assert.notEqual(spans[0].barSlot, spans[1].barSlot, "overlapping duration buttons need separate hit rows");
  assert.equal(spans[0].barSlot, spans[2].barSlot, "a later non-overlapping bar can reuse a row");
  assert.equal(model.lanes.find(lane => lane.key === "model").maxBarSlots, 2);
});

test("three overlapping duration bars receive distinct compact hit rows", () => {
  const model = buildTimelineModel([0, 1, 2].map(index => ({
    eventKey: `overlap-${index}`, at: "2026-10-10T07:00:05Z", type: "request_attempt", role: "planner",
    details: { startedAt: "2026-10-10T07:00:00Z", finishedAt: "2026-10-10T07:00:10Z" },
  })));
  const lane = model.lanes.find(item => item.key === "model");
  const spans = [...model.spans].sort((left, right) => left.barSlot - right.barSlot);
  assert.deepEqual(spans.map(span => span.barSlot), [0, 1, 2]);
  const hitTops = spans.map(span => timelineDurationHitTopPx(span.barSlot));
  assert.deepEqual(hitTops, [20, 36, 52]);
  assert.equal(timelineDurationHitHeightPx(), 15);
  assert.equal(hitTops[0] >= 20, true, "duration hit targets begin below the event marker's 12 px hit area centered at y=12");
  assert.equal(new Set(hitTops).size, spans.length, "overlapping bars must not reuse a clickable row");
  assert.equal(Math.max(...hitTops.map(top => top + timelineDurationHitHeightPx())) <= lane.heightPx, true,
    "the affected compact lane must expand enough to keep every hit target inside its track");
});

test("near-zero duration bars keep distinct hit targets without widening the recorded interval", () => {
  const model = buildTimelineModel([
    { eventKey: "tool-a-start", at: "2026-10-10T07:00:00.000Z", type: "tool_execution_start", role: "worker", toolCallId: "a" },
    { eventKey: "tool-a-end", at: "2026-10-10T07:00:00.002Z", type: "tool_execution_end", role: "worker", toolCallId: "a" },
    { eventKey: "tool-b-start", at: "2026-10-10T07:00:00.004Z", type: "tool_execution_start", role: "worker", toolCallId: "b" },
    { eventKey: "tool-b-end", at: "2026-10-10T07:00:00.006Z", type: "tool_execution_end", role: "worker", toolCallId: "b" },
    { eventKey: "tool-c-start", at: "2026-10-10T07:00:30.000Z", type: "tool_execution_start", role: "worker", toolCallId: "c" },
    { eventKey: "tool-c-end", at: "2026-10-10T07:00:30.002Z", type: "tool_execution_end", role: "worker", toolCallId: "c" },
    { eventKey: "long-run-end", at: "2026-10-10T07:01:00.000Z", type: "run_end", role: "worker" },
  ]);
  const spans = [...model.spans].sort((left, right) => left.startMs - right.startMs);
  assert.equal(spans[0].durationMs, 2);
  assert.equal(spans[0].widthPx < 1, true, "the visual interval remains at its saved time scale");
  assert.equal(spans[0].hitWidthPx, 15, "the interactive target stays reachable");
  assert.notEqual(spans[0].barSlot, spans[1].barSlot, "close target regions must not overlap");
  assert.equal(spans[0].barSlot, spans[2].barSlot, "a distant interval can reuse the compact row");
  assert.equal(model.lanes.find(lane => lane.key === "tools").maxBarSlots, 2);
});

test("horizontal timeline separates markers whose pointer targets would overlap", () => {
  const model = buildTimelineModel([
    { eventKey: "close-first", at: "2026-10-10T07:00:00.000Z", type: "first", treeId: "T1", branchId: "A", role: "worker" },
    { eventKey: "close-second", at: "2026-10-10T07:00:00.001Z", type: "second", treeId: "T1", branchId: "A", role: "worker" },
    { eventKey: "far-later", at: "2026-10-10T07:30:00.000Z", type: "later", treeId: "T1", branchId: "A", role: "worker" },
  ]);
  const events = model.lanes.find(lane => lane.key === "model").events;
  assert.equal(Math.abs(events[0].xPx - events[1].xPx) < 15, true);
  assert.notEqual(events[0].slot, events[1].slot, "nearby event buttons need non-overlapping pointer targets");
  assert.equal(events[0].slot, events[2].slot, "distant markers can reuse a compact lane slot");
});

test("horizontal timeline groups co-timed records within the same category and retains each source identity", () => {
  const model = buildTimelineModel([
    { eventKey: "same-first", at: "2026-10-10T07:00:00.000Z", type: "progress", treeId: "T1", branchId: "A", role: "worker" },
    { eventKey: "same-second", at: "2026-10-10T07:00:00.000Z", type: "revision_end", treeId: "T1", branchId: "A", role: "worker" },
    { eventKey: "nearby", at: "2026-10-10T07:00:00.001Z", type: "progress", treeId: "T1", branchId: "A", role: "worker" },
    { eventKey: "other-branch", at: "2026-10-10T07:00:00.000Z", type: "progress", treeId: "T1", branchId: "B", role: "worker" },
  ]);
  const modelLane = model.lanes.find(lane => lane.key === "model");
  assert.equal(modelLane.pointGroups.length, 2);
  const coincident = modelLane.pointGroups.find(group => group.items.length === 3);
  assert.deepEqual(coincident.items.map(item => item.event.eventKey), ["same-first", "same-second", "other-branch"]);
  assert.equal(coincident.items.every(item => item.slot === coincident.slot), true);
  assert.equal(model.timedEvents.length, 4, "grouping must retain every source event");
  assert.equal(coincident.items[0].lane.identityKey === coincident.items[2].lane.identityKey, false,
    "branch identity remains attached to every underlying timeline record");
});

test("disclosure state survives rerender, explicit collapse, and session or revision switching", () => {
  const makeDetails = () => {
    const details = { open: false, dataset: {}, handlers: {}, addEventListener(name, handler) { this.handlers[name] = handler; } };
    return details;
  };
  const sessionA = new Map(), sessionB = new Map();
  const workerSummary = JSON.stringify(["conversation", "T1/A/A1/worker", "worker summary"]);
  const nestedHistory = JSON.stringify(["conversation", "T1/A/A1/worker", "recorded history", "message 12"]);
  let disclosure = makeDetails();
  bindDisclosureState(disclosure, sessionA, workerSummary);
  disclosure.open = true;
  disclosure.handlers.toggle();
  let rerendered = makeDetails();
  bindDisclosureState(rerendered, sessionA, workerSummary);
  assert.equal(rerendered.open, true);
  rerendered.open = false;
  rerendered.handlers.toggle();
  assert.equal(bindDisclosureState(makeDetails(), sessionA, workerSummary).open, false,
    "an explicit collapse persists across polling rerenders");
  const nested = makeDetails();
  bindDisclosureState(nested, sessionA, nestedHistory);
  nested.open = true;
  nested.handlers.toggle();
  assert.equal(bindDisclosureState(makeDetails(), sessionA, nestedHistory).open, true,
    "nested saved history has its own stable state");
  assert.equal(bindDisclosureState(makeDetails(), sessionB, workerSummary).open, false,
    "the same branch and section in another session is isolated");
  const otherRevision = JSON.stringify(["conversation", "T1/A/A2/worker", "worker summary"]);
  assert.equal(bindDisclosureState(makeDetails(), sessionA, otherRevision).open, false,
    "a different revision is isolated");
});

test("duplicate attempt disclosures have independent stable identities", () => {
  const attempt = { treeId: "T1", branchId: "A", revisionId: "A1", role: "worker", scope: "branch",
    attempt: 1, label: "worker", startedAt: "2026-10-10T07:00:00Z" };
  const firstKey = JSON.stringify(attemptDisclosureIdentity(attempt, 0));
  const secondKey = JSON.stringify(attemptDisclosureIdentity(attempt, 1));
  assert.notEqual(firstKey, secondKey, "identical attempts need an occurrence discriminator");

  const session = new Map();
  const openFirst = { open: false, dataset: {}, addEventListener(name, handler) { this.toggle = handler; } };
  bindDisclosureState(openFirst, session, firstKey);
  openFirst.open = true;
  openFirst.toggle();
  assert.equal(bindDisclosureState({ open: false, dataset: {}, addEventListener() {} }, session, secondKey).open, false,
    "opening one duplicate attempt must not open its sibling");
  assert.equal(bindDisclosureState({ open: false, dataset: {}, addEventListener() {} }, session, firstKey).open, true,
    "the same occurrence retains its state after rerender");
});

test("horizontal timeline keeps missing timestamps unpositioned and same-time order stable", () => {
  const model = buildTimelineModel([
    { eventKey: "second-source", at: "2026-10-10T07:00:02Z", type: "second-source" },
    { eventKey: "tie-first", at: "2026-10-10T07:00:01Z", type: "tie-first" },
    { eventKey: "tie-second", at: "2026-10-10T07:00:01Z", type: "tie-second" },
    { eventKey: "unknown-first", at: null, type: "unknown-first" },
    { eventKey: "unknown-second", type: "unknown-second" },
  ]);
  assert.deepEqual(model.timedEvents.map(item => item.event.type), ["tie-first", "tie-second", "second-source"]);
  assert.deepEqual(model.untimedEvents.map(item => item.event.type), ["unknown-first", "unknown-second"]);
  assert.equal(model.untimedEvents.every(item => item.atMs === null), true);
  assert.equal(model.spans.length, 0);
});

test("ledger paging uses chronological windows and clamps stale page offsets", () => {
  assert.deepEqual(ledgerPageWindow(450, 0, 200), {
    start: 0, end: 200, total: 450, pageNumber: 1, pageCount: 3, hasPrevious: false, hasNext: true,
  });
  assert.deepEqual(ledgerPageWindow(450, 237, 200), {
    start: 200, end: 400, total: 450, pageNumber: 2, pageCount: 3, hasPrevious: true, hasNext: true,
  });
  assert.deepEqual(ledgerPageWindow(450, 800, 200), {
    start: 400, end: 450, total: 450, pageNumber: 3, pageCount: 3, hasPrevious: true, hasNext: false,
  });
  assert.deepEqual(ledgerPageWindow(0, 200, 200), {
    start: 0, end: 0, total: 0, pageNumber: 0, pageCount: 0, hasPrevious: false, hasNext: false,
  });
});

test("snapshot response guard rejects stale requests and responses for a previous session", () => {
  assert.equal(isCurrentSnapshotResponse(9, 9, "session-a", "session-a"), true);
  assert.equal(isCurrentSnapshotResponse(8, 9, "session-a", "session-a"), false);
  assert.equal(isCurrentSnapshotResponse(9, 9, "session-a", "session-b"), false);
});

test("session index lists persisted run records, prefers the configured run for duplicate IDs, and hides local paths", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-monitor-sessions-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const active = path.join(root, "active");
  const duplicate = path.join(root, "duplicate");
  const newest = path.join(root, "newest");
  const legacy = path.join(root, "legacy");
  for (const directory of [active, duplicate, newest, legacy]) await mkdir(directory, { recursive: true });
  const writeRun = (directory, run) => writeFile(path.join(directory, "run.json"), JSON.stringify(run));
  await writeRun(active, { runId: "run-a", status: "FAILED", startedAt: "2026-10-10T07:00:00Z", provider: "mock" });
  await writeRun(duplicate, { runId: "run-a", status: "DUPLICATE", startedAt: "2026-10-10T07:00:00Z" });
  await writeRun(newest, { runId: "run-b", status: "VERIFIED_CANDIDATE", startedAt: "2026-10-10T08:00:00Z", provider: "mock" });
  await writeRun(legacy, { status: "FAILED", startedAt: "2026-10-10T06:00:00Z" });
  await writeFile(path.join(active, "events.jsonl"), `${JSON.stringify({ at: "2026-10-10T07:00:01Z", type: "run_start" })}\n`);

  const index = await loadSessions({ sessionsRoot: root, runDirectory: active });
  assert.equal(index.state, "available");
  assert.equal(index.sessions.length, 3);
  assert.equal(index.activeSessionKey, index.sessions.find(session => session.runId === "run-a").sessionKey);
  assert.equal(index.sessions[0].runId, "run-b");
  assert.equal(index.sessions.find(session => session.runId === "run-a").status, "FAILED");
  assert.equal(index.sessions.find(session => session.runId === "run-a").eventsAvailable, true);
  const idless = index.sessions.find(session => session.runId === null);
  assert.match(idless.sessionKey, /^session-[a-f0-9]{24}$/);
  assert.equal(JSON.stringify(index).includes(root), false);
  const again = await loadSessions({ sessionsRoot: root, runDirectory: active });
  assert.equal(again.sessions.find(session => session.runId === null).sessionKey, idless.sessionKey);
});

test("session index reports empty and missing directories without fabricating records", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-monitor-empty-sessions-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.deepEqual(await loadSessions({ sessionsRoot: path.join(root, "missing") }), {
    state: "missing", truncated: false, activeSessionKey: null, sessions: [],
  });
  assert.deepEqual(await loadSessions({ sessionsRoot: root }), {
    state: "empty", truncated: false, activeSessionKey: null, sessions: [],
  });
});

test("session API switches among saved runs, refreshes its index, and rejects unknown session keys", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-monitor-session-api-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const active = path.join(root, "active");
  const other = path.join(root, "other");
  await mkdir(active, { recursive: true });
  await mkdir(other, { recursive: true });
  await writeFile(path.join(active, "run.json"), JSON.stringify({ runId: "run-active", status: "RUNNING", startedAt: "2026-10-10T07:00:00Z" }));
  await writeFile(path.join(active, "events.jsonl"), `${JSON.stringify({ at: "2026-10-10T07:00:01Z", type: "active_event" })}\n`);
  await writeFile(path.join(other, "run.json"), JSON.stringify({ runId: "run-other", status: "FAILED", startedAt: "2026-10-10T06:00:00Z" }));
  await writeFile(path.join(other, "events.jsonl"), `${JSON.stringify({ at: "2026-10-10T06:00:01Z", type: "other_event" })}\n`);
  const server = createLocalMonitorServer({ runDirectory: active, sessionsRoot: root, mode: "replay" });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  const indexResponse = await fetch(`http://127.0.0.1:${port}/api/sessions`);
  assert.equal(indexResponse.status, 200);
  const index = await indexResponse.json();
  assert.equal(index.sessions.length, 2);
  assert.equal(index.activeSessionKey, index.sessions.find(session => session.runId === "run-active").sessionKey);
  assert.equal(JSON.stringify(index).includes(root), false);

  const otherKey = index.sessions.find(session => session.runId === "run-other").sessionKey;
  const selected = await fetch(`http://127.0.0.1:${port}/api/snapshot?sessionKey=${encodeURIComponent(otherKey)}`);
  assert.equal(selected.status, 200);
  const snapshot = await selected.json();
  assert.equal(snapshot.run.id, "run-other");
  assert.equal(snapshot.events[0].type, "other_event");
  assert.equal(JSON.stringify(snapshot).includes(root), false);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/snapshot?sessionKey=unknown`)).status, 404);

  const added = path.join(root, "added");
  await mkdir(added, { recursive: true });
  await writeFile(path.join(added, "run.json"), JSON.stringify({ runId: "run-added", status: "FAILED", startedAt: "2026-10-10T05:00:00Z" }));
  const refreshed = await (await fetch(`http://127.0.0.1:${port}/api/sessions`)).json();
  assert.equal(refreshed.sessions.length, 3);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/snapshot`, { method: "POST" })).status, 405);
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
  assert.deepEqual(snapshot.attempts[0].prompt.messages.map(message => message.role), ["system", "user"],
    "saved messages keep their recorded role order");
  assert.equal(Object.hasOwn(snapshot.attempts[0].toolExecutions[0], "arguments"), true);
  assert.equal(Object.hasOwn(snapshot.attempts[0].toolExecutions[0], "result"), true);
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

test("branch projection preserves recorded parent revision lineage", async () => {
  const fixture = await readFixture();
  const run = structuredClone(fixture.run);
  const revision = run.trees[0].branches[0].revisions[0];
  Object.assign(revision, {
    uid: "revision-uid-current",
    parentRevisionId: "A0",
    parentRevisionUid: "revision-uid-parent",
    parentArtifactSha256: "a".repeat(64),
  });
  const snapshot = buildSnapshot({ ...fixture, run, mode: "replay", nowMs: Date.parse("2026-10-10T07:02:00Z") });
  const projected = snapshot.run.trees[0].branches[0].revisions[0];
  assert.equal(projected.revisionUid, "revision-uid-current");
  assert.equal(projected.parentRevisionId, "A0");
  assert.equal(projected.parentRevisionUid, "revision-uid-parent");
  assert.equal(projected.parentArtifactSha256, "a".repeat(64));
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
  const timelineModule = await fetch(`http://127.0.0.1:${port}/local-monitor-timeline.mjs`);
  assert.equal(timelineModule.status, 200);
  assert.match(timelineModule.headers.get("content-type"), /javascript/);
  assert.match(await timelineModule.text(), /buildTimelineModel/);
  const conversationModule = await fetch(`http://127.0.0.1:${port}/local-monitor-conversations.mjs`);
  assert.equal(conversationModule.status, 200);
  assert.match(conversationModule.headers.get("content-type"), /javascript/);
  assert.match(await conversationModule.text(), /bindDisclosureState/);
  const stateModule = await fetch(`http://127.0.0.1:${port}/local-monitor-state.mjs`);
  assert.equal(stateModule.status, 200);
  assert.match(stateModule.headers.get("content-type"), /javascript/);
  assert.match(await stateModule.text(), /isCurrentSnapshotResponse/);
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
  const parsed = parseArgs(["--run", FIXTURE, "--sessions-root", path.dirname(FIXTURE), "--mode", "live-tail", "--port", "4321", "--source-label", "Synthetic offline fixture"]);
  assert.equal(parsed.mode, "live-tail");
  assert.equal(parsed.port, 4321);
  assert.equal(parsed.sessionsRoot, path.dirname(FIXTURE));
  assert.equal(parsed.sourceLabel, "Synthetic offline fixture");
  assert.throws(() => parseArgs(["--run", FIXTURE, "--host", "0.0.0.0"]));
});

async function conversationFixtureServer(t, { run, events }) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-monitor-history-"));
  await writeFile(path.join(directory, "run.json"), JSON.stringify(run));
  await writeFile(path.join(directory, "events.jsonl"), events.map(row => JSON.stringify(row)).join("\n") + "\n");
  const server = createLocalMonitorServer({ runDirectory: directory, sessionsRoot: directory, mode: "replay" });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(directory, { recursive: true, force: true }); });
  return { directory, url: `http://127.0.0.1:${server.address().port}` };
}

const recordedWorkerContext = { treeId: "T1", branchId: "A", revisionId: "A1", role: "worker" };
function historyRun(messages = [], toolExecutions = []) {
  return { runId: "recorded-history-regression", trees: [{ id: "T1", branches: [{ id: "A", revisions: [{ id: "A1",
    workerAttempts: [{ number: 1, startedAt: "2026-10-10T07:00:00Z", request: { messages }, toolExecutions }],
  }] }] }] };
}
async function projectionUiFixtureServer(t) {
  const [runText, eventsText] = await Promise.all([
    readFile(path.join(PROJECTION_UI_FIXTURE, "run.json"), "utf8"),
    readFile(path.join(PROJECTION_UI_FIXTURE, "events.jsonl"), "utf8"),
  ]);
  const run = JSON.parse(runText);
  const events = eventsText.trim().split("\n").map(JSON.parse);
  return { ...await conversationFixtureServer(t, { run, events }), events };
}

function clientUiHarness() {
  const nodes = new Map();
  let generated = 0;
  const makeNode = (id, tagName = "div") => {
    let text = "";
    const node = {
      id, tagName, children: [], attributes: {}, handlers: new Map(), dataset: {},
      className: "", value: "", checked: false, disabled: false, hidden: false,
      scrollTop: 0, scrollLeft: 0, scrollWidth: 900, clientWidth: 600,
      style: { setProperty() {} },
      classList: {
        add(...names) { node.className = [...new Set([...node.className.split(/\s+/).filter(Boolean), ...names])].join(" "); },
        remove(...names) { node.className = node.className.split(/\s+/).filter(name => name && !names.includes(name)).join(" "); },
        contains(name) { return node.className.split(/\s+/).includes(name); },
      },
      append(...children) { node.children.push(...children); },
      replaceChildren(...children) { text = ""; node.children.splice(0, node.children.length, ...children); },
      addEventListener(name, handler) { node.handlers.set(name, handler); },
      setAttribute(name, value) { node.attributes[name] = String(value); },
      getAttribute(name) { return node.attributes[name] ?? null; },
      removeAttribute(name) { delete node.attributes[name]; },
      querySelectorAll() { return []; },
      scrollIntoView() {}, focus() {}, remove() {},
    };
    Object.defineProperty(node, "textContent", {
      get() { return text; },
      set(value) { text = value == null ? "" : String(value); node.children.splice(0); },
    });
    nodes.set(id, node);
    return node;
  };
  const document = {
    getElementById(id) { return nodes.get(id) ?? makeNode(id); },
    createElement(tagName) { return makeNode(`generated-${generated++}`, tagName); },
    querySelector(selector) { return makeNode(selector); },
  };
  const location = { href: "http://127.0.0.1:4173/?sessionKey=projection-ui-fixture", pathname: "/", search: "?sessionKey=projection-ui-fixture", hash: "" };
  const context = {
    URL, location, document, window: { addEventListener() {} },
    history: { replaceState() {}, pushState() {} },
    ResizeObserver: class { observe() {} },
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    setInterval() {},
    buildTimelineModel, formatTimelineDuration, formatTimelineTick, rememberTimelineScroll,
    timelineDurationHitHeightPx, timelineDurationHitTopPx,
    attemptDisclosureIdentity, bindDisclosureState, mergeConversationRecords,
    isCurrentSnapshotResponse, ledgerPageWindow,
  };
  const client = readFile(new URL("../public/local-monitor.js", import.meta.url), "utf8");
  return client.then(source => {
    const script = source.replace(/^import [^\n]+;\n/gm, "").replace(/^void initialize\(\);\s*$/m, "") + `
      globalThis.__renderProjectedSnapshot = (snapshot, eventKey, collapseTurns) => {
        currentSessionKey = "projection-ui-fixture";
        currentSnapshot = snapshot;
        selectedEventKey = eventKey;
        const view = sessionView();
        view.collapseTurns = collapseTurns;
        $("turns-toggle").checked = collapseTurns;
        renderTimeline(snapshot);
      };
    `;
    runInNewContext(script, context, { timeout: 2000 });
    const textOf = node => [node.textContent, ...node.children.map(textOf)].filter(Boolean).join("\n");
    const findNodes = (root, predicate, found = []) => {
      if (predicate(root)) found.push(root);
      for (const child of root.children) findNodes(child, predicate, found);
      return found;
    };
    return {
      nodes,
      render(snapshot, eventKey, collapseTurns = false) { context.__renderProjectedSnapshot(snapshot, eventKey, collapseTurns); },
      text(id) { return textOf(nodes.get(id)); },
      tabs() { return nodes.get("inspector-tabs").children.map(node => node.textContent); },
      clickTab(label) {
        const button = nodes.get("inspector-tabs").children.find(node => node.textContent === label);
        assert.ok(button, `missing ${label} inspector tab`);
        const handler = button.handlers.get("click");
        assert.equal(typeof handler, "function", `${label} tab has a click handler`);
        handler();
      },
      find(rootId, predicate) { return findNodes(nodes.get(rootId), predicate); },
    };
  });
}
async function historyPages(url, contextKey) {
  const records = [];
  let cursor = null, pages = 0;
  do {
    const query = new URLSearchParams({ context: contextKey });
    if (cursor) query.set("cursor", cursor);
    const response = await fetch(`${url}/api/conversation?${query}`);
    assert.equal(response.status, 200);
    const page = await response.json();
    assert.equal(page.records.length <= 25, true, "initial history pages remain bounded");
    records.push(...page.records);
    cursor = page.nextCursor;
    assert.equal(++pages < 200, true, "pagination must make progress");
  } while (cursor);
  return records;
}
async function retainedDetail(url, record) {
  let offset = 0, text = "";
  do {
    const query = new URLSearchParams({ record: record.detailRef, offset: String(offset) });
    const response = await fetch(`${url}/api/conversation-detail?${query}`);
    assert.equal(response.status, 200);
    const page = await response.json();
    assert.equal(page.text.length <= 8192, true);
    text += page.text;
    offset = page.nextOffset;
  } while (offset !== null);
  return text;
}

test("raw saved plain-text prompts render in Preview and Raw without promoting summaries or hidden reasoning", async t => {
  const { url } = await projectionUiFixtureServer(t);
  const response = await fetch(`${url}/api/snapshot`);
  assert.equal(response.status, 200);
  const snapshot = await response.json();
  const prompt = snapshot.events.find(event => event.type === "request_attempt");
  assert.deepEqual(prompt.messages, [{ role: "prompt", content: "Use the recorded fixture input; do not infer missing content." }]);
  assert.equal(timelineLane(prompt).key, "input");
  assert.equal(prompt.providerSummary, "Provider supplied a summary only; not a prompt transcript.");
  const serialized = JSON.stringify(snapshot.events);
  assert.equal(serialized.includes("HIDDEN_PROMPT_REASONING"), false);
  assert.equal(serialized.includes("fixture-prompt-secret"), false);
  assert.equal(serialized.includes("NOT_PROJECTED"), false);

  const ui = await clientUiHarness();
  ui.render(snapshot, prompt.eventKey);
  assert.deepEqual(ui.tabs(), ["Summary", "Preview", "Raw", "Source"]);
  const promptRow = ui.nodes.get("event-ledger-list").children[0].children[0];
  assert.equal(promptRow.children[0].textContent, "PROMPT");

  ui.clickTab("Preview");
  const preview = ui.text("selected-event");
  assert.match(preview, /PROMPT/);
  assert.match(preview, /Use the recorded fixture input; do not infer missing content\./);
  assert.equal(preview.includes("not a prompt transcript"), false);
  assert.equal(preview.includes("HIDDEN_PROMPT_REASONING"), false);

  ui.clickTab("Raw");
  const raw = ui.text("selected-event");
  assert.match(raw, /"role": "prompt"/);
  assert.match(raw, /Use the recorded fixture input; do not infer missing content\./);
  assert.equal(raw.includes("not a prompt transcript"), false);
  assert.equal(raw.includes("HIDDEN_PROMPT_REASONING"), false);

  ui.clickTab("Summary");
  const summary = ui.text("selected-event");
  assert.match(summary, /Provider-supplied summary · saved field/);
  assert.match(summary, /Provider supplied a summary only; not a prompt transcript\./);
  assert.equal(summary.includes("Use the recorded fixture input"), false);
});

test("raw saved turn and tool schema fields reach the Turns and Schema UI through bounded projection", async t => {
  const { url } = await projectionUiFixtureServer(t);
  const response = await fetch(`${url}/api/snapshot`);
  assert.equal(response.status, 200);
  const snapshot = await response.json();
  const [prompt, toolCall, toolDefinition, toolSchema] = snapshot.events;
  assert.equal(prompt.type, "request_attempt");
  assert.equal(toolCall.details.turnId, "turn-fixture-1");
  assert.equal(toolCall.details.toolCall.id, "call-fixture-1");
  assert.equal(toolCall.details.toolCall.arguments.query, "fixture query");
  assert.equal(toolCall.details.toolCall.schema.description, "Fixture schema from saved tool call");
  assert.equal(toolDefinition.details.turn.id, "turn-fixture-1");
  assert.equal(toolDefinition.details.turn.path, undefined);
  assert.equal(toolDefinition.details.toolDefinition.description, "Fixture tool definition schema");
  assert.equal(toolSchema.details.toolSchema.description, "Fixture top-level tool schema");
  assert.equal(toolCall.details.toolCall.arguments.api_key, "[REDACTED]");
  const serialized = JSON.stringify(snapshot.events);
  for (const hidden of ["HIDDEN_CALL_SCHEMA_REASONING", "HIDDEN_TURN_REASONING", "HIDDEN_DEFINITION_REASONING",
    "HIDDEN_TOP_SCHEMA_REASONING", "fixture-call-secret", "fixture-definition-secret", "fixture-schema-secret",
    "/hidden/fixture/run", "NOT_PROJECTED"]) {
    assert.equal(serialized.includes(hidden), false, `unsafe or unapproved field leaked: ${hidden}`);
  }

  const ui = await clientUiHarness();
  ui.render(snapshot, toolCall.eventKey, true);
  const turns = ui.nodes.get("turns-toggle");
  assert.equal(turns.disabled, false);
  assert.match(turns.title, /Collapse records that share an explicit saved turn ID/);
  const points = ui.find("timeline-lanes", node => node.className.includes("timeline-point"));
  assert.equal(points.some(node => node.attributes["aria-label"]?.includes("3 records in explicit turn")), true);

  ui.clickTab("Payload");
  const payload = ui.text("selected-event");
  assert.match(payload, /fixture query/);
  assert.equal(payload.includes("fixture-call-secret"), false);
  ui.clickTab("Schema");
  const callSchema = ui.text("selected-event");
  assert.match(callSchema, /Fixture schema from saved tool call/);
  assert.equal(callSchema.includes("HIDDEN_CALL_SCHEMA_REASONING"), false);
  assert.equal(callSchema.includes("fixture-call-secret"), false);

  ui.render(snapshot, toolDefinition.eventKey, true);
  ui.clickTab("Schema");
  assert.match(ui.text("selected-event"), /Fixture tool definition schema/);
  ui.render(snapshot, toolSchema.eventKey, true);
  ui.clickTab("Schema");
  assert.match(ui.text("selected-event"), /Fixture top-level tool schema/);
});

test("retained unkeyed event IDs survive rolling row and UTF-8 byte windows and reconnect", async t => {
  const { directory } = await conversationFixtureServer(t, { run: historyRun(), events: Array.from({ length: 530 }, (_, n) => ({
    type: n === 520 ? "selected-retained" : "identical-repeated-payload", ...recordedWorkerContext,
    message: { role: "assistant", content: "saved unicode λ ".repeat(200) },
  })) });
  const first = await loadSnapshot({ runDirectory: directory, mode: "live-tail" });
  const key = first.events.find(row => row.type === "selected-retained").eventKey;
  assert.equal(new Set(first.events.map(row => row.eventKey)).size, first.events.length,
    "identical payloads at distinct file offsets remain separate");
  const file = path.join(directory, "events.jsonl");
  const { appendFile } = await import("node:fs/promises");
  await appendFile(file, Array.from({ length: 8 }, () => JSON.stringify({ type: "new-record", ...recordedWorkerContext, message: { role: "assistant", content: "saved unicode λ ".repeat(200) } })).join("\n") + "\n");
  const rolled = await loadSnapshot({ runDirectory: directory, mode: "live-tail" });
  assert.equal(rolled.events.find(row => row.type === "selected-retained").eventKey, key);
  const reconnected = await loadSnapshot({ runDirectory: directory, mode: "live-tail" });
  assert.equal(reconnected.events.some(row => row.eventKey === key), true, "saved URL selection still resolves after reconnect");
});

test("conversation assembles event-only messages and tool payloads with exact branch/revision/role isolation", async t => {
  const events = [
    { ...recordedWorkerContext, at: "2026-10-10T07:00:01Z", type: "message_end", message: { role: "assistant", content: "event-only retained reply" } },
    { ...recordedWorkerContext, at: "2026-10-10T07:00:02Z", type: "tool_execution_start", toolName: "read", toolCallId: "call-a", input: { query: "retained input" } },
    { ...recordedWorkerContext, at: "2026-10-10T07:00:03Z", type: "tool_execution_end", toolName: "read", toolCallId: "call-a", result: { text: "retained result" } },
    ...[{ branchId: "B" }, { revisionId: "A2" }, { role: "verifier" }].map(other => ({ ...recordedWorkerContext, ...other,
      type: "message_end", message: { role: "assistant", content: "different private context" } })),
  ];
  const { url } = await conversationFixtureServer(t, { run: historyRun(), events });
  const snapshot = await (await fetch(`${url}/api/snapshot`)).json();
  const context = snapshot.conversationScopes.find(x => x.treeId === "T1" && x.branchId === "A" && x.revisionId === "A1" && x.role === "worker");
  const records = await historyPages(url, context.contextKey);
  assert.deepEqual(records.map(record => record.kind), ["message", "tool_input", "tool_result"]);
  assert.equal(JSON.stringify(records).includes("different private context"), false);
  assert.equal(records.every(record => record.provenance.stream === "run-events" && Number.isSafeInteger(record.provenance.byteOffset)), true);
  assert.equal(records[0].value.content, "event-only retained reply");
});

test("overlapping snapshot and event messages/tools merge with provenance without collapsing repeated events", async t => {
  const user = { messageId: "shared-recorded-user-message", role: "user", content: "same recorded user prompt" };
  const tool = { toolName: "read", toolCallId: "same-call", arguments: { query: "same input" }, result: { text: "same result" } };
  const { url } = await conversationFixtureServer(t, { run: historyRun([user], [tool]), events: [
    { ...recordedWorkerContext, type: "request", messages: [user] },
    { ...recordedWorkerContext, type: "tool_execution_start", toolName: "read", toolCallId: "same-call", arguments: tool.arguments },
    { ...recordedWorkerContext, type: "tool_execution_end", toolName: "read", toolCallId: "same-call", result: tool.result },
    { ...recordedWorkerContext, type: "message_end", message: { role: "assistant", content: "repeated actual reply" } },
    { ...recordedWorkerContext, type: "message_end", message: { role: "assistant", content: "repeated actual reply" } },
  ] });
  const snapshot = await (await fetch(`${url}/api/snapshot`)).json();
  const records = await historyPages(url, snapshot.conversationScopes[0].contextKey);
  const { mergeConversationRecords } = await import("../public/local-monitor-conversations.mjs");
  const merged = mergeConversationRecords(records);
  assert.equal(merged.filter(x => x.kind === "message").length, 3);
  assert.equal(merged.filter(x => x.kind === "tool_input").length, 1);
  assert.equal(merged.filter(x => x.kind === "tool_result").length, 1);
  assert.equal(merged.find(x => x.kind === "message" && x.value.role === "user").provenances.length, 2);
});

test("history paging reaches earlier log records and all snapshot messages beyond the initial caps", async t => {
  const messages = Array.from({ length: 150 }, (_, n) => ({ role: "user", content: `saved prompt ${n}` }));
  const { url } = await conversationFixtureServer(t, { run: historyRun(messages), events: Array.from({ length: 530 }, (_, n) => ({
    ...recordedWorkerContext, type: "message_end", message: { role: "assistant", content: `retained event ${n}` },
  })) });
  const snapshot = await (await fetch(`${url}/api/snapshot`)).json();
  const records = await historyPages(url, snapshot.conversationScopes[0].contextKey);
  assert.equal(records.length, 680);
  assert.equal(records.some(x => x.value.content === "saved prompt 149"), true);
  assert.equal(records.some(x => x.value.content === "retained event 0"), true);
  assert.equal(records.some(x => x.value.content === "retained event 529"), true);
});

test("full retained detail is paged, redacted, and explicitly distinguishes truncated previews", async t => {
  const long = "actual retained text ".repeat(800) + " END-OF-RETAINED-TEXT";
  const result = Array.from({ length: 150 }, (_, n) => ({ text: `retained result ${n}`, authorization: "Bearer fixture-detail-secret" }));
  const { url } = await conversationFixtureServer(t, { run: historyRun([{ role: "assistant", content: long }], [
    { toolName: "read", toolCallId: "large-result", result },
  ]), events: [] });
  const snapshot = await (await fetch(`${url}/api/snapshot`)).json();
  const records = await historyPages(url, snapshot.conversationScopes[0].contextKey);
  const message = records.find(x => x.kind === "message");
  assert.equal(message.excerpt, true);
  assert.equal(message.value.content.includes("END-OF-RETAINED-TEXT"), false);
  const complete = JSON.parse(await retainedDetail(url, message));
  assert.equal(complete.content, long);
  const toolResult = records.find(x => x.kind === "tool_result");
  assert.equal(toolResult.excerpt, true);
  const toolText = await retainedDetail(url, toolResult);
  assert.equal(JSON.parse(toolText).length, 150);
  assert.equal(toolText.includes("fixture-detail-secret"), false);
  assert.equal(toolText.includes("retained result 149"), true);
  const altered = message.detailRef.slice(0, -1) + (message.detailRef.endsWith("A") ? "B" : "A");
  assert.equal((await fetch(`${url}/api/conversation-detail?record=${encodeURIComponent(altered)}`)).status, 400);
  assert.equal((await fetch(`${url}/api/conversation?context=${snapshot.conversationScopes[0].contextKey}&cursor=../outside`)).status, 400);
});

test("row-count tail roll preserves selected identity for small unkeyed records", async t => {
  const { directory } = await conversationFixtureServer(t, { run: historyRun(), events: Array.from({ length: 530 }, (_, n) => ({
    ...recordedWorkerContext, type: n === 520 ? "selected-row-window" : "same-small-row" })) });
  const before = await loadSnapshot({ runDirectory: directory, mode: "live-tail" });
  assert.equal(before.events.length, 500);
  const selected = before.events.find(row => row.type === "selected-row-window").eventKey;
  const { appendFile } = await import("node:fs/promises");
  await appendFile(path.join(directory, "events.jsonl"), Array.from({ length: 8 }, () => JSON.stringify({ ...recordedWorkerContext, type: "new-small-row" })).join("\n") + "\n");
  const after = await loadSnapshot({ runDirectory: directory, mode: "live-tail" });
  assert.equal(after.events.find(row => row.type === "selected-row-window").eventKey, selected);
});

test("detail references are session-bound and reject changed source records", async t => {
  const { directory, url } = await conversationFixtureServer(t, { run: historyRun([{ role: "user", content: "retained original" }]), events: [
    { ...recordedWorkerContext, type: "message_end", message: { role: "assistant", content: "retained log original" } },
  ] });
  const snapshot = await (await fetch(`${url}/api/snapshot`)).json();
  const records = await historyPages(url, snapshot.conversationScopes[0].contextKey);
  const snapshotRecord = records.find(x => x.provenance.stream === "snapshot");
  const logRecord = records.find(x => x.provenance.stream === "run-events");
  const other = path.join(directory, "other");
  await mkdir(other);
  await writeFile(path.join(other, "run.json"), JSON.stringify({ runId: "different-session", trees: [] }));
  const sessions = await (await fetch(`${url}/api/sessions`)).json();
  const otherKey = sessions.sessions.find(x => x.runId === "different-session").sessionKey;
  assert.equal((await fetch(`${url}/api/conversation-detail?sessionKey=${otherKey}&record=${encodeURIComponent(snapshotRecord.detailRef)}`)).status, 400);
  await writeFile(path.join(directory, "run.json"), JSON.stringify(historyRun([{ role: "user", content: "retained changed" }])));
  assert.equal((await fetch(`${url}/api/conversation-detail?record=${encodeURIComponent(snapshotRecord.detailRef)}`)).status, 409);
  await writeFile(path.join(directory, "events.jsonl"), JSON.stringify({ ...recordedWorkerContext, type: "message_end", message: { role: "assistant", content: "retained changed log" } }) + "\n");
  assert.equal((await fetch(`${url}/api/conversation-detail?record=${encodeURIComponent(logRecord.detailRef)}`)).status, 409);
});

test("paged context discovery makes event-only branches outside the tail window selectable", async t => {
  const olderContext = { ...recordedWorkerContext, branchId: "B", revisionId: "B1", agent: "older named agent" };
  const { url } = await conversationFixtureServer(t, { run: historyRun(), events: [
    { ...olderContext, type: "message_end", message: { role: "assistant", content: "earlier private branch reply" } },
    ...Array.from({ length: 530 }, () => ({ ...recordedWorkerContext, type: "progress" })),
  ] });
  const snapshot = await (await fetch(`${url}/api/snapshot`)).json();
  assert.equal(snapshot.conversationScopes.some(x => x.branchId === "B"), false);
  const contexts = [];
  let cursor = null;
  do {
    const response = await fetch(`${url}/api/conversation-scopes${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
    assert.equal(response.status, 200);
    const page = await response.json();
    assert.equal(page.contexts.length <= 25, true);
    contexts.push(...page.contexts); cursor = page.nextCursor;
  } while (cursor);
  const older = contexts.find(x => x.branchId === "B" && x.revisionId === "B1");
  assert.equal(older.agent, "older named agent");
  const records = await historyPages(url, older.contextKey);
  assert.equal(records.length, 1);
  assert.equal(records[0].value.content, "earlier private branch reply");
});


test("recorded SDK tool_execution_start args remain available in history, inspector, and retained detail", async t => {
  // Saved Pi SDK traces retain write input as args, including content and path.
  const args = { content: "retained write contents", path: "/tmp/synthetic-private-output.txt" };
  const { url } = await conversationFixtureServer(t, { run: historyRun([], [
    { toolName: "write", toolCallId: "nested-args-call", args },
  ]), events: [
    { ...recordedWorkerContext, type: "tool_execution_start", toolName: "write", toolCallId: "event-args-call", args },
  ] });
  const snapshot = await (await fetch(`${url}/api/snapshot`)).json();
  assert.deepEqual(snapshot.events[0].details.args, { content: args.content });
  const records = await historyPages(url, snapshot.conversationScopes[0].contextKey);
  assert.equal(records.length, 2);
  assert.equal(records.every(record => record.kind === "tool_input"), true);
  assert.equal(records.some(record => record.provenance.field === "args"), true);
  assert.equal(records.some(record => record.provenance.field === "toolExecutions[0].args"), true);
  for (const record of records) assert.deepEqual(JSON.parse(await retainedDetail(url, record)), { content: args.content });
  assert.equal(JSON.stringify(records).includes(args.path), false);
});

test("ambiguous identical unkeyed messages in separate sources remain distinct", async t => {
  const repeated = { role: "assistant", content: "identical text does not establish message identity" };
  const { url } = await conversationFixtureServer(t, { run: historyRun([repeated]), events: [
    { ...recordedWorkerContext, type: "message_end", message: repeated },
  ] });
  const snapshot = await (await fetch(`${url}/api/snapshot`)).json();
  const records = await historyPages(url, snapshot.conversationScopes[0].contextKey);
  const { mergeConversationRecords } = await import("../public/local-monitor-conversations.mjs");
  const merged = mergeConversationRecords(records);
  assert.equal(merged.length, 2, "distinct source occurrences require explicit identity evidence before merging");
  assert.equal(merged.every(record => record.provenances.length === 1), true);
  assert.equal(mergeConversationRecords([...records, ...records]).length, 2, "rereading the same immutable records remains idempotent");
  const keyed = { ...records[0], messageId: "shared-id", fingerprint: "same", contextKey: "context-a" };
  assert.equal(mergeConversationRecords([keyed, { ...keyed, id: "second-id", contextKey: "context-b" }]).length, 2,
    "explicit message identity is scoped to its branch context");
});


test("history metadata cannot bypass credential, path, or attempt-number validation", async t => {
  const unsafe = { path: "/tmp/synthetic-metadata-path", authorization: "Bearer fixture-metadata-secret" };
  const run = historyRun([{ role: "assistant", messageId: unsafe, content: "saved safe body" }], [
    { toolName: unsafe, toolCallId: unsafe, input: { text: "saved safe tool input" } },
  ]);
  run.trees[0].branches[0].revisions[0].workerAttempts[0].number = unsafe;
  const { url } = await conversationFixtureServer(t, { run, events: [] });
  const snapshot = await (await fetch(`${url}/api/snapshot`)).json();
  const records = await historyPages(url, snapshot.conversationScopes[0].contextKey);
  const serialized = JSON.stringify(records);
  assert.equal(serialized.includes("fixture-metadata-secret"), false);
  assert.equal(serialized.includes(unsafe.path), false);
  for (const record of records) {
    assert.equal(record.provenance.attempt, null);
    for (const key of ["messageId", "toolName", "toolCallId"]) assert.equal(record[key] === null || typeof record[key] === "string", true);
  }
});

test("signed log history cursors reject replacement and same-inode rewrite instead of mixing source generations", async t => {
  const events = Array.from({ length: 40 }, (_, n) => ({ ...recordedWorkerContext, type: "message_end",
    message: { role: "assistant", content: `old generation ${n}` } }));
  const { directory, url } = await conversationFixtureServer(t, { run: historyRun(), events });
  const snapshot = await (await fetch(`${url}/api/snapshot`)).json();
  const query = new URLSearchParams({ context: snapshot.conversationScopes[0].contextKey });
  const initial = await (await fetch(`${url}/api/conversation?${query}`)).json();
  assert.equal(initial.records.length, 25);
  assert.equal(typeof initial.nextCursor, "string");
  const replacement = path.join(directory, "replacement.jsonl");
  await writeFile(replacement, events.map(row => JSON.stringify({ ...row, message: { ...row.message, content: row.message.content.replace("old", "new") } })).join("\n") + "\n");
  const { rename } = await import("node:fs/promises");
  await rename(replacement, path.join(directory, "events.jsonl"));
  query.set("cursor", initial.nextCursor);
  let response = await fetch(`${url}/api/conversation?${query}`);
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /changed|refresh/i);
  query.delete("cursor");
  const fresh = await (await fetch(`${url}/api/conversation?${query}`)).json();
  assert.equal(fresh.records.every(record => record.value.content.startsWith("new generation")), true);
  await writeFile(path.join(directory, "events.jsonl"), events.map(row => JSON.stringify(row)).join("\n") + "\n");
  query.set("cursor", fresh.nextCursor);
  response = await fetch(`${url}/api/conversation?${query}`);
  assert.equal(response.status, 409, "same inode rewriting also invalidates the cursor");
});

test("signed context cursors reject changed logs and allow an explicit fresh scan", async t => {
  const events = Array.from({ length: 30 }, (_, n) => ({ ...recordedWorkerContext, revisionId: `A${n}`,
    type: "message_end", message: { role: "assistant", content: `context ${n}` } }));
  const { directory, url } = await conversationFixtureServer(t, { run: historyRun(), events });
  const initial = await (await fetch(`${url}/api/conversation-scopes`)).json();
  assert.equal(initial.contexts.length, 25);
  const { appendFile } = await import("node:fs/promises");
  await appendFile(path.join(directory, "events.jsonl"), JSON.stringify({ ...recordedWorkerContext, revisionId: "A30", type: "progress" }) + "\n");
  const response = await fetch(`${url}/api/conversation-scopes?cursor=${encodeURIComponent(initial.nextCursor)}`);
  assert.equal(response.status, 409, "even append changes require an explicit fresh history/context scan");
  const refreshed = await (await fetch(`${url}/api/conversation-scopes`)).json();
  assert.equal(refreshed.contexts.length, 25);
});


test("startup polling preserves a saved-session URL while its index is still pending", async () => {
  // Reproduce the real 974-run index reload: polling can fire before session hydration.
  const selectedSessionKey = "session-a9eca1ca2496b790adafac7b";
  const primarySessionKey = "session-53601ca4ca8adaeee27b48e5";
  const selectedRunId = "79fc477b-8d3a-4677-85ff-adc8b41dfc09";
  const primaryRunId = "61f068bb-f4b4-44a9-b1d5-a21a5603a211";
  let browserUrl = new URL(`http://127.0.0.1:4173/?sessionKey=${selectedSessionKey}&view=conversations`);
  const polls = [], requests = [], observedRuns = [];
  let resolveIndex;
  const pendingIndex = new Promise(resolve => { resolveIndex = resolve; });
  const location = Object.fromEntries(["href", "pathname", "search", "hash"].map(key => [key, null]));
  for (const key of Object.keys(location)) Object.defineProperty(location, key, { get: () => browserUrl[key] });
  const node = { addEventListener() {}, remove() {}, append() {}, replaceChildren() {}, scrollTop: 0 };
  const context = {
    URL, location, observedRuns, isCurrentSnapshotResponse, ledgerPageWindow,
    history: {
      replaceState(_state, _title, url) { browserUrl = new URL(url, browserUrl); },
      pushState(_state, _title, url) { browserUrl = new URL(url, browserUrl); },
    },
    document: { getElementById: () => node, createElement: () => ({ ...node }) },
    window: { addEventListener() {} },
    ResizeObserver: class { observe() {} },
    setInterval(callback, ms) { polls.push({ callback, ms }); },
    async fetch(endpoint) {
      requests.push(endpoint);
      if (endpoint === "/api/sessions") return { ok: true, json: () => pendingIndex };
      assert.match(endpoint, /^\/api\/snapshot(?:\?sessionKey=[^&]+)?$/);
      const selected = endpoint.includes(`sessionKey=${selectedSessionKey}`);
      return { ok: true, json: async () => ({ run: { id: selected ? selectedRunId : primaryRunId } }) };
    },
  };
  const client = await readFile(new URL("../public/local-monitor.js", import.meta.url), "utf8");
  // Execute actual bootstrap, hydration, conversation routing, and polling.
  // DOM nodes and unrelated drawing are stubbed; renderConversations writes the real route.
  runInNewContext(client.replace(/^import [^\n]+;\n/gm, "") + `
    function renderSessions() {}
    function renderLoadingSnapshot() {}
    function updateViewVisibility() {}
    function render(snapshot) {
      currentSnapshot = snapshot;
      observedRuns.push(snapshot.run.id);
      renderConversations(snapshot);
    }
  `, context, { timeout: 1000 });
  // Advance any prematurely scheduled 2.5s poll while the real index is unresolved.
  for (const poll of polls) poll.callback();
  await new Promise(resolve => setImmediate(resolve));
  const prematureSnapshots = requests.filter(endpoint => endpoint.startsWith("/api/snapshot"));
  resolveIndex({ state: "available", activeSessionKey: primarySessionKey,
    sessions: [{ sessionKey: selectedSessionKey }, { sessionKey: primarySessionKey }] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(browserUrl.searchParams.get("sessionKey"), selectedSessionKey,
    "a startup poll must not erase the requested session before its index resolves");
  assert.deepEqual(prematureSnapshots, [], "snapshot polling starts after session initialization");
  assert.equal(observedRuns.at(-1), selectedRunId);
  assert.deepEqual(polls.map(poll => poll.ms), [2500], "one regular poll starts after initialization");
  polls[0].callback();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(observedRuns.at(-1), selectedRunId);
  assert.equal(browserUrl.searchParams.get("sessionKey"), selectedSessionKey);
  assert.equal(browserUrl.searchParams.get("view"), "conversations");
  assert.equal(requests.at(-1), `/api/snapshot?sessionKey=${selectedSessionKey}`);
});


test("timeline search keeps the URL event synchronized when the visible selection changes", async () => {
  const sessionKey = "session-search-route";
  let browserUrl = new URL(`http://127.0.0.1:4173/?sessionKey=${sessionKey}&event=event-old`);
  const nodes = new Map();
  const makeNode = id => {
    const handlers = new Map();
    const node = {
      handlers, value: "", scrollTop: 0, scrollLeft: 0, dataset: {},
      addEventListener(type, handler) { handlers.set(type, handler); },
      remove() {}, append() {}, replaceChildren() {},
      style: { setProperty() {} }, classList: { add() {}, remove() {} },
    };
    nodes.set(id, node);
    return node;
  };
  const getNode = id => nodes.get(id) ?? makeNode(id);
  const location = Object.fromEntries(["href", "pathname", "search", "hash"].map(key => [key, null]));
  for (const key of Object.keys(location)) Object.defineProperty(location, key, { get: () => browserUrl[key] });
  const context = {
    URL, location, isCurrentSnapshotResponse, ledgerPageWindow, nextSelection: "event-next",
    history: {
      replaceState(_state, _title, url) { browserUrl = new URL(url, browserUrl); },
      pushState(_state, _title, url) { browserUrl = new URL(url, browserUrl); },
    },
    document: { getElementById: getNode, createElement: () => makeNode(`generated-${nodes.size}`) },
    window: { addEventListener() {} },
    ResizeObserver: class { observe() {} },
    setInterval() {},
    async fetch(endpoint) {
      if (endpoint === "/api/sessions") return { ok: true, json: async () => ({
        state: "available", activeSessionKey: sessionKey, sessions: [{ sessionKey }],
      }) };
      return { ok: true, json: async () => ({ run: { id: "run-search-route" }, events: [] }) };
    },
  };
  const client = await readFile(new URL("../public/local-monitor.js", import.meta.url), "utf8");
  runInNewContext(client.replace(/^import [^\n]+;\n/gm, "") + `
    function renderSessions() {}
    function renderLoadingSnapshot() {}
    function updateViewVisibility() {}
    function render(snapshot) {
      currentSnapshot = snapshot;
      renderTimeline(snapshot);
    }
    renderTimeline = () => {
      selectedEventKey = nextSelection;
      const view = sessionView();
      if (view) view.selectedEventKey = selectedEventKey;
    };
  `, context, { timeout: 1000 });
  await new Promise(resolve => setImmediate(resolve));
  const input = nodes.get("timeline-search");
  input.value = "event-next";
  input.handlers.get("input")();
  assert.equal(browserUrl.searchParams.get("event"), "event-next",
    "filtering must keep the route aligned with the selection shown by the inspector");
  context.nextSelection = "event-after-poll";
  await context.refreshSnapshot(sessionKey);
  assert.equal(browserUrl.searchParams.get("event"), "event-after-poll",
    "a refreshed snapshot that changes the visible selection must update the URL too");
});

test("conversations view renders expanded chat bubbles and auto-refreshes when live events arrive", async () => {
  const sessionKey = "session-live-conversation";
  let browserUrl = new URL(`http://127.0.0.1:4173/?sessionKey=${sessionKey}&view=conversations`);
  const nodes = new Map();
  let generated = 0;
  const makeNode = (id, tagName = "div") => {
    let text = "";
    const node = {
      id, tagName, children: [], attributes: {}, handlers: new Map(), dataset: {},
      className: "", value: "", checked: true, disabled: false, hidden: false, open: false,
      scrollTop: 0, scrollLeft: 0, scrollHeight: 1200,
      style: { setProperty() {} }, classList: { add() {}, remove() {}, contains() { return false; } },
      append(...children) { node.children.push(...children); },
      replaceChildren(...children) { text = ""; node.children.splice(0, node.children.length, ...children); },
      addEventListener(type, handler) { node.handlers.set(type, handler); },
      setAttribute(name, value) { node.attributes[name] = String(value); },
      getAttribute(name) { return node.attributes[name] ?? null; },
      removeAttribute(name) { delete node.attributes[name]; },
      querySelectorAll() { return []; },
      remove() {},
    };
    Object.defineProperty(node, "textContent", {
      get() { return text; },
      set(value) { text = value == null ? "" : String(value); node.children.splice(0); },
    });
    nodes.set(id, node);
    return node;
  };
  const getNode = id => nodes.get(id) ?? makeNode(id);
  const location = Object.fromEntries(["href", "pathname", "search", "hash"].map(key => [key, null]));
  for (const key of Object.keys(location)) Object.defineProperty(location, key, { get: () => browserUrl[key] });
  let conversationLoads = 0;
  let currentRecords = [
    {
      id: "rec-1",
      kind: "message",
      contextKey: "ctx-live-1",
      at: "2026-10-10T07:00:01Z",
      timeBasis: "message",
      value: { role: "user", content: "Initial live user prompt" },
      provenance: { stream: "run-events", field: "message", byteOffset: 10 },
      detailRef: "ref-1",
    },
  ];
  const context = {
    URL, URLSearchParams, location, isCurrentSnapshotResponse, ledgerPageWindow,
    attemptDisclosureIdentity, bindDisclosureState, mergeConversationRecords,
    history: {
      replaceState(_state, _title, url) { browserUrl = new URL(url, browserUrl); },
      pushState(_state, _title, url) { browserUrl = new URL(url, browserUrl); },
    },
    document: { getElementById: getNode, createElement: tag => makeNode(`gen-${generated++}`, tag) },
    window: { addEventListener() {} },
    ResizeObserver: class { observe() {} },
    setInterval() {},
    async fetch(endpoint) {
      if (endpoint.startsWith("/api/conversation?")) {
        conversationLoads += 1;
        return {
          ok: true,
          json: async () => ({
            records: currentRecords,
            sources: [{ stream: "run-events", state: "available" }],
            nextCursor: null,
          }),
        };
      }
      return { ok: true, json: async () => ({ state: "available", activeSessionKey: sessionKey, sessions: [{ sessionKey }] }) };
    },
  };
  const client = await readFile(new URL("../public/local-monitor.js", import.meta.url), "utf8");
  runInNewContext(client.replace(/^import [^\n]+;\n/gm, "").replace(/^void initialize\(\);\s*$/m, "") + `
    globalThis.__renderLiveConversations = snapshot => {
      currentSessionKey = "${sessionKey}";
      currentView = "conversations";
      currentSnapshot = snapshot;
      renderConversations(snapshot);
    };
  `, context, { timeout: 1000 });

  const baseSnapshot = {
    run: { id: "run-live", status: "RUNNING", trees: [] },
    stream: { mode: "live-tail" },
    attempts: [{ role: "worker", status: "RUNNING", treeId: "T1", branchId: "A", revisionId: "A1", contextKey: "ctx-live-1" }],
    events: [{ eventKey: "ev-1", at: "2026-10-10T07:00:01Z", treeId: "T1", branchId: "A", revisionId: "A1", role: "worker" }],
  };
  context.__renderLiveConversations(baseSnapshot);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(conversationLoads, 1);

  // Re-rendering with the exact same snapshot signature does not trigger a duplicate fetch.
  context.__renderLiveConversations(baseSnapshot);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(conversationLoads, 1);

  // When a new live event arrives in the polled snapshot, the active conversation reloads automatically.
  currentRecords = [
    ...currentRecords,
    {
      id: "rec-2",
      kind: "message",
      contextKey: "ctx-live-1",
      at: "2026-10-10T07:00:02Z",
      timeBasis: "message",
      value: { role: "assistant", content: "Streaming live assistant reply" },
      provenance: { stream: "run-events", field: "message", byteOffset: 120 },
      detailRef: "ref-2",
    },
  ];
  context.__renderLiveConversations({
    ...baseSnapshot,
    events: [
      ...baseSnapshot.events,
      { eventKey: "ev-2", at: "2026-10-10T07:00:02Z", treeId: "T1", branchId: "A", revisionId: "A1", role: "worker" },
    ],
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(conversationLoads, 2, "new live snapshot events auto-refresh the active conversation");

  const textOf = node => [node.textContent, ...(node.children ?? []).map(textOf)].filter(Boolean).join("\n");
  const renderedText = textOf(nodes.get("conversation-history"));
  assert.match(renderedText, /Initial live user prompt/);
  assert.match(renderedText, /Streaming live assistant reply/);

  // In-place attempt updates (e.g. toolCallsKnown or status changing without a new events entry) also trigger refresh.
  context.__renderLiveConversations({
    ...baseSnapshot,
    events: [
      ...baseSnapshot.events,
      { eventKey: "ev-2", at: "2026-10-10T07:00:02Z", treeId: "T1", branchId: "A", revisionId: "A1", role: "worker" },
    ],
    attempts: [{ role: "worker", status: "COMPLETED", toolCallsKnown: 2, finishedAt: "2026-10-10T07:00:03Z", treeId: "T1", branchId: "A", revisionId: "A1", contextKey: "ctx-live-1" }],
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(conversationLoads, 3, "in-place attempt status/tool updates auto-refresh the active conversation");
});

test("parseArgs and resolveMonitorConfig support omitted --run, positional run paths, and pi_swarm.mjs --monitor", async () => {
  const defaultParsed = parseArgs(["--port", "8787", "--sessions-root", path.dirname(FIXTURE)]);
  assert.equal(defaultParsed.runDirectory, null);
  assert.equal(defaultParsed.port, 8787);
  const resolved = await resolveMonitorConfig(defaultParsed);
  assert.equal(typeof resolved.runDirectory, "string");
  assert.equal(resolved.runDirectory.length > 0, true);

  const positionalFile = parseArgs([path.join(FIXTURE, "run.json"), "--mode", "live-tail"]);
  assert.equal(positionalFile.runDirectory, FIXTURE);
  assert.equal(positionalFile.mode, "live-tail");

  const swarmPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../pi_swarm.mjs");
  const invalidMonitor = spawnSync(process.execPath, [swarmPath, "--monitor", "--host", "0.0.0.0"], { encoding: "utf8" });
  assert.equal(invalidMonitor.status, 2);
  assert.match(invalidMonitor.stderr, /Usage: node pi_swarm\.mjs --monitor/);
});



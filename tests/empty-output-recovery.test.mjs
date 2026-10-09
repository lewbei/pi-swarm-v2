import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { decideEmptyOutputRecovery } from "../empty-output-recovery.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function execution(overrides = {}) {
  return {
    startToolCallId: "tool-call-1", endToolCallId: "tool-call-1",
    startToolName: "read", endToolName: "read", outcome: "COMPLETED",
    toolProvenance: "TRUSTED_BUILTIN_READ_ONLY", ...overrides,
  };
}

test("empty output retries only when complete telemetry proves no tool started", () => {
  assert.deepEqual(decideEmptyOutputRecovery({ toolExecutions: [], telemetryComplete: true }), {
    decision: "RETRY", reason: "no_tool_execution_started",
  });
  assert.equal(decideEmptyOutputRecovery({ toolExecutions: [], telemetryComplete: false }).decision, "STOP_UNRESOLVED");
  assert.equal(decideEmptyOutputRecovery({ telemetryComplete: true }).decision, "STOP_UNRESOLVED");
});

test("only identity-matched trusted builtin read-only tool activity is recoverable", () => {
  assert.deepEqual(decideEmptyOutputRecovery({ toolExecutions: [execution()], telemetryComplete: true }), {
    decision: "RETRY", reason: "completed_trusted_read_only_tool_activity",
  });
  assert.equal(decideEmptyOutputRecovery({ toolExecutions: [execution({ toolProvenance: "UNKNOWN" })],
    telemetryComplete: true }).decision, "STOP_UNRESOLVED");
  assert.equal(decideEmptyOutputRecovery({ toolExecutions: [execution({ startToolName: "write", endToolName: "write" })],
    telemetryComplete: true }).decision, "STOP_UNRESOLVED");
});

test("side effects, interrupted calls, identity gaps, duplicate IDs, and raw fields fail closed", () => {
  const interrupted = execution({ endToolCallId: null, endToolName: null, outcome: null });
  const mismatched = execution({ endToolCallId: "other-call" });
  const duplicate = [execution(), execution()];
  const withRawArgs = execution({ args: { content: "must not be stored" } });
  assert.deepEqual(decideEmptyOutputRecovery({ toolExecutions: [interrupted], telemetryComplete: true }), {
    decision: "STOP_UNRESOLVED", reason: "tool_execution_completion_unknown",
  });
  assert.deepEqual(decideEmptyOutputRecovery({ toolExecutions: duplicate, telemetryComplete: true }), {
    decision: "STOP_UNRESOLVED", reason: "tool_execution_identity_reused",
  });
  for (const toolExecutions of [
    [execution({ startToolName: "write", endToolName: "write", toolProvenance: "CUSTOM" })],
    [interrupted], [mismatched], duplicate, [withRawArgs],
  ]) {
    assert.equal(decideEmptyOutputRecovery({ toolExecutions, telemetryComplete: true }).decision, "STOP_UNRESOLVED");
  }
});

function redactFixtureEvidence(text) {
  return text
    .replaceAll("raw-fixture-argument-must-not-be-recorded", "[REDACTED_TOOL_ARGUMENT]")
    .replaceAll("raw-fixture-result-must-not-be-recorded", "[REDACTED_TOOL_RESULT]")
    .replace(/https?:\/\/[^\s"'\\)]+/gi, "[REDACTED_URL]")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+\/-]+=*/gi, "$1[REDACTED]")
    .replace(/((?:apiKey|NVIDIA_API_KEY)\s*[:=]\s*)["']?[^"',\s}]+/gi, "$1[REDACTED]");
}

async function preserveFixtureFile(evidenceDir, source, name) {
  try {
    const contents = await readFile(source, "utf8");
    await writeFile(path.join(evidenceDir, name), redactFixtureEvidence(contents), { mode: 0o600 });
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    await writeFile(path.join(evidenceDir, `${name}.missing.json`),
      JSON.stringify({ available: false, reason: "source_missing" }) + "\n", { mode: 0o600 });
  }
}

async function runCli(mode, { maxRunElapsedMs } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-empty-recovery-"));
  const workspace = path.join(directory, "workspace");
  const output = path.join(directory, "run");
  const counterPath = path.join(directory, "counter.json");
  const receiptsPath = path.join(directory, "receipts.jsonl");
  let consoleText = "", stdoutText = "", stderrText = "", exitCode = null, exitSignal = null;
  try {
    await mkdir(workspace);
    await writeFile(path.join(workspace, "task.md"), "Fixture task for safe empty-output recovery.\n");
    await writeFile(counterPath, JSON.stringify({ value: 0 }));
    const env = { ...process.env,
      PI_PROVIDER: "offline-empty-recovery", PI_MODEL: "fixture", PI_SWARM_MAX_TREES: "1",
      PI_SWARM_MAX_EXPANSIONS: "1", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1",
      PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/empty-output-recovery-sdk.mjs"),
      SWARM_EMPTY_RECOVERY_MODE: mode, SWARM_EMPTY_RECOVERY_COUNTER: counterPath,
      SWARM_EMPTY_RECOVERY_RECEIPTS: receiptsPath,
    };
    if (maxRunElapsedMs !== undefined) env.PI_SWARM_MAX_RUN_ELAPSED_MS = String(maxRunElapsedMs);
    delete env.NVIDIA_API_KEY;
    delete env.PI_SWARM_CHECK;
    delete env.PI_SWARM_MAX_ROUNDS;
    delete env.PI_THINKING;
    const child = spawn(process.execPath, [path.join(root, "pi_swarm.mjs"), workspace, output,
      "Inspect task.md and return a shared plan."], { env, cwd: directory });
    child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => { stdoutText += chunk; consoleText += chunk; });
    child.stderr.on("data", chunk => { stderrText += chunk; consoleText += chunk; });
    const killTimer = setTimeout(() => child.kill("SIGKILL"), 25_000);
    [exitCode, exitSignal] = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve([code, signal]));
    }).finally(() => clearTimeout(killTimer));
    let runJsonText;
    try {
      runJsonText = await readFile(path.join(output, "run.json"), "utf8");
    } catch (error) {
      throw new Error(`Child exited without a run report (exit=${exitCode}, signal=${exitSignal ?? "none"}; `
        + `captured stdout=${Buffer.byteLength(stdoutText)} bytes, stderr=${Buffer.byteLength(stderrText)} bytes): ${error.message}`);
    }
    let report;
    try {
      report = JSON.parse(runJsonText);
    } catch (error) {
      throw new Error(`Child produced malformed run.json (${Buffer.byteLength(runJsonText)} bytes; `
        + `captured stdout=${Buffer.byteLength(stdoutText)} bytes, stderr=${Buffer.byteLength(stderrText)} bytes): ${error.message}`);
    }
    const receipts = (await readFile(receiptsPath, "utf8")).trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
    const eventText = await readFile(path.join(output, "events.jsonl"), "utf8");
    const counter = JSON.parse(await readFile(counterPath, "utf8"));
    return { exitCode, report, runJsonText, stdoutText, stderrText, receipts, eventText, consoleText, counter };
  } finally {
    try {
      const evidenceRoot = process.env.LOCAL_EMPTY_RECOVERY_EVIDENCE_ROOT;
      if (evidenceRoot) {
        const evidenceDir = path.join(evidenceRoot, mode);
        await mkdir(evidenceDir, { recursive: true });
        for (const [source, name] of [
          [path.join(output, "run.json"), "run.json"],
          [path.join(output, "events.jsonl"), "events.jsonl"],
          [receiptsPath, "receipts.jsonl"],
          [counterPath, "counter.json"],
        ]) await preserveFixtureFile(evidenceDir, source, name);
        await writeFile(path.join(evidenceDir, "console.txt"), redactFixtureEvidence(consoleText), { mode: 0o600 });
        await writeFile(path.join(evidenceDir, "stdout.txt"), redactFixtureEvidence(stdoutText), { mode: 0o600 });
        await writeFile(path.join(evidenceDir, "stderr.txt"), redactFixtureEvidence(stderrText), { mode: 0o600 });
        await writeFile(path.join(evidenceDir, "run-meta.json"),
          JSON.stringify({ mode, exitCode, exitSignal, maxRunElapsedMs: maxRunElapsedMs ?? null }) + "\n",
          { mode: 0o600 });
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}

test("a completed counter side effect is not repeated after empty model output", { timeout: 30_000 }, async () => {
  const result = await runCli("completed-side-effect");
  assert.equal(result.exitCode, 1, result.consoleText);
  assert.match(result.stdoutText, /counter_increment started/);
  assert.match(result.stdoutText, /agent finished/);
  assert.doesNotMatch(result.stdoutText, /No exported candidate: FAILED/);
  assert.match(result.stderrText, /No exported candidate: FAILED/);
  assert.doesNotMatch(result.stderrText, /counter_increment started/);
  assert.deepEqual(JSON.parse(result.runJsonText), result.report,
    "run.json parser input is the JSON report file, separate from captured child stdout/stderr");
  assert.equal(result.counter.value, 1);
  assert.equal(result.receipts.filter(item => item.type === "prompt").length, 1);
  assert.equal(result.report.trees[0].plannerAttempts.length, 1);
  assert.equal(result.report.trees[0].plannerAttempts[0].emptyOutputRecovery.decision, "STOP_UNRESOLVED");
  assert.equal(result.report.trees[0].plannerAttempts[0].emptyOutputRecovery.telemetryComplete, true);
  assert.equal(result.report.trees[0].plannerAttempts[0].emptyOutputRecovery.toolExecutionCount, 1);
  assert.equal(result.report.trees[0].plannerAttempts[0].toolTelemetryComplete, true);
  assert.equal(result.report.usage.toolCalls, 1);
  assert.equal(result.report.usage.toolCallsKnownSubtotal, 1);
  assert.equal(result.report.usage.toolCallMeasurement, "complete");
  assert.deepEqual(result.report.trees[0].plannerAttempts[0].toolExecutions, [{
    startToolCallId: "fixture-tool-call-1", endToolCallId: "fixture-tool-call-1",
    startToolName: "counter_increment", endToolName: "counter_increment",
    outcome: "COMPLETED", toolProvenance: "UNKNOWN",
  }]);
  assert.ok(!result.eventText.includes("raw-fixture-argument-must-not-be-recorded"));
  assert.ok(!result.eventText.includes("raw-fixture-result-must-not-be-recorded"));
});

test("an interrupted counter tool with unknown completion is not replayed", { timeout: 30_000 }, async () => {
  const result = await runCli("interrupted-side-effect");
  assert.equal(result.exitCode, 1, result.consoleText);
  assert.equal(result.counter.value, 1);
  assert.equal(result.receipts.filter(item => item.type === "prompt").length, 1);
  assert.equal(result.report.trees[0].plannerAttempts.length, 1);
  assert.equal(result.report.trees[0].plannerAttempts[0].emptyOutputRecovery.decision, "STOP_UNRESOLVED");
  assert.equal(result.report.trees[0].plannerAttempts[0].emptyOutputRecovery.telemetryComplete, false);
  assert.equal(result.report.trees[0].plannerAttempts[0].emptyOutputRecovery.toolExecutionCount, 1);
  assert.equal(result.report.trees[0].plannerAttempts[0].toolTelemetryComplete, false);
  assert.equal(result.report.usage.toolCalls, 1, "observed tool starts are retained as a known lower bound");
  assert.equal(result.report.usage.toolCallsKnownSubtotal, 1);
  assert.equal(result.report.usage.toolCallMeasurement, "partial or unavailable per attempt");
  assert.deepEqual(result.report.trees[0].plannerAttempts[0].toolExecutions, [{
    startToolCallId: "fixture-tool-call-1", endToolCallId: null,
    startToolName: "counter_increment", endToolName: null,
    outcome: null, toolProvenance: "UNKNOWN",
  }]);
  assert.ok(!result.eventText.includes("raw-fixture-argument-must-not-be-recorded"));
  assert.ok(!result.eventText.includes("raw-fixture-result-must-not-be-recorded"));
});

test("whole-run deadline aborts a pending SDK prompt without a second request", { timeout: 30_000 }, async () => {
  const startedAt = Date.now();
  const maxRunElapsedMs = 750;
  const result = await runCli("pending-until-abort", { maxRunElapsedMs });
  assert.equal(result.exitCode, 1, result.consoleText);
  assert.equal(result.counter.value, 0);
  assert.equal(result.receipts.filter(item => item.type === "prompt").length, 1);
  assert.equal(result.receipts.filter(item => item.type === "abort").length, 1);
  assert.equal(result.report.status, "INTERRUPTED");
  assert.equal(result.report.coordinator.stopReason, "run_elapsed_time_ceiling_reached");
  assert.equal(result.report.runExecution.cancellationReason, "deadline");
  assert.equal(result.report.runExecution.maxElapsedMs, maxRunElapsedMs);
  assert.equal(result.report.trees[0].plannerAttempts.length, 1);
  assert.equal(result.report.trees[0].plannerAttempts[0].status, "INTERRUPTED");
  assert.equal(result.report.trees[0].plannerAttempts[0].toolTelemetryComplete, false);
  assert.equal(result.report.trees[0].plannerAttempts[0].emptyOutputRecovery, undefined);
  assert.equal(result.report.usage.toolCalls, 0, "no observed starts means the lower bound remains zero");
  assert.equal(result.report.usage.toolCallsKnownSubtotal, 0);
  assert.equal(result.report.usage.toolCallMeasurement, "partial or unavailable per attempt");
  assert.ok(Date.now() - startedAt < 5_000, "whole-run deadline should beat the ten-minute session timeout");
});

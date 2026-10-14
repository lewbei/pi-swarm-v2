import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { findPiSdkEntry } from "../pi_swarm.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const sdkEntry = process.env.PI_SWARM_REAL_SDK_MODULE || await findPiSdkEntry();
process.env.PI_SWARM_REAL_SDK_MODULE = sdkEntry;

async function run(mode, expectedAttempts = 2) {
  const evidenceRoot = process.env.PI_SWARM_USAGE_EVIDENCE_ROOT;
  const directory = evidenceRoot ? path.join(path.resolve(evidenceRoot), mode)
    : await mkdtemp(path.join(os.tmpdir(), "pi-usage-provenance-"));
  const workspace = path.join(directory, "workspace"), agentDir = path.join(directory, "agent"),
    output = path.join(directory, "run"), receiptFile = path.join(directory, "sdk.jsonl");
  try {
    if (evidenceRoot) await mkdir(directory, { recursive: true });
    await mkdir(workspace);
    await mkdir(agentDir);
    await writeFile(path.join(workspace, "task.md"), "Offline usage regression task.\n");
    await writeFile(path.join(agentDir, "models.json"), JSON.stringify({ providers: { replay: {
      baseUrl: "https://offline.invalid/v1", api: "openai-completions", apiKey: "offline-fixture",
      models: [{ id: "usage", name: "Offline usage fixture", reasoning: false, input: ["text"],
        contextWindow: 32000, maxTokens: 1000 }],
    } } }));
    const env = { ...process.env, PI_PROVIDER: "replay", PI_MODEL: "usage", PI_CODING_AGENT_DIR: agentDir,
      PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/usage-provenance-sdk.mjs"),
      PI_SWARM_REAL_SDK_MODULE: path.resolve(sdkEntry), SWARM_USAGE_MODE: mode, SWARM_USAGE_RECEIPTS: receiptFile,
      PI_SWARM_MAX_TREES: "1", PI_SWARM_MAX_EXPANSIONS: "1", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1" };
    delete env.PI_SWARM_CHECK;
    delete env.PI_SWARM_MAX_ROUNDS;
    delete env.PI_THINKING;
    const child = spawn(process.execPath, [path.join(root, "pi_swarm.mjs"), workspace, output, "Inspect task.md."],
      { env, cwd: directory });
    let consoleText = "";
    child.stdout.on("data", chunk => consoleText += chunk);
    child.stderr.on("data", chunk => consoleText += chunk);
    const exitCode = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    if (evidenceRoot) await writeFile(path.join(directory, "cli.log"), consoleText);
    const report = JSON.parse(await readFile(path.join(output, "run.json"), "utf8"));
    const receipts = (await readFile(receiptFile, "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    assert.equal(exitCode, 1, consoleText);
    assert.equal(report.status, "FAILED", "deliberate planner-only failure must stop before branches");
    assert.equal(report.trees.length, 1);
    assert.equal(report.trees[0].branches.length, 0, "no worker or Docker path is needed");
    const attempts = [...report.trees[0].plannerAttempts, ...report.trees[0].plannerRepairAttempts];
    assert.equal(attempts.length, expectedAttempts, "existing empty retry or plan-format repair remains bounded");
    assert.ok(receipts.filter(item => item.type === "fetch").every(item => item.hostname === "offline.invalid"));
    return { report, receipts, attempts };
  } finally {
    if (!evidenceRoot) await rm(directory, { recursive: true, force: true });
  }
}

const assistants = result => result.receipts.filter(item => item.type === "assistant_end").map(item => item.message);
const fetches = result => result.receipts.filter(item => item.type === "fetch");

function assertUnknown(result) {
  assert.equal(result.report.usage.tokens.total, null, "SDK defaults cannot establish a complete measured total");
  assert.equal(result.report.usage.tokens.completeness, "partial or unavailable");
  assert.match(result.report.usage.tokens.reason, /\S/);
  assert.equal(result.report.usage.measuredAttempts, 0);
  for (const attempt of result.attempts) {
    assert.equal(attempt.usage.tokens?.total ?? null, null);
    assert.match(attempt.usage.tokens?.reason || attempt.usage.reason || "", /\S/);
  }
}

test("real SDK HTTP429 default zero usage remains unknown", async () => {
  const result = await run("rate-limit");
  assert.equal(fetches(result).length, 2);
  assert.equal(assistants(result).length, 2);
  assert.ok(assistants(result).every(message => message.stopReason === "error" && message.usage.totalTokens === 0));
  assert.equal(result.receipts.filter(item => item.type === "provider_chunk").length, 0);
  assertUnknown(result);
});

test("real SDK HTTP200 empty response without usage remains unknown", async () => {
  const result = await run("empty-no-usage");
  assert.equal(fetches(result).length, 2);
  assert.ok(assistants(result).every(message => message.stopReason === "stop" && message.usage.totalTokens === 0));
  assert.ok(result.attempts.every(attempt => attempt.status === "EMPTY_REPLY"));
  assertUnknown(result);
});

test("real SDK successful nonempty response without usage remains unknown", async () => {
  const result = await run("text-no-usage");
  assert.equal(fetches(result).length, 2);
  assert.ok(assistants(result).every(message => message.stopReason === "stop" && message.usage.totalTokens === 0));
  assert.ok(result.attempts.every(attempt => attempt.status === "SUCCEEDED"));
  assertUnknown(result);
});

test("real SDK positive usage survives empty response recovery", async () => {
  const result = await run("empty-positive");
  assert.equal(fetches(result).length, 2);
  assert.ok(result.attempts.every(attempt => attempt.status === "EMPTY_REPLY" && attempt.usage.tokens.total === 15));
  assert.equal(result.report.usage.tokens.total, 30);
  assert.equal(result.report.usage.tokens.measuredSubtotal, 30);
  assert.equal(result.report.usage.measuredAttempts, 2);
});

test("real SDK mixed native read and unmeasured error preserves partial subtotals", async () => {
  const result = await run("mixed-read-rate-limit", 1);
  assert.equal(fetches(result).length, 2);
  const reads = result.receipts.filter(item => item.type === "tool_end");
  assert.equal(reads.length, 1);
  assert.ok(reads.every(item => item.toolName === "read" && item.isError === false));
  assert.equal(result.report.usage.toolCalls, 1);
  assert.equal(result.report.usage.toolCallsKnownSubtotal, 1);
  assert.equal(result.report.usage.toolCallMeasurement, "partial or unavailable per attempt");
  assertUnknown(result);
  assert.equal(result.attempts.length, 1, "do not submit a second planner invocation after an observed tool start with incomplete telemetry");
  assert.equal(result.attempts[0].usage.tokens.measuredSubtotal, 15);
  assert.equal(result.attempts[0].emptyOutputRecovery?.decision, "STOP_UNRESOLVED");
  assert.equal(result.attempts[0].emptyOutputRecovery?.reason, "tool_execution_telemetry_incomplete");
  assert.equal(result.attempts[0].emptyOutputRecovery?.telemetryComplete, false);
  assert.equal(result.report.usage.tokens.measuredSubtotal, 15, "all known partial usage must remain counted");
});

test("real SDK positive usage survives error completion", async () => {
  const result = await run("error-positive");
  assert.equal(fetches(result).length, 2);
  assert.ok(assistants(result).every(message => message.stopReason === "error" && message.usage.totalTokens === 15));
  assert.ok(result.attempts.every(attempt => attempt.usage.tokens.total === 15));
  assert.equal(result.report.usage.tokens.total, 30);
  assert.equal(result.report.usage.measuredAttempts, 2);
});

test("real SDK positive usage survives aborted completion", async () => {
  const result = await run("aborted-positive");
  assert.equal(fetches(result).length, 2);
  assert.ok(assistants(result).every(message => message.stopReason === "aborted" && message.usage.totalTokens === 15));
  assert.ok(result.attempts.every(attempt => attempt.usage.tokens.total === 15));
  assert.equal(result.report.usage.tokens.total, 30);
  assert.equal(result.report.usage.measuredAttempts, 2);
});

test("real SDK ordinary positive totals do not count reasoning twice", async () => {
  const result = await run("measured-text");
  assert.equal(fetches(result).length, 2);
  assert.ok(result.attempts.every(attempt => attempt.status === "SUCCEEDED" && attempt.usage.tokens.total === 15));
  assert.equal(result.report.usage.tokens.input, 20);
  assert.equal(result.report.usage.tokens.output, 10);
  assert.equal(result.report.usage.tokens.reasoning, 6);
  assert.equal(result.report.usage.tokens.total, 30);
  assert.equal(result.report.usage.tokens.measuredSubtotal, 30);
  assert.equal(result.report.usage.costUsd, null, "zero pricing metadata is still unknown cost");
});

test("real SDK explicitly zero provider usage stays conservatively unknown", async () => {
  const result = await run("explicit-zero");
  assert.equal(result.receipts.filter(item => item.type === "provider_chunk" && item.chunk.usage).length, 2);
  assert.ok(assistants(result).every(message => message.usage.totalTokens === 0));
  assertUnknown(result);
});

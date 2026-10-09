import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const sdkEntry = process.env.PI_SWARM_REAL_SDK_MODULE;
if (!sdkEntry) throw new Error("Set PI_SWARM_REAL_SDK_MODULE to the actual installed SDK.");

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

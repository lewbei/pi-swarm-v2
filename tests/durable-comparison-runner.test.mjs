import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { prepareDurableComparisonRun, runDurableTwoArmComparison } from "../scripts/durable-comparison-runner.mjs";

const hash = digit => digit.repeat(64);
const manifest = () => ({
  sourceIdentitySha256: hash("a"), taskSha256: hash("b"),
  accountingReceiptSha256: hash("c"), remainingAttemptBudget: 24,
  model: { provider: "nvidia-diffusiongemma", id: "google/diffusiongemma-26b-a4b-it", api: "openai-completions" },
  decodingSettingsSha256: hash("3"),
  checkerImageDigest: "sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9",
  parserSha256: hash("4"), authorizationReceiptSha256: hash("5"),
  limits: { totalPhysicalAttempts: 24, attemptsPerRollingMinute: 10, minimumDispatchSpacingMs: 6_000,
    maximumInflight: 1, maximumRetries: 0, deadlineMs: 1_200_000 },
  arms: [
    { id: "baseline", promptSha256: hash("d"), systemPromptSha256: hash("e"), stateIdentitySha256: hash("1") },
    { id: "pi_swarm", promptSha256: hash("f"), systemPromptSha256: hash("0"), stateIdentitySha256: hash("2") },
  ],
});

test("comparison preflight durably writes its manifest and journal without dispatching", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-comparison-preflight-"));
  const outputDirectory = path.join(root, "prepared-run");
  try {
    const prepared = await prepareDurableComparisonRun({ outputDirectory, manifest: manifest(),
      now: () => "2026-10-10T00:00:00.000Z" });
    const savedManifest = JSON.parse(await readFile(prepared.manifestPath, "utf8"));
    const journal = (await readFile(prepared.journalPath, "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    assert.equal(savedManifest.state, "PREPARED_NO_DISPATCH");
    assert.equal(savedManifest.sourceIdentitySha256, hash("a"));
    assert.equal(journal.length, 1);
    assert.equal(journal[0].event, "comparison_prepared");
    assert.equal(journal[0].manifestSha256, prepared.manifestSha256);
    assert.deepEqual((await readdir(outputDirectory)).sort(), ["RUN_MANIFEST.json", "attempt-journal.jsonl"]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("each arm's journal record is durable before the injected adapter is invoked", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-comparison-run-"));
  const outputDirectory = path.join(root, "two-arm-run");
  const calls = [];
  try {
    const result = await runDurableTwoArmComparison({ outputDirectory, manifest: manifest(),
      now: (() => { let count = 0; return () => `2026-10-10T00:00:${String(count++).padStart(2, "0")}.000Z`; })(),
      dispatchArm: async ({ attemptId, arm, manifest: frozen }) => {
        calls.push(arm.id);
        assert.equal(frozen.state, "PREPARED_NO_DISPATCH");
        const journal = (await readFile(path.join(outputDirectory, "attempt-journal.jsonl"), "utf8"))
          .trim().split(/\r?\n/).map(JSON.parse);
        assert.equal(journal.at(-2).event, "attempt_prepared");
        assert.equal(journal.at(-1).event, "submission_may_begin");
        assert.equal(journal.at(-1).attemptId, attemptId);
        return { fixture: "offline-only", armId: arm.id, attemptId };
      } });
    assert.deepEqual(calls, ["baseline", "pi_swarm"]);
    assert.equal(result.outcomes.length, 2);
    const records = (await readFile(result.journalPath, "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    assert.equal(records.at(-1).event, "comparison_complete");
    assert.equal(records.filter(record => record.event === "submission_returned").length, 2);
    assert.equal((await readdir(outputDirectory)).filter(name => name.endsWith(".receipt.json")).length, 2);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("a run-directory persistence failure prevents adapter invocation", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-comparison-no-write-"));
  let calls = 0;
  try {
    await assert.rejects(runDurableTwoArmComparison({ outputDirectory: root, manifest: manifest(),
      dispatchArm: async () => { calls++; return {}; } }), /EEXIST/);
    assert.equal(calls, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

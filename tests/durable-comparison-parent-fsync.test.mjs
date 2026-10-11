import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const originalOpen = fs.open;
const events = [];
fs.open = async (...args) => {
  const file = path.resolve(String(args[0]));
  const handle = await originalOpen(...args);
  const sync = handle.sync.bind(handle);
  events.push({ type: "open", file });
  handle.sync = async () => {
    events.push({ type: "sync", file });
    return sync();
  };
  return handle;
};
syncBuiltinESMExports();
const { prepareDurableComparisonRun } = await import("../scripts/durable-comparison-runner.mjs?parent-directory-fsync-test");

const hash = value => value.repeat(64);
const manifest = () => ({
  sourceIdentitySha256: hash("a"), taskSha256: hash("b"), accountingReceiptSha256: hash("c"),
  remainingAttemptBudget: 24,
  model: { provider: "nvidia-diffusiongemma", id: "google/diffusiongemma-26b-a4b-it", api: "openai-completions" },
  decodingSettingsSha256: hash("3"), checkerImageDigest: "sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9",
  parserSha256: hash("4"), authorizationReceiptSha256: hash("5"),
  limits: { totalPhysicalAttempts: 24, attemptsPerRollingMinute: 10, minimumDispatchSpacingMs: 6_000,
    maximumInflight: 1, maximumRetries: 0, deadlineMs: 1_200_000 },
  arms: [
    { id: "baseline", promptSha256: hash("d"), systemPromptSha256: hash("e"), stateIdentitySha256: hash("1") },
    { id: "pi_swarm", promptSha256: hash("f"), systemPromptSha256: hash("0"), stateIdentitySha256: hash("2") },
  ],
});

test("comparison preparation fsyncs the parent directory after mkdir and the run directory after its files", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pi-swarm-parent-fsync-"));
  const runDirectory = path.join(root, "prepared-run");
  try {
    await prepareDurableComparisonRun({ outputDirectory: runDirectory, manifest: manifest() });
    const firstRunFile = events.findIndex(event => event.type === "open" && event.file === path.join(runDirectory, "RUN_MANIFEST.json"));
    const parentSync = events.findIndex(event => event.type === "sync" && event.file === root);
    const manifestSync = events.findIndex(event => event.type === "sync" && event.file === path.join(runDirectory, "RUN_MANIFEST.json"));
    const journalSync = events.findIndex(event => event.type === "sync" && event.file === path.join(runDirectory, "attempt-journal.jsonl"));
    const runDirectorySync = events.findIndex(event => event.type === "sync" && event.file === runDirectory);
    assert.ok(parentSync >= 0, "new run directory's parent must be fsynced");
    assert.ok(parentSync < firstRunFile, "parent fsync must happen before creating the manifest");
    assert.ok(manifestSync >= 0 && journalSync > manifestSync, "both run files must be fsynced");
    assert.ok(runDirectorySync > journalSync, "run directory must be fsynced after its files are durable");
  } finally {
    fs.open = originalOpen;
    syncBuiltinESMExports();
    await fs.rm(root, { recursive: true, force: true });
  }
});

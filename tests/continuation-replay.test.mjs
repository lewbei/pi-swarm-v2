import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runtime = process.env.PI_SWARM_CONTINUATION_TEST_RUNTIME || path.join(root, "pi_swarm.mjs");
const api = await import(pathToFileURL(runtime));
const fixture = path.join(root, "tests/fixtures/continuation-replay");
async function source(id) {
  const manifest = JSON.parse(await readFile(path.join(fixture, "manifest.json"), "utf8"));
  const entry = manifest.worlds.find(item => item.id === id);
  assert.ok(entry, "captured oracle world: " + id);
  const file = path.resolve(fixture, entry.file);
  return { ...entry, file, receipt: { ...entry.receipt, path: file } };
}
const policy = tolerance => ({ schemaVersion: 1, id: "stagnation-" + tolerance, maxStagnantExpansions: tolerance });
async function finish(entry, tolerance) {
  const replay = await api.openContinuationReplay(entry.file, entry.receipt, entry.context, policy(tolerance));
  for (const id of ["A", "B", "C", "D"]) {
    while (replay.observe().status === "READY" && replay.observe().branches.find(branch => branch.id === id).status === "ACTIVE") {
      const result = replay.step(id);
      if (result.status !== "OBSERVED") break;
    }
  }
  return replay.observe();
}

test("F1: a repair after repeated failure is reached only by the permissive rule", async () => {
  assert.equal(typeof api.openContinuationReplay, "function", "bounded continuation replay public seam");
  const entry = await source("helpful");
  const strict = await finish(entry, 1), permissive = await finish(entry, 2);
  assert.equal(strict.status, "COMPLETED");
  assert.equal(permissive.status, "COMPLETED");
  assert.deepEqual(strict.branches.map(branch => [branch.id, branch.status, branch.revisions.length]),
    [["A", "STAGNATED", 2], ["B", "STAGNATED", 2], ["C", "STAGNATED", 2], ["D", "STAGNATED", 2]]);
  assert.deepEqual(permissive.branches.map(branch => [branch.id, branch.status, branch.revisions.length]),
    [["A", "SOLVED", 3], ["B", "STAGNATED", 3], ["C", "STAGNATED", 3], ["D", "STAGNATED", 3]]);
  assert.deepEqual(strict.score, { verifiedSuccess: 0, recordedSdkAttempts: 17 });
  assert.deepEqual(permissive.score, { verifiedSuccess: 1, recordedSdkAttempts: 25 });
  assert.equal(strict.measurements.tokens.total, 255);
  assert.equal(permissive.measurements.tokens.total, 375);
  assert.deepEqual(permissive.eligibleRevisionUids, ["T1/A3"]);
  assert.equal(permissive.historicalOnly, true);
  assert.equal(permissive.newModelCalls, 0);
  assert.equal(permissive.champion, null);
});

test("F2: useless extra repairs cost more without earning solution credit", async () => {
  const entry = await source("useless");
  assert.deepEqual((await finish(entry, 1)).score, { verifiedSuccess: 0, recordedSdkAttempts: 17 });
  assert.deepEqual((await finish(entry, 2)).score, { verifiedSuccess: 0, recordedSdkAttempts: 25 });
});

test("F2: an unrecorded continuation is unscored even when another branch solved", async () => {
  for (const name of ["missing", "mixed-missing"]) {
    const view = await finish(await source(name), 2);
    assert.equal(view.status, "UNOBSERVED");
    assert.equal(view.reason, "recorded_continuation_missing");
    assert.equal(view.score, null);
    assert.deepEqual(view.eligibleRevisionUids, []);
    assert.equal(view.champion, null);
  }
});

test("F4: malformed reviews fail; valid UNKNOWN continues; final permitted success solves", async () => {
  const mixed = await finish(await source("mixed"), 2);
  assert.deepEqual(mixed.branches.map(branch => [branch.id, branch.status, branch.revisions.length]),
    [["A", "SOLVED", 1], ["B", "SOLVED", 3], ["C", "STAGNATED", 3], ["D", "FAILED", 1]]);
  assert.deepEqual(mixed.eligibleRevisionUids, ["T1/A1", "T1/B3"]);
  assert.deepEqual(mixed.score, { verifiedSuccess: 1, recordedSdkAttempts: 18 });
  assert.equal(mixed.measurements.tokens.total, 270, "exhausted retry included; source comparator excluded");
  assert.equal(mixed.branches[3].revisions[0].checkStatus, "PASS");
  assert.equal(mixed.comparisonStatus, "UNOBSERVED_PRECOMPARISON_ONLY");
  const unknown = await finish(await source("unknown"), 2);
  assert.equal(unknown.branches[0].revisions[0].decision, "UNKNOWN");
  assert.equal(unknown.branches[0].revisions[0].verifierStatus, "SUCCEEDED");
  assert.equal(unknown.branches[0].status, "SOLVED");
  assert.deepEqual(unknown.eligibleRevisionUids, ["T1/A2"]);
  assert.deepEqual(unknown.score, { verifiedSuccess: 1, recordedSdkAttempts: 23 });
});

test("F5: views expose only the selected branch prefix and cannot grant early authority", async () => {
  const entry = await source("helpful");
  const replay = await api.openContinuationReplay(entry.file, entry.receipt, entry.context, policy(1));
  const start = replay.observe();
  assert.ok(start.branches.every(branch => branch.revisions.length === 0));
  assert.equal(start.score, null);
  assert.equal(replay.step("A").status, "OBSERVED");
  const one = replay.observe();
  assert.equal(one.branches[0].revisions.length, 1);
  assert.ok(one.branches.slice(1).every(branch => branch.revisions.length === 0));
  assert.ok(!JSON.stringify(one).includes("T1/A3"));
  assert.ok(!JSON.stringify(one).includes("diagnosis"));
  assert.ok(!JSON.stringify(one).includes("memoryRecords"));
  assert.ok(Object.isFrozen(one.branches[0].revisions));
  assert.equal(replay.step("A").status, "OBSERVED");
  assert.equal(replay.step("A").status, "INVALID_ACTION");
  assert.equal(replay.observe().branches[0].status, "STAGNATED");
  assert.equal(replay.observe().score, null);
  assert.equal(replay.step("foreign").status, "INVALID_ACTION");
});

test("F2/F7: both policies use the same complete pool and report a trade-off, never adoption", async () => {
  assert.equal(typeof api.compareContinuationPolicies, "function", "common-pool comparison public seam");
  const input = { schemaVersion: 1, worlds: [await source("helpful"), await source("useless")] };
  const report = await api.compareContinuationPolicies(input);
  assert.equal(report.mode, "HISTORICAL_CONTINUATION_COMPARISON");
  assert.deepEqual(report.worlds.map(world => world.id), ["helpful", "useless"]);
  assert.deepEqual(report.policies.map(item => [item.policy.maxStagnantExpansions, item.score]),
    [[1, { verifiedWorlds: 0, recordedSdkAttempts: 34 }], [2, { verifiedWorlds: 1, recordedSdkAttempts: 50 }]]);
  assert.equal(report.comparison.conclusion, "QUALITY_EFFORT_TRADEOFF");
  assert.equal(report.adoption, "NOT_EVALUATED");
  assert.equal(report.newModelCalls, 0);
  const unsupported = await api.compareContinuationPolicies({ schemaVersion: 1,
    worlds: [await source("helpful"), await source("missing")] });
  assert.equal(unsupported.comparison.conclusion, "NO_COMPARATIVE_EVIDENCE");
  assert.ok(unsupported.policies.every(item => item.score === null));
  assert.deepEqual(unsupported.comparison.unsupportedWorldIds, ["missing"]);
});

test("F7: empty, duplicate and malformed pools cannot be compared", async () => {
  const entry = await source("helpful");
  await assert.rejects(() => api.compareContinuationPolicies({ schemaVersion: 1, worlds: [] }), /empty|pool/i);
  await assert.rejects(() => api.compareContinuationPolicies({ schemaVersion: 1, worlds: [entry, entry] }), /duplicate/i);
  await assert.rejects(() => api.compareContinuationPolicies({ schemaVersion: 1, worlds: [entry, { ...entry, id: "copy" }] }), /duplicate/i);
  await assert.rejects(() => api.compareContinuationPolicies({ schemaVersion: 1, worlds: [entry], deploy: true }), /field|key/i);
});

test("F7: create-only CLI compares offline, resolves input paths and preserves failures", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-continuation-cli-"));
  const inputFile = path.join(directory, "input.json"), output = path.join(directory, "out.json");
  const invoke = () => spawnSync(process.execPath, [runtime, "--compare-continuations", inputFile, output], {
    cwd: directory, encoding: "utf8", env: { ...process.env, PATH: "", PI_SWARM_SDK_MODULE: "/missing-sdk.mjs",
      PI_SWARM_MAX_EXPANSIONS: "invalid", PI_SWARM_CHECK: "/missing-check.json" }, timeout: 10000 });
  const input = async ids => ({ schemaVersion: 1, worlds: await Promise.all(ids.map(async id => {
    const entry = await source(id), file = path.relative(directory, entry.file);
    return { ...entry, file, receipt: { ...entry.receipt, path: file } };
  })) });
  try {
    await writeFile(inputFile, JSON.stringify(await input(["helpful", "useless"])));
    const result = invoke();
    assert.equal(result.status, 0, result.stderr);
    const contents = await readFile(output, "utf8"), report = JSON.parse(contents);
    assert.equal(report.comparison.conclusion, "QUALITY_EFFORT_TRADEOFF");
    assert.equal(report.newModelCalls, 0);
    assert.notEqual(invoke().status, 0, "existing output cannot be overwritten");
    assert.equal(await readFile(output, "utf8"), contents);
    await rm(output);
    await writeFile(inputFile, JSON.stringify(await input(["helpful", "missing"])));
    assert.equal(invoke().status, 1, "valid unobserved pool publishes diagnostics with nonzero exit");
    assert.equal(JSON.parse(await readFile(output, "utf8")).comparison.conclusion, "NO_COMPARATIVE_EVIDENCE");
    await rm(output);
    const bad = await input(["helpful"]); bad.worlds[0].receipt.sha256 = "0".repeat(64);
    await writeFile(inputFile, JSON.stringify(bad));
    assert.notEqual(invoke().status, 0);
    await assert.rejects(() => readFile(output), { code: "ENOENT" }, "integrity failure publishes nothing");
    await writeFile(inputFile, "{");
    assert.notEqual(invoke().status, 0);
    await assert.rejects(() => readFile(output), { code: "ENOENT" });
  } finally { await rm(directory, { recursive: true, force: true }); }
});

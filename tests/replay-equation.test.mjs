import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { resolveHistoricalArtifactPath } from "./helpers/historical-paths.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const api = await import(pathToFileURL(path.join(root, "pi_swarm.mjs")));
const rho = [0, 0.25, 0.5, 0.75, 1];
const world = () => ({ id: "worked-paper-example", referenceDiscoveryNodes: 10, referenceBestScore: 100,
  budgetSweep: [[0, 0, 0], [2, 40, 1], [4, 70, 2], [6, 60, 2], [8, 100, 2]]
    .map(([discoveryNodes, bestRevealedScore, completedBatches], index) =>
      ({ rho: rho[index], discoveryNodes, bestRevealedScore, completedBatches })) });
const input = () => ({ schemaVersion: 1, lambda: 0.1, worlds: [world()] });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != independently derived ${expected}`);

test("E1: official v2 Equation1 matches an independently worked frontier and five-entry penalty", () => {
  assert.equal(typeof api.scoreDreamRsiObjective, "function", "paper equation public seam");
  const result = api.scoreDreamRsiObjective(input()), one = result.worlds[0];
  assert.equal(result.objectiveId, "dream-rsi-v2-equation-1");
  assert.equal(result.status, "SCORED");
  assert.deepEqual(one.frontier.map(point => [point.discoveryNodes, point.attainment]), [[0, 0], [2, 0.4], [4, 0.7], [8, 1]]);
  near(one.normalizedHypervolume, 0.56);
  near(one.parallelismPenalty, 19 / 60);
  near(one.value, 317 / 600);
  near(result.value, 317 / 600);
  assert.equal(result.solutionAuthority, false);
  assert.deepEqual(result.budgetPreferences, rho);
});

test("E2: missing inputs and nonpositive normalizers cannot produce a partial-pool score", async t => {
  for (const [label, change, expectedReason] of [
    ["unspecified lambda", value => { value.lambda = null; }, "lambda_unavailable"],
    ["unknown reference nodes", value => { value.worlds[0].referenceDiscoveryNodes = null; }, "reference_discovery_nodes_unavailable"],
    ["unknown reference score", value => { value.worlds[0].referenceBestScore = null; }, "reference_best_score_unavailable"],
    ["zero reference score", value => { value.worlds[0].referenceBestScore = 0; }, "reference_best_score_not_positive"],
    ["missing sweep", value => { value.worlds[0].budgetSweep = null; }, "budget_sweep_unavailable"],
    ["incomplete sweep", value => { value.worlds[0].budgetSweep.pop(); }, "budget_preference_missing"],
    ["missing batch measurement", value => { value.worlds[0].budgetSweep[2].completedBatches = null; }, "completed_batches_unavailable"],
    ["unknown revealed nodes", value => { value.worlds[0].budgetSweep[2].discoveryNodes = null; }, "discovery_nodes_unavailable"],
    ["unknown revealed score", value => { value.worlds[0].budgetSweep[2].bestRevealedScore = null; }, "revealed_score_unavailable"],
  ]) await t.test(label, () => {
    const value = input(); change(value);
    const result = api.scoreDreamRsiObjective(value);
    assert.equal(result.status, "UNAVAILABLE");
    assert.equal(result.value, null);
    assert.ok(result.worlds[0].reasons.includes(expectedReason));
  });
  const value = input();
  value.worlds.push({ ...world(), id: "all-failure-world", referenceBestScore: 0 });
  const result = api.scoreDreamRsiObjective(value);
  assert.equal(result.worlds.length, 2);
  near(result.worlds[0].value, 317 / 600);
  assert.equal(result.worlds[1].value, null);
  assert.equal(result.value, null, "unavailable world is not silently dropped");
});

test("E1: dominated/equal points are removed only from the frontier; averaging and clipping are exact", () => {
  const value = input(), one = value.worlds[0];
  one.referenceDiscoveryNodes = 4; one.referenceBestScore = 10;
  one.budgetSweep = [[1, 2, 1], [1, 2, 1], [2, 2, 1], [3, 6, 1], [4, 6, 2]]
    .map(([discoveryNodes, bestRevealedScore, completedBatches], index) =>
      ({ rho: rho[index], discoveryNodes, bestRevealedScore, completedBatches }));
  value.lambda = 0;
  const result = api.scoreDreamRsiObjective(value);
  assert.deepEqual(result.worlds[0].frontier, [{ discoveryNodes: 1, attainment: 0.2 }, { discoveryNodes: 3, attainment: 0.6 }]);
  near(result.value, 0.25);
  near(result.worlds[0].parallelismPenalty, 2 / 3);

  const edge = input();
  edge.worlds[0].budgetSweep = rho.map(preference => ({ rho: preference, discoveryNodes: 10,
    bestRevealedScore: 100, completedBatches: 10 }));
  const costly = api.scoreDreamRsiObjective(edge);
  assert.equal(costly.worlds[0].normalizedHypervolume, 0, "quality first found at full cost has zero area");
  near(costly.value, -0.1, "penalty-dominated objective is not clipped");
  edge.worlds[0].budgetSweep = rho.map(preference => ({ rho: preference, discoveryNodes: 0,
    bestRevealedScore: 0, completedBatches: 0 }));
  assert.equal(api.scoreDreamRsiObjective(edge).value, 0);
  const averaged = input(); averaged.worlds.push({ ...edge.worlds[0], id: "zero-probe-world" });
  near(api.scoreDreamRsiObjective(averaged).value, 317 / 1200);

  const clipped = input(); clipped.lambda = 0;
  clipped.worlds[0].budgetSweep[1].bestRevealedScore = -10;
  clipped.worlds[0].budgetSweep[2].bestRevealedScore = 200;
  assert.deepEqual(api.scoreDreamRsiObjective(clipped).worlds[0].points.map(point => point.attainment), [0, 0, 1, 0.6, 1]);
});

test("E2: available components survive missing terms, and caller input cannot mutate frozen output", () => {
  const value = input(); value.lambda = null;
  const result = api.scoreDreamRsiObjective(value);
  near(result.worlds[0].normalizedHypervolume, 0.56);
  near(result.worlds[0].parallelismPenalty, 19 / 60);
  assert.equal(result.worlds[0].value, null);
  assert.ok(Object.isFrozen(result.worlds[0].frontier));
  value.worlds[0].budgetSweep[1].bestRevealedScore = 90;
  assert.equal(result.worlds[0].points[1].bestRevealedScore, 40);
  assert.throws(() => { result.worlds[0].points[1].attainment = 0.9; }, TypeError);
  const missingBatch = input(); missingBatch.worlds[0].budgetSweep[2].completedBatches = null;
  const partial = api.scoreDreamRsiObjective(missingBatch).worlds[0];
  near(partial.normalizedHypervolume, 0.56);
  assert.equal(partial.parallelismPenalty, null);
  const empty = input(); empty.worlds[0].referenceDiscoveryNodes = 0;
  empty.worlds[0].budgetSweep = rho.map(preference => ({ rho: preference, discoveryNodes: 0, bestRevealedScore: 0, completedBatches: 0 }));
  assert.equal(api.scoreDreamRsiObjective(empty).value, null);
  assert.ok(api.scoreDreamRsiObjective(empty).worlds[0].reasons.includes("reference_discovery_nodes_not_positive"));
});

test("E2: malformed, duplicate and impossible arithmetic inputs are rejected", async t => {
  for (const [label, change] of [
    ["unknown field", value => { value.authorize = true; }],
    ["missing explicit lambda", value => { delete value.lambda; }],
    ["wrong schema", value => { value.schemaVersion = 2; }],
    ["empty world pool", value => { value.worlds = []; }],
    ["duplicate world", value => { value.worlds.push(structuredClone(value.worlds[0])); }],
    ["foreign world field", value => { value.worlds[0].sdkAttempts = 10; }],
    ["foreign point field", value => { value.worlds[0].budgetSweep[1].tokens = 10; }],
    ["duplicate preference", value => { value.worlds[0].budgetSweep[1].rho = 0; }],
    ["foreign preference", value => { value.worlds[0].budgetSweep[1].rho = 0.3; }],
    ["negative lambda", value => { value.lambda = -1; }],
    ["infinite lambda", value => { value.lambda = Infinity; }],
    ["nonfinite score", value => { value.worlds[0].budgetSweep[1].bestRevealedScore = NaN; }],
    ["fractional reference count", value => { value.worlds[0].referenceDiscoveryNodes = 10.5; }],
    ["too many revealed nodes", value => { value.worlds[0].budgetSweep[1].discoveryNodes = 11; }],
    ["too many batches", value => { value.worlds[0].budgetSweep[1].completedBatches = 3; }],
    ["nonempty discovery without batch", value => { value.worlds[0].budgetSweep[1].completedBatches = 0; }],
    ["zero calls with score", value => { value.worlds[0].budgetSweep[0].bestRevealedScore = 1; }],
    ["zero calls with batch", value => { value.worlds[0].budgetSweep[0].completedBatches = 1; }],
  ]) await t.test(label, () => {
    const value = input(); change(value);
    assert.throws(() => api.scoreDreamRsiObjective(value), /invalid|unknown|missing|field|key/i);
  });
});

test("E1: mean of finite world objectives does not overflow through an intermediate sum", () => {
  const value = input(); value.lambda = Number.MAX_VALUE;
  value.worlds[0].budgetSweep = rho.map(preference => ({ rho: preference, discoveryNodes: 10,
    bestRevealedScore: 100, completedBatches: 10 }));
  value.worlds.push({ ...structuredClone(value.worlds[0]), id: "second-full-cost-world" });
  assert.equal(api.scoreDreamRsiObjective(value).value, -Number.MAX_VALUE);
});

async function loadPool(file) {
  const pool = JSON.parse(await readFile(file, "utf8"));
  return { ...pool, worlds: pool.worlds.map(entry => {
    const source = resolveHistoricalArtifactPath(path.resolve(path.dirname(file), entry.file));
    return { ...entry, file: source, receipt: { ...entry.receipt, path: source } };
  }) };
}

test("E3: replay report separates unavailable paper terms from unchanged historical quality/effort", async () => {
  const pool = await loadPool(path.join(root, "tests/fixtures/continuation-replay/pool.json"));
  const report = await api.compareContinuationPolicies(pool);
  assert.deepEqual(report.policies.map(row => row.score), [
    { verifiedWorlds: 0, recordedSdkAttempts: 34 }, { verifiedWorlds: 1, recordedSdkAttempts: 50 }]);
  assert.equal(report.comparison.conclusion, "QUALITY_EFFORT_TRADEOFF");
  assert.equal(report.adoption, "NOT_EVALUATED");
  assert.equal(report.newModelCalls, 0);
  const objective = report.paperObjective;
  assert.ok(objective, "separate paper-equation diagnostic");
  assert.equal(objective.objectiveId, "dream-rsi-v2-equation-1");
  assert.equal(objective.status, "UNAVAILABLE");
  assert.equal(objective.value, null);
  assert.equal(objective.lambda, null);
  assert.deepEqual(objective.budgetPreferences, rho);
  assert.deepEqual(objective.worlds.map(row => [row.id, row.referenceDiscoveryNodes, row.referenceBestScore]),
    [["helpful", 12, null], ["useless", 12, null]]);
  assert.ok(objective.worlds.every(row => row.parallelismPenalty === null && row.normalizedHypervolume === null));
  assert.deepEqual(objective.evaluatedPolicyIds, []);
  assert.deepEqual(objective.unevaluatedPolicyIds, ["stagnation-1", "stagnation-2"]);
  assert.deepEqual(objective.missingMeasurements.map(row => row.metric), ["lambda", "referenceBestScore", "budgetSweep", "completedBatches"]);
  assert.deepEqual(objective.references.map(row => row.worldSha256), pool.worlds.map(row => row.receipt.sha256));
  assert.equal(objective.solutionAuthority, false);
  assert.equal(objective.historicalOnly, true);
});

test("E3: full-world equation reference metrics do not enter policy prefix views", async () => {
  const entry = (await loadPool(path.join(root, "tests/fixtures/continuation-replay/pool.json"))).worlds[0];
  const session = await api.openContinuationReplay(entry.file, entry.receipt, entry.context,
    { schemaVersion: 1, id: "stagnation-1", maxStagnantExpansions: 1 });
  for (const view of [session.observe(), session.step("A")]) {
    const text = JSON.stringify(view);
    for (const forbidden of ["paperObjective", "referenceDiscoveryNodes", "referenceBestScore", "budgetSweep", "T1/A3"]) {
      assert.ok(!text.includes(forbidden), "unrevealed evaluator metric leaked: " + forbidden);
    }
  }
});

test("E4: pinned pre-equation source remains replayable with the same observed prefixes", async () => {
  const pool = await loadPool(path.join(root, "reports/2026-10-07-continuation-replay/current-capture-confirmed/pool.json"));
  const report = await api.compareContinuationPolicies(pool);
  assert.deepEqual(report.policies.map(row => row.score), [
    { verifiedWorlds: 0, recordedSdkAttempts: 17 }, { verifiedWorlds: 1, recordedSdkAttempts: 25 }]);
  assert.equal(report.comparison.conclusion, "QUALITY_EFFORT_TRADEOFF");
  assert.equal(report.paperObjective.value, null);
});

test("E2: sparse arrays cannot silently omit a world or sweep entry", async t => {
  await t.test("all-hole world pool", () => {
    assert.throws(() => api.scoreDreamRsiObjective({ schemaVersion: 1, lambda: 0, worlds: new Array(1) }));
  });
  await t.test("mixed world pool", () => {
    const value = input(); value.worlds.unshift(undefined); delete value.worlds[0];
    assert.throws(() => api.scoreDreamRsiObjective(value));
  });
  await t.test("sparse preference sweep", () => {
    const value = input(); delete value.worlds[0].budgetSweep[1];
    assert.throws(() => api.scoreDreamRsiObjective(value));
  });
});

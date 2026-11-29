import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { explore, simulate, verifyModelSync, repeatedProgress } from "../verification/stagnation-model.mjs";
import { stagnationState } from "../pi_swarm.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtime = readFileSync(path.join(repo, "pi_swarm.mjs"), "utf8");

test("explicit-state model holds on the fixed projection", () => {
  const result = explore({ fixed: true });
  assert.equal(result.checked, 4096, "enumerates all length-6 sequences over 4 values");
  assert.equal(result.violated, false, `unexpected counterexample: ${JSON.stringify(result.shortestCounterexample)}`);
});

test("model replays the cdd91d5 stagnation-loop bug and fails on it", () => {
  const buggy = explore({ fixed: false });
  assert.equal(buggy.violated, true, "pre-cdd91d5 projection must violate the invariant");
  const counterexample = buggy.shortestCounterexample;
  assert.ok(counterexample, "a shortest counterexample exists");
  assert.equal(counterexample.status, "INTERRUPTED", "branch loops to the ceiling instead of stagnating");
  assert.equal(counterexample.at, 6, "reaches R3..R6 exactly as commit cdd91d5 describes");
  // The same sequence stagnates promptly under the fixed projection.
  const fixed = simulate(counterexample.sequence, true);
  assert.equal(fixed.status, "STAGNATED", "the fix makes the regression stagnate");
  assert.ok(fixed.at < counterexample.at, "stagnation happens before the ceiling");
});

test("repeatedProgress matches the runtime algorithm", () => {
  assert.equal(repeatedProgress(["a"]), false);
  assert.equal(repeatedProgress(["a", "b"]), false);
  assert.equal(repeatedProgress(["a", "a"]), true);
  assert.equal(repeatedProgress(["a", "b", "a", "b"]), true);
  assert.equal(repeatedProgress(["a", "b", "c", "d"]), false);
});

test("model stays in sync with the frozen runtime source", () => {
  assert.equal(verifyModelSync(runtime).ok, true, "model transcription must match pi_swarm.mjs");
});

test("varying nonzero exit codes do not create fresh stagnation states", () => {
  const keys = [1, 2, 3, 4, 5, 6].map(exitCode => stagnationState({
    checks: { status: "FAIL", exitCode },
    verdict: { decision: "REJECT" },
    workerStatus: "SUCCEEDED", verifierStatus: "SUCCEEDED",
    artifactSha256: "artifact-" + exitCode,
    sprReward: { passedChecks: 0, highWaterPassedChecks: 0,
      failureStage: "checks", highWaterStage: "checks" },
  }));
  assert.equal(new Set(keys).size, 1, "nonzero exit code variations are the same failed problem state");
  assert.equal(repeatedProgress(keys), true, "the repeated key stops the branch before the ceiling");
});

test("judge-rejection gate key ignores the artifact hash after the fix", () => {
  const keys = ["a", "b", "c", "d", "e", "f"].map(hash => stagnationState({
    checks: { status: "PASS", exitCode: null },
    verdict: { decision: "REJECT" },
    workerStatus: "SUCCEEDED", verifierStatus: "SUCCEEDED",
    artifactSha256: hash,
    sprReward: { passedChecks: 0, highWaterPassedChecks: 0,
      failureStage: "llm_judge_reject", highWaterStage: "llm_judge_reject" },
  }));
  assert.equal(new Set(keys).size, 1, "six judge rejections collapse to one gate key");
  assert.equal(repeatedProgress(keys), true, "the repeated key stops the branch before the ceiling");
});

test("reintroducing the artifact hash is caught by the sync gate", () => {
  const anchor = "          passedChecks: revision.sprReward.highWaterPassedChecks ?? revision.sprReward.passedChecks,\n"
    + "          failureStage: revision.sprReward.highWaterStage ?? revision.sprReward.failureStage,";
  const broken = runtime.replace(anchor, anchor
    + "\n          ...(revision.sprReward.failureStage === \"llm_judge_reject\" ? { reviewedArtifact: revision.artifactSha256 } : {}),");
  assert.notEqual(broken, runtime, "scratch change must actually alter the source");
  const result = verifyModelSync(broken);
  assert.equal(result.ok, false, "sync gate must catch the reintroduced artifact hash");
  assert.ok(result.forbiddenPresent.some(expression => expression.includes("reviewedArtifact")));
  assert.equal(verifyModelSync(runtime).ok, true, "gate is back to passing after dropping the scratch change");
});

test("artifact-key projection holds after the fix and breaks on the live defect", () => {
  const broken = explore({ fixed: true, artifactKey: true });
  assert.equal(broken.violated, true, "fresh artifact hashes must break the invariant");
  assert.equal(broken.shortestCounterexample.status, "INTERRUPTED");
  assert.equal(broken.shortestCounterexample.at, 6);
  const fixed = explore({ fixed: true, artifactKey: false });
  assert.equal(fixed.violated, false, "the removed hash must restore the invariant");
});

test("sync gate rejects a broken high-water predicate and stage propagation", () => {
  const mutations = [
    ["const improvedHighWater = prevHighWater === null || baseSpr.passedChecks > prevHighWater;",
      "const improvedHighWater = true;"],
    ["const highWaterStage = improvedHighWater\n    ? baseSpr.failureStage\n    : (prevRev?.sprReward?.highWaterStage ?? prevRev?.sprReward?.failureStage ?? baseSpr.failureStage);",
      "const highWaterStage = baseSpr.failureStage;"],
  ];
  for (const [from, to] of mutations) {
    const broken = runtime.replace(from, to);
    assert.notEqual(broken, runtime, "scratch change must actually alter the source");
    const result = verifyModelSync(broken);
    assert.equal(result.ok, false);
    assert.ok(result.missing.length > 0);
  }
  assert.equal(verifyModelSync(runtime).ok, true, "gate is back to passing after dropping the scratch changes");
});

test("sync gate rejects a broken high-water computation", () => {
  const broken = runtime.replace(
    "const highWaterPassedChecks = improvedHighWater ? baseSpr.passedChecks : prevHighWater;",
    "const highWaterPassedChecks = improvedHighWater ? baseSpr.passedChecks : baseSpr.passedChecks;");
  assert.notEqual(broken, runtime, "scratch change must actually alter the source");
  const result = verifyModelSync(broken);
  assert.equal(result.ok, false, "sync gate must catch a raw-current high-water computation");
  assert.ok(result.missing.some(expression => expression.includes("highWaterPassedChecks")));
  assert.equal(verifyModelSync(runtime).ok, true, "gate is back to passing after dropping the scratch change");
});

test("scratch break of the high-water fix is caught, then dropped", () => {
  // Follow the verification skill as the next agent would: change the real
  // code to break the property, confirm the gate catches it, then discard it.
  const broken = runtime.replace(
    "passedChecks: revision.sprReward.highWaterPassedChecks ?? revision.sprReward.passedChecks",
    "passedChecks: revision.sprReward.passedChecks");
  assert.notEqual(broken, runtime, "scratch change must actually alter the source");
  const result = verifyModelSync(broken);
  assert.equal(result.ok, false, "sync gate must catch the removed high-water fix");
  assert.ok(result.missing.some(expression => expression.includes("highWaterPassedChecks")));
  // No scratch file was written: the checked-in runtime is untouched.
  assert.equal(verifyModelSync(runtime).ok, true, "gate is back to passing after dropping the scratch change");
});

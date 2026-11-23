import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { explore, simulate, verifyModelSync, repeatedProgress } from "../verification/stagnation-model.mjs";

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

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gateKeyFields, checkGateKeyFields } from "../verification/stagnation-gate/check-key-fields.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtime = readFileSync(path.join(repo, "pi_swarm.mjs"), "utf8");
const expected = JSON.parse(readFileSync(path.join(repo, "verification/stagnation-gate/gate-key-fields.json"), "utf8")).fields;

test("declared gate key fields match the current stagnationState", () => {
  assert.deepEqual(gateKeyFields(runtime), [...expected].sort());
  assert.equal(checkGateKeyFields(runtime, expected).ok, true);
});

test("the live reviewedArtifact field is rejected as an undeclared gate key field", () => {
  const anchor = "          failureStage: revision.sprReward.highWaterStage ?? revision.sprReward.failureStage,";
  const broken = runtime.replace(anchor, anchor
    + "\n          ...(revision.sprReward.failureStage === \"llm_judge_reject\" ? { reviewedArtifact: revision.artifactSha256 } : {}),");
  assert.notEqual(broken, runtime, "scratch change must actually alter the source");
  const result = checkGateKeyFields(broken, expected);
  assert.equal(result.ok, false);
  assert.ok(result.unexpected.includes("reviewedArtifact"));
  assert.equal(checkGateKeyFields(runtime, expected).ok, true, "gate returns to passing after dropping the scratch change");
});

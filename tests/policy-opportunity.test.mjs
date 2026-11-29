import test from "node:test";
import assert from "node:assert/strict";
import { policyOpportunity } from "../pi_swarm.mjs";

function revision(revisionIndex, currentPassedChecks) {
  return {
    revisionIndex,
    workerStatus: "SUCCEEDED",
    verifierStatus: "SUCCEEDED",
    checks: { status: "FAIL", exitCode: 1 },
    verdict: { decision: "REJECT" },
    artifactSha256: `artifact-${revisionIndex}`,
    sprReward: { passedChecks: currentPassedChecks, highWaterPassedChecks: 3,
      failureStage: "checks", highWaterStage: "checks" },
  };
}

function tree(revisions) {
  return { branches: [{ status: "STAGNATED", revisions }],
    explorationPolicy: { definition: { maxExpansions: 6 } } };
}

test("regressed partial progress still creates a policy opportunity", () => {
  assert.equal(policyOpportunity(tree([revision(1, 3), revision(2, 2)]), 1), true);
});

test("repeated non-regressed progress still creates a policy opportunity", () => {
  assert.equal(policyOpportunity(tree([revision(1, 3), revision(2, 3)]), 1), true);
});

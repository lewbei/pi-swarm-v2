import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const runtimePath = process.env.PI_SWARM_RUNTIME_MODULE
  ? path.resolve(process.env.PI_SWARM_RUNTIME_MODULE)
  : fileURLToPath(new URL("../pi_swarm.mjs", import.meta.url));
const { evaluateRevisionSprReward, stagnationState } = await import(pathToFileURL(runtimePath).href);

const outputs = {
  privateFailure: { stdout: '<testsuite tests="4" failures="1"></testsuite>', exitCode: 1 },
  syntaxFailure: { stdout: "SyntaxError: invalid syntax", exitCode: 2 },
  publicFailure: { stdout: "FAIL on PUBLIC case #1", exitCode: 3 },
  pytestPartial: { stdout: "2 passed, 1 failed", exitCode: 4 },
  pytestImproved: { stdout: "4 passed, 1 failed", exitCode: 5 },
};

function evaluateSequence(sequence) {
  const branch = { revisions: [] };
  let parentRevisionId = "A0";
  const revisions = [];
  for (const [index, output] of sequence.entries()) {
    const id = `A${index + 1}`;
    const revision = {
      id,
      checks: { status: "FAIL", stdout: output.stdout, stderr: "", exitCode: output.exitCode },
      verdict: { decision: "REJECT" },
      workerStatus: "SUCCEEDED",
      verifierStatus: "SUCCEEDED",
      artifactSha256: `artifact-${index + 1}`,
    };
    revision.sprReward = evaluateRevisionSprReward(revision, branch, index + 1, parentRevisionId);
    branch.revisions.push(revision);
    revisions.push(revision);
    parentRevisionId = id;
  }
  return revisions;
}

test("real reward propagation keeps the high-water count and stage across regressions", () => {
  const revisions = evaluateSequence([outputs.privateFailure, outputs.syntaxFailure,
    outputs.publicFailure, outputs.pytestPartial]);
  assert.deepEqual(revisions.map(revision => revision.sprReward.highWaterPassedChecks), [3, 3, 3, 3]);
  assert.deepEqual(revisions.map(revision => revision.sprReward.highWaterStage),
    ["junit_partial", "junit_partial", "junit_partial", "junit_partial"]);
  assert.equal(new Set(revisions.map(stagnationState)).size, 1);
});

test("a real improvement advances the high-water count and stage", () => {
  const revisions = evaluateSequence([outputs.privateFailure, outputs.pytestImproved, outputs.syntaxFailure]);
  assert.deepEqual(revisions.map(revision => revision.sprReward.highWaterPassedChecks), [3, 4, 4]);
  assert.deepEqual(revisions.map(revision => revision.sprReward.highWaterStage),
    ["junit_partial", "pytest_partial", "pytest_partial"]);
  assert.equal(new Set(revisions.map(stagnationState)).size, 2);
});

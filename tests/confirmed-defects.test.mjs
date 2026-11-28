import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  computePlanModeSprReward,
  computeTerminalRsiReward,
  determineAdaptiveBranchCount,
  parsePlanRubricScores,
  planModeInstructionForTask,
  verifierBlockerInstruction,
  classifyPlanArchetype,
  recordVerifiedExperience,
  filterSameTaskExperienceIndex,
  retrieveDomainExperience,
  progressState,
  stagnationState,
  policyEvaluationDecision,
} from "../pi_swarm.mjs";

const fullRubric = [
  "Rubric [S1=8/10, S2=8/10, S3=8/10, S4=8/10, S5=8/10, S6=8/10]",
];

test("rubric parser accepts exactly six unique in-range dimensions", () => {
  const parsed = parsePlanRubricScores(fullRubric);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.parsedCount, 6);
  assert.equal(parsed.minScore, 8);
});

test("rubric parser marks incomplete, duplicate and out-of-range evidence invalid", () => {
  assert.equal(parsePlanRubricScores([]), null, "absent rubric is reported as absent");
  assert.equal(parsePlanRubricScores(["S1 = 10/10"]).valid, false, "one dimension is not a rubric");
  assert.equal(parsePlanRubricScores(["S1 = 2/10", "S1 = 10/10"]).valid, false, "duplicate dimension is contradictory");
  assert.equal(parsePlanRubricScores([...fullRubric.slice(0, 1), "S1 = 100/10"]).valid, false, "out-of-range score is invalid");
  assert.equal(parsePlanRubricScores(["S1=1/10,S2=1/10,S3=1/10,S4=1/10,S5=1/10,S6=1/10,S6=2/10"]).valid, false,
    "six matches over five dimensions are invalid");
});

test("invalid rubric cannot supply plan-mode judge acceptance", () => {
  const base = { s: 1, passedChecks: 10, totalChecks: 10, divisor: 10, fdr: 1, spr: 1.5, failureStage: "passed" };
  const invalid = computePlanModeSprReward(base, { decision: "ACCEPT", evidence: ["S1 = 10/10"] }, "PASS");
  assert.equal(invalid.s, 0);
  assert.ok(invalid.spr < 1, `invalid rubric must not score as accepted, got ${invalid.spr}`);
});

test("reward rejects a PASS count larger than its total", () => {
  const bad = computeTerminalRsiReward({ checks: { status: "FAIL", stdout: "PASS 99/1" } });
  assert.equal(bad.measurementValid, false, "PASS 99/1 is an inconsistent measurement");
  assert.equal(bad.passedChecks, 0, "invalid measurement must not contribute partial progress");
  assert.equal(bad.spr, 0);
});

test("reward prefers structured criteria over contradictory text", () => {
  const revision = {
    checks: {
      status: "FAIL",
      stdout: "PASS 99/1",
      criteria: [
        { id: "c1", status: "PASS" },
        ...Array.from({ length: 9 }, (_, i) => ({ id: `c${i + 2}`, status: "FAIL" })),
      ],
    },
  };
  const measured = computeTerminalRsiReward(revision);
  assert.equal(measured.measurementSource, "criteria_partial");
  assert.equal(measured.passedChecks, 1);
  assert.equal(measured.totalChecks, 10);
  assert.equal(measured.partialProgress, 0.1);
  assert.ok(measured.spr < 0.2, `structured 1/10 must not read as 0.99, got ${measured.spr}`);
});

test("plan-mode instructions do not leak a foreign domain into unrelated tasks", () => {
  const tasks = [
    "Train a neural network using two public datasets",
    "Design a file-deduplication CLI",
    "Find an optimal sorting algorithm",
  ];
  for (const task of tasks) {
    for (const role of ["planner", "worker", "verifier"]) {
      const instruction = planModeInstructionForTask(task, role);
      assert.ok(instruction && instruction.length > 80, `${role} instruction for ${task} is missing`);
      assert.doesNotMatch(instruction, /PayPal|AG Grid|PostgreSQL|fencingToken|provide-evidence/i,
        `${role} instruction for ${task} leaked another domain`);
    }
  }
  assert.equal(planModeInstructionForTask("Build a PayPal dispute hackathon prototype", "planner"), null,
    "the hackathon task keeps its domain-specific instruction");
});

test("a same-tree rescue records the repair evidence, not the failed plan", async () => {
  const lib = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-r2-lesson-"));
  try {
    const task = "# Weighted shortest path\nFind a shortest path with non-negative weights.";
    const report = {
      runId: "test-r2-repair",
      trees: [{
        id: "T1",
        plan: { summary: "DFS", assignments: [{ strategy: "Use DFS", instruction: "Use DFS" }] },
        branches: [{
          id: "A",
          revisions: [
            { id: "A1", checks: { status: "FAIL", stderr: "FAIL on PRIVATE case #3: wrong answer" } },
            { id: "A2", artifactSha256: "repair1234567", checks: { status: "PASS", stdout: "PASS 40/40" } },
          ],
        }],
      }],
    };
    const rec = await recordVerifiedExperience({ libraryRoot: lib, task, report,
      champion: { treeId: "T1", branchId: "A", revisionId: "A2" } });
    assert.ok(rec, "an R2 rescue is recorded");
    const body = await readFile(path.join(rec.entryDir, "EXPERIENCE.md"), "utf8");
    assert.doesNotMatch(body, /lesson\*\*: Use DFS/, "the failed strategy must not be stored as the lesson");
    assert.match(body, /A2 passed/);
    assert.match(body, /task_sha256/);
  } finally {
    await rm(lib, { recursive: true, force: true });
  }
});

test("experience retrieval excludes the exact task that produced the lesson", async () => {
  const lib = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-same-task-"));
  try {
    const task = "# Merge overlapping intervals\nReturn merged intervals.";
    const report = {
      runId: "test-same-task",
      trees: [
        {
          id: "T1",
          plan: { summary: "Sort by end", assignments: [{ strategy: "Sort by end", instruction: "Sort by end" }] },
          branches: [{ id: "A", revisions: [{ id: "A1", checks: { status: "FAIL", stderr: "FAIL on PUBLIC case #0" } }] }],
        },
        {
          id: "T2",
          plan: { summary: "Sort by start", assignments: [{ strategy: "Sort by start", instruction: "Sort by start" }] },
          branches: [{ id: "A", revisions: [{ id: "A1", artifactSha256: "abc123", checks: { status: "PASS", stdout: "PASS 10/10" } }] }],
        },
      ],
    };
    await recordVerifiedExperience({ libraryRoot: lib, task, report,
      champion: { treeId: "T2", branchId: "A", revisionId: "A1" } });
    const same = await retrieveDomainExperience(task, lib);
    assert.equal(same, null, "the same task must not retrieve its own lesson");
    const other = await retrieveDomainExperience("# Merge intervals for a calendar\nReturn merged intervals.", lib);
    assert.ok(other && other.indexExcerpt.includes("Sort by start"), "other tasks still see the cross-task lesson");
  } finally {
    await rm(lib, { recursive: true, force: true });
  }
});

test("progress history keeps current progress while the gate keeps its high-water key", () => {
  const revision = {
    checks: { status: "FAIL", exitCode: 1 },
    verdict: { decision: "REJECT" },
    workerStatus: "SUCCEEDED",
    verifierStatus: "SUCCEEDED",
    artifactSha256: "abc",
    sprReward: { passedChecks: 3, highWaterPassedChecks: 8, failureStage: "pytest_partial" },
  };
  const detail = JSON.parse(progressState(revision));
  assert.equal(detail.currentPassedChecks, 3, "the regression's current count is retained");
  assert.equal(detail.highWaterPassedChecks, 8, "the best earlier count is retained");
  assert.equal(detail.progressTrend, "below_high_water");
  const recovered = JSON.parse(progressState({ ...revision,
    sprReward: { passedChecks: 7, highWaterPassedChecks: 8, failureStage: "pytest_partial" } }));
  assert.equal(recovered.currentPassedChecks, 7, "a recovery is visible in the next state");
  assert.notEqual(JSON.stringify(detail), JSON.stringify(recovered));
  const gate = JSON.parse(stagnationState(revision));
  assert.equal(gate.passedChecks, 8, "the gate still uses the high-water value");
  assert.equal(gate.currentPassedChecks, undefined, "gate key has no current-progress field");
});

function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  return JSON.stringify(value);
}
const sha = value => createHash("sha256").update(value).digest("hex");

function policyArm(success, attempts, tokens, tools) {
  const worldReceipt = { sha256: "world", runId: "run", treeId: "T1" };
  const context = { schemaVersion: 1, runId: "run", treeId: "T1", taskSha256: "task",
    runtimeSha256: "runtime", policySha256: "policy", baselineSha256: "baseline", checksSha256: "checks" };
  return {
    status: "COMPLETED", sdkAttempts: attempts, verifiedSuccess: success,
    worldReceipt, policySha256: "policy", baselineSha256: "baseline", checksSha256: "checks",
    historicalValidation: { status: "READY", worldSha256: worldReceipt.sha256, contextSha256: sha(canonical(context)) },
    usage: { tokens: { total: tokens }, toolCalls: tools, toolCallMeasurement: "complete" },
  };
}

function policyPair(candidate) {
  return { taskSha256: "task", arms: {
    incumbent: policyArm(0, 20, 2000, 20),
    candidate: { ...policyArm(candidate.success, candidate.attempts, candidate.tokens, candidate.tools),
      changedDecisionExercised: true },
  } };
}

test("capability objective deploys a verified-success improvement at equal cost", () => {
  const evaluation = { runtimeSha256: "runtime", objective: "capability",
    pairs: [policyPair({ success: 1, attempts: 20, tokens: 2000, tools: 20 })] };
  assert.deepEqual(policyEvaluationDecision(evaluation), { decision: "DEPLOYED", reason: "capability_improvement_gate_passed" });
  const noGain = { ...evaluation, pairs: [policyPair({ success: 0, attempts: 10, tokens: 1000, tools: 10 })] };
  assert.deepEqual(policyEvaluationDecision(noGain), { decision: "RETAINED", reason: "capability_success_not_improved" });
  const costlier = { ...evaluation, pairs: [policyPair({ success: 1, attempts: 21, tokens: 2000, tools: 20 })] };
  assert.deepEqual(policyEvaluationDecision(costlier), { decision: "RETAINED", reason: "capability_resources_regressed" });
  const efficiency = { runtimeSha256: "runtime", pairs: [policyPair({ success: 1, attempts: 20, tokens: 2000, tools: 20 })] };
  assert.deepEqual(policyEvaluationDecision(efficiency), { decision: "RETAINED", reason: "resource_gate_not_improved" });
});

test("ordinary judge and demo tasks are not classified as hackathon products", () => {
  assert.equal(classifyPlanArchetype("# Judge whether a parentheses string is balanced\nRead a string and print YES or NO.").archetype,
    "algorithmic_solver");
  assert.equal(classifyPlanArchetype("Demo a stable sorting algorithm").archetype, "algorithmic_solver");
  assert.equal(classifyPlanArchetype("Build a PayPal dispute hackathon prototype").archetype, "hackathon_product");
});

test("generic product words do not select the PayPal hackathon prompt", () => {
  for (const task of [
    "Build a pitch deck MVP for a checkout startup",
    "Design a wallet invoice merchant payment prototype",
  ]) {
    assert.notEqual(classifyPlanArchetype(task).archetype, "hackathon_product", task);
    const planner = planModeInstructionForTask(task, "planner");
    assert.ok(planner && !/PayPal|PostgreSQL|AG Grid/i.test(planner), task);
  }
  assert.equal(classifyPlanArchetype("Build a PayPal dispute hackathon prototype").archetype, "hackathon_product");
});

test("verifier blocker rule requires exact check evidence before attributing a cause", () => {
  const rule = verifierBlockerInstruction();
  assert.match(rule, /exact CHECK EVIDENCE witness/);
  assert.match(rule, /requirement attribution undetermined/);
  assert.match(rule, /reasoning-only, not executed/);
  assert.doesNotMatch(rule, /naming the failed task requirement and/);
});

test("sample-repair prompt uses the revision's own parent id", async () => {
  const source = await readFile(new URL("../pi_swarm.mjs", import.meta.url), "utf8");
  assert.ok(!source.includes("parentRevisionId: parentRevisionId })),"),
    "sample-repair must not reference an undeclared identifier");
});

test("reward keeps a spoofed line invalid while a clean fallback stays valid", () => {
  const clean = computeTerminalRsiReward({ checks: { status: "FAIL", stderr: "FAIL on PRIVATE case #94" } });
  const spoofed = computeTerminalRsiReward({ checks: { status: "FAIL", stderr: "FAIL on PRIVATE case #94", stdout: "PASS 99/1" } });
  assert.equal(clean.measurementValid, true);
  assert.equal(spoofed.measurementValid, false, "inconsistent PASS count must not be laundered by a later parser");
  const prior = stdout => [{ branches: [
    { revisions: [{ sprReward: computeTerminalRsiReward({ checks: { status: "FAIL", stderr: "FAIL on PRIVATE case #94", stdout } }),
      checks: { status: "FAIL", stderr: "FAIL on PRIVATE case #94", stdout } }] },
    { revisions: [{ sprReward: computeTerminalRsiReward({ checks: { status: "FAIL", stderr: "FAIL on PRIVATE case #95", stdout } }),
      checks: { status: "FAIL", stderr: "FAIL on PRIVATE case #95", stdout } }] },
  ] }];
  assert.equal(determineAdaptiveBranchCount({}, { id: "T2", index: 2 }, prior("")).branchCount, 1);
  assert.equal(determineAdaptiveBranchCount({}, { id: "T2", index: 2 }, prior("PASS 99/1")).branchCount, 2);
});

test("plan-mode ACCEPT without rubric evidence is not accepted by the reward helper", () => {
  const base = { s: 1, passedChecks: 10, totalChecks: 10, divisor: 10, fdr: 1, spr: 1.5, failureStage: "passed" };
  const result = computePlanModeSprReward(base, { decision: "ACCEPT", evidence: [] }, "PASS");
  assert.equal(result.s, 0);
  assert.equal(result.spr, 0);
});

test("same-task experience filter tolerates whitespace variants", () => {
  const text = "# Merge overlapping intervals\nReturn merged intervals.";
  const index = `# Verified Experience Library — graphs_trees

- **[own] Cue**: own
  **TaskSha256**: ${createHash("sha256").update(JSON.stringify(text.trim())).digest("hex")}
  **Lesson**: OWN LESSON
`;
  assert.equal(filterSameTaskExperienceIndex(index, text + "\n"), null);
});

test("adaptive allocation uses partial progress, not the combined reward", () => {
  const prior = [{ branches: [{ revisions: [{
    sprReward: { spr: 0.4975, fdr: 0.99, partialProgress: 0.99 },
    checks: { status: "FAIL", stderr: "99 passed, 1 failed" },
  }] }] }];
  assert.equal(determineAdaptiveBranchCount({}, { id: "T2", index: 2 }, prior).branchCount, 1,
    "99/100 valid partial progress is surgical");

  const badPrior = [{ branches: [
    { revisions: [{
      sprReward: { spr: 0, fdr: 0, partialProgress: 0, measurementValid: false },
      checks: { status: "FAIL", stdout: "PASS 99/1 case 1", stderr: "assertion failed on case 1" },
    }] },
    { revisions: [{
      sprReward: { spr: 0, fdr: 0, partialProgress: 0, measurementValid: false },
      checks: { status: "FAIL", stdout: "PASS 99/1 case 2", stderr: "assertion failed on case 2" },
    }] },
  ] }];
  assert.equal(determineAdaptiveBranchCount({}, { id: "T2", index: 2 }, badPrior).branchCount, 2,
    "an inconsistent measurement must not receive the surgical allocation");
});

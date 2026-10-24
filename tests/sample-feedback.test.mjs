import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  classifyTaskDomain,
  computePlanModeSprReward,
  computeTerminalRsiReward,
  determineAdaptiveBranchCount,
  exactVerdictFrom,
  parseBranchPlan,
  parsePlanRubricScores,
  recordVerifiedExperience,
  retrieveDomainExperience,
  screenRunbookLeakage,
} from "../pi_swarm.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixture = path.join(root, "tests/fixtures/sample-feedback");

async function runCase(mode = "feedback", checkFile = "check.json") {
  const folder = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-sample-test-"));
  await mkdir(folder, { recursive: true });
  const out = path.join(folder, "run");
  const env = {};
  for (const key of ["HOME", "USER", "LANG", "LC_ALL", "TMPDIR", "XDG_RUNTIME_DIR", "DOCKER_HOST", "DOCKER_CONTEXT",
    "DOCKER_CONFIG", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"]) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  env.PATH = (process.env.PATH || "").split(path.delimiter).filter(item => item !== path.join(root, "tests/mocks")).join(path.delimiter);
  Object.assign(env, {
    PI_PROVIDER: "mock",
    PI_MODEL: "mock",
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/sample-feedback-sdk.mjs"),
    PI_SWARM_MAX_TREES: "1",
    PI_SWARM_MAX_EXPANSIONS: "1",
    PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1",
    PI_SWARM_POLICY_IMPROVEMENT: "0",
    PI_SWARM_CHECK: path.join(fixture, checkFile),
    SWARM_SAMPLE_CASE: mode,
  });
  const task = await readFile(path.join(fixture, "workspace/task.md"), "utf8");
  const child = spawn(process.execPath, [path.join(root, "pi_swarm.mjs"), path.join(fixture, "workspace"), out, task], { env, cwd: folder });
  let output = "";
  child.stdout.on("data", chunk => output += chunk);
  child.stderr.on("data", chunk => output += chunk);
  const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
  const report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8"));
  const calls = (await readFile(path.join(out, "sdk-calls.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  let sampleResults = [];
  try {
    sampleResults = (await readFile(path.join(out, "sample-results.jsonl"), "utf8")).trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
  } catch {
    sampleResults = [];
  }
  return {
    code, folder, out, report, calls, sampleResults, output,
    cleanup: () => rm(folder, { recursive: true, force: true }),
  };
}

test("worker run_samples tool executes public samples in Docker and repairs sample #0 failure inside R1", async () => {
  const r = await runCase("feedback", "check.json");
  try {
    assert.equal(r.code, 0, r.output);
    const a1 = r.report.trees[0].branches.find(b => b.id === "A").revisions[0];
    assert.equal(a1.checks.status, "PASS");
    assert.equal(a1.acceptanceStatus, "ACCEPTED");
    assert.equal(Array.isArray(a1.sampleChecks), true);
    assert.equal(a1.sampleChecks.length, 2);
    assert.equal(a1.sampleChecks[0].status, "FAIL");
    assert.equal(a1.sampleChecks[1].status, "PASS");
    const workerCall = r.calls.find(c => c.role === "worker");
    assert.ok(workerCall.customTools.includes("run_samples"), "worker receives run_samples when check.json declares samples");
    const nonWorkers = r.calls.filter(c => c.role !== "worker");
    for (const c of nonWorkers) {
      assert.ok(!c.customTools.includes("run_samples"), "planner/verifier/comparator must never receive run_samples");
    }
  } finally {
    await r.cleanup();
  }
});

test("passing public samples never grants acceptance when private checks fail", async () => {
  const r = await runCase("overfit", "check.json");
  try {
    const a1 = r.report.trees[0].branches.find(b => b.id === "A").revisions[0];
    assert.equal(a1.sampleChecks.length, 1);
    assert.equal(a1.sampleChecks[0].status, "PASS", "overfit solution passes public sample");
    assert.equal(a1.checks.status, "FAIL", "full check suite fails on private case");
    assert.equal(a1.acceptanceStatus, "REJECTED", "sample PASS cannot authorize acceptance");
    assert.equal(r.report.champion, null);
  } finally {
    await r.cleanup();
  }
});

test("run_samples enforces per-revision call cap and is omitted when check.json has no samples block", async () => {
  const capped = await runCase("cap", "check.json");
  try {
    const a1Results = capped.sampleResults.filter(s => s.revision === "A1");
    assert.equal(a1Results.length, 3);
    assert.equal(a1Results[0].outcome, "RESULT");
    assert.equal(a1Results[1].outcome, "RESULT");
    assert.equal(a1Results[2].outcome, "ERROR");
    assert.match(a1Results[2].error, /maximum sample check calls/i);
  } finally {
    await capped.cleanup();
  }

  const noSamples = await runCase("no-samples", "check-no-samples.json");
  try {
    const workerCall = noSamples.calls.find(c => c.role === "worker");
    assert.ok(!workerCall.customTools.includes("run_samples"), "no run_samples tool when check.json omits samples");
  } finally {
    await noSamples.cleanup();
  }
});

test("contradicted verifier syntax-error claims are annotated when check evidence proves code executed", async () => {
  const r = await runCase("contradicted", "check-no-samples.json");
  try {
    const a1 = r.report.trees[0].branches.find(b => b.id === "A").revisions[0];
    assert.equal(a1.checks.status, "FAIL");
    assert.match(a1.checks.stderr, /returned='2' expected='3'/);
    // Check diagnosis must appear first so counterexample is never buried, and contradicted syntax claims are flagged
    assert.ok(a1.diagnosis.indexOf("CHECKS FAIL:") < a1.diagnosis.indexOf("VERIFIER REJECT:"),
      "executable check counterexample should precede advisory verifier prose in diagnosis");
    assert.match(a1.diagnosis, /NOTE: Check execution ran the code and produced runtime output; ignore unexecuted syntax-error claims/i);
  } finally {
    await r.cleanup();
  }

  const realSyntax = await runCase("real-syntax", "check-no-samples.json");
  try {
    const a1 = realSyntax.report.trees[0].branches.find(b => b.id === "A").revisions[0];
    assert.equal(a1.checks.status, "FAIL");
    assert.match(a1.checks.stderr, /SyntaxError/);
    assert.doesNotMatch(a1.diagnosis, /ignore unexecuted syntax-error claims/i);
  } finally {
    await realSyntax.cleanup();
  }
});

test("parseBranchPlan recovers unescaped quotes inside inline LaTeX math spans (LCB_9 and LCB_16 regressions)", () => {
  const lcb9Sample = JSON.stringify({
    summary: "Minimum cost sort plan.",
    assignment: {
      strategy: "Consider swaps",
      instruction: "PLACEHOLDER",
      focus: ["n=1", "sorted", "reverse"],
    },
  }).replace(
    "\"PLACEHOLDER\"",
    "\"Is it possible the cost is $i$ where $i$ is the *right* index? No, \"swap $P_i$ and $P_{i+1}$ costs $i$\" and $\\\\sum_{k=1}^N (\\\\text{count})\"\"",
  );
  const parsed = parseBranchPlan(lcb9Sample);
  assert.equal(parsed.summary, "Minimum cost sort plan.");
  assert.equal(parsed.assignments.length, 4);
});

test("Terminal-RSI SPR reward strictly separates failed partial progress (< 1.0) from verified completion (>= 1.0) and Experience Library records verified rescues", async () => {
  const rFailPub0 = computeTerminalRsiReward({
    checks: { status: "FAIL", stdout: "", stderr: "FAIL on PUBLIC case #0: COUNTEREXAMPLE" },
  });
  const rFailPriv18 = computeTerminalRsiReward({
    sampleChecks: [{ status: "PASS" }],
    checks: { status: "FAIL", stdout: "", stderr: "FAIL on PRIVATE case #18: COUNTEREXAMPLE" },
  });
  const rPass42 = computeTerminalRsiReward({
    checks: { status: "PASS", stdout: "PASS 42/42 (2 public + 40 private)\n", stderr: "" },
  });

  assert.equal(rFailPub0.spr, 0);
  assert.ok(rFailPriv18.spr > 0 && rFailPriv18.spr < 1, "failed trajectory with 21 passed checks must stay < 1.0 under SPR");
  assert.ok(rPass42.spr >= 1, "strict PASS must score >= 1.0 under SPR");
  assert.ok(rFailPub0.spr < rFailPriv18.spr && rFailPriv18.spr < rPass42.spr);

  assert.equal(screenRunbookLeakage("Task", { summary: "S", assignments: [{ strategy: "if input_data == [1,2]: print(42)", instruction: "I" }] }).ok, false);
  assert.equal(screenRunbookLeakage("Task", { summary: "S", assignments: [{ strategy: "Use O(N log N) Fenwick tree", instruction: "I" }] }).ok, true);

  const tmpLib = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-exp-lib-"));
  try {
    const taskText = "# Shortest Path on Directed Graph\nFind shortest path across vertices and edges.";
    assert.equal(classifyTaskDomain(taskText), "graphs_trees");
    const rec = await recordVerifiedExperience({
      libraryRoot: tmpLib,
      task: taskText,
      champion: { treeId: "T2", branchId: "A", revisionId: "A1" },
      report: {
        runId: "test-lcb-rescue",
        trees: [
          {
            id: "T1",
            status: "COMPLETED_NO_CHAMPION",
            plan: { summary: "Naive BFS", assignments: [{ strategy: "BFS", instruction: "BFS" }] },
            branches: [{ id: "A", revisions: [{ id: "A1", checks: { status: "FAIL", stderr: "FAIL on PRIVATE case #4: TimeLimitExceeded" } }] }],
          },
          {
            id: "T2",
            status: "VERIFIED_CHAMPION",
            plan: { summary: "0-1 BFS with deque", assignments: [{ strategy: "Use 0-1 BFS deque in O(V+E)", instruction: "Implement 0-1 BFS" }] },
            branches: [{ id: "A", revisions: [{ id: "A1", artifactSha256: "abc1234567890", checks: { status: "PASS", stdout: "PASS 42/42\n" } }] }],
          },
        ],
      },
    });
    assert.ok(rec);
    const retrieved = await retrieveDomainExperience(taskText, tmpLib);
    assert.equal(retrieved.domain, "graphs_trees");
    assert.match(retrieved.indexExcerpt, /Use 0-1 BFS deque/);

    // Verify self-task LCB/N exclusion guard in retrieveDomainExperience
    const lcb5Task = "# Official LiveCodeBench v6 (Hard) Task: LCB/5 (`leetcode:3783`)\nFind shortest path across vertices and edges.";
    await recordVerifiedExperience({
      libraryRoot: tmpLib,
      task: lcb5Task,
      champion: { treeId: "T2", branchId: "A", revisionId: "A1" },
      report: {
        runId: "test-lcb5-rescue",
        trees: [
          {
            id: "T1",
            status: "COMPLETED_NO_CHAMPION",
            plan: { summary: "DFS", assignments: [{ strategy: "DFS", instruction: "DFS" }] },
            branches: [{ id: "A", revisions: [{ id: "A1", checks: { status: "FAIL", stderr: "FAIL on PUBLIC case #0" } }] }],
          },
          {
            id: "T2",
            status: "VERIFIED_CHAMPION",
            plan: { summary: "LCB5 Specific DP", assignments: [{ strategy: "Use alternating parity DP", instruction: "DP" }] },
            branches: [{ id: "A", revisions: [{ id: "A1", artifactSha256: "def1234567890", checks: { status: "PASS", stdout: "PASS 43/43\n" } }] }],
          },
        ],
      },
    });
    const retrievedForLcb5 = await retrieveDomainExperience(lcb5Task, tmpLib);
    assert.ok(!retrievedForLcb5.indexExcerpt.includes("LCB/5"), "Same-task LCB/5 entry must be filtered out when solving LCB/5");
    const retrievedForLcb12 = await retrieveDomainExperience("# Official LiveCodeBench v6 (Hard) Task: LCB/12\nFind shortest path across vertices and edges.", tmpLib);
    assert.ok(retrievedForLcb12.indexExcerpt.includes("LCB/5"), "Other tasks (LCB/12) still receive cross-task domain experience from LCB/5");
  } finally {
    await rm(tmpLib, { recursive: true, force: true });
  }

  // Test extracted modular helpers: recoverWorkerAfterCompletedWrite, evaluateRevisionSprReward, classifySampleTrialDirection, formatDiffStatusLabel, buildDeterministicCheckFailVerdict
  const {
    recoverWorkerAfterCompletedWrite,
    evaluateRevisionSprReward,
    classifySampleTrialDirection,
    formatDiffStatusLabel,
    buildDeterministicCheckFailVerdict,
    exactVerdictFrom,
  } = await import("../pi_swarm.mjs");
  const { formatBranchSprSubtitle, renderTreeUnifiedTelemetryHtml } = await import("../public/local-monitor-branches.mjs");

  const lcb13A2RawVerifier = [
    "DECISION: ACCEPT",
    "TREE: T1",
    "BRANCH: A",
    "REVISION: A2",
    "ARTIFACT_SHA256: 123930ea1b087f61a92e4931fa817a3b8a756927b2c8b32193326db36418c78c",
    "EVIDENCE The solution implements a randomized approach with a greedy heuristic to maximize the shortest path.",
    "BLOCKER: None",
    "END_REVIEW",
  ].join("\n");
  const lcb13Verdict = exactVerdictFrom(
    lcb13A2RawVerifier,
    { treeId: "T1", branchId: "A", revisionId: "A2" },
    "123930ea1b087f61a92e4931fa817a3b8a756927b2c8b32193326db36418c78c",
  );
  assert.equal(lcb13Verdict.decision, "ACCEPT");
  assert.equal(Boolean(lcb13Verdict.formatError), false);
  assert.match(lcb13Verdict.evidence[0], /randomized approach/);

  assert.equal(classifySampleTrialDirection(null, null), "INITIAL");
  assert.equal(classifySampleTrialDirection(0.1, 0.2), "IMPROVED");
  assert.equal(classifySampleTrialDirection(0.3, -0.1), "REGRESSED");
  assert.equal(classifySampleTrialDirection(0.3, 0), "UNCHANGED");

  assert.equal(formatDiffStatusLabel(null), "Unavailable");
  assert.equal(formatDiffStatusLabel({ changed: false, reviewable: true }), "No changes");
  assert.equal(formatDiffStatusLabel({ changed: true, reviewable: false }), "Changed, not text-reviewable");
  assert.equal(formatDiffStatusLabel({ changed: true, reviewable: true }), "Changed and reviewable");

  const detVerdict = buildDeterministicCheckFailVerdict({
    tree: { id: "T1" },
    branch: { id: "A" },
    revisionId: "A1",
    revision: { artifactSha256: "sha123", checks: { stderr: "FAIL on PUBLIC case #0" }, verdict: {} },
    fallbackEvidence: "Fallback witness",
  });
  assert.equal(detVerdict.decision, "REJECT");
  assert.equal(detVerdict.treeId, "T1");
  assert.equal(detVerdict.evidence[0], "Fallback witness");

  assert.equal(formatBranchSprSubtitle({ spr: 0.45, deltaSpr: 0.15, fdr: 0.8 }), " · SPR 0.45 (+0.15) · FDR 0.80");
  assert.match(
    renderTreeUnifiedTelemetryHtml({
      selectedTreeId: "T2",
      selectedTreeUnifiedObjective: { objectiveScore: 0.9125, bestQuality: 1.0, bestSpr: 1.5, discoveryRevisions: 2, sequentialBatches: 1, sdkAttempts: 5 },
      selectedTreeReplanDiagnostics: { regime: "SURGICAL_REFINEMENT", invFailureCount: 0, domFailureCount: 1 },
      selectedTreeAdaptiveBranchReceipt: { branchCount: 2, reason: "moderate_partial_spr" },
    }),
    /J_unified = 0\.9125.*SURGICAL_REFINEMENT.*Adaptive Branches: 2/s,
  );
  const mockRev = {
    workerStatus: "FAILED",
    workerSummary: null,
    error: "worker: Provider returned empty response",
    workerAttempts: [{ status: "FAILED", toolExecutions: [{ endToolName: "write", outcome: "COMPLETED" }] }],
  };
  assert.equal(recoverWorkerAfterCompletedWrite(mockRev, "sha-new", "sha-parent", "T1/A/A1"), true);
  assert.equal(mockRev.workerStatus, "SUCCEEDED");
  assert.equal(mockRev.error, null);
  assert.equal(mockRev.workerAttempts[0].status, "SUCCEEDED");

  const r1Spr = evaluateRevisionSprReward(
    { checks: { status: "FAIL", stderr: "FAIL on PUBLIC case #0: COUNTEREXAMPLE" } },
    { revisions: [] },
    1,
    "A0",
  );
  assert.equal(r1Spr.trialOutcome, "INITIAL_ATTEMPT");
  assert.equal(r1Spr.parentSpr, null);

  const r2Spr = evaluateRevisionSprReward(
    { checks: { status: "FAIL", stderr: "FAIL on PRIVATE case #10: COUNTEREXAMPLE" } },
    { revisions: [{ id: "A1", sprReward: r1Spr }] },
    2,
    "A1",
  );
  assert.equal(r2Spr.trialOutcome, "IMPROVED_PARTIAL");
  assert.ok(r2Spr.deltaSpr > 0);

  // Adaptive branch count after T1 (T2 and T3)
  assert.equal(determineAdaptiveBranchCount({}, { id: "T1", index: 1 }, []).branchCount, 4);
  assert.equal(
    determineAdaptiveBranchCount({}, { id: "T2", index: 2 }, [], { recommendedBranches: 2 }).branchCount,
    2,
    "Explicit planner recommendedBranches is respected in T2 (after T1)",
  );
  assert.equal(
    determineAdaptiveBranchCount({}, { id: "T3", index: 3 }, [{
      branches: [{ revisions: [{ sprReward: { spr: 0.75 }, checks: { status: "FAIL", stderr: "FAIL on PRIVATE case #20" } }] }],
    }]).branchCount,
    1,
    "High partial SPR (>= 0.65) in prior tree selects 1 focused branch",
  );
  assert.equal(
    determineAdaptiveBranchCount({}, { id: "T2", index: 2 }, [{
      branches: [
        { revisions: [{ sprReward: { spr: 0.25 }, checks: { status: "FAIL", stderr: "FAIL on PRIVATE case #0: err1" } }] },
        { revisions: [{ sprReward: { spr: 0.25 }, checks: { status: "FAIL", stderr: "FAIL on PRIVATE case #1: err2" } }] },
      ],
    }]).branchCount,
    2,
    "Moderate partial SPR or 2 distinct failures selects 2 branches for T2",
  );
  assert.equal(
    determineAdaptiveBranchCount({}, { id: "T3", index: 3 }, [], { recommendedBranches: 3 }).branchCount,
    3,
    "Explicit planner recommendedBranches is respected in T3+",
  );

  // Phase 4: CTRF, pytest, node --test TAP, cargo test, and JUnit XML parsing in computeTerminalRsiReward
  const pytestRev = computeTerminalRsiReward({
    checks: { status: "FAIL", stdout: "=== 3 failed, 12 passed in 0.42s ===\n" },
  });
  assert.equal(pytestRev.passedChecks, 12);
  assert.equal(pytestRev.totalChecks, 15);
  assert.equal(pytestRev.failureStage, "pytest_partial");
  assert.ok(pytestRev.spr > 0.4 && pytestRev.spr < 1.0);

  const tapRev = computeTerminalRsiReward({
    checks: { status: "FAIL", stdout: "# tests 20\n# pass 18\n# fail 2\n" },
  });
  assert.equal(tapRev.passedChecks, 18);
  assert.equal(tapRev.totalChecks, 20);
  assert.equal(tapRev.failureStage, "tap_partial");

  const ctrfRev = computeTerminalRsiReward({
    checks: { status: "FAIL", stdout: '{"results":{"summary":{"tests":10,"passed":7,"failed":3}}}' },
  });
  assert.equal(ctrfRev.passedChecks, 7);
  assert.equal(ctrfRev.totalChecks, 10);
  assert.equal(ctrfRev.failureStage, "ctrf_partial");

  const cargoRev = computeTerminalRsiReward({
    checks: { status: "FAIL", stdout: "test result: FAILED. 14 passed; 2 failed; 0 ignored;\n" },
  });
  assert.equal(cargoRev.passedChecks, 14);
  assert.equal(cargoRev.totalChecks, 16);
  assert.equal(cargoRev.failureStage, "cargo_partial");

  // Planning RSI Dual-Gate Bottleneck-Aware Equation (R_Plan-SPR)
  const parsedRubric = parsePlanRubricScores(["Rubric [S1=9/10, S2=9/10, S3=9/10, S4=9/10, S5=6/10, S6=9/10] missing timeout"]);
  assert.equal(parsedRubric.minScore, 6);
  assert.deepEqual(parsedRubric.lowDimensions, ["S5=6/10"]);
  const baseFail6 = { s: 0, passedChecks: 6, totalChecks: 10, divisor: 10, fdr: 0.6, spr: 0.375, failureStage: "private_counterexample" };
  const planFailHighRubric = computePlanModeSprReward(baseFail6, { decision: "REJECT", evidence: ["Rubric [S1=9/10, S2=9/10, S3=9/10, S4=9/10, S5=6/10, S6=9/10]"] }, "FAIL");
  const planFailLowRubric = computePlanModeSprReward(baseFail6, { decision: "REJECT", evidence: ["Rubric [S1=4/10, S2=4/10, S3=0/10, S4=4/10, S5=4/10, S6=0/10]"] }, "FAIL");
  assert.ok(planFailHighRubric.spr > planFailLowRubric.spr, "R_Plan-SPR differentiates same-check-stage revisions by 6-dimension rubric quality");
  assert.ok(planFailHighRubric.spr < 0.5, "Failed check revisions remain strictly < 0.5");
  const basePass10 = { s: 1, passedChecks: 10, totalChecks: 10, divisor: 10, fdr: 1, spr: 1.5, failureStage: "passed" };
  const planPassBottleneckFail = computePlanModeSprReward(basePass10, { decision: "ACCEPT", evidence: ["Rubric [S1=10/10, S2=10/10, S3=7/10, S4=10/10, S5=10/10, S6=10/10]"] }, "PASS");
  assert.equal(planPassBottleneckFail.s, 0, "Any rubric dimension < 8/10 forces s_plan = 0 even if verdict says ACCEPT");
  assert.ok(planPassBottleneckFail.spr < 1.0 && planPassBottleneckFail.spr >= 0.65);
  const planPassJointAccept = computePlanModeSprReward(basePass10, { decision: "ACCEPT", evidence: ["Rubric [S1=10/10, S2=10/10, S3=10/10, S4=10/10, S5=10/10, S6=10/10]"] }, "PASS");
  assert.equal(planPassJointAccept.s, 1);
  assert.equal(planPassJointAccept.spr, 1.5);

  // Verifier SHA-256 256-bit identity integrity tests (4 cases):
  const expectedHash = "4ca5d66e635c57c9d7b46da80d32ba916298ca07139122d7139287c4078dbf66";
  const targetId = { treeId: "T2", branchId: "A", revisionId: "A2" };
  const makeVerdictText = (treeId, hash) => [
    "DECISION: ACCEPT",
    `TREE: ${treeId}`,
    "BRANCH: A",
    "REVISION: A2",
    `ARTIFACT_SHA256: ${hash}`,
    "EVIDENCE: Rubric [S1=10/10, S2=10/10, S3=10/10, S4=10/10, S5=10/10, S6=10/10] Complete",
    "BLOCKER: None",
    "END_REVIEW",
  ].join("\n");
  // Case 1: Correct 64-character hash -> Accept identity
  const vExact = exactVerdictFrom(makeVerdictText("T2", expectedHash), targetId, expectedHash);
  assert.equal(vExact.decision, "ACCEPT");
  assert.equal(Boolean(vExact.formatError), false);
  // Case 2: Correct first 8 characters, incorrect remaining 56 -> Reject identity
  const vPrefixOnly = exactVerdictFrom(makeVerdictText("T2", "4ca5d66e" + "0".repeat(56)), targetId, expectedHash);
  assert.equal(vPrefixOnly.decision, "UNKNOWN");
  assert.equal(vPrefixOnly.formatError, true);
  // Case 3: Corrupted 58-character hash from T2/A/A2 -> Malformed review; retry metadata
  const vCorrupted58 = exactVerdictFrom(makeVerdictText("T2", "4ca5d66e63557c9d7b46da80d32ba916298ca07139122d713928c40db6"), targetId, expectedHash);
  assert.equal(vCorrupted58.decision, "UNKNOWN");
  assert.equal(vCorrupted58.formatError, true);
  // Case 4: Correct hash but incorrect artifact/request identifier -> Reject association
  const vWrongTree = exactVerdictFrom(makeVerdictText("T1", expectedHash), targetId, expectedHash);
  assert.equal(vWrongTree.decision, "UNKNOWN");
  assert.equal(vWrongTree.formatError, true);

  // Phase 3: Cross-process persistent NIM rate window
  const { createNimHttpLimiterBroker, loadPersistedNimWindowState } = await import("../pi_swarm.mjs");
  const tmpWinDir = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-nim-win-"));
  try {
    const winFile = path.join(tmpWinDir, "nim-window.json");
    let mono = 10_000;
    const broker1 = createNimHttpLimiterBroker({
      requestsPerMinute: 40,
      minSpacingMs: 1500,
      windowMs: 60_000,
      nowMonotonicMs: () => mono,
      persistWindowPath: winFile,
    });
    const p1 = await broker1.acquire({ pid: process.pid });
    assert.equal(p1.granted, true);
    const s1 = await broker1.start(p1.id, { role: "planner" });
    assert.equal(s1.started, true);
    await broker1.markInvoked(p1.id, { invokedAtMs: mono });
    await broker1.release(p1.id);
    // Wait briefly for async atomic file write
    await new Promise(r => setTimeout(r, 40));

    const loaded = await loadPersistedNimWindowState(winFile, {
      nowMono: 500,
      nowEpoch: Date.now() + 200,
      windowMs: 60_000,
    });
    assert.equal(loaded.priorWindowTimestampsMs.length, 1);

    const broker2 = createNimHttpLimiterBroker({
      requestsPerMinute: 40,
      minSpacingMs: 1500,
      windowMs: 60_000,
      nowMonotonicMs: () => 500,
      priorWindowTimestampsMs: loaded.priorWindowTimestampsMs,
      initialBlockedUntilMs: loaded.initialBlockedUntilMs,
    });
    const snap2 = await broker2.snapshot();
    assert.equal(snap2.requestsInWindow, 1, "New process broker inherits prior 60s window count");
    const p2 = await broker2.acquire({ pid: process.pid });
    const s2 = await broker2.start(p2.id, { role: "planner" });
    assert.equal(s2.started, false, "minSpacingMs carries over across back-to-back processes");
    assert.equal(s2.reason, "min-spacing");
  } finally {
    await rm(tmpWinDir, { recursive: true, force: true });
  }

  // Unified Tree Objective (Dream-RSI Eq.1 + Terminal-RSI R_SPR)
  const { computeUnifiedTreeObjective } = await import("../pi_swarm.mjs");
  const partialTreeObj = computeUnifiedTreeObjective({
    id: "T1",
    status: "COMPLETED_NO_CHAMPION",
    plannerAttempts: [{}],
    branches: [
      {
        id: "A",
        status: "STAGNATED",
        revisions: [
          { id: "A1", workerAttempts: [{}], verifierAttempts: [{}], sprReward: { spr: 0.8, passedChecks: 38, failureStage: "private_counterexample" } },
          { id: "A2", workerAttempts: [{}], verifierAttempts: [{}], sprReward: { spr: 0.85, passedChecks: 39, failureStage: "private_counterexample" } },
        ],
      },
      {
        id: "B",
        status: "STAGNATED",
        revisions: [
          { id: "B1", workerAttempts: [{}], verifierAttempts: [{}], sprReward: { spr: 0.1, passedChecks: 1, failureStage: "public_sample" } },
        ],
      },
    ],
  });
  assert.equal(partialTreeObj.verifiedSuccess, 0);
  assert.equal(partialTreeObj.bestSpr, 0.85);
  assert.equal(partialTreeObj.bestQuality, 0.425, "Unverified tree quality is strictly < 0.5 and proportional to bestSpr");
  assert.equal(partialTreeObj.discoveryRevisions, 3);
  assert.equal(partialTreeObj.sequentialBatches, 2);
  assert.equal(partialTreeObj.bestRevision.revisionId, "A2");
  assert.ok(partialTreeObj.objectiveScore > 0 && partialTreeObj.objectiveScore < 0.5);

  const solvedTreeObj = computeUnifiedTreeObjective({
    id: "T2",
    status: "VERIFIED_CHAMPION",
    champion: { branchId: "A", revisionId: "A1" },
    plannerAttempts: [{}],
    branches: [
      {
        id: "A",
        status: "SOLVED",
        revisions: [
          { id: "A1", workerAttempts: [{}], verifierAttempts: [{}], sprReward: { spr: 1.5, passedChecks: 40, failureStage: "passed" } },
        ],
      },
    ],
  });
  assert.equal(solvedTreeObj.verifiedSuccess, 1);
  assert.equal(solvedTreeObj.bestQuality, 1.0);
  assert.ok(solvedTreeObj.objectiveScore > partialTreeObj.objectiveScore, "Verified tree strictly outscores unverified partial tree");

  // 3-Mode RSI CLI parser, Dynamic Dream-RSI Tree limits & Mode 1 (Planning RSI) default check verification
  const { resolveRunMode, parseExecutionCliArgs, prepareDefaultPlanCheck, readLimits, classifyPlanArchetype } = await import("../pi_swarm.mjs");
  assert.equal(classifyPlanArchetype("Build a winning PayPal AI Hackathon checkout pitch and MVP demo").archetype, "hackathon_product");
  assert.equal(classifyPlanArchetype("Design a REST API and database microservice").archetype, "software_architecture");
  assert.equal(classifyPlanArchetype("Plan an ablation study and evaluation metric for our paper").archetype, "research_experiment");
  assert.equal(classifyPlanArchetype("Find shortest path from vertex 1 to N").archetype, "algorithmic_solver");
  const dynLimits = readLimits({ PI_SWARM_MAX_TREES: "auto", PI_SWARM_MAX_EXPANSIONS: "auto" });
  assert.equal(dynLimits.dynamicTree, true);
  assert.equal(dynLimits.maxTrees, 6);
  assert.equal(dynLimits.maxExpansions, 2);
  assert.equal(dynLimits.treesSource, "dynamic-dream-rsi");
  const parsedDynCli = parseExecutionCliArgs(["--mode", "plan", "--dynamic-tree", "./ws", "./out", "Plan task"]);
  assert.equal(parsedDynCli.dynamicTree, true);
  assert.equal(resolveRunMode(undefined), "execute");
  assert.equal(resolveRunMode("plan"), "plan");
  assert.equal(resolveRunMode("plan-then-execute"), "plan-then-execute");
  assert.equal(resolveRunMode("auto"), "plan-then-execute");
  assert.throws(() => resolveRunMode("invalid-mode"), /PI_SWARM_MODE must be plan, execute, or plan-then-execute/);

  const parsedPlanCli = parseExecutionCliArgs(["--mode", "plan", "./ws", "./out", "Design", "distributed", "cache"]);
  assert.equal(parsedPlanCli.mode, "plan");
  assert.equal(parsedPlanCli.workspaceArg, "./ws");
  assert.equal(parsedPlanCli.outArg, "./out");
  assert.equal(parsedPlanCli.task, "Design distributed cache");

  const parsedExecWithPlanCli = parseExecutionCliArgs(["--mode=execute", "--plan", "./champ/PLAN.md", "./ws", "./out", "Build cache"]);
  assert.equal(parsedExecWithPlanCli.mode, "execute");
  assert.equal(parsedExecWithPlanCli.suppliedPlanPath, "./champ/PLAN.md");

  const tmpPlanCheckRoot = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-plan-check-"));
  try {
    const tmpSynth = path.join(tmpPlanCheckRoot, "synth");
    const tmpOut = path.join(tmpPlanCheckRoot, "out");
    const tmpWs = path.join(tmpPlanCheckRoot, "ws");
    await mkdir(tmpSynth, { recursive: true });
    await mkdir(tmpOut, { recursive: true });
    await mkdir(tmpWs, { recursive: true });
    const planCheck = await prepareDefaultPlanCheck(tmpSynth, tmpOut, tmpWs);
    assert.deepEqual(planCheck.deliverables, ["PLAN.md"]);
    assert.ok(planCheck.samples);
  } finally {
    await rm(tmpPlanCheckRoot, { recursive: true, force: true });
  }
});

test("Planning RSI mode (--mode plan --dynamic-tree) runs 10-point Docker plan check, repairs draft via run_samples, and exports verified PLAN.md", async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-plan-rsi-e2e-"));
  try {
    const out = path.join(folder, "run-plan");
    const env = {};
    for (const key of ["HOME", "USER", "LANG", "LC_ALL", "TMPDIR", "XDG_RUNTIME_DIR", "DOCKER_HOST", "DOCKER_CONTEXT",
      "DOCKER_CONFIG", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"]) {
      if (process.env[key] !== undefined) env[key] = process.env[key];
    }
    env.PATH = (process.env.PATH || "").split(path.delimiter).filter(item => item !== path.join(root, "tests/mocks")).join(path.delimiter);
    Object.assign(env, {
      PI_PROVIDER: "mock",
      PI_MODEL: "mock",
      PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/sample-feedback-sdk.mjs"),
      PI_SWARM_HARNESS2_RSI: "1",
      PI_SWARM_POLICY_IMPROVEMENT: "0",
      SWARM_SAMPLE_CASE: "plan-rsi",
    });
    const task = "Design a fault-tolerant sharded LRU cache with O(1) operations and clean control flow.";
    const child = spawn(
      process.execPath,
      [path.join(root, "pi_swarm.mjs"), "--mode", "plan", "--dynamic-tree", path.join(fixture, "workspace"), out, task],
      { env, cwd: folder },
    );
    let output = "";
    child.stdout.on("data", chunk => output += chunk);
    child.stderr.on("data", chunk => output += chunk);
    const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
    assert.equal(code, 0, output);

    const report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8"));
    assert.equal(report.runMode, "plan");
    assert.equal(report.config.runMode, "plan");
    assert.equal(report.config.dynamicTree, true);
    assert.equal(report.config.maxTrees, 6);
    assert.equal(report.config.maxExpansions, 2);
    assert.deepEqual(report.check.deliverables, ["PLAN.md"]);

    const a1 = report.trees[0].branches.find(b => b.id === "A").revisions[0];
    assert.equal(a1.sampleChecks.length, 2);
    assert.equal(a1.sampleChecks[0].status, "FAIL", "First draft fails public sample check #0");
    assert.match(a1.sampleChecks[0].stderr, /FAIL on PUBLIC case #0: COUNTEREXAMPLE PLAN\.md is too short/);
    assert.equal(a1.sampleChecks[1].status, "PASS", "Repaired PLAN.md passes public sample check #1");
    assert.equal(a1.sampleChecks[1].trialDirection, "IMPROVED");
    assert.equal(a1.checks.status, "PASS");
    assert.match(a1.checks.stdout, /PASS 10\/10 \(3 public \+ 7 private\)/);
    assert.equal(a1.sprReward.spr, 1.5);
    assert.equal(a1.sprReward.trialOutcome, "SOLVED_CHECKS");
    assert.equal(a1.acceptanceStatus, "ACCEPTED");

    const exportedPlanDir = report.champion?.workspace || report.verifiedCandidates?.[0]?.workspace;
    assert.ok(exportedPlanDir, "Verified plan workspace is exported");
    const exportedPlanMd = await readFile(path.join(exportedPlanDir, "PLAN.md"), "utf8");
    assert.match(exportedPlanMd, /# Master Architecture Plan/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

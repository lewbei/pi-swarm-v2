import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  inspectProblem,
  formatProblemReport,
  buildWitnessFirstDiagnosis,
  WriteAheadStepJournal,
} from "./inspect-problem.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");

test("inspectProblem diagnoses multi-tree swarm stagnation and check failures with root-cause waterfall", async () => {
  const target = path.join(
    root,
    "reports/2026-10-07-planner-equation-update/green-final/all-failure/run/run.json"
  );
  const report = await inspectProblem(target);
  assert.equal(report.kind, "SWARM_RUN");
  assert.equal(report.runStatus, "NO_VERIFIED_CHAMPION");
  assert.equal(report.trees.length, 2);

  const t1 = report.trees[0];
  assert.equal(t1.id, "T1");
  assert.equal(t1.branches.length, 4);

  const branchA = t1.branches.find(b => b.id === "A");
  assert.ok(branchA);
  assert.equal(branchA.status, "STAGNATED");
  assert.ok(
    branchA.stagnationCategory === "STAGNATED_SAME_FAILURE" ||
      branchA.stagnationCategory === "STAGNATED_SAME_ARTIFACT",
    `Unexpected stagnationCategory: ${branchA.stagnationCategory}`
  );
  assert.equal(branchA.revisions.length, 2);
  assert.equal(branchA.revisions[0].primaryFailureStage, "CHECK_COUNTEREXAMPLE_FAILURE");
  assert.ok(branchA.revisions[0].firstFailureSummary.length > 0);

  const formatted = formatProblemReport(report);
  assert.match(formatted, /ROOT-CAUSE DIAGNOSTIC REPORT/);
  assert.match(formatted, /T1.*COMPLETED_NO_CHAMPION/);
  assert.match(formatted, /Branch A \[STAGNATED/);
  assert.match(formatted, /CHECK_COUNTEREXAMPLE_FAILURE/);
});

test("inspectProblem distinguishes failed tree T1 from solved tree T2 and identifies champion", async () => {
  const target = path.join(
    root,
    "reports/2026-10-07-planner-equation-update/green-final/positive/run/run.json"
  );
  const report = await inspectProblem(target);
  assert.equal(report.kind, "SWARM_RUN");
  assert.equal(report.runStatus, "VERIFIED_CANDIDATE");
  assert.equal(report.trees.length, 2);
  assert.equal(report.trees[0].id, "T1");
  assert.equal(report.trees[1].id, "T2");
  assert.equal(report.trees[1].champion, "A/A1");
  for (const branch of report.trees[1].branches) {
    assert.equal(branch.status, "SOLVED");
    assert.equal(branch.revisions.at(-1).primaryFailureStage, "VERIFIED_ACCEPTED");
  }
});

test("inspectProblem catches verifier syntax and counterexample hallucinations in Q3 while validating real syntax error in Q4", async () => {
  const pilotDir = path.join(root, "reports/2026-10-07-deterministic-acceptance-pilot");
  const report = await inspectProblem(pilotDir);
  assert.equal(report.kind, "DETERMINISTIC_PILOT");

  const q3 = report.cases.find(c => c.caseId === "Q3");
  assert.ok(q3, "Q3 must be present in pilot diagnostic report");
  assert.equal(q3.checkStatus, "FAIL");
  assert.equal(q3.verifierDecision, "REJECT");
  assert.ok(q3.firstFailure, "Q3 must include extracted firstFailure witness");
  assert.equal(q3.firstFailure.caseId, "interval-worked-0003");
  assert.equal(q3.firstFailure.inputFormatted, "([[0, 2]], [[2, 4]])");
  assert.equal(q3.firstFailure.expectedFormatted, "[(0, 2)]");
  assert.equal(q3.firstFailure.actualFormatted, "[(0, 2), (0, 2)]");
  assert.ok(
    q3.hallucinations.some(h => h.code === "HALLUCINATED_SYNTAX_ERROR"),
    `Expected HALLUCINATED_SYNTAX_ERROR in Q3, got: ${JSON.stringify(q3.hallucinations)}`
  );
  assert.ok(
    q3.hallucinations.some(h => h.code === "MISQUOTED_COUNTEREXAMPLE"),
    `Expected MISQUOTED_COUNTEREXAMPLE in Q3, got: ${JSON.stringify(q3.hallucinations)}`
  );

  const q4 = report.cases.find(c => c.caseId === "Q4");
  assert.ok(q4, "Q4 must be present in pilot diagnostic report");
  assert.equal(q4.checkStatus, "FAIL");
  assert.equal(q4.firstFailure.exception?.type, "SyntaxError");
  assert.equal(
    q4.hallucinations.length,
    0,
    `Q4 syntax error is real and should not be flagged as hallucination: ${JSON.stringify(q4.hallucinations)}`
  );

  assert.ok(report.interruption, "Pilot report must surface Q5 interruption details");
  assert.equal(report.interruption.pendingSlot?.caseId, "Q5");
  assert.equal(report.interruption.pendingSlot?.lastHeartbeatElapsedMs, 30004);

  const formatted = formatProblemReport(report);
  assert.match(formatted, /WARNING: VERIFIER HALLUCINATION DETECTED/);
  assert.match(formatted, /HALLUCINATED_SYNTAX_ERROR/);
  assert.match(formatted, /interval-worked-0003/);
  assert.match(formatted, /INTERRUPTED SLOT: Q5\/repeat1/);
});

test("buildWitnessFirstDiagnosis places authoritative executed counterexample first and quarantines hallucinated blockers", async () => {
  const pilotDir = path.join(root, "reports/2026-10-07-deterministic-acceptance-pilot");
  const report = await inspectProblem(pilotDir);
  const q3 = report.cases.find(c => c.caseId === "Q3");
  const diagnosis = buildWitnessFirstDiagnosis(q3);

  const witnessIndex = diagnosis.indexOf("AUTHORITATIVE EXECUTED CHECK WITNESS");
  const blockerIndex = diagnosis.indexOf("UNVERIFIED VERIFIER BLOCKER");
  assert.ok(witnessIndex >= 0, "Diagnosis must include AUTHORITATIVE EXECUTED CHECK WITNESS");
  assert.ok(blockerIndex > witnessIndex, "Executed check witness must precede unverified verifier blocker");
  assert.match(diagnosis, /expected=\[\(0, 2\)\], actual=\[\(0, 2\), \(0, 2\)\]/);
  assert.match(diagnosis, /WARNING: VERIFIER HALLUCINATION DETECTED/);
});

test("WriteAheadStepJournal persists IN_FLIGHT record before provider call and records timeout failure cleanly", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-journal-test-"));
  try {
    const journalPath = path.join(tmpDir, "step-journal.jsonl");
    const journal = new WriteAheadStepJournal(journalPath);

    let inFlightOnDisk = null;
    await assert.rejects(async () => {
      await journal.runWithJournal(
        {
          slot: "Q5/repeat1",
          phase: "verifier-R1",
          promptSha256: "a".repeat(64),
          artifactSha256: "b".repeat(64),
        },
        async () => {
          const lines = (await readFile(journalPath, "utf8")).trim().split("\n").map(JSON.parse);
          inFlightOnDisk = lines.at(-1);
          throw new Error("Review attempt timed out after 30004ms");
        }
      );
    }, /Review attempt timed out/);

    assert.ok(inFlightOnDisk, "IN_FLIGHT entry must be flushed to disk BEFORE async step finishes");
    assert.equal(inFlightOnDisk.status, "IN_FLIGHT");
    assert.equal(inFlightOnDisk.slot, "Q5/repeat1");
    assert.equal(inFlightOnDisk.phase, "verifier-R1");

    const allEntries = await journal.readEntries();
    assert.equal(allEntries.length, 2);
    assert.equal(allEntries[0].status, "IN_FLIGHT");
    assert.equal(allEntries[1].status, "FAILED");
    assert.match(allEntries[1].error, /Review attempt timed out after 30004ms/);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("inspectProblem rejects nonexistent or malformed inputs with clear diagnostic error", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-bad-input-"));
  try {
    await assert.rejects(
      () => inspectProblem(path.join(tmpDir, "does-not-exist.json")),
      /Cannot inspect target/
    );
    const badJson = path.join(tmpDir, "bad.json");
    await writeFile(badJson, "{not valid json", "utf8");
    await assert.rejects(() => inspectProblem(badJson), /Invalid JSON/);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

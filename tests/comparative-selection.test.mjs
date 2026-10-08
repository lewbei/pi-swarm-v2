import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

// Controller acceptance fixtures, not evidence of real model selection quality.
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixture = path.join(root, "tests/fixtures");
const script = process.env.PI_SWARM_COMPARISON_RUNTIME || path.join(root, "pi_swarm.mjs");
const evidenceRoot = process.env.PI_SWARM_COMPARISON_EVIDENCE_ROOT;
const sha256 = value => createHash("sha256").update(value).digest("hex");
const emptyReplySuffix = "\n\nThe previous call returned no assistant text. Inspect the existing files, complete the original request, and return a nonempty final response in the requested format.";
const canonical = value => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;

async function run(mode, { check = true, expansions = "3", trees = "1" } = {}) {
  if (evidenceRoot) await mkdir(evidenceRoot, { recursive: true });
  const outRoot = await mkdtemp(path.join(evidenceRoot || os.tmpdir(), "pi-swarm-comparison-" + mode + "-"));
  const out = path.join(outRoot, "run");
  const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock", SWARM_TEST_MODE: mode,
    SWARM_TEST_RECORD_PROMPTS: "1", SWARM_TEST_OUTPUT_DIR: out,
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/pi-sdk.mjs"),
    PI_SWARM_MAX_TREES: trees, PI_SWARM_MAX_EXPANSIONS: expansions,
    PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1", PI_SWARM_POLICY_IMPROVEMENT: "0" };
  delete env.PI_SWARM_MAX_ROUNDS;
  if (check) env.PI_SWARM_CHECK = path.join(fixture, "check.json");
  else delete env.PI_SWARM_CHECK;
  const child = spawn(process.execPath, [script, path.join(fixture, "workspace"), out, "Implement task.md."], { env });
  let output = "";
  child.stdout.on("data", chunk => output += chunk);
  child.stderr.on("data", chunk => output += chunk);
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  await writeFile(path.join(outRoot, "cli.log"), output);
  await writeFile(path.join(outRoot, "process.json"), JSON.stringify({ script, mode, code }, null, 2) + "\n");
  try {
    const report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8"));
    const calls = (await readFile(path.join(out, "sdk-calls.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const events = (await readFile(path.join(out, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    return { code, outRoot, out, report, calls, events, output,
      dispose: () => evidenceRoot ? Promise.resolve() : rm(outRoot, { recursive: true, force: true }) };
  } catch (error) {
    if (!evidenceRoot) await rm(outRoot, { recursive: true, force: true });
    throw new Error(`No valid run evidence. Exit ${code}. ${output}. ${error.message}`);
  }
}

const comparisonCalls = result => result.calls.filter(call => call.role === "comparator");
const currentTree = result => result.report.trees[0];

function assertEligiblePool(tree) {
  assert.equal(tree.comparisonInput.schemaVersion, 2);
  assert.equal(tree.comparisonInput.treeId, "T1");
  const pool = tree.comparisonInput.candidates;
  assert.equal(pool.length, 2);
  assert.deepEqual(pool.map(candidate => candidate.revisionUid).sort(), ["T1/A1", "T1/B2"]);
  assert.deepEqual(pool.map(candidate => candidate.artifactSha256),
    [...pool].sort((a, b) => a.artifactSha256.localeCompare(b.artifactSha256)
      || a.revisionUid.localeCompare(b.revisionUid)).map(candidate => candidate.artifactSha256));
  assert.deepEqual(pool.map(candidate => candidate.candidateId), ["candidate-1", "candidate-2"]);
  for (const candidate of pool) {
    const branch = tree.branches.find(item => item.revisions.at(-1)?.uid === candidate.revisionUid);
    const revision = branch.revisions.at(-1);
    assert.equal(branch.status, "SOLVED");
    assert.equal(revision.checks.status, "PASS");
    assert.equal(revision.verdict.decision, "ACCEPT");
    assert.equal(candidate.artifactSha256, revision.artifactSha256);
    assert.equal(candidate.checksSha256, revision.checks.checksSha256);
    assert.equal(candidate.checks.status, "PASS");
    assert.equal(typeof candidate.snapshot, "string");
  }
}

test("a source-supported comparative winner can be B2 after all four branches finish", async () => {
  const r = await run("comparison-b-wins");
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.champion.branchId, "B", "must compare eligible candidates rather than select the first branch");
    assert.equal(r.report.champion.revisionId, "B2");
    const tree = currentTree(r);
    assertEligiblePool(tree);
    assert.equal(tree.selection.kind, "WINNER");
    assert.equal(tree.selection.assessmentAuthority, "model interpretation");
    const selected = tree.selection.candidates.find(candidate => candidate.candidateId === tree.selection.selectedCandidateId);
    assert.equal(selected.revisionUid, "T1/B2");
    assert.deepEqual(tree.selection.topCandidateIds, [selected.candidateId]);
    assert.match(tree.selection.sha256, /^[a-f0-9]{64}$/);
    assert.equal(tree.comparisonAttempts.length, 1);
    assert.equal(tree.comparisonResponses.length, 1);
    assert.equal(tree.comparisonResult.outcome, "WINNER");
    const calls = comparisonCalls(r);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].tools, []);
    assert.equal(calls[0].noTools, "all");
    assert.equal(tree.comparisonAttempts[0].request.promptSha256, sha256(calls[0].prompt));
    assert.equal(tree.selection.inputSha256, calls[0].prompt.match(/^INPUT_SHA256: ([a-f0-9]{64})$/m)[1]);
    assert.equal(tree.selection.inputSha256, sha256(JSON.stringify(canonical(tree.comparisonInput))));
    const start = r.events.findIndex(event => event.type === "tree_comparison_started");
    const board = r.events.findIndex(event => event.type === "evidence_board_finalized");
    const branchEnds = r.events.map((event, index) => event.type === "branch_end" ? index : -1).filter(index => index >= 0);
    assert.equal(branchEnds.length, 4);
    assert.ok(branchEnds.every(index => index < board));
    assert.ok(board < start);
    assert.ok(start < r.events.findIndex(event => event.type === "tree_comparison_completed"));
    const selections = r.events.filter(event => event.type === "tree_champion_selected");
    assert.equal(selections.length, 1);
    assert.equal(selections[0].selectionKind, "WINNER");
    assert.ok(r.events.findIndex(event => event.type === "tree_comparison_completed")
      < r.events.findIndex(event => event.type === "tree_champion_selected"));
  } finally { await r.dispose(); }
});

test("comparison requests hide controller branch identities and exclude private repair history", async () => {
  const r = await run("comparison-b-wins");
  try {
    const tree = currentTree(r);
    assertEligiblePool(tree);
    const prompt = comparisonCalls(r)[0].prompt;
    assert.doesNotMatch(prompt, /"(?:revisionUid|branchId|identity)"\s*:/);
    assert.doesNotMatch(prompt, /YOUR PRIOR REVISION DIAGNOSIS|Mock verifier found|suppliedRevisionDiagnosis|workerSummary/);
    const input = JSON.parse(prompt.split("COMPARISON INPUT:\n").at(-1));
    assert.deepEqual(Object.keys(input).sort(), ["schemaVersion", "treeId", "taskSha256", "checksSha256", "task", "candidates"].sort());
    for (const candidate of input.candidates) {
      assert.deepEqual(Object.keys(candidate).sort(), ["candidateId", "artifactSha256", "checksSha256", "snapshot", "checks"].sort());
      assert.equal(candidate.checks.identity, undefined);
      const bound = tree.comparisonInput.candidates.find(item => item.candidateId === candidate.candidateId);
      assert.equal(candidate.snapshot, bound.snapshot);
      assert.equal(candidate.artifactSha256, bound.artifactSha256);
    }
    // Exact source is retained; a comment's branch name is source, not controller metadata.
    assert.ok(input.candidates.some(candidate => candidate.snapshot.includes("# revision B2")));
  } finally { await r.dispose(); }
});

test("equal supported candidates receive an explicit tie and administrative representative", async () => {
  const r = await run("comparison-tie");
  try {
    assert.equal(r.code, 0, r.output);
    const tree = currentTree(r);
    assertEligiblePool(tree);
    assert.equal(tree.selection.kind, "TIE_REPRESENTATIVE");
    assert.equal(tree.comparisonResult.outcome, "TIE");
    assert.deepEqual([...tree.selection.topCandidateIds].sort(), tree.selection.candidates.map(candidate => candidate.candidateId).sort());
    const first = [...tree.selection.candidates].sort((a, b) => a.artifactSha256.localeCompare(b.artifactSha256)
      || a.revisionUid.localeCompare(b.revisionUid))[0];
    assert.equal(tree.selection.selectedCandidateId, first.candidateId);
    assert.equal(r.report.champion.revisionUid, first.revisionUid);
    assert.equal(r.report.champion.selectionKind, "TIE_REPRESENTATIVE");
  } finally { await r.dispose(); }
});

test("a sole verified candidate is exported without calling the comparator", async () => {
  const r = await run("comparison-b-wins", { expansions: "1" });
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.champion.branchId, "A");
    assert.equal(currentTree(r).selection.kind, "SOLE_VERIFIED");
    assert.equal(currentTree(r).selection.candidates.length, 1);
    assert.equal(comparisonCalls(r).length, 0);
    assert.equal(currentTree(r).comparisonAttempts.length, 0);
    assert.equal(currentTree(r).selection.assessmentAuthority, "controller observation");
  } finally { await r.dispose(); }
});

test("missing executable checks yield no eligible pool or comparison call", async () => {
  const r = await run("comparison-b-wins", { check: false, expansions: "1" });
  try {
    assert.equal(r.code, 1, r.output);
    assert.equal(r.report.status, "STATIC_REVIEW_ONLY");
    assert.equal(r.report.champion, null);
    assert.equal(currentTree(r).selection.kind, "NONE");
    assert.deepEqual(currentTree(r).selection.candidates, []);
    assert.equal(comparisonCalls(r).length, 0);
  } finally { await r.dispose(); }
});

test("one bounded format repair retains both attempts and can produce a valid selection", async () => {
  const r = await run("comparison-recovered");
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(currentTree(r).selection.kind, "WINNER");
    assert.equal(currentTree(r).comparisonAttempts.length, 2);
    assert.equal(currentTree(r).comparisonResponses.length, 2);
    assert.equal(currentTree(r).comparisonResponses[0], "{");
    assert.equal(JSON.parse(currentTree(r).comparisonResponses[1]).outcome, "WINNER");
    assert.equal(comparisonCalls(r).length, 2);
    const inputs = comparisonCalls(r).map(call => call.prompt.split("COMPARISON INPUT:\n").at(-1));
    assert.equal(inputs[0], inputs[1]);
  } finally { await r.dispose(); }
});

for (const mode of ["comparison-empty-recovered", "comparison-format-empty-recovered"]) {
  test(`${mode} binds the actual native empty-response retry request and preserves its attempts`, async () => {
    const r = await run(mode);
    try {
      assert.equal(r.code, 0, r.output);
      const tree = currentTree(r);
      const formattedFirst = mode === "comparison-format-empty-recovered";
      assert.equal(tree.selection.kind, "WINNER");
      assert.equal(tree.comparisonAttempts.length, formattedFirst ? 3 : 2);
      assert.equal(tree.comparisonResponses.length, formattedFirst ? 2 : 1);
      assert.deepEqual(tree.comparisonAttempts.map(attempt => attempt.status),
        formattedFirst ? ["SUCCEEDED", "EMPTY_REPLY", "SUCCEEDED"] : ["EMPTY_REPLY", "SUCCEEDED"]);
      if (formattedFirst) assert.equal(tree.comparisonResponses[0], "{");
      const calls = comparisonCalls(r);
      assert.equal(calls.length, tree.comparisonAttempts.length);
      for (let index = 0; index < calls.length; index++) {
        assert.equal(tree.comparisonAttempts[index].request.promptSha256, sha256(calls[index].prompt));
      }
      const first = tree.comparisonAttempts.at(-2), recovered = tree.comparisonAttempts.at(-1);
      assert.equal(first.status, "EMPTY_REPLY");
      assert.equal(first.label, recovered.label);
      assert.equal(first.number, 1);
      assert.equal(recovered.number, 2);
      assert.equal(calls.at(-1).prompt, calls.at(-2).prompt + emptyReplySuffix);
      const visibleInputs = calls.map(call => {
        const prompt = call.prompt.endsWith(emptyReplySuffix) ? call.prompt.slice(0, -emptyReplySuffix.length) : call.prompt;
        return prompt.split("COMPARISON INPUT:\n").at(-1);
      });
      assert.ok(visibleInputs.every(input => input === visibleInputs[0]));
      assert.equal(tree.selection.inputSha256, sha256(JSON.stringify(canonical(tree.comparisonInput))));
      assert.equal(JSON.parse(tree.comparisonResponses.at(-1)).outcome, "WINNER");
      assert.equal(r.report.champion.branchId, "A");
      assert.equal(r.events.filter(event => event.type === "tree_champion_selected").length, 1);
    } finally { await r.dispose(); }
  });
}

for (const mode of ["comparison-unknown", "comparison-malformed", "comparison-stale", "comparison-foreign",
  "comparison-invented-quote", "comparison-duplicate-assessments", "comparison-missing-assessment",
  "comparison-invalid-top", "comparison-tamper", "comparison-check-tamper", "comparison-crash"]) {
  test(`${mode} cannot export a champion or manufacture another tree`, async () => {
    const r = await run(mode, { trees: "2" });
    try {
      const integrityFailure = ["comparison-tamper", "comparison-check-tamper"].includes(mode);
      assert.equal(r.code, integrityFailure ? 1 : 0, r.output);
      assert.equal(r.report.status, integrityFailure ? "FAILED" : "VERIFIED_CANDIDATES");
      assert.equal(r.report.coordinator.stopReason, integrityFailure
        ? mode === "comparison-check-tamper" ? "trusted_check_snapshot_changed" : "comparison_failed"
        : "verified_candidates_champion_undecided");
      assert.equal(r.report.champion, null);
      assert.equal(r.report.trees.length, 1);
      assert.equal(currentTree(r).selection.kind, "UNKNOWN");
      assert.equal(currentTree(r).status, integrityFailure ? "COMPARISON_FAILED" : "VERIFIED_CANDIDATES");
      assert.equal(r.report.verifiedCandidates.length, integrityFailure ? 0 : 2);
      for (const exported of r.report.verifiedCandidates) {
        const source = currentTree(r).verifiedCandidates.find(record => record.revisionUid === exported.revisionUid);
        assert.ok(source);
        assert.equal(exported.sha256, source.sha256);
        assert.equal(await readFile(path.join(exported.workspace, "solution.py"), "utf8"),
          await readFile(path.join(source.workspace, "solution.py"), "utf8"));
      }
      assert.ok(comparisonCalls(r).length >= 1 && comparisonCalls(r).length <= 2);
      assert.ok(!r.events.some(event => event.type === "tree_champion_selected"));
      await assert.rejects(readFile(path.join(r.out, "champion", "solution.py")), { code: "ENOENT" });
      if (mode === "comparison-malformed") {
        assert.equal(currentTree(r).comparisonAttempts.length, 2);
        assert.deepEqual(currentTree(r).comparisonResponses, ["{", "{"]);
      }
    } finally { await r.dispose(); }
  });
}

test("comparator attempts contribute available usage without inventing missing measurements", async () => {
  const r = await run("comparison-b-wins");
  try {
    const tree = currentTree(r);
    const ordinary = [...tree.plannerAttempts, ...tree.plannerRepairAttempts,
      ...tree.branches.flatMap(branch => branch.revisions.flatMap(revision => [...revision.workerAttempts, ...revision.verifierAttempts]))];
    const measured = [...ordinary, ...tree.comparisonAttempts].filter(attempt => Number.isSafeInteger(attempt.usage?.tokens?.total));
    assert.equal(tree.comparisonAttempts[0].usage.tokens.total, 15);
    assert.equal(r.report.usage.measuredAttempts, measured.length);
    assert.equal(r.report.usage.tokens.measuredSubtotal, measured.reduce((sum, attempt) => sum + attempt.usage.tokens.total, 0));
    assert.equal(r.report.usage.tokens.measuredSubtotal,
      ordinary.reduce((sum, attempt) => sum + (attempt.usage?.tokens?.total || 0), 0) + 15);
    assert.ok(Number.isFinite(tree.comparisonAttempts[0].elapsedMs));
    assert.equal(tree.comparisonAttempts[0].toolCalls, 0);
    assert.equal(r.report.usage.costUsd, null, "mock zero pricing is not measured free access");
    assert.equal(r.report.usage.tokens.total, null, "controlled crashed worker has no token measurement");
  } finally { await r.dispose(); }
});

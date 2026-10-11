import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixtures = path.join(root, "tests/fixtures");
const script = process.env.PI_SWARM_UNDECIDED_RUNTIME || process.env.PI_SWARM_COMPARISON_RUNTIME || path.join(root, "pi_swarm.mjs");
const evidenceRoot = process.env.PI_SWARM_UNDECIDED_EVIDENCE_ROOT;
const archive = JSON.parse(await readFile(path.join(fixtures, "champion-undecided-responses.json"), "utf8"));
const sha256 = value => createHash("sha256").update(value).digest("hex");
const canonical = value => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const canonicalHash = value => sha256(JSON.stringify(canonical(value)));

async function fingerprint(directory) {
  const hash = createHash("sha256");
  const visit = async current => {
    for (const name of (await readdir(current)).sort()) {
      const file = path.join(current, name), info = await lstat(file);
      hash.update(JSON.stringify([path.relative(directory, file), info.mode & 0o777,
        info.isDirectory() ? "dir" : "file", info.isFile() ? info.size : 0]) + "\n");
      if (info.isDirectory()) await visit(file);
      else if (info.isFile()) hash.update(await readFile(file));
      else throw new Error("Unsupported exported artifact: " + file);
    }
  };
  await visit(directory);
  return hash.digest("hex");
}

async function run(mode) {
  if (evidenceRoot) await mkdir(evidenceRoot, { recursive: true });
  const folder = await mkdtemp(path.join(evidenceRoot || os.tmpdir(), "pi-swarm-undecided-" + mode + "-"));
  const output = path.join(folder, "run");
  const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock", SWARM_TEST_MODE: "comparison-b-wins",
    PI_SWARM_UNDECIDED_CASE: mode, PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/champion-undecided-sdk.mjs"),
    SWARM_TEST_RECORD_PROMPTS: "1", SWARM_TEST_OUTPUT_DIR: output,
    PI_SWARM_CHECK: path.join(fixtures, "check.json"), PI_SWARM_MAX_TREES: "3", PI_SWARM_MAX_EXPANSIONS: "3",
    PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1", PI_SWARM_POLICY_IMPROVEMENT: "0" };
  delete env.PI_SWARM_MAX_ROUNDS;
  const child = spawn(process.execPath, [script, path.join(fixtures, "workspace"), output, "Implement task.md."], { env });
  let text = "";
  child.stdout.on("data", chunk => text += chunk); child.stderr.on("data", chunk => text += chunk);
  const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
  await writeFile(path.join(folder, "cli.log"), text);
  await writeFile(path.join(folder, "process.json"), JSON.stringify({ script, mode, code }, null, 2) + "\n");
  const report = JSON.parse(await readFile(path.join(output, "run.json"), "utf8"));
  const calls = (await readFile(path.join(output, "sdk-calls.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  const events = (await readFile(path.join(output, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  return { code, folder, output, report, calls, events, text,
    dispose: () => evidenceRoot ? Promise.resolve() : rm(folder, { recursive: true, force: true }) };
}

function witnesses(action, payload) {
  const fields = ["scope", "promptSha256", "promptBytes", "cwd", "tools", "configuredProvider", "configuredModel", "configuredThinking"];
  return (action.request.targets || []).map(target => {
    const revisionUid = payload.treeId + "/" + target.branchId + target.nextRevisionIndex;
    const revision = payload.tree.branches.find(branch => branch.id === target.branchId).revisions.find(item => item.uid === revisionUid);
    const request = revision.workerAttempts[0].request;
    return { revisionUid, sha256: canonicalHash(Object.fromEntries(fields.map(key => [key, request[key]]))) };
  });
}

async function assertVerifiedCandidates(r) {
  assert.equal(r.report.status, "VERIFIED_CANDIDATES");
  assert.equal(r.report.coordinator.stopReason, "verified_candidates_champion_undecided");
  assert.equal(r.report.champion, null);
  assert.equal(r.report.trees.length, 1, "verified solutions end the run even when a ranking is unavailable");
  const tree = r.report.trees[0];
  assert.equal(tree.status, "VERIFIED_CANDIDATES");
  assert.equal(tree.selection.kind, "UNKNOWN");
  assert.deepEqual(tree.selection.topCandidateIds, []);
  assert.equal(tree.selection.selectedCandidateId, null);
  assert.equal(tree.champion, null);
  assert.equal(tree.verifiedCandidates.length, 4);
  assert.equal(r.report.verifiedCandidates.length, 4);
  assert.deepEqual(r.report.verifiedCandidates.map(candidate => candidate.revisionUid).sort(), ["T1/A1", "T1/B2", "T1/C1", "T1/D1"]);
  for (const candidate of r.report.verifiedCandidates) {
    const branch = tree.branches.find(item => item.id === candidate.branchId), revision = branch.revisions.at(-1);
    assert.equal(branch.status, "SOLVED");
    assert.equal(revision.workerStatus, "SUCCEEDED");
    assert.equal(revision.checks.status, "PASS");
    assert.equal(revision.verdict.decision, "ACCEPT");
    assert.equal(revision.verifierRecord.identity.revisionId, revision.id);
    assert.equal(candidate.revisionUid, revision.uid);
    assert.equal(candidate.sha256, revision.artifactSha256);
    assert.equal(candidate.workspace, path.join(r.output, "verified", "T1", revision.id));
    assert.equal(await fingerprint(candidate.workspace), candidate.sha256);
    assert.equal(await fingerprint(revision.workspace), candidate.sha256);
    assert.deepEqual(tree.verifiedCandidates.find(item => item.revisionUid === candidate.revisionUid), { ...candidate, workspace: revision.workspace });
  }
  assert.equal(await fingerprint(r.report.check.files), r.report.check.sha256);
  assert.deepEqual(r.report.policyUpdates || [], []);
  assert.deepEqual(r.report.policyEvaluations || [], []);
  await assert.rejects(readFile(path.join(r.output, "champion", "solution.py")), { code: "ENOENT" });
  const start = r.events.findIndex(event => event.type === "tree_comparison_started");
  const ends = r.events.map((event, index) => event.type === "branch_end" ? index : -1).filter(index => index >= 0);
  assert.equal(ends.length, 4); assert.ok(ends.every(index => index < start));
  const stops = r.report.coordinator.explorationActions.filter(action => action.request.type === "STOP" && action.request.scope === "run");
  assert.equal(stops.length, 1); assert.equal(stops[0].request.reason, "verified_candidates_champion_undecided");
  const api = await import(pathToFileURL(script).href);
  const receipt = tree.worldReceipt;
  const world = await api.readTreeWorld(receipt.path, receipt);
  assert.equal(world.payload.tree.status, "VERIFIED_CANDIDATES");
  assert.deepEqual(world.payload.tree.verifiedCandidates, tree.verifiedCandidates);
  const context = { schemaVersion: 1, runId: world.payload.runId, treeId: tree.id,
    taskSha256: r.report.taskSha256, runtimeSha256: r.report.runtimeSha256, policySha256: tree.policySha256,
    baselineSha256: r.report.baselineSha256, checksSha256: r.report.check.sha256 };
  const replay = await api.openHistoricalReplay(receipt.path, receipt, context);
  assert.equal(replay.observe().status, "READY");
  for (const action of world.payload.tree.explorationActions) assert.equal(replay.step(action.request, witnesses(action, world.payload)).status, "OBSERVED_EXACT");
  assert.equal(replay.observe().status, "COMPLETED");
  assert.equal(replay.observe().completion.recordedChampion, null);
  assert.deepEqual(replay.observe().completion.recordedVerifiedCandidates, tree.verifiedCandidates);
}

test("actual archived invalid comparison replies preserve the complete verified pool without claiming a champion", async () => {
  const r = await run("archived-invalid");
  try {
    const tree = r.report.trees[0];
    assert.equal(tree.comparisonInput.candidates.length, 4, "baseline reproducer already has four independently eligible revisions");
    assert.ok(tree.branches.every(branch => branch.status === "SOLVED"));
    assert.ok(tree.branches.every(branch => branch.revisions.at(-1).checks.status === "PASS" && branch.revisions.at(-1).verdict.decision === "ACCEPT"));
    assert.equal(tree.comparisonResponses.length, 2);
    for (let index = 0; index < 2; index++) {
      assert.equal(tree.comparisonResponses[index], archive.responses[index].raw.replace(archive.provenance.originalInputSha256, tree.selection.inputSha256));
      assert.equal(sha256(archive.responses[index].raw), archive.responses[index].sha256);
    }
    assert.equal(r.code, 0, "comparison cannot erase independently verified solutions: " + r.text);
    await assertVerifiedCandidates(r);
  } finally { await r.dispose(); }
});

test("the captured reply fixture retains the original report and both exact invalid quotation responses",
  { skip: process.env.PI_SWARM_VERIFICATION_PROFILE === "current_engineering"
    ? "replayed only in the historical_reproduction profile" : false }, async () => {
  const source = await readFile(path.join(root, archive.provenance.reportPath));
  assert.equal(sha256(source), archive.provenance.reportSha256);
  const responses = JSON.parse(source).trees[0].comparisonResponses;
  assert.deepEqual(archive.responses.map(response => response.raw), responses);
  assert.deepEqual(archive.responses.map(response => response.sha256), [
    "90d2b6a5ef8752f4e0eabf0a248fce97da8053e4cc30ae4a140139348001eeaa",
    "42f01ffa29b3e143769b9df5bf2f49df0760f2aee83dd45a8217ce44600bba10",
  ]);
});

for (const mode of ["malformed", "unknown", "unknown-empty-recovered", "stale", "foreign", "unsupported-ranking", "provider-failure"]) {
  test(`${mode} ranking preserves verified solutions and all available attempts without guessing a champion`, async () => {
    const r = await run(mode);
    try {
      assert.equal(r.code, 0, r.text);
      await assertVerifiedCandidates(r);
      const tree = r.report.trees[0], comparisons = r.calls.filter(call => call.role === "comparator");
      const formatRetries = ["malformed", "stale", "foreign", "unsupported-ranking"].includes(mode);
      assert.equal(tree.comparisonAttempts.length, formatRetries || mode === "unknown-empty-recovered" ? 2 : 1);
      assert.equal(comparisons.length, tree.comparisonAttempts.length);
      for (let index = 0; index < comparisons.length; index++) {
        assert.equal(tree.comparisonAttempts[index].request.promptSha256, sha256(comparisons[index].prompt));
        assert.deepEqual(comparisons[index].tools, []);
        assert.equal(comparisons[index].noTools, "all");
      }
      if (mode === "malformed") assert.deepEqual(tree.comparisonResponses, ["{", "{"]);
      else if (["unknown", "unknown-empty-recovered"].includes(mode)) {
        assert.equal(tree.comparisonResponses.length, 1);
        assert.equal(JSON.parse(tree.comparisonResponses[0]).outcome, "UNKNOWN");
        if (mode === "unknown-empty-recovered") {
          const suffix = "\n\nThe previous call returned no assistant text. Inspect the existing files, complete the original request, and return a nonempty final response in the requested format.";
          assert.deepEqual(tree.comparisonAttempts.map(attempt => [attempt.number, attempt.status]), [[1, "EMPTY_REPLY"], [2, "SUCCEEDED"]]);
          assert.equal(comparisons[1].prompt, comparisons[0].prompt + suffix);
          assert.ok(tree.comparisonAttempts.every(attempt => attempt.request.promptSubmitted === true));
        }
      } else if (mode === "provider-failure") {
        assert.deepEqual(tree.comparisonResponses, []);
        assert.equal(tree.comparisonAttempts[0].status, "FAILED");
        assert.equal(tree.comparisonAttempts[0].usage.tokens, null);
        assert.equal(tree.comparisonAttempts[0].usage.costUsd, null);
        assert.match(tree.comparisonAttempts[0].usage.reason, /did not include token usage/);
        assert.equal(r.report.usage.tokens.total, null, "unmeasured failed comparison consumption is not fabricated");
      } else {
        assert.equal(tree.comparisonResponses.length, 2);
        assert.ok(tree.comparisonResponses.every(response => JSON.parse(response).outcome === "WINNER"),
          "unsupported ranking claims stay recorded without becoming an authorized winner");
      }
    } finally { await r.dispose(); }
  });
}

for (const mode of ["artifact-tamper", "checks-tamper", "world-collision", "export-copy-failure", "final-save-failure"]) {
  test(`${mode} remains fatal and cannot leave public verified candidate exports`, async () => {
    const r = await run(mode);
    try {
      assert.equal(r.code, 1, r.text);
      assert.equal(r.report.status, "FAILED");
      assert.equal(r.report.champion, null);
      assert.deepEqual(r.report.verifiedCandidates, []);
      assert.equal(r.report.trees.length, 1);
      await assert.rejects(lstat(path.join(r.output, "verified")), { code: "ENOENT" });
      await assert.rejects(lstat(path.join(r.output, "champion")), { code: "ENOENT" });
      if (mode === "checks-tamper") assert.equal(r.report.coordinator.stopReason, "trusted_check_snapshot_changed");
      if (mode === "world-collision") assert.equal(await readFile(path.join(r.output, "trees", "T1", "world.json"), "utf8"),
        "existing unrelated world bytes\n", "publication cannot overwrite existing bytes");
      if (mode === "final-save-failure") {
        const receipt = JSON.parse(await readFile(path.join(r.folder, "final-save-intervention.json"), "utf8"));
        assert.equal(receipt.status, "VERIFIED_CANDIDATES");
        assert.equal(receipt.exportsPresent, true, "failure was injected after real copies, not before export");
        assert.deepEqual(receipt.revisionUids.sort(), ["T1/A1", "T1/B2", "T1/C1", "T1/D1"]);
        assert.match(r.report.error, /final report save failure/);
      }
    } finally { await r.dispose(); }
  });
}

test("rehashed unknown-ranking worlds cannot omit candidates or borrow stale request and selection authority", async t => {
  const r = await run("archived-invalid");
  try {
    assert.equal(r.code, 0, r.text);
    const api = await import(pathToFileURL(script).href);
    const tree = r.report.trees[0], captured = tree.worldReceipt;
    const source = JSON.parse(await readFile(captured.path, "utf8"));
    const attacks = [
      ["omitted verified candidate", world => { world.payload.tree.verifiedCandidates.pop(); }],
      ["changed verified artifact", world => { world.payload.tree.verifiedCandidates[0].sha256 = "0".repeat(64); }],
      ["foreign verified revision", world => { world.payload.tree.verifiedCandidates[0].revisionUid = "T1/A9"; }],
      ["stale comparison request", world => { world.payload.tree.comparisonAttempts[0].request.promptSha256 = "0".repeat(64); }],
      ["missing comparison witnesses", world => { world.payload.tree.comparisonAttempts = []; }],
      ["valid winner relabeled unknown", world => {
        const changed = world.payload.tree, input = changed.comparisonInput;
        changed.comparisonResponses = [JSON.stringify({ inputSha256: changed.selection.inputSha256,
          outcome: "WINNER", topCandidateIds: [input.candidates[0].candidateId], reason: "Controlled valid winner response.",
          assessments: input.candidates.map(candidate => ({ candidateId: candidate.candidateId,
            analysis: "The declaration is present; this test makes no actual quality claim.",
            evidence: [{ quote: "def has_close_elements(numbers, threshold):" }] })) })];
        changed.comparisonAttempts = [changed.comparisonAttempts[0]];
      }],
    ];
    const directory = path.join(r.folder, "rehash-attacks");
    await mkdir(directory, { recursive: true });
    for (const [label, mutate] of attacks) {
      await t.test(label, async () => {
        const changed = structuredClone(source);
        mutate(changed);
        changed.payloadSha256 = canonicalHash(changed.payload);
        const bytes = JSON.stringify(canonical(changed)) + "\n", file = path.join(directory, label.replaceAll(" ", "-") + ".json");
        await writeFile(file, bytes);
        const receipt = { ...captured, path: file, payloadSha256: changed.payloadSha256, sha256: sha256(bytes) };
        await assert.rejects(api.readTreeWorld(file, receipt), /tree world|verified|comparison|selection/i);
      });
    }
  } finally { await r.dispose(); }
});

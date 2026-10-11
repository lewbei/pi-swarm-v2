import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const script = process.env.PI_SWARM_CITATIONS_RUNTIME || path.join(root, "pi_swarm.mjs");
const evidenceRoot = process.env.PI_SWARM_CITATIONS_EVIDENCE_ROOT;
const sha256 = value => createHash("sha256").update(value).digest("hex");
const canonical = value => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const hashJson = value => sha256(JSON.stringify(canonical(value)));
const archive = JSON.parse(await readFile(path.join(root, "tests/fixtures/comparison-citations-responses.json"), "utf8"));
const emptySuffix = "\n\nThe previous call returned no assistant text. Inspect the existing files, complete the original request, and return a nonempty final response in the requested format.";

async function fingerprint(directory) {
  const hash = createHash("sha256");
  const visit = async current => {
    for (const name of (await readdir(current)).sort()) {
      const file = path.join(current, name), info = await lstat(file);
      hash.update(JSON.stringify([path.relative(directory, file), info.mode & 0o777,
        info.isDirectory() ? "dir" : "file", info.isFile() ? info.size : 0]) + "\n");
      if (info.isDirectory()) await visit(file);
      else if (info.isFile()) hash.update(await readFile(file));
      else throw new Error("Unsupported exported source");
    }
  };
  await visit(directory); return hash.digest("hex");
}

async function run(mode) {
  if (evidenceRoot) await mkdir(evidenceRoot, { recursive: true });
  const folder = await mkdtemp(path.join(evidenceRoot || os.tmpdir(), "pi-swarm-citations-" + mode + "-"));
  const output = path.join(folder, "run");
  const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock", SWARM_TEST_MODE: "comparison-b-wins",
    PI_SWARM_CITATIONS_CASE: mode, PI_SWARM_UNDECIDED_CASE: "archived-invalid",
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/comparison-citations-sdk.mjs"),
    SWARM_TEST_RECORD_PROMPTS: "1", SWARM_TEST_OUTPUT_DIR: output,
    PI_SWARM_CHECK: path.join(root, "tests/fixtures/check.json"), PI_SWARM_MAX_TREES: "3",
    PI_SWARM_MAX_EXPANSIONS: "3", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1", PI_SWARM_POLICY_IMPROVEMENT: "0" };
  delete env.PI_SWARM_MAX_ROUNDS;
  const child = spawn(process.execPath, [script, path.join(root, "tests/fixtures/workspace"), output, "Implement task.md."], { env });
  let text = "";
  child.stdout.on("data", chunk => text += chunk); child.stderr.on("data", chunk => text += chunk);
  const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
  await writeFile(path.join(folder, "cli.log"), text);
  await writeFile(path.join(folder, "process.json"), JSON.stringify({ script, mode, code }, null, 2) + "\n");
  const report = JSON.parse(await readFile(path.join(output, "run.json"), "utf8"));
  const calls = (await readFile(path.join(output, "sdk-calls.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  const events = (await readFile(path.join(output, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  return { code, report, calls, events, folder, output, text,
    dispose: () => evidenceRoot ? Promise.resolve() : rm(folder, { recursive: true, force: true }) };
}

function assertRequestReceipts(r) {
  const tree = r.report.trees[0], calls = r.calls.filter(call => call.role === "comparator");
  assert.equal(calls.length, tree.comparisonAttempts.length);
  for (const [index, call] of calls.entries()) {
    assert.equal(tree.comparisonAttempts[index].request.promptSha256, sha256(call.prompt));
    assert.equal(tree.comparisonAttempts[index].request.promptSubmitted, true);
    assert.deepEqual(call.tools, []);
    const sourcePrompt = call.prompt.endsWith(emptySuffix) ? call.prompt.slice(0, -emptySuffix.length) : call.prompt;
    const visible = JSON.parse(sourcePrompt.split("COMPARISON INPUT:\n").at(-1));
    assert.deepEqual(visible, { ...tree.comparisonInput,
      candidates: tree.comparisonInput.candidates.map(({ revisionUid, ...candidate }) => candidate) });
  }
  return calls;
}

function witnesses(action, payload) {
  const fields = ["scope", "promptSha256", "promptBytes", "cwd", "tools", "configuredProvider", "configuredModel", "configuredThinking"];
  return (action.request.targets || []).map(target => {
    const revisionUid = payload.treeId + "/" + target.branchId + target.nextRevisionIndex;
    const revision = payload.tree.branches.find(branch => branch.id === target.branchId).revisions.find(item => item.uid === revisionUid);
    const request = revision.workerAttempts[0].request;
    return { revisionUid, sha256: hashJson(Object.fromEntries(fields.map(key => [key, request[key]]))) };
  });
}

async function assertWorldReplay(report) {
  const api = await import(pathToFileURL(script).href), tree = report.trees[0];
  const world = await api.readTreeWorld(tree.worldReceipt.path, tree.worldReceipt);
  const context = { schemaVersion: 1, runId: world.payload.runId, treeId: tree.id,
    taskSha256: report.taskSha256, runtimeSha256: report.runtimeSha256, policySha256: tree.policySha256,
    baselineSha256: report.baselineSha256, checksSha256: report.check.sha256 };
  const replay = await api.openHistoricalReplay(tree.worldReceipt.path, tree.worldReceipt, context);
  assert.equal(replay.observe().status, "READY");
  for (const action of world.payload.tree.explorationActions) assert.equal(replay.step(action.request, witnesses(action, world.payload)).status, "OBSERVED_EXACT");
  const view = replay.observe(); assert.equal(view.status, "COMPLETED");
  const completion = view.completion;
  if (tree.champion) {
    assert.equal(completion.recordedChampion.revisionUid, tree.champion.revisionUid);
    assert.equal(completion.recordedChampion.sha256, tree.champion.sha256);
  } else {
    assert.equal(completion.recordedChampion, null);
    assert.deepEqual(completion.recordedVerifiedCandidates, tree.verifiedCandidates);
  }
}

async function assertUnknownPool(r) {
  assert.equal(r.code, 0, r.text);
  assert.equal(r.report.status, "VERIFIED_CANDIDATES");
  assert.equal(r.report.coordinator.stopReason, "verified_candidates_champion_undecided");
  assert.equal(r.report.trees.length, 1);
  const tree = r.report.trees[0];
  assert.equal(tree.status, "VERIFIED_CANDIDATES");
  assert.equal(tree.selection.kind, "UNKNOWN");
  assert.equal(r.report.champion, null); assert.equal(tree.champion, null);
  assert.deepEqual(tree.selection.topCandidateIds, []);
  assert.equal(r.report.verifiedCandidates.length, 4);
  for (const candidate of r.report.verifiedCandidates) {
    assert.equal(await fingerprint(candidate.workspace), candidate.sha256);
    const source = tree.branches.find(branch => branch.id === candidate.branchId).revisions.at(-1);
    assert.equal(source.checks.status, "PASS"); assert.equal(source.verdict.decision, "ACCEPT");
    assert.equal(candidate.revisionUid, source.uid);
    assert.equal(candidate.sha256, source.artifactSha256);
    assert.equal(await fingerprint(source.workspace), source.artifactSha256);
  }
  assertRequestReceipts(r); await assertWorldReplay(r.report);
}

test("candidate-scoped numbered source references support a bounded four-candidate tie through the public controller", async () => {
  const r = await run("valid-tie");
  try {
    const tree = r.report.trees[0];
    assert.equal(tree.comparisonInput.candidates.length, 4);
    assert.ok(tree.branches.every(branch => branch.status === "SOLVED"));
    assert.ok(tree.branches.every(branch => branch.revisions.at(-1).checks.status === "PASS"
      && branch.revisions.at(-1).verdict.decision === "ACCEPT"));
    assert.equal(tree.selection.kind, "TIE_REPRESENTATIVE", "source references must authorize only their bound source candidate");
    assert.equal(r.code, 0, r.text);
    assert.equal(tree.comparisonInput.schemaVersion, 2);
    assert.equal(tree.comparisonAttempts.length, 1);
    assert.equal(tree.comparisonResponses.length, 1);
    assert.deepEqual(tree.selection.topCandidateIds, tree.comparisonInput.candidates.map(item => item.candidateId));
    const call = r.calls.find(item => item.role === "comparator");
    assert.equal(tree.comparisonAttempts[0].request.promptSha256, sha256(call.prompt));
    assert.deepEqual(call.tools, []);
    for (const assessment of tree.comparisonResult.assessments) {
      const candidate = tree.comparisonInput.candidates.find(item => item.candidateId === assessment.candidateId);
      const ref = assessment.evidence[0].sourceRef, line = Number(ref.split(":L")[1]);
      assert.equal(ref.split(":")[0], candidate.candidateId);
      assert.ok(call.prompt.includes(ref + " | " + candidate.snapshot.split("\n")[line - 1]));
      assert.ok(candidate.snapshot.split("\n")[line - 1].startsWith("def "));
    }
    const start = r.events.findIndex(event => event.type === "tree_comparison_started");
    assert.ok(r.events.filter(event => event.type === "branch_end").length === 4);
    assert.ok(r.events.map((event, index) => event.type === "branch_end" ? index : -1).filter(index => index >= 0).every(index => index < start));
    assertRequestReceipts(r); await assertWorldReplay(r.report);
  } finally { await r.dispose(); }
});

test("source-scoped efficiency evidence can select the actual sorted-copy B2 source without treating reasoning as measurements", async () => {
  const r = await run("b-wins");
  try {
    assert.equal(r.code, 0, r.text);
    const tree = r.report.trees[0];
    assert.equal(tree.selection.kind, "WINNER"); assert.equal(r.report.champion.revisionUid, "T1/B2");
    const assessment = tree.comparisonResult.assessments.find(item => item.candidateId === tree.selection.selectedCandidateId);
    const candidate = tree.comparisonInput.candidates.find(item => item.candidateId === assessment.candidateId);
    assert.ok(assessment.evidence.some(({ sourceRef }) => candidate.snapshot.split("\n")[Number(sourceRef.split(":L")[1]) - 1].includes("sorted(numbers)")));
    assert.match(tree.selection.reason, /Source reasoning only/);
    assert.equal(tree.selection.assessmentAuthority, "model interpretation");
    assert.equal(await fingerprint(r.report.champion.workspace), r.report.champion.sha256);
    assertRequestReceipts(r); await assertWorldReplay(r.report);
  } finally { await r.dispose(); }
});

test("both actual failed replies remain byte-preserved permanent fixtures with source report provenance",
  { skip: process.env.PI_SWARM_VERIFICATION_PROFILE === "current_engineering"
    ? "replayed only in the historical_reproduction profile" : false }, async () => {
  const bytes = await readFile(path.join(root, archive.provenance.reportPath));
  assert.equal(sha256(bytes), archive.provenance.reportSha256);
  const original = JSON.parse(bytes);
  assert.equal(original.runtimeSha256, archive.provenance.runtimeSha256);
  assert.deepEqual(original.trees[0].comparisonResponses, archive.responses.map(item => item.raw));
  assert.deepEqual(archive.responses.map(item => sha256(item.raw)), archive.responses.map(item => item.sha256));
  assert.deepEqual(archive.responses.map(item => item.sha256), [
    "4a4511740c7ed29ee750bbc2fd95aa8358e7797fd9cfcafb552389e92d51a3bb",
    "1fb452af75c0954eaa6035505de2d420428e341e78ac0aadc9e26ef55b3e17f8",
  ]);
  const first = JSON.parse(archive.responses[0].raw.slice(archive.responses[0].raw.indexOf("{"), archive.responses[0].raw.lastIndexOf("}") + 1));
  const candidate2 = original.trees[0].comparisonInput.candidates.find(item => item.candidateId === "candidate-2");
  const badIndentation = first.assessments.find(item => item.candidateId === "candidate-2").evidence[0].quote;
  assert.ok(badIndentation.includes("\nfor i in range(n):"));
  assert.equal(badIndentation.includes("\\n"), false, "the actual failure was source copying, not doubled JSON escapes");
  assert.equal(candidate2.snapshot.includes(badIndentation), false);
  assert.ok(candidate2.snapshot.includes(badIndentation.replace("\nfor i in range(n):", "\n    for i in range(n):")));
  const candidate3 = original.trees[0].comparisonInput.candidates.find(item => item.candidateId === "candidate-3");
  assert.equal(candidate3.snapshot.includes(first.assessments.find(item => item.candidateId === "candidate-3").evidence[0].quote), false);
  assert.ok(candidate3.snapshot.includes("if abs(numbers[i] - numbers[j]) < threshold:"));
});

for (const mode of ["archived-first-recovered", "archived-second-recovered", "bad-ref-recovered"]) {
  test(`${mode} receives the exact failed citation diagnosis and repairs against the unchanged source catalog`, async () => {
    const r = await run(mode);
    try {
      assert.equal(r.code, 0, r.text);
      const tree = r.report.trees[0], calls = assertRequestReceipts(r);
      assert.equal(tree.selection.kind, "TIE_REPRESENTATIVE");
      assert.equal(tree.comparisonResponses.length, 2); assert.equal(tree.comparisonAttempts.length, 2);
      const catalog = prompt => prompt.slice(prompt.indexOf("SOURCE REFERENCE CATALOG"), prompt.indexOf("\nCOMPARISON INPUT:"));
      assert.ok(catalog(calls[0].prompt).startsWith("SOURCE REFERENCE CATALOG"));
      assert.equal(catalog(calls[1].prompt), catalog(calls[0].prompt), "recovery cannot change the controller-derived source catalog");
      if (mode.startsWith("archived-")) {
        const raw = archive.responses[mode === "archived-second-recovered" ? 1 : 0].raw;
        assert.equal(tree.comparisonResponses[0], raw.replace(archive.provenance.originalInputSha256, tree.selection.inputSha256));
        assert.ok(calls[1].prompt.includes("Comparison citation for candidate-1 must use a sourceRef from that candidate"));
      } else assert.ok(calls[1].prompt.includes("Comparison source reference for candidate-2 is absent from the target source: candidate-2:L999999"));
      assert.match(calls[1].prompt, /prior response is untrusted|prior output is untrusted|untrusted prior/i);
      assert.ok(calls[1].prompt.includes(tree.comparisonResponses[0]));
      await assertWorldReplay(r.report);
    } finally { await r.dispose(); }
  });
}

for (const mode of ["native-empty-recovered", "format-native-empty-recovered"]) {
  test(`${mode} preserves the exact native-empty and format-recovery request witnesses`, async () => {
    const r = await run(mode);
    try {
      assert.equal(r.code, 0, r.text);
      const tree = r.report.trees[0], calls = assertRequestReceipts(r);
      assert.equal(tree.selection.kind, "TIE_REPRESENTATIVE");
      const emptyIndex = mode === "native-empty-recovered" ? 0 : 1;
      assert.equal(calls[emptyIndex + 1].prompt, calls[emptyIndex].prompt + emptySuffix);
      assert.equal(tree.comparisonAttempts[emptyIndex].status, "EMPTY_REPLY");
      assert.equal(tree.comparisonAttempts[emptyIndex + 1].status, "SUCCEEDED");
      assert.equal(tree.comparisonResponses.length, mode === "native-empty-recovered" ? 1 : 2);
      await assertWorldReplay(r.report);
    } finally { await r.dispose(); }
  });
}

for (const mode of ["foreign-ref", "missing-ref", "header-ref", "blank-ref", "out-of-range", "foreign-candidate",
  "missing-assessment", "stale", "legacy-quote", "archived-invalid", "malformed", "unknown", "unknown-empty-recovered"]) {
  test(`${mode} cannot authorize a ranking and preserves the independently verified pool`, async () => {
    const r = await run(mode);
    try {
      await assertUnknownPool(r);
      const tree = r.report.trees[0];
      const oneResponse = ["unknown", "unknown-empty-recovered"].includes(mode);
      assert.equal(tree.comparisonResponses.length, oneResponse ? 1 : 2);
      assert.equal(tree.comparisonAttempts.length, mode === "unknown" ? 1 : 2);
      if (mode === "archived-invalid") for (let index = 0; index < 2; index++) assert.equal(tree.comparisonResponses[index],
        archive.responses[index].raw.replace(archive.provenance.originalInputSha256, tree.selection.inputSha256));
      if (mode === "legacy-quote") assert.match(tree.selection.reason, /must use a sourceRef/);
    } finally { await r.dispose(); }
  });
}

for (const mode of ["artifact-tamper", "checks-tamper"]) {
  test(`${mode} remains fatal despite a valid source-reference verdict`, async () => {
    const r = await run(mode);
    try {
      assert.equal(r.code, 1, r.text); assert.equal(r.report.status, "FAILED");
      assert.equal(r.report.champion, null); assert.deepEqual(r.report.verifiedCandidates, []);
      await assert.rejects(lstat(path.join(r.output, "champion")), { code: "ENOENT" });
      await assert.rejects(lstat(path.join(r.output, "verified")), { code: "ENOENT" });
      if (mode === "checks-tamper") assert.equal(r.report.coordinator.stopReason, "trusted_check_snapshot_changed");
    } finally { await r.dispose(); }
  });
}

test("original v1 quote requests and actual failed reply receipts still authorize their historical verified-pool replay",
  { skip: process.env.PI_SWARM_VERIFICATION_PROFILE === "current_engineering"
    ? "replayed only in the historical_reproduction profile" : false }, async () => {
  const old = JSON.parse(await readFile(path.join(root, archive.provenance.reportPath), "utf8"));
  assert.equal(old.trees[0].comparisonInput.schemaVersion, 1);
  await assertWorldReplay(old);
});

test("resealed v2 worlds cannot borrow a foreign source reference or forged repaired request witness", async t => {
  const r = await run("bad-ref-recovered");
  try {
    assert.equal(r.code, 0, r.text);
    const api = await import(pathToFileURL(script).href), tree = r.report.trees[0], captured = tree.worldReceipt;
    const original = JSON.parse(await readFile(captured.path, "utf8"));
    const attacks = [
      ["first request was never submitted", payload => { payload.tree.comparisonAttempts[0].request.promptSubmitted = false; }],
      ["first request prompt was replaced", payload => { payload.tree.comparisonAttempts[0].request.promptSha256 = "0".repeat(64); }],
      ["first request never finished", payload => { payload.tree.comparisonAttempts[0].finishedAt = null; }],
      ["excess comparison attempts", payload => {
        payload.tree.comparisonAttempts.unshift(structuredClone(payload.tree.comparisonAttempts[0]));
      }],
      ["valid first response magically required repair", payload => {
        payload.tree.comparisonResponses[0] = JSON.stringify(payload.tree.comparisonResult);
      }],
      ["foreign scoped ref", payload => {
        const changed = payload.tree;
        changed.comparisonResult.assessments[0].evidence[0].sourceRef = changed.comparisonResult.assessments[1].evidence[0].sourceRef;
        changed.comparisonResponses[1] = JSON.stringify(changed.comparisonResult);
      }],
      ["forged repair prompt", payload => { payload.tree.comparisonAttempts.at(-1).request.promptSha256 = "0".repeat(64); }],
    ];
    for (const [label, mutate] of attacks) await t.test(label, async () => {
      const changed = structuredClone(original); mutate(changed.payload);
      changed.payloadSha256 = hashJson(changed.payload);
      const bytes = JSON.stringify(canonical(changed)) + "\n", file = path.join(r.folder, label.replaceAll(" ", "-") + ".json");
      await writeFile(file, bytes);
      const receipt = { ...captured, path: file, payloadSha256: changed.payloadSha256, sha256: sha256(bytes) };
      await assert.rejects(api.readTreeWorld(file, receipt), /tree world|comparison|source reference|selection/i);
    });
  } finally { await r.dispose(); }
});

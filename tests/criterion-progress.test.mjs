import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixture = path.join(root, "tests/fixtures/criterion-progress");
const sha256 = value => createHash("sha256").update(value).digest("hex");
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  return JSON.stringify(value);
}

async function run(mode = "progress", options = {}) {
  const persisted = process.env.PI_SWARM_CRITERION_EVIDENCE_ROOT;
  const folder = persisted ? path.resolve(persisted, ...(options.label ? [options.label] : []))
    : await mkdtemp(path.join(os.tmpdir(), "pi-swarm-criterion-test-"));
  await mkdir(folder, { recursive: true });
  const out = path.join(folder, "run");
  const config = JSON.parse(await readFile(path.join(fixture, "check.json"), "utf8"));
  let configPath = path.join(fixture, "check.json");
  if (options.mutateCheck) {
    options.mutateCheck(config);
    const checks = path.join(folder, "trusted-inputs");
    await cp(path.join(fixture, "checks"), path.join(checks, "checks"), { recursive: true });
    configPath = path.join(checks, "check.json");
    await writeFile(configPath, JSON.stringify(config));
  }
  const env = { ...process.env, PI_PROVIDER: "mock", PI_MODEL: "mock",
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/criterion-progress-sdk.mjs"),
    PI_SWARM_MAX_TREES: "1", PI_SWARM_MAX_EXPANSIONS: "3", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1",
    PI_SWARM_CHECK: configPath, PI_SWARM_POLICY_IMPROVEMENT: "0", SWARM_TEST_CRITERION_CASE: mode,
    ...options.env };
  delete env.PI_SWARM_MAX_ROUNDS;
  delete env.PI_SWARM_POLICY_EVAL_TASKS;
  delete env.SWARM_TEST_OUTPUT_DIR;
  const task = await readFile(path.join(fixture, "workspace/task.md"), "utf8");
  const child = spawn(process.execPath, [path.join(root, "pi_swarm.mjs"), path.join(fixture, "workspace"), out, task], { env });
  let output = "";
  child.stdout.on("data", chunk => output += chunk);
  child.stderr.on("data", chunk => output += chunk);
  const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
  if (persisted) await writeFile(path.join(folder, "cli.log"), output);
  const report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8"));
  return { out, report, code, output, cleanup: () => persisted ? Promise.resolve() : rm(folder, { recursive: true, force: true }) };
}

test("measured criterion repair permits A3 despite the unchanged overall FAIL and REJECT state", async () => {
  const r = await run();
  try {
    assert.equal(r.code, 0, r.output);
    const tree = r.report.trees[0], a = tree.branches.find(branch => branch.id === "A");
    assert.equal(a.status, "SOLVED", "A2 repairs one executable criterion; unchanged overall FAIL + REJECT must not stop the branch before A3");
    assert.deepEqual(a.revisions.map(revision => revision.id), ["A1", "A2", "A3"]);
    assert.equal(r.report.champion.branchId, "A");
    assert.equal(r.report.champion.revisionId, "A3");
    assert.deepEqual(a.revisions.map(revision => [revision.checks.status, revision.verdict.decision]),
      [["FAIL", "REJECT"], ["FAIL", "REJECT"], ["PASS", "ACCEPT"]]);
    const criterionStates = a.revisions.map(revision => Object.fromEntries(revision.checks.criteria.map(criterion => [criterion.id, criterion.status])));
    assert.deepEqual(criterionStates, [{ increment: "FAIL", double: "FAIL" }, { increment: "PASS", double: "FAIL" },
      { increment: "PASS", double: "PASS" }]);
    assert.match(r.report.check.criteriaManifestSha256, /^[a-f0-9]{64}$/);
    const catalog = JSON.parse(await readFile(path.join(fixture, "check.json"), "utf8")).criteria;
    assert.deepEqual(r.report.check.criteria, catalog);
    assert.equal(r.report.check.criteriaManifestSha256, sha256(canonical(catalog)));
    for (const revision of tree.branches.flatMap(branch => branch.revisions)) {
      assert.equal(revision.checks.criteriaManifestSha256, r.report.check.criteriaManifestSha256);
      for (const criterion of revision.checks.criteria) {
        assert.equal(criterion.artifactSha256, revision.artifactSha256);
        assert.equal(criterion.checksSha256, r.report.check.sha256);
        assert.equal(criterion.sourceArtifactSha256, revision.artifactSha256);
        assert.deepEqual(criterion.identity, { treeId: tree.id, branchId: revision.branchId, revisionId: revision.id });
        assert.equal(criterion.exitCode, criterion.status === "PASS" ? 0 : 1);
        assert.ok(Number.isSafeInteger(criterion.durationMs) && criterion.durationMs >= 0);
      }
    }
    const final = a.revisions.at(-1);
    assert.equal(final.workerStatus, "SUCCEEDED");
    assert.equal(final.verifierStatus, "SUCCEEDED");
    assert.equal(final.verifierRecord.identity.revisionId, "A3");
    assert.equal(final.verdict.artifactSha256, final.artifactSha256);
    const calls = (await readFile(path.join(r.out, "sdk-calls.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    assert.equal(calls.filter(call => call.role !== "comparator").length, 13,
      "one planner and six separately checked/reviewed worker revisions remain unchanged");
    const comparatorCalls = calls.filter(call => call.role === "comparator");
    assert.equal(comparatorCalls.length, 1);
    assert.equal(calls.length, 14, "the additional read-only comparison is accounted for separately");
    assert.deepEqual(comparatorCalls[0].tools, []);
    assert.equal(tree.comparisonAttempts.length, 1);
    assert.equal(tree.comparisonAttempts[0].usage.tokens.total, 15);
    assert.equal(r.report.usage.tokens.total, 14 * 15, "usage includes all unchanged phases and the comparator");
    assert.deepEqual(["planner", "worker", "verifier"].map(role => calls.filter(call => call.role === role).length), [1, 6, 6]);
    for (const attempt of [...tree.plannerAttempts, ...tree.plannerRepairAttempts, ...tree.comparisonAttempts,
      ...tree.branches.flatMap(branch => branch.revisions.flatMap(revision => [...revision.workerAttempts, ...revision.verifierAttempts]))]) {
      assert.ok(calls.some(call => call.cwd === attempt.request.cwd && sha256(call.prompt) === attempt.request.promptSha256));
    }
    const events = (await readFile(path.join(r.out, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const selected = events.findIndex(event => event.type === "tree_champion_selected");
    const endings = events.map((event, index) => ({ event, index })).filter(item => item.event.type === "branch_end");
    assert.equal(endings.length, 4);
    assert.ok(endings.every(item => item.index < selected), "criterion progress preserves the all-terminal selection gate");
  } finally { await r.cleanup(); }
});

test("fake printed criterion progress and changed comments cannot prevent measured stagnation", async () => {
  const r = await run("no-progress", { label: "no-progress" });
  try {
    assert.equal(r.code, 0, r.output);
    const a = r.report.trees[0].branches[0];
    assert.equal(a.status, "STAGNATED");
    assert.equal(a.revisions.length, 2);
    assert.notEqual(a.revisions[0].artifactSha256, a.revisions[1].artifactSha256, "changed comments produce different files, not different measured progress");
    for (const revision of a.revisions) {
      assert.equal(revision.checks.status, "FAIL");
      assert.ok(revision.checks.criteria.every(item => item.status === "FAIL" && item.exitCode === 1));
      assert.ok(revision.checks.criteria.every(item => item.stdout.includes("PASS all criteria")), "printed claims are preserved only as diagnostics");
    }
    assert.equal(r.report.champion.branchId, "B");
  } finally { await r.cleanup(); }
});

test("an ABAB criterion-state cycle stagnates before the five-revision ceiling", async () => {
  const r = await run("cycle", { label: "cycle", env: { PI_SWARM_MAX_EXPANSIONS: "5" } });
  try {
    assert.equal(r.code, 0, r.output);
    const a = r.report.trees[0].branches[0];
    assert.equal(a.status, "STAGNATED");
    assert.equal(a.revisions.length, 4);
    assert.equal(a.reason, "repeated_controller_observed_problem_state");
    assert.deepEqual(a.revisions.map(revision => Object.fromEntries(revision.checks.criteria.map(item => [item.id, item.status]))),
      [{ increment: "FAIL", double: "PASS" }, { increment: "PASS", double: "FAIL" },
        { increment: "FAIL", double: "PASS" }, { increment: "PASS", double: "FAIL" }]);
    assert.ok(a.revisions.every(revision => revision.checks.status === "FAIL" && revision.verdict.decision === "REJECT"));
  } finally { await r.cleanup(); }
});

test("a passing ordinary suite cannot authorize a revision with a failed executable criterion", async () => {
  const r = await run("suite-pass-criterion-fail", { label: "suite-pass-criterion-fail", mutateCheck: check => {
    check.command = ["python", "-c", "print('PASS full suite')"];
  } });
  try {
    assert.equal(r.code, 1, r.output);
    assert.equal(r.report.status, "NO_VERIFIED_CHAMPION");
    assert.equal(r.report.champion, null);
    assert.ok(r.report.trees[0].branches.every(branch => branch.status === "STAGNATED"));
    for (const revision of r.report.trees[0].branches.flatMap(branch => branch.revisions)) {
      assert.equal(revision.checks.suiteEvidence.status, "PASS");
      assert.equal(revision.checks.suiteEvidence.exitCode, 0);
      assert.equal(revision.checks.status, "FAIL");
      assert.equal(revision.checks.exitCode, 1);
      assert.equal(revision.checks.exitCodeSource, "increment", "composite failure records the actual failing criterion's exit source");
      assert.ok(revision.checks.criteria.every(criterion => criterion.status === "FAIL" && criterion.exitCode === 1));
      assert.equal(revision.verdict.decision, "REJECT");
      assert.equal(revision.status, "REJECTED");
    }
    assert.deepEqual(r.report.verifiedMemory, [], "failed criterion evidence cannot become a verified solution claim");
  } finally { await r.cleanup(); }
});

test("an unexecutable criterion remains UNKNOWN and ends the branch FAILED", async () => {
  const r = await run("progress", { label: "unknown-criterion", mutateCheck: check => {
    check.criteria[1].command = ["criterion-executable-does-not-exist"];
  } });
  try {
    assert.equal(r.code, 1, r.output);
    assert.equal(r.report.champion, null);
    assert.ok(r.report.trees[0].branches.every(branch => branch.status === "FAILED" && branch.revisions.length === 1));
    for (const revision of r.report.trees[0].branches.flatMap(branch => branch.revisions)) {
      const criterion = revision.checks.criteria.find(item => item.id === "double");
      assert.equal(criterion.status, "UNKNOWN");
      assert.equal(criterion.exitCode, null);
      assert.match(criterion.error, /complete|attach|container|executable|exec/i);
      assert.equal(revision.checks.status, "UNKNOWN");
      assert.equal(revision.checks.exitCode, null);
      assert.equal(revision.status, "REJECTED");
    }
    assert.deepEqual(r.report.verifiedMemory, []);
  } finally { await r.cleanup(); }
});

for (const [label, mutateCheck] of [
  ["duplicate stable IDs", check => { check.criteria[1].id = check.criteria[0].id; }],
  ["invalid executable argv", check => { check.criteria[1].command = []; }],
]) {
  test("criterion configuration rejects " + label + " before SDK calls", async () => {
    const r = await run("progress", { label: label.replaceAll(" ", "-"), mutateCheck });
    try {
      assert.equal(r.code, 1, r.output);
      assert.equal(r.report.status, "FAILED");
      assert.equal(r.report.trees.length, 0);
      assert.equal(r.report.champion, null);
      assert.match(r.report.error, /criterion|criteria/i);
      await assert.rejects(readFile(path.join(r.out, "sdk-calls.jsonl")), error => error.code === "ENOENT");
    } finally { await r.cleanup(); }
  });
}

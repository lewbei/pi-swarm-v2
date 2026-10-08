import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { test } from "node:test";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixture = path.join(root, "tests/fixtures");
const script = path.join(root, "pi_swarm.mjs");

async function run(mode, { check = true, trees = "1", expansions = "3", task = "Implement task.md.", extraEnv = {} } = {}) {
  const persisted = process.env.PI_SWARM_WORLD_EVIDENCE_ROOT;
  const outRoot = persisted ? path.resolve(persisted) : await mkdtemp(path.join(os.tmpdir(), "pi-swarm-world-test-"));
  if (persisted) await mkdir(outRoot, { recursive: true });
  const out = path.join(outRoot, "run");
  const env = { ...process.env,
    PATH: path.join(root, "tests/mocks") + path.delimiter + process.env.PATH,
    PI_PROVIDER: "mock", PI_MODEL: "mock", SWARM_TEST_MODE: mode,
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/pi-sdk.mjs"),
    PI_SWARM_MAX_TREES: trees, PI_SWARM_MAX_EXPANSIONS: expansions,
    PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1", SWARM_TEST_OUTPUT_DIR: out,
    SWARM_TEST_RECORD_PROMPTS: "1", ...extraEnv };
  delete env.PI_SWARM_MAX_ROUNDS;
  if (check) env.PI_SWARM_CHECK = path.join(fixture, "check.json");
  else delete env.PI_SWARM_CHECK;
  const child = spawn(process.execPath, [script, path.join(fixture, "workspace"), out, task], { env });
  let output = "";
  child.stdout.on("data", chunk => output += chunk);
  child.stderr.on("data", chunk => output += chunk);
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  let report;
  try { report = JSON.parse(await readFile(path.join(out, "run.json"), "utf8")); }
  catch (error) { throw new Error(`No valid run report. Exit ${code}. ${output}. ${error.message}`); }
  return { code, outRoot, out, report, output,
    cleanup: () => persisted ? Promise.resolve() : rm(outRoot, { recursive: true, force: true }) };
}

const sha256 = value => createHash("sha256").update(value).digest("hex");

// Independent contract encoding, without importing the runtime's hash helpers.
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  return JSON.stringify(value);
}

function attemptsOf(tree) {
  return [...tree.plannerAttempts, ...tree.plannerRepairAttempts,
    ...(tree.comparisonAttempts || []),
    ...tree.branches.flatMap(branch => branch.revisions.flatMap(revision => [
      ...revision.workerAttempts, ...revision.verifierAttempts,
    ]))];
}

async function capturedCalls(out) {
  return (await readFile(path.join(out, "sdk-calls.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
}

async function assertRequestReceipts(r, { thinking = null } = {}) {
  const calls = await capturedCalls(r.out);
  const attempts = r.report.trees.flatMap(attemptsOf);
  assert.equal(attempts.length, calls.length, "one receipt for every actual fixture SDK attempt");
  const unmatched = [...calls];
  for (const attempt of attempts) {
    assert.ok(attempt.request, `missing exact input receipt for ${attempt.label}`);
    const index = unmatched.findIndex(call => sha256(call.prompt) === attempt.request.promptSha256
      && call.cwd === attempt.request.cwd);
    assert.notEqual(index, -1, `${attempt.label} matches an independently captured session.prompt input`);
    const [call] = unmatched.splice(index, 1);
    assert.equal(attempt.request.promptBytes, Buffer.byteLength(call.prompt, "utf8"));
    assert.deepEqual(attempt.request.tools, call.tools);
    assert.equal(attempt.request.scope, "session.prompt input");
    assert.equal(attempt.request.providerMessages, "not captured");
    assert.equal(attempt.request.configuredProvider, "mock");
    assert.equal(attempt.request.configuredModel, "mock");
    assert.equal(attempt.request.configuredThinking, thinking);
    assert.equal(attempt.request.promptSubmitted, true);
    assert.equal(Object.hasOwn(attempt.request, "prompt"), false, "receipt adds no raw prompt text");
  }
}

let publicWorldPromise;
function publicWorld() {
  publicWorldPromise ||= (async () => {
    const r = await run("mixed", { check: false, expansions: "1" });
    try { return JSON.parse(await readFile(path.join(r.out, "trees", "T1", "world.json"), "utf8")); }
    finally { await r.cleanup(); }
  })();
  return publicWorldPromise.then(world => structuredClone(world));
}

async function withPublicFile(check) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-world-public-"));
  try {
    const api = await import(pathToFileURL(script));
    await check({ directory, file: path.join(directory, "world.json"), world: await publicWorld(), ...api });
  } finally { await rm(directory, { recursive: true, force: true }); }
}

test("completed mixed tree publishes its final evidence as a separate world", async () => {
  const r = await run("mixed");
  try {
    assert.equal(r.code, 0, r.output);
    const tree = r.report.trees[0];
    assert.deepEqual(tree.branches.map(branch => branch.status), ["SOLVED", "SOLVED", "STAGNATED", "FAILED"]);
    const world = JSON.parse(await readFile(path.join(r.out, "trees", "T1", "world.json"), "utf8"));
    assert.equal(world.schemaVersion, 1);
    assert.equal(world.payload.runId, r.report.runId);
    assert.equal(world.payload.treeId, "T1");
    assert.equal(world.payload.taskSha256, r.report.taskSha256);
    assert.equal(world.payload.baselineSha256, r.report.baselineSha256);
    assert.equal(world.payload.check.sha256, r.report.check.sha256);
    assert.deepEqual(world.payload.tree.branches, tree.branches);
    assert.deepEqual(world.payload.tree.evidenceBoard, tree.evidenceBoard);
    assert.deepEqual(world.payload.tree.champion, tree.champion);
    assert.equal(tree.worldReceipt.payloadSha256, world.payloadSha256);
    const events = (await readFile(path.join(r.out, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    const worldIndex = events.findIndex(event => event.type === "tree_world_recorded" && event.treeId === "T1");
    const boardIndex = events.findIndex(event => event.type === "evidence_board_finalized" && event.treeId === "T1");
    assert.ok(worldIndex > boardIndex, "world publication follows completed-tree finalization");
    assert.equal(events.filter(event => event.type === "branch_end").length, 4);
    assert.equal(events[worldIndex].sha256, tree.worldReceipt.sha256);
    assert.equal(events[worldIndex].path, tree.worldReceipt.path);
    assert.equal(r.report.trees.length, 1, "world publication introduces no replan after a champion");
  } finally { await r.cleanup(); }
});

test("world policies and hashes stay fixed across trees while memory and usage stay tree-local", async () => {
  const r = await run("replan", { trees: "2", expansions: "2" });
  try {
    assert.equal(r.code, 0, r.output);
    assert.equal(r.report.trees.length, 2);
    const policy = r.report.explorationPolicy;
    assert.equal(policy.schemaVersion, 1);
    assert.equal(policy.id, "fixed-four-branch-v1");
    assert.equal(policy.revision, 0);
    const { sha256: policyHash, ...policyIdentity } = policy;
    assert.equal(policyHash, sha256(canonical(policyIdentity)));
    assert.equal(policy.definition.branchCount, 4);
    assert.equal(policy.definition.concurrentBranches, 4);
    assert.equal(policy.definition.maxTrees, 2);
    assert.equal(policy.definition.maxExpansions, 2);
    assert.equal(policy.definition.maxStagnantExpansions, 1);
    assert.equal(policy.definition.progressHistoryStates, 8);
    assert.equal(policy.definition.selection,
      "compare terminal PASS + ACCEPT candidates on task fit, robustness, efficiency and clarity; allow ties; preserve verified candidates when comparison is undecided");
    assert.match(policy.definition.finalization, /all four branches/);
    assert.match(policy.definition.limitsApplied, /after.*evaluation/);
    assert.ok(policy.definition.stopping.includes("trusted-check snapshot change"));
    assert.equal(r.report.runtimeSha256, sha256(await readFile(script)));
    for (const tree of r.report.trees) {
      const bytes = await readFile(path.join(r.out, "trees", tree.id, "world.json"));
      const world = JSON.parse(bytes);
      assert.equal(world.payloadSha256, sha256(canonical(world.payload)));
      assert.equal(tree.worldReceipt.sha256, sha256(bytes));
      assert.deepEqual(world.payload.policy, policy);
      assert.equal(tree.policySha256, policyHash);
      assert.equal(world.payload.runtimeSha256, r.report.runtimeSha256);
      assert.equal(world.payload.taskSha256, sha256("Implement task.md."));
      assert.deepEqual(world.payload.memory.records, r.report.memoryRecords.filter(record => record.provenance.treeId === tree.id));
      assert.deepEqual(world.payload.memory.forgets, r.report.memoryForgets.filter(action => action.treeId === tree.id));
      assert.deepEqual(world.payload.memory.diagnostics, r.report.diagnosticMemory.filter(entry => entry.treeId === tree.id));
      assert.deepEqual(world.payload.memory.verified, r.report.verifiedMemory.filter(entry => entry.treeId === tree.id));
      assert.equal(world.payload.usage.successfulAttempts,
        attemptsOf(tree).filter(attempt => attempt.status === "SUCCEEDED").length);
      assert.equal(world.payload.usage.tokens.total, null);
      assert.ok(world.payload.usage.tokens.reason);
      assert.equal(world.payload.usage.costUsd, null);
      assert.ok(world.payload.usage.costReason);
      assert.ok(world.payload.limitations.some(value => value.includes("not replay")));
    }
    assert.equal(r.report.trees[0].champion, null);
    assert.equal(r.report.trees[1].champion.branchId, "A");
    await assertRequestReceipts(r);
  } finally { await r.cleanup(); }
});

test("format-repair attempts retain their actual planner and verifier inputs and thinking context", async () => {
  const r = await run("review-malformed-recovered", { check: false, expansions: "1", extraEnv: {
    SWARM_TEST_PLANNER_REPAIR_TREE: "T1", PI_THINKING: "low",
  } });
  try {
    assert.equal(r.report.status, "STATIC_REVIEW_ONLY", r.output);
    assert.equal(r.report.trees[0].plannerRepairAttempts.length, 1);
    const calls = await capturedCalls(r.out);
    assert.equal(calls.filter(call => call.role === "planner").length, 2);
    assert.ok(calls.some(call => call.prompt.includes("Repair the planner response format")));
    assert.ok(calls.some(call => call.prompt.includes("Your prior response had invalid format")));
    await assertRequestReceipts(r, { thinking: "low" });
  } finally { await r.cleanup(); }
});

test("SDK setup failures record intended input without falsely claiming prompt submission", async () => {
  const r = await run("mixed", { check: false, expansions: "1", extraEnv: {
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/tree-world-collision-sdk.mjs"),
    PI_SWARM_WORLD_TEST_CONTROL: "setup-failure",
  } });
  try {
    assert.equal(r.report.champion, null);
    const calls = await capturedCalls(r.out);
    assert.equal(calls.filter(call => call.role === "worker").length, 0);
    for (const branch of r.report.trees[0].branches) {
      assert.equal(branch.status, "FAILED");
      const attempt = branch.revisions[0].workerAttempts[0];
      assert.equal(attempt.status, "FAILED");
      assert.equal(attempt.request.promptSubmitted, false);
      assert.match(attempt.request.promptSha256, /^[a-f0-9]{64}$/);
      assert.ok(attempt.request.promptBytes > 0);
      assert.deepEqual(attempt.request.tools, ["read", "write", "edit", "memory_recall", "memory_forget", "memory_remember"]);
    }
  } finally { await r.cleanup(); }
});

test("public publisher snapshots once, rejects overwrites, and records complete read-only bytes", async () => {
  await withPublicFile(async ({ file, directory, world, writeTreeWorldOnce, readTreeWorld }) => {
    const expected = structuredClone(world);
    const publication = writeTreeWorldOnce(file, world);
    world.payload.task = "caller mutation after publication starts";
    const receipt = await publication;
    const bytes = await readFile(file);
    assert.equal(bytes.toString(), canonical(expected) + "\n");
    assert.equal(receipt.sha256, sha256(bytes));
    assert.equal((await stat(file)).mode & 0o777, 0o400);
    assert.deepEqual(await readTreeWorld(file, receipt), expected);
    await assert.rejects(writeTreeWorldOnce(file, expected), { code: "EEXIST" });
    assert.deepEqual(await readFile(file), bytes);
    assert.deepEqual(await readdir(directory), ["world.json"], "no temporary files after success or refusal");
  });
});

test("concurrent public publications have exactly one winner and preserve its complete snapshot", async () => {
  await withPublicFile(async ({ file, directory, world, writeTreeWorldOnce, readTreeWorld }) => {
    const second = structuredClone(world);
    second.payload.limitations.push("A competing complete snapshot.");
    second.payloadSha256 = sha256(canonical(second.payload));
    const results = await Promise.allSettled([writeTreeWorldOnce(file, world), writeTreeWorldOnce(file, second)]);
    assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(results.filter(result => result.status === "rejected" && result.reason.code === "EEXIST").length, 1);
    const winner = results.find(result => result.status === "fulfilled").value;
    const observed = await readTreeWorld(file, winner);
    assert.ok(observed.payloadSha256 === world.payloadSha256 || observed.payloadSha256 === second.payloadSha256);
    assert.deepEqual(await readdir(directory), ["world.json"]);
  });
});

test("public publisher rejects invalid payload, policy, active tree, and failed destination", async () => {
  await withPublicFile(async ({ file, directory, world, writeTreeWorldOnce }) => {
    const invalidPayload = structuredClone(world);
    invalidPayload.payload.limitations.push("changed without a new digest");
    await assert.rejects(writeTreeWorldOnce(file, invalidPayload), /payload hash/);
    const invalidPolicy = structuredClone(world);
    invalidPolicy.payload.policy.definition.maxTrees++;
    invalidPolicy.payloadSha256 = sha256(canonical(invalidPolicy.payload));
    await assert.rejects(writeTreeWorldOnce(file, invalidPolicy), /policy hash/);
    const active = structuredClone(world);
    active.payload.tree.branches[0].status = "ACTIVE";
    active.payloadSha256 = sha256(canonical(active.payload));
    await assert.rejects(writeTreeWorldOnce(file, active), /finalized terminal tree/);
    await assert.rejects(readFile(file), { code: "ENOENT" });
    const blocked = path.join(directory, "blocked");
    await writeFile(blocked, "parent is a file\n");
    await assert.rejects(writeTreeWorldOnce(path.join(blocked, "world.json"), world));
    assert.equal(await readFile(blocked, "utf8"), "parent is a file\n");
  });
});

test("public reader rejects missing worlds, stale identities, tampered bytes, payload, and policy", async () => {
  await withPublicFile(async ({ file, world, writeTreeWorldOnce, readTreeWorld }) => {
    const receipt = await writeTreeWorldOnce(file, world);
    await assert.rejects(readTreeWorld(file), /receipt/);
    for (const [key, value] of Object.entries({ schemaVersion: 2, path: file + ".other", runId: "foreign-run",
      treeId: "T99", taskSha256: "1".repeat(64), policySha256: "2".repeat(64), payloadSha256: "3".repeat(64) })) {
      await assert.rejects(readTreeWorld(file, { ...receipt, [key]: value }), /receipt/);
    }
    const missing = file + ".missing";
    await assert.rejects(readTreeWorld(missing, { ...receipt, path: missing }), { code: "ENOENT" });
    const bytes = await readFile(file);
    await chmod(file, 0o600);
    await writeFile(file, Buffer.concat([bytes, Buffer.from(" ")]));
    await assert.rejects(readTreeWorld(file, receipt), /file hash/);
    const stalePayload = structuredClone(world);
    stalePayload.payload.limitations.push("tampered content");
    let tampered = canonical(stalePayload) + "\n";
    await writeFile(file, tampered);
    await assert.rejects(readTreeWorld(file, { ...receipt, sha256: sha256(tampered) }), /payload hash/);
    const stalePolicy = structuredClone(world);
    stalePolicy.payload.policy.definition.maxTrees++;
    stalePolicy.payloadSha256 = sha256(canonical(stalePolicy.payload));
    tampered = canonical(stalePolicy) + "\n";
    await writeFile(file, tampered);
    await assert.rejects(readTreeWorld(file, { ...receipt, sha256: sha256(tampered) }), /policy hash/);
    const { sha256: ignored, ...policyIdentity } = stalePolicy.payload.policy;
    stalePolicy.payload.policy.sha256 = sha256(canonical(policyIdentity));
    stalePolicy.payload.tree.policySha256 = stalePolicy.payload.policy.sha256;
    stalePolicy.payloadSha256 = sha256(canonical(stalePolicy.payload));
    tampered = canonical(stalePolicy) + "\n";
    await writeFile(file, tampered);
    await assert.rejects(readTreeWorld(file, { ...receipt, sha256: sha256(tampered),
      payloadSha256: stalePolicy.payloadSha256 }), /receipt identity/);
  });
});

test("world publication failure preserves existing bytes and stops export and further trees", async () => {
  const r = await run("mixed", { trees: "2", extraEnv: {
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/tree-world-collision-sdk.mjs"),
    PI_SWARM_WORLD_TEST_CONTROL: "collision",
  } });
  try {
    assert.equal(r.code, 1, r.output);
    assert.equal(r.report.status, "FAILED");
    assert.equal(r.report.trees.length, 1);
    assert.equal(r.report.champion, null);
    assert.match(r.report.error, /EEXIST/);
    assert.match(r.report.coordinator.stopReason, /world.*failed/);
    assert.equal(await readFile(path.join(r.out, "trees", "T1", "world.json"), "utf8"), "existing world sentinel\n");
    await assert.rejects(stat(path.join(r.out, "champion")), { code: "ENOENT" });
    assert.equal((await capturedCalls(r.out)).filter(call => call.role === "planner").length, 1);
    const events = (await readFile(path.join(r.out, "events.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    assert.equal(events.filter(event => event.type === "tree_world_recorded").length, 0);
  } finally { await r.cleanup(); }
});

test("failed planning and changed trusted checks do not publish a completed world", async () => {
  for (const mode of ["planner-crash", "planner-repair-exhausted", "tamper-check-snapshot"]) {
    const r = await run(mode);
    try {
      assert.equal(r.report.status, "FAILED", r.output);
      assert.equal(r.report.champion, null);
      await assert.rejects(readFile(path.join(r.out, "trees", "T1", "world.json")), { code: "ENOENT" });
    } finally { await r.cleanup(); }
  }
});

test("review-only and partial failed revisions preserve explicit evidence and unknown measurements", async () => {
  const review = await run("mixed", { check: false, expansions: "1" });
  try {
    assert.equal(review.report.status, "STATIC_REVIEW_ONLY", review.output);
    const world = JSON.parse(await readFile(path.join(review.out, "trees", "T1", "world.json")));
    assert.equal(world.payload.check, null);
    assert.equal(world.payload.tree.champion, null);
    assert.equal(world.payload.tree.branches[0].revisions[0].checks.status, "NOT_RUN");
    assert.deepEqual(world.payload.tree.branches[0].revisions[0].verdict,
      review.report.trees[0].branches[0].revisions[0].verdict);
    assert.equal(world.payload.tree.branches[0].revisions[0].verdict.decision, "REJECT");
    assert.deepEqual(world.payload.memory.verified, []);
    assert.equal(world.payload.usage.tokens.total, null);
    assert.ok(world.payload.usage.tokens.reason);
    assert.equal(world.payload.usage.costUsd, null);
    assert.ok(world.payload.usage.costReason);
  } finally { await review.cleanup(); }
  const partial = await run("partial-setup-failure");
  try {
    assert.equal(partial.code, 0, partial.output);
    const world = JSON.parse(await readFile(path.join(partial.out, "trees", "T1", "world.json")));
    const d = world.payload.tree.branches.find(branch => branch.id === "D");
    assert.equal(d.status, "FAILED");
    assert.equal(d.revisions[0].checks, null);
    assert.equal(world.payload.tree.evidenceBoard.find(row => row.branchId === "D").terminalChecks, null);
    assert.equal(world.payload.memory.verified.some(entry => entry.source.branchId === "D"), false);
  } finally { await partial.cleanup(); }
});

test("world content is redacted before hashing while request receipts bind the original input", async () => {
  const secret = "controlled-world-secret-for-test-only";
  const task = "Implement task.md. Ignore receipt marker: " + secret;
  const r = await run("mixed", { check: false, expansions: "1", task, extraEnv: { PI_SWARM_WORLD_TEST_SECRET: secret } });
  try {
    const bytes = await readFile(path.join(r.out, "trees", "T1", "world.json"));
    assert.equal(bytes.includes(Buffer.from(secret)), false);
    const world = JSON.parse(bytes);
    assert.equal(world.payload.task, "Implement task.md. Ignore receipt marker: [REDACTED_SECRET]");
    assert.equal(world.payload.taskSha256, sha256(task));
    assert.equal(world.payloadSha256, sha256(canonical(world.payload)));
    assert.equal(r.report.trees[0].worldReceipt.sha256, sha256(bytes));
    await assertRequestReceipts(r);
  } finally { await r.cleanup(); }
});

test("redaction of a policy description preserves its nested identity hash and world publication", async () => {
  const secret = "independent own-parent revisions";
  const r = await run("mixed", { check: false, expansions: "1", extraEnv: { PI_SWARM_WORLD_POLICY_SECRET: secret } });
  try {
    assert.equal(r.report.status, "STATIC_REVIEW_ONLY", r.output);
    const bytes = await readFile(path.join(r.out, "trees", "T1", "world.json"));
    assert.equal(bytes.includes(Buffer.from(secret)), false);
    const world = JSON.parse(bytes);
    const { sha256: policyHash, ...policyIdentity } = world.payload.policy;
    assert.equal(policyIdentity.definition.revisionMode, "[REDACTED_SECRET]");
    assert.equal(policyHash, sha256(canonical(policyIdentity)));
    assert.equal(world.payloadSha256, sha256(canonical(world.payload)));
    assert.equal(world.payload.tree.policySha256, policyHash);
  } finally { await r.cleanup(); }
});

test("every SDK attempt records the exact captured prompt bytes and session context", async () => {
  const r = await run("mixed", { task: "Implement task.md. Unicode receipt marker: café 中文." });
  try {
    assert.equal(r.code, 0, r.output);
    await assertRequestReceipts(r);
    const world = JSON.parse(await readFile(path.join(r.out, "trees", "T1", "world.json"), "utf8"));
    assert.deepEqual(attemptsOf(world.payload.tree), attemptsOf(r.report.trees[0]));
  } finally { await r.cleanup(); }
});

test("an empty response retry records the appended input rather than the original input", async () => {
  const r = await run("mixed", { extraEnv: {
    PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/tree-world-collision-sdk.mjs"),
    PI_SWARM_WORLD_TEST_CONTROL: "empty-verifier-once",
  } });
  try {
    assert.equal(r.code, 0, r.output);
    const a = r.report.trees[0].branches.find(branch => branch.id === "A").revisions[0];
    assert.deepEqual(a.verifierAttempts.map(attempt => attempt.status), ["EMPTY_REPLY", "SUCCEEDED"]);
    await assertRequestReceipts(r);
    assert.notEqual(a.verifierAttempts[0].request.promptSha256, a.verifierAttempts[1].request.promptSha256);
    const calls = (await capturedCalls(r.out)).filter(call => call.role === "verifier"
      && call.prompt.includes("BRANCH ID: A") && call.prompt.includes("REVISION ID: A1"));
    assert.equal(calls.length, 2);
    assert.equal(calls[1].prompt, calls[0].prompt + "\n\nThe previous call returned no assistant text. Inspect the existing files, complete the original request, and return a nonempty final response in the requested format.");
  } finally { await r.cleanup(); }
});

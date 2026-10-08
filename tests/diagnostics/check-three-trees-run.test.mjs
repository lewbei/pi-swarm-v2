import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFile, cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const evidence = path.join(project, "reports/2026-10-04-three-trees/attempt-2");
const inspector = path.join(project, "tests/diagnostics/check-three-trees-run.mjs");

function inspect(root) {
  const result = spawnSync(process.execPath, [inspector, root], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  assert.ifError(result.error); // Launch failures must never count as rejection of mutated evidence.
  assert.equal(result.signal, null, "Inspector must finish normally");
  return result;
}

async function withAlteredCopy(change, expectedError) {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-three-trees-regression-"));
  try {
    await cp(evidence, root, { recursive: true });
    await change(root);
    const result = inspect(root);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /AssertionError/);
    assert.match(result.stderr, expectedError);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("completed real three-tree evidence passes with T3 champion and actual planner memory receipts", () => {
  const result = inspect(evidence);
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(result.stdout);
  assert.equal(summary.acceptance, "PASS");
  assert.deepEqual(summary.trees.map(tree => tree.id), ["T1", "T2", "T3"]);
  assert.deepEqual(summary.trees[2].champion, { branchId: "A", revisionId: "A1" });
  assert.deepEqual(summary.memoryReceipts.map(receipt => receipt.priorOutcomeCount), [0, 4, 8]);
  assert.ok(summary.memoryReceipts.every(receipt => receipt.actualPayloadVerified));
  assert.equal(summary.failedClaimsExcludedFromVerifiedMemory, true);
  assert.equal(summary.recordedRuntimeSourceVerified, true);
  assert.equal(typeof summary.runtimeMatchesRunSnapshot, "boolean");
});

test("the historical runtime source must still match its recorded hash", async () => {
  await withAlteredCopy(root => appendFile(path.join(root, "runtime.source.txt"), "\n# changed after the recorded run\n"),
    /Recorded runtime source differs from the saved hash/);
});

test("a stale prior-tree parent artifact cannot authorize the new tree revision", async () => {
  const original = JSON.parse(await readFile(path.join(evidence, "run/run.json"), "utf8"));
  const staleHash = original.trees[0].branches[0].revisions[0].artifactSha256;
  assert.notEqual(staleHash, original.baselineSha256, "The stale artifact must differ from the correct original parent");
  await withAlteredCopy(async root => {
    const file = path.join(root, "run/run.json");
    const report = JSON.parse(await readFile(file, "utf8"));
    report.trees[2].branches[0].revisions[0].parentArtifactSha256 = staleHash;
    await writeFile(file, JSON.stringify(report));
  }, new RegExp(staleHash + "[\\s\\S]*" + original.baselineSha256));
});

test("changed champion bytes are rejected even when recorded checks and review still pass", async () => {
  await withAlteredCopy(root => appendFile(path.join(root, "run/champion/solution.py"), "\n# changed after verification\n"),
    /Copied file bytes must match/);
});

test("planner payload memory must match the supplied-entry receipt", async () => {
  await withAlteredCopy(async root => {
    const report = JSON.parse(await readFile(path.join(root, "run/run.json"), "utf8"));
    const sourceId = report.trees[2].memoryReceipt.suppliedIds[0];
    const name = (await readdir(path.join(root, "trace"))).find(file => /^T3-planner-.*\.json$/.test(file));
    assert.ok(name, "Recorded T3 planner trace is required");
    const file = path.join(root, "trace", name), trace = JSON.parse(await readFile(file, "utf8"));
    let changed = false;
    const replace = text => {
      const rewritten = text.replace('"id":"' + sourceId + '"', '"id":"' + "0".repeat(64) + '"');
      changed ||= rewritten !== text;
      return rewritten;
    };
    for (const message of trace.requests[0].payload.messages.filter(item => item.role === "user")) {
      if (typeof message.content === "string") message.content = replace(message.content);
      else for (const part of message.content) if (typeof part.text === "string") part.text = replace(part.text);
    }
    assert.equal(changed, true, "Mutation must change actual captured planner memory");
    await writeFile(file, JSON.stringify(trace));
  }, /Actual planner memory must match its supplied-entry receipt/);
});

test("T3 worker interventions cannot be presented as genuine model artifacts", async () => {
  await withAlteredCopy(async root => {
    const name = (await readdir(path.join(root, "trace"))).find(file => /^T3-A-A1-worker-.*\.json$/.test(file));
    assert.ok(name, "Recorded champion worker trace is required");
    const file = path.join(root, "trace", name), trace = JSON.parse(await readFile(file, "utf8"));
    trace.intervention = { kind: "controlled_tree_failure", target: "T3/A/A1" };
    await writeFile(file, JSON.stringify(trace));
  }, /T3 must use genuine worker artifacts/);
});

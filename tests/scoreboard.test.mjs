import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rename, rm, symlink, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "pi_swarm.mjs");
const recordedRun = path.join(root, "reports/2026-10-04-three-trees/attempt-2/run");

function privateLedgerFixture() {
  const runId = "00000000-0000-4000-8000-000000000001";
  const task = "Synthetic private-memory scoreboard task";
  const taskSha256 = createHash("sha256").update(task).digest("hex");
  return {
    schemaVersion: 2, memorySchemaVersion: 1, runId, task, taskSha256,
    status: "NO_VERIFIED_CHAMPION", finishedAt: "2026-10-04T00:00:01.000Z",
    diagnosticMemory: [], verifiedMemory: [], memoryRecords: [],
    trees: ["T1", "T2"].map(id => ({
      id, status: "NO_VERIFIED_CHAMPION", boardFinalized: true,
      branches: [..."ABCD"].map(branchId => ({
        id: branchId, treeId: id, workerId: `${runId}/${id}/${branchId}`,
        status: "INTERRUPTED", revisions: [],
      })),
    })),
  };
}

function privateRecord(report, { id, treeId = "T1", branchId = "A", type = "episode", ...changes }) {
  const content = `Private ${type} for ${treeId}/${branchId}: ${id}`;
  const workerId = report.trees.find(tree => tree.id === treeId).branches.find(branch => branch.id === branchId).workerId;
  const record = {
    id, type, scope: { kind: "worker", workerId }, sourceTaskId: report.taskSha256,
    content, contentSha256: createHash("sha256").update(content).digest("hex"),
    trust: "unverified", lifecycle: "active",
    createdByWorkerId: type === "info" ? workerId : null,
    createdAt: "2026-10-04T00:00:00.000Z", updatedAt: "2026-10-04T00:00:00.000Z",
    supersedesMemoryId: null, tags: [],
    provenance: {
      runId: report.runId, treeId, branchId, revisionId: `${branchId}1`,
      revisionUid: `${treeId}/${branchId}1`, parentRevisionId: `${branchId}0`,
      parentRevisionUid: `${treeId}/${branchId}0`,
      parentArtifactSha256: "d".repeat(64), artifactSha256: "a".repeat(64), checkEvidenceSha256: "b".repeat(64),
    },
    ...changes,
  };
  record.recordSha256 = createHash("sha256").update(JSON.stringify(record)).digest("hex");
  return record;
}

async function withScoreboardReport(report, callback) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-scoreboard-private-"));
  const reportPath = path.join(directory, "run.json");
  const before = JSON.stringify(report);
  try {
    await writeFile(reportPath, before);
    const result = await runScoreboard(reportPath);
    await callback(result);
    assert.equal(await readFile(reportPath, "utf8"), before, "Private-memory display must remain read-only");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function privateCounts(output, treeId) {
  const treeOutput = output.slice(output.indexOf(`${treeId} NO_VERIFIED_CHAMPION`)).split(/\nT\d /, 1)[0];
  const rows = treeOutput.split("\n").filter(line => /^[A-D]\s/.test(line));
  assert.equal(rows.length, 4, `All four ${treeId} branch rows must exist`);
  return rows.map(line => {
    const fields = line.trim().split(/\s+/);
    assert.equal(fields.length, 8, "Private records must use the existing eight-column scoreboard");
    return fields[5];
  });
}

test("private memory scoreboard counts actual records owned by the exact run, task, tree and worker", async () => {
  const report = privateLedgerFixture();
  const own = privateRecord(report, { id: "own-episode" });
  report.memoryRecords.push(own, privateRecord(report, { id: "own-info", type: "info" }),
    privateRecord(report, { id: "sibling-info", branchId: "B", type: "info" }),
    privateRecord(report, { id: "later-tree", treeId: "T2" }),
    privateRecord(report, { id: "inactive", lifecycle: "forgotten" }),
    privateRecord(report, { id: "foreign-task", sourceTaskId: "c".repeat(64) }),
    privateRecord(report, { id: "foreign-run", provenance: { ...own.provenance, runId: "00000000-0000-4000-8000-000000000002" } }),
    privateRecord(report, { id: "foreign-tree", provenance: { ...own.provenance, treeId: "T2" } }),
    privateRecord(report, { id: "foreign-worker", scope: { kind: "worker", workerId: "unassigned-worker" } }));
  await withScoreboardReport(report, result => {
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.deepEqual(privateCounts(result.stdout, "T1"), ["2", "1", "0", "0"]);
    assert.deepEqual(privateCounts(result.stdout, "T2"), ["1", "0", "0", "0"]);
    assert.doesNotMatch(result.stdout, /Private: \?/);
    assert.match(result.stdout, /Private:.*active.*records/i);
  });
});

test("an empty private-memory ledger is measured zero while a legacy report remains unknown", async () => {
  const report = privateLedgerFixture();
  await withScoreboardReport(report, result => {
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.deepEqual(privateCounts(result.stdout, "T1"), ["0", "0", "0", "0"]);
    assert.deepEqual(privateCounts(result.stdout, "T2"), ["0", "0", "0", "0"]);
    assert.doesNotMatch(result.stdout, /Private: \?/);
  });
  delete report.memorySchemaVersion;
  delete report.memoryRecords;
  await withScoreboardReport(report, result => {
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.deepEqual(privateCounts(result.stdout, "T1"), ["?", "?", "?", "?"]);
    assert.match(result.stdout, /Private: \?/);
  });
});

for (const malformed of [
  { name: "null ledger", mutate: report => { report.memoryRecords = null; } },
  { name: "missing ledger", mutate: report => { delete report.memoryRecords; } },
  { name: "unsupported schema", mutate: report => { report.memorySchemaVersion = 2; } },
  { name: "missing run identity", mutate: report => { delete report.runId; } },
  { name: "missing task identity", mutate: report => { delete report.taskSha256; } },
  { name: "null record", mutate: report => { report.memoryRecords = [null]; } },
  { name: "empty record ID", mutate: report => { report.memoryRecords[0].id = ""; } },
  { name: "duplicate record ID", mutate: report => { report.memoryRecords.push({ ...report.memoryRecords[0] }); } },
  { name: "invalid record type", mutate: report => { report.memoryRecords[0].type = "made-up-note"; } },
  { name: "invalid record scope", mutate: report => { report.memoryRecords[0].scope = { kind: "global" }; } },
  { name: "missing provenance", mutate: report => { delete report.memoryRecords[0].provenance; } },
  { name: "missing provenance branch", mutate: report => { delete report.memoryRecords[0].provenance.branchId; } },
]) {
  test(`private memory scoreboard reader rejects ${malformed.name}`, async () => {
    const report = privateLedgerFixture();
    report.memoryRecords.push(privateRecord(report, { id: "memory-one" }));
    malformed.mutate(report);
    await withScoreboardReport(report, result => {
      assert.notEqual(result.code, 0, "Malformed new memory reports must fail closed");
      assert.match(result.stderr, /Invalid scoreboard report/);
    });
  });
}

test("the direct CLI also runs through a symlink", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-cli-symlink-"));
  try {
    const alias = path.join(directory, "swarm.mjs");
    await symlink(script, alias);
    const result = await runScoreboard(recordedRun, { scriptPath: alias });
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /Pi Swarm scoreboard/);
    assert.match(result.stdout, /T3 VERIFIED_CHAMPION/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

function runScoreboard(source, { watch = false, onOutput = null, scriptPath = script } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, "--scoreboard", source, ...(watch ? ["--watch"] : [])], {
      cwd: root,
      env: {
        ...process.env,
        PI_SWARM_SDK_MODULE: path.join(root, "tests/fixtures/scoreboard-must-not-load-sdk.mjs"),
        NVIDIA_API_KEY: "synthetic-scoreboard-key-must-not-be-used",
      },
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, 10_000);
    child.stdout.on("data", chunk => {
      stdout += chunk;
      if (onOutput) Promise.resolve(onOutput(stdout)).catch(error => {
        clearTimeout(timer);
        child.kill("SIGKILL");
        reject(error);
      });
    });
    child.stderr.on("data", chunk => stderr += chunk);
    child.once("error", error => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      if (timedOut) reject(new Error(`Scoreboard timed out. ${stdout}${stderr}`));
      else resolve({ code, signal, stdout, stderr });
    });
  });
}

test("recorded three-tree scoreboard is read-only and independent of the SDK", async () => {
  const reportPath = path.join(recordedRun, "run.json");
  const before = await readFile(reportPath);
  const report = JSON.parse(before);
  const result = await runScoreboard(recordedRun);
  assert.deepEqual(await readFile(reportPath), before, "Scoreboard must not rewrite its source report");
  assert.equal(result.code, 0, result.stderr || result.stdout);
  assert.equal(result.signal, null);
  assert.match(result.stdout, /Pi Swarm scoreboard/);
  for (const tree of report.trees) {
    assert.match(result.stdout, new RegExp(`\\b${tree.id}\\s+${tree.status}\\b`));
    for (const branch of tree.branches) {
      const revision = branch.revisions.at(-1);
      assert.match(result.stdout, new RegExp(
        `${branch.id}/${revision.id}\\s+${branch.status}\\s+checks=${revision.checks.status}\\s+review=${revision.verdict.decision}\\b`,
      ));
    }
  }
  assert.match(result.stdout, /Branch\s+Expand\s+Verified\s+Eligible\s+Terminal\s+Private\s+Promoted\s+Injected/);
  assert.match(result.stdout, /Champion:\s+A\/A1\b/);
  assert.match(result.stdout, /Diagnostics:\s+20\b/);
  assert.match(result.stdout, /Verified memory:\s+3\b/);
  assert.equal(result.stdout.match(/Planner context: supplied=8 diagnostics=8 verified=0/g)?.length, 2,
    "T2 and T3 receipts contain eight diagnostics and no verified solution memory");
  assert.match(result.stdout, /Private[^\n]*\?/i, "Unavailable private-record measurements must be explicit");
  assert.doesNotMatch(result.stdout + result.stderr, /synthetic-scoreboard-key-must-not-be-used/);
});

test("watch shows an atomic snapshot update and exits when the final report arrives", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-scoreboard-watch-"));
  const reportPath = path.join(directory, "run.json");
  const completed = await readFile(path.join(recordedRun, "run.json"));
  assert.ok(JSON.parse(completed).finishedAt, "Recorded fixture must have a final timestamp");
  let replacement = null;
  try {
    await writeFile(reportPath, JSON.stringify({
      schemaVersion: 2,
      status: "RUNNING",
      finishedAt: null,
      trees: [{ id: "T1", status: "PLANNING", branches: [], boardFinalized: false }],
    }));
    const result = await runScoreboard(directory, {
      watch: true,
      onOutput(output) {
        if (!replacement && /Pi Swarm scoreboard \| RUNNING/.test(output) && /T1 PLANNING/.test(output)) {
          replacement = (async () => {
            const temporary = path.join(directory, "run.json.tmp");
            await writeFile(temporary, completed);
            await rename(temporary, reportPath);
          })();
          return replacement;
        }
      },
    });
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.equal(result.signal, null);
    assert.ok(replacement, "Completed report must be installed only after the initial snapshot is observed");
    await replacement;
    assert.match(result.stdout, /Pi Swarm scoreboard \| RUNNING[\s\S]*T1 PLANNING/);
    assert.match(result.stdout, /T3 VERIFIED_CHAMPION[\s\S]*Champion:\s+A\/A1\b/);
    assert.ok(result.stdout.indexOf("T1 PLANNING") < result.stdout.indexOf("T3 VERIFIED_CHAMPION"));
    assert.doesNotMatch(result.stdout, /\x1b/, "Redirected watch output must not contain TTY redraw escapes");
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic-scoreboard-key-must-not-be-used/);
    assert.deepEqual(await readFile(reportPath), completed, "Watch must not modify the completed source report");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

for (const example of [
  {
    name: "missing trusted check identity cannot authorize verified display",
    mutate(report, revision) {
      delete report.check;
      delete revision.checks.checksSha256;
      delete revision.verifierRecord.checksSha256;
    },
    verified: null,
  },
  {
    name: "incomplete artifact review cannot authorize verified display",
    mutate(_report, revision) { revision.reviewArtifactSnapshot.complete = false; },
    verified: null,
  },
  {
    name: "final board rejection excludes a recorded passing revision",
    mutate(report) {
      report.trees.find(tree => tree.id === "T3").evidenceBoard.find(row => row.branchId === "A")
        .terminalChecks.status = "FAIL";
    },
    verified: "yes",
  },
  {
    name: "stale verifier artifact excludes approval",
    mutate(_report, revision) { revision.verifierRecord.artifactSha256 = "0".repeat(64); },
    verified: null,
  },
  {
    name: "foreign verifier revision excludes approval",
    mutate(_report, revision) { revision.verifierRecord.identity.revisionId = "B1"; },
    verified: null,
  },
]) {
  test(`scoreboard evidence: ${example.name}`, async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-scoreboard-evidence-"));
    const reportPath = path.join(directory, "run.json");
    try {
      const report = JSON.parse(await readFile(path.join(recordedRun, "run.json"), "utf8"));
      const revision = report.trees.find(tree => tree.id === "T3").branches.find(branch => branch.id === "A")
        .revisions.at(-1);
      example.mutate(report, revision);
      const before = JSON.stringify(report);
      await writeFile(reportPath, before);
      const result = await runScoreboard(directory);
      assert.equal(result.code, 0, result.stderr || result.stdout);
      const treeStart = result.stdout.indexOf("T3 VERIFIED_CHAMPION");
      assert.ok(treeStart >= 0, "The source tree must remain visible");
      const treeOutput = result.stdout.slice(treeStart);
      const row = treeOutput.split("\n").find(line => /^A\s/.test(line));
      assert.ok(row, "The T3/A display row must exist");
      const fields = row.trim().split(/\s+/);
      assert.equal(fields.length, 8, "The scoreboard row must have its eight declared columns");
      if (example.verified === null) assert.notEqual(fields[2], "yes", "Incomplete evidence must not display Verified=yes");
      else assert.equal(fields[2], example.verified, "This case preserves exact recorded revision verification");
      assert.equal(fields[3], "no", "The inconsistent candidate must be excluded from the final pool");
      assert.doesNotMatch(treeOutput, /Champion:\s+A\/A1\b/, "Inconsistent evidence must not display a valid champion");
      assert.equal(await readFile(reportPath, "utf8"), before, "Evidence display must not rewrite its source");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}

test("scoreboard reader rejects null tree records with a named report error", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-scoreboard-invalid-"));
  const reportPath = path.join(directory, "run.json");
  try {
    const before = JSON.stringify({ schemaVersion: 2, trees: [null] });
    await writeFile(reportPath, before);
    const result = await runScoreboard(directory);
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /Invalid scoreboard report/);
    assert.equal(await readFile(reportPath, "utf8"), before);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("pending scoreboard keeps missing measurements unknown and strips terminal controls", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-scoreboard-pending-"));
  const reportPath = path.join(directory, "run.json");
  try {
    const before = JSON.stringify({
      schemaVersion: 2,
      status: "RUNNING",
      provider: "\u001b[2Jnim\u0007",
      model: "model\u001b[H",
      trees: [{
        id: "T1", status: "PLANNING", boardFinalized: false,
        branches: [{ id: "A", status: "ACTIVE" }],
        champion: { branchId: "A", revisionId: "A1" },
      }],
    });
    await writeFile(reportPath, before);
    const result = await runScoreboard(reportPath);
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /Diagnostics:\s+\?\s+\| Verified memory:\s+\?/);
    assert.match(result.stdout, /Branch\s+Expand\s+Verified\s+Eligible\s+Terminal\s+Private\s+Promoted\s+Injected/);
    const rows = result.stdout.split("\n").filter(line => /^[A-D]\s/.test(line)).map(line => line.trim().split(/\s+/));
    assert.deepEqual(rows, [
      ["A", "?", "?", "?", "no", "?", "?", "?"],
      ["B", "?", "?", "?", "?", "?", "?", "?"],
      ["C", "?", "?", "?", "?", "?", "?", "?"],
      ["D", "?", "?", "?", "?", "?", "?", "?"],
    ]);
    assert.match(result.stdout, /Champion:\s+\?/);
    assert.doesNotMatch(result.stdout, /Champion:\s+A\/A1\b/);
    assert.doesNotMatch(result.stdout, /[\x1b\x07]/);
    assert.equal(await readFile(reportPath, "utf8"), before);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("an old running snapshot is displayed as stale", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-scoreboard-stale-"));
  const reportPath = path.join(directory, "run.json");
  try {
    const before = JSON.stringify({ schemaVersion: 2, status: "RUNNING", finishedAt: null, trees: [] });
    await writeFile(reportPath, before);
    const old = new Date(Date.now() - 16 * 60 * 1000);
    await utimes(reportPath, old, old);
    const result = await runScoreboard(reportPath);
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /Pi Swarm scoreboard \| STALE/);
    assert.match(result.stdout, /STALE:.*over 15 minutes/);
    assert.doesNotMatch(result.stdout, /Pi Swarm scoreboard \| RUNNING/);
    assert.equal(await readFile(reportPath, "utf8"), before);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("missing files and malformed JSON fail with named errors", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-scoreboard-reader-"));
  const reportPath = path.join(directory, "run.json");
  try {
    const missing = await runScoreboard(reportPath);
    assert.notEqual(missing.code, 0);
    assert.match(missing.stderr, /ENOENT/);
    assert.match(missing.stderr, /run\.json/);
    const before = "{not valid JSON";
    await writeFile(reportPath, before);
    const malformed = await runScoreboard(reportPath);
    assert.notEqual(malformed.code, 0);
    assert.match(malformed.stderr, /Scoreboard report is not valid JSON/);
    assert.equal(await readFile(reportPath, "utf8"), before);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("watch waits for a missing initial snapshot and exits on the completed report", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-scoreboard-waiting-"));
  const reportPath = path.join(directory, "run.json");
  const completed = await readFile(path.join(recordedRun, "run.json"));
  let replacement = null;
  try {
    const result = await runScoreboard(directory, {
      watch: true,
      onOutput(output) {
        if (!replacement && output.includes("Waiting for scoreboard snapshot:")) {
          replacement = (async () => {
            const temporary = path.join(directory, "run.json.tmp");
            await writeFile(temporary, completed);
            await rename(temporary, reportPath);
          })();
          return replacement;
        }
      },
    });
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.equal(result.signal, null);
    assert.ok(replacement, "The report must arrive after the missing snapshot is observed");
    await replacement;
    assert.match(result.stdout, /Waiting for scoreboard snapshot:[\s\S]*T3 VERIFIED_CHAMPION[\s\S]*Champion:\s+A\/A1\b/);
    assert.doesNotMatch(result.stdout, /\x1b/);
    assert.deepEqual(await readFile(reportPath), completed);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("scoreboard renders root-cause waterfall witnesses, stagnation differentiation, verifier hallucination warnings, and active calls", async () => {
  const report = privateLedgerFixture();
  const branchA = report.trees[0].branches[0];
  branchA.status = "STAGNATED";
  branchA.revisions = [
    { id: "A1", artifactSha256: "a".repeat(64), checks: { status: "FAIL", exitCode: 1, stdout: "FAIL: trial 0" }, verdict: { decision: "REJECT", blockers: [] } },
    { id: "A2", artifactSha256: "b".repeat(64), checks: { status: "FAIL", exitCode: 1, stdout: "FAIL: random trial 0\nCOUNTEREXAMPLE: op=6 expected=53 got=101" },
      verdict: { decision: "REJECT", blockers: ["solution.py, line 61: SyntaxError in rollback"] } },
  ];
  const branchB = report.trees[0].branches[1];
  branchB.status = "STAGNATED";
  branchB.revisions = [
    { id: "B1", artifactSha256: "c".repeat(64), checks: { status: "FAIL", exitCode: 1, stdout: "AssertionError: Peak [9, 6] > [8, 8]" }, verdict: { decision: "REJECT", blockers: [] } },
    { id: "B2", artifactSha256: "c".repeat(64), checks: { status: "FAIL", exitCode: 1, stdout: "AssertionError: Peak [9, 6] > [8, 8]" }, verdict: { decision: "REJECT", blockers: [] } },
  ];
  report.trees[1].status = "PLANNING";
  report.trees[1].plannerAttempts = [{ label: "T2 planner", number: 1, status: "RUNNING", finishedAt: null, request: { promptSubmitted: false } }];
  await withScoreboardReport(report, result => {
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /stagnation: SAME_FAILURE \(artifact changed A1->A2, check outcome unchanged\)/);
    assert.match(result.stdout, /witness: FAIL: random trial 0 \| COUNTEREXAMPLE: op=6 expected=53 got=101/);
    assert.match(result.stdout, /verifier-warning: Hallucinated SyntaxError \(checks failed without SyntaxError\)/);
    assert.match(result.stdout, /stagnation: SAME_ARTIFACT \(no file change between B1 and B2\)/);
    assert.match(result.stdout, /witness: AssertionError: Peak \[9, 6\] > \[8, 8\]/);
    assert.match(result.stdout, /Active call: T2 planner #1 \(status=RUNNING, promptSubmitted=no\)/);
  });
});


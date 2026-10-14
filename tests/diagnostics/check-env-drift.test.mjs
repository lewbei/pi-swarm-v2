import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { inspectEnvDrift, formatEnvDriftReport } from "./check-env-drift.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const sha256 = text => createHash("sha256").update(text).digest("hex");

test("inspectEnvDrift verifies repo files are intact and explains external SDK drift on pilot manifest", async () => {
  const beforeFile = path.join(
    root,
    "reports/2026-10-07-deterministic-acceptance-pilot/usage-fix/before.json"
  );
  const report = await inspectEnvDrift(beforeFile);

  assert.equal(report.repoFilesIntact, true, "All repository-owned frozen files and pi_swarm.mjs must be intact");
  assert.equal(
    report.repoDrifts.length,
    0,
    `Expected 0 repo drifts, got: ${JSON.stringify(report.repoDrifts)}`
  );

  for (const drift of report.externalDrifts) {
    assert.equal(drift.category, "EXTERNAL_SDK_DRIFT");
    assert.match(drift.file, /@earendil-works\/pi-coding-agent/);
    assert.ok(drift.remediation && drift.remediation.length > 0);
  }

  const formatted = formatEnvDriftReport(report);
  assert.match(formatted, /ENVIRONMENT & ARTIFACT DRIFT REPORT/);
  assert.match(formatted, /Repository-owned files:\s+INTACT/);
});

test("inspectEnvDrift distinguishes clean manifest from repo file tampering", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-drift-test-"));
  try {
    const sampleFile = path.join(tmpDir, "sample.txt");
    await writeFile(sampleFile, "original-content\n", "utf8");
    const manifestPath = path.join(tmpDir, "manifest.json");
    await writeFile(
      manifestPath,
      JSON.stringify({
        files: {
          [sampleFile]: sha256("original-content\n"),
        },
      }),
      "utf8"
    );

    const cleanReport = await inspectEnvDrift(manifestPath, { rootDir: tmpDir });
    assert.equal(cleanReport.status, "CLEAN");
    assert.equal(cleanReport.repoFilesIntact, true);
    assert.equal(cleanReport.repoDrifts.length, 0);

    await writeFile(sampleFile, "tampered-content\n", "utf8");
    const driftedReport = await inspectEnvDrift(manifestPath, { rootDir: tmpDir });
    assert.equal(driftedReport.status, "REPO_DRIFT_DETECTED");
    assert.equal(driftedReport.repoFilesIntact, false);
    assert.equal(driftedReport.repoDrifts.length, 1);
    assert.equal(driftedReport.repoDrifts[0].category, "REPO_FILE_DRIFT");
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

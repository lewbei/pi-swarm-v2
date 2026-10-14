import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const sha256 = buffer => createHash("sha256").update(buffer).digest("hex");

export async function inspectEnvDrift(manifestFile, options = {}) {
  const rootDir = path.resolve(options.rootDir || defaultRoot);
  const resolvedManifest = path.resolve(manifestFile);
  const manifest = JSON.parse(await readFile(resolvedManifest, "utf8"));
  const files = manifest.files || {};

  const repoDrifts = [];
  const externalDrifts = [];
  let checkedCount = 0;

  for (const [rawPath, expectedSha256] of Object.entries(files)) {
    const absPath = path.isAbsolute(rawPath) ? rawPath : path.resolve(rootDir, rawPath);
    const isRepoOwned = absPath === rootDir || absPath.startsWith(rootDir + path.sep);
    checkedCount++;

    let actualSha256 = null;
    let readError = null;
    try {
      actualSha256 = sha256(await readFile(absPath));
    } catch (err) {
      readError = err.message;
    }

    if (actualSha256 === expectedSha256) continue;

    if (isRepoOwned) {
      repoDrifts.push({
        file: absPath,
        category: "REPO_FILE_DRIFT",
        expectedSha256,
        actualSha256,
        error: readError,
        remediation:
          "A frozen repository artifact or runtime file was modified. Restore the exact file from git or before/ snapshot.",
      });
    } else {
      let currentPkgVersion = null;
      if (absPath.endsWith("package.json") && !readError) {
        try {
          currentPkgVersion = JSON.parse(await readFile(absPath, "utf8")).version || null;
        } catch {
          currentPkgVersion = null;
        }
      }
      externalDrifts.push({
        file: absPath,
        category: absPath.includes("node_modules") ? "EXTERNAL_SDK_DRIFT" : "EXTERNAL_FILE_DRIFT",
        expectedSha256,
        actualSha256,
        currentPackageVersion: currentPkgVersion,
        error: readError,
        remediation: absPath.includes("@earendil-works/pi-coding-agent")
          ? `Global @earendil-works/pi-coding-agent package drifted${
              currentPkgVersion ? ` (currently installed: v${currentPkgVersion})` : ""
            }. Pin or restore the frozen SDK version (e.g. v1.0.4) via PI_SWARM_REAL_SDK_MODULE before running byte-locked SDK hash checks.`
          : "External file outside repository root changed since manifest freeze.",
      });
    }
  }

  const repoFilesIntact = repoDrifts.length === 0;
  const status = !repoFilesIntact
    ? "REPO_DRIFT_DETECTED"
    : externalDrifts.length > 0
      ? "EXTERNAL_DRIFT_ONLY"
      : "CLEAN";

  return {
    manifestPath: resolvedManifest,
    rootDir,
    status,
    checkedCount,
    repoFilesIntact,
    repoDrifts,
    externalDrifts,
  };
}

export function formatEnvDriftReport(report) {
  const lines = [];
  lines.push("================================================================================");
  lines.push("ENVIRONMENT & ARTIFACT DRIFT REPORT");
  lines.push(`Manifest: ${report.manifestPath}`);
  lines.push("================================================================================");
  lines.push(`Overall Status:          ${report.status}`);
  lines.push(`Files Checked:           ${report.checkedCount}`);
  lines.push(`Repository-owned files:  ${report.repoFilesIntact ? "INTACT" : "DRIFTED"}`);
  lines.push(`External SDK/env files:  ${report.externalDrifts.length === 0 ? "INTACT" : `${report.externalDrifts.length} DRIFTED`}`);

  if (report.repoDrifts.length > 0) {
    lines.push("");
    lines.push("--- REPOSITORY DRIFTS (BLOCKING) ---");
    for (const d of report.repoDrifts) {
      lines.push(`  * [${d.category}] ${d.file}`);
      lines.push(`    expected=${d.expectedSha256}`);
      lines.push(`    actual=${d.actualSha256 || d.error}`);
      lines.push(`    Action: ${d.remediation}`);
    }
  }

  if (report.externalDrifts.length > 0) {
    lines.push("");
    lines.push("--- EXTERNAL ENVIRONMENT / SDK DRIFTS ---");
    for (const d of report.externalDrifts) {
      lines.push(`  * [${d.category}] ${d.file}`);
      lines.push(`    expected=${d.expectedSha256}`);
      lines.push(`    actual=${d.actualSha256 || d.error}`);
      lines.push(`    Action: ${d.remediation}`);
    }
  }

  return lines.join("\n") + "\n";
}

async function main() {
  const args = process.argv.slice(2);
  const target =
    args.find(a => !a.startsWith("--")) ||
    path.join(defaultRoot, "reports/2026-10-07-deterministic-acceptance-pilot/usage-fix/before.json");
  const report = await inspectEnvDrift(target);
  if (args.includes("--json")) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else {
    process.stdout.write(formatEnvDriftReport(report));
  }
  if (!report.repoFilesIntact) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(err.message || String(err));
    process.exitCode = 1;
  });
}

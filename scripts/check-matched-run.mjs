// S4: a matched comparison is not evidence if either arm failed or never
// produced branches. Two live attempts ended with one arm FAILED at the
// planner; treating that pair as a comparison would overstate the result.
import { readFileSync } from "node:fs";

export function checkMatchedRuns(oldPath, newPath) {
  const runs = {};
  const reasons = [];
  for (const [label, target] of [["old", oldPath], ["new", newPath]]) {
    let run;
    try {
      run = JSON.parse(readFileSync(target, "utf8"));
    } catch {
      reasons.push(`${label} arm: unreadable run record`);
      continue;
    }
    runs[label] = run;
    if (!run.status) reasons.push(`${label} arm: missing status`);
    else if (["FAILED", "UNKNOWN", "INTERRUPTED"].includes(run.status)) {
      reasons.push(`${label} arm: status ${run.status}${run.error ? ` (${run.error})` : ""}`);
    }
    if (!Array.isArray(run.trees) || run.trees.length === 0) {
      reasons.push(`${label} arm: no trees were created`);
    }
  }
  return { ok: reasons.length === 0, reasons, runs };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const [oldPath, newPath] = process.argv.slice(2);
  if (!oldPath || !newPath) {
    process.stderr.write("usage: node scripts/check-matched-run.mjs OLD_RUN_JSON NEW_RUN_JSON\n");
    process.exit(2);
  }
  const result = checkMatchedRuns(oldPath, newPath);
  process.stdout.write(`matched run: ${result.ok ? "VALID" : "INVALID"}\n`);
  for (const reason of result.reasons) process.stdout.write(`  ${reason}\n`);
  if (!result.ok) process.stderr.write("matched-run FAILED: do not compare arms before both complete\n");
  process.exitCode = result.ok ? 0 : 1;
}

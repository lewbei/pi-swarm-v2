// S5: merging is a structural action, so readiness must be a structural check.
// This wrapper refuses to call gh pr merge while any check is pending or
// failing. The real trigger was PR #22: gates and the independent verdict were
// green, but offline had been in_progress for over 25 minutes when the merge
// command ran. A verbal promise not to merge was not enough.
import { spawnSync } from "node:child_process";

function latestChecksByName(checks) {
  const latest = new Map();
  const stamp = check => Date.parse(check?.started_at || check?.completed_at || "") || 0;
  const id = check => Number(check?.id) || 0;
  for (const check of checks || []) {
    const key = check?.name || "(unnamed)";
    const current = latest.get(key);
    if (!current || stamp(check) > stamp(current)
      || (stamp(check) === stamp(current) && id(check) >= id(current))) latest.set(key, check);
  }
  return [...latest.values()];
}

export function checkMergeReadiness({ state, mergeable, checks }) {
  const reasons = [];
  const normalizedState = String(state || "").toUpperCase();
  if (normalizedState !== "OPEN") reasons.push(`pull request state is ${state}, not OPEN`);
  if (mergeable !== true) reasons.push(`pull request mergeable is ${mergeable}, not true`);
  const badChecks = latestChecksByName(checks).filter(check => check.status !== "completed" || check.conclusion !== "success");
  if (badChecks.length) {
    reasons.push(...badChecks.map(check => `${check.name}: status=${check.status} conclusion=${check.conclusion}`));
  }
  return { ok: reasons.length === 0, reasons };
}

function gh(args) {
  const result = spawnSync("gh", args, { encoding: "utf8", timeout: 120_000 });
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message || result.stderr || `gh exited ${result.status}`);
  }
  return result.stdout;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const [pr, ...flags] = process.argv.slice(2);
  if (!pr || flags.some(flag => !["--dry-run", "--squash"].includes(flag))) {
    process.stderr.write("usage: node scripts/merge-pr.mjs PR_NUMBER [--dry-run]\n");
    process.exit(2);
  }
  try {
    const pull = JSON.parse(gh(["api", `repos/{owner}/{repo}/pulls/${pr}`]));
    const runData = JSON.parse(gh(["api", `repos/{owner}/{repo}/commits/${pull.head.sha}/check-runs?per_page=100`]));
    const readiness = checkMergeReadiness({ state: pull.state, mergeable: pull.mergeable,
      checks: runData.check_runs || [] });
    process.stdout.write(`pr: #${pr} head=${pull.head.sha}\nmerge ready: ${readiness.ok ? "YES" : "NO"}\n`);
    for (const reason of readiness.reasons) process.stdout.write(`  ${reason}\n`);
    if (!readiness.ok) {
      process.stderr.write("merge blocked: resolve every check before merging\n");
      process.exit(1);
    }
    if (flags.includes("--dry-run")) process.exit(0);
    const merge = spawnSync("gh", ["pr", "merge", pr, "--squash"], { stdio: "inherit", timeout: 120_000 });
    if (merge.error || merge.status !== 0) {
      process.stderr.write(merge.error?.message || `gh pr merge exited ${merge.status}\n`);
      process.exit(1);
    }
    const landed = JSON.parse(gh(["api", `repos/{owner}/{repo}/pulls/${pr}`]));
    process.stdout.write(`readback: state=${landed.state} merged=${landed.merged} base=${landed.base.ref}\n`);
    if (!landed.merged || String(landed.state).toUpperCase() !== "MERGED" || landed.base.ref !== pull.base.ref) process.exit(1);
  } catch (error) {
    process.stderr.write(`merge readiness failed: ${error.message}\n`);
    process.exit(1);
  }
}

import { spawnSync } from "node:child_process";

export function checkMergeReadiness({ state, mergeable, mergeableState, headSha }) {
  const reasons = [];
  if (String(state || "").toUpperCase() !== "OPEN") reasons.push(`pull request state is ${state}, not OPEN`);
  if (mergeable !== true) reasons.push(`pull request mergeable is ${mergeable}, not true`);
  if (mergeableState !== "clean") reasons.push(`pull request mergeable_state=${mergeableState}, not clean`);
  if (!headSha) reasons.push("pull request head SHA is missing");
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
  if (!pr || flags.some(flag => flag !== "--dry-run")) {
    process.stderr.write("usage: node scripts/merge-pr.mjs PR_NUMBER [--dry-run]\n");
    process.exit(2);
  }
  try {
    const pull = JSON.parse(gh(["api", `repos/{owner}/{repo}/pulls/${pr}`]));
    const readiness = checkMergeReadiness({ state: pull.state, mergeable: pull.mergeable,
      mergeableState: pull.mergeable_state, headSha: pull.head?.sha });
    process.stdout.write(`pr: #${pr} head=${pull.head?.sha || "missing"}\nmerge ready: ${readiness.ok ? "YES" : "NO"}\n`);
    for (const reason of readiness.reasons) process.stdout.write(`  ${reason}\n`);
    if (!readiness.ok) {
      process.stderr.write("merge blocked: GitHub must report a clean merge state\n");
      process.exit(1);
    }
    if (flags.includes("--dry-run")) process.exit(0);
    const merge = spawnSync("gh", ["pr", "merge", pr, "--squash", "--match-head-commit", pull.head.sha],
      { stdio: "inherit", timeout: 120_000 });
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

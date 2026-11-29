import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkMergeReadiness } from "../scripts/merge-pr.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("GitHub's blocked merge state rejects the PR #23 pending-check state", () => {
  const result = checkMergeReadiness({ state: "open", mergeable: true,
    mergeableState: "blocked", headSha: "abc123" });
  assert.equal(result.ok, false);
  assert.ok(result.reasons.some(reason => reason.includes("mergeable_state=blocked")));
});

test("GitHub's clean merge state passes for an open mergeable PR", () => {
  for (const state of ["OPEN", "open"]) {
    const result = checkMergeReadiness({ state, mergeable: true,
      mergeableState: "clean", headSha: "abc123" });
    assert.equal(result.ok, true, JSON.stringify(result.reasons));
  }
});

test("an unstable, dirty, behind, or unknown merge state is not ready", () => {
  for (const mergeableState of ["unstable", "dirty", "behind", "unknown", null]) {
    assert.equal(checkMergeReadiness({ state: "open", mergeable: true,
      mergeableState, headSha: "abc123" }).ok, false, String(mergeableState));
  }
});

test("an unmergeable, closed, or headless PR is rejected", () => {
  assert.equal(checkMergeReadiness({ state: "open", mergeable: false,
    mergeableState: "clean", headSha: "abc123" }).ok, false);
  assert.equal(checkMergeReadiness({ state: "MERGED", mergeable: true,
    mergeableState: "clean", headSha: "abc123" }).ok, false);
  assert.equal(checkMergeReadiness({ state: "open", mergeable: true,
    mergeableState: "clean", headSha: "" }).ok, false);
});

function fakeGh(body, readbackBody = body) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pi-swarm-merge-gate-"));
  const bin = path.join(dir, "bin");
  const log = path.join(dir, "gh.log");
  const count = path.join(dir, "count");
  mkdirSync(bin);
  const script = `#!/bin/sh
printf '%s\\n' "$*" >> "${log}"
case "$1 $2" in
  "api repos/{owner}/{repo}/pulls/22")
    n=0
    [ -f "${count}" ] && n=$(cat "${count}")
    n=$((n + 1))
    printf '%s' "$n" > "${count}"
    if [ "$n" -eq 1 ]; then
      printf '%s\\n' '${body}'
    else
      printf '%s\\n' '${readbackBody}'
    fi
    ;;
  "pr merge")
    printf '%s\\n' 'MERGED'
    ;;
  *)
    printf '%s\\n' 'UNEXPECTED GH CALL'
    exit 9
    ;;
esac
`;
  writeFileSync(path.join(bin, "gh"), script, { mode: 0o755 });
  return { dir, log, env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` } };
}

test("the wrapper never calls gh pr merge while GitHub reports blocked", () => {
  const fixture = fakeGh('{"state":"open","mergeable":true,"mergeable_state":"blocked","head":{"sha":"abc123"},"base":{"ref":"main"}}');
  try {
    const result = spawnSync(process.execPath, [path.join(repo, "scripts/merge-pr.mjs"), "22"], {
      encoding: "utf8", env: fixture.env,
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /merge blocked/);
    assert.doesNotMatch(readFileSync(fixture.log, "utf8"), /pr merge 22/);
  } finally {
    rmSync(fixture.dir, { recursive: true, force: true });
  }
});

test("a clean PR is merged with the checked head pinned", () => {
  const fixture = fakeGh(
    '{"state":"open","merged":false,"mergeable":true,"mergeable_state":"clean","head":{"sha":"abc123"},"base":{"ref":"main"}}',
    '{"state":"merged","merged":true,"mergeable":true,"mergeable_state":"clean","head":{"sha":"abc123"},"base":{"ref":"main"}}');
  try {
    const result = spawnSync(process.execPath, [path.join(repo, "scripts/merge-pr.mjs"), "22"], {
      encoding: "utf8", env: fixture.env,
    });
    assert.equal(result.status, 0, result.stderr);
    const calls = readFileSync(fixture.log, "utf8");
    assert.match(calls, /pr merge 22 --squash --match-head-commit abc123/);
  } finally {
    rmSync(fixture.dir, { recursive: true, force: true });
  }
});

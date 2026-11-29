import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkMergeReadiness } from "../scripts/merge-pr.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const pass = (name) => ({ name, status: "completed", conclusion: "success" });
const pending = (name) => ({ name, status: "in_progress", conclusion: null });

test("the PR #22 merge-time state is rejected while offline is pending", () => {
  const result = checkMergeReadiness({ state: "OPEN", mergeable: true,
    checks: [pending("offline"), pass("gates"), pass("Devin Review")] });
  assert.equal(result.ok, false);
  assert.ok(result.reasons.some(reason => reason.includes("offline: status=in_progress conclusion=null")));
});

test("a failing check blocks merge even when the PR is mergeable", () => {
  const result = checkMergeReadiness({ state: "OPEN", mergeable: true,
    checks: [pass("gates"), { name: "offline", status: "completed", conclusion: "failure" }] });
  assert.equal(result.ok, false);
  assert.ok(result.reasons.some(reason => reason.includes("offline: status=completed conclusion=failure")));
});

test("all checks green and an open mergeable PR pass the gate", () => {
  for (const state of ["OPEN", "open"]) {
    const result = checkMergeReadiness({ state, mergeable: true,
      checks: [pass("offline"), pass("gates"), pass("Devin Review")] });
    assert.equal(result.ok, true);
    assert.deepEqual(result.reasons, []);
  }
});

test("a superseded cancelled check does not block a later successful rerun", () => {
  const result = checkMergeReadiness({ state: "open", mergeable: true, checks: [
    { id: 1, name: "offline", status: "completed", conclusion: "cancelled", started_at: "2026-11-28T15:20:33Z" },
    { id: 2, name: "offline", status: "completed", conclusion: "success", started_at: "2026-11-29T00:47:10Z" },
    { id: 3, name: "gates", status: "completed", conclusion: "success", started_at: "2026-11-29T00:47:10Z" },
  ] });
  assert.equal(result.ok, true, JSON.stringify(result.reasons));
});

test("a newer pending run overrides an older successful run", () => {
  const result = checkMergeReadiness({ state: "open", mergeable: true, checks: [
    { id: 1, name: "offline", status: "completed", conclusion: "success", started_at: "2026-11-28T15:20:33Z" },
    { id: 2, name: "offline", status: "in_progress", conclusion: null, started_at: "2026-11-29T00:47:10Z" },
    { id: 3, name: "gates", status: "completed", conclusion: "success", started_at: "2026-11-29T00:47:10Z" },
  ] });
  assert.equal(result.ok, false);
  assert.ok(result.reasons.some(reason => reason.includes("offline: status=in_progress")));
});

test("an unmergeable or already closed PR is rejected", () => {
  assert.equal(checkMergeReadiness({ state: "OPEN", mergeable: false, checks: [] }).ok, false);
  assert.equal(checkMergeReadiness({ state: "MERGED", mergeable: true, checks: [] }).ok, false);
});

test("the merge wrapper never calls gh pr merge while offline is pending", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pi-swarm-merge-gate-"));
  try {
    const bin = path.join(dir, "bin");
    const log = path.join(dir, "gh.log");
    mkdirSync(bin);
    const fakeGh = `#!/bin/sh
printf '%s\\n' "$*" >> "${log}"
case "$1 $2" in
  "api repos/{owner}/{repo}/pulls/22")
    printf '%s\\n' '{"state":"open","mergeable":true,"head":{"sha":"abc123"},"base":{"ref":"main"}}'
    ;;
  "api repos/{owner}/{repo}/commits/abc123/check-runs?per_page=100")
    printf '%s\\n' '{"check_runs":[{"name":"offline","status":"in_progress","conclusion":null},{"name":"gates","status":"completed","conclusion":"success"}]}'
    ;;
  *)
    printf '%s\\n' 'UNEXPECTED GH CALL'
    exit 9
    ;;
esac
`;
    writeFileSync(path.join(bin, "gh"), fakeGh, { mode: 0o755 });
    const result = spawnSync(process.execPath, [path.join(repo, "scripts/merge-pr.mjs"), "22"], {
      encoding: "utf8", env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` },
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /merge blocked/);
    const calls = readFileSync(log, "utf8");
    assert.doesNotMatch(calls, /pr merge 22 --squash/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

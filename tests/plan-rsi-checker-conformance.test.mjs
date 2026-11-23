import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtime = readFileSync(path.join(repo, "pi_swarm.mjs"), "utf8");
const goldenPlan = readFileSync(path.join(repo, "tests/plan-rsi/golden-plan.md"), "utf8");

// Extract the real checker from the frozen runtime by evaluating its template
// literal with JS's own parser. No manual unescaping: the checker is whatever
// pi_swarm.mjs actually ships to Docker.
function extractChecker() {
  const start = runtime.indexOf("const PLAN_RSI_CHECK_PY_SOURCE = `");
  const endMarker = "\n`;\n\nexport async function prepareDefaultPlanCheck";
  const end = runtime.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, "checker source must be present in pi_swarm.mjs");
  const literal = runtime.slice(start + "const PLAN_RSI_CHECK_PY_SOURCE = ".length, end + 2);
  assert.ok(literal.startsWith("`") && literal.endsWith("`"));
  assert.equal(literal.includes("${"), false, "checker literal must not use JS interpolation");
  return new Function("return " + literal)();
}

function runChecker(pythonSource, planMd, extraArgs = []) {
  const work = mkdtempSync(path.join(os.tmpdir(), "pi-swarm-checker-"));
  const checks = path.join(work, "checks");
  mkdirSync(checks);
  writeFileSync(path.join(checks, "check.py"), pythonSource);
  writeFileSync(path.join(work, "PLAN.md"), planMd);
  return spawnSync("python3", ["-B", path.join(checks, "check.py"), work, ...extraArgs],
    { encoding: "utf8", timeout: 20_000 });
}

const checker = extractChecker();

test("the embedded checker really runs and accepts a valid PLAN.md end-to-end", () => {
  const result = runChecker(checker, goldenPlan);
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /PASS 10\/10 \(3 public \+ 7 private\)/);
});

test("the embedded checker rejects a TODO placeholder (PUBLIC case #0)", () => {
  const result = runChecker(checker, goldenPlan.replace("Design a fault-tolerant", "TODO Design a fault-tolerant"));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /PUBLIC case #0/);
});

test("the embedded checker rejects a plan with too few sections (PUBLIC case #1)", () => {
  const short = "# Plan\n## 1. Objective\n" + "x".repeat(500);
  const result = runChecker(checker, short);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /PUBLIC case #1/);
});

test("e2e replay of the pre-60ab8cff false positive", () => {
  // Real past bug: before 60ab8cff the checker treated English words such as
  // "timeout" in Section 5 as undeclared functions and rejected a valid plan.
  const past = goldenPlan.replace(
    "| IDLE | `!validateCacheKey(key).ok` |",
    "| IDLE | `timeout(x) > 0` |");
  const current = runChecker(checker, past);
  assert.equal(current.status, 0, "current checker must accept the plan: " + current.stderr);

  const broken = checker
    .replace('        ignore_sec5 = ignore_fn | {"retry", "error", "alert", "timeout", "manual", "none", "null", "void", "abort", "cancel", "fallback", "status"}\n', "")
    .replaceAll("not in ignore_sec5", "not in ignore_fn");
  assert.notEqual(broken, checker, "replay must reconstruct the pre-fix checker");
  const old = runChecker(broken, past);
  assert.equal(old.status, 1, "pre-60ab8cff checker must reject the same plan");
  assert.match(old.stderr, /PRIVATE case #4/);
  assert.match(old.stderr, /\['timeout'\]/);
});

test("the diagnosis aggregates every failed private case with an exact count", () => {
  // Remove the tech-stack keyword and the idempotency keyword at once.
  const bad = goldenPlan
    .replace("src/router.mjs", "router-core")
    .replace("src/lru-shard.mjs", "shard-core")
    .replaceAll("O(1)", "constant")
    .replace("evictTail()", "dropOldest()");
  const result = runChecker(checker, bad);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /\[FAILED_PRIVATE_CASES=/);
  assert.match(result.stderr, /PLAN_PRIVATE_PASSED=\d\/7/);
  assert.match(result.stderr, /SUBFAILS=\d+/);
});

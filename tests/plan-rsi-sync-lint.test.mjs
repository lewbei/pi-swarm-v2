import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkPlanRsiSource, checkRuntimeHash, shouldCheckRuntimeHash, FROZEN_RUNTIME_SHA256, LINT_RULES } from "../scripts/plan-rsi-sync-lint.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const head = readFileSync(path.join(repo, "pi_swarm.mjs"), "utf8");

function replaceOnce(source, needle, replacement, label) {
  const count = source.split(needle).length - 1;
  assert.equal(count, 1, `${label}: expected exactly one occurrence of the fix string, found ${count}`);
  return source.replace(needle, replacement);
}

function replaceFirst(source, needle, replacement, label) {
  const count = source.split(needle).length - 1;
  assert.ok(count >= 1, `${label}: expected at least one occurrence of the fix string, found ${count}`);
  return source.replace(needle, replacement);
}

// Each regression is the exact inverse of a real fix commit. Applying it to the
// current runtime recreates the historical fault without needing git history,
// so this proof runs in the shallow CI checkout.
const regressions = [
  {
    rule: "R1-mode-isolation", fix: "5b57a8a",
    fault: "plan-mode classifier ran in default --mode execute",
    apply: source => replaceFirst(source,
      "const isPlanMode = report.config?.runMode === \"plan\";\n  const planArchetype = isPlanMode ? classifyPlanArchetype(task) : null;",
      "const isPlanMode = report.config?.runMode === \"plan\";\n  const planArchetype = classifyPlanArchetype(task);", "R1"),
  },
  {
    rule: "R2-repair-prompt-parity", fix: "025fdf9d",
    fault: "planner format repair dropped the plan-mode instruction and every check.py rule",
    apply: source => replaceOnce(source,
      "` + adaptiveReplanInstruction + planModePlannerInstruction,\n",
      "`,\n", "R2"),
  },
  {
    rule: "R3-diagnosis-tag", fix: "19f8ad0/aaa4f7b",
    fault: "check.py did not aggregate every PRIVATE counterexample into one diagnosis",
    apply: source => replaceOnce(source,
      'summary_tag = f"[FAILED_PRIVATE_CASES=',
      'summary_tag = f"[FAILED=', "R3"),
  },
  {
    rule: "R4-private-case-count", fix: "19f8ad0",
    fault: "passedChecks count disagreed with the /7 denominator",
    apply: source => replaceOnce(source,
      "passed_priv_count = 7 - len(failed_priv_cases)",
      "passed_priv_count = 6 - len(failed_priv_cases)", "R4"),
  },
  {
    rule: "R5-sec5-stopwords", fix: "60ab8cff",
    fault: "English words were flagged as undeclared Section 5 functions",
    apply: source => replaceOnce(source,
      '        ignore_sec5 = ignore_fn | {"retry", "error", "alert", "timeout", "manual", "none", "null", "void", "abort", "cancel", "fallback", "status"}\n',
      "", "R5").replaceAll("not in ignore_sec5", "not in ignore_fn"),
  },
  {
    rule: "R6-model-block-scoping", fix: "902ebc3a",
    fault: "disputeId/UNKNOWN checks matched across model blocks and caused false positives",
    apply: source => replaceOnce(source,
      "ev_block = re.search(", "ev_block = re.NOTSEARCH(", "R6"),
  },
  {
    rule: "R7-monotonicity-guard", fix: "e702030",
    fault: "R2+ blind rewrites dropped already-passing PLAN.md sections",
    apply: source => replaceOnce(source,
      "const sectionMerged = preservePassingPlanSections(",
      "const sectionMerged = noMonotonicityGuard(", "R7"),
  },
  {
    rule: "R8-failedsec-map", fix: "19f8ad0",
    fault: "FAILED_PRIVATE_CASES section monotonicity map lost a section",
    apply: source => replaceOnce(source,
      "    6: /\\bSection 6\\b/i.test(checkDiag) || failedCaseSet.has(5) || failedCaseSet.has(6),\n",
      "", "R8"),
  },
  {
    rule: "R9-checker-prompt-symbols", fix: "8a44644c/025fdf9d",
    fault: "a checker rule named a function the planner instruction never mentioned",
    apply: source => replaceOnce(source,
      'required_dispute_fns = ["processWebhook", "evaluateEvidence", "approveDraft", "submitEvidence", "reconcileSubmission"]',
      'required_dispute_fns = ["processWebhook", "evaluateEvidence", "approveDraft", "submitEvidence", "reconcileSubmission", "ghostFunction"]',
      "R9"),
  },
];

test("plan-rsi sync lint passes on the frozen runtime at HEAD", () => {
  const result = checkPlanRsiSource(head);
  assert.deepEqual(result.violations, [], `HEAD drifted: ${JSON.stringify(result.violations)}`);
  assert.equal(result.ok, true);
  assert.ok(result.regions.checker > 1000, "checker region extracted");
  assert.ok(result.regions.preserve > 1000, "preserve region extracted");
});

test("frozen-runtime guard pins the branch baseline", () => {
  assert.equal(checkRuntimeHash(head).ok, true, "HEAD runtime bytes must match the pin");
  assert.equal(checkRuntimeHash(head).expected, FROZEN_RUNTIME_SHA256);
});

test("frozen-runtime guard catches a silent runtime edit", () => {
  // A later session appending one byte is exactly the class of change the
  // acceptance pilot contract forbids; the guard must reject it.
  const edited = Buffer.from(head + "\n// silent edit\n");
  const result = checkRuntimeHash(edited);
  assert.equal(result.ok, false);
  assert.notEqual(result.actual, result.expected);
});

test("--source at the repo runtime cannot bypass the frozen-runtime hash", () => {
  const runtimePath = path.join(repo, "pi_swarm.mjs");
  assert.equal(shouldCheckRuntimeHash(runtimePath, runtimePath), true,
    "pointing --source at the runtime must still hash-check");
  assert.equal(shouldCheckRuntimeHash("/tmp/opencode/pi-before-025fdf9d.mjs", runtimePath), false,
    "a genuine historical snapshot must skip the hash");
});

test("every declared lint rule has a replayable historical fault", () => {
  const covered = new Set(regressions.map(item => item.rule));
  assert.deepEqual([...LINT_RULES].sort(), [...covered].sort());
});

for (const regression of regressions) {
  test(`${regression.rule} catches the pre-${regression.fix} fault`, () => {
    const broken = regression.apply(head);
    assert.notEqual(broken, head, "regression must change the source");
    const result = checkPlanRsiSource(broken);
    const fired = result.violations.map(item => item.rule);
    assert.ok(fired.includes(regression.rule),
      `${regression.rule} did not fire on "${regression.fault}"; fired: ${JSON.stringify(fired)}`);
    assert.equal(result.ok, false);
  });
}

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtimePath = path.join(repo, "pi_swarm.mjs");

// Branch baseline at PR 1 (a76c995). This is the working-tree runtime bytes,
// not the stale historical baseline 4ec380ac recorded in CLOUD_HANDOFF.md.
// The pilot contract freezes pi_swarm.mjs; pinning its hash makes that rule
// executable instead of prose. Update this pin only in a reviewed commit that
// deliberately authorizes a runtime change, with the reason in that commit.
export const FROZEN_RUNTIME_SHA256 = "a801739f0ce89a7a3e38d64fc2f3903dbb19dc80cf041b4f8e21432dd4df5bd0";

export function checkRuntimeHash(bytes) {
  const actual = createHash("sha256").update(bytes).digest("hex");
  return { ok: actual === FROZEN_RUNTIME_SHA256, actual, expected: FROZEN_RUNTIME_SHA256 };
}

// Historical snapshots are different bytes on purpose, so the hash is skipped
// there. Pointing --source at the repo runtime itself must NOT bypass it.
export function shouldCheckRuntimeHash(sourcePath, runtime = runtimePath) {
  return path.resolve(sourcePath) === path.resolve(runtime);
}

export const LINT_RULES = [
  "R1-mode-isolation", "R2-repair-prompt-parity", "R3-diagnosis-tag",
  "R4-private-case-count", "R5-sec5-stopwords", "R6-model-block-scoping",
  "R7-monotonicity-guard", "R8-failedsec-map", "R9-checker-prompt-symbols",
];

function region(source, startAnchor, endAnchor, label) {
  const start = source.indexOf(startAnchor);
  if (start < 0) return null;
  const end = endAnchor ? source.indexOf(endAnchor, start + startAnchor.length) : source.length;
  if (end < 0) return null;
  return { text: source.slice(start, end), start, label };
}

function collectFailPrivIndices(checker) {
  const indices = new Set();
  for (const match of checker.matchAll(/\bfail_priv\(\s*(\d+)\s*,/g)) indices.add(Number(match[1]));
  return indices;
}

function countCallSites(source, name) {
  return [...source.matchAll(new RegExp("\\b" + name + "\\s*\\(", "g"))].length;
}

export function checkPlanRsiSource(source) {
  const violations = [];
  const add = (rule, message) => violations.push({ rule, message });

  const checkerReg = region(source, "const PLAN_RSI_CHECK_PY_SOURCE = `", "\n`;", "PLAN_RSI_CHECK_PY_SOURCE");
  const instructionReg = region(source, "const planModePlannerInstruction = isPlanMode", "const plannerTools", "planModePlannerInstruction");
  const initialReg = region(source, "const initialPrompt =", "if (extraGuidance)", "initialPrompt");
  const repairReg = region(source, "const repairPrompt = [", "const repairLabel", "repairPrompt");
  const preserveReg = region(source, "export function preservePassingPlanSections", "export async function normalizeQuotedDeliverables", "preservePassingPlanSections");

  const checker = checkerReg?.text ?? "";
  const instruction = instructionReg?.text ?? "";
  const initial = initialReg?.text ?? "";
  const repair = repairReg?.text ?? "";
  const preserve = preserveReg?.text ?? "";

  // R1: default --mode execute must not run the plan-mode classifier.
  if (!/const planArchetype = isPlanMode \? classifyPlanArchetype\(task\) : null;/.test(source)
    || !/const isPlanMode = report\.config\?\.runMode === "plan";/.test(source)
    || /const planArchetype = classifyPlanArchetype\(task\);/.test(source)) {
    add("R1-mode-isolation", "plan-mode classifier must be gated behind isPlanMode so default --mode execute stays untouched; fix 5b57a8a (strictly scope plan changes to runMode === 'plan')");
  }

  // R2: the format-repair prompt must carry the same plan rules as the initial prompt.
  if (!/planModePlannerInstruction/.test(initial) || !/adaptiveReplanInstruction/.test(initial)
    || !/planModePlannerInstruction/.test(repair) || !/adaptiveReplanInstruction/.test(repair)) {
    add("R2-repair-prompt-parity", "both planner prompts must append planModePlannerInstruction + adaptiveReplanInstruction; fix 025fdf9d (preserve the instruction in planner format repair, or an R2 repair drops every check.py rule)");
  }

  // R3: the checker diagnosis tag must be emitted and consumed by both JS readers.
  if (!/\[FAILED_PRIVATE_CASES=/.test(checker) || !/PLAN_PRIVATE_PASSED=/.test(checker) || !/SUBFAILS=/.test(checker)
    || !/\[FAILED_PRIVATE_CASES=/.test(preserve) || !/const planPrivMatch/.test(source)) {
    add("R3-diagnosis-tag", "check.py must emit [FAILED_PRIVATE_CASES=...; PLAN_PRIVATE_PASSED=.../7; SUBFAILS=...] and preservePassingPlanSections + planPrivMatch must parse it; fix 19f8ad0/aaa4f7b (aggregate every PRIVATE counterexample so one R2 turn repairs all gaps)");
  }

  // R4: the private-case count, its /7 denominator and PASS 10/10 must agree.
  const indices = collectFailPrivIndices(checker);
  const expected = [0, 1, 2, 3, 4, 5, 6];
  if (expected.some(index => !indices.has(index)) || indices.size !== 7
    || !/PLAN_PRIVATE_PASSED=\{\w+\}\/7/.test(checker)
    || !/passed_priv_count = 7 - len\(failed_priv_cases\)/.test(checker)
    || !/PASS 10\/10 \(3 public \+ 7 private\)/.test(checker)) {
    add("R4-private-case-count", "the 7 fail_priv cases, the /7 denominator, passed_priv_count and PASS 10/10 must agree; fix 19f8ad0 (exact passedChecks count)");
  }

  // R5: Section 5 function names must be filtered through the English-word stopword set.
  if (!/ignore_sec5 = ignore_fn \| \{/.test(checker) || !/not in ignore_sec5/.test(checker)
    || /sec5_fns\s*=\s*\{name for[\s\S]{0,200}not in ignore_fn\b/.test(checker)) {
    add("R5-sec5-stopwords", "Section 5 function extraction must filter through ignore_sec5, not ignore_fn; fix 60ab8cff (English words like 'error'/'timeout' were flagged as undeclared functions)");
  }

  // R6: model-field checks must be scoped to their own model block.
  if (!/ev_block = re\.search\(/.test(checker) || !/sub_block = re\.search\(/.test(checker)
    || /evidencerecord\[\\s\\S\]\{0,400\}\?disputeid/.test(checker)
    || /submissionattempt\[\\s\\S\]\{0,400\}\?unknown/.test(checker)) {
    add("R6-model-block-scoping", "EvidenceRecord.disputeId and SubmissionAttempt.UNKNOWN must use ev_block/sub_block regexes, not unbounded proximity matches; fix 902ebc3a (cross-model-block false positives)");
  }

  // R7: the R2+ monotonicity guard must be defined AND called.
  if (!/export function preservePassingPlanSections/.test(source)
    || countCallSites(source, "preservePassingPlanSections") < 2) {
    add("R7-monotonicity-guard", "preservePassingPlanSections must be exported and called on R2+ rewrites; fix e702030 (blind rewrites dropped already-passing sections)");
  }

  // R8: the private-case to section map must cover all sections and all cases.
  const failedSecKeys = [...preserve.matchAll(/^\s*([1-6]):/gm)].map(match => Number(match[1]));
  const mappedCases = new Set([...preserve.matchAll(/failedCaseSet\.has\((\d+)\)/g)].map(match => Number(match[1])));
  if ([1, 2, 3, 4, 5, 6].some(key => !failedSecKeys.includes(key))
    || expected.some(index => !mappedCases.has(index))) {
    add("R8-failedsec-map", "the failedSec map must cover sections 1..6 and private cases 0..6; fix 19f8ad0 (FAILED_PRIVATE_CASES section monotonicity)");
  }

  // R9: derive the required lifecycle functions from the checker and require them in the planner prompt.
  const requiredFnsLine = /required_dispute_fns = \[([^\]]+)\]/.exec(checker);
  const requiredFns = requiredFnsLine
    ? [...requiredFnsLine[1].matchAll(/"([A-Za-z][A-Za-z0-9_]*)"/g)].map(match => match[1])
    : [];
  const missingFns = requiredFns.filter(name => !instruction.includes(name));
  if (!requiredFnsLine || requiredFns.length === 0 || missingFns.length > 0) {
    add("R9-checker-prompt-symbols", `every name in required_dispute_fns must also appear in planModePlannerInstruction; missing ${JSON.stringify(missingFns)}. Derive both from one rule table; fix 8a44644c/025fdf9d (checker rule added without a matching planner instruction)`);
  }

  return { ok: violations.length === 0, violations, regions: {
    checker: checker.length, instruction: instruction.length, initial: initial.length,
    repair: repair.length, preserve: preserve.length } };
}

export function lintCli(argv = process.argv.slice(2)) {
  let sourcePath = runtimePath;
  let checkHash = true;
  if (argv.length === 2 && argv[0] === "--source") {
    sourcePath = path.resolve(argv[1]);
    checkHash = shouldCheckRuntimeHash(sourcePath);
  } else if (argv.length !== 0) {
    process.stderr.write("Usage: node scripts/plan-rsi-sync-lint.mjs [--source PATH]\n");
    return { exitCode: 2, result: null };
  }
  const bytes = readFileSync(sourcePath);
  const source = bytes.toString("utf8");
  const result = checkPlanRsiSource(source);
  const hash = checkHash ? checkRuntimeHash(bytes) : null;
  if (hash && !hash.ok) {
    result.violations.unshift({ rule: "R0-frozen-runtime",
      message: `pi_swarm.mjs sha256 is ${hash.actual}, expected frozen ${FROZEN_RUNTIME_SHA256}; the acceptance pilot contract forbids runtime edits (AGENTS.md, CLOUD_HANDOFF.md, CONTRACT.md). Fix: revert the runtime byte change. Only a separately reviewed commit that intentionally reauthorizes the runtime may update FROZEN_RUNTIME_SHA256 in scripts/plan-rsi-sync-lint.mjs with its reason.` });
    result.ok = false;
  }
  if (result.ok) {
    const hashNote = checkHash ? " + frozen-runtime hash" : " (historical snapshot, hash skipped)";
    process.stdout.write(`plan-rsi sync lint PASS (${LINT_RULES.length} source rules${hashNote}) on ${sourcePath}\n`);
  } else {
    for (const violation of result.violations) {
      process.stderr.write(`${violation.rule}: ${violation.message}\n`);
    }
    process.stderr.write(`plan-rsi sync lint FAIL: ${result.violations.length} rule(s) drifted\n`);
  }
  return { exitCode: result.ok ? 0 : 1, result };
}

if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href) {
  process.exitCode = lintCli().exitCode;
}

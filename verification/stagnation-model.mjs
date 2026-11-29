// Explicit-state model of the branch revision loop in pi_swarm.mjs.
//
// Covered code (read these before changing this file):
//   repeatedProgress(history)          pi_swarm.mjs (exported helper)
//   stagnationState(revision)          the high-water key used by the gate
//   highWaterPassedChecks computation  pi_swarm.mjs (revision scoring)
//   stagnationHistory.push + cap       both branch loops
//   stagnation / ceiling gate          both branch loops
//
// progressState now also records currentPassedChecks and progressTrend for
// diagnostics. The gate deliberately uses stagnationState, so this model still
// describes the gate projection rather than the richer diagnostic history.
//
// The model abstracts checks.status, verdict.decision, worker/verifier status
// and failureStage as constants. It models the one field commit cdd91d5
// changed: the passedChecks value folded into progressState. Everything else
// is held fixed because cdd91d5 did not touch it. The loop order, the 8-entry
// progressHistory cap, the stagnantExpansionCount reset, and the ordering of
// the STAGNATED test before the maxExpansions test are transcribed from the
// runtime above.
//
// Past bug (cdd91d5): progressState used the current revision's passedChecks.
// A regressed R2 (fewer passes than R1) produced a *new* progress state, so
// repeatedProgress never fired, stagnantExpansionCount stayed 0, and the
// branch looped to R3..R6 and ended INTERRUPTED at the expansion ceiling. The
// fix tracks a monotonic high-water mark so a regression repeats a prior state.

export function repeatedProgress(history) {
  for (let period = 1; period <= Math.floor(history.length / 2); period++) {
    if (history.slice(-period).every((value, index) => value === history[history.length - 2 * period + index])) return true;
  }
  return false;
}

// fixed=true reproduces pi_swarm.mjs after cdd91d5 (highWaterPassedChecks).
// fixed=false reproduces the pre-cdd91d5 projection (raw passedChecks).
// artifactKey=true reproduces a second live defect: an llm_judge_reject key
// that carries a fresh artifact hash on every revision, so no state repeats.
export function progressState(passedChecks, highWater, fixed, { artifactKey = false, artifactId = null,
  exitCodeKey = false, exitCode = null, stageKey = false, failureStage = null } = {}) {
  return JSON.stringify({
    checks: "FAIL", decision: "REJECT", workerFailed: false, verifierFailed: false,
    passedChecks: fixed ? highWater : passedChecks,
    failureStage: stageKey ? failureStage : "checks",
    ...(artifactKey ? { reviewedArtifact: artifactId } : {}),
    ...(exitCodeKey ? { exitCode } : {}),
  });
}

export function highWaterOf(previous, current) {
  return previous === null || current > previous ? current : previous;
}

function isNonImproving(sequence) {
  // No strict improvement after the first revision: every later value is at or
  // below the running high-water mark. This is the regressed-R2 shape.
  let high = null;
  for (let i = 0; i < sequence.length; i++) {
    if (i > 0 && sequence[i] > high) return false;
    high = highWaterOf(high, sequence[i]);
  }
  return true;
}

// Returns the terminal status and the expansion at which the branch stopped.
// Mirrors pi_swarm.mjs:7735-7766 exactly for the modelled state fields.
export function simulate(sequence, fixed, { maxExpansions = 6, maxStagnantExpansions = 2,
  artifactKey = false, exitCodeKey = false, stageKey = false } = {}) {
  const stagnationHistory = [];
  let high = null;
  let stagnantExpansionCount = 0;
  for (let expansion = 1; expansion <= sequence.length && expansion <= maxExpansions; expansion++) {
    high = highWaterOf(high, sequence[expansion - 1]);
    stagnationHistory.push(progressState(sequence[expansion - 1], high, fixed, { artifactKey,
      artifactId: artifactKey ? `artifact-${expansion}` : null, exitCodeKey, exitCode: exitCodeKey ? expansion : null,
      stageKey, failureStage: stageKey ? `stage-${expansion}` : null }));
    if (stagnationHistory.length > 8) stagnationHistory.shift();
    const repeated = repeatedProgress(stagnationHistory);
    stagnantExpansionCount = repeated ? stagnantExpansionCount + 1 : 0;
    if (stagnantExpansionCount >= maxStagnantExpansions) {
      return { status: "STAGNATED", at: expansion, history: [...stagnationHistory] };
    }
    if (expansion === maxExpansions) {
      return { status: "INTERRUPTED", at: expansion, history: [...stagnationHistory] };
    }
  }
  return { status: "UNTERMINATED", at: sequence.length, history: [...stagnationHistory] };
}

// Enumerate every bounded sequence over the alphabet and check the property:
// a non-improving revision sequence must reach STAGNATED before the expansion
// ceiling, so a regression cannot extend the branch to R3..R6.
export function explore({ alphabet = [0, 1, 2, 3], maxExpansions = 6,
  maxStagnantExpansions = 2, fixed = true, artifactKey = false, exitCodeKey = false, stageKey = false } = {}) {
  let checked = 0;
  let shortest = null;
  const sequences = [[]];
  while (sequences.length) {
    const prefix = sequences.pop();
    if (prefix.length === maxExpansions) {
      checked++;
      if (isNonImproving(prefix)) {
        const result = simulate(prefix, fixed, { maxExpansions, maxStagnantExpansions, artifactKey, exitCodeKey, stageKey });
        if (result.status !== "STAGNATED" && (!shortest || result.at < shortest.at)) {
          shortest = { sequence: prefix, status: result.status, at: result.at, history: result.history };
        }
      }
      continue;
    }
    for (const value of alphabet) sequences.push([...prefix, value]);
  }
  return { checked, fixed, artifactKey, exitCodeKey, stageKey, maxExpansions, maxStagnantExpansions,
    violated: shortest !== null, shortestCounterexample: shortest };
}

// Keep the model in step with the code. If the runtime changes any expression
// the model transcribes, this returns a violation and the next agent must
// re-read the covered code before trusting the model again.
export function verifyModelSync(source) {
  const required = [
    "for (let period = 1; period <= Math.floor(history.length / 2); period++)",
    "passedChecks: revision.sprReward.highWaterPassedChecks ?? revision.sprReward.passedChecks",
    "failureStage: revision.sprReward.highWaterStage ?? revision.sprReward.failureStage",
    "const improvedHighWater = prevHighWater === null || baseSpr.passedChecks > prevHighWater",
    "const highWaterPassedChecks = improvedHighWater ? baseSpr.passedChecks : prevHighWater",
    "const highWaterStage = improvedHighWater\n    ? baseSpr.failureStage\n    : (prevRev?.sprReward?.highWaterStage ?? prevRev?.sprReward?.failureStage ?? baseSpr.failureStage);",
    "const repeated = repeatedProgress(branch.stagnationHistory)",
    "if (branch.stagnantExpansionCount >= maxStagnantExpansions)",
    "if (expansion === maxExpansions)",
  ];
  // A per-revision artifact hash in the gate key makes every llm_judge_reject
  // revision a new state. The high-water fix cannot work while it is present.
  const forbidden = ["reviewedArtifact: revision.artifactSha256",
    "exitCode: revision.checks.status === \"FAIL\""];
  const missing = required.filter(expression => !source.includes(expression));
  const forbiddenPresent = forbidden.filter(expression => source.includes(expression));
  const modelMatches = repeatedProgress.toString().includes(required[0]);
  return { ok: missing.length === 0 && forbiddenPresent.length === 0 && modelMatches,
    missing, forbiddenPresent, modelMatches };
}

export function modelCli() {
  const fixed = explore({ fixed: true });
  const buggy = explore({ fixed: false });
  const artifact = explore({ fixed: true, artifactKey: true });
  const exitCode = explore({ fixed: true, exitCodeKey: true });
  const stage = explore({ fixed: true, stageKey: true });
  const lines = [
    `stagnation model: enumerated ${fixed.checked} non-improving sequences of length ${fixed.maxExpansions}`,
    `fixed projection (post-cdd91d5): ${fixed.violated ? "INVARIANT VIOLATED" : "invariant holds"}`,
    `buggy projection (pre-cdd91d5): ${buggy.violated ? "INVARIANT VIOLATED" : "invariant holds"}`,
    `artifact projection (reviewedArtifact in gate key): ${artifact.violated ? "INVARIANT VIOLATED" : "invariant holds"}`,
    `exit-code projection (varying nonzero exitCode in gate key): ${exitCode.violated ? "INVARIANT VIOLATED" : "invariant holds"}`,
    `stage projection (varying failureStage in gate key): ${stage.violated ? "INVARIANT VIOLATED" : "invariant holds"}`,
  ];
  if (buggy.shortestCounterexample) {
    lines.push(`shortest counterexample: passedChecks = [${buggy.shortestCounterexample.sequence.join(", ")}]`);
    lines.push(`  terminal ${buggy.shortestCounterexample.status} at expansion ${buggy.shortestCounterexample.at}; this is the R3..R6 loop fixed by cdd91d5`);
  }
  if (artifact.shortestCounterexample) {
    lines.push(`artifact counterexample: terminal ${artifact.shortestCounterexample.status} at expansion ${artifact.shortestCounterexample.at}`);
    lines.push("  every judge rejection carries a fresh artifact hash, so no gate state repeats");
  }
  if (exitCode.shortestCounterexample) {
    lines.push(`exit-code counterexample: terminal ${exitCode.shortestCounterexample.status} at expansion ${exitCode.shortestCounterexample.at}`);
    lines.push("  every failed revision carries a fresh nonzero exit code, so no gate state repeats");
  }
  if (stage.shortestCounterexample) {
    lines.push(`stage counterexample: terminal ${stage.shortestCounterexample.status} at expansion ${stage.shortestCounterexample.at}`);
    lines.push("  every failed revision carries a fresh failure stage, so no gate state repeats");
  }
  process.stdout.write(lines.join("\n") + "\n");
  const ok = !fixed.violated && buggy.violated && artifact.violated && exitCode.violated && stage.violated;
  if (!ok) process.stderr.write("model check FAILED: fixed must pass and all four broken projections must fail\n");
  return { ok, fixed, buggy, artifact, exitCode, stage };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  process.exitCode = modelCli().ok ? 0 : 1;
}

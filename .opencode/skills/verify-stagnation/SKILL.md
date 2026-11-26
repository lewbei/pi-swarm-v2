---
name: Verify branch stagnation model
description: Check that a regressed revision cannot loop a branch to the expansion ceiling. Use before changing progressState, repeatedProgress, highWaterPassedChecks, progressHistory, or the branch-loop stagnation/ceiling gates in pi_swarm.mjs, and whenever those lines change in a commit.
---

# Verify branch stagnation

## What it checks

One property, one harm, in plain words:

- **Property.** A branch whose measured progress never improves past its best earlier value must stagnate before it reaches the expansion ceiling.
- **Harm if broken.** A regressed R2 revision produces a fresh progress state, so `repeatedProgress` never fires. The branch keeps spending expansions R3..R6 on a problem it already failed and ends `INTERRUPTED` at `maximum_expansions_reached_after_evaluation`. Commit `cdd91d5` fixed exactly this by tracking `highWaterPassedChecks`.

The checker enumerates every length-6 sequence of `passedChecks` over `{0,1,2,3}` (4096 sequences) and simulates the branch loop for two projections: the current fixed code and the pre-`cdd91d5` broken code. It passes only when the fixed projection holds the invariant and the broken projection violates it. A pass covers the bounded model, not the whole runtime.

## Run it

```
node verification/stagnation-model.mjs
node --test tests/stagnation-model.test.mjs
```

Both need only the repo's pinned Node. No Java, TLA+, Docker, Pi SDK, credentials, or network. The CI job `lesson-gates` in `.github/workflows/lesson-gates.yml` runs both through `node scripts/verify-lesson-gates.mjs`.

A passing run prints `fixed projection ... invariant holds` and `buggy projection ... INVARIANT VIOLATED` with a shortest counterexample such as `passedChecks = [3, 3, 2, 3, 3, 1]`. Read that as: the worker passed 3, 3, 2, 3, 3, 1 checks in successive revisions, never beat its best of 3, and still ran to expansion 6 instead of stagnating.

## True to the code

`verification/stagnation-model.mjs` transcribes these exact runtime lines:

| Model piece | Runtime location |
|---|---|
| `repeatedProgress` | `pi_swarm.mjs` (unchanged) |
| `stagnationState` | the gate key, formerly the body of `progressState` |
| `progressState` | adds `currentPassedChecks`, `highWaterPassedChecks` and `progressTrend` for diagnostics only |
| `highWaterPassedChecks` computation | `pi_swarm.mjs` (revision scoring) |
| `stagnationHistory.push` and 8-entry cap | both branch loops |
| stagnation count and ceiling gate | both branch loops |

The model holds `checks.status`, `verdict.decision`, worker/verifier status and `failureStage` constant. It describes `stagnationState`, the projection the gate reads. `progressState` now adds current-progress detail for diagnostics but does not enter the gate. `verifyModelSync(source)` fails if any transcribed expression disappears from `pi_swarm.mjs`.

## Tell a real bug from a modeling error

- If `node verification/stagnation-model.mjs` fails with `fixed projection (post-cdd91d5): INVARIANT VIOLATED`, read the shortest counterexample as a revision sequence and check the real loop at `pi_swarm.mjs:7756-7766` against the model's `simulate`. A real bug means the code lets a non-improving sequence reach the ceiling. Do not weaken the property or the alphabet to make it pass.
- If `verifyModelSync` fails, the runtime changed. Re-read the table above, update the model to the new code, then move the sync commit forward below.
- If only `repeatedProgress matches the runtime algorithm` fails, the model's period logic drifted from `pi_swarm.mjs:6242-6247`. Fix the model, not the code.

## Prove it before you hand off

Follow this once after any change to the covered code:

1. Run both commands above on the unchanged tree. They must pass.
2. Break the real property on a scratch copy: remove `highWaterPassedChecks ??` from `stagnationState` so `passedChecks` is the raw current value. `tests/stagnation-model.test.mjs` does this in memory and asserts `verifyModelSync` fails. It must fail.
3. Drop the scratch change. Confirm both commands pass again.
4. Report the counterexample in code words, not as a bare model result.

Read every TLA+ result with the pstack `/statechart` skill, which draws invariant violations as the shortest path. This model is a plain-Node explicit-state checker, so `/statechart` does not apply to it; the printed sequence is the path.

## Coverage record

- Covered files and functions: `pi_swarm.mjs` `repeatedProgress`, `stagnationState`, `highWaterPassedChecks` computation, `stagnationHistory`, the stagnation and `maxExpansions` gates. `progressState` is a diagnostic wrapper outside the gate.
- Model: `verification/stagnation-model.mjs`. Proof: `tests/stagnation-model.test.mjs`.
- Bounds: sequences of length 6 over 4 `passedChecks` values; `maxExpansions = 6`, `maxStagnantExpansions = 2`; single branch; other progress-state fields held constant.
- The property is parameter-sensitive, not universal. It holds for the runtime-valid pairs `(2,1) (3,1) (3,2) (6,1) (6,2)`, but the fixed projection also fails at `(maxExpansions=2, maxStagnantExpansions=2)`: two expansions cannot both repeat twice. Only claim the invariant inside the documented bounds.
- The modelled `passedChecks` field enters `stagnationState` only when `PI_SWARM_SDK_MODULE` is unset and there is no criteria catalog. Pilot invocations that set `PI_SWARM_SDK_MODULE` omit the field, so the `cdd91d5` fix is moot there. The model covers the ordinary non-SDK path only.
- Left out: worker/verifier execution failures, `UNKNOWN` checks, criteria catalogs, multi-tree replanning, provider retries, SDK-module runs, and the acceptance/champion gates.
- Sync point: corrected V2 working tree, runtime SHA-256 `2bb08f1090b45887c137bc3a8988e864cb9fcc98a2f2d758c6c6b4b33db21d65`. Both commands were re-run after the `stagnationState` split and passed. Move this forward only after you re-run both commands and confirm the model still describes the current code.

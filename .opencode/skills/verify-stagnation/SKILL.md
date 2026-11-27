---
name: Verify branch stagnation model
description: Check that a regressed revision cannot loop a branch to the expansion ceiling. Use before changing progressState, repeatedProgress, highWaterPassedChecks, progressHistory, or the branch-loop stagnation/ceiling gates in pi_swarm.mjs, and whenever those lines change in a commit.
---

# Verify branch stagnation

## What it checks

One property, one harm, in plain words:

- **Property.** A branch whose measured progress never improves past its best earlier value must stagnate before it reaches the expansion ceiling.
- **Harm if broken.** A regressed R2 revision produces a fresh progress state, so `repeatedProgress` never fires. The branch keeps spending expansions R3..R6 on a problem it already failed and ends `INTERRUPTED` at `maximum_expansions_reached_after_evaluation`. Commit `cdd91d5` fixed exactly this by tracking `highWaterPassedChecks`.

There are two checks. The TLA+ model is authoritative when step ordering or the gate projection is in question. The plain-Node checker is a fast precheck that needs no Java.

## The authoritative TLA+ check

Invoke the pstack `/statechart` skill by name to run and read the TLA+ check. Do not copy any `/statechart` command, flag, script path, or Java or JAR path into this skill.

The spec files live in the repo:

- `verification/stagnation-gate/Stagnation.tla` is the model.
- `verification/stagnation-gate/Fixed.cfg` sets `Hold = TRUE` for the current code.
- `verification/stagnation-gate/Buggy.cfg` sets `Hold = FALSE` for the pre-`cdd91d5` negative control.
- `verification/stagnation-gate/view.mjs` supplies the reader labels.

A real result must show `Fixed.cfg` passing all invariants and `Buggy.cfg` breaking `NoCeilingBeforeStagnation`. The shortest path runs from Revision 1 through repeated non-improving revisions to the expansion ceiling, ending `INTERRUPTED`. For the historical input `1,0,0,1,0,0` the ceiling is reached at expansion 6.

## Fast precheck

```
node verification/stagnation-model.mjs
node --test tests/stagnation-model.test.mjs
node verification/stagnation-gate/check-sync.mjs
```

All three need only the repo's pinned Node. No Java, TLA+, Docker, Pi SDK, credentials, or network. The CI job `lesson-gates` in `.github/workflows/lesson-gates.yml` runs the first two through `node scripts/verify-lesson-gates.mjs`.

`check-sync.mjs` fails when a transcribed expression disappears from `pi_swarm.mjs`. It reads the repo copy by default and accepts a different path as its first argument. Passing it with a scratch path is how the skill proves the gate can catch a break. The exact demonstration is below under "Prove it before you hand off".

A passing model run prints `fixed projection ... invariant holds` and `buggy projection ... INVARIANT VIOLATED` with a shortest counterexample such as `passedChecks = [3, 3, 2, 3, 3, 1]`. Read that as: the worker passed 3, 3, 2, 3, 3, 1 checks in successive revisions, never beat its best of 3, and still ran to expansion 6 instead of stagnating.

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

- If `node verification/stagnation-model.mjs` fails with `fixed projection (post-cdd91d5): INVARIANT VIOLATED`, read the shortest counterexample as a revision sequence and check both branch loops in `pi_swarm.mjs` against the model's `simulate`. The loop that computes `repeatedProgress(branch.stagnationHistory)` must test stagnation before it tests the expansion ceiling. A real bug means the code lets a non-improving sequence reach the ceiling. Do not weaken the property or the alphabet to make it pass.
- If `check-sync.mjs` fails, the runtime changed. Re-read the table above, update `verification/stagnation-model.mjs` and `verification/stagnation-gate/Stagnation.tla` to the new code, then move the sync point forward below.
- If only `repeatedProgress matches the runtime algorithm` fails, the model's period logic drifted from the runtime `repeatedProgress` helper. Fix the model, not the code.

## Prove it before you hand off

Follow this once after any change to the covered code:

1. Run all three commands above on the unchanged tree. They must pass.
2. Run the authoritative TLA+ check through `/statechart` and confirm the result described above: `Fixed.cfg` passes every invariant and `Buggy.cfg` breaks `NoCeilingBeforeStagnation` with the shortest path from Revision 1 to the expansion ceiling ending `INTERRUPTED`.
3. Prove the sync gate can catch a break on a scratch copy outside the repo. Copy `pi_swarm.mjs` to `/tmp/opencode/stagnation-scratch/pi_swarm.scratch.mjs`. Replace `passedChecks: revision.sprReward.highWaterPassedChecks ?? revision.sprReward.passedChecks` with `passedChecks: revision.sprReward.passedChecks`. Run `node verification/stagnation-gate/check-sync.mjs /tmp/opencode/stagnation-scratch/pi_swarm.scratch.mjs` and expect `sync FAILED` with the highWater expression listed as missing. Then delete the scratch directory.
4. Drop the scratch change. Confirm all three commands pass again.
5. Report the counterexample in code words, not as a bare model result.

The `/statechart` skill applies to the TLA+ model, not to the plain-Node checker. The plain-Node checker prints the sequence, and that printed sequence is the path.

## Coverage record

- Covered files and functions: `pi_swarm.mjs` `repeatedProgress`, `stagnationState`, `highWaterPassedChecks` computation, `stagnationHistory`, the stagnation and `maxExpansions` gates. `progressState` is a diagnostic wrapper outside the gate.
- Model: `verification/stagnation-model.mjs`. Proof: `tests/stagnation-model.test.mjs`.
- Formal model: `verification/stagnation-gate/Stagnation.tla` with `Fixed.cfg` (`Hold = TRUE`) and `Buggy.cfg` (`Hold = FALSE`), reader labels in `verification/stagnation-gate/view.mjs`, and the sync gate `verification/stagnation-gate/check-sync.mjs`.
- Bounds: sequences of length 6 over 4 `passedChecks` values; `maxExpansions = 6`, `maxStagnantExpansions = 2`; single branch; other progress-state fields held constant.
- The property is parameter-sensitive, not universal. It holds for the runtime-valid pairs `(2,1) (3,1) (3,2) (6,1) (6,2)`, but the fixed projection also fails at `(maxExpansions=2, maxStagnantExpansions=2)`: two expansions cannot both repeat twice. Only claim the invariant inside the documented bounds.
- The modelled `passedChecks` field enters `stagnationState` only when `PI_SWARM_SDK_MODULE` is unset and there is no criteria catalog. Pilot invocations that set `PI_SWARM_SDK_MODULE` omit the field, so the `cdd91d5` fix is moot there. The model covers the ordinary non-SDK path only.
- Left out: worker/verifier execution failures, `UNKNOWN` checks, criteria catalogs, multi-tree replanning, provider retries, SDK-module runs, and the acceptance/champion gates.
- Sync point: current runtime SHA-256 `923ea92c34caec8d3aa737c3f15dc6f68e73a9e55224cc4f31a1181ebe45413e`. The `pi_swarm.mjs` bytes did not change when the formal verification was added. Re-run all three commands and the TLA+ check before moving this forward, and confirm the model still describes the current code.

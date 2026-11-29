---
name: Verify branch stagnation model
description: Check that a regressed revision cannot loop a branch to the expansion ceiling. Use before changing progressState, repeatedProgress, highWaterPassedChecks, progressHistory, or the branch-loop stagnation/ceiling gates in pi_swarm.mjs, and whenever those lines change in a commit.
---

# Verify branch stagnation

## What it checks

One property, one harm, in plain words:

- **Property.** A branch whose measured progress never improves past its best earlier value must stagnate before it reaches the expansion ceiling.
- **Harm if broken.** A regressed R2 revision produces a fresh progress state, so `repeatedProgress` never fires. The branch keeps spending expansions R3..R6 on a problem it already failed and ends `INTERRUPTED` at `maximum_expansions_reached_after_evaluation`. Commit `cdd91d5` fixed exactly this by tracking `highWaterPassedChecks`.

There are three layers. The TLA+ models are authoritative for step ordering. The runtime behavioral harness is authoritative for high-water dataflow because it executes the real reward and gate-key functions. The plain-Node model is the fast projection precheck. All three need to agree.

Four defects are guarded. The first is the pre-`cdd91d5` raw `passedChecks` projection. The second is a per-revision artifact hash: `stagnationState` used to add `reviewedArtifact: revision.artifactSha256` on an `llm_judge_reject`, so six repeated judge rejections produced six different gate keys. The third is a varying nonzero `exitCode`, which made every failed revision a fresh key even when no measured progress changed. The fourth is a varying `failureStage` caused by dropping high-water stage propagation. The artifact hash and exit code were removed from the gate key; artifact, exit-code and stage variations remain negative controls in the Node model.

## The authoritative TLA+ check

Invoke the pstack `/statechart` skill by name to run and read the TLA+ check. Do not copy any `/statechart` command, flag, script path, or Java or JAR path into this skill.

The spec files live in the repo. Run both models.

- `verification/stagnation-gate/Stagnation.tla` models the high-water projection. `Fixed.cfg` sets `Hold = TRUE` for the current code. `Buggy.cfg` sets `Hold = FALSE` for the pre-`cdd91d5` negative control.
- `verification/stagnation-gate/StagnationArtifact.tla` models repeated judge rejection. `ArtifactFixed.cfg` sets `IncludeArtifact = FALSE` for the current code. `ArtifactBuggy.cfg` sets `IncludeArtifact = TRUE` for the live defect before its fix.
- `verification/stagnation-gate/view.mjs` supplies the reader labels for the first model.

A real result must show both fixed configs passing all invariants and both buggy configs breaking `NoCeilingBeforeStagnation`. Each shortest path runs from Revision 1 through repeated non-improving revisions to the expansion ceiling, ending `INTERRUPTED`. The high-water bug path uses input `1,0,0,1,0,0`; the artifact bug path uses a fresh artifact on every revision and reaches the ceiling at expansion 6.

## Fast precheck

```
node verification/stagnation-model.mjs
node --test tests/stagnation-model.test.mjs
node --test tests/stagnation-runtime-behavior.test.mjs
node verification/stagnation-gate/check-sync.mjs
```

All four need only the repo's pinned Node. No Java, TLA+, Docker, Pi SDK, credentials, or network. The CI job `lesson-gates` in `.github/workflows/lesson-gates.yml` runs them through `node scripts/verify-lesson-gates.mjs`.

`check-sync.mjs` is a drift precheck. It fails when a transcribed expression disappears from `pi_swarm.mjs`, or when a forbidden expression returns. It cannot prove dataflow by itself, so the runtime behavioral harness is mandatory. The forbidden list contains `reviewedArtifact: revision.artifactSha256` and the old `exitCode: revision.checks.status === "FAIL"` key. The sync command reads the repo copy by default and accepts a different path as its first argument.

The model CLI prints five projections. `fixed projection ... invariant holds`, `buggy projection ... INVARIANT VIOLATED`, `artifact projection ... INVARIANT VIOLATED`, `exit-code projection ... INVARIANT VIOLATED`, and `stage projection ... INVARIANT VIOLATED`. The last three are guards for the live artifact, exit-code and stage defects. All five must hold for the checker to exit zero.

A passing model run prints `fixed projection ... invariant holds` and `buggy projection ... INVARIANT VIOLATED` with a shortest counterexample such as `passedChecks = [3, 3, 2, 3, 3, 1]`. Read that as: the worker passed 3, 3, 2, 3, 3, 1 checks in successive revisions, never beat its best of 3, and still ran to expansion 6 instead of stagnating.

## True to the code

`verification/stagnation-model.mjs` transcribes these exact runtime lines:

| Model piece | Runtime location |
|---|---|
| `repeatedProgress` | `pi_swarm.mjs` (unchanged) |
| `stagnationState` | the gate key, formerly the body of `progressState` |
| `progressState` | adds `currentPassedChecks`, `highWaterPassedChecks` and `progressTrend` for diagnostics only |
| `improvedHighWater`, `highWaterPassedChecks` and `highWaterStage` | `pi_swarm.mjs` (revision scoring) |
| `stagnationHistory.push` and 8-entry cap | both branch loops |
| stagnation count and ceiling gate | both branch loops |

The models hold `checks.status`, `verdict.decision`, worker/verifier status and `failureStage` constant in the fixed projection. Stage variation appears only in the negative control. They describe `stagnationState`, the projection the gate reads. `exitCode` is intentionally absent from that key and appears only in the negative control. `progressState` adds current-progress detail for diagnostics but does not enter the gate. `verifyModelSync(source)` fails if the high-water predicate, count or stage propagation disappears, or if a forbidden gate-key expression is present.

## Tell a real bug from a modeling error

- If `node verification/stagnation-model.mjs` fails with `fixed projection (post-cdd91d5): INVARIANT VIOLATED`, read the shortest counterexample as a revision sequence and check both branch loops in `pi_swarm.mjs` against the model's `simulate`. The loop that computes `repeatedProgress(branch.stagnationHistory)` must test stagnation before it tests the expansion ceiling. A real bug means the code lets a non-improving sequence reach the ceiling. Do not weaken the property or the alphabet to make it pass.
- If `check-sync.mjs` reports `forbidden expressions in the gate key`, the artifact hash or exit-code key returned to `stagnationState`. That is a real regression. Remove it rather than adding it to the model.
- If it reports `missing transcribed expressions`, the runtime changed elsewhere. Re-read the table above, update `verification/stagnation-model.mjs` and both TLA+ models to the new code, then move the sync point forward below.
- If only `repeatedProgress matches the runtime algorithm` fails, the model's period logic drifted from the runtime `repeatedProgress` helper. Fix the model, not the code.

## Prove it before you hand off

Follow this once after any change to the covered code:

1. Run all four commands above on the unchanged tree. They must pass.
2. Run both authoritative TLA+ models through `/statechart` and confirm the result described above: both fixed configs pass every invariant and both buggy configs break `NoCeilingBeforeStagnation` with the shortest path from Revision 1 to the expansion ceiling ending `INTERRUPTED`.
3. Prove the sync gate catches each defect on scratch copies outside the repo, in `/tmp/opencode/stagnation-scratch/`. For the raw-key break, replace `passedChecks: revision.sprReward.highWaterPassedChecks ?? revision.sprReward.passedChecks` with `passedChecks: revision.sprReward.passedChecks`. For the predicate break, replace `const improvedHighWater = prevHighWater === null || baseSpr.passedChecks > prevHighWater;` with `const improvedHighWater = true;`. For the count break, replace `prevHighWater` with `baseSpr.passedChecks` in `const highWaterPassedChecks = improvedHighWater ? baseSpr.passedChecks : prevHighWater;`. For the stage-computation break, replace the `highWaterStage` ternary with `const highWaterStage = baseSpr.failureStage;`. For the stage-key break, replace `failureStage: revision.sprReward.highWaterStage ?? revision.sprReward.failureStage` with `failureStage: revision.sprReward.failureStage`. For the artifact break, add `...(revision.sprReward.failureStage === "llm_judge_reject" ? { reviewedArtifact: revision.artifactSha256 } : {})` after the `failureStage` line in `stagnationState`. For the exit-code break, add `exitCode: revision.checks.status === "FAIL" ? revision.checks.exitCode : null` to that object. Run `check-sync.mjs` with each scratch path and expect `sync FAILED`, then delete the scratch directory.
4. Drop the scratch changes. Confirm all four commands pass again.
5. Report both counterexamples in code words, not as bare model results.

The `/statechart` skill applies to the TLA+ model, not to the plain-Node checker. The plain-Node checker prints the sequence, and that printed sequence is the path.

## Coverage record

- Covered files and functions: `pi_swarm.mjs` `repeatedProgress`, `stagnationState`, `highWaterPassedChecks` computation, `stagnationHistory`, the stagnation and `maxExpansions` gates. `progressState` is a diagnostic wrapper outside the gate.
- Model: `verification/stagnation-model.mjs`, now with five projections: fixed high-water, pre-`cdd91d5` raw, artifact-key, exit-code-key and stage-key. Proof: `tests/stagnation-model.test.mjs`, including real exported `stagnationState` tests with six distinct artifact hashes and six distinct nonzero exit codes, plus mutation tests for the high-water predicate, count and stage propagation.
- Runtime behavior: `tests/stagnation-runtime-behavior.test.mjs` executes `evaluateRevisionSprReward` and `stagnationState` on real regression and improvement sequences. It accepts `PI_SWARM_RUNTIME_MODULE` so a scratch mutation can be tested without changing product code.
- Formal models: `verification/stagnation-gate/Stagnation.tla` with `Fixed.cfg` (`Hold = TRUE`) and `Buggy.cfg` (`Hold = FALSE`), plus `verification/stagnation-gate/StagnationArtifact.tla` with `ArtifactFixed.cfg` (`IncludeArtifact = FALSE`) and `ArtifactBuggy.cfg` (`IncludeArtifact = TRUE`). Reader labels in `verification/stagnation-gate/view.mjs`. Sync gate in `verification/stagnation-gate/check-sync.mjs`.
- Bounds: sequences of length 6 over 4 `passedChecks` values; `maxExpansions = 6`, `maxStagnantExpansions = 2`; single branch; other progress-state fields held constant. The artifact model covers repeated `llm_judge_reject` with no criteria catalog and no SDK-module substitution.
- The property is parameter-sensitive, not universal. It holds for the runtime-valid pairs `(2,1) (3,1) (3,2) (6,1) (6,2)`, but the fixed projection also fails at `(maxExpansions=2, maxStagnantExpansions=2)`: two expansions cannot both repeat twice. Only claim the invariant inside the documented bounds.
- The modelled `passedChecks` field enters `stagnationState` only when `PI_SWARM_SDK_MODULE` is unset and there is no criteria catalog. Pilot invocations that set `PI_SWARM_SDK_MODULE` omit the field, so the `cdd91d5` fix is moot there. The model covers the ordinary non-SDK path only.
- Left out: worker/verifier execution failures, `UNKNOWN` checks, criteria catalogs, multi-tree replanning, provider retries, SDK-module runs, and the acceptance/champion gates.
- Sync point: runtime SHA-256 `1aa64e4e6936be0e9b9fd4737604541e5a0d9ced723f678c01a37bd298bb0705`. The latest runtime change removed `exitCode` from the gate key after an independent judge reproduced a six-expansion `INTERRUPTED` loop with exit codes 1 through 6. A later verification-only change added the stage negative control and guarded the high-water predicate and stage propagation; runtime bytes did not change. Re-run all three commands and both TLA+ models before moving this forward, and confirm the models still describe the current code.

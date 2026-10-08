# D1 completed: immutable tree records and frozen policy identity

## Delivered scope

User `yeah sure go` authorized D1 only, following the recommendation in `plan.md`. The [W1–W6 contract](CONTRACT.md) and source snapshots were saved before edits. Runtime remains **one `pi_swarm.mjs`**, with the existing Pi SDK/DiffusionGemma configuration, four independent fixed branches, checks/verifiers, memory, scoreboard, delayed selection and champion stopping.

Completed trees now publish `trees/Tn/world.json` after finalization and memory promotion, before another tree or champion export. Schema 1 records the fixed policy, runtime/task/baseline/check hashes, assignments, revision lineage, final board/selection, scoped memory and tree-local measured usage. `run.json` stays schema 2. World receipts and `tree_world_recorded` events bind exact bytes and identities.

Publication clones synchronously, writes complete read-only bytes to a unique temporary file, then atomically creates the destination with a hard link. Existing destinations are refused. `readTreeWorld(file, receipt)` audits exact bytes, canonical payload/policy hashes and identities against an independently supplied controller receipt. It grants no solution authority. Attempt receipts record exact UTF-8 `session.prompt` hashes/lengths, tools/cwd/configuration and whether that SDK method was invoked; no raw prompts are newly added by the runtime.

Original source patterns: `pi+swarm+sol/pi-swarm/src/planner/world.ts`, `world-recorder.ts`, and `policy.ts`. This adapts immutable records and versioned identity; it does not import an editable policy or original replay/improvement behavior.

## Acceptance reconciliation

| Gate | Observed evidence | Outcome |
| --- | --- | --- |
| W1 | Actual mixed CLI: A1 SOLVED; B2 SOLVED after repair; C2 STAGNATED; D1 FAILED. World matches completed revisions, final board and selected A1. All branch endings precede world publication. Planner/shared-check failures publish no world before finalization. | PASS |
| W2 | Two-tree fixture independently recomputes canonical policy/content/file hashes, unchanged policy identity, configured limits and separate runtime hash. | PASS |
| W3 | Independent SDK captures match exact raw prompt hashes/UTF-8 bytes, cwd/tools/configuration, planner/verifier format repairs and changed empty-response retry. Setup failure records `promptSubmitted: false`. | PASS |
| W4 | Public API controls cover synchronous snapshot isolation, complete read-only bytes, overwrite refusal, one concurrent winner, missing/foreign/stale receipts, changed file/payload/policy, invalid active trees and failed destinations. CLI collision preserves sentinel bytes, stops subsequent trees and exports no champion. | PASS |
| W5 | Scoped tree memory and usage match source records. Review-only checks remain NOT_RUN; partial failed checks remain null; verified memory excludes invalid candidates. Unknown telemetry retains null/reason. Ordinary and policy-description secret redaction precede hashing. | PASS |
| W6 | Relevant existing regressions, actual installed-SDK offline protocol checks, 13-request baseline parity and independent exported-champion Docker replay pass. | PASS |

### Executed checks

- Unchanged baseline: **147/147** in [baseline-tests-escalated.tap](baseline-tests-escalated.tap). Source baseline SHA-256 `558eecb1332955a0dd6892845a12754308ee55ce727ea406be8be877c92d960f`.
- Meaningful W1 RED: [world-baseline-red.tap](world-baseline-red.tap), successful baseline mixed CLI followed by missing `world.json`. Baseline report/events/SDK captures are retained in [baseline-mixed/run](baseline-mixed/run/run.json).
- Meaningful W3 RED: [world-request-red.tap](world-request-red.tap), missing request receipts despite actual captured SDK inputs. Empty-response recovery was observed before receipt assertions.
- Final D1 checks: **15/15**, [world-final-corrected-tests.tap](world-final-corrected-tests.tap).
- Final relevant existing checks: **362/362**, [regression-final-tests.tap](regression-final-tests.tap). Command includes coordinator, private/shared memory, scoreboard, native recall/forget/remember, real installed SDK protocol and observer/choice suites. SDK entry: `/home/lewbei/.nvm/versions/node/v22.23.1/lib/node_modules/@earendil-works/pi-coding-agent/dist/index.js`; responses are intercepted locally, with no hosted model calls.
- Extra historical inspector/seam checks: **114/120**, [inspector-final-tests.tap](inspector-final-tests.tap). The six source-pin rejections are classified separately below; these are not counted as passes.
- Independent exported-champion Docker replay: **PASS 14/14**, network disabled, read-only work/check mounts, [champion-replay.txt](champion-replay.txt).
- Final world audit: [final-audit.json](final-audit.json), public reader verifies the saved world against the controller receipt; receipt/event and event order match.
- Baseline/final comparison: [sdk-parity.json](sdk-parity.json), **13 vs 13** SDK requests (planner 1, workers 6, verifiers 6), identical lifecycle/revision counts and champion SHA-256 `063e5767f852201aadb001e2ad59c27b423aa19c987eaf2b0c301fbc4a53d2fa`. Prompt comparison normalizes only numeric check `durationMs`, exact controller-known output-directory prefixes appearing in diff headers, and concurrent request order. Final receipt checks independently compare unnormalized raw inputs and cwd. The initial output-path-only comparison difference remains in `sdk-parity-path-observation.json`.

## Corrections during development

1. **Related defect, resolved:** request metadata initially duplicated memory tool names. The relevant caller already supplies all six names in `tools`, while `customTools` supplies their implementations. [world-request-green.tap](world-request-green.tap) caught this through independent SDK captures. The fix copies exactly the existing SDK tools argument; [world-request-corrected-green.tap](world-request-corrected-green.tap) and final tests pass. No SDK request changed. This introduced metadata error has no matching prior recurrence in the checked plan/feature/memory registry; the exact tool-list comparison is its permanent regression guard.
2. **Related defect, resolved:** policy descriptions could be redacted after their nested hash was calculated. A fake secret matching the actual description reproduced failed world publication in [world-policy-redaction-red.tap](world-policy-redaction-red.tap). Policy records now redact before hashing/freezing. Final tests verify nested identity and publication. A pre-fix source copy is retained in `before-policy-redaction.mjs`.
3. **Test assumption, corrected:** the review-only fixture's verifier returns REJECT, not UNKNOWN. Missing checks still mean NOT_RUN, no verified memory and no champion. The corrected literal fixture assertion preserves the original reviewer/controller behavior. The initial 14/15 result remains in `world-final-tests.tap`; final 15/15 and the separate review-only control pass. No runtime patch was made for this observation.

## Non-blocking observations and limits

- **Expected behavior:** three historical ordinary-tag/native-repair checks require current source to equal the earlier frozen `558eecb133…` runtime. The authorized D1 change correctly violates that equality. Their source-binding guarantee is preserved; they do not validate the new runtime.
- **Pre-existing/unrelated source compatibility:** three Part8 retry/whitespace checks require an even earlier `ffbde39f…` runtime, already different from the D1 baseline. Their current-source assertions reject. No historical evidence or assertion was rewritten to make them pass.
- **Validation setup failures, resolved:** the restricted initial baseline invocation did not produce full subprocess runtime evidence; the unchanged suite passed with permitted subprocess/Docker access. One extra SDK seam invocation used the bundle entry rather than the dist entry expected by that test and failed module resolution. Correcting the command's entry path produced 4/4 seam passes; the corrected inspector suite has only the six source-pin rejections above. These invocation failures are retained, not counted as runtime defects.
- **Safely handled controlled failures:** worker crash, verifier/planner malformed output, absent checks and publication collision are intentional test inputs. Their safe terminal outcomes satisfy the contract.
- **Known D1 limits:** records contain referenced artifact/baseline paths, not embedded archives. Read-only files can be changed by their owner; auditing requires an unchanged trusted receipt. Full provider messages/delivery, exact provider replay, policy evaluation/editing, adaptive scheduling, cross-run memory and automatic improvement are outside D1. The world is captured before final run stopping/export validation. Missing telemetry stays unknown; the existing free-NIM cost remains a user-confirmed billing assumption.
- **Unverified:** no new hosted DiffusionGemma run was requested or performed for D1. Offline mechanics do not establish speed/safety superiority or Dream-RSI scientific reproduction.

No unresolved D1 acceptance defect was found. The non-blocking historical compatibility results above are reported separately from accepted behavior.

## Standards review

Independent review of all six scoped source/doc files against saved snapshots: **0 hard violations and 0 actionable smell findings**. The reviewer found the single runtime, local persistence helpers, durable tests, minimal additive scope and integrity boundaries appropriate. Extra types/modules/generalized abstractions would conflict with the user's simplicity requirement. This is review judgment, not a test result.

## Spec review

Independent W1–W6 review: **0 findings**. Publication ordering, frozen policy identity, exact input receipts, create-once snapshots, receipt-bound audit, redaction and existing execution/authorization contracts match the frozen D1 contract. Historical source-pin rejections are a separate non-blocking compatibility observation. Replay, provider delivery and policy improvement remain outside scope.

## Final change basis

Non-Git before/after comparison: [review.diff](review.diff), [review-basis.json](review-basis.json), plus durable new test/control files. Runtime SHA-256 `047673a0ddffc5bd6d09600b93073267ebb72bdc35dd94f82e23e521bece18c0` is the source tested and independently reviewed. Review covers the runtime, README, plan authorization, feature map and both new test files; this completion report and the final plan reconciliation are evidence-only additions checked by the root agent. No original-folder edit, unrelated runtime change or hosted call is included.

Next dependency remains D2's controlled exploration-action interface. It has not been implemented or started.

# D2 completion: controlled exploration actions

## Delivered behavior

User `next` authorized D2 from the saved D1–D5 plan. The [X1–X6 contract](CONTRACT.md), D1 baseline hash and before snapshots preceded implementation. The runtime remains one `pi_swarm.mjs`, with the existing Pi SDK/DiffusionGemma configuration.

Three exported seams now observe, validate and dispatch `BATCH`, `CONTINUE` and `STOP`. Requests bind the current live run/tree/task/policy/prefix and exact branch assignment/parent/index/hash. Validation snapshots caller input once. Dispatch reserves targets before its first await and records receipts; failed persistence blocks further admissions. Each revision links to its admitting action.

Normal execution admits the four initial branches together, then lets each repair independently. Branch STOP acknowledges a controller-earned terminal state. Run STOP follows all-terminal selection and immutable world publication. Checks, review and final eligibility retain solution authority. Tree actions are saved in the world; subsequent run-stop actions have a separate coordinator ledger. `ADMITTED` means validated reservation, not successful work or verification.

## Acceptance reconciliation

| Gate | Observed evidence | Result |
| --- | --- | --- |
| X1 | Baseline actual mixed CLI lacks action receipts ([RED](red-x1.tap)). Final mixed CLI has one initial batch, B2/C2 continuations, four branch stops, one run stop; all six revisions link to exact parents. | PASS |
| X2 | Literal controller prefixes and the pure gate reject malformed/unsupported/foreign/stale/authority/parent/assignment/index requests. Copied requests and observations are frozen. Changing-property snapshots cannot return a foreign identity. | PASS |
| X3 | Duplicate-head race admits one; invalid batches reserve nothing. Missing reservations do not make unfinished work idle; partial execution is not healthy completion. Event/save failure, including empty errors, prevents subsequent admission. | PASS |
| X4 | Active/duplicate/foreign stops reject. Current world and all branches are required; old-tree live admission rejects while captured historical pure validation remains available. Review-only, last-permitted success, fourth-revision repair and separate-tree replanning retain their outcomes. | PASS |
| X5 | Independent observation/receipt/file/payload hashes, event order, redaction, frozen prefixes and actual SDK request receipts agree. Private or ongoing prose is omitted. Policy and usage match the baseline. | PASS |
| X6 | 377 existing D1/coordinator/memory/scoreboard/protocol/installed-SDK checks pass. All 13 actual captured SDK calls match the baseline; no extra calls or tool/prompt changes. Old D1 history cannot invent missing action records. | PASS |

Durable new suite: [exploration-actions.test.mjs](../../tests/exploration-actions.test.mjs). Final **28/28** named checks: [action-final-tests.tap](action-final-tests.tap). Existing **377/377**: [regression-corrected-final-tests.tap](regression-corrected-final-tests.tap). These include offline interception of the installed real Pi SDK; model outputs are fixtures. No hosted DiffusionGemma call or performance benchmark was run for D2.

## Actual run and independent checks

Final report: [final-corrected-mixed/run/run.json](final-corrected-mixed/run/run.json), with events, world, captured SDK inputs and exported champion beside it.

| Branch | Final revision | Lifecycle |
| --- | --- | --- |
| A | A1 | SOLVED |
| B | B2 | SOLVED |
| C | C2 | STAGNATED |
| D | D1 | FAILED |

All four end before selecting planner-order A1. The trusted exported champion recheck is **Docker PASS14/14**: [champion-corrected-replay.txt](champion-corrected-replay.txt). Champion artifact SHA-256 remains `063e5767f852201aadb001e2ad59c27b423aa19c987eaf2b0c301fbc4a53d2fa`.

[SDK parity](final-corrected-mixed-parity.tap): **13 vs 13** actual requests — planner 1, workers 6, verifiers 6. Comparison normalizes only controller-known output/temp directory prefixes, numeric check `durationMs`, and concurrent delivery order. Every unnormalized prompt SHA-256/UTF-8 byte count/tools/cwd is checked separately against its recorded SDK invocation. [Independent audit](final-audit.json) also checks unchanged policy, baseline, usage, champion, trusted checks, action chains and world bytes.

## Defects found and corrected

All five are **related defects, resolved** in this new interface. Each had a failing case before the local source fix; final named suites cover them. No architectural replacement was needed.

1. **Unfinished work appeared idle after a missing reservation.** Admission now also observes unfinished revision records. [Partial-state RED](red-x3-partial.tap).
2. **RUNNING/NOT_RUN execution could appear healthy.** Continuation now requires worker and verifier `SUCCEEDED`. Same RED covers these partial states.
3. **An empty persistence error was a falsey failure flag.** Failure reasons are normalized to a nonempty redacted string, preventing new sibling admissions. [Persistence/snapshot RED](red-x3-persistence-snapshot.tap).
4. **A caller property could change between validation and copying.** Clone once before validation and return that validated snapshot; strict extra-field rejection remains. Same RED demonstrates the foreign returned identity.
5. **An older tree could authorize run STOP before the current world existed.** Independent Spec review reproduced this exported-seam failure. Live observation now requires the latest tree. [Current-tree RED](red-x4-current-tree.tap), [named GREEN](green-x4-current-tree-escalated.tap). Historical pure validation remains separate. The prior shared-memory work already guarded completed source trees; the new action seam required its own current-tree regression.

A reporting mistake was also corrected: a restricted one-off TAP command returned exit 0 with only a file-level result. That is **unverified evidence**, not three named passing cases. Such logs are retained but not counted. The final escalated suite and named case run provide actual results. [Audit guard](audit_evidence.py) mechanically rejects this ambiguous log ([negative control](guard-unnamed-tap-red.txt)) and accepts the named result ([positive control](guard-named-tap-green.txt)); completion cannot rely on exit code alone.

## Anomalies and limits

- **Expected behavior:** fixture C repeats a problem state and stagnates; the deliberately injected D worker failure ends FAILED and stays ineligible. These do not violate acceptance criteria.
- **Expected behavior:** mock provider token/cost measurements remain null with reasons; recording actions does not add pricing or token measurements. The existing user-confirmed free-NIM assumption is unchanged and covered by regressions.
- **Unverified observation:** earlier restricted one-off green logs provide no named-case evidence; final named runs supersede them for completion. They are not counted as passing acceptance checks.
- **Known limitation outside D2:** historical replay, adaptive/voluntary stopping, editable policies, comparison and automatic improvement remain unimplemented. D1 worlds have no action history. Artifact references are not archived workspaces or an OS security sandbox. No speed/safety/agency gain is claimed.

**No unresolved D2 defect remains in the checked scope.** The above tests establish mechanical contracts on controlled cases, not universal correctness or live-model reliability.

## Change and review basis

Final runtime SHA-256: `b0f4ef48aa4c52346702c655eb7a5fc07e5cd92fb51182e57d373e89d1e1b2f4`; D1 starting runtime: `047673a0ddffc5bd6d09600b93073267ebb72bdc35dd94f82e23e521bece18c0`.

Explicit non-Git [before/after basis](review-basis.json) and [scoped diff](review.diff) cover runtime, README, plan authorization, feature map and the new test. Initial review snapshots/finding remain preserved. [Final independent review](review-final.md): Standards 0 findings; Spec 0 unresolved findings after correction. Source/tests did not change after these reviews. This completion report, audit helper and final plan reconciliation are evidence-only additions checked by the root agent. No original-folder edit, unrelated runtime refactor or new runtime module was included.

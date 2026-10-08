# D4 complete: historical policy action-trace comparison

## Tested benefit and its limit

**Mechanical verification: passed. Live performance benefit: not enough evidence.** Replay and comparison let us inspect recorded decisions and effort without new model calls. The actual supported copy ties with the incumbent; changed order and a truncated path remain unscored. This prevents invented success or cheap-effort claims. It does not establish faster work, better correctness or lower live cost, and cannot choose between meaningful alternatives when their outcomes are unobserved.

User `next` authorized D4 only. The [P1–P6 contract](CONTRACT.md), D3 source hash and before snapshots preceded implementation. The read-only challenge established the exact-history constraint: finite prescribed policy outputs are comparable; executable/adaptive policy evaluation would require additional scope. D5 remains unstarted.

## Delivered

`compareHistoricalPolicies(file, receipt, context, candidates)` reconstructs an incumbent from the anchored source policy/actions and replays each frozen versioned candidate in an isolated session. Candidate identity/hash is separate from the recorded source policy context. Reports preserve copied action sequences, canonical trace/criterion hashes, source identity, results and visible diagnostic prefixes.

Only a complete supported trace with measurable invocation records can score. One solution credit requires the recorded champion's existing exact terminal eligibility gate; more accepted branches add no bonus. Effort counts all recorded planner/repair/worker/verifier SDK attempts, including failed attempts and retries. Missing or contradictory invocation records remain unavailable. Token-measurement coverage is separate; recorded usage retains nulls/reasons and the user-confirmed free-NIM billing assumption.

Unsupported, illegal, truncated and extra-step traces have null scores/measurements. Completed but unmeasurable traces remain diagnostic COMPLETED and unscored. The fixed criterion orders verified success before attempt effort. Fully supported traces on one exact world share the same recorded result and effort, so they tie. Unsupported alternatives do not make the incumbent a winner.

The existing single script now has an early, create-only `--compare` command. It bypasses dotenv, SDK, models, Docker and historical artifact reads. No adaptive policy code, policy deployment, scheduler/prompt/tool/check/memory/scoreboard/provider change or new runtime module was added.

## Acceptance reconciliation

| Gate | Evidence | Result |
| --- | --- | --- |
| P1 | Public seam absent on unchanged D3 ([RED](red-p1.tap)); internally reconstructed incumbent and differently versioned copied trace both complete/tie at one credit/13attempts. | PASS |
| P2 | Changed context/order/grouping/input, missing history, illegal actions, extra steps and truncated visible-PASS prefixes retain no score or cheap credit. Unknown is separate from invalid. | PASS |
| P3 | Exact final champion gate; failed-worker diagnostic PASS/ACCEPT excluded, no extra-branch bonus;13recorded attempts despite0 measured token attempts,16with retries,12in legitimate partial-failure control. Missing/inconsistent attempt coverage is unscored, including successful B2 deletion and label-receipt mismatch. | PASS |
| P4 | Strict DTO/copy/freeze, duplicate/reserved identity refusal, independent input/criterion/source hashes, isolated traces and honest usage/null reasons. | PASS |
| P5 | Actual CLI full/empty/unsupported/unmeasurable/refusal/integrity/no-overwrite paths; unavailable SDK/check/settings/artifacts; existing replay and scoreboard commands pass. | PASS |
| P6 | Existing499checks, current-source normal13-request parity, fresh-world import/comparison, independent Docker export recheck, unchanged policy/usage and scoped dual review. | PASS |

Durable [tests](../../tests/policy-comparison.test.mjs): **94/94 named comparison checks** ([root final TAP](acceptance-corrected-tests.tap), [independent confirmation](acceptance-agent-confirmation-tests.tap)). Existing **499/499** ([final TAP](regression-corrected-final-tests.tap)), including D3, actions/worlds, coordinator, memory, scoreboard/protocol and installed Pi SDK interception. No failures/skips. The named-log guard verifies case identities and totals, rather than exit code alone.

No hosted DiffusionGemma call or live performance experiment was made. Normal model replies were controlled offline fixtures; the Pi SDK configuration and current runtime behavior remain preserved.

## Actual comparison / coverage

Choose a new output path and run from the project directory:

```sh
node pi_swarm.mjs --compare tests/fixtures/historical-replay/world.json \
  reports/2026-10-06-dream-rsi-step-4/comparison-input.json /tmp/pi-swarm-new-comparison.json
```

[Full input](comparison-input.json) and [actual corrected-source output](final-comparison.json): exit0, incumbent + copied trace both complete, credit1/attempts13, `EQUIVALENT_SUPPORTED_TRACES`. The independent external controller receipt remains the anchor; its path alone is rebased to the byte-identical durable fixture. Context identifies the recorded D2 runtime, not the current comparator.

[Coverage input](coverage-input.json) and [actual output](final-coverage.json): expected exit1 with report because two candidates are unscored. All commands ran with PATH empty, invalid SDK/check paths and invalid normal limits.

| Candidate | Accepted actions | Outcome | Score |
| --- | ---: | --- | --- |
| Copied full sequence |7| COMPLETED | credit1 / attempts13; tie |
| Truncated after visible A1 PASS/ACCEPT |4| UNOBSERVED; incomplete tree | null |
| Changed initial target order |0| UNOBSERVED; action not recorded | null |

The supported subset ties; the two unknown alternatives supply no comparative ranking evidence. Replaying uses zero new model calls while retaining historical effort13 and unmeasured token/billing fields.

## Normal workflow and independent audit

Fresh current-source normal run: [run.json](final-corrected-mixed/run/run.json), with events, actual SDK inputs, immutable world and champion. A1SOLVED, B2SOLVED, C2STAGNATED, D1FAILED. All four endings precede final board and sole A1 selection.

[Actual parity](final-corrected-mixed-parity.tap): **13 vs13 requests**, one planner/six workers/six verifiers. Root also independently compares against the preserved D3 run. Only controller output/temp paths, measured check duration and concurrent delivery order are normalized; raw prompt SHA/UTF-8 bytes/cwd/tools match separate SDK receipts. Fixed policy, baseline, usage and champion hash remain unchanged.

The fresh world's independent run receipt/context was passed back through the actual current `--compare` command: [input](current-world-input.json), [output](current-world-comparison.json). Incumbent completes at credit1/attempts13; incumbent-only inspection correctly concludes no comparative evidence. This verifies normal execution → immutable world → offline comparison on the current source, beyond the older pinned fixture.

Independent exported-champion Docker recheck: **PASS14/14** ([output](champion-corrected-replay.txt)), with unchanged artifact/check fingerprints. Champion SHA `063e5767f852201aadb001e2ad59c27b423aa19c987eaf2b0c301fbc4a53d2fa`.

[Reproducible root audit](audit_evidence.py) checks named evidence, source/test hashes, normal-source preservation, trace/criterion/world hashes, literal supported/unknown outcomes, source-linked current-world comparison, actual SDK parity and artifact/check fingerprints. [Audit result](final-audit.json). Removing the comparison function/early dispatch/help line leaves D3 runtime bytes exactly unchanged.

## Related defects resolved

Three introduced interface defects were reproduced through public seams before local root-cause corrections. Existing architecture and acceptance criteria were retained.

1. **Non-array unavailable history threw during incumbent construction.** D3 already classifies this history as unsupported. Use its array-availability contract before mapping. [RED](red-p2-history.tap), [GREEN](green-p2.tap).
2. **Missing whole usage had no reason.** Count/score remained known, but unavailable usage needed its reason. Add `historical_usage_not_recorded`; do not erase the known effort score. [RED](red-p4-usage.tap), [named GREEN](green-p4-usage.tap).
3. **Empty/inconsistent records could look like lower known effort.** Independent Spec review removed successful B2 verifier records and reproduced false effort12 instead of13. Array shape alone did not certify coverage. Require planner/repair and successful invocation records, plus ordered verifier-label receipt agreement. Missing coverage remains COMPLETED/unscored, with genuine failed/NOT_RUN empty controls preserved. [RED5/5](red-p3-incomplete-attempts.tap), [corrected final94/94](acceptance-corrected-tests.tap), [independent confirmation](acceptance-agent-confirmation-tests.tap). The plan reopened P3 before correction; the positive retry fixture was aligned with the real controller's full label receipt while retaining its16-attempt expectation.

A test-helper path error was corrected separately: an absolute source output was incorrectly joined under a temporary directory, so it never exercised source overwrite. Preserve [first failure](red-p5-helper-path.tap); corrected CLI controls now target the actual source path and prove EEXIST/unchanged bytes. No runtime code was changed to fit that evaluator error.

## Anomalies and boundaries

- **Expected behavior:** truncated/changed traces are unknown and unscored, illegal actions remain distinct, and mixed coverage exits1 with a diagnostic report. This is not a system defect or evidence the incumbent is better.
- **Expected behavior:** controlled C stagnation and D failure satisfy the fixture contract. Diagnostic PASS/ACCEPT does not authorize a FAILED branch.
- **Expected behavior:** incomplete effort blocks scoring; unknown billing/tokens remain null with reasons. User-confirmed free NIM access is an assumption copied as recorded, not measured provider billing.
- **Unverified observation:** a wrong root test-selection pattern produced a file-wrapper1/1 result. It is preserved as [unverified evidence](unverified-p4-usage-pattern.tap), rejected by the named guard and excluded from pass counts; the exact named3/3 rerun supersedes it.
- **Known limitation:** one exact supported historical tree, finite prescribed outputs, no executable/adaptive policy evaluator, full provider-session capture, archived workspaces or cross-tree aggregation. Workspace copies are working directories, not an OS security sandbox.
- **Not established:** live speed, correctness, cost/safety or agency benefit; Dream-RSI fidelity. If meaningful candidates diverge into UNOBSERVED, fresh resource-matched online evidence is necessary, including policy-development effort and independent withheld checks.

**No unresolved D4 defect remains in the agreed checked scope.** These results verify mechanics, not universal correctness or comparative effectiveness.

## Frozen change/review basis and next step

D3 starting runtime `35df663a99b45ce1d5d00eed5c42cf18a82fd2f1baf1359d30b97a87ecdd9dfe`; final D4 `64f0c39716fbd38d662fc83a628dd14d2e310f81dee4b8b84da2ff3da6f6a0c0`. Explicit five-file [basis](review-basis.json)/[diff](review.diff), with initial review snapshots preserved. Final independent [review](review-final.md): Standards0 findings; Spec0 unresolved findings after its reproduced correction. Source/tests stayed frozen through final acceptance, regressions, parity, current-world comparison and export validation. Report, audit, manifest and exact plan reconciliation are evidence-only root additions after review. No original-folder edit or unrelated runtime refactor.

**D4 complete. D5 remains unstarted.** Its design must resolve the live policy interface and fresh resource-matched evaluation before any claim of improvement or deployment.

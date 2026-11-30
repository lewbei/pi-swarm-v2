# Enforced lesson rules

Each rule pairs a repeated mistake with what makes it impossible to repeat.
Nothing here is documentation-only: every row names a check that fails in CI.
`AGENTS.md` is hash-pinned by `docs/cloud-package.json`, so this table lives in
a separate file instead of editing that receipt.

Run every gate and its past-bug proof with `node scripts/verify-lesson-gates.mjs`.
The CI job is `.github/workflows/lesson-gates.yml`.

| Rule | Repeated mistake | What enforces it | Proof it fails on a real past state |
|---|---|---|---|
| R0 | `pi_swarm.mjs` edited while the pilot contract freezes it (53 plan-rsi commits each changed it) | frozen-runtime sha256 in `scripts/plan-rsi-sync-lint.mjs` | `tests/plan-rsi-sync-lint.test.mjs` "catches a silent runtime edit" |
| R1 | plan-mode classifier ran in default `--mode execute` (`5b57a8a`) | `R1-mode-isolation` | inverse of `5b57a8a` replays the fault |
| R2 | planner format repair dropped the plan rules (`025fdf9d`) | `R2-repair-prompt-parity` | inverse of `025fdf9d` |
| R3 | check.py did not aggregate every PRIVATE counterexample (`19f8ad0`, `aaa4f7b`) | `R3-diagnosis-tag` | inverse of `19f8ad0` |
| R4 | passedChecks count disagreed with the /7 denominator (`19f8ad0`) | `R4-private-case-count` | inverse of `19f8ad0` |
| R5 | English words flagged as undeclared Section 5 functions (`60ab8cff`) | `R5-sec5-stopwords` + e2e replay | inverse of `60ab8cff`, and the real pre-fix checker run in `tests/plan-rsi-checker-conformance.test.mjs` |
| R6 | disputeId/UNKNOWN checks matched across model blocks (`902ebc3a`) | `R6-model-block-scoping` | inverse of `902ebc3a` |
| R7 | R2+ blind rewrites dropped passing sections (`e702030`) | `R7-monotonicity-guard` | inverse of `e702030` |
| R8 | FAILED_PRIVATE_CASES section map lost a section (`19f8ad0`) | `R8-failedsec-map` | inverse of `19f8ad0` |
| R9 | a checker rule named a function the planner prompt omitted (`8a44644c`, `025fdf9d`) | `R9-checker-prompt-symbols` | inverse of those fixes |
| S1 | a regressed R2 looped to R3..R6 instead of stagnating (`cdd91d5`) | `verification/stagnation-model.mjs` explicit-state checker | `tests/stagnation-model.test.mjs` replays `cdd91d5` and fails on the pre-fix projection |
| G1 | offline guard could be pushed off first position, letting a stub hide external calls | `tests/offline-guard-ordering.test.mjs` | scratch break of the guard ordering is caught |
| C1 | the checker's verdicts were asserted only by reading its regexes, never by running it | `tests/plan-rsi-checker-conformance.test.mjs` runs the real embedded Python checker end-to-end | the pre-`60ab8cff` checker rejects a valid plan |
| S2 | a field entered the stagnation gate key while the formal models held it constant, so they proved no bug where one was live | `verification/stagnation-gate/check-key-fields.mjs` against `gate-key-fields.json` | `tests/gate-key-fields.test.mjs` replays the live `reviewedArtifact` field and fails |
| S3 | a comparison arm was launched without `verification/`, so both arms died on `ERR_MODULE_NOT_FOUND` before any model call | `scripts/check-run-arm.mjs` preflight | `tests/run-arm-preflight.test.mjs` reconstructs the failed launcher layout and fails |
| S4 | a matched comparison could be read as evidence while one arm ended `FAILED` at the planner | `scripts/check-matched-run.mjs` | `tests/matched-run-validity.test.mjs` feeds the real planner-failure record and fails |
| S5 | a PR was merged while `offline` had been pending for over 25 minutes, because the all-green rule lived only in prose | `main` ruleset `28317324` requires `gates` and `offline`; `scripts/merge-pr.mjs` trusts GitHub's `mergeable_state=clean`, pins the head with `--match-head-commit`, and reads the merge back | `tests/merge-readiness.test.mjs` feeds GitHub's blocked and clean states, proves no merge while blocked, and proves the checked head is pinned |
| S6 | varying nonzero exit codes made every failed revision a fresh stagnation state | `stagnationState` omits `exitCode`; the Node model has an exit-code negative control | `tests/stagnation-model.test.mjs` drives the real gate key with exit codes 1 through 6 and requires one repeated key |
| S7 | the sync gate accepted broken high-water dataflow even when required source strings remained | `verifyModelSync` is a drift precheck; `tests/stagnation-runtime-behavior.test.mjs` executes the real reward and gate-key functions | the behavioral proof mutates returned count/stage dataflow while retaining every required string and requires failure |
| S8 | regressed partial progress had repeating gate keys but nonrepeating diagnostic keys, so policy evaluation was skipped | `policyOpportunity` uses `stagnationState` for its repetition history | `tests/policy-opportunity.test.mjs` compares a 3-to-2 regression with a repeated-3 control |
| S9 | a current suite with zero executed assertions was classified `PASS` | the current-engineering classifier requires `pass > 0` | `tests/offline-suite-classifier.test.mjs` feeds all-skipped and all-TODO counts and requires `FAIL` |
| S10 | free-form NIM decision prose and textual model parsing could authorize headers, wrong models, substrings, shadow declarations and changed model-use sites | `verification/nim-model-authorization.json` is a machine-readable `AUTHORIZED` receipt bound to the exact model and runtime SHA-256; the guard executes `configureDiffusionGemma` with a random probe credential and validates selected `PI_MODEL` against the generated model list | `tests/nim-model-guard.test.mjs` covers wrong model, wrong runtime hash, missing decision, inactive status, provenance mismatch, changed configuration dataflow and selected-model mismatch |
| S11 | Node reports callback-less passing registrations as `pass 1`, including default imports, `test.only` and non-function second arguments | `scripts/test-callback-guard.cjs` patches CommonJS loading and ESM resolution for `node:test`, requiring a function callback unless the call explicitly skips or marks TODO | `tests/test-callback-guard.test.mjs` covers direct, default, aliased, namespaced, wrapped, CommonJS, focused, self-property, mock and invalid-option calls plus valid callbacks, skipped/TODO options and spread arguments |
| S12 | exact source-substring checks survived high-water dataflow mutations | the runtime behavioral harness executes `evaluateRevisionSprReward` and `stagnationState` on regression and improvement sequences | a scratch runtime with `highWaterPassedChecks: baseSpr.passedChecks` keeps static sync green but fails the behavioral harness |
| S13 | handover, coverage map and prompt receipts contradicted the final G3 and prompt results | `scripts/check-evidence-sync.mjs` verifies required evidence files, final G3 wording, both reviewer signatures, the prompt non-inferiority decision and the regression gate | `tests/evidence-sync.test.mjs` feeds stale handover, stale coverage, missing receipt, unsigned report, failed regression and missing runtime fixtures and requires rejection |

## Deletion count

The `/no-comments` step deleted 70 restating comment lines (17 in `public/*.mjs`,
53 in two test files). Encoding the guard-first constraint deleted 3 more
comment lines. Total on the branch: 73 removed lines, all comment-only, none
of them application code.

## Kept, not weakened

Every pre-existing test stays. The tests the investigation called
"implementation-pinning" are in this repo the guards for pinned Docker config
digests, parent-directory fsync durability, UTF-8 subprocess byte accounting,
process-group termination, the four-branch shared-plan policy, and
fail-closed arithmetic. Removing them would delete security and acceptance
behavior, which the request excludes and `AGENTS.md` forbids.

## Boundaries

- The artifact-hash fix changes `pi_swarm.mjs`, and the branch adds
  `reports/phase9-artifact-fix/**` and `tests/fixtures/matched-run/**`. Acorn is
  a dev-only parser dependency for NIM runtime-source parsing; no production dependency,
  CLI, schema, memory, replay or champion-selection change was made.
  `docs/cloud-package.json` and `AGENTS.md` remain untouched.
- The CI gate is the bounded plain-Node explicit-state checker. A TLA+ model
  also exists under `verification/stagnation-gate/` and is run locally with
  `/statechart`; Java and TLC are not installed in CI. Both cover the branch
  stagnation loop only; see `.opencode/skills/verify-stagnation/SKILL.md`.
- This repo has no database. The e2e test runs the real embedded Python
  checker in a real Python process against real `PLAN.md` fixtures; the
  pinned Docker checker remains the acceptance gate and is unchanged.
- The full `npm test` suite was already red before this work (221 of 1264
  failing because the pinned Docker image `python@sha256:da047c...` is absent
  on this host). The new gates need no Docker. CI installs the locked dev
  dependencies first, and the gates must pass from that clean installed checkout.

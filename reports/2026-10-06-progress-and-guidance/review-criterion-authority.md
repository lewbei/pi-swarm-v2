# Criterion authority review

Scope: C1–C5 in the frozen contract, with emphasis on criterion evidence at public observation, exact-parent private diagnosis, verified promotion, planner recall and scoreboard boundaries. No runtime changes were made by this reviewer. Implementation/CLI lifecycle tests and full regression runs belong to the root reviewer; the checks below are independently executed public API and scoreboard controls using actual completed controller records.

## Evidence and reproduction

- Actual positive source: `c-tracer-green/run/run.json`, copied byte-for-byte to `tests/fixtures/criterion-progress-authority.json`; SHA256 `43741ff2d2014a4497fd2627eb7e9a6a15de09bf6303ebd261979fb74837afeb`. Provenance is in `tests/fixtures/criterion-progress-authority.provenance.json`. The run used deterministic mock SDK responses and actual Docker suite/criterion executions, with measured A1 → A2 partial repair → A3 exact PASS plus ACCEPT. No successful evidence was invented.
- First authority RED: on source `bcf0d0a1b7fcd44cdba84c7bc22ecead631e7d975d5cf21d8d7bf6d1fc90f965`, change only A3's first criterion identity from branch A to B. `observeExploration` still admitted it. `criterion-authority-red.tap`: 3 named tests, 2 passed, 1 failed. The source is preserved in `before-criterion-authority.mjs`.
- Expanded actual RED on the same source: `criterion-authority-expanded-dockerless-red.tap`: 32 named tests, 3 passed, 29 failed. Observe, private recall, promotion, independently rehashed shared/diagnostic recall and scoreboard accepted invalid criterion authority. The scoreboard displayed verified/eligible yes and Champion A/A3 despite cross-branch evidence.
- Root's first guard fixed the observation, promotion, shared recall and scoreboard boundaries. A remaining private-diagnosis RED was independently reproduced in `criterion-authority-expanded-first-green.tap`: the valid A2 parent episode was still supplied after its criterion identity was changed to B. Root then applied the same authority validation at that existing projection boundary.
- Final executed authority GREEN: `criterion-authority-expanded-check.tap`, 32/32 passed, 0 skipped, on source `1c40ed5af31fcd93a747f62c0a2a02df8210aaa4c290d021e47bad59661c30f7`.

The durable regression is `tests/criterion-progress-authority.test.mjs`. An optional `PI_SWARM_AUTHORITY_RUNTIME` points its same public tests at an archived runtime for reproduction; the default imports the current runtime. It makes no model or Docker calls. Its scoreboard subprocess requires ordinary child-process output in this environment. The sandbox suppressed stdout even for a child Node `console.log`; authorized escalation reproduced the real CLI outputs. The early empty-output assertion was a supporting execution problem, not a product defect, and is not counted as a scoreboard finding.

## Tested boundaries

The positive controls pin the actual fixture, admit unchanged records, preserve result-order equivalence, and demonstrate valid private/shared/diagnostic recall and scoreboard display before applying the mutation.

Negative controls reject foreign branch/tree/revision/artifact/source artifact/check/image, changed command, missing/duplicate/foreign criterion, missing catalog/results, rehashed foreign catalog, changed revision/run manifest hashes, invalid or missing exit status, inconsistent PASS/nonzero exit, aggregate PASS with a failed criterion, altered suite evidence and invalid composite exit source. A rehashed memory record cannot turn foreign criterion evidence into an authorized solution claim. The private projection, new promotion and scoreboard tests use the same actual source records.

## Source review

The producer runs each frozen criterion command under the existing Docker check path. Status comes from actual execution, never stdout or worker text. The ordinary suite and all criteria jointly determine composite PASS; the first actual failing execution supplies the recorded exit code and source. Per-result artifact, check, catalog and own revision identities are bound before their state contributes to progress.

The shared validator is called by the existing observation, branch progress/lineage, terminal eligibility, private diagnosis, measured memory observation and scoreboard paths. Invalid evidence cannot authorize continuation, SOLVED, verified promotion or a verified scoreboard row. UNKNOWN is mapped to unavailable progress and cannot supply verified satisfaction. Missing measurements after a safely handled execution failure remain diagnostic rather than being fabricated.

Canonical satisfied/failed/unresolved ID sets exclude model prose, hashes and timestamps. Child evaluation configuration preserves the criterion catalog and manifest and compares the completed child projection. No-catalog runs keep the previous coarse state path. Original source reading established that the original production mapper was also coarse; this implementation adds a trusted criterion producer rather than restoring an existing automatic parser.

## Findings and limits

**0 confirmed unresolved criterion-authority defects** after the executed 32-test GREEN. The reproduced omissions were related defects fixed through one shared validator and its existing callers. The unavailable child stdout was a supporting environment failure. Malicious candidate exploitation of a trusted executable harness is an existing limitation; additional criterion checks add execution work. These tests establish authority and observation behavior on the preserved fixture, not live model quality or net efficiency. Overall C completion still depends on the root's CLI lifecycle/failure controls, no-criterion regressions and final source reconciliation.

# D5a pilot and usage correction

**D5a completed. Policy benefit is not demonstrated; incumbent retained.** Four ordinary real Pi SDK1.0.0/DiffusionGemma executions compared the existing stagnation threshold1 vs2 with four fixed branches and equal two-tree/three-revision ceilings. Three selected final exports passed independent withheld checks. No eligible branch reached the decision changed by the candidate. D5b automatic between-tree policy changes remain unimplemented.

## Frozen live results

All live runs use runtime `64f0c39716fbd38d662fc83a628dd14d2e310f81dee4b8b84da2ff3da6f6a0c0`. Every model role used NVIDIA `google/diffusiongemma-26b-a4b-it`. [Frozen inputs](frozen-inputs.json), [contract](CONTRACT.md), ordinary invocations/traces and [final summary](summary.json) retain source, task, baseline, checks and policy identities. Orders were interval incumbent→candidate and topological candidate→incumbent, with fresh memory and output each time.

| Task / arm | Held-out verified champion | SDK attempts | Observed provider invocations | Launcher seconds | Complete tokens / known subtotal |
| --- | --- | ---: | ---: | ---: | --- |
| Intervals / incumbent | No; T2 planning failed after bounded recovery | 21 | 79 | 112.703 | unknown /202126 |
| Intervals / candidate | T1/B2; trusted260 +withheld1012 PASS | 21 | 67 | 70.397 | unknown /145689 |
| Topological / candidate | T1/A1; trusted16 +withheld80 PASS | 12 | 18 | 13.496 | 56801 /56801 |
| Topological / incumbent | T1/A1; trusted16 +withheld80 PASS | 18 | 66 | 101.574 | unknown /92665 |

Boards/selection follow all four terminal branches; selected revisions have exact PASS + fresh ACCEPT and source/check/review/export hash bindings. Both evaluators were independently replayed on each selected export with unchanged hashes. Working directories are not OS security sandboxes; tool traces show no withheld/reference access.

The candidate used six fewer SDK attempts overall, but the changed stagnation decision was never exercised. Stochastic assignments/responses and rate limits differ between runs. These numbers therefore cannot establish a causal efficiency or correctness gain. Aggregate token delta is unknown; `promisingResourceCriterionObserved:false`, `deployCandidate:false`. This pilot shares search ceilings, not strict token/time budgets. Development Codex tokens/cost/time are unavailable, not zero; no hosted Pi SDK/NIM calls were used for preparation.

Provider-invocation counts describe observed `streamSimple` calls, including errors; underlying HTTP transport retries are unmeasured. $0 uses the user's confirmed free NIM billing assumption. Known token subtotals include empty responses with actual usage; they are not complete totals when measurement is missing.

## Actual bug and minimal correction

**Related defect, resolved in current runtime:** Pi initializes all-zero token metadata before receiving usage. Runtime incorrectly treated those defaults as complete measurements on failures and successful responses without usage. [U1–U4](usage-fix/CONTRACT.md) was frozen before regression/code; five real-installed-SDK controls failed before the correction, while four positive controls already passed.

Current runtime `8306824f2f2f59a3df55b9305f1986674b4b321aed0e3b63c8aa989a6b67f1d9` changes only `summarizePiTelemetry` and `summarizeUsage`: retain default-zero rows as missing coverage, preserve positive partial subtotals, and include those subtotals in the run aggregate. Planner/worker/verifier prompts, tools, scheduling, checks, selection, memory, replay and defaults are unchanged. Explicit provider zeros remain unknown because this SDK interface cannot distinguish them from defaults.

The [original-trace recount](usage-fix/recount-live.json) uniquely matches all21 original attempts by journal receipt, identity, ordered sequence, initial prompt/cwd/tools/model and source hashes. Corrected accounting has10 fully measured attempts and11 unknown, including4 with positive partial usage. Complete total is null; known subtotal remains202126, exactly matching41 raw usage chunks. The original reports and all traces remain unedited. The source change was made after closing the live comparison; no extra hosted run is claimed for the fix.

## Verification

- **602/602 Node checks**, zero failures/skips:593 existing plus9 new actual-installed-SDK provenance cases. [Full TAP](usage-fix/full-regression.tap) passed the existing named-log guard.
- **9/9 real-SDK accounting controls**: missing429/HTTP200 usage, explicit-zero ambiguity, native positive read+error, positive empty/error/aborted usage and reasoning non-duplication. [Preserved RED](usage-fix/real-sdk-red-preserved.tap), [GREEN](usage-fix/real-sdk-green.tap), and nine durable reports/receipts for each phase.
- **24/24 inspector controls**, **5/5 preflight-result controls**, existing **2/2 observer controls**; named results inspected independently. Unknown Docker execution stays unscored; actual stdout assertion rejection stays a measured failure.
- **8/8 reference/negative evaluator controls** and **8/8 missing/empty explanation controls**. Interval coverage gap was reproduced before adding its required explanation check; source snapshots/RED remain preserved.
- Current-runtime mixed lifecycle: exact **13-request baseline parity**, then independent exported-champion Docker **PASS14/14**. This is an offline mechanics check, not a second live comparison.
- Independent final Spec:0 unresolved findings; Standards:0 material findings. Root reviewed the runtime diff for unrelated changes.
- [Final offline audit](final-audit.json) confirms the 20 archived source hashes, post-comparison accounting-only diff, named test results, export hashes and unchanged original traces. [Final manifest](final-manifest.json) pins the completed evidence and current supporting files.

## Classification

| Observation | Classification / outcome |
| --- | --- |
| Default zeros called complete usage | Related defect; reproduced, corrected and regressed |
| NIM429, empty or malformed model replies | Safely handled external failures where traced; bounded recovery or explicit FAILED branch/run, no unverified fallback |
| Different call counts without exercising the changed rule | Expected stochastic/external variation; not evidence of benefit |
| Explicit all-zero provider usage lacks provenance | Known conservative SDK-interface limitation |
| HTTP retries, preparation usage and general benefit | Unverified/unmeasured; explicit reasons, no invented values |
| Preflight stdout-only failure, interval explanation coverage, inspector rejection/opportunity gaps | Development supporting defects; reproduced and corrected before final acceptance |
| First explanation gate's unreadable temporary directory / Python inspect-module shadowing | Supporting setup failures; retained, not counted as valid evaluator failures or passes |

No unresolved blocking defect remains for this pilot/U1–U4 scope. Automatic policy improvement, repeated resource-matched benefit trials and a tree-local policy interface are subsequent work; they are not implemented by this result.

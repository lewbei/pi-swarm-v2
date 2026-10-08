# Measured progress and evaluated planner guidance — completion report

## Result

The authorized C/G/B work is complete under the [frozen contract](CONTRACT.md): trusted criterion progress and evaluated model-authored planner guidance are implemented; the four ordinary live comparison runs are recorded and independently inspected. Running the swarm still requires only [pi_swarm.mjs](../../pi_swarm.mjs). Tests, fixtures and evaluation tools are supporting files.

**730/730 current controller/SDK checks passed**, with no failed, skipped or cancelled cases. The fixed baseline's 13 normalized SDK requests remain identical. No confirmed unresolved blocking or related defect was observed within this tested contract.

**The live pilot demonstrated no benefit.** Fixed runs verified 2/2 tasks using 25 inclusive SDK attempts; adaptive runs verified 1/2 using 71. One real guidance proposal and its paired development evaluation ran, but no guidance update reached a later discovery tree. Aggregate token totals were incomplete. These results do not establish causal harm, speed, safety, generalization, learned agency or Dream-RSI paper fidelity.

## Source and compatibility

| Pin | SHA256 |
| --- | --- |
| Before runtime | `edb06a114b9442848f921dbb5c0eefd51f1a044bbd7358101bad1643517b2159` |
| C completed before G | `1c40ed5af31fcd93a747f62c0a2a02df8210aaa4c290d021e47bad59661c30f7` |
| Final runtime | `eed543d4fddf5e2394de171da1dfe82a32e41444f0e1feb3b7ad66b9eeb2b3ef` |
| Reviewed runtime diff | `7494f99944b1a6c857439c04f8b519a0beb785527cafb621bea9aeba79c17787` |

The final source remained frozen throughout final acceptance and live execution. `.env` was unchanged. There is no Git checkout here; [before hashes](before-hashes.json), saved sources and [runtime.diff](runtime.diff) define the comparison. The [final manifest](final-manifest.json) pins runtime, supporting code, documentation and recorded evidence; its [verification record](manifest-verification.json) checks every listed file and the installed SDK entry.

The final gate also reproduced a supporting manifest-format mismatch. The producer was corrected to the auditor's existing path-to-hash interface; runtime and audit rules were preserved. [Diagnosis and original RED](MANIFEST-DIAGNOSIS.md) distinguish this closure-file defect from the swarm contract.

Four fixed independent branches, own-parent revision inheritance, original-baseline trees, exact final PASS + ACCEPT, branch failure ineligibility, all-terminal selection, scoreboard and governed memory remain covered. Empty guidance and an absent criterion catalog preserve default policy/prompt identities. Existing opt-in stagnation proposals remain available.

## C: trusted criterion progress

The optional `criteria` field in the existing check JSON supplies stable IDs and executable argument arrays. The ordinary suite and each criterion run through the existing Docker check isolation. Composite PASS requires every configured check to pass. Printed claims, review wording, artifact hashes and timestamps cannot manufacture progress.

Canonical satisfied/failed/unresolved ID sets distinguish a measured partial repair from a repeated failure. Each result binds its exact artifact, check snapshot, catalog, command, image and revision. Workers receive their own valid parent diagnosis; verifiers receive current measured evidence. These diagnostics cannot grant verified solution memory or replace exact fresh ACCEPT. Additional criteria require additional executable work.

| Contract | Implementation and acceptance evidence |
| --- | --- |
| C1: immutable valid catalog | Check configuration parser and child-copy path; duplicate IDs/invalid commands refused; catalog preserved by the policy evaluation tracer. |
| C2: measured composite verdict | Actual suite/criterion executions and shared evidence guard; suite PASS + criterion FAIL and UNKNOWN produce no verified champion. |
| C3: partial repair and stagnation | `criterionProgress` and canonical progress signature; actual A1 both FAIL → A2 one PASS → A3 both PASS. Unchanged states, fake claims/comments and cycles do not advance the stalled branch. |
| C4: scoped diagnostics/authority | Revision records, own-parent feedback and common criterion guard used by observation, lineage, eligibility, private/shared memory and scoreboard. Foreign/stale/tampered results are refused. |
| C5: regression before fix | [Actual baseline RED](c-tracer-red.tap), [first GREEN](c-tracer-green.tap), seven CLI cases and 32 authority cases; all execute successfully in the final 730-case suite. |

The partial-repair tracer reaches T1/A3 and selects only after all four branches finish. The original branch runner accepts semantic progress sets, but its production tree mapper itself supplies coarse states. This change adds a trusted producer; it does not restore an already-working automatic parser. See [C diagnosis](STAGE-C.md) and [feature map](../../tests/FEATURES.md).

## G: evaluated model-authored planner guidance

Enable `PI_SWARM_POLICY_PROPOSAL=planner-guidance` with `PI_SWARM_POLICY_IMPROVEMENT=1` and the existing `PI_SWARM_POLICY_EVAL_TASKS` pack. Optional initial instructions use `PI_SWARM_PLANNER_GUIDANCE` with `{"schemaVersion":1,"guidance":["..."]}`. [README examples](../../README.md#evaluated-planner-instructions) document the interfaces.

After a completed unsuccessful tree, one no-tool session asks the configured model for bounded reusable planner instructions. Strict guidance-only JSON allows at most eight unique normalized lines and 4096 UTF-8 bytes after redaction. Empty/unchanged, malformed, failed, unmeasured or unexercised candidates retain the incumbent. Instructions reach initial and format-repair planner inputs; guidance-only updates preserve existing limits.

Fresh incumbent/candidate development arms disable nested improvement and start from their own original baseline. Deployment requires exact source-world/proposal/input receipts, changed normalized assignments, no verified success loss, fewer SDK attempts and complete non-increased token/tool measurements. Numeric success, attempts, usage and champion evidence are bound to the actual child world. A changed assignment alone is not causal benefit.

| Contract | Implementation and acceptance evidence |
| --- | --- |
| G1: bounded model authorship | `policyProposals`, strict parser, no-tool proposal session; no-op, malformed, duplicate, oversized, forbidden-field and crashed proposal controls. |
| G2: exact planner inputs and unchanged limits | Frozen optional guidance, initial/repair input receipts and chained policy validation; initial limit mutation and stale receipt controls. |
| G3: fresh evaluated authority | Canonical completed child-world witness binds assignments, delivery, attempts, score, usage and exact champion; forged assignment/score/resource controls fail. |
| G4: inclusive usage and compatibility | Proposal + evaluation + discovery accounting; no nested optimization; old threshold mode, replay/history and actual 13-request fixed parity remain covered. |
| G5: demonstrated lifecycle | [Initial actual RED](g-tracer-red.tap), 19 CLI and 21 guidance authority cases, all passing on final source; preserved local RED/GREEN histories in [G diagnosis](G-DIAGNOSIS.md). |

The scripted positive lifecycle deploys after fresh development arms and solves T2/A1. It accounts for **53 mock SDK attempts = 26 discovery + 1 proposal + 26 evaluation**, and 795 synthetic tokens. Development arms use 17 incumbent versus 9 candidate attempts. This is mechanical evidence: inclusive overhead exceeds the comparable fixed scripted discovery run and does not establish net benefit. Session receipts prove inputs presented to the SDK, not model cognition or end-to-end provider delivery.

## Regression and review gates

| Gate | Actual result and scope |
| --- | --- |
| Current controller/SDK suite | [730/730 PASS](current-regression-final.tap), zero fail/skip/cancel; [exact invocation](current-suite-invocation.json). |
| All top-level historical/current test files | [768/774 PASS](full-regression-final.tap). Six unchanged historical inspectors refuse the different current runtime source. Their snapshots and guards were preserved; these are expected evidence-version refusals, not six unresolved current-controller defects. |
| Fixed baseline parity | [One named PASS](fixed-parity-final.tap); all 13 actual normalized requests match, including mixed solved/repaired/stagnated/failed branches. |
| Source/resource authority | Guidance 21 + existing parameter 21 authority cases pass; actual public mutations fail before the corresponding local fixes. |
| Read-only evidence audit | [Final audit with live summary](final-audit-with-live.json) passes: named-case counts, source pins, 18 source-context READY replays, lineage, inclusive accounting and exact fixed requests. |
| Separate review axes | [Spec](review-spec.md), [Standards](review-standards-final.md), [acceptance](review-acceptance-final.md) and [completed live inspection](review-live-final.md). No confirmed unresolved material contract defect; one optional duplicate literal is a minor maintenance judgment. |

The pre-live reviews retain their original pending-B statements. The completed live peer review and final root audit close that evidence stage; they do not retroactively imply that those reviewers executed provider trials. Wrapper-only TAP, empty test-name patterns and stdout-suppressed setup runs are not counted as passing named cases.

## B: ordinary live DiffusionGemma comparison

[Frozen protocol](benefit-v2/PROTOCOL.md), [inputs](benefit-v2/frozen-inputs.json), [summary](benefit-v2/summary.json) and per-arm `invocation.json`, `run.json` and process-local provider traces are durable. All planner, worker, verifier and proposal calls use the installed real Pi SDK 1.0.0 with NVIDIA `google/diffusiongemma-26b-a4b-it`.

Two discovery tasks use the opposite task as their development pack. Both arms start with four branches, two trees, three permitted revisions, stagnation tolerance one and empty guidance. Criterion catalogs are absent to isolate G. Execution order was intervals fixed → intervals adaptive → topological adaptive → topological fixed. No forced failures, rewritten outputs, artifact interventions or retries of unfavorable completed trials were used.

| Ordinary run | Independently verified task | Inclusive SDK attempts | Observed provider invocations | Tool starts | Executable checks | Launcher time | Complete tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Intervals, fixed | 1 | 14 | 36 | 24 | 6 | 58.926 s | unknown |
| Intervals, adaptive | 0 | 58 | 195 | 30 | 17 | 274.253 s | unknown |
| Topological, adaptive | 1 | 13 | 25 | 16 | 5 | 28.194 s | 77,652 |
| Topological, fixed | 1 | 11 | 28 | 19 | 5 | 21.834 s | 88,374 |
| Fixed total | **2/2** | **25** | **64** | **43** | **11** | **80.760 s** | **unknown** |
| Adaptive total | **1/2** | **71** | **220** | **46** | **22** | **302.447 s** | **unknown** |

Adaptive-minus-fixed: −1 verified task, +46 SDK attempts, +156 observed provider invocations, +3 tool starts, +11 checks, +6.206 s executable-check time and +221.687 s launcher time. Provider observations count SDK `streamSimple` invocations, not HTTP transport retries. Equal configuration ceilings are not strict generated-token or wall-time budget matching.

Intervals adaptive made a real five-line guidance proposal after unsuccessful T1. Fresh topological development arms used 11 incumbent versus 14 candidate SDK attempts; the candidate changed assignments but measurements were incomplete. The gate retained the incumbent (`evaluation_incomplete_or_unmeasured`). T2 had no eligible champion. Its inclusive 58 attempts comprise **32 discovery + 1 proposal + 25 evaluation**. Evaluation champions were never substituted for a failed discovery champion.

Topological adaptive solved in T1 and correctly skipped proposal/evaluation. Thus no evaluated guidance update reached later discovery in either adaptive run. The precise conclusion is **`HYPOTHESIS_NOT_EXERCISED`**, with `benefitDemonstrated:false`; guidance was exercised in development, not deployed discovery. The fixed-reminder follow-up control was conditional on a promising result and was not required after this failed primary gate.

### Independent export checks

| Selected final export | Visible checks | Withheld checks |
| --- | --- | --- |
| Intervals fixed T1/B1 | 260/260 PASS | 1,012/1,012 PASS |
| Topological adaptive T1/A1 | 16/16 PASS | 80/80 PASS |
| Topological fixed T1/A1 | 16/16 PASS | 80/80 PASS |

All three exports passed both scopes in read-only/network-disabled Docker, and artifact/evaluator hashes remained unchanged. The failed adaptive intervals run receives no verified credit. Eight reference/negative evaluator controls passed for the final frozen setup; no private evaluator access was observed in provider traces. The frozen reference ceiling is two verified tasks: observed deficit zero fixed, one adaptive. This finite ceiling is not learned-policy regret or a generalization result.

### Preparation and accounting boundaries

The first archived setup stopped before model delivery because the launcher preset provider/model selectors and suppressed normal runtime registration. It used one controller attempt, zero submitted prompts/provider invocations/tools and unknown tokens. [All 48 archived files remain unchanged](benefit-setup-failure.json). A caller-only correction, five actual offline registration controls and a new frozen `benefit-v2` preceded the four completed trials. No unfavorable model experiment was silently retried.

The observer has four real-SDK offline parity controls; delivery/exercise predicates have ten offline controls. An inherited trace-directory collision and dictionary-representation predicate errors were reproduced before supporting-tool corrections. Final evaluator preparation used eight Docker controls; the earlier setup used another eight. Independent final export replay used six Docker commands. These are separate from discovery timing, not zero-cost omissions.

Known raw token subtotals are 133,272 and 152,997 for the two interval arms. Across tasks they sum to 221,646 fixed and 230,649 adaptive, but **neither is a complete aggregate token total**. Missing measurements remain null with a reason. Codex-assisted preparation tokens, dollars and elapsed effort are unavailable. Reported NIM cost is **$0 under the user's confirmed free-access billing assumption**, not measured provider pricing.

## Observation classification and limits

- **Blocking/related unresolved defect:** none confirmed under C1–C5/G1–G5 and completed B evidence requirements. Reproduced defects corrected during development are documented in the stage diagnoses and failed traces.
- **Safely handled external failures:** 147 native rate-limit outcomes, malformed/empty model replies and exhausted worker recovery. These can end branches FAILED; readable diagnostic artifacts cannot authorize them. They are not 147 controller bugs or a measured HTTP retry count.
- **Expected behavior:** six historical source-pin refusals; retained unmeasured/inefficient guidance; no proposal after an early verified tree; no champion/fallback when all eligible discovery branches fail.
- **Known limitations:** explicitly supplied finite criteria; trusted executable harness; partial provider usage; exact-support historical replay; semantic independence cannot be proved from hashes; working directories are not OS security sandboxes.
- **Unverified observations/claims:** net benefit of adaptive deployment, broader speed/safety, four-versus-one superiority, strict budget-matched agency and general paper fidelity. Two stochastic pairs affected by external failures do not establish causal harm from guidance.

See [gap audit](GAPS.md). No extra runtime feature or favorable repeat trial is needed to complete this contract. The negative pilot closes the requested evidence step; a positive scientific claim would need a separately justified study.

## Reproduce recorded-evidence inspection

```sh
python3 reports/2026-10-06-progress-and-guidance/audit_evidence.py \
  --benefit-summary reports/2026-10-06-progress-and-guidance/benefit-v2/summary.json \
  --output /tmp/pi-swarm-cgb-audit.json
```

This audits recorded evidence and historical replay without new model or executable-check calls. Final test commands are recorded in `current-suite-invocation.json`. The live protocol is preserved for inspection; the completed negative result does not authorize silent repeat trials to seek a favorable outcome.

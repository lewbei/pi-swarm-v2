# Independent final acceptance inspection

Inspected 2026-10-06. Final runtime SHA256:
`edb06a114b9442848f921dbb5c0eefd51f1a044bbd7358101bad1643517b2159`.

Verdict: **the requested bounded D5b mechanism passes the inspected acceptance gates**. No unresolved implementation defect was found in this inspection. This conclusion does not establish a speed, safety, or agency benefit.

## Completed test evidence

- `full-regression-final.tap` contains **646 actual named subtests and 646 passing outcomes**, with 0 failures, cancellations, or skips. Independent inspection matched both the named records and footer: 602 existing checks, 23 D5b CLI controls, and 21 policy-authority controls. A file wrapper was not counted as a passing test.
- `fixed-parity-final.tap` contains the actual mixed CLI acceptance name, with 1 pass and 0 skips. Independently normalized all **13 actual SDK prompt receipts** from `final-fixed-parity-v2/run` against the D2 baseline. Prompt bytes, tools, role/model identity and context match after the declared output/temp-path, check-duration and concurrent-delivery-order normalization.
- The preserved baseline and intermediate RED records distinguish missing functionality from the reproduced frozen-command, earlier-child-check, terminal-evaluation-state and positive-provider-cost defects. The final named controls pass. The counter-reset case passed before any fix; it was not a reproduced defect.

## Fresh deployment and integrity

Read `final-cases-v2/win/run/run.json`, paired child reports, worlds, SDK call receipts and events. The actual CLI mechanism:

1. Retains the initial policy and freezes threshold 1 in T1; all four branches stagnate after two revisions.
2. Publishes the completed T1 world before evaluating fresh independent-task arms.
3. Measures 17 incumbent versus 13 candidate SDK attempts, with complete synthetic usage of 15 tokens per attempt and no tool calls. Candidate A3 actually executes the extra continuation and passes exact checks plus fresh review.
4. Records a source-bound `DEPLOYED` receipt before T2 starts; T2 freezes threshold 2 and selects its independently checked and reviewed A3. Evaluation approval does not authorize that discovery revision.

Independent canonical hashing confirms evaluation and policy receipt contents, receipt/event agreement, both world payload/file hashes, tree-policy bindings, and event order. Both completed evaluation arms carry schema-1 **READY** historical-context proof: the recorded world hash and canonical context hash match their own run/tree/task/runtime/policy/baseline/check identities.

Independent filesystem fingerprints confirm the selected discovery and evaluation revisions, their exported champions, and trusted-check copies still match their recorded hashes. Overall usage includes 30 discovery plus 30 evaluation attempts: **900 synthetic tokens**, rather than reporting evaluation overhead as free. The disabled scripted control uses 28 attempts and 420 synthetic tokens; the positive deployment example therefore does not demonstrate end-to-end savings. The two-task control independently verifies mirrored arm order, four fresh output directories, 60 evaluation plus 30 discovery attempts and 1,350 synthetic tokens.

## Failure and accounting controls

The final CLI controls reject changed original packs, frozen check files/configuration, earlier child check copies and copied runtime source before T2/deployment. Interrupted evaluation records close as FAILED with a reason, elapsed time and measured subtotal. The public authority controls reject stale, foreign, missing or rehashed policy evidence and absent historical proof.

A deliberately crashed evaluation child is explicitly UNVERIFIED; the controller records RETAINED and continues T2 under threshold 1. Unobserved evaluation consumption keeps total tokens and cost unknown, while the known 420-token discovery subtotal survives. Synthetic positive provider pricing also completes correctly and totals the measured per-attempt costs. These are accounting controls, not live billing claims.

## Current live execution

`live-smoke-final/run.json` pins the same final runtime and reports VERIFIED_CANDIDATE at T1/A1. All 10 recorded logical attempts identify provider `nvidia-diffusiongemma` and model `google/diffusiongemma-26b-a4b-it`, covering planner, workers and verifiers. All four branches finish SOLVED; selected A1 has exact PASS plus ACCEPT. Independent world, selected-revision, export and trusted-check fingerprints agree.

The live run stops on its verified first-tree champion; policy evaluation and updates are empty as required. Thus this is a live SDK/runtime smoke, **not a live demonstration of adaptive benefit**. One empty worker reply is recovered by the bounded retry. Complete token usage remains unknown with a reason; the positive measured subtotal is 75,787. Reported $0 is explicitly the user-confirmed NVIDIA NIM billing assumption.

## Observation classification

| Observation | Classification |
| --- | --- |
| Synthetic paired CLI deployment, immutable policies and fresh verification pass | Expected behavior; mechanism acceptance |
| Stale/tampered evidence is refused; no-op or insufficient paired evidence retains the incumbent | Expected behavior |
| Deliberate child crash and the recovered live empty reply | Safely handled external failure |
| General speed, safety, or agency advantage | Unverified benefit; not claimed |
| Coarse progress tracking, historical replay scope, separate workspace copies and broader original integrations | Documented limitations or accepted exclusions; not new core defects |

Final documentation reconciliation is complete. README, REPORT, GAPS and the appended plan completion record consistently report the implemented and verified I1–I6 mechanism, 646 passing checks, the fixed default, fresh first-tree live success without adaptation, and the inclusive evaluation cost. REPORT explicitly compares the synthetic 60-attempt deployment control against the disabled 28-attempt control. Pack identity checks do not prove semantic independence; coarse criterion tracking and general adaptive benefit remain disclosed limitations or unverified claims. Historical planning stages remain separately dated.

`final-audit.json` agrees with the inspected source, named counts, current artifact identities, READY proof, request parity and measurement scope. The root's independent Docker export receipts each record PASS14/14 for the current live and fixed champions with unchanged hashes. The saved comparison of 17 named core function sections and its audit guard support the documented preservation boundary. No inaccurate completion or benefit claim was found in the final documentation.

This inspection read existing evidence and independently recomputed identities/hashes; it added no model calls, Docker runs, source changes or test changes.

# Final Spec review: D5b

Reviewed 2026-10-06 against the frozen [I1–I6 contract](CONTRACT.md), the saved8306824 baseline, and completed runtime SHA256:

`edb06a114b9442848f921dbb5c0eefd51f1a044bbd7358101bad1643517b2159`

**Result: 0 confirmed unresolved material Spec findings under I1–I6.** This is a bounded acceptance conclusion, not a claim that every possible failure has been excluded or that adaptation improves performance.

## Review and execution boundaries

I inspected the actual runtime, saved-source diff, public action/world/replay interfaces, telemetry aggregation, new CLI tests, final reports, fixture provenance and documented scope. The completed diff has293 additions and19 removals, confined to tree-policy authority, bounded evaluation/transition plumbing, overhead/failure reporting and the local numeric-cost correction. Planner/worker/verifier prompt construction, SDK session implementation, tools, memory and scoreboard mechanisms were not rewritten.

I executed the dedicated public CLI fixture with deterministic SDK responses and real local Docker checks, including a three-tree ceiling. The final fixture stopped with a freshly verified T2 champion and one actual DEPLOYED receipt. Both evaluation arms recorded READY validation from the real replay caller. This is controller evidence, not a hosted model trial.

I separately executed all21 named public-API authority checks on the completed source:21 passed,0 failed/skipped. I executed the unchanged legacy-input regression against the preserved pre-correction runtime (RED:1 actual assertion failure) and completed runtime (GREEN:1 pass). These checks require no SDK/Docker invocation.

The root executed the full646-case regression suite, fixed13-request comparison, final live DiffusionGemma run and independent champion checks. I inspected their final TAP/audit/export evidence; I did not rerun that full suite, the hosted calls or those two final export checks. The original-folder capability distinctions come from the separate read-only gap audit; this final review did not repeat that entire repository inspection.

## Contract reconciliation

| Criterion | Inspected implementation and acceptance evidence |
| --- | --- |
| I1 Tree-local freeze | Initial policy stays unchanged; each tree binds its actual policy to action observations and immutable world. Canonical definition, nonnegative bounded revision and deployment receipts govern changed limits. The actual T2 policy passes authority checks; inherited unchanged T3 passes without requiring another update. Fixed13-request parity covers unchanged default behavior. |
| I2 Bounded boundary | Proposal is the existing threshold plus one, below the revision ceiling. It occurs after all branches terminate, finalization/memory/world publication, and normal stopping checks. Champion/check/limit/failure rules retain their authority; no code, prompt or scheduler evolution is introduced. CLI ceiling/no-check/reset controls exercise the boundary. |
| I3 Fresh evaluations | Task inputs/configuration/check snapshots are frozen before evaluation calls; arms use separate ordinary outputs/memory, one tree and disabled recursion. Runtime/model/input/check configuration and complete world context are validated. Final rechecks include earlier child checks/exports as well as pack/source/report/world identities. Mutation/failure and mirrored two-task controls are root-executed. |
| I4 Evidence gate | Actual changed continuation, no per-task verified loss, strictly fewer SDK attempts and complete non-increased token/tool measurements are required. Each arm also requires READY proof bound to the exact context/world. Unexercised/reset/unknown/regressed and legacy missing-proof evidence cannot deploy. Synthetic effort demonstrates this gate only. |
| I5 Audited transition | Canonical chained receipts bind run/task/completed-world identity, incumbent/candidate/next policy and completed evaluated result. Persistence precedes the next tree. Authority controls reject negative/unauthorized revisions, rehashed foreign receipts and source-world identities. Evaluation overhead is included; unavailable coverage remains unknown. Failure closure records interrupted evaluation status/time/subtotals. |
| I6 Preservation and classification | Root646/646,0 skips/cancellations; exact13-request parity; changed-policy offline replay; final live four-branch success and two independent PASS14/14 exports. Reports distinguish scope exclusions, coarse progress, historical replay limits, external anomalies and unverified benefit. One runtime script remains sufficient. |

## Findings that were corrected

The first public authority review reproduced three rehashed-policy acceptance violations. Further actual single-field mutations exposed receipt-ID and completed-world identity omissions. Saved RED logs precede the local guards; final21-case GREEN includes positive deployment/inheritance and those refusal controls.

I identified the positive-cost reducer crash: numeric costs were treated as attempt objects. It predates D5b. Root corrected the numeric sum and unknown-evaluation coverage, with a synthetic-pricing CLI regression. The observed reset counter already reset correctly and needed no patch.

The earlier review missed a caller contract: `openHistoricalReplay` can return UNOBSERVED rather than throw. The evaluator omitted context schemaVersion and ignored the refusal. Root reproduced this with a meaningful public CLI assertion before correction. The completed caller requires READY, and the candidate gate recomputes its context/world binding. I reviewed all other replay callers: historical comparison checks observation/step status; the replay CLI checks transitions/final refusal for its exit status.

The old actual controller fixture has been archived unchanged in `before-fixtures/`. It cannot serve as a positive deployment witness under the corrected gate. I regenerated the positive fixture through fresh execution; no READY proof was invented. The unchanged real legacy input is refused even after its evaluation and receipt are canonically rehashed. Thus the correction has both positive and actual negative machine guards, beyond the disappearance of an error message.

## Reproducible reviewer evidence

- [Authority GREEN](authority-replay-proof-green.tap):21 actual named passes,0 skips.
- [Legacy public-API RED](authority-legacy-proof-red.tap) and [GREEN](authority-legacy-proof-green.tap), using [the explicit runner](check-authority-replay-proof.mjs).
- Positive source: `authority-source-final/run/run.json`, SHA256 `92b0147743d93d3cf3f1adbba95fc25d5c1e44ad30620f4c7defe4572a804aad`.
- Durable positive fixture SHA256 `d50ffb85440cf72ee630def4b85c25f65a5a8df1a2f851f37f9721a0cfda13d9`; provenance records its actual source and runtime. Archived old fixture SHA256 remains `61f7ef52137fd1c25d77752702bb590f10e37b73617f96d6c1d235c4825203ee`.
- [Root final audit](final-audit.json), [646-case final TAP](full-regression-final.tap), and [completed report](REPORT.md) retain the broader execution evidence.

## Documentation conclusions

The final REPORT/README/FEATURES/plan/GAPS distinguish mechanical deployment controls from live adaptive benefit. The fresh hosted run needed no update. Synthetic controls reuse a small executable fixture and account for evaluation overhead; they do not establish semantic independence, end-to-end savings, safety superiority or learned agency. Missing complete tokens remain null; NIM$0 is explicitly a user-confirmed billing assumption. Progress remains coarse, broader guidance evolution is unimplemented, and original Harbor/UI/session/cross-run features remain accepted exclusions.

Three editorial clarifications were reconciled by root and checked in the final text: the21 executed authority cases do not claim a sequence mutation; the before-SDK invalid-configuration statement is scoped to the tested evaluation-pack controls; stale wording asking to finish already completed gates is removed. Root additionally byte-compared17 named core sections against the baseline and retained the matching receipts in `unchanged-core-functions.json`. These documentation/evidence additions identify no material implementation defect. No further runtime/test change was made by this final review.

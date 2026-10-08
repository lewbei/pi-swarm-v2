# Specific verifier repair diagnosis

User's "yeah sure" approves the audit's proposed stronger verifier diagnosis. This is a quality improvement, not correction of a proven controller defect. Baseline `eed543d4fddf5e2394de171da1dfe82a32e41444f0e1feb3b7ad66b9eeb2b3ef` is saved before implementation. The [prior audit](../2026-10-06-feedback-followup/REPORT.md) established correctly delivered but coarse failure feedback, ineffective candidate repair and safe rejection.

## Frozen scope and acceptance

| ID | Observable requirement |
| --- | --- |
| V1 | Add verifier instructions only: for failing checks, identify a concrete source-supported blocker with file/condition, why it violates the task and a minimal repair target. Do not merely repeat the check verdict. If the cause cannot be established, explicitly say undetermined and retain known failing evidence. Do not invent a source location or root cause. |
| V2 | Any counterexample is supported by TASK/CHECK/source; distinguish expected behavior from source-derived prediction and label reasoning as not executed. Existing CHECK EVIDENCE alone authorizes execution claims. Never elevate worker claims or diagnostic reasoning into executable evidence. |
| V3 | Keep existing BLOCKER format, parser, status semantics, unknown/malformed recovery, diagnosis bounds, source scope and fresh PASS + ACCEPT unchanged. Existing same-branch feedback transports that blocker to its next worker. No extra verification calls or new authority fields. |
| V4 | A public CLI RED on baseline precedes the prompt change. Use the independently worked touching-boundary example: erroneous A1 duplicates the unchanged interval; source-supported diagnosis reaches own-parent A2; actual isolated checks pass only after repair and a fresh exact review. Selection still follows all terminal branches. A scripted model establishes instruction/transport mechanics, not model discovery or benefit. |
| V5 | Run relevant current regressions and review the small before/after diff. Check the same archived C1 artifact in two fresh real DiffusionGemma verifier sessions, old versus new prompt, one logical attempt per arm without favorable-result retries. Supply original task/check/artifact only, not the expected diagnosis. Record delivery, model, response, available usage and independent semantic grading. A failed/unhelpful reply is reported honestly; one pair cannot establish general improvement or a champion. |

Preserve one runtime script, worker/planner prompts, four branches, tools, lifecycle, evidence/memory rules and defaults. Existing verifier prompt bytes intentionally change; byte-for-byte legacy verifier request parity is not asserted. No trained weights, parser overhaul, extra retry loop, planner redesign or reopening of the completed negative benefit pilot.

## Execution and boundaries

Intent: make rejected revisions' existing feedback more useful to the next worker. Smallest mechanism: one verifier prompt instruction; the existing BLOCKER consumer needs no change. Independent expected results come from task semantics, trusted checks and the worked nonoverlap trace, not candidate summaries. Root owns runtime; agents may add dedicated supporting tests/fixtures and conduct separate reviews after the contract is frozen.

Stage: **coherent/frozen; implementation authorized**. Test-first slice → local instruction → relevant regressions → isolated paired live diagnosis → separate Spec/Standards review → evidence reconciliation. Areas included: **2 of9 — Runtime, Verification**; authority/change constraints are combined here. Product/delivery/operations expansion is out of scope. Hypothesis of better repairs remains **Not enough evidence**; no success/speed/safety guarantee is made.

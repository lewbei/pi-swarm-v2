# Ordinary live Pi SDK / DiffusionGemma run

## Result

**Task completed; live execution and replay verified.** One ordinary invocation, exit 0, 195.521 seconds. The task was to implement `longest_run(values)`: longest contiguous equal-integer run, earliest tie, half-open indices, empty `(0, 0)`, and no input mutation. No forced first-revision failure, forced planner adoption, provider substitution, or second hosted run was used. Runtime source stayed `4ec380acab195176df117f978c681d468abbc7d66f7d54fed32933f5a0530a19`.

| Branch | Observed outcome | Eligible for selection |
|---|---|---|
| A | A1 checks PASS; both verifier replies malformed; branch FAILED | No |
| B | B1 quoted filenames failed import checks and was REJECTED; B2 repaired locally, PASS + exact ACCEPT | B2 |
| C | C1 checks PASS; both verifier replies malformed; branch FAILED | No |
| D | D1 PASS + exact ACCEPT | D1 |

All four received the same planner approach and original task. The controller waited for all four terminal events before finalizing the board and comparing B2/D1. Comparison returned a supported tie. Exported **B2 is a stable tie representative**, not a uniquely superior solution.

### Independent executable replay

Both eligible final revisions and the exported B2 artifact passed **7/7 visible and 1,098/1,098 hidden cases each**. The hidden oracle enumerates constant slices rather than scanning runs: 1,093 exhaustive cases over three values at lengths 0–6 plus five additional cases (one duplicates an exhaustive input). All three artifact hashes remained unchanged. Hidden tests and reference/control sources were absent from observed provider/tool traces; workspace copies are not an OS security sandbox.

## Acceptance evidence

| Contract | Evidence and conclusion |
|---|---|
| L1, real execution | Installed Pi SDK **1.0.4**, native observation parity 2/2, offline registration READY with zero requests, four branch loops, trees 2 / expansions 3 / stagnation 1. Actual traces use only `nvidia-diffusiongemma`, `google/diffusiongemma-26b-a4b-it`, `openai-completions`. |
| L2, retained measurements | All 14 session attempts, 21 provider stream invocations, raw replies/chunks, tool events, console, report and invocation retained. Wire-confirmed input 64,331 + output 4,703 = **69,034 tokens**. Eleven tool calls. **$0 under the user-confirmed free NIM billing assumption**, not measured pricing. See measurement limitation below. |
| L3, gates and lineage | Shared assignments match; all five revisions have own-parent continuity and current artifact/check binding. Only B2/D1 enter the candidate pool and verified global memory. All four branch ends precede board/comparison/selection. Fresh exact-review and export hashes audited. |
| L4, conditional update | Equation1 objective and explicit lambda 0.1 loaded with the frozen evaluation pack. No proposals/evaluations/updates occurred: **NOT_EXERCISED**, expected after solved T1. Live deployment of revised planner guidance is not demonstrated. |
| L5, withheld replay | Six pre-call Docker controls behaved as frozen: reference passes both evaluators; latest-tie and input-mutation controls fail both with assertions. Three eligible/export artifacts subsequently passed both evaluators without mutation. |
| L6, review and preservation | Read-only independent agent audit and separate executable evidence audit pass core acceptance. All 33,681 prior report files preserved; frozen runtime/input/SDK hashes unchanged. |

## Classified observations

- **Safely handled external failures:** A/C produced four malformed review replies across initial/recovery attempts. A omitted required identity fields; C included a truncated `ISION:` decision prefix. Neither became ACCEPT or verified memory. B1's native write arguments included literal quotes in filenames; checks detected the missing import, the verifier rejected B1, and B2 repaired the branch. These failures reduce observed useful branch completion, despite successful task output.
- **Model interpretation:** B1's verifier explanation about Python's import path was imprecise; the observed source filenames were quoted. That explanation stayed unverified and branch-local. No automatic diagnosis-truth detector is implemented.
- **Known measurement limitation:** Wire usage supplies input/output/total only. Pi SDK assistant events normalize cache-read/cache-write/reasoning to zero, so `run.json` preserves those SDK values. They are **not separately measured provider counts**. `audit.json` records those three provider-detail fields as `null` with the reason. Stream invocations and recorded response statuses do not separately measure internal transport retries; all 21 recorded statuses are 200.
- **Expected behavior:** T1 success stops further trees and planner-improvement evaluation. A tie produces an administrative representative, without a quality-superiority claim.
- **Support-audit correction:** An initial raw task comparison failed because the existing CLI trims the trailing newline. The audit now applies that documented normalization; this did not alter runtime or task semantics. Evidence is preserved in `audit-task-normalization.json`.
- **Unverified:** Real planner-update benefit, live revised-guidance deployment, four-worker speed/safety superiority, and general reliability. One ordinary successful task does not establish these claims.

No blocking or related controller defect was found in the observed execution, gate, lineage, selection, or export behavior. No runtime code changed in this stage. Fine-grained provider usage availability remains the documented limitation above.

## Inspectable artifacts

- [Acceptance contract](PROTOCOL.md), [frozen hashes](frozen-inputs.json), [preflight](preflight.json)
- [Invocation](live/invocation.json), [run.json](live/run/run.json), [events](live/run/events.jsonl), [provider traces](live/run/provider-trace)
- [Exported solution](live/run/champion/solution.py), [explanation](live/run/champion/answer.txt)
- [Replay results](replay.json), [evidence audit](audit.json), [independent review](independent-review.md), [preservation](preservation.json)

Cheapest next scientific step is a separately frozen, heldout, matched-budget comparison of fixed planning versus evaluated planner guidance, including proposal/evaluation overhead. This smoke does not demonstrate a benefit and does not justify forced adoption.

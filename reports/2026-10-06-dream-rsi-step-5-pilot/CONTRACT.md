# D5a: fresh fixed-parameter pilot, frozen before preparation

The user's `next` advances evaluation after D4. Preserve four concurrent fixed branches, own-parent revisions, frozen assignments, all-terminal selection and stop on an exact verified champion. The optional broader scheduling question is pending; this compatible pilot uses existing configuration.

Intent: test whether allowing another repair after a repeated coarse problem state can avoid a costly replan. Classification: **Not enough evidence**. It may instead waste calls. No optimizer or automatic deployment is needed to test this hypothesis.

Runtime baseline: `64f0c39716fbd38d662fc83a628dd14d2e310f81dee4b8b84da2ff3da6f6a0c0`. Use the installed real Pi SDK and NVIDIA `google/diffusiongemma-26b-a4b-it` for every role, with existing observation-only `tests/diagnostics/observe-sdk.mjs`. Keep runtime and defaults intact.

| Arm | Maximum trees | Maximum revisions per branch | Maximum stagnant expansions |
| --- | ---: | ---: | ---: |
| incumbent | 2 | 3 | 1 |
| candidate | 2 | 3 | 2 |

Candidate and comparison rule are fixed before provider calls. Both have equal permitted tree/revision ceilings. This is a settings-controlled resource comparison, not strict token/time budget matching: a Pi invocation may issue several provider requests. Measure the full resource vector.

## Tasks and independent expected results

1. **Interval subtraction:** implement `subtract_intervals(intervals, removed)` in `solution.py`. Inputs are lists of integer half-open intervals with start <= end; ignore empty intervals. Return canonical sorted nonempty disjoint tuples for the input union minus the removal union, merging touching pieces. Preserve both inputs. Handle duplicates, nesting, negatives and arbitrarily large endpoints without enumerating ranges. Explain in `answer.txt`. Visible checks: explicit examples plus endpoint-partition oracle. Withheld checks: independent integer-set oracle on small ranges, plus explicit large-endpoint cases.
2. **Stable topological order:** implement `stable_toposort(nodes, edges)` in `solution.py`. Nodes are unique strings; edges reference those nodes. Return the lexicographically smallest topological ordering; ignore duplicate edges and raise `ValueError` for a cycle. Preserve both inputs; empty nodes return `[]`. Explain in `answer.txt`. Visible checks: explicit examples. Withheld checks: exhaustive permutations on small graphs, including cycles, duplicates and disconnected nodes.

Expected results derive from these specifications and independent oracles, not model artifacts. Freeze specifications, baseline files, checks, observer and launcher hashes before execution. Evaluator preparation must show reference passes and deliberately incorrect implementations fail. Withheld sources are outside supplied workspaces/trusted-check mounts; inspect traces for access. Working directories are not OS security sandboxes.

## Acceptance and interpretation

| ID | Required observation |
| --- | --- |
| E1 | Four ordinary real executions: intervals incumbent then candidate; topological candidate then incumbent. Fresh output/memory, identical baseline/task/model/prompt templates/tools/checks within pairs. Normal planner assignments, path/identity bytes and model outputs can differ. No injection, forced tool, pacing, prompt replacement or artifact intervention. |
| E2 | Four branches terminal before board/selection; own-parent lineage and exact evidence hashes. Only the selected final PASS + ACCEPT champion earns solution credit. Preserve no-champion results. |
| E3 | Reauthorize source/check/review/export identities and hashes. Replay trusted and withheld checks on exact selected exports in network-disabled Docker. Invalid evidence stays unverified and unscored. |
| E4 | Record all planner/repair/worker/verifier attempts, provider requests, available input/output/total tokens, tool starts and launcher time, including failures/retries. Missing usage remains null with a reason. Separate development effort: no hosted Pi SDK/NIM calls precede this pilot; Codex-assisted preparation used model reasoning whose tokens/cost are unavailable, not zero. $0 is the user's NIM assumption for discovery. |
| E5 | Retain runs/attempts/anomalies; report verified held-out success and deltas. Candidate is promising only with no success loss, fewer discovery SDK attempts and no increase in complete aggregate tokens. Report provider calls/time separately. Partial measurement cannot establish benefit. |
| E6 | Identical exercised decisions, lower success, more cost without a success gain, withheld rejection, evaluator access or incomplete comparison do not support deployment. Keep incumbent unless repeated evidence supports a later change. Two tasks cannot prove general improvement. |

D5a evaluates a stationary parameter setting. Genuine between-tree changes need tree-local policy/limit binding and remain a separate OPEN D5b step. Exact historical replay cannot supply changed-policy counterfactuals.

Measurement clarification before execution: the existing observer records each `streamSimple` provider invocation and its response/chunks, not an independent network-level HTTP retry counter. Report observed provider invocations (including observed error outcomes); unobserved transport retry counts stay null with this reason. This preserves E4's honest unavailable-measurement rule.

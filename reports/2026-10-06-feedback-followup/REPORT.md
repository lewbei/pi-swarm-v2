# Failed-tree feedback audit

## Verdict

**The feedback path works; the observed repair did not.** No controller lineage, feedback-delivery or acceptance contract violation was found. Both failed C revisions were rejected, the branch correctly stagnated, and T2 had no eligible champion. No runtime/prompt change or new trial was made.

Scope: existing `intervals-adaptive` live evidence only. Root inspected source, task, trusted checks, exact candidate files, native payloads, tool events and receipts. Two independent read-only peers separately checked the C repair and T2 assignment mapping. Python AST parsing and file hashes were inspected; no candidate/model/Docker execution or new tests were run. The earlier executable failures are recorded live measurements; outputs below are explicitly source-derived traces.

## 1. Concrete C1 → C2 failure

The actual failed check was **explicit 9** in [trusted check.py](../2026-10-06-progress-and-guidance/benefit-v2/live/intervals-adaptive/run/checks/check.py:56):

```python
intervals = [[0, 2]]
removed = [[2, 4]]
expected = [(0, 2)]
```

Half-open intervals touching at 2 do not overlap. In both [C1](../2026-10-06-progress-and-guidance/benefit-v2/live/intervals-adaptive/run/trees/T1/branches/C/revisions/C1/workspace/solution.py:45) and [C2](../2026-10-06-progress-and-guidance/benefit-v2/live/intervals-adaptive/run/trees/T1/branches/C/revisions/C2/workspace/solution.py:45), the same branch is:

```python
if r_end <= start or r_start >= end:
    return [(start, end)] + subtract_recursive(interval, removed_list[1:])
```

The first term emits `(0, 2)`. Recursing with an empty removal list reaches lines 39–40 and emits `(0, 2)` again. **Source-derived output: `[(0, 2), (0, 2)]`.** This violates the actual canonicalization assertion at check.py:35. A minimal equivalent shape is one nonempty base and one nonoverlapping exclusion; unit-coordinate illustration `[[0,1]] − [[1,2]]` has the same duplicate. These traces were not new executions.

The independent [reference](../2026-10-06-progress-and-guidance/benefit-v2/tasks/intervals/reference/solution.py:24) skips nonoverlapping exclusions and emits the surviving base once. The original task already contains this exact boundary example. Both C sources parse successfully; the recorded failures are AssertionError, not syntax errors.

C2 changed documentation/comments and the merge input conversion, but left the faulty subtraction line unchanged. It read the exact C1 file, and its parent hash/continuity receipt was valid. Both actual suite executions exited 1 with the same explicit-9 failure, then each exact-artifact verifier rejected. With no criterion catalog in this pilot, repeated observed FAIL + REJECT correctly reaches `STAGNATED` under the frozen coarse policy. An artifact hash change alone does not count as progress.

## 2. Worker and verifier feedback

C2's [native worker input](../2026-10-06-progress-and-guidance/benefit-v2/live/intervals-adaptive/run/provider-trace/T1-C-C2-worker-015.json:40) contained the exact C1 diagnosis:

```text
VERIFIER REJECT

CHECKS FAIL:
FAIL: AssertionError explicit 9: result must be sorted, disjoint, and merged
```

Its task also contained the concrete boundary example. The controller neither lost the diagnosis nor substituted a sibling's files. All four session requests retained that initial user prompt; the worker read C1 then wrote `solution.py` and `answer.txt`.

The two verifiers saw complete, exact current artifacts and bound failing checks. They echoed the canonicalization failure and returned `BLOCKER: None`, without locating the duplicate-emission line. C2's raw `DECISION: FAIL` is an existing allowed alias normalized to REJECT. Their rejection decisions were safe; diagnostic specificity was limited.

C2's summary claimed prior syntax errors and successful test verification. Source parsing, the actual AssertionError and its read/write/write tool trace do not support those claims. The summary remained unverified data; subsequent executable checks rejected its artifact. This is a model diagnosis/repair failure safely contained by the controller.

## 3. T1 failures → T2 assignments

T2 received all **four prior outcomes and five authorized diagnostic records**, with zero omissions and zero verified-solution records. Its decoded native user input was **7,057 UTF-8 bytes**, exactly matching controller SHA `e38399049cdc153b3c07c4727e13be8b799a0799a53757bf8d4708848117b9c2`. See [actual planner payload](../2026-10-06-progress-and-guidance/benefit-v2/live/intervals-adaptive/run/provider-trace/T2-planner-018.json:38).

| T1 observation | Coverage in T2's returned assignments | Interpretation |
| --- | --- | --- |
| C1/C2 noncanonical output | A explicitly requests canonicalization; D requests disjoint segments and adjacent merging. B/C do not explicitly name that invariant in their instructions. | General requirement partly explicit; exact no-overlap duplication repair unverified. All workers still receive the authoritative full task. |
| D1 returns `[]` when exclusions are empty | Empty-removal identity is not explicitly named in any assignment. | [D1:27–28](../2026-10-06-progress-and-guidance/benefit-v2/live/intervals-adaptive/run/trees/T1/branches/D/revisions/D1/workspace/solution.py:27) explains actual explicit-2 failure. The task's set difference still requires preserving the base union when nothing is removed. Missing assignment detail is not a demonstrated controller violation. |
| A1 missing `solution.py`; B1 missing `answer.txt` | File completion not reiterated in branch assignments. | Both files remain explicitly required by the unchanged task. These are artifact-completion failures. |
| Empty responses/rate limits | No algorithm assignment can demonstrate recovery of unavailable model execution. | Separate execution/provider outcomes from semantic repair. |

T2's A/B retain broadly similar strategies; C changes to iterative fragments and D to segment-set difference. Different wording/strategies do not establish progress or causal memory use. Canonicalization was already in the original task, so its repetition cannot be credited to feedback alone.

## 4. What can be concluded about T2

All **eight T2 worker attempts** had **zero tool starts, zero nonempty assistant responses and 32 native 429 outcomes**. Every branch ended FAILED; missing-file checks cannot assess the planned algorithms' repair quality. No evaluation champion or failed artifact was promoted as a discovery champion.

The evidence establishes feedback delivery and safe failure handling. It does **not** establish that T2 repaired the semantic failures, that a more detailed assignment would have overcome the provider failures, or that feedback improved success/efficiency.

## Classification and next decision

- **Blocking/related controller defect:** none observed under the current contract.
- **Safely handled external/model failure:** malformed candidate logic, ineffective repair, unsupported worker claims, empty output and rate limits were rejected/contained.
- **Expected behavior:** exact revision rejection, own-parent feedback, coarse stagnation, original-baseline replanning and no champion from failed T2 branches.
- **Known limitation:** check/review diagnostics named the violated property without exposing the failing input/output or source-level cause. The worker already had the boundary example but still did not correct the logic.
- **Unverified observation:** semantic effectiveness of T2's plan and causal usefulness of recalled feedback.

A short instruction requesting that workers diagnose the failed condition before rewriting, and that verifiers identify a concrete repair blocker when supported, is a possible quality experiment. A planner could also explicitly map measured task failures to its assignments. These would be new quality requirements, not fixes for a proven delivery bug; prompt text alone cannot guarantee model compliance or a champion. They need a bounded acceptance control and fresh separately justified evidence before benefit claims.

The authorized audit is complete. The completed negative C/G/B pilot stays closed. Archived candidates, runtime, tests and original reports remain unchanged; [evidence.json](evidence.json) records the exact inspected identities and trace receipts.

# Live three-tree diagnostic

Date: 2026-10-04, Asia/Kuala_Lumpur. Result: **PASS after a narrow planner recovery-prompt correction**. Every planner, worker, and verifier used the installed real Pi SDK and NVIDIA `google/diffusiongemma-26b-a4b-it`.

This diagnostic imposed incorrect artifacts in T1 and T2 to exercise three trees without changing the production early-stop policy. T1 returned intervals unchanged; T2 raised `SystemExit(2)` during evaluation. These replacements happened after genuine worker calls and before controller hashing, checks, and independent review. T3 had no interventions. This demonstrates continuation, evidence isolation, and memory delivery. It does not measure natural improvement across trees or establish that four branches are safer than one.

## Completed attempt

| Tree | A | B | C | D | Champion |
|---|---|---|---|---|---|
| T1, imposed check exit 1 | STAGNATED, 2 revisions | STAGNATED, 2 revisions | STAGNATED, 2 revisions | STAGNATED, 2 revisions | None |
| T2, imposed check exit 2 | STAGNATED, 2 revisions | STAGNATED, 2 revisions | STAGNATED, 2 revisions | FAILED, 1 revision | None |
| T3, genuine artifacts | SOLVED, A1 | STAGNATED, B2 | SOLVED, C1 | SOLVED, D1 | **T3/A1** |

All three accepted T3 revisions passed **116/116 executable cases** and received independent `ACCEPT` bound to their exact revision and artifact hash. Selection waited until all four branches ended and chose the first eligible branch in planner assignment order. The exported A1 champion independently passed the unchanged evaluator again in network-disabled, read-only Docker.

The successful attempt took **88.684 seconds**, with 47 session attempts (46 succeeded), 73 tool calls, and **290,927 SDK-reported tokens**. Cost was **$0 under user-confirmed free NVIDIA NIM access**. Missing provider pricing remained separate from this account setting; unavailable reasoning-token measurements remained null.

The earlier failed attempt is retained: T1 completed; T2 planning exhausted its one format repair and stopped safely. It took 107.070 seconds and reported 162,167 tokens. Both attempts together reported 453,094 tokens and $0 account cost. See [summary.json](summary.json) for attempt-separated measurements.

## Actual scoreboard and memory evidence

- T2 planner received all four T1 terminal outcomes and all eight T1 diagnostic entries.
- T3 planner received all eight prior terminal outcomes and the newest eight of 15 prior diagnostic entries. Seven older entries were omitted with explicit reasons.
- The inspector compared receipts with the actual provider request payloads and with source revision/check/artifact identities, rather than trusting receipts alone.
- Workers received their own parent files and diagnosis. Shared diagnostics and sibling histories were omitted from their prompts.
- Every tree started from the unchanged original baseline; later revisions inherited their own branch's parent.
- The final run retained 20 measured diagnostics and three verified solution candidates: T3/A1, T3/C1, T3/D1. T1/T2 failed claims and T3/B failures never became verified solution memory.
- Artifact hashes, trusted check bytes/modes, exported champion bytes/modes, and all-terminal-before-selection event ordering passed inspection.

This remains the agreed run-local memory subset. The original's broader scoped and persistent memory behavior is explained in the [original source comparison](../2026-10-04-rerun-repair/ORIGINAL_SCOREBOARD_MEMORY.md).

## Diagnosis and minimal fix

**Related defect, resolved:** the repair prompt described `focus` as a string, while `parseBranchPlan` requires an array of strings. The initial prompt already supplied the correct schema. Both malformed T2 responses in attempt 1 also omitted `instruction`; responsibility for that omission cannot be assigned to the type mismatch alone.

The smallest reproduction uses the actual malformed reply saved in `tests/fixtures/planner-invalid-focus-response.txt`, through the mocked SDK prompt boundary. The previous mock always returned a valid repaired plan and missed the contradiction. The new regression followed the declared repair shape and failed against the old prompt. Three malformed-repair controls continued to reject missing instructions, scalar focus, and exhausted invalid responses.

Only one runtime string changed: repair now supplies the same explicit four-assignment JSON schema and correct field types. Parsing, one bounded repair, branch lifecycle, tree limits, memory scopes, and champion acceptance remain unchanged. Attempt 2 independently exercised real planner recovery: an initial doubled comma made T2 JSON invalid, and its single repair produced a valid plan.

The runtime changed from `f64ccc28678f6e86383ab319736c0913c81ff4cb16d5211e9606b505e29801fe` to `17ca5791a5dddec97c5185f62d2b20aa13d5858b1ef3034060f9a47ee63a0d0c`. It remained fixed during each measured attempt. [runtime.diff](runtime.diff) contains the complete production change; [regression.diff](regression.diff) records the added regression/mock changes. Diff review found no unrelated production edits.

## Verification

- Regression before fix: **4 passed, 1 failed**, specifically the scalar-focus instruction contradiction; [red log](planner-schema-red.log).
- Targeted regression after fix: **5/5 passed**; [green log](planner-schema-green.log).
- Full coordinator acceptance with existing Docker checks: **30/30 passed**; [log](coordinator-tests.log).
- Actual installed Pi SDK offline tool-protocol replay: **2/2 passed**; [log](protocol-tests.log).
- Existing recorded-provider-recovery inspector regressions: **3/3 passed**; [log](prior-inspector-regression.log).
- Three-tree live inspector: **PASS** against both original temporary artifacts and the durable copy; [acceptance.json](acceptance.json).
- New three-tree inspector regressions: **5/5 passed** on the real evidence and temporary negative controls for stale parents, changed champion bytes, mismatched actual memory payloads, and T3 intervention; [log](three-tree-inspector-regression.log).
- Exported champion recheck: **116/116 passed**; [log](attempt-2/champion-recheck.log).

Offline mocks and protocol replay are distinguished from the two hosted attempts. No tests or edits were performed in the original repository.

## Non-blocking observations

- **Expected behavior:** T1/T2 imposed failures; repeated observed problem states caused stagnation; T3/B's two real revisions repeated the same nested-interval failure and were excluded.
- **Safely handled external failure:** T2/D's two verifier responses supplied an incorrect artifact hash. Checks stayed FAIL, revision stayed REJECTED, verifier stayed UNKNOWN/FAILED, and branch ended FAILED. No earlier or foreign approval authorized it.
- **Safely handled external failure:** twelve SDK error records reported NVIDIA 429 rate limits and subsequently recovered. There were 119 observed provider invocations and 107 captured successful wire responses. Failed requests lacked wire status/chunks; the report preserves that telemetry gap rather than inventing status values.
- **Safely handled external failure:** T2's malformed initial planner JSON recovered through the existing single repair.
- **Unverified observation:** one provider response contained tool-looking text. Text alone is not evidence of a tool execution; SDK tool events are recorded separately.
- **Safely handled environment restriction:** restricted child launches returned EPERM during offline regression development. Launch errors were rejected as invalid execution evidence; approved invocations passed. A new negative-test matcher was also corrected to match Node's actual assertion output; this required no runtime or inspector change.
- **Known limitation:** finite tests establish this task's acceptance, not general correctness. The controlled failures do not establish a causal benefit from memory or comparative four-versus-one reliability. Reasoning-token telemetry was incomplete.

No unresolved blocking or related runtime defect was confirmed after the correction and acceptance checks.

## Retained evidence

- [Attempt 1 report](attempt-1/run/run.json): original failure, unchanged traces and artifacts.
- [Attempt 2 report](attempt-2/run/run.json): completed three-tree run.
- `attempt-*/trace/`: provider payloads/chunks, SDK events, and intervention receipts.
- `attempt-*/run/events.jsonl` and `run/trees/`: exact event ordering, checks, reviews, and parent artifacts.
- `attempt-2/workspace/`, `checks/`, `check.json`, `runtime.sha256`: starting task, trusted evaluator, and tested runtime snapshot.
- [Reproduction settings](attempt-2/command.txt): use fresh output and trace directories.

Copied runtime reports retain their original `/tmp` paths; inspection resolves artifacts relative to the durable evidence directory. HTTP headers were not recorded, configured secrets were redacted, and a literal-secret scan found no configured secret values in the copied artifacts. Workspace copies are separate working directories, not an OS security sandbox; executable checks ran inside Docker.

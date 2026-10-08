# Original extraction — Part 4: own-worker recall

Completed: `pi_swarm.mjs` exposes native Pi SDK `memory_recall` to workers. It searches earlier completed private notes belonging to that worker's current run, tree and branch. One runtime script and the existing command remain sufficient; no runtime dependency was added.

## Acceptance evidence

Original paths are relative to `/home/lewbei/deep_learning/pi+swarm+sol/pi-swarm`.

| Gate | Original reference | Implementation and passing controls |
|---|---|---|
| P4-1: native worker-only tool | `extensions/memory-intent-bridge/index.ts:386-443`; installed SDK custom-tool registration | CLI allowlist/definition assertions; actual Pi SDK native execution and subsequent provider tool message; extra authority argument rejected before callback |
| P4-2: authorize own earlier private sources | `src/memory/intent-runtime.ts:878-1175,1553-1660` | Bound live identity, completed lineage prefix, canonical sources, actual artifact/check hashes; foreign/tampered/missing evidence controls; failed-revision positive controls |
| P4-3: original bounded retrieval | `src/memory/retrieval.ts:267-325,529-785`; `context.ts:244-356` | Original normalization/scorer/tie order; top requested N before packing, no backfill beyond N; escaped untrusted JSONL, 4096-byte UTF-8 cap, exact empty fallback, final-redaction hash controls |
| P4-4: receipts and cancellation | Original intent runtime, adapted to revision reports | `revision.memoryRecalls` and matching events; prepared/rejected distinction; cancelled/stale/bound-identity callbacks; actual SDK/provider result delivery; immutable memory records |
| P4-5: preserve existing behavior | Original branch/tree execution and accepted Parts 1–3 | All 165 existing checks pass; exact-parent diagnosis remains the final existing prompt section; planner/verifier have no recall tool; four branches and final selection unchanged |

Arguments are `{query, limit?}`. Queries must be nonempty and at most 2048 UTF-8 bytes; positive integer limits default to eight and clamp to eight. SDK primitive normalization remains native. Returned tool details contain only the controller recall ID. Other workers' omission details remain in controller reports. Recalling a note neither verifies it nor promotes it.

`PREPARED` means text was prepared by the controller. It does not establish delivery or consumption; the live inspector separately checks the SDK result and the following actual provider request. Cancellation after persistence may retain a prepared audit receipt while returning no text. Rejected active calls retain the cutoff and reason, with no returned-memory hash.

## Baseline, diagnosis and regressions

Before editing, saved [baseline hashes](baseline.json), [source snapshots](before), and a successful reproducible [baseline run](baseline-run/run.json). The frozen requirements and chronological diagnoses are in [plan.md](../../plan.md).

Missing native recall failed against the baseline: [CLI RED](recall-cli-red.txt), [actual SDK RED](recall-sdk-red.txt). During implementation, each reproduced defect received its local correction:

- The finalization validator required checks/verifier evidence from the in-flight revision, excluding valid notes. Validate the completed prefix and separately bind the current revision: [CLI RED](recall-lineage-red.txt), [SDK RED](recall-sdk-lineage-red.txt).
- A safely rejected trusted-check change lacked an audit receipt: [RED](recall-failure-audit-red.txt), [GREEN](recall-failure-audit-green.txt).
- Rehashed noncanonical tags could create a fabricated match. Require canonical empty private tags before ranking: [two RED controls](recall-tags-red.txt), [GREEN](recall-tags-green.txt).
- File-only prompt wording contradicted the new native permission: [RED](recall-prompt-red.txt), [final CLI GREEN](recall-final-green.txt).
- Rejected receipts omitted the parent cutoff. Include it in the common controller receipt: [RED](recall-rejected-cutoff-red.txt), [GREEN](recall-rejected-cutoff-green.txt).

The old three-tool worker expectation was updated to the authorized four-tool interface, retaining planner/verifier restrictions and the no-CLI assertion. No rejection guarantee was removed. Supporting mock recall is opt-in. Independent Standards/Spec passes and root diff review found no additional confirmed acceptance violation.

## Durable checks: 219 passed, zero failed

| Suite | Result | Evidence |
|---|---:|---|
| Existing core: shared/private memory, scoreboard, coordinator | 147/147 | [Final combined log](offline-final.txt) |
| New own-worker recall | 45/45 | Same combined log; [isolated log](recall-final-green.txt) |
| Existing actual SDK protocol and historical inspectors | 18/18 | [Final SDK/historical log](sdk-historical-final.txt) |
| New actual SDK recall controls | 2/2 | Same SDK/historical log |
| New live inspector positive/tampering controls | 7/7 | [Inspector tests](live/inspector-tests.txt) |

Cancellation, stale invocation and final-byte controls also pass independently: [seven controls](recall-cancellation-redaction-green.txt). Inspector mutations use temporary copies and reject missing wire delivery, changed receipt hashes, sibling IDs with refreshed hashes, altered creation events, stale approval and early selection.

## Source-frozen live acceptance: PASS

[Invocation](live/invocation.json): real Pi SDK and `google/diffusiongemma-26b-a4b-it` for planner, workers and verifiers; one tree, four concurrent branches, three permitted revisions. The diagnostic bridge imposed a known incorrect A1 artifact after genuine worker activity but before hashing/check/review, and explicitly asked continuing workers to recall `CHECKS` before editing. Runtime behavior and the later A2 artifact were otherwise unchanged.

| Branch | Final status | Revisions | Result |
|---|---|---:|---|
| A | SOLVED | 2 | A1 FAIL + REJECT; A2 native recall, real repair, PASS116/116 + fresh ACCEPT |
| B | SOLVED | 1 | B1 PASS116/116 + ACCEPT |
| C | SOLVED | 1 | C1 PASS116/116 + ACCEPT |
| D | SOLVED | 1 | D1 PASS116/116 + ACCEPT after bounded empty-response recovery |

A2 received its own unverified A1 episode in **917 UTF-8 bytes**. The [independent inspector](live/inspection.json) confirms exact native text delivery to the following model request, scoped receipts, immutable creation events, lineage and trusted evidence. Ten private records and four global verified facts remain source-linked. Failed A1 was not promoted. All four branches terminated before A2 was selected; the scoreboard remains usable: [snapshot](live/scoreboard.txt).

The independently replayed exported champion passed **116/116** cases: [output](live/champion-replay.txt), [command and before/after hashes](live/champion-replay.json). Artifact SHA-256: `93b477847db4c756366e5d4a7e8d6fe1e7e008d7b54e4fb4b51409721821157c`.

Runtime baseline SHA-256: `79c2401a946de3cd5c4c13cfd49bb82afb89acf3ec911920c0f5cf17edeb6996`.

Tested runtime SHA-256: `738646dc9882784828af6b1464c8ac434a8544b0792553b3c7ab33b4ef55b235`.

[Frozen source](runtime.source.txt), [hash](runtime.sha256), [runtime diff](runtime.diff), [workspace diff](workspace.diff), [supporting-file hashes](final-manifest.json), [run report](live/run/run.json), [events](live/run/events.jsonl) and provider traces under `live/trace` are retained. The runtime hash stayed unchanged through live execution and champion replay.

## Observations and scope

- **Expected behavior:** deliberate A1 failure, rejection and independent A2 continuation; the unmatching A1 summary was omitted by query relevance. Private notes remain unverified even after a successful revision.
- **Safely handled external failure:** D's first worker call returned no assistant text. The existing bounded retry succeeded and D passed checks/review. [Classified observation](live/observations.json). No native tool error was observed in this run.
- **Known evidence limitation:** this is one controlled mechanics test with an explicit recall instruction. Spontaneous useful recall and speed/safety gains remain unmeasured.

Elapsed time: **24.719 seconds**. Recorded usage: 12 measured attempts, 11 successful attempts, 17 tool calls, 27 provider requests and 63046 total tokens. Cost is **$0 under the user's confirmed free NVIDIA NIM setting**. Per-attempt default zero provider prices still remain unknown; the configured free-access assertion supplies the aggregate cost source.

No unresolved defect was found within the Part 4 acceptance scope. Memory remains run-local; remember/forget, global worker recall, historical import/resume, full session authorization, sibling forks and comparative benchmarks remain outside this part. Workspace copies remain separate working directories, not OS security sandboxes.

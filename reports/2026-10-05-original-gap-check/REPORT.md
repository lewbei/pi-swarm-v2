# Original-folder comparison after Part 4

Scope: source inspection requested on 2026-10-05. Compare the original active TypeScript tree/branch composition with the agreed single-runtime implementation, then identify the smallest further parity candidate. Original files and current runtime remain unchanged. No tests or provider calls were run for this comparison; original test assertions below were read, not executed.

## Findings

Original references are under `/home/lewbei/deep_learning/pi+swarm+sol/pi-swarm`.

| Behavior | Inspected original path | Current status |
|---|---|---|
| Fixed branch revisions and terminal-board selection | `src/coordinator/tree-runner.ts:129-224`, `branch-runner.ts:449`; terminal-board tests in `tree-runner.test.ts:333,437` | Agreed core covered. Original branches execute sequentially; our four concurrent loops preserve the agreed all-terminal selection policy. |
| Private records, verified promotion, planner memory | Larger composition `src/adapters/harbor/run-planner-rsi.ts:257-273,412-456` | Covered through the documented artifact-level adaptation. Our verified facts certify exact terminal artifacts, not arbitrary worker prose. |
| Deliberate own-worker recall | `src/memory/intent-runtime.ts:1060-1112`; worker launcher `src/adapters/harbor/memory-bridge-launch.ts:264-277` | Implemented. Our authorization is run/tree/branch/revision based; the original additionally uses sessions, assignments, leases and grants. Full session authorization remains outside the agreed scope. |
| Worker `memory_remember` and `memory_forget` | Active composed launcher above; extension `extensions/memory-intent-bridge/index.ts:281-504` | Genuine broader parity gaps. Automatic summaries/diagnoses already persist; workers cannot explicitly author notes or retire their own notes through tools. |
| Automatic global worker injection | Generic fixed runner supports it, but active tree expansion explicitly injects no memory at `src/coordinator/branch-expansion-runtime.ts:676-717` | Not a missing active tree requirement. Original deliberate recall also selects only private worker scope. |
| Cross-run reuse/resume | Run-root SQLite exists, but driver starts tree 1 and rejects an existing active run (`src/coordinator/planner-rsi-driver.ts:452-480`) | Supported automatic fresh-run import/resume was not established by the inspected entry path. Storage alone does not prove that capability. |
| Procedural skills, reflection and routed recall | `docs/memory/cognitive-memory-v1-freeze.md:37-65`, `step39-freeze.md:12-46` | Skills are optional; reflection/routed retrieval are frozen and the hybrid policy is not enabled as production policy. No automatic extraction is warranted from these benchmark files. |

Entry distinctions matter: the bare single-tree CLI calls `runTreeSwarm` without memory services (`src/adapters/harbor/run-tree-swarm.ts:898-912`). The larger planner composition wires the canonical memory bridge, promotions and planner retrieval. The latter's worker launcher actually enables `terminal,memory_remember,memory_recall,memory_forget`; these tools are not inferred from README descriptions.

Our stopping policy remains an intentional adaptation. A verified champion ends the run, so successful shared facts normally have no later real planner consumer. The original larger driver can continue selected trees. Enabling continuation after success would change the user's agreed behavior and is not proposed here.

## Smallest further parity candidate

**Worker-only `memory_forget({memoryId, reason?})`, restricted initially to earlier own worker-authored private `info` records.** Purpose: retire an obsolete or unhelpful summary from deliberate recall. This candidate expands capability beyond the completed agreed core; its practical benefit is unmeasured.

It can use existing records and ownership fields. Current summaries have `createdByWorkerId: branch.workerId`; required controller episodes have `createdByWorkerId: null`. The original eligibility contract checks matching owner and author, worker scope, unverified trust and active lifecycle (`src/memory/intent-contract.ts:1203-1285`). `intent-runtime.ts:1443-1469` appends `MEMORY_FORGOTTEN`. Original tests at `intent-runtime.test.ts:4239-4369` assert one lifecycle event, later recall exclusion and rejection of foreign, verified, inactive or missing records. `intent-contract.test.ts:1860-1888` rejects controller-authored memory.

Proposed acceptance shape, to freeze before any implementation:

1. Bind calls to the active controller-owned worker revision; model arguments grant no scope or identity.
2. Accept only reauthorized earlier own worker-authored unverified information. Protect controller diagnoses, shared facts and foreign/missing/stale evidence.
3. Preserve original content, provenance, hashes and creation evidence; append an authorized lifecycle observation. Do not silently overwrite immutable source history.
4. Exclude forgotten information from later recall and active private counts. Keep automatic parent diagnosis, promotion, all-terminal selection and stopping unchanged.
5. Reject cancelled/stale invocations and failed persistence safely; demonstrate negative controls before local fixes. Keep one runtime script and existing storage/dependencies.

`memory_remember` remains a later candidate. Its original test explicitly requires immediate read-after-write (`intent-runtime.test.ts:2797-2839`), while current recall accepts only earlier completed revisions. Adding it coherently requires a new authoring/source contract and an explicit decision about current-revision recall; treating it as merely a new tool name would miss that interface change.

The original usage ledger also separates exposure, deliberate recall, explicit application and independently verified outcomes (`src/memory/usage-ledger.ts:1-26`). Our current receipts and diagnostic traces establish preparation/delivery, not causal use. These distinctions should remain; ledger functions alone do not establish that every production caller records those observations.

## Status

Source comparison is complete. No new defect in the agreed core was established by this inspection. The next parity candidate is explained but not implemented or frozen as an implementation contract. No new feature, benchmark or architectural layer is added.

Areas included: 2 of 9 — Runtime and Change. Intent/product purpose and system ownership are covered in the candidate section; code and verification are combined in the source table and proposed acceptance shape. Delivery and operations are deferred because this is inspection only. A table expresses this small comparison directly, so no diagram is needed.

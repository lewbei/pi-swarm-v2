# Part 5 frozen acceptance contract

Authorized by the user saying "ok go" after the original comparison. Purpose: a worker can retire its own earlier unverified summary without erasing creation evidence or repair diagnoses. One runtime script, native Pi SDK, existing planner/check/verifier/selection and stopping contracts remain unchanged. No remember, cross-run import or global worker recall.

## Source and public seams

Original: `pi-swarm/src/memory/intent-contract.ts:1203-1285` requires visible own worker scope, matching author, unverified and active; `intent-runtime.ts:1443-1469` appends MEMORY_FORGOTTEN; reason bound 1024 UTF-8 bytes (`intent-contract.ts:312`). Our visibility is earlier completed revisions in the exact run/task/tree/branch. Public seams: native `memory_forget({memoryId, reason?})`, `retrieveWorkerMemory`, actual worker SDK session, persisted run/events, and scoreboard.

| ID | Acceptance |
| --- | --- |
| F1 | Own earlier completed worker-authored private info may be forgotten. Creation record, content, hashes and memory_created event remain unchanged. Controller append-only memoryForgets records with memoryForgetSchemaVersion 1 bind exact source hash, invoking revision and authenticated identity. Successful action emits memory_forgotten and persists before returning success. |
| F2 | Reject controller episodes, global/verified facts, private sources of promoted facts, foreign ownership/task/tree/run, missing/tampered source/check/artifacts, incorrect lineage, current/future/incomplete sources, stale contexts, extra authority fields and duplicate forgetting. No unauthorized transition. Empty/missing ID and reason over 1024 UTF-8 bytes are rejected. |
| F3 | Forgotten info is omitted with reason forgotten from later recall and active private scoreboard counts. Exact-parent controller diagnosis and check/verifier/champion eligibility remain intact. Invalid/tampered lifecycle ledger fails closed; historical reports without it stay readable. |
| F4 | Worker allowlist and native tool definitions expose recall plus forget; planner/verifier do not. Installed real SDK replay proves native declaration, callback, returned provider tool text and SDK rejection of authority injection. |
| F5 | Cancellation/staleness before commit causes no transition. Async source authorization is followed by a synchronous active/duplicate check and ledger append: this is the commit point. Cancellation after commit may suppress return but cannot erase the audited action. Failed persistence cannot return success. Parallel duplicate calls cannot commit twice, and recall cannot deliver a note forgotten during its async work/persistence. |
| F6 | Actual CLI acceptance exercises forgetting during a continuing worker and saves events/report; live DiffusionGemma controlled A1 failure exercises recall -> forget own info -> recall omission -> real repair -> fresh exact verification and champion replay. Diagnostic instructions are disclosed; this does not prove spontaneous use or speed/safety gains. |

## Delivery gates

Save baseline source hashes and rerun existing 219 checks before edits. First demonstrate F1 failing against current script; then implement vertical slices with relevant negative controls. Run all existing plus new tests, independent Standards and Spec reviews against saved snapshots, freeze source/hash, execute one live controlled test and inspect provider delivery/unchanged creation/private counts and exported check replay. Classify anomalies against acceptance, separating safely handled external failures. Preserve all evidence under this directory.

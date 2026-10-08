# Understanding the original scoreboard and memory

Inspected source root: `/home/lewbei/deep_learning/pi+swarm+sol`. Read-only review of the current TypeScript tree path, its callers, and relevant tests. Original suites were not run; this document establishes source behavior, not end-to-end original runtime validation.

## Scoreboard: an observable status view

The original scoreboard renders Branch, Expand, Verified, Eligible, Terminal, Private, Promoted, and Injected. These describe branch revisions, verification/selection state, and memory activity. It is not a numerical confidence score or a vote.

The display makes no coordination decisions. Missing measurements render as `?`; real artifact mappers leave several memory counts and injection fields null. Demo values are layout examples. See [row definitions](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/tui/swarm-tui-model.ts:29>) and [renderer](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/tui/swarm-tui-model.ts:179>).

The **canonical evidence board** is separate: it joins final branch lifecycle, revision lineage and artifacts, check/verification evidence, independent verifier identities, diagnoses, and memory actually supplied. It rechecks canonical references and rejects stale or foreign evidence. See [global-evidence-board.ts](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/coordinator/global-evidence-board.ts:34>).

The branch controller owns lifecycle decisions; the event projector owns canonical evidence state. The tree summary and final board are created only after every branch is terminal. The inspected original tree runner schedules branches sequentially in plan order; our version schedules independent loops concurrently while keeping the same all-terminal-before-selection rule. See [tree-runner.ts](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/coordinator/tree-runner.ts:163>).

The active original tree selector chooses the **first eligible terminal revision in planner order**, not the highest scoreboard score. See [tree-swarm.ts](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/coordinator/tree-swarm.ts:1156>). It may use an explicitly labeled `best_effort_unverified` fallback when no verified pool exists, and original verified eligibility can accept absent visible checks. See [eligibility.ts](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/selection/eligibility.ts:117>) and [terminal-selection.ts](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/selection/terminal-selection.ts:265>). Our agreed contract is stricter: executable PASS and exact-revision ACCEPT, with no unverified fallback.

An unverified display observation: one original completed-world mapper counts nonexcluded eligibility entries while another mapper uses the actual selection pool. This may display different Eligible values. It was not reproduced or changed and does not establish a runtime selection defect.

## Memory: controlled information transfer

| Stage | Original behavior and authority |
|---|---|
| Private write | Worker requests a note; authenticated controller supplies ownership/task/scope. The new worker record is active and unverified. |
| Retrieval | Controller checks worker/branch/global scope, assignment, lifecycle, authority, trust, task and session access before ranking. |
| Prompt injection | Default worker injection allows up to eight verified records and 4096 UTF-8 bytes; records included/omitted IDs and prompt hash. |
| Worker to branch promotion | Creates a derived record; remains unverified. |
| Branch to global promotion | Requires verified same-task evidence and an independent verifier; creates a verified global `info` record with provenance. |
| Forget/invalidate | Worker forget is limited to its own active unverified private records; historical records persist but are excluded. Authority revocation/revalidation is controller-owned. |

Sources: [intent runtime](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/memory/intent-runtime.ts:687>), [scoped retrieval](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/memory/retrieval.ts:530>), [injection defaults](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/memory/worker-injection.ts:71>), [promotion runtime](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/memory/promotion-runtime.ts:1066>), [forget contract](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/memory/intent-contract.ts:1203>).

Default verified prompt injection and explicit private recall are different policies: private recall may return the worker's own unverified scratch material. A note, retrieval score, or model opinion does not make a claim verified.

## Actual tree wiring matters

The generic branch expansion path passes its own previous verifier diagnosis and honestly records no shared memory in its initial worker prompt. Optional compositions add more capability; the whole memory library is not automatically active in every runner.

The original Planner-RSI composition hosts worker memory intent tools and keeps a canonical `events.sqlite` store, writer, session registry and promotion runtime across trees in the run. After all branches terminate, confirmed claims may undergo canonical promotion; rejected promotions are recorded without changing branch outcomes. Then the final board is materialized.

The next planner retrieves only **global, verified, active, valid-authority, same-task** memory, relevance-ranked and bounded. It uses a tree-entry snapshot with inclusion/exclusion receipts. Persistence of the store alone does not establish automatic memory loading across unrelated runs or tasks.

Sources: [generic branch prompt](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/coordinator/branch-expansion-runtime.ts:682>), [run-level canonical store](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/coordinator/planner-rsi-runtime.ts:78>), [memory bridge composition](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/adapters/harbor/run-planner-rsi.ts:384>), [terminal promotion](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/coordinator/tree-swarm.ts:1018>), [planner eligibility](</home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src/memory/planner-retrieval.ts:201>).

## What our one-script version currently does

| Feature | Current single script |
|---|---|
| Branch's parent files and previous diagnosis | Present; private to that branch |
| Measured PASS/FAIL diagnostics | Present; source-linked and distinct from verified claims |
| Verified candidate memory | Present; only solved terminal PASS + ACCEPT revisions |
| Supplied/omitted context receipts | Present |
| Next-tree planner feedback | Newest eight run-local diagnostic/verified entries, with diagnostics labeled untrusted |
| General remember/recall/forget, relevance retrieval, 4096-byte memory window | Not implemented |
| Canonical worker/branch/global lifecycle, session authorization and SQLite replay | Not implemented |
| Automatic memory loading across runs | Not implemented |

See [planner context](/home/lewbei/deep_learning/pi-swarm-v2/pi_swarm.mjs:835), [branch receipt](/home/lewbei/deep_learning/pi-swarm-v2/pi_swarm.mjs:898), and [memory promotion](/home/lewbei/deep_learning/pi-swarm-v2/pi_swarm.mjs:1191).

Our script stops when a verified champion exists. Therefore normal later-tree feedback chiefly uses failed-tree diagnostics; verified memory is normally saved as final audit evidence rather than reused by another planner. The broader original memory/session/RSI system was excluded from the agreed core scope. These are known scope limitations, not defects newly demonstrated by the rerun.

In this live rerun, the seven revisions generated seven diagnostic entries. Only A2, C1 and D2 were recorded as verified candidates. A1, both B revisions and D1 did not become verified solution memory. This demonstrates the simplified evidence distinction for this task; it does not prove statistical superiority of four branches.

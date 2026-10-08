# Part 7 — optional private note tags

Completed the frozen T1–T5 contract. Runtime remains one `pi_swarm.mjs`.

Workers can save `memory_remember({content:"Equality needs a strict comparator.",tags:["boundary"]})`, then find that unverified private note with `memory_recall({query:"boundary"})`. The body need not contain the label. Tagged notes can be forgotten through the existing tool and leave immutable creation/authoring evidence behind.

## Source and baseline

Original reference: `/home/lewbei/deep_learning/pi+swarm+sol/pi-swarm`.

| Requirement | Original source | Implementation / acceptance evidence |
| --- | --- | --- |
| T1 optional literal tags | `memory/intent-contract.ts:297-301,524-607`; `memory/intent-runtime.ts:402-434,503-532`; `state/projector.ts:685-725` | Native authoring schema and validation; omitted tags default[], explicit invalid inputs reject without side effects;16 entries/64 UTF-8 bytes; literal copy/order/case/spacing |
| T2 safe persistence | Existing source-bound authoring contract | Redaction before hashing followed by validation, frozen arrays, independent record/receipt hashes, expansion/collision rejection |
| T3 retrieval | `memory/retrieval.ts:267-334` | Existing scorer unchanged; tag-only current/prior lookup; weight3, normalized token sets, lexical ties, eight-entry/4096-byte limits, unchanged result JSON |
| T4 trust/lifecycle | Original protected append-only private lifecycle | Tagged forget/omission/count change; rehashed tag tampering rejected by unchanged receipt; automatic-source, lineage, cancellation and exact-promotion regressions retained |
| T5 SDK/regressions | `extensions/memory-intent-bridge/index.ts:283-340` | Actual installed SDK deterministic tagged four-tool lifecycle with exact result delivery; existing authority rejection and swarm checks |

Before edits, Part6's final manifest matched the workspace. The baseline runtime hash was `30b1e86e3f31e7c4038fa0dcafcf95e7077395ea410668acddc1a195a97d2bb5`; its404-check evidence and frozen source were preserved. See `baseline.json`, `baseline-test-results.json`, `before/` and `CONTRACT.md`. The comparison uses explicit snapshots because this checkout has no usable Git repository.

## Reproduction and root causes

1. **Tag-only lookup:** the new public acceptance test failed against the content-only interface:60pass/1fail (`tag-only-red.txt`). Added optional tag validation and allowed valid authored tags through recall;61/61passed (`tag-only-green.txt`). The prior valid-tag rejection expectation was intentionally replaced with nonarray-tag rejection because the interface changed.
2. **Tagged forgetting:** isolated public regression failed at the separate empty-tag guard (`tagged-forget-red.txt`). Limited that guard to automatic summaries;62/62passed (`tagged-forget-green.txt`). Authored notes still pass the full source/receipt authorization predicate.
3. **Sparse array:** `tags:Array(1)` was accepted by my initial validator because `Array.every` skips holes. The no-side-effect regression failed (`sparse-tags-red.txt`). Iterating all positions before validation fixed the local predicate; exact regression passed (`sparse-tags-green.txt`). No prior recurrence was found in project source/tests. This was a related implementation defect, now resolved; the contract did not change.

Callers inspected: private note validation, remember callback/atomic commit, current/prior recall, protected forget ledger, scoreboard counts, automatic-source guards, native SDK registration and worker prompt. Bounds, redaction, source receipts, trust and automatic memory contracts were established before editing. No scorer, coordinator, provider, model or pricing changes were needed.

## Verification

| Check group | Passed |
| --- | ---: |
| Coordinator, private/shared memory, scoreboard, recall, forget, remember |345/345|
| Protocol, recall SDK and previous report inspectors |27/27|
| Forget installed SDK |2/2|
| Forget inspector/tamper controls |19/19|
| Remember inspector/tamper controls |30/30|
| Remember installed SDK, including tagged replay |3/3|
| **Total** |**426/426**|

Zero failed, skipped, cancelled or pending checks. `test-results.json` records each TAP log hash and exact runtime hash. The81 public authored-note checks are included in the345 core checks, not counted twice. Actual SDK: `/home/lewbei/.nvm/versions/node/v22.23.1/lib/node_modules/@earendil-works/pi-coding-agent/dist/index.js`.

Native replay uses deterministic responses through the actual installed SDK, with only an intercepted `offline.invalid` fetch. It verifies declaration, callback dispatch, tag-only recall, forgetting, omission and exact subsequent model-message bytes. No hosted model call was made in this part. Existing inspectors exercise historical frozen live evidence; they are not a new live DiffusionGemma test. No retrieval-quality, speed or general safety claim follows from these checks.

## Review and observations

Independent Standards and Spec reviews used identical pinned before/after evidence:0 documented breaches,0 material smell findings,0 Spec findings. See `REVIEWS.md`. Root inspected the final runtime/test diff for unrelated changes.

| Observation | Classification / outcome |
| --- | --- |
| Old content-only API rejected tags | Expected baseline behavior before this feature |
| Tagged forget retained old empty-tag rule | Related defect during extraction; reproduced and resolved |
| Initial tag validator skipped array holes | Related defect introduced during extraction; reproduced and resolved |
| Invalid/mutated tags excluded or rejected | Expected behavior under the contract |
| No fresh hosted run | Expected offline verification scope; new hosted tag behavior is unverified |
| Tags use token matching and notes remain own/private/unverified | Known scope/limitation; no semantic search or trust upgrade |

No unresolved defect was identified within the agreed Part7 acceptance criteria. Workspace copies remain separate working directories, not an OS security sandbox. Running still requires one runtime script; tests and evidence are supporting files.

Final runtime SHA256: `ffbde39f1b1bfd951d1a06363a7c2fe6a9db0ffcd4e28169b011de63f4818767`. Final source snapshots and `final.diff` isolate this extraction from the preserved baseline; `final-manifest.json` binds source and evidence. Six source/documentation files changed; no new runtime dependency.

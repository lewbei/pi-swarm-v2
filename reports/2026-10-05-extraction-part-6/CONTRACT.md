# Part 6 frozen acceptance contract

Authorized by "yeah sure" after the recommendation: native Pi SDK memory_remember for private unverified info, immediate own-worker recall and forgetting, active private counts, regression checks and one disclosed live DiffusionGemma diagnostic. One runtime pi_swarm.mjs. No other note types, tags/hints, global authoring, cross-run import, full original session framework or performance claim.

## Intent and inspected basis

A worker can deliberately save reference text during coding. Controller-bound authoring evidence makes it recallable immediately without treating it as checked artifact evidence. Automatic completed summaries and controller diagnoses keep their existing strict authorization. Notes cannot be promotion sources. If end-of-revision summaries suffice, this optional feature is unnecessary; practical benefit is unmeasured.

Original sources under pi+swarm+sol/pi-swarm: extension index.ts:283 registers sequential remember; memory/intent-contract.ts:294,419,488 rejects extras, nonempty content with4096-byte original ceiling; memory/intent-runtime.ts:691 assigns authority; session-bound-write.ts:315,371 commits origin binding; intent-runtime.test.ts:2797 proves immediate read-after-write; intent-contract.ts:1203 and intent-runtime.ts:1445 define protected forgetting. Current baseline runtime SHA07265e83bac4e2f26b5b24e74a2b4f71571c762deec7effcd8c1e6e5357fcf22; fresh312 tests pass before edits. Current privateInfoError binds completed summaries to final artifact/check evidence. Authored notes therefore need a separate origin/receipt validator; those prior guards remain unchanged.

## Chosen representation

Native public tool: memory_remember({content}); controller public factory createWorkerMemoryRememberTool({report,tree,branch,revision,log}). No model authority fields. Sequential SDK metadata plus synchronous commit protect concurrent mutation.

Existing memoryRecords schema1 gets private info with origin:"worker_remember" and unique ID runId/revisionUid/remember/N. Controller sets worker/task/run/tree/branch/revision/parent ownership, author, unverified/active, empty tags, immutable content/hash/timestamps. Final artifactSha256 and checkEvidenceSha256 are null: these notes assert no checked solution. Preserve earlier parentArtifactSha256 binding. Input and final redacted content are nonempty and <=4000 UTF-8 bytes, a documented narrower adaptation that fits the existing4000-character reader. No silent truncation. Recall still has eight-entry/4096-byte rendering limits: immediate eligibility does not override relevance, count or byte omissions.

memoryRememberSchemaVersion1 and revision.memoryRemembers hold append-only COMMITTED authoring receipts. Fields bind rememberId (revisionUid/remember/N), toolCallId, authenticated run/task/tree/branch/worker/revision, memoryId, sourceRecordSha256, createdAt and receipt recordSha256. Receipt hashing uses memoryRecordHash and sourceRecordSha256 separately. Raw creation and receipt must agree; remembered text cannot borrow the completed-summary namespace or provenance.

Creation receipt/source identity authorizes current or earlier own notes. Current notes are recallable/forgettable only from their creating active worker revision; earlier notes require completed source revision and branch lineage. No later source is authorized. Automatic summaries/episodes still require earlier completed source, existing checks/artifacts and required exact-parent diagnosis. A stored note remains unverified when the revision later passes or files change; its null final evidence is never filled retroactively. Old reports without authored-note schema remain readable.

## Acceptance gates and public seams

| Gate | Required observable behavior and seam |
| --- | --- |
| R1 authoring | Native factory creates distinct immutable own private info + COMMITTED receipt + matching memory_created/memory_remember events. All are persisted before success. Multiple notes have unique IDs. Rejection changes no note/receipt. |
| R2 recall | Actual native recall in same active revision returns a matching newly authored note when ranking/budget allow. Subsequent own revision can retrieve it. Foreign run/task/tree/branch/worker, missing/changed receipt/content/hash/identity, future or incomplete earlier source and malformed authority are excluded/rejected with reasons. Existing query/ranking/bounds/redaction and summary/check rejection guarantees remain. |
| R3 forget/count | Same-revision and earlier own authored notes can be retired via native forget, with original creation/authoring receipt unchanged and source-bound audited action. Recall reports forgotten and active private count decreases. Protected episodes, verified facts and their automatic sources remain protected. Invalid lifecycle/authoring evidence fails closed; no duplicate retirement, including first revision seed parent. |
| R4 isolation/promotion | Only worker SDK allowlist/definitions include remember. Planner/verifier cannot author notes or receive private notes. Promotion picks exact completed automatic /info ID, never an earlier-inserted authored note; valid terminal promotion/champion still occur. Automatic private IDs retain deliberate note IDs through completion if enumerated there. Four branches, revision inheritance, checks/verifier/selection/limits/defaults/cost remain unchanged. |
| R5 cancellation/failure | Stale/bound identity/aborted callback before commit has no transition. After optional async trusted-check fingerprint, synchronous active/duplicate validation, unique allocation, record and receipt append are the commit point. Postcommit cancellation can suppress return without erasing audited creation. Persistence failure cannot return success. Concurrent calls do not reuse IDs or commit one toolCallId twice. Recall cannot return a note forgotten while async work/persistence runs. |
| R6 evidence | Actual mock CLI saves report/events and source-bound counts. Real installed SDK synthetic replay executes native remember -> immediate recall -> forget -> recall omission and schema authority rejection. Source-frozen real SDK/DiffusionGemma same-worker diagnostic executes the four real tool steps, genuine failed-parent repair, fresh exact PASS+ACCEPT, all-terminal selection and exported champion replay. Provider-native calls, successful result delivery and exact usage/identities are independently inspected. Forced prompts/pacing/intervention disclosed; no spontaneous-use or speed/safety claim. |

## Work order

1. Baseline and contract saved, no code edits before meaningful RED. One public authoring/immediate-recall test -> smallest runtime path -> GREEN.
2. Native CLI wiring/persisted authored IDs and promotion source selection -> compose forget/count -> each relevant RED/GREEN.
3. Add rejection, provenance, old-report compatibility, cancellation/concurrency/redaction/race controls in vertical slices. Existing312 baseline checks remain intact except intentional worker tool allowlist extension.
4. Actual installed SDK native replay and independent Spec/Standards reviews against before snapshots. Reproduce any defect before local correction.
5. Freeze final runtime/hash; run one disclosed live combined diagnostic, inspect raw SDK/provider evidence and replay exported checks; retain external failures and classify by violated criterion. Finish only once all gates pass.

No architectural split or new dependency. Supporting tests/adapters are durable development files. Workspace copies remain separate directories, not an OS sandbox. Original4096 content maximum and multiple types are deliberately narrowed here. The authoring source is a controller-bound operation, not the final artifact/check proof; this distinction is required for same-revision read-after-write.

# Part 6: native private remembering

Status: agreed R1–R6 acceptance gates passed. Runtime remains one `pi_swarm.mjs`; planner, workers and verifiers use the installed Pi SDK and DiffusionGemma.

Before runtime SHA: `07265e83bac4e2f26b5b24e74a2b4f71571c762deec7effcd8c1e6e5357fcf22`.
Final frozen runtime SHA: `30b1e86e3f31e7c4038fa0dcafcf95e7077395ea410668acddc1a195a97d2bb5`.
[Frozen contract](CONTRACT.md), [before hashes](baseline.json), [runtime snapshot](runtime.source.txt), [independent reviews](REVIEWS.md), [test results](test-results.json) and final diff/manifest are retained here.

## What changed

Workers receive native sequential `memory_remember({content})`. The controller saves immutable own-worker unverified `info` with `origin: "worker_remember"`, unique `runId/revisionUid/remember/N` identity and a COMMITTED authoring receipt in `revision.memoryRemembers`. Creation, receipt and matching events persist before success. Input and redacted content must each fit 4000 UTF-8 bytes; invalid input is rejected without truncation.

A valid authored note is recallable and forgettable in its creating active revision. Completed earlier own notes remain available under branch lineage checks. Notes assert no completed solution evidence: final artifact/check hashes stay null, and acceptance never promotes them. Automatic completed summaries and controller episodes keep their prior strict authorization. Completion preserves authored private IDs; promotion selects the exact terminal automatic `/info` record.

Forgetting retains original creation and authoring evidence, excludes the note from future recall and reduces its effective private count. Scoreboard validation checks receipt/source agreement and recognizes reserved authoring identities even if a serialized origin marker is removed. Planner/verifier sessions receive no authoring tools or private note context.

Branch scheduling, fixed assignments, checks, verifier decisions, selection, limits and NVIDIA cost configuration remain unchanged. Supporting tests/adapters are development files; normal runtime does not import them.

## Reproduction and local corrections

The original missing factory was demonstrated by [remember RED](remember-red.txt), then [GREEN](remember-green.txt). Native current-note forgetting first failed the earlier-completed-summary guard, and CLI wiring first lacked remember. Corresponding RED/GREEN logs are retained.

Three related local defects were reproduced and corrected before completion:

| Defect | Root cause and smallest correction | Regression evidence |
| --- | --- | --- |
| Empty failed branch could throw during promotion | Exact source selection introduced unsafe `terminal.uid`, violating the existing missing-terminal contract. Restore optional access. | `empty-branch-promotion-red.txt`, `empty-branch-promotion-green.txt`; public promotion returns SKIPPED. |
| Orphan authored note could inflate private count | Raw private counting lacked authoring evidence validation. Validate both receipts and authored sources before rendering. | `authoring-scoreboard-red.txt`, `authoring-scoreboard-green.txt`. |
| Removing origin bypassed the first count guard | The discriminator itself was mutable. Recognize reserved ID/provenance as well as origin and require validated receipts. | `remember-stripped-origin-scoreboard-red.txt`, `remember-stripped-origin-scoreboard-green.txt`; isolated discriminator controls in `remember-scoreboard-discriminators-green.txt`. |

The later failure exposed a hidden identity-recognition dependency in the first guard; requirements did not change. No architecture redesign followed. Independent Spec follow-up confirmed the defect resolved; Standards found zero documented breaches and one non-blocking possible duplication of the existing identity guards. No unrelated refactor was added.

## Acceptance evidence

| Gate | Passing evidence |
| --- | --- |
| R1 authoring | Native public tests and full mock CLI: exact own identity, unique notes, immutable hashes/events/receipts, persistence-before-success and non-mutating rejection. |
| R2 recall | Same-revision and own-next-revision retrieval; foreign/tampered/missing/incomplete-source exclusions, UTF-8 boundaries and unchanged ranking/budget protections. |
| R3 forgetting/counts | Native current/prior/seed-parent lifecycle, preserved creation, duplicate retirement rejection, effective count decrement and invalid authoring/forget ledger rejection. |
| R4 isolation/promotion | Worker-only actual tool registration; private prompt exclusions; retained private IDs; exact automatic summary promotion and unchanged all-terminal champion selection. |
| R5 failure/cancellation | Stale/bound/aborted guards, persistence failure, postcommit audit retention, distinct/duplicate concurrent authoring and concurrent forgetting before recall delivery. |
| R6 actual execution | Installed SDK native four-step replay and authority rejection; source-frozen real DiffusionGemma four-step lifecycle plus actual A2 repair/fresh verification; independent wire inspection, thirty tamper controls and exported champion replay. |

Final [404/404 checks](test-results.json) pass, with zero failures/skips: core324, historical SDK/evidence27, existing native forgetting2, historical forgetting inspector19, new native SDK2 and new live-evidence inspector30. The previous312-check baseline was freshly reproduced before editing. Direct SDK test invocations preserve named TAP counts instead of treating a file wrapper as a scenario count.

## Live DiffusionGemma diagnostic

[Invocation](live-preflight/invocation.json), [run report](live-preflight/run/run.json), [events](live-preflight/run/events.jsonl), raw provider/SDK traces, [scoreboard](live-preflight/scoreboard.txt), [independent inspection](live-preflight/inspection.json) and [root confirmation](live-preflight/inspection-confirmation.json) are retained. Both inspections report PASS and confirm the current source matches the frozen runtime.

| Branch | Final revision | Outcome |
| --- | --- | --- |
| A | A2 | Controlled A1 FAIL + REJECT, then real A2 repair, PASS116/116 + fresh ACCEPT. |
| B | B1 | SOLVED, PASS + ACCEPT. |
| C | C1 | SOLVED, PASS + ACCEPT. |
| D | D1 | SOLVED, PASS + ACCEPT. |

The same real A2 worker session performed `memory_remember → memory_recall → memory_forget → memory_recall` before its coding task. Actual native wire calls, matching callback/results, successful delivery, immutable note/receipt, forgotten omission and protected parent diagnosis were inspected. The coordinator selected A2 only after four distinct terminal branches and a finalized evidence board.

[Exported champion replay](live-preflight/champion-replay.json) passed116/116 using the pinned image, disabled network and read-only mounts. Champion SHA `4540aef51cfd9496961e6b86637dc9c3471a93c78e85ca4bb9e238e37724394a`, trusted checks and export hashes remained unchanged.

The run took143552ms and recorded13 controller attempts,11 successful attempts,44 actual provider requests and28 tool calls. SDK-reported usage:106707 total tokens (101286 input,5421 output), including failed attempts. Aggregate cost is$0 from the user's confirmed free NVIDIA NIM setting; absent/default-zero per-attempt pricing remains unknown rather than being presented as measured free billing.

Saved memory:15 records comprise10 automatic private records,1 deliberately authored private note and4 verified facts. The authored note was retired without deletion. Active private counts are A4/B2/C2/D2; diagnostics5 and verified memory4. `Injected=no` is expected because this champion ends the one-tree diagnostic.

## Non-blocking observations and limits

Unresolved defects: none found against the agreed R1–R6 gates.

| Observation | Classification | Evidence/handling |
| --- | --- | --- |
| B1/D1 first attempts ended with empty HTTP200 replies | Safely handled external failure | Existing bounded retry produced nonempty second attempts, real checks and fresh ACCEPT. Their8800 tokens remain counted. [Classification evidence](live-preflight/failure-classification.json). These are model replies, not HTTP transport failures. |
| A1/B1 read nonexistent initial `solution.py` | Expected behavior | Input initially contains only `task.md`; native tool errors were returned and workers created solutions. |
| A1 failed checks | Expected behavior | Disclosed diagnostic intervention before hashing/checks/review; real rejection and repair were required. |
| Restricted test runner yielded empty child stdout | Known test-environment limitation | Previously reproduced in baseline; authorized escalated subprocess execution passed. No runtime patch. |
| One tamper test hit complete tool-count validation before its intended callback gate | Related supporting-test defect, corrected | Preserve copied aggregate count consistency while removing the native start; isolated RED retained, all thirty controls now pass. Inspector/runtime unchanged. |
| Initial live execution approval was rejected | Expected approval workflow, resolved | Inspected one541-byte synthetic input and intended NVIDIA destination; [payload evidence](live-approval-evidence.json) supported approval of the same action. Rejected launch made no provider request. |

The original remember tool supports broader types and4096-byte content; this agreed subset uses private info only and4000 UTF-8 bytes. Recall relevance/count/rendering budgets still apply, so storing a valid note does not guarantee a particular query returns it. No cross-run import or full original session authorization was added. Retired text already delivered to an SDK session remains in its history.

This is one synthetic coding task with disclosed A1 intervention, four short forced memory prompts, single-tool preflight loadouts and three-second provider-start pacing. Normal six tools and the original coding prompt were restored. It demonstrates the requested mechanics, not spontaneous memory use, general safety, speed gains or full original parity. Workspace copies are separate directories, not an OS security sandbox.

## Diff and checkpoint

The final code diff includes only the runtime note path/callers, intentional old worker allowlist expectations, one minimal mock mode, focused tests and diagnostic support. Runtime remained unchanged throughout the real run and inspection. Original Part5 SDK/inspector files match before snapshots. Documentation records the feature, scope and evidence.

There is no usable Git checkout (`git rev-parse` exit128), so explicit before/after snapshots define the comparison. The baseline `gitCheckout:true` field recorded path presence; `review-basis.json` preserves the actual probe and correction rather than silently replacing the historical checkpoint.

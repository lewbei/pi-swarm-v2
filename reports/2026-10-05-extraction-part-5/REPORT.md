# Part 5 — native own-worker forgetting

## Result and scope

The single runtime `pi_swarm.mjs` now exposes native Pi SDK `memory_forget({memoryId, reason?})` to workers. It retires only earlier completed, worker-authored, unverified private summaries in that worker's current run/task/tree/branch. Original records, content, creation events and hashes remain unchanged. Append-only source-bound lifecycle actions determine effective active state. Recall omits retired summaries with reason `forgotten`; the scoreboard excludes them from active private counts.

Retirement changes future retrieval and active counts. Text already delivered to the current SDK session stays in its conversation history.

Controller diagnoses, verified facts and their private source summaries remain protected. Planner/verifier tool scope, four concurrent fixed branches, checks, fresh exact-artifact review, all-terminal champion selection, original-baseline replanning, limits, defaults and cost accounting are preserved. Running the swarm still requires one runtime script; tests/adapters are supporting development files. This extraction adds no dependency, remember tool, global worker recall, historical import/resume or full session authorization framework.

The source-frozen live diagnostic completed forgetting, real repair, fresh verification and independent champion replay. All 312 durable acceptance checks pass: 293 runtime/SDK/historical checks and 19 new inspector regressions. Final independent Standards and Spec reviews found no unresolved acceptance defect within this extraction.

## Original behavior and implementation

References under `/home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src`:

| Behavior | Original source | Extraction |
| --- | --- | --- |
| Visible, owned, worker-authored, unverified, active source only | `memory/intent-contract.ts:1203–1285` | Controller-bound tool authorizes an earlier completed own private info record, lineage, checks and actual source files. |
| Bounded reason | `memory/intent-contract.ts:312` | Input reason <=1024 UTF-8 bytes; configured secrets are redacted before action hashing. Redaction may expand stored length. |
| Audited forgetting transition | `memory/intent-runtime.ts:1443–1469` | `memoryForgetSchemaVersion: 1`, append-only `memoryForgets`, matching `memory_forgotten` events, persistence before success. |
| Effective lifecycle projection | Original memory event/projection design | Immutable creation records plus validated retirement actions; recall and scoreboard use the same effective state. |

Authorization checks include exact controller context, own author/scope/task/run/tree/branch, previous completed revision, source-record hash, parent continuity, check identities/snapshot and current source artifact. Protected source, extra authority arguments, stale context, duplicate, malformed or changed evidence is rejected. The original has a larger session authorization system; this extraction uses the already agreed controller-bound runtime boundary.

After asynchronous source checks, final active/duplicate validation and the append happen synchronously. Cancellation before commit makes no transition; after commit it can suppress the returned success while retaining the audited action. A failed persistence operation cannot return success. Recall rechecks effective lifecycle before returning previously prepared text, preventing a concurrent retirement from delivering that note.

## Frozen basis and review

- Before runtime SHA-256: `738646dc9882784828af6b1464c8ac434a8544b0792553b3c7ab33b4ef55b235`.
- Tested/live runtime SHA-256: `07265e83bac4e2f26b5b24e74a2b4f71571c762deec7effcd8c1e6e5357fcf22`.
- [Frozen contract](CONTRACT.md), [baseline hashes](baseline.json), before snapshots and fresh 219-check baseline precede edits.
- [Frozen runtime](runtime.source.txt), [runtime diff](runtime.diff), [supporting diff](workspace.diff) and [final manifest](review-manifest.json) make the changes inspectable. The workspace has no Git checkout; explicit snapshots define the comparison basis.
- Independent Standards review: zero findings. Independent Spec review: one local source-check binding defect, reproduced and resolved; zero unresolved runtime findings. Independent live Spec review confirms F6's substantive gates.

Two defects in the new lifecycle projection were found before completion: missing caller branch/tree binding, then missing source artifact/trusted-check metadata binding. Both have saved smallest-case RED regressions and local corrections. Neither required planner, worker, verifier or coordinator redesign. See [diagnosis](diagnosis.md), `forget-caller-binding-red.txt` and `forget-check-binding-red.txt`.

The new live inspector also inherited an older diagnostic's requirement for a particular native `read` result. A2 genuinely inherited and repaired the failed artifact using native writes. Frozen F6 requires inheritance and actual repair, without prescribing that read call. The intact fixture reproduced this supporting-test mismatch; direct F6 checks and tamper regressions now pass. Further inspector controls exposed missing native-result, successful-delivery, measurement, actual-verifier and terminal-event identity bindings. Each was reproduced before its local guard. Archived inspectors/tests are preserved. Runtime source did not change during any live attempt or inspector correction.

Independent final inspector review confirmed the real selected verifier prompt/current source/checks, identical raw/SDK verdict, exact ACCEPT, four distinct terminal branches and exact board/champion events. Its final source SHA is `a2e070890ca7b229554d356137465db1f7219e9e69c1700468c03b62bee8984e`; its test SHA is `53b72c73055a08b5b86c955a70d6d562687b8f83c9e9d50f3424d5350d9f41df`.

## Acceptance evidence

| Gate | Evidence |
| --- | --- |
| F1: own source retired, immutable creation, audited persistence | Public tool positive test, actual mock CLI and native SDK/live sequence; 16 unchanged live creation records/events and one source-bound forgetting action. |
| F2: authority and evidence rejection | Negative source/identity/parent/check/artifact/protection/input controls in `tests/worker-forget.test.mjs`; native SDK schema rejects injected authority before callback. |
| F3: effective omission, private counts, preserved diagnosis/eligibility | Public recall/scoreboard tests, legacy-report compatibility, tampered lifecycle controls; live A private count 3, protected A1 episode unchanged, fresh A2 champion. |
| F4: native SDK and role scope | Installed SDK synthetic-provider tests exercise declarations, real callback and exact result text in next provider request; live native calls/results captured. Other roles retain their prior tool scope. |
| F5: commit, cancellation, duplicate and recall races | Before/during/after cancellation, stale context, parallel duplicate, persistence rejection and recall-race controls. No false success or duplicate commit. |
| F6: actual CLI and combined live repair | Mock CLI; `live-preflight` real SDK/DiffusionGemma same-session recall/forget/recall, genuine repair, fresh exact checks/review, all-terminal selection and independent Docker export replay. |

Runtime acceptance logs: [264 core/private/shared/scoreboard/recall/forget checks](offline-final.txt), [27 SDK/historical checks](sdk-historical-final.txt), [2 new native SDK checks](forget-sdk-final.txt). All passed, with no skipped checks. A final confirmation rerun also passed all 293 in `offline-confirmation.txt`, `sdk-historical-confirmation.txt` and `forget-sdk-confirmation.txt`. The new tool suite contributes 72 checks; the installed SDK tool suite contributes 2. Synthetic provider replay makes no hosted model request. Existing worker allowlist assertions change only to include the authorized forget tool and preserve planner/verifier exclusions.

The final [19 inspector regressions](inspector-tests-final.txt) passed again in the root's [independent confirmation](inspector-tests-confirmation.txt). They cover intact live acceptance, source/action hashes, unchanged creation content, foreign recalled memory, missing/failed delivery, native file-call identity and failure, missing usage, wrong parents, stale recorded/actual review, foreign champion tree, duplicate terminal identities, early selection and changed replay hashes. The relevant existing 27 SDK/historical checks passed again after this fix in `sdk-historical-post-inspector.txt`. Original RED evidence remains in `inspector-positive-red.txt`, `inspector-native-binding-red.txt`, `inspector-tree-identity-red.txt` and `inspector-verifier-events-red.txt`.

## Live DiffusionGemma result

[Exact invocation and diagnostic adapter hashes](live-preflight/invocation.json), [report](live-preflight/run/run.json), [events](live-preflight/run/events.jsonl), provider/SDK trace files and [scoreboard](live-preflight/scoreboard.txt) are preserved.

Both [final inspection](live-preflight/inspection.json) and the root's [independent read-only confirmation](live-preflight/inspection-confirmation.json) report PASS for all live gates. There was no additional model run for the supporting inspector fixes.

Actual provider/model: `nvidia-diffusiongemma` / `google/diffusiongemma-26b-a4b-it`, using installed Pi SDK. The configured NVIDIA key came from `.env`; its value is omitted. One tree, up to three expansions, four concurrent branch loops. Elapsed 196.483 seconds, process exit0, run `VERIFIED_CANDIDATE`.

| Branch | Revisions | Final state |
| --- | --- | --- |
| A | Imposed A1 failed checks + REJECT; A2 native forgetting, real repair, PASS 116/116 + fresh exact ACCEPT | SOLVED, selected T1/A2 |
| B | B1 PASS 116/116 + ACCEPT | SOLVED |
| C | C1 failed nested-interval check + REJECT; C2 repaired with PASS 116/116 + ACCEPT | SOLVED |
| D | D1 PASS 116/116 + ACCEPT | SOLVED |

Selection happened after all four branch-end events. A2's parent binding/copied workspace matches the failed A1 artifact; native write arguments match the final repaired source. The verifier accepted A2's new artifact hash. Rejected A1 cannot authorize selection or become a verified solution claim.

A2 recalled its own A1 info, natively forgot that exact ID, then recalled the same query with that ID omitted as `forgotten`. Controller receipts, tool-call/result events and actual next-provider tool messages agree. The creation info remains byte-for-byte identical to its original event. Its controller episode remains the exact-parent repair diagnosis. Sixteen raw records comprise 12 private records and 4 verified facts; one private summary is effectively retired, so active private counts are A=3, B=2, C=4, D=2.

The exported champion's independent, network-disabled Docker replay passed 116/116. [Replay evidence](live-preflight/champion-replay.json) records unchanged champion/check hashes and exact image/arguments:

- Champion: `c28939e13cc577a29ab835b8d7e043a4ecafeccacdea86cd46d8dff461712599`.
- Trusted checks: `800f53d1626b94904d5b7d3c2024360da0955bae8791126bdab5bb7c0cc29a70`.

Recorded usage is 96,872 provider-reported tokens: 84,496 input and 12,376 output; aggregate measurement is complete. Recorded cost is $0 under `PI_SWARM_NVIDIA_NIM_FREE=1`, sourced from the user's confirmed free NVIDIA NIM access. Default SDK pricing metadata is not treated as measured free billing. Fourteen controller attempts and 33 tool calls are recorded; a worker attempt can contain multiple model prompts/tool turns, including the disclosed preflight.

## Classified observations and limits

No unresolved runtime acceptance defect was established in this extraction. Non-blocking observations are retained separately:

| Observation | Classification | Contract result |
| --- | --- | --- |
| First live attempt: SDK NVIDIA429 errors and empty responses exhausted A/B recovery; C recovered and an exact C1 champion was selected | Safely handled external failure | Failed branches were ineligible. Native forgetting succeeded, but this attempt did not complete A2 repair gate. |
| Second attempt: model mistyped its recalled memory ID | Safely handled external failure | Exact-ID callback rejected it, no transition occurred, subsequent recall still returned the note. Repair succeeded; combined forgetting gate remained incomplete. |
| Third attempt: A2 did not call optional memory tools | Expected behavior | Availability does not guarantee model use. This attempt did not exercise the deliberate forgetting gate. |
| Third attempt: A2 verifier exhausted valid-output recovery after passing checks | Safely handled external failure | UNKNOWN review/FAILED branch could not win; exact C1 champion selected after all terminal. |
| Final diagnostic: B1 initially returned empty text, then recovered on bounded retry | Safely handled external failure | The branch solved. That empty response includes captured provider token usage and remains included in the total. |
| Imposed A1 failure and naturally incorrect C1 in final diagnostic | Expected behavior | Executable checks and independent review rejected them; their descendants repaired and received fresh verification. |
| New inspector's inherited exact-read requirement | Related defect in supporting inspector, corrected locally | Saved positive RED; direct frozen-F6 checks and tamper regressions preserve the agreed runtime gates. |
| Spontaneous memory use, useful forgetting policy, speed gain or safety gain | Unverified observation | This diagnostic establishes deliberate execution only. |
| Memory is run-local; no automatic prior-run import or remember tool | Known limitation of agreed extraction | Preserved scope, without a new runtime acceptance failure. |

Earlier evidence remains under [attempt1](live/observations.json), [attempt2](live-retry/observations.json) and [attempt3](live-retry-2/observations.json). Each has a real report, trace and incomplete combined-gate result; results were not combined across runs to claim success.

Final diagnostic interventions are explicit: known incorrect A1 artifact before hashing/checks/review, three short real-model memory preflight prompts in the same A2 worker session, respective single-tool loadouts during preflight, then restored five tools and unchanged coding prompt. Provider request starts are paced three seconds apart by a development adapter. The controller/tool/check/verifier outcomes remain real; no programmatic tool execution or synthetic acceptance was substituted. This is one synthetic interval task with disclosed prompting, not a general reliability or performance benchmark.

Workspace copies are separate working directories, not an OS security sandbox. Local record hashes bind inspected evidence and detect inconsistent changes; they do not authenticate a report rewritten in its entirety. Full original session authorization, event signing and global memory governance are outside this part.

No further feature is started by this delivery.

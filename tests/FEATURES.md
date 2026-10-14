# Swarm runtime acceptance map

Baseline source: `pi_swarm.mjs` SHA-256 `c8c33280927d2f1c9374269623c331fea650d24f36b985aad61083aec4f6cc5b`.
Reproducible live baseline report: `/tmp/pi-swarm-baseline-run/run.json` (DiffusionGemma, four checked and accepted worker copies; champion worker-1).

| Required behavior | Original reference | Acceptance evidence |
|---|---|---|
| One planner creates a shared plan and the controller copies it to four fixed branches | User-selected planning policy; original `pi-swarm/src/coordinator/tree-runner.ts` supplies fixed branch lifecycle | `shared-plan.test.mjs`: same full task and identical shared-plan bytes reach A/B/C/D and continuing workers; later tree replans; old four-strategy output fails closed |
| Each branch advances from its own parent revision | `pi-swarm/src/coordinator/branch-runner.ts` | Mixed lifecycle checks B2 parent, copied-workspace continuity, and no sibling adoption |
| Independent branch lifecycles; finalize after all terminal | `pi-swarm/src/coordinator/branch-runner.ts`, `tree-runner.ts` | Mixed lifecycle checks A solves at A1, B repairs at B2, C stagnates, D fails; finalization timestamp follows all branch end times |
| Only final exact `PASS + ACCEPT` candidate can be champion | `pi-swarm/src/coordinator/tree-runner.ts` plus stricter user-approved gate | Mixed lifecycle checks champion identity, artifact hash, and terminal revision |
| Limits are applied after evaluating each revision | `pi-swarm/src/coordinator/branch-runner.ts` | Limit case verifies last revision is checked and successful sibling can still win |
| Repeated semantic states stagnate; generated ids/prose do not count | `pi-swarm/src/coordinator/branch-runner.ts` | C repeats the same observed check/review state with changed revision artifacts |
| No checks means one review-only tree and no champion | User-approved plan | No-check case verifies `STATIC_REVIEW_ONLY`, one tree, null champion |
| Failed/unreviewed artifacts are diagnostics only | Original branch/tree separation; stricter user-approved gate | Mixed case checks C is absent from verified solution memory; lineage/evidence cases cover stale and foreign evidence |
| Revision setup failure cannot block healthy sibling selection | Independent branch lifecycle and failure isolation | `coordinator.test.mjs`: creates a D revision-path collision before expansion, verifies D is FAILED while A is selected and the board finalizes |
| Partial revision records remain safe in later planner context | Replan uses completed outcomes without inventing evidence | `coordinator.test.mjs`: T1 has no champion and D has no checks; T2 still plans and produces a verified champion |
| Verifier feedback survives alongside check output | Branch-local continuation diagnosis | `coordinator.test.mjs`: A1 has PASS checks plus a verifier BLOCKER; A2 receives both and solves |
| Verbose checks cannot crowd verifier feedback out of the next prompt | Bounded branch-local diagnosis | Long-output fixture emits 6 KB after a PASS marker; the next prompt retains the PASS marker and verifier blocker within the 4 KB diagnosis cap |
| Verifier receives all readable current source, including unchanged files omitted from the diff | Exact current-artifact review | `coordinator.test.mjs`: A2 changes only `answer.txt`, verifier still sees inherited `solution.py`; the accepted record binds a complete snapshot to the revision hash |
| Incomplete verifier snapshots cannot authorize acceptance or verified memory | Missing target content forces verifier UNKNOWN | `coordinator.test.mjs`: a binary artifact is listed as omitted, and even a mock ACCEPT with PASS checks does not solve branch A or promote it |
| Planner, workers, and verifiers use in-process Pi SDK sessions | Pi `createAgentSession` API; `SessionManager.inMemory`; planner read-only tools, worker file tools, verifier no tools | `coordinator.test.mjs`: records planner/worker/verifier SDK session receipts, checks model identity and each role's exact tool scope, and rejects any Pi CLI launch |
| Native provider tool calls execute; textual tool-looking output stays untrusted text | Installed Pi SDK OpenAI-compatible provider boundary | `tool-protocol.test.mjs`: actual SDK with offline HTTP replay ignores observed textual tool syntax and executes a native JSON write-call control |
| Live first-revision failure can be repaired and freshly verified | User-approved live repair completion gate | `reports/2026-10-04-interval-repair/acceptance.json`: controlled A1 FAIL + REJECT, real A2 repair PASS 116/116 + ACCEPT; exact parent, fresh verifier, terminal-board timing, and exported bytes checked |
| Large Pi prompts do not hit the OS per-argument limit | Prompt is passed directly to `session.prompt()` | `coordinator.test.mjs`: a 129,000-character task completes all planner/worker/verifier SDK mock calls |
| DiffusionGemma verdict dialect remains bound to the exact target | Exact revision/artifact acceptance | `coordinator.test.mjs`: combined identity line, PASS/FAIL aliases, multiline evidence, thought prefix, and `BLOCKER: None` are parsed; stale identity, contradictory decisions, and incomplete ACCEPT responses fail closed |
| Usage totals reflect Pi's reported total and all invocations | Honest telemetry and missing-value reporting | `coordinator.test.mjs`: checks `totalTokens`, avoids counting reasoning twice, records unavailable reasoning as null, and makes whole-run totals null when a failed call is unmeasured |
| Trusted check snapshot mutation stops replanning | Check evidence is tied to one unchanged trusted snapshot | `coordinator.test.mjs`: mutates the copied harness during T1, records `trusted_check_snapshot_changed`, and verifies no T2 starts |
| Stagnation setting has a valid positive threshold | Configured repeated-state stopping | `coordinator.test.mjs`: zero is rejected rather than terminating every unresolved branch immediately |
| Tree/revision/event identities are inspectable | User-approved schema v2 | Report/event assertions in lifecycle and lineage tests |

Run the durable offline acceptance suite with `node tests/coordinator.test.mjs` from the project root. The suite uses the locally available Docker image and deterministic Pi SDK session mocks; live model behavior is verified separately.

## Part 3 shared memory

`shared-memory.test.mjs` covers canonical global facts and immutable private sources, promotion results/events, completed-tree eligibility, source identity/lineage/hash and artifact/check reauthorization, rejection receipts, deterministic original ranking, eight-entry/4096-byte projection, UTF-8 budgeting, skipping oversized entries, frozen planner repair context, invalid prior-outcome omission and canonical redacted content/tags. Private isolation and legacy scoreboard behavior retain their existing suites. The pure projection seam assumes authorized entries; `retrievePlannerMemory` performs source authorization.

```sh
node --test tests/shared-memory.test.mjs tests/private-memory.test.mjs tests/scoreboard.test.mjs tests/coordinator.test.mjs
```

Source fidelity: the original verifies a specific claim before promotion. This artifact verifier supports a fixed exact-artifact acceptance fact; arbitrary worker prose remains private/unverified. Diagnostic feedback shares the planner byte/count budget as an explicit adaptation. Full memory tools and cross-run loading are outside this extraction.

## Part 4 own-worker recall

| Behavior | Original source under `pi-swarm/src` | Acceptance |
|---|---|---|
| Native worker-only recall; controller binds authority | `memory/intent-runtime.ts:878-1175,1553-1660`; extension `memory-intent-bridge/index.ts:386-443` | `worker-recall.test.mjs` actual CLI; `worker-recall-sdk.test.mjs` real SDK offline native execution and model result delivery |
| Earlier own unverified notes; reject missing, foreign or changed evidence | Same authorization path; `memory/intent-contract.ts:303-310,875-1030` | Failed-check positive controls, source/hash/artifact mutations, invalid arguments and bound callback controls |
| Original relevance; top-N before bounded JSONL packing | `memory/retrieval.ts:267-325,529-785`; `memory/context.ts:244-356` | Unicode ranking/escaping, byte cap, no backfill, exact empty text and final-redaction hash controls |
| Scoped receipts and cancellation; preserve trust/selection | Original intent runtime, adapted to controller revision records | CLI events and immutable ledger controls; rejected/cancelled/stale callbacks; existing coordinator/private/shared/scoreboard suites |

Run `node --test tests/worker-recall.test.mjs`; the SDK test additionally needs `PI_SWARM_REAL_SDK_MODULE` set to the installed Pi SDK entry. The runtime still requires one script. Recall has no write authority, no shared or historical search, and no automatic verified promotion.


## Part 5 — original protected forgetting

| Behavior | Original reference | Acceptance seam |
| --- | --- | --- |
| Only own authored unverified private notes may be forgotten | `intent-contract.ts:1203-1285` | `worker-forget.test.mjs`: protected/foreign/source controls |
| Append forgetting without erasing creation | `intent-runtime.ts:1443-1469` | Actual native result, immutable `memoryRecords`, `memory_forgotten`, source-bound `memoryForgets` |
| Forgotten notes excluded from recall and active private count | `intent-runtime.test.ts:4239-4309`, original scoreboard lifecycle filter | `retrieveWorkerMemory`, actual CLI and `--scoreboard` |
| SDK schema cannot grant identity or scope | `intent-bridge.ts:927-955`, memory extension native tool | Installed SDK `worker-forget-sdk.test.mjs` and live provider wire inspector |

This extraction keeps earlier-completed-revision visibility. It protects controller episodes and private sources of verified facts and introduces no remember tool or full session authorization framework. Frozen F1–F6 contract and evidence: `reports/2026-10-05-extraction-part-5`.

## Part 6 — original private remembering

| Behavior | Original reference | Acceptance seam |
| --- | --- | --- |
| Content-only sequential authoring with controller-assigned authority | `memory/intent-contract.ts:294,419,488`; `memory/intent-runtime.ts:691`; extension `index.ts:283` | `worker-remember.test.mjs`, native `worker-remember-sdk.test.mjs` |
| Immediate own-worker read after write, immutable creation receipt | `memory/session-bound-write.ts:315,371`; `memory/intent-runtime.test.ts:2797` | Same active revision remember/recall, persisted source and COMMITTED receipt, receipt/identity tamper controls |
| Protected forgetting and active private counts | `memory/intent-contract.ts:1203`; `memory/intent-runtime.ts:1445` | Native remember/recall/forget/recall, seed-parent and prior-revision cases, invalid ledger/count controls |
| Notes remain unverified and cannot displace completed-summary promotion | Original private scope and claim promotion; artifact-only adaptation | Mock CLI, exact automatic `/info` source, existing coordinator/private/shared/scoreboard suites |
| Real installed SDK and live provider delivery | Original native SDK tool dispatch | Offline native replay; source-frozen live preflight, independent wire inspection and exported champion check replay |

Frozen R1–R6 contract and before snapshots: `reports/2026-10-05-extraction-part-6/CONTRACT.md`. This stage adds only private info notes; no tags, global authoring or cross-run loading. The runtime remains one script.

## Part 7 — original optional private note tags

| Behavior | Original reference | Acceptance seam |
| --- | --- | --- |
| Optional literal tags, 16 entries and 64 UTF-8 bytes each | `memory/intent-contract.ts:297-301,524-607`; `memory/intent-runtime.ts:402-434,503-532`; `state/projector.ts:685-725` | Public authoring: omitted/default, explicit invalid inputs, sparse arrays, exact boundaries, copied/frozen literal values |
| Final redacted tags bind immutable authoring evidence | Existing source and authoring contract | Independent hashes, valid redaction, expansion/collision rejection without side effects, rehashed tampering excluded from recall/forget/counts |
| Tag-only lookup with original scoring | `memory/retrieval.ts:267-334` | Same/current and completed-prior native recall, normalized token sets, weight3, lexical ties, eight-entry/4096-byte limits |
| Tagged forgetting retains protected source rules | Original append-only private lifecycle | Native forgetting/omission/count change; existing automatic-summary/episode tag-forgery and promotion regressions |
| Native Pi SDK tagged lifecycle and exact delivery | `extensions/memory-intent-bridge/index.ts:283-340` | Installed SDK deterministic remember→tag-only recall→forget→omission replay; original authority-rejection case retained |

Frozen T1–T5 contract: `reports/2026-10-05-extraction-part-7/CONTRACT.md`. This stage supersedes Part6's content-only interface by adding optional tags to deliberately authored unverified private info notes. Automatic summaries and controller episodes still have empty tags. Recall JSON, trust, schemas, coordinator and model configuration stay unchanged. Actual SDK dispatch is verified offline; this stage does not claim a new hosted-model test or retrieval-quality improvement. Running the swarm still requires only `pi_swarm.mjs`.

## Dream-RSI preparation D1 — completed-tree worlds

| Contract | Original reference under `pi-swarm/src/planner` | Acceptance seam |
| --- | --- | --- |
| W1 Finalized worlds after memory promotion | `world.ts`, `world-recorder.ts`; adapted to this script's branch/tree records | `tree-worlds.test.mjs` actual mixed CLI, final board/champion/lineage and event order |
| W2 Frozen versioned policy identity | `policy.ts`; fixed execution-rule identity here, without editable guidance | Two-tree CLI and independent canonical hash checks |
| W3 Exact SDK session-input receipts | Original world's request/context records; explicit session-prompt-only scope here | Independent SDK prompt captures, retries, tools/cwd/model context and baseline parity |
| W4 Create-once publication and receipt-bound audit | `world.ts` create-once writer | Exported publisher/reader; collision, mutation, overwrite and stale/missing/tampered receipt controls |
| W5 Scoped evidence and honest measurement | Original task/evidence/memory/usage world fields | Review-only/partial failure, memory scope, redaction and null/reason controls |
| W6 Preserve current runtime contracts | User-authorized D1 boundary | Existing coordinator, memory, scoreboard and real installed-SDK protocol tests |

Frozen [W1–W6 contract](../reports/2026-10-05-dream-rsi-step-1/CONTRACT.md) and source snapshots precede implementation. Run `node --test tests/tree-worlds.test.mjs` with local Docker access for the executable-check fixtures. Worlds are audit records; no replay, policy improvement, cross-run memory or new runtime module is introduced. Raw full prompts are not newly persisted by the runtime. Exact prompt hashes are not evidence of provider delivery, and referenced artifact paths are not archives or OS sandboxes.

## Dream-RSI preparation D2 — controlled exploration actions

| Contract | Inspected source basis | Acceptance seam |
| --- | --- | --- |
| X1 Explicit live expansion/stop requests | Original `coordinator/branch-runner.ts` exact-head seam; current independent runner | Actual mixed CLI: one initial batch, B2/C2 continuations, four branch stops, run stop after world; exact revision links |
| X2 One strict pure legality gate | Original frozen authority in `planner/policy.ts`; slot/context matching in `replayability.ts` | Exported validator with immutable controller observations and foreign/stale/parent/index/assignment/authority rejection |
| X3 Synchronous live reservations and fail-closed persistence | Current coordinator owns dispatch and lifecycle | Public dispatcher: duplicate races, invalid batches, partial/busy/terminal/limited states and failed persistence |
| X4 Existing branch/run outcomes | Original deterministic lifecycle/terminal selection, current stricter evidence gates | Existing coordinator limit/failure/replan cases plus action-linked controls |
| X5 Prefix-bound receipt history | D1 hashes and immutable world publication | Independent request/observation/receipt hashes, event ordering, redaction and completed-head visibility |
| X6 SDK/memory/world compatibility | Existing fixed execution policy and single-runtime contract | D1/runtime/SDK regressions and captured baseline/final prompt parity |

Frozen [X1–X6 contract](../reports/2026-10-05-dream-rsi-step-2/CONTRACT.md); new durable seam tests in `exploration-actions.test.mjs`. Run `node --test tests/exploration-actions.test.mjs` with local Docker/subprocess access. The original has no Dream-RSI action executor to copy: this is an explicitly scoped adaptation. There is no replay simulation or policy editing, and old D1 records are not retroactively assigned action history.
## D3 historical replay

The frozen [R1–R6 contract](../reports/2026-10-05-dream-rsi-step-3/CONTRACT.md) uses the independently anchored D2 mixed world as its behavioral reference. `historical-replay.test.mjs` exercises the public import/step API and actual command.

## Usage provenance correction

[U1–U4 contract](../reports/2026-10-06-dream-rsi-step-5-pilot/usage-fix/CONTRACT.md) follows an actual SDK429 trace incorrectly reported as measured zero. `usage-provenance.test.mjs` uses the installed real Pi SDK with an asserted `offline.invalid` transport and disabled SDK retries; no Docker or hosted model is needed. Set `PI_SWARM_REAL_SDK_MODULE` to the installed entry and run `node --test tests/usage-provenance.test.mjs`.

| Contract | Observable control |
| --- | --- |
| U1 | HTTP429 defaults; successful/empty HTTP200 without usage; conservative explicit-zero ambiguity |
| U2 | Native planner read with positive usage then error; partial attempt/run subtotals; positive empty/error/aborted usage preservation |
| U3 | Ordinary measured totals/reasoning non-duplication/unknown zero pricing; existing coordinator/NIM cost/lifecycle/SDK regressions |
| U4 | Durable named RED/GREEN SDK receipts, preserved original live traces, full named regression and runtime diff review |

| Criterion | Observable acceptance |
| --- | --- |
| R1 Exact captured prefixes | Four initial seeds; first BATCH reveals only B1; seven actions reach the recorded mixed endings |
| R2 Matching and legality | Exact context and initial SDK witnesses; legal alternatives are UNOBSERVED, illegal actions INVALID_ACTION; neither advances |
| R3 Source consistency | Anchors, action chains, assignment/parent/admission identities, seed facts, first-input provenance and exact champion identity; legitimate partial failures/downgrades remain readable |
| R4 Visibility | Future selection/usage and private prose remain hidden; immutable views; historical-only completion without an invented final observation or run STOP |
| R5 Offline command | Real subprocess bypasses SDK/checks/settings, writes prefixes/full trace, stops at refusal, refuses overwrite and integrity failures |
| R6 Normal-run preservation | Existing action/world/coordinator/memory/scoreboard/SDK suites plus actual 13-request baseline parity and independent exported-check replay |
## D4 historical policy action-trace comparison

[P1–P6 contract](../reports/2026-10-06-dream-rsi-step-4/CONTRACT.md), exercised through `policy-comparison.test.mjs` using the independently anchored D3 historical fixture.

| Criterion | Observable acceptance |
| --- | --- |
| P1 Incumbent and supported tie | Internally reconstructed baseline plus copied trace under another version; one solution credit and13 recorded attempts each |
| P2 Unsupported is unscored | Changed context/action/input, truncated/extra trace and illegal action retain diagnostic prefix with null score/measurements |
| P3 Evidence and effort | Existing terminal eligibility excludes failed-worker diagnostics; no extra-branch bonus; all attempts/retries count; unknown effort remains null |
| P4 Versioned immutable records | Strict copied inputs, identity/trace/criterion/source hashes, isolated candidates and honest recorded usage |
| P5 Offline command | Real subprocess, create-only output, empty/full/unsupported/integrity paths, unavailable execution dependencies |
| P6 Normal preservation | Replay/action/world/runtime/memory/scoreboard/installed-SDK regressions and actual13-request parity; independent export check and dual review |

## D5b bounded evaluated policy updates

[I1–I6 contract](../reports/2026-10-06-dream-rsi-step-5b/CONTRACT.md), exercised by `policy-improvement.test.mjs` and `policy-improvement-authority.test.mjs` through ordinary CLI runs and public exploration observations.

| Criterion | Observable acceptance |
| --- | --- |
| I1 Tree-local freeze | Initial policy remains immutable; T2 uses evaluated revision1; world/action/replay identities bind each tree's actual limits |
| I2 Boundary and bounded proposal | Completed world precedes trial/receipt/T2; missing checks and reached tree/revision ceilings skip proposals; four fixed branches and original baseline restart |
| I3 Fresh ordinary evaluations | New outputs/memory, one-tree children with nested updates disabled, same frozen inputs/model/ceilings; pack/config/source/check/world/report/export mutations rejected |
| I4 Measured evidence gate | Candidate A3 really continues past former threshold; unexercised/reset/unknown/regressed trials retain incumbent; exact fresh checks/review, schema1 READY context proof, fewer calls and non-increased measured tokens/tools |
| I5 Audited lineage and accounting | Chained canonical evaluation/update hashes and events; unauthorized/negative/rehashed policies reject; interrupted trials close FAILED with known subtotals; development overhead counted |
| I6 Normal preservation and gap classification | Existing SDK/runtime/memory/scoreboard/replay regressions; actual fixed request parity and independent exported check; original gap audit distinguishes accepted scope and unverified benefit |

Positive provider-cost aggregation has a durable synthetic-pricing CLI regression. It fixes a pre-existing reducer defect without treating zero provider metadata as measured free billing.


## C/G extension (2026-10-06)

- C1–C5: `criterion-progress.test.mjs` runs actual suite/criterion Docker commands; partial repair reaches A3, unchanged/fake states and cycles stop, criterion FAIL overrides suite PASS, UNKNOWN stays ineligible, and malformed catalogs fail before SDK activity. `criterion-progress-authority.test.mjs` binds real controller evidence across lineage, private feedback, promotion, recall and scoreboard. `policy-improvement.test.mjs` verifies criterion catalogs survive fresh child evaluation.
- G1–G5: `planner-guidance.test.mjs` exercises actual prompt→assignment→worker paths, fresh paired deployment, no-op/malformed/bounded recovery/failed children, initial config, format repair and overhead. `planner-guidance-authority.test.mjs` pins actual controller reports/worlds and rejects forged source/delivery/assignment/proposal/policy receipts through public observation/replay.
- B: `reports/2026-10-06-progress-and-guidance/benefit-v2/PROTOCOL.md` freezes four ordinary live task/arm runs, opposite development tasks, independent visible/withheld controls and inclusive resource accounting. The earlier setup is preserved separately with zero provider submissions. Tests establish mechanics; synthetic gains are not real benefit. The [final report](../reports/2026-10-06-progress-and-guidance/REPORT.md) records 730 current named passes, exact fixed parity and the completed negative/unexercised live comparison.

## Verifier repair diagnosis (2026-10-06)

[V1–V5 contract](../reports/2026-10-06-verifier-diagnosis/CONTRACT.md). `verifier-diagnosis.test.mjs` uses an actual isolated executable checker and a deterministic SDK boundary to verify a source-supported BLOCKER, own-parent repair, fresh exact review and all-terminal selection. Separate controls retain valid undetermined-cause and legacy empty-blocker rejection without inventing success. A prompt-sensitive mock proves requested instructions and transport, not model ability or benefit. Live diagnosis evidence is reported separately when available. No new parser keys, tools, recovery calls or solution authority.

## Single-file root-cause waterfall diagnostics (2026-10-14)

Consolidated directly into `pi_swarm.mjs` (`--scoreboard` / `--watch`) and verified by `tests/scoreboard.test.mjs`:
- Head+tail preservation in `run` (`limit > 4_000`) and `boundDiagnosis` (`limit >= 1_200`) so bottom `AssertionError` / `COUNTEREXAMPLE:` lines are never sliced off by verbose worker output.
- Immediate `await log.save()` flush when `promptSubmitted = true` in `askPiOnce` before `session.prompt(prompt)`.
- Indented root-cause waterfall lines under each branch (`stagnation: SAME_FAILURE` vs `SAME_ARTIFACT`, `witness:`, `verifier-warning: Hallucinated SyntaxError`, `blocker:`, `error:`) and tree-level `Active call:` status.


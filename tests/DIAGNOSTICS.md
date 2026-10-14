# Pi SDK / DiffusionGemma diagnostics

These files support development checks. Ordinary swarm execution still uses `pi_swarm.mjs` alone.

## Offline protocol replay

`tool-protocol.test.mjs` runs the installed real Pi SDK with synthetic HTTP responses injected at the provider boundary. It makes no network calls. It replays the observed textual tool syntax from the earlier addition run, checks that the text executes no tool, and uses a native JSON tool call as a working control that actually writes a temporary file.

```sh
PI_SWARM_REAL_SDK_MODULE=/absolute/path/to/pi-coding-agent/dist/index.js node tests/tool-protocol.test.mjs
```

Passing this test establishes the SDK's handling of these response shapes. The original addition run did not capture HTTP response chunks, so the source of its malformed text remains unverified.

## Controlled live repair benchmark

`fixtures/merge-intervals` contains one newly authored synthetic task and its trusted evaluator: 16 explicit examples plus 100 deterministic generated cases, a graph-component reference, non-mutation checks, and output-type checks. The evaluator is held outside the worker workspace.

`diagnostics/merge-intervals-sdk.mjs` is a test bridge that delegates all model calls and tools to real Pi SDK. It captures provider payloads, response status and chunks, and normalized SDK events; it excludes HTTP headers and redacts configured secrets. After the genuine T1/A/A1 worker completes, it replaces that revision's `solution.py` with a known incorrect implementation **before** coordinator hashing, checks, and review. The intervention is recorded. Later revisions receive real model calls without intervention.

For this fixture, set `PI_SWARM_SDK_MODULE` to the bridge, `PI_SWARM_REAL_SDK_MODULE` to the installed real SDK, and `PI_SWARM_TRACE_DIR` to a separate trace directory. Run the normal script with a fresh copy of the synthetic workspace, `PI_SWARM_CHECK` pointing to a copied check configuration, one tree, and up to three expansions. This bridge is for the controlled merge-intervals diagnostic run because it deliberately replaces A1.

The report inspector checks branch-local parent lineage within the configured expansion limits, failed A1 exclusion from verified memory, real parent-file reading and repair, fresh exact-hash review, all four terminal branches, selection timing, exported bytes, unchanged trusted checks, actual provider/model, and verifier tool scope.

```sh
node tests/diagnostics/check-merge-run.mjs reports/2026-10-04-interval-repair
```

Evidence from the completed run is preserved in `reports/2026-10-04-interval-repair`.

The rerun with real SDK rate-limit recovery is preserved in `reports/2026-10-04-rerun-repair`. The inspector now pairs provider invocations with SDK outcomes, explicitly records failed requests and their later successful recovery, and leaves absent wire measurements null. It still rejects missing error evidence or missing recovery. Run its durable offline regression with `node tests/diagnostics/check-merge-run.test.mjs` in an environment permitting child-process execution. No NVIDIA request or Docker operation is performed by that regression.

## Part 3 bounded shared memory

The source-bound Part 3 run is retained in `reports/2026-10-04-extraction-part-3/live`. With `PI_SWARM_DIAGNOSTIC_MODE=three-trees`, the same bridge replaces every T1 worker artifact with the incorrect identity implementation and every T2 artifact with `SystemExit(2)`, before hashing/checks/review. T3 is untouched. The invocation, tested source/hash, actual provider traces, report/events and exported champion are saved.

```sh
node tests/diagnostics/check-shared-memory-run.mjs \
  reports/2026-10-04-extraction-part-3/live/run \
  reports/2026-10-04-extraction-part-3/live/trace \
  reports/2026-10-04-extraction-part-3
```

The inspector independently reconstructs supplied diagnostic sections and checks their actual captured planner payloads, bounded receipts, private exclusions, immutable source links, all-terminal promotion/selection and final exported bytes. Offline shared-memory acceptance separately exercises planner format repair and verified retrieval. `live/hypothetical-retrieval.json` checks the successful facts through the public seam after completion; there was no actual T4 model call. The production runtime still stops on success.

## Part 4 native own-worker recall

`worker-recall-sdk.test.mjs` uses the installed real Pi SDK with synthetic provider responses and no network calls. Its positive control makes a native `memory_recall` call, executes the controller callback and checks the exact tool text in the model's next request. Its authority-control case proves an extra worker identity argument is rejected by SDK schema validation before controller execution.

`diagnostics/worker-recall-sdk.mjs` delegates to the existing real SDK trace bridge and the single disclosed A1 artifact intervention. It adds a diagnostic instruction asking continuing workers to call `memory_recall` with query `CHECKS` before editing. This tests actual tool delivery and fresh repair/verification; it does not establish spontaneous recall or a speed/safety benefit.

```sh
node tests/diagnostics/check-worker-recall-run.mjs \
  reports/2026-10-05-extraction-part-4/live \
  reports/2026-10-05-extraction-part-4
```

The read-only inspector checks captured SDK results and subsequent provider tool messages against controller receipts, byte/hash bounds, own private source records, immutable creation events, exact acceptance, artifact/check identities and selection after all four branches finish. Separate `live/champion-replay.txt` and `live/champion-replay.json` retain the exported champion's independent Docker replay. `PREPARED` alone is not proof the model consumed a tool result. See the Part 4 report for final results and classified observations.


## Part 5 native own-summary forgetting

`worker-forget.test.mjs` exercises the public tool, actual mock CLI and scoreboard: authored-source ownership, immutable creation evidence, protected episodes/promoted facts, lineage and ledger bindings, UTF-8/redaction, cancellation, parallel duplicate calls, persistence errors and recall races. `worker-forget-sdk.test.mjs` replays real installed SDK native recall → forget → recall and authority-field rejection with synthetic responses and no network.

`diagnostics/worker-forget-sdk.mjs` delegates to the real trace bridge and A1 artifact intervention, then asks A2's model to recall its own earlier summary, forget that returned info ID, recall its omission and repair. Target ID and a short query token are selected from the controller report; the diagnostic instructions are explicit. This does not measure spontaneous tool use or speed/safety gains.

The completed Part 5 diagnostic uses `worker-forget-preflight-sdk.mjs`. It sends three short real-model prompts in the same A2 SDK session, exposing recall, forget and recall in sequence. Each step requires a persisted controller receipt/action and an actual successful native tool result. It restores the original five worker tools before the unchanged coding prompt. The public installed SDK prompt method bypasses diagnostic prompt decorators while preserving provider/event capture. `worker-forget-paced-sdk.mjs` spaces provider request starts by three seconds after earlier NVIDIA429 failures; the four branch loops still run concurrently. These are development adapters, with their hashes, exact invocation and interventions in `live-preflight/invocation.json`.

```sh
PI_SWARM_REAL_SDK_MODULE=/absolute/path/to/pi-coding-agent/dist/index.js node tests/worker-forget-sdk.test.mjs
node tests/diagnostics/check-worker-forget-run.mjs reports/2026-10-05-extraction-part-5/live-preflight
node tests/diagnostics/check-worker-forget-run.test.mjs
```

## Part 6: deliberate private remembering

`worker-remember-preflight-sdk.mjs` delegates to the installed Pi SDK and the original merge-intervals diagnostic bridge. In the same T1/A/A2 worker session it asks the real model to remember a short private reference, recall it immediately, forget its returned exact ID, then recall the omission. Each step exposes only its requested native tool; the original six worker tools are restored before the unchanged coding task. The adapter persists accumulated provider/SDK traces after each preflight and spaces provider request starts by three seconds. The bridge retains its disclosed incorrect A1 artifact before hashing/checks/review. These interventions exercise deliberate use; they do not measure spontaneous use, speed or general reliability.

The frozen runtime, invocation and live evidence belong in `reports/2026-10-05-extraction-part-6/live-preflight`. `check-worker-remember-run.mjs` independently binds authored notes to controller receipts, immutable creation/events and actual successful native wire/results. It checks same-session recall/forget/omission, actual planner/verifier prompt privacy, genuine repair, fresh exact verification, all-terminal selection, honest usage, scoped active counts and independent exported-champion replay. The separate tamper suite retains the prior nineteen safety controls and adds eleven authoring/privacy controls; there are no fixture-dependent skips.

```bash
PI_SWARM_REAL_SDK_MODULE=/path/to/installed/pi-coding-agent/dist/index.js node tests/worker-remember-sdk.test.mjs
node tests/diagnostics/check-worker-remember-run.mjs reports/2026-10-05-extraction-part-6/live-preflight
node tests/diagnostics/check-worker-remember-run.test.mjs
```

Offline SDK replay uses deterministic native SSE and no network. The live adapter is a development fixture, not a default runtime dependency. Preserved Part 5 inspectors continue to validate their historical evidence against their own frozen source.

The live inspector checks frozen source hashes, unchanged creation events, source/check/champion bytes, the before/after recall receipts, actual provider-native calls and returned tool text, protected parent diagnosis, scoreboard active counts, parent inheritance, genuine file repair, fresh review and selection after all branches finish. Its own core checks implement frozen F6; archived inspectors retain their historical diagnostic criteria. The separate exported champion Docker replay is retained. Controller receipts alone do not establish provider delivery.

Earlier attempts remain under `live`, `live-retry` and `live-retry-2`, with their incomplete combined-gate results and classified observations. The Part 5 report explains the diagnostic changes and the inspector dependency correction. Positive and tampered-evidence regressions operate on copies of the saved source-frozen live fixture and make no provider requests.

## Root-cause failure debugging & environment drift doctor

`diagnostics/inspect-problem.mjs` provides a read-only root-cause debugger for both `pi_swarm.mjs` run directories (`run.json` + `events.jsonl`) and the deterministic acceptance pilot (`reports/2026-10-07-deterministic-acceptance-pilot`). Rather than forcing users to grep raw multi-megabyte JSON artifacts, it classifies each revision or pilot case into explicit failure stages (`WORKER_EXECUTION_ERROR`, `CHECK_COUNTEREXAMPLE_FAILURE`, `CHECK_ARTIFACT_INTEGRITY_ERROR`, `VERIFIER_PROTOCOL_FAILURE`, `VERIFIER_FALSE_BLOCKER_ON_PASS`, `STAGNATED_SAME_ARTIFACT`, `STAGNATED_SAME_FAILURE`, `VERIFIED_ACCEPTED`), formats exact executed check counterexamples (`input -> expected vs actual`) and terminal traceback lines, surfaces interrupted in-flight slots with write-ahead step journal tooling (`WriteAheadStepJournal`), and cross-checks LLM verifier `BLOCKER` text against executed check receipts to quarantine hallucinated syntax errors or misquoted counterexamples (`buildWitnessFirstDiagnosis`).

```bash
node tests/diagnostics/inspect-problem.mjs reports/2026-10-07-deterministic-acceptance-pilot --cell Q3/repeat1 --cell Q4/repeat1 --cell Q5/repeat1
node tests/diagnostics/inspect-problem.mjs reports/2026-10-07-planner-equation-update/green-final/all-failure/run/run.json
node --test tests/diagnostics/inspect-problem.test.mjs
```

`diagnostics/check-env-drift.mjs` compares a frozen SHA-256 manifest (`before.json`) against current disk state and separates blocking repository file tampering (`REPO_FILE_DRIFT`) from external global SDK upgrades (`EXTERNAL_SDK_DRIFT`, such as `@earendil-works/pi-coding-agent` upgrading from `1.0.4` to `1.1.0`), printing actionable remediation advice.

```bash
node tests/diagnostics/check-env-drift.mjs reports/2026-10-07-deterministic-acceptance-pilot/usage-fix/before.json
node --test tests/diagnostics/check-env-drift.test.mjs
```


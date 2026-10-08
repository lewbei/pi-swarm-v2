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

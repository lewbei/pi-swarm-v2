# Live test: one shared plan, four workers

**Result: PASS for this ordinary task.** The current single runtime was executed once through installed Pi SDK 1.0.4 and NVIDIA DiffusionGemma. Production code was unchanged. The observer recorded genuine SDK calls without modifying prompts or intervening in worker artifacts.

Task: implement `has_close_elements(numbers, threshold)`, using distinct list positions and strict threshold comparison, preserve the input, and explain the implementation in `answer.txt`.

The live planner supplied one nested-loop plan: compare every pair `i < j`, return True when `abs(numbers[i] - numbers[j]) < threshold`, otherwise False. The controller copied that plan to all four workers. Each independently created its own `solution.py` and `answer.txt`.

| Revision | Supplied checks | Fresh verifier | Withheld checks | Final branch |
|---|---|---|---|---|
| A1 | PASS 14/14 | ACCEPT A1's exact hash | PASS 5,476/5,476 | SOLVED |
| B1 | PASS 14/14 | ACCEPT B1's exact hash | PASS 5,476/5,476 | SOLVED |
| C1 | PASS 14/14 | ACCEPT C1's exact hash | PASS 5,476/5,476 | SOLVED |
| D1 | PASS 14/14 | ACCEPT D1's exact hash | PASS 5,476/5,476 | SOLVED |

**Champion: A1.** C finished first, followed by D, B and A. All four `branch_end` events precede board creation (zero-based event index 115) and selection (index 116). A1 won as the first eligible branch in assignment order. Its exported bytes match the verified revision; a separate Docker replay passed both the supplied 14 cases and 5,476 withheld cases.

## Live evidence

`inspection.json` reports PASS with zero acceptance violations. It independently checks persisted artifact/check/export fingerprints, exact verifier target/check/source delivery, no verifier tools, unchanged baseline/source, private scope and selection timing.

`payload-crosscheck.json` independently compares all **16 worker provider payloads**, including native tool continuations. Every one retains the same complete task and byte-identical shared-plan section; its controller message hash matches the recorded SDK attempt receipt. Full prompts have their own branch identities. The existing CLI trims surrounding task whitespace before hashing; the frozen file's final newline is preserved separately in the input hash.

Shared worker-plan SHA-256: `29b37b5e57b6b8f64b77db6971bfc781552e9dafccf9040df56e97ce6e7b6602`.

All planner, worker and verifier SDK requests record provider `nvidia-diffusiongemma`, API `openai-completions` and model `google/diffusiongemma-26b-a4b-it`. All 21 observed response statuses were 200. Actual native tools created the files. The trace-only observer delegates to the installed SDK without modifying prompts or artifacts. These are SDK provider callback receipts, not an independent network-wire capture.

Source inspection confirms all four functions implement the planner's pairwise comparison, use strict `<`, distinguish positions through `i < j`, and do not assign to the input. Their equivalent method is expected under the shared-plan policy. Finite checks are supplemented by this source review; they do not establish correctness of arbitrary future tasks.

## Measurements

| Measurement | Recorded value |
|---|---:|
| One live swarm invocation, including setup/checks | 10.311 seconds |
| SDK sessions/attempts | 9, all successful |
| SDK provider stream invocations | 21 |
| Sum of concurrent SDK attempt elapsed times | 30.216 seconds |
| Native tool calls | 12 |
| Provider-reported input tokens | 48,101 |
| Provider-reported output tokens | 2,079 |
| Total reported tokens | 50,180 |
| Cost | **$0, user-confirmed free NIM billing assumption** |

All 21 streams have consistent positive raw provider usage; their total agrees with normalized SDK accounting across all nine attempts. Internal HTTP retries are not separately measured. Summed attempt time is not wall-clock duration. Withheld replay time is separate from the live invocation. No extra model calls were made for replay or inspection.

## Classified observations and limits

- **Expected behavior:** each initial worker attempted to read the absent `solution.py`, received native ENOENT, then created it and `answer.txt`. All four completed successfully; these safely handled tool results are not unresolved defects.
- **Verification setup failure:** the first offline observer regression lacked its required `PI_SWARM_REAL_SDK_MODULE` setting. Its failure is preserved in `observer-regression.tap`. Supplying the existing installed SDK path produced 2/2 passing tests in `observer-regression-configured.tap`; no source change was needed.
- **Expected behavior:** an early read-only crosscheck assumed the task-file final newline was part of the controller task. Inspection of the unchanged CLI caller established its existing `.trim()` contract; the successful crosscheck verifies both the frozen raw input and canonical task. Another early measurement probe guessed a nonexistent repair-attempt field; actual schema inspection established that verifier attempts already contain those calls. Neither observation required a runtime change.
- **Unverified observation:** live repair/next-tree delivery was not exercised because every branch solved its first revision. Previous mechanical acceptance covers repair and replanning; this live run adds no repair-benefit claim.
- **Known limitation:** four attempts using a shared model/plan may produce correlated errors. This result verifies the requested flow on one task; it does not demonstrate greater safety, general reliability or speed than one worker.

No blocking or related runtime defect was found against this run's acceptance criteria. The previous six historical hash-pinned regression failures are documented separately in the shared-plan implementation report; this diagnostic does not claim to repair them or rerun the complete suite.

## Artifacts

- `CONTRACT.md`, `before.json`, `invocation.json`: expectations and frozen source/task/check/settings before calls.
- `run/run.json`, `run/events.jsonl`, `console.log`, `completion.json`: runtime outputs and timing.
- `trace/*.json`: every live session's payloads, provider chunks and native SDK events, with secrets redacted.
- `inspection.json`, `payload-crosscheck.json`: independent delivery, authority, timing and usage checks.
- `withheld/check.py`, `replay.json`: preregistered independent oracle and actual Docker results for all four artifacts plus the export.
- `final-audit.json`, `final-manifest.json`: final preservation and secret-scan audit.

Read the scoreboard with `node pi_swarm.mjs --scoreboard reports/2026-10-06-shared-plan-live/run`.

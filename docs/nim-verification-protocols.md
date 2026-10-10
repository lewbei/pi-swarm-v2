# NIM verification protocols

This document defines the offline evidence boundary, a future single-request live smoke, and a fair paired policy evaluation. It is a protocol, not an execution receipt. No live provider request, paid call, or policy benchmark was run for this work.

## Offline evidence boundary

The current checkout was recovered from `codex/nim-shared-limiter-20261009` at local commit `378b68b6ef877d64448fd9dfeb4668c605fd3465`. Its pre-edit source identity was `28155839353aa5d5a6a553db9cd994b7a287c3aaa6ed89809ec7700206946491` over 216 entries. The historical engineering receipt at `reports/2026-10-09-offline-engineering/FINAL_SOURCE_IDENTITY.json` is a separate 215-entry source snapshot and remains unchanged. Final source identity for the edits in this branch is recorded in the restart handoff.

Focused offline checks used Node `v22.23.1` at `/workspace/.cloud-setup/node-download/node-v22.23.1-linux-x64/bin/node`, Pi SDK `@earendil-works/pi-coding-agent` `1.0.4` at `/workspace/.cloud-setup/pi-swarm/node_modules/@earendil-works/pi-coding-agent/dist/index.js`, and the saved external-network-deny preload. The actual SDK was exercised with a controlled fetch stub; the stub did not contact NIM. Logs and receipts are saved under `/workspace/pi-swarm-restart-2026-10-09/new-run/offline-coverage-round1/`.

The relevant offline coverage is:

| Contract | Evidence | Result |
| --- | --- | --- |
| Retry-After parsing, shared 429 backoff, streaming permits through EOF/cancel, and two child processes sharing one broker | `tests/nim-http-limiter.test.mjs` | 17/17 pass |
| Inherited root budgets, serialized reservations, deadline admission, cancellation, unknown-submission accounting, and retry lineage | `tests/nim-run-contract.test.mjs` | 14/14 pass |
| Installed SDK through the production controller, with only a trapped fake transport | `tests/nim-sdk-limiter.test.mjs` | 2/2 pass |
| Side-effecting empty-output recovery, interrupted tool telemetry, deadline abort, and separated process stdout/stderr versus parsed `run.json` | `tests/empty-output-recovery.test.mjs` | 6/6 pass on a sequential run |

The final serial, source-bound composite completed all 48 top-level suites: 45 `PASS`, 3 `BLOCKED`, 0 suite-status `FAIL`, and 0 top-level `NOTRUN`. Raw TAP recorded 1,126 passing and 4 failing assertions across 1,130 tests; all 4 failed assertions sit inside the 3 blocked suites. Every suite reported its checked source snapshot unchanged. The bounded composite and per-suite logs are under `/workspace/pi-swarm-restart-2026-10-09/new-run/final-source-verification-protocols-20261009/`.

One first attempt ran four independent suites concurrently and three recovery CLI cases exited without `run.json`; those child outputs were not retained in that attempt, so the cause is unknown. A sequential rerun produced the reports and passed. The test helper now reports child exit/signal and separate captured stream byte counts when a report is missing, reports the input byte count when JSON parsing fails, and asserts that stdout, stderr, and JSON report input remain distinct. The transient failure is retained as an observation; it is not classified as a product defect or silently treated as a pass.

The source-bound matrix passed `tests/coordinator.test.mjs` 30/30 through the normal local Docker path under the saved guard. That suite includes long check output reaching the next worker and timed-out executable checks, so captured check output and timeout classification were exercised without a Docker shim or security-setting change. In that matrix, the exact 1 MB `run()` overflow boundary, malformed `docker inspect` JSON, and direct assertion of descendant process-group cleanup were `NOTRUN`; the malformed planner/verifier tests exercise separate response parsers and do not substitute for those process-helper edge cases. That historical result is unchanged.

### Process-output boundary follow-up, 2026-10-10

On the source tree based on merged commit `712bfb0826a668ce3c4731a27a1de2981f0c3557`, `tests/process-runner.test.mjs` now covers the production 1,000,000-byte `run()` limit at exactly the boundary and one byte beyond it. The child writes 990,000 stdout bytes and 10,000 or 10,001 stderr bytes; the exact-boundary run records child-produced, observed, captured, and parser-input bytes separately. The overflow run confirms `tooLarge`, bounded stdout and the 8,000-byte stderr tail, byte-based parser accounting, and process-group cleanup. A focused run passed 7/7 process-runner checks. The full `coordinator.test.mjs` suite passed 32/32, including malformed inspect JSON and fail-closed branch handling. Additional offline suites passed: `nim-http-limiter.test.mjs` 17/17, `nim-run-contract.test.mjs` 15/15, installed-SDK `nim-sdk-limiter.test.mjs` 11/11, and `empty-output-recovery.test.mjs` 6/6. Installed-SDK tests used version 1.0.4 through the controlled fake transport, with provider credentials removed and the saved network guard enabled. The initial matrix result above remains `NOTRUN`; these are later checks bound to the newer source tree.

### Historical data blockers

Three historical-data blockers remain separate from code failures and must not be rebuilt from current source. Replay is unblocked only by recovering the authentic original bytes together with their original source/run bindings and matching recorded hashes:

| Missing historical input | Consequence |
| --- | --- |
| `reports/2026-10-06-comparative-selection/live/run/run.json` | `tests/champion-undecided.test.mjs` cannot replay the exact comparative-selection fixture. |
| `reports/2026-10-06-live-replay/live/run/run.json` | `tests/comparison-citations.test.mjs` cannot replay the exact live-replay fixture. |
| `reports/2026-10-06-progress-and-guidance/c-tracer-green/run/checks/` | `tests/criterion-progress-authority.test.mjs` cannot verify the archived trusted check snapshot. |

Historical suite totals and those missing inputs remain bound to their original source and receipts. A passing focused rerun does not rewrite a prior `BLOCKED`, `FAIL`, or `NOTRUN` case. In particular, no available result establishes improvement over Dream-RSI; the earlier HumanEval pilot recorded 4/20 fixed and 8/20 adaptive attempts with zero exercised guidance deployments.

## Future single-request live smoke

The dedicated driver is `nim-session-smoke.mjs`. Its `--offline-test RECEIPT.json` mode has been exercised through the installed Pi SDK 1.0.4 and the production broker/controller with a deterministic in-process fake transport. The receipt binds the driver, limiter, guard, Node runtime, SDK entry, package manifest and full SDK distribution; it stores hashes rather than the prompt or request body. Offline tests cover one dispatch, no tools, retry disabling, two SDK child processes sharing a root attempt budget and stream permit, shared Retry-After cooldown, empty output, preflight rejection, and deadline cancellation. Provider usage remains `UNKNOWN` when the SDK does not report a complete total. These checks establish offline wiring and accounting behavior only.

No live provider request has been made. Run `--live-one-request RECEIPT.json` only in a separately authorized live execution environment whose normal egress policy permits the supported NIM hostname. Do not disable or alter the saved offline guard in the offline verification environment. Do not call the provider directly; the real SDK request must pass through the production shared controller. The smoke is one connectivity check, not a quota or quality benchmark.

Before the call, bind the checkout, source identity, Node version, installed SDK version and hashes, model/provider settings hash, limiter settings, and owner-lock location. Check that the run-local broker and owner lease can be created before constructing or prompting an SDK session. Keep credentials out of argv, reports, logs, prompts, and receipts. If broker setup fails, stop before `session.prompt`; do not fall back to an in-memory broker.

Use a dedicated one-session driver with no tools and a fixed non-sensitive prompt such as `Return exactly PI_SWARM_NIM_SMOKE_OK.` Set `PI_SWARM_NIM_MAX_RUN_ATTEMPTS=1`, `PI_SWARM_NIM_MAX_429_RETRIES=0`, and `PI_SWARM_MAX_RUN_ELAPSED_MS=120000`; keep `PI_SWARM_NIM_REQUESTS_PER_MINUTE=10`, `PI_SWARM_NIM_MAX_INFLIGHT=1`, and `PI_SWARM_NIM_MIN_SPACING_MS=6000`. These limits prevent this smoke from deliberately retrying or sending a second physical request. Do not induce a 429. A one-request smoke cannot validate the rolling-window boundary or account-wide quota.

Pass the transport smoke only if exactly one native fetch is recorded for HTTPS `integrate.api.nvidia.com`, the stream reaches EOF or a recorded cancellation, the terminal response is attributable to that one SDK invocation, the broker has no active permit/reservation, and the owner lease is released cleanly. A failed request, 429, timeout, empty response, unexpected retry, redirect, or unresolved submission stops the run and is reported as `FAIL` or `UNKNOWN` with the raw event receipts preserved. Missing provider usage remains `UNKNOWN`; an assumed zero price is not measured billing. This smoke does not prove the 10-per-minute limiter, six-second spacing under concurrency, spend limits, or cross-run/account quota.

The live path requires `PI_SWARM_ALLOW_LIVE_NIM_SMOKE=I_AUTHORIZE_ONE_NIM_REQUEST`, a secret-provided `NVIDIA_API_KEY`, and the verified Pi SDK 1.0.4. It fails closed for inherited runs, unavailable broker setup, unsupported strict token/spend ceilings, or settings that exceed one physical attempt, zero retries, a 120-second deadline, ten requests per rolling minute, one active stream, and six-second dispatch spacing. Do not approximate this with a full swarm run, which may create planner, worker, verifier, and recovery prompts.

## Paired incumbent-versus-candidate evaluation

This protocol is for a future authorized evaluation and must remain offline until its complete fixture, evaluator, and source bindings are ready. Do not use the archived 4/20 versus 8/20 pilot as a result for this evaluation.

Freeze the incumbent, candidate, task set, task order, task seeds where supported, executable checks, verifier instructions, SDK/model/runtime versions, limiter settings, and decision rule before collecting outcomes. Hash every input. Use held-out tasks that were not used to draft candidate guidance. For each task, create two fresh copies from the same exact baseline and run one incumbent arm and one candidate arm. Change only the policy/guidance artifact. Give both arms the same one shared planner, four separate full-task worker branches, own-parent revision lineage, executable check snapshot, and fresh independent verifier. Workers cannot accept their own results. Recheck the exact selected artifact and checks before final delivery. Preregister the task count, minimum effect of interest, pairwise statistic, and stopping rule; do not drop pairs or change the decision rule after seeing outcomes.

Disable nested policy updates. Pair each task's two arms, counterbalance their execution order using a preregistered schedule, and use identical enforced elapsed-time, physical-attempt, and generation settings. Do not claim a hard token or spend ceiling where the runtime reports that it is unsupported. Never copy memories, artifacts, attempt histories, or guidance updates from one arm into the other. Keep guidance run-local and reject guidance that is unchanged, malformed, or not bound to the current source and evaluation. Preserve every started, interrupted, blocked, failed, and completed pair; do not resample unfavorable or interrupted provider calls.

Score solution success only from exact executable PASS plus a fresh exact-artifact verifier ACCEPT. Report per-task success and effort, including planner/worker/verifier attempts, physical HTTP dispatches and uncertain submissions, tool calls, and tokens. Keep missing usage `UNKNOWN`; if complete comparable token/tool usage is unavailable, the non-regression gate is unscored. Preserve the existing decision gates: no per-task success loss, strict attempt improvement, and no token/tool regression. A result that misses any gate is not eligible for promotion. Do not force promotion when evidence is positive but incomplete or tied.

Record `proposed`, `valid`, `evaluated`, `promoted`, `deployed`, and `exercised` as separate states with source/run/guidance hashes and timestamps. Only say the candidate was exercised when a verified execution record shows that the deployed guidance was actually used by the planner. If no guidance deployment was exercised, attribute no outcome to adaptation. Publish pair-level outcomes and unknowns before any aggregate claim; if the task set or measurement completeness cannot support the preregistered claim, report descriptive results only.

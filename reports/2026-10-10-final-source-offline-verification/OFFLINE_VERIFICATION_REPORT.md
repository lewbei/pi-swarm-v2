# Final-source offline verification

The offline engineering and verification result is bound to source identity `112a198b6c4880c4f54609cc9eaa7a239c702c2061e731e5f4bf887a4fa22801` over 218 entries. The selected branch is `codex/pi-swarm-verification-protocols-20261009`. At run time, local HEAD was `6ab303087f3e4f505744fcac5acedb7c02c7323c`; its tree `b6bd3ac793eab1fc825cd8fbb58817eea2a6944e` matches published base commit `ee609a64528a505777343ebdb64c8786a607643a`. This is the current saved checkout snapshot; it is distinct from the unavailable historical dirty engineering tree and no result here is attributed to that tree.

The retained 2026-10-09 engineering receipt describes a separate 215-entry snapshot with source identity `98a339ec219ab86dd4f21d029eff6cd4fdf454d18b5ee75116b300ddeeff85ed` and runtime hash `0799ccccb62bd57f47d285c3ed11e97de5c86a768ff7f5bf1b3986c9c3dd4bd4`. Those historical hashes are preserved as evidence, not treated as expected values for this 218-entry source.

The executor used Node `v22.23.1` and the installed Pi SDK `1.0.4` at `/workspace/.cloud-setup/pi-swarm/node_modules/@earendil-works/pi-coding-agent/dist/index.js`, with the saved offline network guard. `pi_swarm.mjs` SHA-256 is `9b38f52b3a3e1687303aeb7dc6b54852d22acc1fcd41b94d2ce45275618e5208` and `nim-http-limiter.mjs` SHA-256 is `b2df076c11ab821e760bf81862780f9d530f52c11320cda818f4a351ef6d5926`; neither production file changed in this patch.

The scoped source changes add `nim-session-smoke.mjs`, expand `tests/nim-sdk-limiter.test.mjs`, and document the smoke in `docs/nim-verification-protocols.md`. The live preflight now rejects inherited run context before any prompt. A cooldown test race was removed by waiting for the first child’s recorded 429 cooldown before starting the next child.

The installed-SDK regression suite passed 10/10. The standalone `--offline-test` CLI receipt passed with exactly one fake dispatch, no tools, a matching response, settled transport, and a released owner lease. Usage remains `UNKNOWN` because the SDK did not provide a complete total. The limiter and run-contract suites passed 17/17 and 14/14, including Retry-After seconds/date parsing and shared backoff; the installed-SDK multiprocess test verified a seconds-based Retry-After cooldown through the shared broker. The final source-bound composite completed 48/48 suites: 45 `PASS`, 3 `BLOCKED`, 0 suite `FAIL`, and 0 `NOTRUN`. Raw TAP recorded 1134 pass and 4 fail assertions; all 4 failures are within the three blocked suites. The independent diagnostics all passed 6/6 with no blocked or unrun cases. The 979 archived inputs passed before and after with zero changed paths and matching digest `e810f9e039a8f3b1b6c4b38e8312d42c356d67aee45245a1e738a0c17153f0af`.

The blockers are evidence-access issues: `champion-undecided.test.mjs` and `comparison-citations.test.mjs` require relocated/unavailable historical report artifacts; `criterion-progress-authority.test.mjs` references an unavailable historical trusted-check snapshot. Their failed assertions remain `BLOCKED`, not passes.

Preservation checks kept the original checkout `/workspace/pi-swarm-v2` clean at `7bf73f24523e5f504c498c90ba2470c0807499d3`; the 979-entry archive was independently rechecked. A historical preservation receipt reports a prior `PASS` over 409 recoverable snapshots and 2,918 frozen benchmark bindings, but its checker is not present in this workspace, so those counts were not independently rerun here.

During the pre-fix regression phase, one synthetic live-mode test reached a fetch dispatch with the saved network-deny preload active. The preload blocked network I/O before the provider; the fake transport recorded zero dispatches, no provider response was received, and the outcome was retained as `UNKNOWN`. The final preflight regression now uses no API key and passes before dispatch. One stale owner lock from that synthetic test and eight stale owner locks from offline fixture tests were verified inactive and reclaimed one exact path at a time through the production owner-lock helper; no directories were broadly deleted. No live provider call, benchmark, paid operation, deployment, or promotion was performed. The branch update is handled separately after verification.

The original full matrix and diagnostic logs are retained in the selected workspace at `/workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/final-evidence`. The report package’s `COMPOSITE_SUMMARY.json` contains per-suite statuses, TAP counts, source checks, raw-log hashes, and local paths. Four TAP receipts for the SDK suite and three blocked suites are under `raw-receipts/`; a credential and fixture-pattern scan found no matches in these logs.

Publication is blocked. The GitHub connector’s automatic reviewer rejected remote blob creation because the delegated offline scope says to stop before Phase 4 push actions. No remote blob, commit, or branch ref changed; the scoped result remains staged locally. Publication requires a revised scope and reviewer approval. No alternate upload route was used.

## Commands

```sh
env -u NVIDIA_API_KEY -u PI_SWARM_ALLOW_LIVE_NIM_SMOKE \
  -u PI_SWARM_RUN_OWNER_TOKEN -u PI_SWARM_RUN_LOCK_PATH -u PI_SWARM_NIM_LIMITER_SOCKET \
  -u PI_SWARM_PARENT_RUN_ID -u PI_SWARM_RUN_STARTED_MONOTONIC_MS \
  PI_SWARM_NIM_SMOKE_GUARD=/workspace/pi-swarm-restart-2026-10-09/offline-network-guard.mjs \
  PI_SWARM_REAL_SDK_MODULE=/workspace/.cloud-setup/pi-swarm/node_modules/@earendil-works/pi-coding-agent/dist/index.js \
  NODE_OPTIONS='--import=/workspace/pi-swarm-restart-2026-10-09/offline-network-guard.mjs' \
  /workspace/.cloud-setup/node-download/node-v22.23.1-linux-x64/bin/node \
  /workspace/pi-swarm-nim-limiter/nim-session-smoke.mjs --offline-test \
  /workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/final-evidence/offline-sdk-smoke.json

python3 -B /workspace/pi-swarm-restart-2026-10-09/run_offline_matrix.py \
  --repo /workspace/pi-swarm-nim-limiter \
  --output /workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/final-evidence/matrix \
  --identity /workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/FINAL_SOURCE_IDENTITY.json

env -u NVIDIA_API_KEY \
  PI_SWARM_REAL_SDK_MODULE=/workspace/.cloud-setup/pi-swarm/node_modules/@earendil-works/pi-coding-agent/dist/index.js \
  PI_SWARM_NIM_SMOKE_GUARD=/workspace/pi-swarm-restart-2026-10-09/offline-network-guard.mjs \
  NODE_OPTIONS='--import=/workspace/pi-swarm-restart-2026-10-09/offline-network-guard.mjs' \
  /workspace/.cloud-setup/node-download/node-v22.23.1-linux-x64/bin/node --test \
  /workspace/pi-swarm-nim-limiter/tests/nim-sdk-limiter.test.mjs \
  > /workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/focused-sdk-final.tap 2>&1

env -u NVIDIA_API_KEY /workspace/.cloud-setup/node-download/node-v22.23.1-linux-x64/bin/node \
  /workspace/pi-swarm-restart-2026-10-09/run_six_diagnostics_receipt_modes.mjs \
  /workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/final-evidence/six-diagnostics /workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/FINAL_SOURCE_IDENTITY.json

python3 -B /workspace/pi-swarm-restart-2026-10-09/recheck_archived_inputs.py \
  /workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/final-evidence/ARCHIVED_INPUTS_RECHECK_BEFORE.json

python3 -B /workspace/pi-swarm-restart-2026-10-09/recheck_archived_inputs.py \
  /workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/final-evidence/ARCHIVED_INPUTS_RECHECK_AFTER.json
```

Raw workspace logs: `/workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/final-evidence/matrix-runner.log`, `/workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/final-evidence/matrix/raw/`, `/workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/final-evidence/six-diagnostics-runner.log`, `/workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/final-evidence/six-diagnostics/`, `/workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/final-evidence/offline-sdk-smoke.log`, and `/workspace/pi-swarm-restart-2026-10-10/new-run/roadmap7-final-20261010/focused-sdk-final.tap`.

## Publication status correction — 2026-10-10

The preceding “Publication is blocked” paragraph preserves the status at the time it was written. After the user explicitly authorized publication, the verified source tree was published to `lewbei/pi-swarm-v2` on `codex/pi-swarm-verification-protocols-20261009`. The published commit is [`4ba5ea90d3b525ae9cdf14d6fec503cabca2b1b1`](https://github.com/lewbei/pi-swarm-v2/commit/4ba5ea90d3b525ae9cdf14d6fec503cabca2b1b1), parent `ee609a64528a505777343ebdb64c8786a607643a`, tree `fccfd4b7f983c5792e54b0739158e68a536bc382`. It binds source identity `112a198b6c4880c4f54609cc9eaa7a239c702c2061e731e5f4bf887a4fa22801` over 218 files and runtime SHA-256 `9b38f52b3a3e1687303aeb7dc6b54852d22acc1fcd41b94d2ce45275618e5208`.

A follow-up evidence commit adds `REMOTE_REPRODUCIBILITY_EVIDENCE.tar.gz` at this report directory. The archive preserves the complete offline matrix raw logs, six-diagnostic receipts/integrity records, and per-child installed-SDK receipts. Its SHA-256 is `44a01b34e6d440a1f09514a5dd73796f9f8f26af8b5b6f6d6289f73eacd52140` (930 KiB; 1,080 tar entries). A credential-pattern scan found no key/token matches in the bundled text evidence. The archive contains offline/mock evidence only.

GitHub reported zero status contexts and the workflow-run query returned zero runs for the published commit. CI was not run; there is no CI pass claim. The branch update was a guarded fast-forward from the expected head. No merge, deployment, or live provider request occurred as part of publication.

The same follow-up publication also includes the benchmark/Docker preflight package at `reports/2026-10-10-benchmark-preflight/BENCHMARK_PREFLIGHT_EVIDENCE.tar.gz`. It contains the fixed task and retry manifests, frozen-fixture relocation receipts, all three bounded offline smoke receipts and captured outputs, harness sources, evaluator logs, and the current-source coordinator TAP log. Its SHA-256 is `40a8eee900848a9aa7544fd2f9790c0f39c3965750b8a686af6a373abd6d43da` (226 KiB; 23 files). A bounded credential-pattern scan found zero matches. The companion `BENCHMARK_PREFLIGHT_REPORT.md` records that the smoke outcomes are invalid due to container file permissions and image substitution; it claims no benchmark task pass or model-performance result.

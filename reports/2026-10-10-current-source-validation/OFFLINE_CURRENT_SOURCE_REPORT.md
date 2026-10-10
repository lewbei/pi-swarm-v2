# Current-source offline validation — 2026-10-10

This report adds a separate current-source lane for the three historical suites that remain `BLOCKED`. It does not rewrite their receipts, reconstruct their missing report provenance, or change their labels.

The lane passed **63/63 tests**: two fresh comparison integrations, seven criterion-progress tests, 53 shared-memory tests, and one fresh cross-branch criterion-memory authority test. All runtime interactions used checked-in mock SDK modules. Docker checks used the local `python:3.11-slim` image with `--network none`; provider API-key variables were removed from test child environments. No live provider was contacted.

## Bound source and executor

- Repository: `/workspace/pi-swarm-nim-limiter`
- Branch: `codex/pi-swarm-verification-protocols-20261009`
- Source identity: `112a198b6c4880c4f54609cc9eaa7a239c702c2061e731e5f4bf887a4fa22801`, 218 files
- Source identity manifest SHA-256: `a82eb1adda1058855ce4395ac65dd3600f227fa8944286c5505f890a9331e6d8`
- Runtime `pi_swarm.mjs` SHA-256: `9b38f52b3a3e1687303aeb7dc6b54852d22acc1fcd41b94d2ce45275618e5208`
- Pre-report local HEAD: `bad18b0a27127ffb5da0050ba65e591f3ef1956e`, tree `c7e2b2e5bfc8776c1cae8f508c3419f669daf02e`
- Node: `v22.23.1` at `/workspace/.cloud-setup/node-download/node-v22.23.1-linux-x64/bin/node`
- Docker: `28.4.0`; image ID `sha256:274d131132dbdc6058ed77088525d77adaf0749a6d99f2cf7d42feb9a10737c8`

The runner rechecked all 218 manifest entries (bytes, SHA-256 and mode) before running the lane, and confirmed the canonical source identity and runtime hash. The added harnesses and evidence are under this report directory and did not change the 218-file source set.

## Current-source results

| Suite | Result | What it exercised |
|---|---:|---|
| `current-source-comparison` | 2/2 PASS | A new four-branch run retained all independently verified candidates and no champion after the saved invalid response bytes; a second fresh run repaired a bad source reference using the exact controller diagnosis and unchanged source catalog. |
| `criterion-progress-current` | 7/7 PASS | Fresh controlled CLI/Docker criterion execution and progress behavior. |
| `shared-memory-current` | 53/53 PASS | Fresh local runtime runs, planner memory authorization, file/check reauthorization, and private/shared memory controls. |
| `criterion-memory-authority-current` | 1/1 PASS | A fresh criterion run supplied both verified and diagnostic memory in its positive control. After changing criterion identity to another branch and refreshing the stored evidence hashes, both entries were excluded: shared evidence as `source_lineage_invalid`, diagnostic evidence as `criterion_evidence_invalid`. |

The cross-branch case independently checks the controller-created run report and its fresh check snapshot. It does not assert only a generated receipt. The current-source run receipt also binds the run to the exact runtime hash, local mock module, check inputs, Docker image ID, run ID, and report hash.

The two comparison integrations reuse byte-verified response strings from `tests/fixtures/champion-undecided-responses.json` and deterministic citation controls from `tests/mocks/comparison-citations-sdk.mjs`. Those bytes were applied to newly generated current-source runs. This validates present runtime behavior under those inputs; it does **not** recreate the missing historical source report or prove that the current run is the original event.

## Historical blockers retained

The source-bound composite remains 48 suites: 45 `PASS`, 3 `BLOCKED`, 0 suite `FAIL`, and 0 `NOTRUN`. Its prior summary SHA-256 is `3631ce2a33028d790cc41c865c9f9afcf84f22de3afdb3cdd4cb6d5d3bd4b2f0`. The three historical blockers remain:

- `tests/champion-undecided.test.mjs` requires the missing `reports/2026-10-06-comparative-selection/live/run/run.json` to attest original response/report provenance.
- `tests/comparison-citations.test.mjs` requires the missing `reports/2026-10-06-live-replay/live/run/run.json` to attest original failed replies and historical replay.
- `tests/criterion-progress-authority.test.mjs` uses a fixture whose trusted-check path `/home/lewbei/deep_learning/pi-swarm-v2/reports/2026-10-06-progress-and-guidance/c-tracer-green/run/checks` is absent; the suite's planner-recall positive control therefore cannot validate against that historical snapshot.

An initial attempt to exclude these assertions with `node --test --test-name-pattern` selected the test file and still ran the archive-dependent assertions. Its raw output and summary remain at `INITIAL_FILTER_ATTEMPT_SUMMARY.json` and `raw-receipts/`; they are not included in the 63-test current-source total. The final lane instead uses separate, freshly generated current-source integrations and leaves the old suite results untouched.

## Reproduction and evidence

Run from the repository root:

```sh
/workspace/.cloud-setup/node-download/node-v22.23.1-linux-x64/bin/node reports/2026-10-10-current-source-validation/run-current-source-validation.mjs
```

The machine-readable result is in [CURRENT_SOURCE_VALIDATION_SUMMARY.json](CURRENT_SOURCE_VALIDATION_SUMMARY.json). Full TAP output is stored in `raw-receipts/`; bounded summaries are in `raw-receipts/runner-final.stdout.log`. The generated current-run reports and compact receipts are preserved in `generated-evidence.tar.gz` (extract at this directory to restore `generated/`). The runner recreates them. The test harnesses are [current-source-comparison.test.mjs](current-source-comparison.test.mjs) and [current-source-authority.test.mjs](current-source-authority.test.mjs).

No benchmark, Dream-RSI comparison, deployment, merge, or provider call was part of this lane. The historical snapshot and report provenance remain the only blockers to reproducing the three original tests.

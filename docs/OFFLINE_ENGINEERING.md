# Offline setup and verification

The clean-checkout lane uses Node `22.23.1`, the repository `package-lock.json`, Pi Coding Agent `1.0.4`, Docker, and the pinned `python:3.11-slim` image configuration. The lock file pins the full installed SDK dependency tree. It does not install credentials or invoke a model provider.

On Linux x86_64, install the pinned dependencies with:

```sh
node --version                         # must print v22.23.1
npm run setup:offline
docker pull python@sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9
docker tag python@sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9 python:3.11-slim
```

The image pin has three related OCI identities: index digest `sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9`, its Linux/amd64 platform-manifest digest `sha256:174bec68e0451bffabbb08c7d5d21c6b253f772d81d52b9558af97bb3159b761`, and that manifest's config digest `sha256:274d131132dbdc6058ed77088525d77adaf0749a6d99f2cf7d42feb9a10737c8`. The verifier requires the exact index `RepoDigest` and Linux/amd64 platform, and accepts an inspected image ID only when it matches one of these three pinned identities. This covers Docker versions that report different OCI identity levels while continuing to reject other images.

Choose a new output directory outside the checkout and run:

```sh
node scripts/verify-offline.mjs --output /tmp/pi-swarm-offline-verification
```

The runner rejects an existing output directory, records a Git-mode-normalized identity for tracked release source, tests, fixtures, and configuration before testing, checks the exact Node, SDK, and Docker identities, and rechecks the source after all suites. Frozen `reports/` history stays outside the current-source identity and is preserved separately. Each profile and suite gets its own raw TAP log. `OFFLINE_VERIFICATION_REPORT.json` reports two profiles:

- `current_engineering` runs the current behavior tests while skipping only the four assertions in three suites that need unavailable historical report/check snapshots. Before execution, `scripts/test-callback-guard.cjs` patches CommonJS loading and ESM resolution for `node:test`, requiring a function callback for `test`, `it` and `only` unless the call explicitly skips or marks TODO. Skip/TODO options are normalized before Node reads them. This covers default imports, aliases, wrappers, re-exports, focused tests, self-properties, mocks, invalid options and spread calls by behavior. It is a regression guard, not a security sandbox; deliberate module-system tampering is out of scope. Unexpected failures remain `FAIL`.
- `historical_reproduction` runs those exact assertions against their original inputs: one in `champion-undecided`, two in `comparison-citations`, and one in `criterion-progress-authority` (four assertions across three suites). Exact missing-input failures remain `BLOCKED`; a changed or additional failure is `FAIL`. This profile is reported separately, and only those recognized historical `BLOCKED` results are exempt from the overall verifier status and exit code.

The top-level report status aggregates both profiles. An unexpected historical `FAIL` or any `NOTRUN` makes the overall status non-passing and sets exit code 1, while the current profile status remains separately visible. Historical `BLOCKED` requires an `ENOENT` file error for the exact archived path; the criterion replay independently checks its original snapshot path with `lstat`. Permission errors, changed snapshots, and unrelated missing files remain `FAIL`. The report schema version is 3 to mark this aggregate-status meaning.

The current-source criterion-authority test runs the actual current CLI and pinned Docker checker with the deterministic mock SDK, no provider credentials, and Docker networking disabled. It checks valid shared and diagnostic memory positive controls, then mutates and freshly rehashes cross-branch criterion evidence and verifies the current runtime excludes it. This is current-source offline evidence; it does not replace missing historical provider-run evidence. `FINAL_SOURCE_IDENTITY.json` binds the result to the tested checkout.

All suite subprocesses run with provider credentials absent and `scripts/offline-network-guard.mjs` inherited by child Node processes. The guard includes a positive denial-control test for the NVIDIA provider host. Runtime executable checks keep Docker containers on `--network none`. Docker and package registries may be contacted during setup; model-provider endpoints are not used by setup or verification.

## Historical evidence blockers and replay boundary

The [historical blocker register](nim-verification-protocols.md#historical-data-blockers) is the canonical evidence record. The current offline release matrix remains source-bound and keeps `PASS`, `BLOCKED`, `FAIL`, and `NOTRUN` distinct; its exact-source summary is [here](../reports/2026-10-10-process-output-boundary-followup/OFFLINE_VERIFICATION_SUMMARY.md).

| Missing historical input | Dependent suite | What would unblock replay |
| --- | --- | --- |
| `reports/2026-10-06-comparative-selection/live/run/run.json` | `tests/champion-undecided.test.mjs` | The authentic original bytes, original source/run bindings, and matching recorded hashes. |
| `reports/2026-10-06-live-replay/live/run/run.json` | `tests/comparison-citations.test.mjs` | The authentic original bytes, original source/run bindings, and matching recorded hashes. |
| `reports/2026-10-06-progress-and-guidance/c-tracer-green/run/checks/` | `tests/criterion-progress-authority.test.mjs` | The authentic trusted-check snapshot bytes, original source/run bindings, and matching recorded hashes. |

Do not synthesize these inputs from current source or change frozen reports to clear a blocker. Mock/current-source checks cannot substitute for the missing provider-run evidence. The final release index records current suite counts and preservation results while retaining the original historical classifications. The earlier 409-snapshot / 2,918-binding receipt was not independently rerun in this checkout because its checker is unavailable; the separately captured 979-path archive check is reported on its own.

## Historical Q1/Q7 review accounting

The 2026-10-07 deterministic-acceptance pilot is separate from the current issue #10 full-swarm Q1 task. Its preserved [`interruption.json`](../reports/2026-10-07-deterministic-acceptance-pilot/live/interruption.json) records four completed reviews, Q5/repeat1 submitted without a saved response/native receipt/usage, 19 untouched initial slots, and no resampled slots. Q7/repeat1 was among the unstarted slots: its frozen expected decision was `WOULD_ACCEPT`, but there is no live Q7 review result or dispatch receipt.

The preserved [Q1/repeat1 receipt](../reports/2026-10-07-deterministic-acceptance-pilot/live/Q1-repeat1-1.json) records one completed logical review with two SDK provider invocations: the first timed out without usage, and the second returned successfully with 2,669 measured tokens (2,518 prompt and 151 completion). The aggregate token total remains `null` because coverage is incomplete. Its transport HTTP request count is unavailable, so two SDK invocations must not be reported as two physical HTTP dispatches. The `$0` cost remains a user-confirmed billing assumption, not measured pricing. Do not resume or resample the interrupted pilot.

For issue #10, the separate current full-swarm Q1 task still has no run-specific manifest, attempt journal, or terminal report in this executor. Its actual dispatch count, usage, billing, and remaining cap remain `UNKNOWN`; the old pilot receipt above cannot account for or replenish that run. A task description or requested run is not a dispatch receipt.

## Future two-arm Q1 comparison

`scripts/durable-comparison-runner.mjs` is a persistence harness, not a provider client. Its prepare-only command accepts a manifest, creates a new run directory, fsyncs the parent directory to persist that directory entry, and writes `RUN_MANIFEST.json` and an fsynced `attempt-journal.jsonl` before syncing the run directory. It makes no submission. The exported two-arm function requires an explicit adapter and writes and fsyncs each arm's `attempt_prepared` and `submission_may_begin` rows before calling it. It never retries. Returned receipts are written durably before their hash is added to the journal. If any write or sync fails before an adapter call, that call does not occur. If the adapter throws or later receipt persistence fails, the last durable `submission_may_begin` record keeps the attempt visibly uncertain.

A future manifest must contain the exact source and task hashes, independent baseline and Pi Swarm prompt/system/state hashes, a reconciled remaining-attempt count, and the hash of the authoritative accounting receipt. Do not use the old 24-attempt ceiling to infer remaining capacity for the current issue #10 run; its current usage is unknown. Do not create a dispatch manifest or pass a live adapter until that run is reconciled and a separate execution approval is given.

### One-question baseline-versus-one-branch proposal — not authorized to execute

- **Question:** on the frozen custom Q1 interval-subtraction task, can one direct baseline generation and one single-worker Pi Swarm branch each produce an artifact accepted by the same trusted evaluator? Q1 expects `WOULD_ACCEPT` with 2,359 checks. The frozen task manifest SHA-256 is `9db1c28918460ea46506669cbf156bb1b07d62fa80481ef88c0292151b72448c`; the task basis is `680ed8ef0ec931ed7b0b2681767849a6404c3d04a231f1e34df8227460571b92`, and the independent expectations are `0737633ce072abf2c9397c967fb5a65bd0858d474d2a712e05c09611da8e3283`.
- **Condition:** Pi SDK `1.0.4`, provider `nvidia-diffusiongemma`, model `google/diffusiongemma-26b-a4b-it`; freeze the exact final source identity and identical decoding/settings/checker/parser before a run. This is one descriptive pair, not a performance or adaptation claim and not a promotion study.
- **Shape and cap:** one baseline generation plus one planner, one whole-task worker branch, and one independent read-only verifier, for at most four physical dispatches total. One shared root budget covers both arms; zero 429 retries, maximum one in-flight stream, at least six seconds between dispatches, and a 20-minute admission/abort deadline. A repair or extra call stops the trial; no resampling.
- **Verification:** only the exact generated artifact can pass after the pinned Python image `python@sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9` runs with network disabled, read-only filesystems/mounts, resource/PID limits, no-new-privileges, dropped capabilities, file-size limits, and bounded timeout/cleanup. A fresh verifier has read-only authority and cannot edit or self-accept the artifact. Keep arm workspaces, prompts, and receipts isolated.
- **Accounting and stop rule:** journal every prepared/submission/terminal event before and after each dispatch. A timeout, empty response, retry, ambiguous submission, lease/cleanup failure, or missing usage stays `FAIL` or `UNKNOWN` and stops the pair. The historical `$0` assumption is not measured billing; strict token/spend caps and a guaranteed hard wall-clock stop are unsupported. Explicit approval must separately accept the provider/model condition and this usage/billing limitation. This one-pair trial cannot satisfy issue #6's matched multi-task policy evaluation.

This proposal is separate from the unresolved issue #10 run and authorizes no provider call. Any execution requires a fresh run directory and explicit approval after current-run accounting is reconciled.

For the current issue #10 full-swarm Q1 task, this executor found no run-specific manifest, attempt journal, or terminal report; its actual dispatch count remains **UNKNOWN**. This does not change the separately preserved 2026-10-07 pilot Q1 receipt or Q7 unstarted status above. Task metadata that describes a requested or admitted run is not a provider-call receipt.

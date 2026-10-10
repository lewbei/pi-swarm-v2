# Offline setup and verification

The clean-checkout lane uses Node `22.23.1`, the repository `package-lock.json`, Pi Coding Agent `1.0.4`, Docker, and the pinned `python:3.11-slim` image configuration. The lock file pins the full installed SDK dependency tree. It does not install credentials or invoke a model provider.

On Linux x86_64, install the pinned dependencies with:

```sh
node --version                         # must print v22.23.1
npm run setup:offline
docker pull python@sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9
docker tag python@sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9 python:3.11-slim
```

Choose a new output directory outside the checkout and run:

```sh
node scripts/verify-offline.mjs --output /tmp/pi-swarm-offline-verification
```

The runner rejects an existing output directory, records a Git-mode-normalized identity for tracked release source, tests, fixtures, and configuration before testing, checks the exact Node, SDK, and Docker identities, and rechecks the source after all suites. Frozen `reports/` history stays outside the current-source identity and is preserved separately. Each suite gets its own raw TAP log. `OFFLINE_VERIFICATION_REPORT.json` keeps `PASS`, `BLOCKED`, `FAIL`, and `NOTRUN` separate. A preserved historical suite is reported as `BLOCKED` only when its exact recorded test counts, failing assertion names, and missing-evidence error markers recur; any changed or additional failure is `FAIL`. A run containing blockers exits with code 2, so it is not a passing CI gate. `FINAL_SOURCE_IDENTITY.json` binds the result to the tested checkout.

All suite subprocesses run with provider credentials absent and `scripts/offline-network-guard.mjs` inherited by child Node processes. The guard includes a positive denial-control test for the NVIDIA provider host. Runtime executable checks keep Docker containers on `--network none`. Docker and package registries may be contacted during setup; model-provider endpoints are not used by setup or verification.

## Future two-arm Q1 comparison

`scripts/durable-comparison-runner.mjs` is a persistence harness, not a provider client. Its prepare-only command accepts a manifest and writes a new run directory containing `RUN_MANIFEST.json` and an fsynced `attempt-journal.jsonl`; it makes no submission. The exported two-arm function requires an explicit adapter and writes and fsyncs each arm's `attempt_prepared` and `submission_may_begin` rows before calling it. It never retries. Returned receipts are written durably before their hash is added to the journal. If any write or sync fails before an adapter call, that call does not occur. If the adapter throws or later receipt persistence fails, the last durable `submission_may_begin` record keeps the attempt visibly uncertain.

A future manifest must contain the exact source and task hashes, independent baseline and Pi Swarm prompt/system/state hashes, the Q1 caps (24 total physical attempts, 10 in any rolling minute, six-second spacing, one inflight stream, zero retries, and a 20-minute deadline), a reconciled remaining-attempt count, and the hash of the authoritative accounting receipt. The missing Q1 run journal means no valid accounting receipt is available now. Do not create a Q1 dispatch manifest or pass a live adapter until the existing run is reconciled and separately authorized. The baseline arm is one direct generation; the Pi Swarm arm uses one planner, one whole-task worker branch, and a separate read-only verifier. Keep their workspaces and outputs isolated and use the same frozen task, model, decoding settings, checker, and parser.

The handoff records this continuation as **no dispatch observed; journal absent**. Task metadata that describes a requested or admitted run is not a provider-call receipt.

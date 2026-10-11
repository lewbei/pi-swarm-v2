# Offline verification receipt — 2026-10-11

## Verified source and command

- Source commit: `d44702f74dbc03fe0955d4e60c831c5c92c8f5ff` on `codex/pi-swarm-offline-image-pin-20261011`, based on review commit `09f1e9fab29099424e1483407391e2cbaee507b9`.
- The working tree was clean for the run. Command:

  ```sh
  /home/lewbei/.nvm/versions/node/v22.23.1/bin/node scripts/verify-offline.mjs --output /tmp/pi-swarm-current-refresh-20261011-clean-commit-d447
  ```

- Environment: Node `v22.23.1`, npm `10.9.8`, `@earendil-works/pi-coding-agent@1.0.4` (package SHA-256 `248decde30021109984def7ddc8f7bf4caf21ef04910a1303ab19604206c1bd5`; entry SHA-256 `5482298b995db935f7b96f5d6056fa1c36ac6fc80456be594ef65b83c62b0d30`), Python `3.14.4`, Docker `29.9.0 / 29.9.0`.

## Results and source binding

| Profile | PASS | BLOCKED | FAIL | NOTRUN |
| --- | ---: | ---: | ---: | ---: |
| Current engineering | 58 | 0 | 0 | 0 |
| Historical reproduction | 1 | 2 | 0 | 0 |

The historical blockers are the original comparative-selection and live-replay reports, which are absent from the refresh worktree but still present in the untouched original checkout; they were not copied. The criterion-authority historical assertion passed because its fixture names the original checkout’s absolute trusted-check snapshot path; that directory exists in `/home/lewbei/deep_learning/pi-swarm-v2` and is absent in the refresh worktree. Earlier image-preflight attempts reported all historical suites `NOTRUN`, so they did not record an archive-absence result.

The current suite count increased from 57 to 58 when `tests/offline-docker-image.test.mjs` was added; the verifier discovers test files under `tests/`. The new validator and test are both bound by this clean-commit run.

- Source identity: **254 files**, SHA-256 `e6b51436e449f3a68b565c20753d1408eb844f138057f8aca97d2b2a882a3d63`; initial and final identity match.
- All 254 manifest entries were compared against Git blobs at the verified commit: **0 mismatches**.
- `scripts/offline-docker-image.mjs`: SHA-256 `096739bd278681fd0dd508d9acc7855e0b2b8a36914da6b6ae2254ee6fba2cc6`.
- `tests/offline-docker-image.test.mjs`: SHA-256 `916d29e8a0b6846f690cd7f898fbcc265e79c570d07d88e7e77c79df828d868a`.

## Pinned Docker image

The verified `python:3.11-slim` image retains RepoDigest `python@sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9` and is Linux/amd64. Docker’s inspected image ID is the pinned index digest `sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9`; its amd64 platform-manifest digest is `sha256:174bec68e0451bffabbb08c7d5d21c6b253f772d81d52b9558af97bb3159b761`, and config digest is `sha256:274d131132dbdc6058ed77088525d77adaf0749a6d99f2cf7d42feb9a10737c8`.

## Evidence files

The complete per-suite report, source manifest, and concise JSON receipt are in `/tmp/pi-swarm-current-refresh-20261011-clean-commit-d447/`:

- `OFFLINE_VERIFICATION_REPORT.json` SHA-256: `72d432acc1632334d438aa381ef25c0eff38df531ebf5fdea9506ea2ab9107a2`
- `FINAL_SOURCE_IDENTITY.json` SHA-256: `4daded9d886e0ed50f059697092b6d37f3bf365f6cc8f875951a3b5ae69cf42f`
- `FINAL_RUN_RECEIPT.json` SHA-256: `48af64fe027dedb0169c3f70a99221d8504b2d91a09f8413d70489e2e58aa3fc`

The verifier excludes `reports/` from source identity. This receipt is therefore durable in the branch without changing the verified application/test source identity. No provider calls, credentials, wallet operations, deployment, or merge occurred.

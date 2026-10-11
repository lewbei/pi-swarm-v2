# Historical archive restoration and replay status - 2026-10-11

## Scope and preserved state

This supplement records the historical-input follow-up on the isolated refresh worktree. At the time of this source verification, the verified application and test source remained commit d44702f74dbc03fe0955d4e60c831c5c92c8f5ff and the branch HEAD was the report-only commit 94585bc470e43690bea4a0c95ffa7010f52f0e48. The original checkout remains clean on main at 7bf73f24523e5f504c498c90ba2470c0807499d3. Original evidence root: /home/lewbei/deep_learning/pi-swarm-v2. Isolated refresh worktree: /home/lewbei/deep_learning/pi-swarm-v2-current-refresh-20261011.

The earlier receipt, offline-verification-2026-10-11-image-pin.md, remains unchanged. Its two BLOCKED historical suites described missing files in the refresh worktree at that run. They were not globally unavailable: the original inputs existed in the untouched main checkout.

## Archived inputs and source bindings

Only the two historical run.json files required at relative fixture paths were copied into the refresh worktree. Each copy was created only after its source matched the SHA-256 pinned by the checked-in fixture, and the destination did not already exist. The original files were unchanged.

| Fixture / archived input | Original source size | Original and copied SHA-256 | Checked-in expected SHA-256 |
| --- | ---: | --- | --- |
| tests/fixtures/champion-undecided-responses.json -> reports/2026-10-06-comparative-selection/live/run/run.json | 141158 bytes | d06ace1db97a909e1056572c6674fc5d2a6868e7cd11552c34bfa89e92e63080 | d06ace1db97a909e1056572c6674fc5d2a6868e7cd11552c34bfa89e92e63080 |
| tests/fixtures/comparison-citations-responses.json -> reports/2026-10-06-live-replay/live/run/run.json | 150050 bytes | 0ccdd625d8f72dd82e319db035cf1f71c778cc3119e1b506c8b486a47b055910 | 0ccdd625d8f72dd82e319db035cf1f71c778cc3119e1b506c8b486a47b055910 |

Both archive final-manifest.json files independently list the same run.json hashes and byte counts. Each saved report's comparisonResponses exactly match its checked-in response fixture; the response hashes also match the test's pinned values.

The comparative-selection report records runtime e088699f73448fa538ce021eef6fdc3d586d46dc92f6c984c9dc82b58c0653a7. Its manifest also contains live/runtime-executed.mjs with that exact hash. The manifest's root runtime hash, 8253072ea0f10438bb86328c62ec2f16d69f29c6ea48d01c455943b42633ff6e, is the later final runtime described by REPORT.md; it is not the runtime recorded as having executed this historical run. This is a documented version boundary, not an unexplained run/source mismatch.

For live-replay, the checked-in fixture, run.json, final-manifest.json, and live/runtime-executed.mjs all bind to runtime 037fb3b2486a3462bb3534d6a28eb8c2b2a5f69642d9945f6204cf7319d36cb9. Its run.json points to the original checkout's absolute world.json path. That file remains read-only in the original checkout; its SHA-256 23a855fc109b10ed2b5543989948162ad515bdc4668c089d134f9cd9a19b6ad1 matches the receipt and final-manifest entry, and its payload hash ee8af76db9bd13c391613dcf9990c2f33c1b96cd005d1091b4fc3217f0196260 matches the receipt. It was not copied or modified.

The criterion-authority source report at reports/2026-10-06-progress-and-guidance/c-tracer-green/run/run.json is byte-identical to the checked-in criterion fixture: SHA-256 43741ff2d2014a4497fd2627eb7e9a6a15de09bf6303ebd261979fb74837afeb. Its recorded runtime bcf0d0a1b7fcd44cdba84c7bc22ecead631e7d975d5cf21d8d7bf6d1fc90f965 matches fixture provenance. The report's checks directory is the original absolute path asserted by the historical test. Its three files remain unchanged there, and their computed directory fingerprint bbe1e9579e7ca0bd187d9d29bb7e64863be5bf84ea8e2b004817ac52b3013eef matches the recorded check.sha256. The criterion test intentionally checks that absolute source path, so the directory was not copied or relocated. The aggregate progress-and-guidance manifest's root runtime is a later final source; the fixture and source report bind the earlier C-tracer observation separately.

The two copied run.json files are ignored under reports/ in the refresh worktree and are not included in the committed source identity. The live-replay world.json and criterion checks directory remain at the exact original absolute paths recorded in their frozen source artifacts; both were read-only and hash-verified. No original archive, runtime, fixture, or report was edited.

## Rerun status

After the copies, the documented command was attempted with Node v22.23.1:

/home/lewbei/.nvm/versions/node/v22.23.1/bin/node scripts/verify-offline.mjs --output /tmp/pi-swarm-current-refresh-20261011-historical-archives

It stopped before writing the source manifest or starting either profile with exit code 1 and this error:

git ls-files --cached -z failed: spawnSync git EPERM

No historical suite outcome was produced by that attempt. Direct node --test probes also emitted only file-level TAP wrapper records, without the selected assertion results; those probes are excluded as test evidence. I did not retry through an elevated or alternate execution path because the task forbids bypassing access denials.

The previous official run on d44702f remains evidence for 58 current-suite passes and the pre-restoration historical result of 1 PASS / 2 BLOCKED. The two historical blockers now have source-authentic inputs restored locally, but the post-restoration historical profile remains unverified until the documented runner can execute. This supplement does not claim a new historical PASS count.


## Post-restoration full gate rerun

This later approved run supersedes the earlier rerun-status statement above, which records only the first default-sandbox attempt. The documented verifier completed after the exact run.json inputs were restored.

Command:
/home/lewbei/.nvm/versions/node/v22.23.1/bin/node scripts/verify-offline.mjs --output /tmp/pi-swarm-current-refresh-20261011-post-restore-1fb69df

Result: Overall PASS. Current engineering: 58 PASS, 0 BLOCKED, 0 FAIL, 0 NOTRUN. Historical reproduction: 3 PASS, 0 BLOCKED, 0 FAIL, 0 NOTRUN. The three historical suites passed 1/1, 2/2, and 1/1 assertions respectively.

The run used Node v22.23.1, npm 10.9.8, Python 3.14.4, Docker 29.9.0, and @earendil-works/pi-coding-agent 1.0.4. The SDK package and entry SHA-256 values were 248decde30021109984def7ddc8f7bf4caf21ef04910a1303ab19604206c1bd5 and 5482298b995db935f7b96f5d6056fa1c36ac6fc80456be594ef65b83c62b0d30. The gate passed its pinned Linux/amd64 python:3.11-slim image preflight. Provider credentials were not passed; child provider network was denied by the offline guard and Docker checks used --network none. No Docker or security settings were changed.

Source binding: 254 tracked non-report files; initial and final identity both e6b51436e449f3a68b565c20753d1408eb844f138057f8aca97d2b2a882a3d63; sourceUnchanged=true. The verified application/test commit remains d44702f74dbc03fe0955d4e60c831c5c92c8f5ff. The run was at branch HEAD 1fb69df, which added only this historical provenance report.

The restored report inputs were rechecked after the run against their original files and checked-in fixture hashes:
- Comparative-selection run.json: 141158 bytes, d06ace1db97a909e1056572c6674fc5d2a6868e7cd11552c34bfa89e92e63080.
- Live-replay run.json: 150050 bytes, 0ccdd625d8f72dd82e319db035cf1f71c778cc3119e1b506c8b486a47b055910.

Historical raw TAP receipts in the output directory:
- historical_reproduction--tests--champion-undecided.test.mjs.tap.log: 384 bytes, SHA-256 b61a6c70493e4bb73c90b9f5d4a56d66323f961e558c3a155f08913339d567d1.
- historical_reproduction--tests--comparison-citations.test.mjs.tap.log: 682 bytes, SHA-256 5b192fd43b750a4d82fe67d06d165cd0060b5b582e82e8dd167ef737f2199a01.
- historical_reproduction--tests--criterion-progress-authority.test.mjs.tap.log: 392 bytes, SHA-256 8410b5d40fd1cb039ca14b6e03204da9f2c13dcfd67f160f51dd158a6a2fdec6.

Full report: OFFLINE_VERIFICATION_REPORT.json, SHA-256 99edded6b816252052b46f5929cd2a6bb6c0578adcf8b92f9ab092e8f5148b8f.
Source manifest: FINAL_SOURCE_IDENTITY.json, SHA-256 fe53fd1c4ac2dad9cca38a06cde04f4b0ec6714120b717003a1abae232508956.
Both are in /tmp/pi-swarm-current-refresh-20261011-post-restore-1fb69df/. The earlier receipts remain preserved.


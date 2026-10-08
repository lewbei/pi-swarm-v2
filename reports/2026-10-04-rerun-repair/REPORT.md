# Live rerun and original scoreboard/memory inspection

Date: 2026-10-04, Asia/Kuala_Lumpur. This was one controlled interval-merging task, not a four-versus-one reliability comparison.

## Observed live result

The actual installed Pi SDK used NVIDIA `google/diffusiongemma-26b-a4b-it` for planner, workers, and verifiers. The run completed in 18.363 seconds with status `VERIFIED_CANDIDATE`, selecting A2 after all four branches were terminal. Cost was $0 under the user-confirmed NVIDIA free-access configuration. SDK-reported token total was 103,318; reasoning tokens remained unavailable rather than being fabricated.

| Branch | Revisions | Final outcome |
|---|---|---|
| A | A1 imposed incorrect artifact: FAIL + REJECT; A2 genuine repair: PASS + ACCEPT | SOLVED; champion |
| B | B1 and B2 both failed the nested-interval example and received REJECT | STAGNATED; excluded |
| C | C1 PASS + ACCEPT | SOLVED |
| D | D1 syntax error: FAIL + REJECT; D2 genuine repair: PASS + ACCEPT | SOLVED |

Each accepted revision passed 116 executable cases. The exported champion separately passed the unchanged evaluator again in a network-disabled, read-only Docker check. Inspection confirmed parent inheritance, fresh exact-revision/hash verification, all-terminal-before-selection ordering, unchanged checks, and exact exported artifact bytes/modes. Verified memory contains only A2, C1, and D2. Seven measured diagnostic observations remain distinct from those verified claims.

## Executed checks

- Coordinator acceptance suite with local Docker access: **26/26 passed** (`coordinator-tests-docker.log`). It uses deterministic SDK mocks; these are not live model trials.
- Actual Pi SDK offline protocol replay: **2/2 passed** (`protocol-tests.log`). No network calls.
- Live report inspector: **PASS** (`acceptance.json`).
- New inspector regression suite on the actual recorded rate-limit trace: **3/3 passed** (`inspector-regression-after-fix.log`).
- Negative control restoring the old all-requests-must-be-200 predicate: the real-trace acceptance test fails with `null !== 200`; two fail-closed controls still pass (`inspector-negative-control.log`). This is a reconstructed copy restoring that predicate, not a claim of a pristine old complete module.
- The preceding successful interval report still passes the updated inspector. No second hosted rerun was needed for the diagnostic correction.

## Classification and diagnosis

- **Expected behavior:** imposed A1 rejection, branch-local A2 repair, C1 success, D1 rejection/D2 repair, B stagnation after the repeated controller-observed problem state, and B exclusion from verified memory/selection.
- **Safely handled external failure:** a verifier request returned an SDK error message containing `429 Too Many Requests`. Pi SDK retried in the same session, then received a captured HTTP 200 response and fresh ACCEPT. No rejected artifact was authorized by the failed request.
- **Related defect, resolved:** the supporting inspector incorrectly required every provider invocation to be HTTP 200. The provider adapter calls its response hook only after `withResponse()` succeeds; exceptions become assistant `stopReason: error` records. The corrected inspector requires a matching SDK error and subsequent successful captured response, preserves the missing wire status as null, and rejects missing error evidence or missing recovery. Acceptance criteria for lineage, artifact identity, checks, review, and selection were retained.
- **Safely handled environment restrictions:** the first coordinator suite invocation could not access the Docker socket and stopped during setup. Its 22 failures were not exercised coordinator assertions. The Docker-enabled invocation passed all 26. An initial diagnostic regression invocation also encountered `spawnSync` EPERM; its output was invalid execution evidence. The helper now rejects child-launch errors explicitly, and the permitted invocation passed. Restricted logs are retained separately.
- **Unverified measurement:** the failed 429 request did not invoke the SDK response/chunk hooks. Its wire status/chunks are unavailable; the error is supported by the normalized SDK event. Of 40 observed provider invocations, 39 successful responses were captured.
- **Known limitation:** one task with finite checks does not establish general correctness or that four branches are safer/faster than one. There is no matched single-worker run here.
- **Blocking production defects:** none confirmed by these checks.

The runtime remained unchanged during this task: `f64ccc28678f6e86383ab319736c0913c81ff4cb16d5211e9606b505e29801fe`. The correction was confined to supporting inspection/tests and documentation. The original repository was read only; its suites were inspected, not executed.

## Evidence locations

- `run/run.json`, `run/events.jsonl`, `run/trees/`, `run/champion/`: original runtime artifacts.
- `trace/`: provider payloads/chunks and normalized Pi SDK events, including the single deliberate A1 intervention.
- `workspace/`, `checks/`, `check.json`, `runtime.sha256`: baseline, trusted evaluator, and tested runtime identity.
- `acceptance.json`: inspector assertions, measurement boundaries, usage and recovered failure.
- [Original scoreboard and memory explanation](ORIGINAL_SCOREBOARD_MEMORY.md): source-linked read-only comparison.

Paths in the copied original report retain `/tmp/pi-swarm-rerun-20261004-r9srm8tn`; the inspector derives artifact paths relative to this durable directory. Trace output excludes HTTP headers and redacts configured secrets. A scan of the copied artifacts found no literal configured secret values.

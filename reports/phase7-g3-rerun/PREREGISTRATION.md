# IEIF G3 re-registration — matched-arm development comparison

Registered before any model call in this stage. Fresh stage after the first G3 attempt failed at the planner in both arms with zero successful calls.

## Scoped claim

Under identical model, task, attempt ceiling, wall-clock cap and isolated empty experience libraries, the corrected runtime and the original runtime differ in verified-candidate outcome and measured resource use. Scoped to one exposed LiveCodeBench task and one model. No general capability claim.

## Arms and matching

- Arm S: original runtime `a801739f…` with only the retired model ID replaced by `nvidia/nemotron-3.5-bolt-e4b`.
- Arm I: corrected runtime `93f40492…` with the same model.
- Same task `LCB_0`, same pinned Docker check, separate empty experience dirs, 100 HTTP attempts and 30 minutes per arm.
- Arms run sequentially with a 60-second gap. Order fixed and disclosed. Tokens unmeasured by the provider path.

## Endpoint and stop gate

Primary endpoint: `run.json` status plus successful attempts, tool calls, revisions and elapsed time. Stop at cap or terminal status. No failed call resampled.

Stop gate: both arms must reach at least one successful model call. If both again fail at the planner with zero successful calls, stop and report provider headroom. Do not retry within this stage.

## Result that narrows or drops the claim

- Both verified or both not verified: drop comparative claim.
- Only one verified: scoped to this task, model and budget; non-sealed, so no comparative status.
- Both arms zero successful calls: stage blocked on provider; no claim, no retry.

## Limitations

Exposed task, development oracle, fixed order, unmeasured tokens, non-sealed family. Evidence level `matched_live` at most, supporting `LIVE_OBSERVED` only.

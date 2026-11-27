# IEIF G3 stage 3 — matched-arm comparison with correct launcher environment

Registered before any model call in this stage. The two earlier G3 stages failed because the launcher cwd had no `.env`, so `NVIDIA_API_KEY` was never loaded. Both arms recorded `provider: null, model: null`. A direct call from the repo cwd returned HTTP 200. No runtime code changes were made.

## Scoped claim

Under identical model, task, attempt ceiling, wall-clock cap and isolated empty experience libraries, the corrected runtime and the original runtime differ in verified-candidate outcome and measured resource use. Scoped to one exposed LiveCodeBench task and one model. No general capability claim.

## Arms and matching

- Arm S: original runtime `a801739f…` with only the retired model ID replaced by `nvidia/nemotron-3.5-bolt-e4b`.
- Arm I: corrected runtime `93f40492…` with the same model.
- Same task `LCB_0`, same pinned Docker check, separate empty experience dirs, 100 HTTP attempts and 30 minutes per arm.
- Launcher exports the key from the repo `.env` before each call. The key is not written to any report or log.
- Arms run sequentially with a 60-second gap. Order fixed and disclosed. Tokens unmeasured by this provider path.

## Endpoint and stop gate

Primary endpoint: `run.json` status plus successful calls, tool calls, revisions and elapsed time. Stop at cap or terminal status. No failed call resampled.

Stop gate: both arms must reach at least one successful model call and record a non-null provider. If that fails, stop and report. Do not retry within this stage.

## Result that narrows or drops the claim

- Both verified or both not verified: drop the comparative claim.
- Only one verified: scoped to this task, model and budget; non-sealed, so no comparative status.
- Either arm with zero successful calls: stage blocked, no claim.

## Limitations

Exposed task, development oracle, fixed order, unmeasured tokens, non-sealed family. Evidence level `matched_live` at most, supporting `LIVE_OBSERVED` only.

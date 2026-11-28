# IEIF G3 pre-registration — matched-arm development comparison

Committed before any G3 model call. This is a development-only comparison on an exposed task with a development oracle. It cannot support a sealed confirmation claim.

## Scoped claim

Under identical model, task, attempt ceiling, wall-clock cap and isolated empty experience libraries, the corrected runtime and the original runtime differ in verified-candidate outcome and measured resource use. The claim is scoped to one exposed LiveCodeBench task and one model. No general capability or intelligence claim is registered.

## Arms

- **S (original):** runtime `a801739f0ce89a7a3e38d64fc2f3903dbb19dc80cf041b4f8e21432dd4df5bd0` from `reports/2026-11-26-corrected-v2/original/pi_swarm.mjs`. One deliberate change: the model constant is set to `nvidia/nemotron-3.5-bolt-e4b` so both arms use the same callable model. This arm is not byte-identical to the historical original; the only difference is the model ID required by provider retirement.
- **I (corrected):** runtime `93f404929f29351f42398b399744485289f80fc9bb19f71858aa9bc06a810325` at repository HEAD, same model.

Both arms read the same untracked `.env` key. `PI_SWARM_SDK_MODULE` unset. Each arm gets a separate empty `PI_SWARM_EXPERIENCE_LIBRARY` directory outside `OUTPUT_DIR`.

## Matched resource vector

| Dimension | Value in both arms |
| --- | --- |
| modelIdentity | `nvidia/nemotron-3.5-bolt-e4b` |
| maxHttpAttempts | 100 |
| wallClockMs | 1,800,000 |
| task | `LCB_0` copied from the same prepared directory |
| check | same pinned `check.json` and `python:3.11-slim` image digest |
| experience | separate empty library per arm |
| tool access | runtime defaults, unchanged between arms |
| tokens | not enforceable by this provider path; recorded as unmeasured in both arms |
| execution order | S first, then I, sequentially; no concurrent suites |

Randomisation across arms is not possible with one task. Order is fixed and disclosed.

## Endpoint and stopping rule

Primary endpoint: `run.json` status (`VERIFIED_CANDIDATE` or not) plus measured successful attempts, tool calls, revision count and elapsed time. Stop at 100 attempts, 30 minutes, or terminal status, whichever first. No failed call is resampled.

## Result that would narrow or drop the claim

- Both arms verified or both not verified: drop the comparative claim; report no difference in scope.
- Only I verified: scoped to this task, model and budget; still non-sealed, so no `COMPARATIVE_SUPPORTED_IN_SCOPE` status.
- Only S verified: report the correction as contradicted in this scope and stop promotion.

## Limitations

Exposed task, development oracle, single instance, fixed order, two runtime versions that differ beyond the correction set. Evidence level is `matched_live` at most, which supports `LIVE_OBSERVED`, not sealed comparative status.

## Output

`/run/media/lewbei/0A4816F00A4816F0/benchmark_result/g3-<UTC>/arm-S/` and `/arm-I/`, each with `run.json`, `live-run.log` and `measurements.json`, plus a post-run report.

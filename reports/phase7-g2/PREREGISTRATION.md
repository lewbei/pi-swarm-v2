# IEIF G2 pre-registration — corrected runtime, Nemotron Bolt

Committed before any G2 model call. This is a development-only low-cost probe, not sealed confirmation and not a capability comparison.

## Scoped claim

On one already-exposed LiveCodeBench Hard task, the corrected production runtime with the authorized Nemotron Bolt model produces a verified candidate under an authorized resource vector. If it does not, the claim narrows to "the runtime executes the full pipeline against the real provider but does not reach a verified candidate on this task under this budget." No claim about general capability, improvement over the original runtime, or benchmark score is registered.

## Provider and model

- Provider: NVIDIA NIM (`integrate.api.nvidia.com/v1`), key from the untracked local `.env`.
- Model: `nvidia/nemotron-3.5-bolt-e4b`, authorized substitution recorded in `verification/nim-model-receipt.json` and commit `acb9d3a`.
- Mock: absent. `PI_SWARM_SDK_MODULE` unset.
- Runtime commit `acb9d3a`, frozen pin `93f404929f29351f42398b399744485289f80fc9bb19f71858aa9bc06a810325`.

## Resource vector

| Dimension | Registered value |
| --- | --- |
| inputTokens | not enforceable by this provider path; recorded as null with reason |
| outputTokens | not enforceable; recorded as null with reason |
| modelIdentity | `nvidia/nemotron-3.5-bolt-e4b` |
| modelSettings | runtime defaults; no temperature override |
| wallClockMs | 1,800,000 cap |
| toolAccess | planner read/grep/find/ls; worker read/write/edit |
| toolCalls | measured from run.json, no preset cap |
| experimentCompute | single process, four branches, dynamic trees |
| verificationWork | Docker check script plus model verifier |
| retries | runtime defaults; bounded by attempt cap |
| coordination | shared plan, four branches, one tree initially |
| recovery | enabled; bounded by attempt cap |
| equalAdaptationBudget | not applicable, single arm |
| amortisedLearningCost | not applicable, single arm |
| maxHttpAttempts | 100 |

Dimensions the provider cannot enforce are recorded as unmeasured, not represented as matched. This run is single-arm, so "equal budget across arms" does not apply.

## Task family and exposure

One prepared task, `LCB_0`, copied from `benchmarks/livecodebench-hard/tasks/LCB_0`. All 80 local task directories already have run records and the experience library indexes lessons in all five domains. Therefore this task is exposed development data, not a held-out family. Same-task experience retrieval is filtered by normalised task identity, but that does not make the task sealed.

## Oracle

Frozen Docker check `check.json` using `python:3.11-slim` at `sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9`, with `oracle.json.gz` held inside the check directory. The check is independent of the producing agents but was not independently authored for this study and is not sealed from the developer. It is a development oracle only.

## Endpoint and stopping rule

Primary endpoint: `run.json` status `VERIFIED_CANDIDATE` with a passing executable check and accepted verifier. Stop at 100 HTTP attempts or 30 minutes, whichever comes first, or on a terminal status. No resampling of failed calls.

## Arms

Single arm. No S/I/H/P/P+/A pairing in G2. Any difference against the earlier 10-attempt run is a budget difference, not an intervention effect, and must be labelled non-causal.

## Result that would narrow or drop the claim

- No verified candidate: narrow to execution-only evidence; drop any capability claim.
- Verified candidate on this exposed task: status `LIVE_OBSERVED` in scope only; still no `COMPARATIVE_SUPPORTED_IN_SCOPE` without held-out families and matched arms.

## Output

`/run/media/lewbei/0A4816F00A4816F0/benchmark_result/g2-<UTC>/`, including `run.json`, `live-run.log`, the governance receipt and a post-run report filling measured values.

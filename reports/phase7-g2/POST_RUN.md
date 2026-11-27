# G2 post-run report — single-arm development probe

Pre-registration: `reports/phase7-g2/PREREGISTRATION.md`, committed as `5f65691` before any G2 model call. Run directory: `/run/media/lewbei/0A4816F00A4816F0/benchmark_result/g2-20261127T013551Z/`.

## Measured outcome

| Field | Value |
| --- | --- |
| `run.json` status | `VERIFIED_CANDIDATE` |
| Stop reason | `verified_champion_selected` |
| Process exit | 0 |
| Provider / model | NVIDIA NIM / `nvidia/nemotron-3.5-bolt-e4b` |
| Mock | absent (`PI_SWARM_SDK_MODULE` unset) |
| Attempts | 100 cap; 21 successful SDK attempts recorded |
| Tool calls | 57 |
| Trees / branches / revisions | 1 / 4 / 8 |
| Verified candidates | one champion at `run/champion/` |
| Selection kind | `SOLE_VERIFIED`: only one final revision passed both executable and exact-review gates; no comparative superiority claimed |

Winning revision `A2`:
- check status `PASS`, exit code 0, `stdout: PASS 42/42 (2 public + 40 private)`
- image `sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9`
- `checksSha256` `41aebfb22ec96ed714d49ea85f3228b5c8cc440cfa6c92e87fbeae391243a460`
- `artifactSha256` `770e2c016450aa7512797e496392fe0a63c34990262114ac51e78d6820fb100f`
- verifier `DECISION: ACCEPT`, evidence `["PASS"]`, blockers empty
- champion files: `solution.py`, `answer.txt`, `task.md`

The production governance receipt was written at `run/aaci-governance/governance.json` with schema `aaci-governance-v1`. Full machine-readable values are in the run directory's `measurements.json`.

## Claim classification

Status: **`LIVE_OBSERVED`**, scoped exactly as pre-registered. Evidence level `live_single_arm`, matched `no`.

The claim is: *the corrected runtime with the authorized model produced a verified candidate on LCB_0 under the registered resource vector.* It is not a capability improvement claim. The following remain `UNRESOLVED`: whether the corrected logic solves more tasks than the original, whether cross-task experience transfers, and whether automatic policy improvement raises capability.

## Why no stronger claim is admissible

- Single arm. The earlier 10-attempt run is not a baseline: it differs in budget, so any difference is non-causal.
- Exposed task. All 80 local task directories already have run records and the experience library indexes lessons, so this is development data, not a held-out family.
- Development oracle. The Docker check is frozen and independent of the producing agents but was not independently authored for this study and is not sealed from the developer.
- Model substitution. The historical scoreboard used DiffusionGemma, now retired. This run used Nemotron Bolt. Results are not comparable.
- Budget: 21 successful attempts were needed. No inference about other budgets or tasks follows from one task.

Plausible alternative causes for the success include task exposure, the different model, the larger attempt ceiling, and ordinary run variance. The run does not separate them.

## Integrity and next admissible diagnostic

No acceptance criterion was changed, no gate weakened, no historical evidence overwritten, and no failed call was resampled. The pre-registration was committed before the run.

The next admissible step is a matched-budget comparison across the original and corrected runtimes using the same model, with independently authored held-out task families and a shared independent evaluator. Until that exists, this result supports execution and scoped task success only.

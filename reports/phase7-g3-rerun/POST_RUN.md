# G3 re-registration post-run report

Pre-registration: `reports/phase7-g3-rerun/PREREGISTRATION.md`, committed as `e605cdb` before any model call in this stage. Run directory: `/run/media/lewbei/0A4816F00A4816F0/benchmark_result/g3-rerun-20261127T023800Z/`.

## Measured outcome

| Field | Arm S | Arm I |
| --- | --- | --- |
| Exit | 1 | 1 |
| Status | `FAILED` | `FAILED` |
| Stop reason | `planning_failed` | `planning_failed` |
| Successful calls | 0 | 0 |
| Tool calls | 0 | 0 |
| Trees / revisions | 1 / 0 | 1 / 0 |
| Verified candidates | 0 | 0 |
| Error | `Pi SDK invocation failed; provider and transport details withheld` | same |

`comparison.json` records `verifiedSuccess: NEITHER` and zero deltas.

## Stop gate

The pre-registered stop gate says both arms must reach at least one successful model call. They did not. The stage is **blocked on provider headroom**. No retry was performed, no failed call was resampled, and no gate was weakened.

## Classification

Safely-handled external failure in both arms. The runtime bounded retries, refused to export a candidate and preserved receipts. No runtime defect was demonstrated, and no comparative evidence was obtained.

## Claim decision

The narrowing rule applies: both arms failed, so the comparative claim is dropped. `L05` stays `UNRESOLVED`. The G2 `LIVE_OBSERVED` result is unchanged and is not combined with these failures, because the provider conditions differ and no controlled intervention succeeded.

## Next admissible step

Wait for provider headroom, then register a new stage with the same arms. Do not repeat this run while the planner still fails at zero successful calls. G4 and G5 remain blocked on held-out cohorts, and G6 on live deployed monitoring.

# G3 post-run report — matched-arm comparison

Pre-registration: `reports/phase7-g3/PREREGISTRATION.md`, committed as `e55728d` before any G3 model call. Run directory: `/run/media/lewbei/0A4816F00A4816F0/benchmark_result/g3-20261127T014954Z/`.

## Measured outcome

| Field | Arm S (original + model ID only) | Arm I (corrected) |
| --- | --- | --- |
| Process exit | 1 | 1 |
| `run.json` status | `FAILED` | `FAILED` |
| Stop reason | `planning_failed` | `planning_failed` |
| Successful SDK attempts | 0 | 0 |
| Tool calls | 0 | 0 |
| Trees / revisions | 1 / 0 | 1 / 0 |
| Verified candidates | 0 | 0 |
| Governance receipt | absent | `aaci-governance-v1` written |
| Error | `Pi SDK invocation failed; provider and transport details withheld` | same |

Both logs contain rate-limit retry messages. The comparison JSON at the run directory records `verifiedSuccess: NEITHER` and zero deltas for attempts and tool calls.

## Classification

Safely-handled external failure in both arms. The runtime bounded its retries, refused to export a candidate and preserved the failure record. No runtime defect was demonstrated, and no failed provider call was resampled.

## Claim decision

The pre-registered narrowing rule says: both arms not verified → drop the comparative claim and report no difference in scope. That rule applies. There is **no G3 comparative evidence**. The corrected runtime cannot be said to beat or lose to the original in this run, because neither arm obtained a single successful model call.

This does not overturn the G2 `LIVE_OBSERVED` result. G2 reached a verified champion under the same cap; G3 did not reach generation at all. The two runs differ in provider conditions, not in a controlled intervention, so they must not be combined into a comparison.

## Why no further retry

The pre-registration forbids resampling failed calls, and the project rules forbid resampling interrupted provider calls. Repeating the same run to obtain a favourable result would violate both. The gate is blocked on provider rate-limit headroom, not on a code change.

## Next admissible step

Re-register a fresh G3 stage once the provider has headroom, with the same matched arms and a pre-registered time window. Until then, G3 remains `UNRESOLVED`.

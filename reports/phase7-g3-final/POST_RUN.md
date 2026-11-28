# G3 final stage post-run report

Pre-registration: `reports/phase7-g3-fixed/PREREGISTRATION.md`, committed as `2591a44` before any model call in this stage. Earlier stages with missing credentials, cleared worktrees or a corrupted path file were recorded as invalid and are not used here. Run directory: `/run/media/lewbei/0A4816F00A4816F0/benchmark_result/g3-final-20261127T051622Z/`.

## Measured outcome

| Field | Arm S (original runtime + model ID only) | Arm I (corrected runtime) |
| --- | --- | --- |
| Runtime SHA-256 prefix | `e58363dfb501` | `93f404929f29` |
| Exit | 0 | 0 |
| Status | `VERIFIED_CANDIDATE` | `VERIFIED_CANDIDATE` |
| Stop reason | `verified_champion_selected` | `verified_champion_selected` |
| Selection kind | `TIE_REPRESENTATIVE` | `TIE_REPRESENTATIVE` |
| Successful calls | 13 | 14 |
| Tool calls | 18 | 18 |
| Trees / revisions | 1 / 4 | 1 / 6 |
| Passing checks | 4 | 3 |
| Token measurement | complete | complete |

Both champions passed `PASS 42/42 (2 public + 40 private)` with verifier `ACCEPT`.
- S artifact `7348b338f17fe56c57417f2b52686c2313328c8fc61dead1dcae3759c002dde4`
- I artifact `93699a8b4e3c6bb7d1d0949bb79a4c5d62306cabbfd9d01501c74b640ffd5dd6`

`comparison.json` records `verifiedSuccess: BOTH`, attempt delta +1, tool-call delta 0.

## Stop gate and claim decision

The stop gate passed. Both arms reached successful model calls and terminal status.

The pre-registered narrowing rule says both arms verified means drop the comparative claim. That rule applies. There is **no G3 superiority evidence**. The corrected runtime did not outperform the original on the registered endpoint. Small differences in attempts and revisions are not the endpoint and must not be promoted into a superiority claim.

`L05` stays `UNRESOLVED`. The earlier `L04` `LIVE_OBSERVED` result is unchanged. Both arms independently reproduce verified success on this exposed task, which is a useful robustness observation but not a comparison.

## Integrity

- Both arms used the same NVIDIA model, task, pinned Docker check, attempt cap and isolated empty experience libraries.
- The launcher sourced the key from the untracked `.env`; no credential is in any report or log.
- Invalid earlier stages were not reused, and no failed or interrupted provider call was resampled.
- No gate was weakened and no acceptance criterion changed.

## Limitations

Exposed task, development oracle, fixed arm order, two runtime versions that differ beyond the correction set, and a non-sealed family. Evidence supports scoped `LIVE_OBSERVED` for each arm, not `COMPARATIVE_SUPPORTED_IN_SCOPE`.

## Next admissible step

A matched comparison needs independently authored held-out families and a shared independent evaluator. Until then, G3 is complete as a scoped development result with no capability claim.

# Prompt intervention: post-run report

Pre-registration: `reports/phase7-prompt/PREREGISTRATION.md`, committed as `01232ad` before any model call. Code change: commit `222e2d4`.

## Measured outcome

| Field | Old prompts `93f40492…` | New prompts `923ea92c…` |
| --- | --- | --- |
| Exit | 0 | 0 |
| Status | `VERIFIED_CANDIDATE` | `VERIFIED_CANDIDATE` |
| Stop reason | `verified_champion_selected` | `verified_champion_selected` |
| Selection | `TIE_REPRESENTATIVE` | `TIE_REPRESENTATIVE` |
| Checks | `PASS 42/42 (2 public + 40 private)` | `PASS 42/42 (2 public + 40 private)` |
| Successful calls | 15 | 12 |
| Tool calls | 31 | 20 |
| Revisions | 6 | 5 |
| Total recorded tokens | 298,155 | 202,792 |

Champion artifacts: old `2eb679e41a8baa75d8d1cf9486c731987ba8133425ba31882e73a172fdcd3d97`; new `1854edbba01f19c85b7ed9c45f46c5980a707b0a7f84348fd81b73028c528481`.

## Decision

The registered non-inferiority rule holds. The new prompts did not reduce verified-candidate success. The changes stay in place. No superiority or capability claim is made. The attempt, tool and token differences are not the registered endpoint and come from one exposed task, so they are observations only.

## Scope

Single task, development oracle, fixed arm order, non-sealed family. Evidence supports scoped non-inferiority, not general improvement.

No credential is stored here. Run records and measurements are in this directory.

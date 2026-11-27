# G5 scope report — experience and learning

Status: DEVELOPMENT-TESTED only. Live longitudinal evidence NOT EXECUTED.

Executed and verified locally:
- exposure committed before sealed access (`verification/phase4-learning-isolation.mjs`, 6 tests)
- frozen cohorts and separate arm stores
- whitespace- and case-normalised same-task identity filtering
- receipt-bound rescue lessons rather than failed-plan lessons (`verification/phase4-justification.mjs`)

These are contract-level tests with synthetic inputs. No model call, no fresh family partition and no longitudinal cohort was used.

Missing for live G5: L0–L5 task partitions authored independently, longitudinal retention windows, exception-handling cohorts, outer meta-learning rounds, independent eligibility checks, regression non-inferiority measurement and evidence isolation across arms. The G3 attempt produced no successful generation, so it contributes no learning evidence.

No transfer or learning claim is registered. `L02` and `L03` remain `UNRESOLVED`.

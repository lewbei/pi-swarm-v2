# G6 scope report — continuous assurance

Status: PARTIAL development assurance. Live deployed monitoring NOT EXECUTED.

Demonstrated locally:
- frozen runtime pin with a reviewed-change rule (`scripts/plan-rsi-sync-lint.mjs`); every runtime byte change in this work was accompanied by a pin update in a commit that states the reason
- NIM model guard that fails on a silent model substitution (`tests/nim-model-guard.test.mjs`)
- governance receipt produced on real runs, binding runtime hash, provider, approval and acceptance (`writeAaciGovernanceReceipt` in `pi_swarm.mjs`)
- rollback preservation: the retired-model run and the original runtime bytes remain intact and were never overwritten

Not demonstrated: monitoring a deployed version over time, reassessing changed evidence in a live scope, rollback under production traffic, or candidate improvement against a fresh cohort. No self-modification of authority or evaluator occurred, but that is a static property of the code, not a measured continuous-assurance result.

No G6 capability claim is registered.

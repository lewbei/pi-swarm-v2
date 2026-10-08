# Live B peer review

## Provenance and pins

Read-only peer review of the frozen B-v2 protocol, actual launch/run/event/provider-trace records, and official inspector summary. Root executed the inspector and independent Docker export replays; this reviewer inspected their records and checked frozen source identities, native guidance text and aggregate arithmetic. This review made no provider requests, ran no runtime/tests/evaluators, and changed no frozen inputs.

- Runtime SHA256: `eed543d4fddf5e2394de171da1dfe82a32e41444f0e1feb3b7ad66b9eeb2b3ef`.
- `benefit-v2/summary.json` SHA256: `ae411a5c74a52607f08b268c65d68595bf4234cad0bc37620e91d2ab54ef52c9`.
- `benefit-v2/PROTOCOL.md` SHA256: `79fd281df449ad75ca575e56d8bd784d2e31d72c0b4bc89a568b8b5e4acbfe54`.

## Confirmed results

| Inclusive measurement | Fixed | Adaptive |
| --- | ---: | ---: |
| Independently verified tasks | 2/2 | 1/2 |
| SDK attempts | 25 | 71 |
| Observed provider invocations | 64 | 220 |
| Native tool starts | 43 | 46 |
| Executable checks | 11 | 22 |
| Launcher elapsed milliseconds | 80,760 | 302,447 |
| Complete token total | Unknown | Unknown |

Inclusive counts include proposal and fresh evaluation work. Provider invocations are observed `streamSimple` calls, not measured HTTP transport retries. Both task pairs had matching source/task/baseline/check/model identities; frozen sources and SDK remained unchanged. Trace coverage was complete. No private evaluator/reference access was observed. Selection followed all four branch endings.

Three exported champions passed both independent visible and withheld checks, with unchanged artifact/evaluator hashes: interval fixed 260/260 and 1012/1012; both topological exports 16/16 and 80/80. Interval adaptive exported no champion and earned zero credit.

## Verdict and classifications

**0 blocking or related contract defects found.** `HYPOTHESIS_NOT_EXERCISED` is correct: candidate guidance reached native evaluation planner messages and changed assignments, but the candidate used 14 SDK attempts versus 11 incumbent and lacked complete usage. The gate retained the incumbent. Neither adaptive run deployed guidance to a later discovery tree; topological adaptation stopped after its ordinary T1 champion.

The 147 native rate-limit error outcomes were **safely handled external failures**. Incomplete tokens are a **known limitation**; totals correctly remain null. Failure rejection, bounded recovery and no deployment are **expected behavior** under their contracts.

This pilot demonstrates no net benefit. Its extra adaptive effort and one-credit success deficit are observed results, not causal evidence that guidance harms performance. Stochastic outputs, rate limits, two task pairs and unequal realized compute limit inference. The archived setup attempt submitted zero provider requests and remains separate preparation accounting. NIM zero dollar cost is a user-confirmed billing assumption.

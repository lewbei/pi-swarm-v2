# Current scope and original-folder gaps

Read-only source audit, reconciled with the completed acceptance evidence on 2026-10-06. References below identify the inspected interfaces; line numbers refer to the working source at inspection. [The implementation report](REPORT.md) supplies runtime acceptance and final regression evidence. Source inspection and executed checks are identified separately.

## Requested D5b addition

D5b is **implemented and verified as an opt-in bounded controller mechanism**: after an unsuccessful completed tree, propose increasing the stagnation threshold by one, evaluate incumbent and candidate on fresh paired tasks, and use the candidate in the next tree only when the frozen gate passes. Four fixed branches, executable checks, independent verifiers, original-baseline restarts, all-terminal selection and default settings retain their contracts. See [I1–I6](CONTRACT.md).

The inspected implementation provides tree-local policy validation (`treePolicyLimits`), fresh-arm execution (`evaluatePolicyArm`), a measured candidate gate (`policyEvaluationDecision`), and a between-tree transition (`improvePolicyForNextTree`). All646 regression checks pass, including23 new CLI and21 authority checks. The fresh live DiffusionGemma run solved all four branches and its export independently passed14/14; it stopped on a champion and needed no update. These checks establish the bounded mechanism, not learned agency, arbitrary code evolution, planner-guidance optimization, or general speedup.

## Classified observations

| Observation | Classification | Evidence and consequence |
| --- | --- | --- |
| Original core behavior has an acceptance map and corresponding runtime paths | No confirmed blocking or related defect under the tested criteria | `tests/FEATURES.md:8–30`: frozen four assignments, own parents, independent lifecycle, exact terminal PASS + ACCEPT, post-evaluation limits, no-check review-only mode, SDK roles, and stale/foreign/missing evidence rejection. Existing602 plus new44 checks pass; the normal13-request trace matches the frozen baseline. |
| Automatic policy changes previously used no tree-local evaluated deployment path | Requested feature gap addressed and verified | D5b's per-tree snapshot, fresh candidate evaluation, transition receipt and persistence gate are implemented. The deterministic positive control deploys beforeT2, executesA3, and requires new exact checks/review. Invalid or legacy unvalidated historical evidence refuses authority. |
| The pilot does not show an improvement | Unverified benefit | D5a `REPORT.md:18–20,52`: changed stagnation decision was never exercised, rate limits affected results, and ceilings were not strict token/time matching. Its results cannot authorize candidate deployment. D5b requires fresh evidence and reports evaluation overhead. General benefit still needs repeated resource-matched trials. |
| Progress tracking cannot distinguish every repaired acceptance criterion | Accepted known limitation | Current `progressState` hashes coarse check status/exit code, review decision and failure flags. Original `src/coordinator/branch-runner.ts:78–125` tracks unresolved/satisfied/failed criterion IDs and semantic verified-fact fingerprints. Coarse tracking may stop a branch despite partial criterion progress; richer tracking was explicitly deferred in the agreed initial implementation. |
| Only one existing parameter can change | Known limitation of the authorized mechanism | D5b proposes a bounded stagnation-threshold increment; it does not improve planner guidance or branch assignments. The original provides an injectable guidance-update interface, but its default driver is identity. Another parameter or guidance mechanism needs its own criterion and fresh evaluation. |
| Pack validation cannot prove scientific independence or generalization | Known limitation; general benefit unverified | IDs and task-text hashes are unique and differ from the discovery text. This rejects exact identity reuse; it cannot establish semantic independence. Synthetic seam tests reuse a small executable fixture and are not benchmark evidence. Task design, withheld outcomes and repeated resource-matched live comparisons remain necessary for benefit claims. |
| Exact historical replay lacks arbitrary counterfactual outcomes | Accepted known limitation | `README.md:105–111`: changed legal requests/context are UNOBSERVED; no full provider-session reconstruction, arbitrary schedules, or cross-tree replay. These limits prevent fabricating outcomes and do not block the fresh-evaluation D5b gate. |
| Broader original integration and memory features are absent | Accepted exclusions | `README.md:65–67`, `plan.md:285`: cross-run memory loading, full session authorization, Harbor, graphical UI, sibling forks, extra authored memory types, provenance hints and reflection are outside the extraction. Do not label them unresolved core defects. |
| Forced child termination might leave temporary directories | Unverified supporting observation | No production failure was demonstrated in this audit. A standards observation about cleanup after forced process exit needs a smallest-case reproduction before being treated as a defect. It is not evidence against normal policy execution. |

## What the original actually supplies

Original paths are relative to `/home/lewbei/deep_learning/pi+swarm+sol/pi-swarm`.

- `src/coordinator/planner-rsi-driver.ts:280–283`: the default improvement is `noPlannerImprovement`, returning the incumbent. The source explicitly says no RSI algorithm exists yet.
- `src/coordinator/planner-rsi-driver.ts:399–439`: deep-frozen tree-entry policies; a no-op is valid, while a changed policy preserves its ID and increments revision exactly once.
- `src/coordinator/planner-rsi-driver.ts:803–812`: improvement occurs only after world publication and ordinary stopping, between trees. This lifecycle seam is the relevant pattern.
- `src/planner/policy.ts:1–42`: the original evolvable artifact supplies planner guidance. Branch count, lifecycle, verifier/selection authority, memory authorization and benchmark isolation remain outside it. D5b's bounded parameter mechanism is a disclosed adaptation.
- `src/coordinator/tree-runner.ts:164–205`: the original runs branches in plan order and finalizes only after all are terminal; it explicitly treats concurrency as a scheduling choice. The current four concurrent independent loops are the agreed adaptation.
- `docs/swarm/integration-v1-freeze.md:14–25`: Harbor integration includes Docker-clone isolation and canonical replay. Current workspace copies remain separate working directories, not an OS security sandbox; this integration is deliberately excluded.

No additional feature is required merely to make the implementation resemble the original more closely. The requested D5b acceptance gates pass. Explicit no-op/RETAINED decisions remain correct when evidence is insufficient; implementation correctness remains separate from demonstrated benefit.

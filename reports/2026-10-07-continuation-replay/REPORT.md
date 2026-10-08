# Bounded continuation replay

Status: complete for F1–F7; zero known blocking or related defects. Runtime SHA256: `0c420be0fe2575a9010bea628daf5a7cbee559cab5399998e0aaf7e8abc47292`.

## Implemented

One runtime, `pi_swarm.mjs`, now adds `openContinuationReplay`, `compareContinuationPolicies` and create-only offline `--compare-continuations INPUT_JSON OUTPUT_JSON`. Each of four own-parent branch chains is evaluated under fixed stagnation tolerances1 and2. Recorded expansion ceilings, one shared plan, controller progress rules and exact-revision eligibility remain authoritative. Existing live execution, SDK/model settings, prompts, memory, champion comparison, `--replay` and `--compare` retain their original code bytes.

Both rules and each world's recorded incumbent use the same declared pool. Missing transitions or attempt coverage block all aggregate scoring. Prefixes cannot borrow later approval or source champions. Results report historical eligible-solution availability before comparison; champion, deployment and memory authority are not awarded.

## Observed results

The contract and independently derived oracles were saved before fixtures, implementation tests or capture calls. Six initial and five additional worlds were captured from the frozen7c baseline ordinary CLI using deterministic offline SDK fixtures. Executable cases used actual local Docker checks. They are not hosted DiffusionGemma experiments. Raw worlds, independent receipts, SDK inputs, reports and events are retained in `captures/` and fixture manifests.

| Fixed two-world pool | Eligible worlds | Recorded SDK attempts | Recorded mock tokens |
| --- | ---: | ---: | ---: |
| Tolerance1 | 0/2 | 34 | 510 |
| Tolerance2 | 1/2 | 50 | 750 |

Conclusion: **QUALITY_EFFORT_TRADEOFF**, adoption **NOT_EVALUATED**. Helpful A3 succeeds only when continuation reaches it; useless extra revisions add effort without a solution. One eligible world receives one credit, regardless of candidate count. [Final pool output](pool-comparison-final.json) preserves all branch prefixes and measurements. Missing third revisions yield `UNOBSERVED`, null scores and `NO_COMPARATIVE_EVIDENCE` for the whole affected pool, even when a sibling already solved.

## Acceptance evidence

| Gate | Evidence |
| --- | --- |
| F1 | Helpful strict/permissive prefixes:8/12 revisions,17/25 attempts,255/375 tokens,0/1 availability; final permitted A3 remains SOLVED. |
| F2 | Useless17/25 attempts with0/0 availability; missing and mixed-missing worlds unscored; common pool indivisible. |
| F3 | Exact receipts/context/runtime/policy/shared assignment, own parents, check/review/snapshot bindings, input shapes, no caller compatibility waiver; corrupt CLI input publishes no output. |
| F4 | Mixed SOLVED/STAGNATED/FAILED branches, fresh UNKNOWN recovery, exhausted malformed review, worker failure despite PASS+ACCEPT, measured partial repairs, ABAB/ABABA cycles, expansion exhaustion and absent checks. |
| F5 | Frozen consumed-prefix views; no sibling prose/history, hidden future ACCEPT, earlier-head credit, exported champion or verified-memory grant. |
| F6 | Planner/repair plus consumed worker/verifier attempts/retries; EMPTY_REPLY recovery; missing failed-review/planner-repair coverage nulls score; missing/invalid measurements preserve nulls, reasons and known subtotals. Comparator excluded. Default zero prices remain unknown; source free-NIM assumption retains its explicit user-confirmed label when applicable. |
| F7 | Public API/CLI8 checks; independent authority76 checks; create-only output, relative input paths, poison live settings/PATH, no SDK/Docker calls in replay. Frozen-source regression:940/940 checks across32 files, zero failures/skips/cancellations; dual review below. |

RED traces preceded the new session, pool and CLI implementations and the replay-local authority/accounting corrections. Rejected evidence must stay bound even though it cannot authorize a solution: it influences stopping. Guards reuse existing exact eligibility and progress helpers, without modifying their live contracts. Logs retain original failures and named GREEN reruns.

[Final regression summary](regressions-final/summary.json) binds the frozen runtime and each named TAP log. The32 files cover both new suites plus existing replay/world/actions/lifecycle/criteria/selection/memory/SDK/tool/usage/policy/guidance behavior. Existing test seams remain unchanged; installed SDK tests use offline transports, and Docker-based captures use the actual local image. No hosted provider call was made. The first broad batch932/934 is retained separately and is not the completion result.

The final ordinary runtime capture passed with25 offline SDK calls and real Docker checks. All25 scoped prompt-and-tool inputs match the baseline when paired by role/tree/branch/revision, normalizing only measured check durations and separate output-root paths. Complete request objects, allocated cwd directories and provider sessions were not compared. Replay of that exact current runtime yields17/25 historical attempts and adds **zero SDK calls**. [Validation](current-capture-confirmed/validation.json), [replay output](current-capture-confirmed/comparison.json).

The [preservation audit](preservation.json) confirms132 original supporting files, all30,677 earlier report files, and the original six captured fixture worlds unchanged. Only the three original files `pi_swarm.mjs`, README and plan changed. Removing the two new runtime insertions reconstructs the exact7c baseline bytes. `node --check pi_swarm.mjs` passed. There is no usable Git repository; before/after snapshots and hashes provide the change basis.

## Standards

Independent review: one reporting precision finding was corrected: the parity result covers scoped prompt-and-tool inputs rather than complete request objects. Temporary baseline cwd allocations legitimately differ. Zero unresolved documented-standard violations or actionable smell findings remain. Preserving the live cascade while replaying it is justified; no architectural refactor is required. Final review independently checked all32 TAP hashes and940/940 counts, the runtime hash, preservation and bounded report claims.

## Spec

One F6 defect was independently reproduced: invalid negative tool counts yielded null `toolCalls` but a misleading complete label. The local shared predicate and permanent regression resolve it. Final independent review reran76/76 authority checks and verified every retained TAP hash and940/940 counts, additional captured paths, preservation, and the final diff/report. Zero unresolved Spec findings; F1–F7 are complete.

## Non-blocking observations and limitations

- **Expected behavior:** asynchronous branch requests can arrive in different global order; captured verifier diff paths depend on the output directory. The first parity utility incorrectly compared global order and literal local paths. Its script and complete ordinary trace remain in `current-capture/`; corrected scope-matched comparison passes. Runtime code did not change for this observation.
- **Unverified observation:** the first broad regression batch overlapped a replay-local source edit and had two failures in existing policy/guidance tests. Their internal temporary reports were not retained, so the original cause is unverified. Both pass in the final unchanged-source940/940 rerun, as does a retained single-case guidance rerun. No unchanged policy code was patched; no reproduced unresolved defect remains.
- **Tooling limitation:** default isolated `node --test` output in this environment hid child diagnostics. Direct node:test files, or isolation-none for the retained selected rerun, expose named results; file-level failures were not counted as valid individual RED evidence.
- **Known limitation:** recorded transitions are conditional empirical observations, not guarantees of another stochastic run. Full provider sessions, tool-state/scheduling effects and later-tree counterfactual memory are not captured. Source compatibility is deliberately limited to7c and exact executing runtime bytes.
- **Known limitation:** this two-rule, precomparison pilot does not reproduce Dream-RSI's general executable-policy search or v2 Pareto-frontier objective. No fresh hosted repair benefit, speed/safety superiority or learned improvement was demonstrated. No default or automatic deployment changed. Workspace copies remain ordinary directories.

The useful next experiment, after this offline gate, is a separately frozen fresh held-out comparison. It is not run or authorized for automatic adoption by these historical results.

# Paper equation first

Status: **complete for E1–E5**, on runtime `1dc88df47589abc56ccf112618d2ef2f5cbddacd7c6214c891277638d250c384`. Equation arithmetic and integration are verified on the agreed cases. Zero known unresolved blocking or related defects in this stage. Scoring actual policies remains unavailable until its required measurements exist.

## Implemented scope

The one runtime script adds `scoreDreamRsiObjective(input)` for [Dream-RSI v2, Equation1](https://arxiv.org/html/2609.14858v2#S3), using the preimplementation [E1–E5 contract](CONTRACT.md). The preserved official43-page PDF was previously read sequentially and visually across the team; pages5–6 and AppendixD.2 were rechecked for this stage. Its SHA256 is9d632678c6c71da926ce2276e3c9d31697a5397d368bbdc4f221bd966d2e3476.

For each world:

\[
V=\sum_j(\bar a_j-\bar a_{j-1})(1-\bar n_j/B)
-\lambda\frac15\sum_{\rho\in\{0,.25,.5,.75,1\},\ n_\rho>0}k_\rho/n_\rho.
\]

Quality is clipped best-revealed score divided by the full world's positive best score. The frontier contains distinct nondominated cost/quality points. The penalty includes dominated points and uses denominator5 even when a preference makes zero calls. `B` is all evaluated non-root historical discovery nodes; `n` is revealed discovery nodes, and `k` is completed nonempty decision batches at termination. Final scoring averages the unchanged common world pool. The paper provides no numericlambda; the kernel requires an explicit value or an explicitnull diagnostic.

The existing offline `--compare-continuations` appends a separate `paperObjective` with anchored source node counts, null score, named missing measurements, both policies marked unevaluated and no solution authority. Prefix views still omit full-world references. Inclusive SDK attempts and final eligible-head credits retain their original meaning. Known source7c, pre-equation0c, and the exact executing script remain compatible; other foreign versions fail the guard.

## Independent arithmetic

The frozen hand oracle has B10,S100 and `(n,s,k)` rows `(0,0,0),(2,40,1),(4,70,2),(6,60,2),(8,100,2)`. Its area is.56 and penalty19/60. Test-onlylambda.1 yields317/600; this is an arithmetic example, not a policy-benefit measurement or paper default. A second zero-probe world produces the mean317/1200. B4,S10 with quality.2 atn1 and.6 atn3 has area.25. Source records and expected results were saved before tests/provider calls.

## Reproductions and corrections

| Observation | Root cause / correction | Classification |
| --- | --- | --- |
| Initial arithmetic acceptance fails against preserved0c | Public equation seam is absent; minimal new pure scorer added. `red-arithmetic.tap` → `green-arithmetic.tap`. | Requested feature, implemented |
| Missing equation terms initially throw rather than produce diagnostics | Explicit missing-input handling preserves measurable components but withholds each affected world and full-pool scalar. `red-unavailable.tap` → `green-unavailable.tap`. | Related defect resolved in candidate |
| Two finite negative objectives overflow through an intermediate sum | Sum-then-divide overflows despite a finite correct mean. Incremental mean fixes the arithmetic locally. `red-finite-mean.tap` → `green-arithmetic-edges.tap`. | Related defect resolved in candidate |
| Report lacks equation diagnostic and source0c stops matching executing bytes | Diagnostic integration and exact known0c compatibility pin. `red-report-compatibility.tap` → `green-report-compatibility.tap`. | Requested integration / compatibility implemented |
| Independent review reproduces sparse world arrays scoring an omitted world | JavaScript `.map`/`.reduce` skip holes. `red-sparse-worlds.tap` captures all-hole and mixed-pool failures before the two traversals change to `Array.from`; missing entries then reach existing shape validation. `green-sparse-worlds.tap` passes40/40. | Related defect resolved |

Existing reporters, callers, source policy guard, prefix sessions and authority tests were inspected before changes. Regression inputs remain at the public API. No prompts, planner/worker/verifier SDK settings, live loops, champion gates, private feedback, shared memory or deployment rules are changed.

## Measurements and limits

The actual offline command produced [pool-comparison-final.json](pool-comparison-final.json): unchanged legacy scores0/2 worlds at34 recorded SDK attempts versus1/2 at50; conclusion `QUALITY_EFFORT_TRADEOFF`. Each source contains12 historical non-root nodes. The paper objective remains `UNAVAILABLE` and both policies unevaluated, with missinglambda, task-defined node score, five-preference sweep and decision batches. Source hashes are linked in the report. No live timing, budget-sweep trajectory or parallelism was inferred from branch depth or serial replay traversal.

This stage uses no hosted provider call; new model/tool/check calls from the equation comparison are0. Regression tests use offline SDK fixtures, the installed Pi SDK where relevant and local Docker executable checks. No new live token or billing measurement exists. Existing cost metadata, including user-confirmed$0 NIM billing when present, remains unchanged.

Known limitation: the existing continuation histories do not contain the measurements required to score actual policies with Equation1. Expected behavior: missing terms yield null, an unsupported world is not dropped, and an equation calculation grants no verified solution authority. Fresh resource-matched worker-repair benefit, general reliability and automatic policy adoption remain unverified; the fresh comparison is the dependent next stage.

## Review and preservation

Standards and Spec reviews use the same before/after snapshots and materialized diffs, including the new test file. Both independently identified the sparse-pool defect despite the initial36 passing tests; both otherwise found the formula, units, missingness, local scope and authority boundaries sound.

### Standards

Re-review clears the original finding: missing slots now reach shape validation, original reproductions reject, a dense control still scores correctly and40/40 equation tests pass. Zero unresolved findings; no unrelated edits or architectural smell requiring changes. Review judgment is separate from the final regression gate.

### Spec

Re-review clears the original finding and confirms E1–E4 code matches the frozen contract. It independently reran40/40 tests and1,000 deterministic inputs against a separate discrete quality-curve integral oracle. The exact oracle is retained in [independent-oracle.mjs](independent-oracle.mjs) and rerun successfully by the parent in [independent-oracle.log](independent-oracle.log). Zero unresolved findings. The final broad validation below supplies the remaining E5 gate.

Summary: Standards0 and Spec0 unresolved findings. Fresh benefit is not established by either review.

The first broad batch is preserved in `regressions-before-shape-fix`: all940 existing checks passed, while the added sparse-array regression correctly failed two child cases and its parent (977/980 overall). Runtime edits were held until that batch ended to avoid source-hash races. The minimal fix follows the captured RED. Final broad regressions run against the frozen source and are not conflated with that earlier negative result.

The [preservation audit](preservation.json) confirms that only the authorized runtime scorer, diagnostic and compatible-source pin differ: removing those exact slices reconstructs the original0c bytes. All173 original support files and31,452 prior report files remain unchanged. `.git` is an empty read-only directory, so explicit before snapshots and hashes supply the review basis; no Git checkpoint is claimed.

## Final validation

| Gate | Actual result |
| --- | --- |
| New equation regression suite |40/40, including original sparse-array/finite-mean failures, independent hand oracles, invalid/missing inputs, source compatibility and prefix privacy |
| Relevant existing regressions |940/940 across32 unchanged test files; lineage, history, policy, memory, SDK, usage, selection and lifecycle contracts |
| Frozen broad batch |[980/980 across33 files](regressions-final/summary.json), zero failures/skips/cancellations; every TAP and its hash retained |
| Independent alternate arithmetic oracle |1,000/1,000 finite grid-integral cases, plus original sparse-pool rejection controls |
| Actual existing offline command |Exit0; original scores/conclusion preserved; paper score null with source counts and missing terms;0new model/tool/check calls |
| Syntax check |`node --check pi_swarm.mjs`, exit0 |
| Standards / Spec |Both PASS after exact root-cause correction;0unresolved findings |
| Change preservation |Only three authorized runtime slices;173original support files and31,452prior report files unchanged |

The cheapest useful next step is a fresh, predeclared comparison that collects task-defined node quality, five budget-preference trajectories and witnessed completed batches, with an explicitlambda and matched discovery/evaluation resources. This completed equation-only stage neither runs that trial nor establishes its benefit.

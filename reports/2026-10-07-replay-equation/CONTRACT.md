# Dream-RSI v2 Equation 1 first

User requests the paper equation first, before the fresh policy comparison. This stage implements the exact arithmetic and an honest equation diagnostic in the existing continuation report. It does not infer a five-preference trajectory or parallel batches from asynchronous branch depth. One runtime, existing live defaults, exact PASS+ACCEPT authority and private histories remain unchanged.

## Paper ledger and mapping

Official source: https://arxiv.org/html/2609.14858v2#S3, PDF page5 Equation1 and page6 cross-world averaging. Preserved43-page PDF SHA2569d632678c6c71da926ce2276e3c9d31697a5397d368bbdc4f221bd966d2e3476; previously read sequentially/visually across the team, relevant equation page visually rechecked now. Appendix D.2 operationalizes batches; legal batch size is at mostW, so its ceil(batch/W) is1 per nonempty batch.

\[
V_i^m=\frac1{B_i}\sum_j(\bar a_{i,j}^m-\bar a_{i,j-1}^m)(B_i-\bar n_{i,j}^m)
-\lambda\frac1{|\mathcal R|}\sum_{\rho:n_{i,\rho}^m>0}\frac{k_{i,\rho}^{m,*}}{n_{i,\rho}^m},
\quad \mathcal R=\{0,.25,.5,.75,1\}.
\]

`B` counts all evaluated non-root discovery nodes; `S>0` is the full world's best recorded node score. `n` counts revealed nodes, `s` the best revealed node score, `a=clip(s/S,0,1)`, `k` completed nonempty decision batches. Distinct nondominated `(n,a)` points are ordered by increasingn, with previousa initially0. Zero-call entries contribute0 to the penalty while its denominator stays5. Final policy score is the mean of world scores on the unchanged common pool. No numericlambda is given in the paper; callers must supply it explicitly. SDK attempts, tokens and billing remain separate overhead.

Current continuation replay supplies source node counts, final-only eligible-head quality and inclusive SDK attempts. It has no rho sweep or witnessed counterfactual batch schedule. Final-head quality is not the paper's generic best-revealed quality. Therefore existing reports must expose a null paper score with named missing terms. An all-failure binary world hasS0 outside the paper domain; never substituteS1 or omit it from the pool. Full-world reference information belongs to the evaluator, not observe()/step policy views.

## Frozen public interface and acceptance

Add synchronous pure `scoreDreamRsiObjective({schemaVersion:1,lambda,worlds:[{id,referenceDiscoveryNodes,referenceBestScore,budgetSweep}]})`. Each supplied sweep entry has only `{rho,discoveryNodes,bestRevealedScore,completedBatches}`. Null explicitly means unavailable. A partial/missing sweep yields diagnostics, not a scalar. Duplicates/foreign fields, invalid finite/integer/range values, inconsistent zero-call rows and impossible batch counts reject. Output is copied/frozen and declares arithmetic-only caller-supplied inputs: it never certifies their measurement or grants solution authority.

| ID | Observable criterion |
| --- | --- |
| E1 | Exact clipped quality, distinct nondominated frontier, normalized hypervolume, five-entry penalty and cross-world mean. Dominated points remain in penalty; equal frontier points appear once; negative scores are permitted when penalties dominate. |
| E2 | Missing lambda/metrics/preferences/batches andB0/S0 yield null scores with reasons; no partial-pool ranking. Preserve available component measurements. Zero-call entries must have zero quality/rounds and use denominator5. No implicit paperlambda. |
| E3 | Existing --compare-continuations appends separate paperObjective diagnostics with source node counts, missing quality/sweep/batch/lambda terms and historical-only boundaries. Legacy policies/scores/conclusions unchanged. No added CLI flag. No full-world metric appears in prefix observe()/step. |
| E4 | Preserve7c and pre-equation0c source compatibility with pinned bytes and unchanged core semantics. Existing public/authority replay, historical/world, usage/lifecycle/selection regressions pass. Old reports/support files unchanged. |
| E5 | Independent paper arithmetic and implementation review; durable RED/GREEN tests; actual existing offline command output; updated plan/README/report reflect measured scope. Fresh real task comparison is the next dependent stage, not claimed as run by this equation-only gate. |

## Independent numerical oracles before tests/code/provider calls

Paper auditor derives B10,S100, `(n,s,k)` = `(0,0,0),(2,40,1),(4,70,2),(6,60,2),(8,100,2)` across R. Frontier `(0,0),(2,.4),(4,.7),(8,1)`; `(6,.6)` is dominated but remains in the penalty. Hypervolume.56, penalty19/60. Test-onlylambda.1 gives317/600=.528333333333. Using four positive entries as denominator would be wrong.

Independent data auditor derives B4,S10: score2 reached atn1 then score6 atn3 gives hypervolume.25. An improvement only atn=B contributes zero area. All-zero-call sweeps give hypervolume0/penalty0 whenB/S valid. A second world with value0 averages317/1200 with the first test world. Losing an unavailable world must null the aggregate.

## Plan

Current baseline0c is frozen before edits/tests. Public arithmetic RED -> minimal exact scorer GREEN -> missing/dominance/input cases -> existing-report diagnostic RED/GREEN -> compatibility/regressions -> independent review -> preservation and honest report. Root owns runtime/docs/tests. Review agents read independently. No new infrastructure/dependency, deployment or hosted provider call is required to establish this arithmetic stage.

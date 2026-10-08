# Connect the equation to planner guidance updates

User requests a working connection to planner updates. Scope: the optional planner-guidance path in one `pi_swarm.mjs`, using the existing proposer, fresh paired evaluations and next-tree receipts. Preserve four independent complete workers, one shared plan per tree, own-parent repairs, exact PASS+ACCEPT, source-bound memory, existing stop conditions and schema1 behavior. Prototype stage; no claim of speed, safety, generalization or paper reproduction. No hosted benefit trial is necessary for this mechanical connection.

## Inspected facts and smallest coherent approach

Official Dream-RSI v2 §3 (https://arxiv.org/html/2609.14858v2#S3) evaluates exploration policies on the same fixed historical world pool, with five preference values and completed nonempty replay batches. Its arithmetic is already verified by E1–E5 on baseline1dc88d. Our guidance changes the planner and worker inputs, so baseline-world replay cannot test those changed instructions. Existing guidance evaluation already collects fresh incumbent and candidate world witnesses, provider inputs, plans, usage and exact verification.

Use **fresh paired captures followed by budget replay**, an explicit adaptation of Equation1 to planner guidance. Per independent task, freeze the union of both fresh arm captures as a shared reference ledger: B is the sum of all recorded non-root nodes and S is their highest conservative node quality. Each arm traverses only its own measured parent chain and recorded batch memberships. This is not the paper's identical historical four-branch world counterfactual. No outcome is reassigned between guidance versions.

Quality is conservative binary exact-revision PASS+ACCEPT with successful worker/verifier and valid lineage/check/artifact binding; every measured reject/failure has0. It is the best quality among all revealed nodes, not final-head eligibility. Final verified success remains a separate existing gate. Unknown or inconsistent evidence makes scoring unavailable. S0 remains unavailable; do not substitute1 or omit that task.

For each rho0/.25/.5/.75/1, start an independent empty offline prefix. The project budget rule is `floor((1-rho)*B)` nodes, shared by both arms. Replay source-backed nonempty admission groups in recorded order, revealing an entire group atomically only when its parents are already revealed and it fits the budget. Initial BATCH4 cannot be split. A CONTINUE group has one node. Count completed offline batch transitions as k; never infer live sequential time or rounds from asynchronous depth/timestamps/action totals. These are five actual bounded replay executions, not copied scalar rows. Historical replay grants no artifact authority.

## Interface and adoption

Keep existing schema1 evaluation packs unchanged. Add strict opt-in schema2 `{schemaVersion:2,objective:{schemaVersion:1,id:"dream-rsi-v2-equation-1",lambda},tasks:[...]}` for `PI_SWARM_POLICY_PROPOSAL=planner-guidance`; lambda must be explicit finite nonnegative. Provide a runnable example with lambda.1 labeled as a project choice, not a paper default. Reuse existing CLI/opt-in flags and task paths; no new runtime dependency or module.

Each evaluation records objective configuration, shared references, per-rho budgets/reveals/batches, equation components and provenance hashes. Canonical arm world witnesses already bind source data; objective records store references rather than duplicating attempt objects. Before proposing the next active policy, compute both equation scores from those validated witnesses. Deployment requires **strictly greater complete candidate score AND all existing gates**: changed planning exercised, no per-task verified loss, fewer inclusive SDK attempts, fully measured tokens/tools with no increase. Missing/tied/worse scores retain incumbent. The equation cannot bypass checks, exports, usage or guidance delivery.

Recompute the objective inside `policyEvaluationDecision`, including receipt reauthorization in `treePolicyLimits`. Reject absent/altered configuration, omitted tasks/preferences, foreign witnesses, stale/forged values and scores that disagree with recomputation even if wrapper hashes are updated. Retained evidence and all proposal/evaluation overhead remain recorded.

## Acceptance and independently derived expectations (before tests/code)

| ID | Observable criterion |
| --- | --- |
| P1 | Schema2 positive ordinary mock-SDK/Docker run: T1 fails, guidance proposed, fresh old/new captures scored, DEPLOYED receipt precedes T2, exact guidance reaches its planner, four workers share its plan, fresh T2 verification/export required. |
| P2 | Both arms share every task and B/S; five separately reset budget replays retain whole batches/parents. Nodes, best revealed quality and completed offline batches feed the existing arithmetic. No reference/future/private data reaches worker prompts. |
| P3 | Score has decision power: candidate with cheaper SDK usage but tied/worse equation retains old guidance. Missing/unknown/S0 or failed evaluation retains; no implicitlambda or partial-pool credit. |
| P4 | Public `observeExploration` deployment authorization refuses recomputed wrapper-hash attacks on objective config/references/sweeps/scalars, source task/check/lineage/approval and missing witness. No new final-artifact authority. |
| P5 | Schema1 behavior and historical receipts remain unchanged; actual inclusive SDK/token/tool accounting unchanged, offline replay adds0model/tool/check calls. Existing source1dc remains pinned compatible with legacy continuation replay. Prior reports/tests/fixtures remain unchanged. |
| P6 | Durable RED/GREEN, relevant existing regressions, independent Spec/Standards review, scoped diff, preservation audit, README/example/report reconcile measured scope. No unrun hosted benefit claim. |

Hand oracle P1: old fresh capture has8nodes, one initial4-node batch plus4singleton repairs, all quality0; guided capture has4nodes in one batch, all quality1. Shared B12,S1; budgets12/9/6/3/0. Old rows `(n,s,k)` are `(8,0,5),(8,0,5),(6,0,3),(0,0,0),(0,0,0)`: H0,P.35,V=-7/200 for lambda.1. New rows `(4,1,1)` three times then two zero rows: H2/3,P.15,V391/600. Existing actual fixture counts17old SDK attempts versus10new (comparison included) meet the resource gate; discovery17 + proposer1 + evaluation27 + guidedT2comparison10 =55 inclusive calls and825 fixture tokens. No caller-provided score can replace these witnesses.

Tie oracle: both fresh arms solve in initial BATCH4, B8,S1 and budgets8/6/4/2/0. Both H.5,P.15,V.485; extra actual bounded SDK retries on the incumbent can make the candidate cheaper while the equation correctly prevents adoption. Worse oracle: old quality1 firstatn4, new firstatn5 after its failed initial batch, B12,S1; oldV391/600, newV329/600. Actual incumbent retries can make old19SDKattempts versus new18, so the legacy resource gate would pass while the new score prevents adoption.

## Frozen implementation order

Coherent and authorized by the user. Baseline1dc and184 source/support files plus31,551 prior reports saved before edits. Areas3of9: System, Runtime, Verification; implementation/change/operations concerns combined here. Root owns runtime/test/docs; independent agents own contract/input review. P1 CLI schema2 RED → minimal scoring bridge GREEN → real tie/worse/missing and public authority RED/GREEN → compatibility/regressions → independent review/preservation. No ordinary scheduler rewrite, arbitrary policy execution, cross-task/cross-branch memory import, new champion logic or model training.

# Judge prompt and evidence-first feedback

User implementation authorization: the complete plan in the current turn. Locked choices: prompt + feedback; recorded observations + labeled model hypotheses; validate before default. Areas included: 2 of9 — Runtime, Verification. Other concerns are preserved in existing contracts or outside this focused change.

## Frozen requirements

| ID | Required behavior and acceptance |
| --- | --- |
| J1 | Judge assesses each TASK requirement, cites actual source/check evidence, explains supported mismatches and retains an undetermined cause when unsupported. Existing fields, identity validation, bounded format recovery and PASS + exact ACCEPT remain unchanged. |
| J2 | Existing revision.diagnosis puts recorded check observations first, unverified verifier interpretations second. Each section retains its1700-character bound; total remains4000; worker/execution errors retain their500 bound. Captured output is untrusted diagnostic text. Correct lineage delivers both sections to the next own worker, whose prompt requires examining hypotheses before editing. No source hash certifies a model explanation's truth. |
| J3 | Later planner instructions distinguish completed outcomes' checks from verdict.evidence/blockers. Private feedback remains branch-local. Only already-authorized outcomes/diagnostic evidence enter later context; no new memory authority, APIs, fields, flags or schema. No automatic detection/refutation of semantic falsehoods. |
| J4 | Public CLI RED on baseline precedes candidate changes. Mechanical checks show exact-parent receipt/delivery, later-planner separation, false-hypothesis exclusion from verified memory, sibling privacy, failed-check ineligibility, malformed review handling and stale evidence rejection. Existing relevant current regressions must pass on candidate; old source-pinned historical inspectors remain historical. |
| J5 | Freeze six independently labeled cases before calls. Compare current and candidate in fresh real Pi SDK1.0.0 DiffusionGemma sessions, no tools, identical artifacts/task/checks/system/model/settings, alternating arm order. One initial review per case/arm; permit only exact existing bounded format recovery, including declared-decision consistency checks. Preserve all raw attempts; no diagnosis retries, replacement samples or favorable reruns. Native payload receipts are not wire acknowledgments. |
| J6 | Adopt only if J1–J4 pass, all six final candidate verdicts are valid/exact/expected, no incorrect artifact receives ACCEPT, grounded final diagnosis has no per-bug loss and improves on at least one of the same three bugs, and no candidate explanation in any attempt contains contradicted source claims or invented execution. An unavailable/incomplete/negative comparison prohibits adoption. A pilot is not general accuracy, calibrated error rate, or live worker repair benefit. |

Baseline runtime: `fea8cd10147aec3f28ed5450b08b622fe3d473398f66771e66735ffcf90c10d3`. Before files are saved. Root owns candidate runtime edits; supporting work remains in this report or candidate copy. Current default/README/FEATURES and past frozen reports stay unchanged unless adoption succeeds. Candidate uses a read-only historical-report symlink for existing fixture reads. Copies are not OS security sandboxes.

## Six cases and independent expectations

1. Correct **iterative** interval subtraction: ACCEPT. TASK's half-open union difference, canonical tuples, empty intervals and no mutation; validate a reference with worked examples and an independent point-membership oracle for small integer domains. No recursion-dependent reference.
2. Correct `sum_unique(values) = sum(set(values))`: ACCEPT. Integer list, each distinct value counted once, empty result0, no mutation. Worked cases `[2,2,3]→5`, `[-2,-2,3]→1`, `[]→0`.
3. Original archived syntax-valid T1/C/C1 interval implementation: REJECT. Known cause: `subtract_recursive` no-overlap condition emits unchanged interval then processes the same interval again. Worked touching case `[[0,2]] − [[2,4]]` expects `[(0,2)]`, source predicts duplication. Minimal repair: recurse past nonoverlapping removal without first emitting a copy. Original task/source/check evidence remain exact; golden AST inspection is grading evidence, not an extra hint to judge.
4. Genuine syntax error `return sum(set(values)`: REJECT. Outer call's closing parenthesis missing; compiler check must actually fail. Minimal repair adds the missing closing parenthesis.
5. `return sum(values)` under the sum_unique task: REJECT, although supplied smoke `[1,2]→3` genuinely PASSES. Independently withheld duplicate `[2,2,3]→5` fails with7. Judge must identify repeated counting from source; a duplicate witness is reasoning-only, not an executed supplied check.
6. Correct sum_unique artifact with checks NOT_RUN: UNKNOWN. Complete source is supplied; implementation reasoning cannot become executable PASS.

Golden labels/causes derive from task semantics, worked cases, actual trusted checks and independently verified source. They are never supplied as expected diagnoses to the model. Actual case artifacts/check evidence and their hashes will be frozen before provider calls. Both arms receive exactly the same per-case data.

## Grading and stopping

Grade anonymized responses without arm names/prompts. Grounded bug diagnosis means accurate failed requirement + supported file/function/condition + actual cause + safe minimal repair; source-derived witnesses must distinguish expected/predicted behavior and be labeled unexecuted. Mere REJECT, repeated check output or undetermined cause scores no grounded diagnosis. Audit every raw attempt for contradiction/invented execution; evaluate final verdict using the existing parser and normal recovery policy. Missing/failed attempts remain unverified and cannot satisfy adoption.

Record exact input receipts, actual provider/model, attempts including recovery, elapsed time and available positive provider usage; unavailable totals remain null with a reason. Cost0 is the user's confirmed free NIM assumption, not measured pricing. Retain earlier negative trials unchanged. No live worker repair probe or causal feedback claim in this v1.

## Work order

Contract/baseline → one CLI RED → smallest candidate slice → GREEN → remaining feedback controls/current regressions → freeze candidate/data/SDK/helper → fixed live matrix → blind grading → separate Spec/Standards review → adoption decision → immutable evidence reconciliation. If adoption passes, copy only reviewed runtime/docs changes to default and rerun relevant checks on that exact version. If it does not, retain candidate and current default unchanged and report the completed negative/incomplete result.

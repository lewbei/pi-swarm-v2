# D2: controlled exploration-action interface

User `next` advances D2 from the saved D1–D5 dependency plan. **D2 only** is authorized, together with the standing acceptance/regression checks. Baseline source `047673a0ddffc5bd6d09600b93073267ebb72bdc35dd94f82e23e521bece18c0`, before snapshots and hashes precede tests/code. No hosted model benchmark is included.

## Intent, basis and scope

Make the execution steps of the existing fixed exploration policy explicit, validated and recorded, so a later historical executor can share the same legality checks. A pure action gate cannot establish scientific replay fidelity or improvement. Keep the single runtime, four concurrent fixed branches, independent own-parent revisions, existing prompts/tools/checks/memory, terminal decisions, all-terminal selection and stop-on-champion. D3 replay, adaptive scheduling/early voluntary stops, editable policy, scoring, cross-run memory and provider-message capture are outside this step.

Inspected references: original `coordinator/branch-runner.ts` exact-head expansion seam and deterministic lifecycle; `tree-runner.ts` terminal selection; `planner/policy.ts` frozen authority; `replayability.ts` slot/task/context matching. The original has no Dream-RSI continuation/batch executor to extract. D1 worlds and SDK prompt receipts are present in the actual current CLI; they do not contain action history.

## Public seams and action contract

- `observeExploration(report, tree)` returns a copied, frozen, versioned controller observation and its canonical SHA-256. Expose fixed task/tree/policy/check/baseline/assignment bindings, completed heads, in-flight reservations and relevant limits/lifecycle signals. Ongoing revision outputs and private prose are not exposed. This is controller state, not provider delivery evidence.
- `validateExplorationAction(observation, request)` is a pure strict gate shared by live dispatch and future replay. It returns a copied frozen legal request; no model/tool/file calls or state mutation. Missing/extra authority fields and unsupported versions reject.
- `dispatchExplorationAction(report, tree, request, log)` obtains a fresh controller observation, uses that same gate, synchronously reserves continuation targets before any await, appends a source-bound receipt and persists its event. It neither runs a model nor selects/authorizes a candidate. Runtime execution consumes each reserved target once immediately before the existing revision runner. Failed persistence cannot return success.

Every request carries `schemaVersion: 1`, `runId`, `treeId`, `taskSha256`, `policySha256`, and `observationSha256`.

| Type | Additional fields | Meaning |
| --- | --- | --- |
| `CONTINUE` | `targets`: exactly one `{branchId,parentRevisionUid,parentArtifactSha256,nextRevisionIndex,assignmentSha256}` | Request the next revision from its exact completed own head. |
| `BATCH` | `targets`: ordered nonempty list of at most four of those targets, unique branches | Atomically admit legal expansions without synchronizing their later completion. Default runtime uses one A0/B0/C0/D0 batch. |
| `STOP`, branch scope | `scope: "branch"`, `target: {branchId,headRevisionUid,headArtifactSha256}`, `reason` | Seal an ending already determined by the controller. Cannot introduce a status/verdict/champion or stop a healthy active branch early. Partial failed heads may have a null artifact hash. |
| `STOP`, run scope | `scope: "run"`, `reason` | Apply the existing stop condition only after all branches finish and the completed world is recorded. No early run stop. |

Continue requires an idle ACTIVE branch, immutable assignment, completed seed/revision, checks supplied after the first revision, healthy execution/review, no already-solved revision, no reached expansion/stagnation limit, and exact current head/index/hash. A batch with any invalid member has no effect. Branch stop binds the exact observed terminal head/reason and is accepted once; run stop binds the actual recorded-world state and existing stopping rule. Normal outcome classification and final artifact/check revalidation remain controller-owned.

Tree receipts include the request, observed prefix, input hashes, ordering/identity and admission stage. Revision records link to their admitting action. Admission is not successful execution or solution verification. Run-stop receipts are recorded separately under the coordinator after world publication; they do not rewrite an immutable world. Existing schema-2 reports/world-schema-1 audits stay readable. New action schema is additive. D1 history without actions remains unsupported for action replay; do not invent old requests.

## Acceptance gates

| ID | Observable acceptance | Independent expected result |
| --- | --- | --- |
| X1 | Actual mixed CLI routes all six expansions through one initial batch plus B2/C2 continuations, records four branch stops and one run stop; each revision links to its exact admitting target. Current baseline lacks these receipts (RED). | Existing fixture: A1 SOLVED, B2 SOLVED, C2 STAGNATED, D1 FAILED; planner-order A1 champion after all finish. |
| X2 | Strict pure gate handles continuation/batch/stop consistently, returns immutable snapshots and rejects unsupported/malformed/foreign/stale/wrong-parent/assignment/index/hash/authority requests. | Literal worked seed/completed-head observations and actual recorded prefixes, without production-derived expected actions. |
| X3 | Live dispatch reserves synchronously; concurrent duplicate-head requests have one admission, invalid batches reserve nothing, persistence failure returns no success, busy/partial/terminal/stagnant/limited branches cannot expand. | Public dispatch controls using no-op or deliberately failing persistence and actual CLI prefixes; unchanged input bytes/state for rejected actions. |
| X4 | Limits still apply after the current revision, real repairs beyond three revisions remain configurable, mixed branches remain independent, safe worker/reviewer failures and absent checks retain existing distinctions. Branch/run STOP cannot supply solution authority or force early finalization. | Existing coordinator cases plus action-linked limit/review-only/replan/failure fixtures. |
| X5 | Receipts/events/worlds bind the observed prefix and fixed policy/source context with redaction before hashing; no future revision/prose appears in an earlier observation. Unknown usage and NIM billing assumption stay honest. | Independently recomputed hashes, source report comparison, event order and copied mutation/secret controls. |
| X6 | SDK request count/content/tools, memory scope, final eligibility, scoreboard and world integrity retain their contracts. Historical records remain honest about absent action support. | D1 acceptance, relevant existing regressions, installed-SDK offline checks and baseline/final actual request parity. |

## Work order

1. Persist baseline snapshots and mixed CLI, demonstrate X1 RED before runtime edits.
2. Add the smallest action/observation/dispatch slice; observe GREEN before further controls.
3. Exercise rejection/reservation/persistence/stop boundaries one slice at a time; preserve existing passing criteria.
4. Run relevant regressions, inspect scoped diff, independent Spec/Standards reviews, reconcile X1–X6 and classify anomalies separately.

Stage: **coherent, frozen implementation basis**. No material scheduling decision is changed. Areas included: **3 of 9 — Code, Runtime, Verification**; intent/System/Change are combined here, Product/Delivery/Operations expansion is out of scope. This table/contract suffices; extra diagrams/tickets would add no decision.

# One shared plan, four independent attempts

Requirement changed by the user's explicit choice: **One shared plan for all four workers**. This overrides the original planner's distinct-strategy policy. It is not evidence that the prior original/current implementations already used an identical plan.

Intent: the planner supplies one solution approach for the complete task; all four workers follow that same plan independently, with their own files, verifiers and repairs. No speed, reliability or safety improvement is assumed. Sharing a model and plan may correlate errors.

Save the existing source/docs/tests before edits. Do not modify historical reports, their frozen runtime copies or the original folder. The previous failed judge/worker prompt candidate remains unadopted; this change concerns planning only.

## Smallest change

- Planner response: `{ "summary": "...", "assignment": { "strategy": "...", "instruction": "...", "focus": ["..."] } }`.
- Strictly validate that single shared assignment, including nonempty string strategy/instruction and a string-array focus. The controller assigns branch identities and creates the existing four report assignments with equal plan content.
- Both original and format-recovery planner prompts request this one-plan contract. The worker shared-plan payload excludes its branch identity, so plan bytes are the same across siblings; their separate identity headers and private diagnosis remain separate.
- Preserve the CLI/configuration, report/world schemas, four independent loops, own-parent files/memory, checks, fresh exact-revision verification, all-terminal selection, replan limits and bounded recovery. No new flags or dependencies. Historical worlds retain their recorded planning behavior.

## Acceptance expected before implementation

S1. One planner result supplies the same full task and byte-identical shared-plan section to A/B/C/D, with controller-owned distinct branch IDs and separate workspaces. Mixed lifecycle still yields A solved once, B repair, C stagnation and D failure; B's next revision retains the shared plan and only its own parent diagnosis. All terminal before selection.

S2. Initial and format-recovery prompts declare identical single-assignment field types. Malformed plan recovery remains bounded. Missing instruction, scalar focus, missing shared assignment or old four-strategy output cannot launch workers or choose a fallback plan.

S3. Each later tree may produce a new shared plan; all four workers within that tree receive it. They start from the unchanged original baseline; prior branch histories remain private and the later planner receives only authorized completed evidence.

S4. Relevant existing coordination, lineage, evidence, memory, world/replay and planner-guidance regressions remain valid. Update fixtures that intentionally model planner output to the new internal response format; disclose changed premises, preserve failure injection and remove no safety assertions. Report mechanical coverage separately from live-model evidence.

First run the shared-plan acceptance against the saved old runtime and preserve its failure. Then implement the smallest production change, rerun new and relevant existing checks, inspect actual prompt/assignment receipts and review the diff. If a test reveals a violated contract, diagnose it before changing either runtime or expectations.

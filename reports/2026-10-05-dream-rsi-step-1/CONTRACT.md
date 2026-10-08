# Dream-RSI step 1: frozen policy identity and completed-tree worlds

Authorization: user `yeah sure go` advances the explicitly recommended **D1 only** in `plan.md`. Preserve the earlier implementation plan's passing acceptance/regression requirement. No new hosted model benchmark is included. Baseline is `before/` and `baseline.json`; this is a non-Git workspace.

## Intent and scope

Give each completed tree a separate, source-bound immutable JSON record and identify the fixed exploration rules that actually ran. Keep the single runtime, Pi SDK/DiffusionGemma configuration, ordinary prompt bytes, tools, four independent branches, limits, checks, verifier authority, memory, scoreboard, selection and stopping behavior. This prepares evidence for future replay; it does not implement replay or change a policy.

## Public interfaces

- Ordinary CLI writes `OUTPUT/trees/Tn/world.json` after finalization and memory promotion, before another tree starts or a champion is exported. `run.json` remains schema 2 and gains additive policy/world metadata; events record the world receipt.
- `writeTreeWorldOnce(file, world)` is the runtime's create-once publisher, tested through its public export. Atomic publication must expose either no file or the complete JSON and must refuse an existing destination.
- `readTreeWorld(file, receipt)` verifies exact file bytes and the world/policy content hashes against the supplied controller receipt. Reading is an integrity check, not new solution authorization.

## Acceptance criteria

| ID | Required observable behavior | Independent check |
|---|---|---|
| W1 | A finalized mixed-lifecycle tree writes one world and matching run/event receipt. World captures the fixed policy, task/baseline/check hashes, branch lineage, final evidence/selection, scoped memory receipts and tree-local measured usage. Active or failed planning/shared-integrity trees publish no world. | Actual CLI with existing deterministic SDK/check fixtures; compare source report and event order. First CLI world-presence assertion must fail on baseline. |
| W2 | Policy schema/version/hash is fixed within a tree and identical between trees with unchanged rules. Definition binds four branches/concurrency, configured limits and current selection/stopping rules. Runtime source hash is recorded separately. | Two-tree CLI fixture and independent canonical JSON/SHA-256 recomputation; no new policy-editing configuration. |
| W3 | Every SDK attempt records the exact `session.prompt` input hash/UTF-8 byte count, allowed tools, working directory and configured model/thinking context. Retries record their actual changed input. Hash receipts explicitly cover the session prompt, not complete provider messages or model delivery. | Compare receipts to actual prompts captured by the existing SDK mock. Keep prompt/tools/session counts consistent with baseline. No raw full prompt is added solely for this feature. |
| W4 | Published worlds are create-once snapshots with no shared mutable references. A second write, changed bytes, wrong receipt/identity/policy, missing file or failed publication cannot succeed. Persistence failure stops further trees/export with an explicit failure. | Public publisher/reader tests and actual CLI collision fixture; exact saved bytes remain unchanged. |
| W5 | Missing checks and failed/partial revisions remain distinguishable. Unknown measurements stay null with a reason; user-confirmed NIM billing assumption remains distinct from measurements. Existing secret redaction applies before world content hashing. | Review-only and partial-failure CLI fixtures; existing telemetry/redaction regressions and explicit redaction/hash control. |
| W6 | Normal execution contracts and prior report consumers remain compatible. World persistence does not introduce model calls, change prompt bytes or tools, authorize rejected evidence or replan after a champion. | Relevant existing coordinator, memory, scoreboard and SDK protocol suites; baseline/final mock-request comparison. |

World schema: versioned wrapper containing a canonical JSON payload and its SHA-256; receipt binds exact file bytes, payload hash, run/tree/task/policy identities and the output path. The payload uses controller-produced completed tree evidence, immutable policy snapshot, runtime hash, task/check/baseline bindings, tree-local memory and usage. Artifact paths remain references: the world checksum does not make workspace copies an OS sandbox or certify later file changes. Historical reports without prompt receipts remain unsupported for exact replay context.

## Work order and gates

1. Save baseline source plus a reproducible existing-suite/mixed CLI run.
2. W1 RED through actual CLI, then the smallest world/policy implementation.
3. Add each source/input/integrity/failure control as a separate RED/GREEN slice; use existing failures when behavior is already covered.
4. Run relevant existing checks, inspect final diff and do separate Spec/Standards reviews against the snapshots.
5. Reconcile W1-W6 and report observed counts and unrun boundaries. No D2-D5 work.

Implementation basis: **coherent and frozen**. Authorized scope is D1 and its acceptance checks. Adaptive scheduling, policy editing, replay simulation, scoring, cross-run memory, UI and extra runtime files are outside this step.

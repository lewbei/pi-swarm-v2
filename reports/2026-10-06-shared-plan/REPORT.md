# One shared plan for four workers

## Implemented

The planner now returns one solution plan for the complete task. The controller copies its strategy, instruction and focus to A/B/C/D. Initial and continuing workers receive byte-identical shared-plan sections, with separate identity headers, workspaces, verifiers and private repair history. A later tree can create a fresh shared plan.

This is the user's selected change from the original folder's distinct-strategy policy. It does not establish a speed or reliability benefit. The previous judge/worker prompt candidates remain unadopted.

The runtime remains `pi_swarm.mjs`. CLI, configuration, report schema, branch lifecycle, checks, evidence authority, memory boundaries, bounded recovery and all-terminal selection are preserved. A champion still requires fresh checks PASS and ACCEPT for its exact revision. Old four-strategy planner responses fail closed after the existing bounded format repair.

## Verification

| Evidence | Result |
|---|---|
| Saved old runtime with the new acceptance cases (`red-acceptance.tap`) | 0/3 pass: singleton output is rejected; old four-strategy output is accepted. Valid pre-change failure. |
| Changed runtime, scripted SDK and real Docker (`green.tap`) | 3/3 pass. |
| Full existing/new regression suite (`regressions.tap`) | 846/852 pass; six historical applicability failures below. |
| Same historical tests against saved pre-change runtime (`baseline-historical-confirmed.tap`) | 27/33 pass; the same six failures. |
| `node --check pi_swarm.mjs` | PASS. |
| Independent source and prompt-receipt reviews | PASS for the shared-plan contract. |

The mixed tree finishes with A SOLVED after one revision, B SOLVED after its own repair, C STAGNATED and D FAILED. A is selected only after all four terminate. Six worker prompt receipts include the same full task and shared plan. The two-tree case has 13 worker receipts, fresh tree-two focus, unchanged baseline seeds and no automatic sibling private-history delivery.

Shared-plan section SHA-256: tree one `9f39b350eafb5540c07415be7d87863de95a0f794350d682cdcbc2a8a57ce78a`; tree two `6bcff6fe3fddb1d820b3b3cbe38fa1d7cfbaad0c98e1885ef8bd2aac1ec534ab`. The report assignments retain distinct controller-owned branch numbers; those numbers are excluded from the common worker plan payload.

### Classified observations

- **Pre-existing/unrelated defect in historical test applicability:** six assertions require today's mutable root runtime to match a frozen historical runtime. They fail for the saved pre-change script too. They are the ordinary-tag positive and changed-query cases, both retry evidence cases, the whitespace champion case and the native-repair positive inspector. No guards or historical evidence were weakened. `history-witness.json` records the hashes and `baseline-historical-confirmed.tap` reproduces the six failures.
- **Expected behavior:** the legacy four-strategy output test stops planning without launching workers; mixed C stagnation and D worker failure are intentional injections.
- **Safely handled external failure / verification setup:** the first Docker-denied invocation (`red.tap`) is not the valid RED demonstration. Early restricted baseline probes also returned empty child-process stdout and consequently failed the scoreboard check. The same read-only child command produced the scoreboard with escalated subprocess access; the confirmed baseline run reached the historical hash assertions. No code was patched for these setup observations.
- **Unverified observation:** live DiffusionGemma adherence to the new shared-plan prompt. This change used scripted SDK responses, offline SDK regressions and real executable Docker checks. It adds no new hosted-provider result or demonstrated worker repair benefit.

No blocking or related runtime defect was found for this change's acceptance criteria. The complete suite is not green because of the six reproduced historical applicability failures.

## Scope and preservation

Production changes are limited to planner response validation, planner/format-repair prompts and the worker shared-plan section. Test fixtures now emit the singleton planner contract; existing failure injections and safety assertions remain. The coordinator schema test follows the new planner response shape. `implementation.diff` and `changes.json` show the reviewed changes.

Before source: `fea8cd10147aec3f28ed5450b08b622fe3d473398f66771e66735ffcf90c10d3`.

After source: `fee5674acd9259ff38cacb5f02280f4ce7ec7fd1e52b985e7e06475dbf879a12`.

The original folder, `.env`, previous reports and frozen candidate/runtime copies were preserved. `final-audit.json` verifies the previous judge and worker repair manifests. Symlinks are recorded without traversal, including the baseline report reference used by historical inspectors.

No hosted NIM calls were made for this change. Scripted token/cost fields are fixture values, not measured hosted usage. The user-confirmed $0 NIM billing assumption remains configured; no new pricing or benefit inference is made.

## Commands

Run the new acceptance cases against the saved old runtime, then the changed runtime, preserving separate evidence directories:

```bash
PI_SWARM_SHARED_PLAN_RUNTIME="$PWD/reports/2026-10-06-shared-plan/before/pi_swarm.mjs" PI_SWARM_SHARED_PLAN_EVIDENCE_ROOT="$PWD/reports/2026-10-06-shared-plan/red-acceptance" node --test tests/shared-plan.test.mjs
PI_SWARM_SHARED_PLAN_EVIDENCE_ROOT="$PWD/reports/2026-10-06-shared-plan/green" node --test tests/shared-plan.test.mjs
PI_SWARM_REAL_SDK_MODULE=/home/lewbei/.nvm/versions/node/v22.23.1/lib/node_modules/@earendil-works/pi-coding-agent/dist/index.js node --test --test-concurrency=2 tests/*.test.mjs tests/diagnostics/*.test.mjs
```

Preserved evidence directories are write-once; use a new directory to rerun the receipt-producing commands. Docker and subprocess access must work. These are development test settings, not new runtime flags.

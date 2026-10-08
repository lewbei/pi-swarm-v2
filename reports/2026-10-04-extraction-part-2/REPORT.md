# Original extraction — Part 2: private memory

Completed inside the single runtime `pi_swarm.mjs`. New runs persist scoped private records in `run.json` and identical `memory_created` events in `events.jsonl`. This delivery adds ownership and durability to existing branch feedback. General recall tools, shared promotion and history loading are separate from this part.

## Acceptance evidence

| Required behavior | Original reference under `pi-swarm/src` | Implementation and passing evidence |
|---|---|---|
| Controller assigns identity, task, scope, lifecycle and trust | `memory/types.ts`, `memory/intent-contract.ts:245-285` | `recordPrivateMemory`; canonical-record and forged-authority tests |
| Stable logical worker across revisions; new identity per tree | `coordinator/tree-swarm.ts:450,650` | Branch `workerId` includes run/tree/branch; exact-parent and two-tree isolation tests |
| Private ownership and source-bound feedback | `memory/intent-runtime.ts:706,1060-1122`, `coordinator/branch-expansion-runtime.ts:780-845` | `projectPrivateMemory`; wrong task/run/tree/owner/parent, duplicate, altered content and source check/artifact controls |
| Immutable canonical records and inspectable event history | `state/projector.ts:3476,4183,4305` | Frozen append-only records, content/record SHA-256, matching report/event integration tests |
| Measured private scoreboard counts | `tui/swarm-tui-model.ts:166-175,503-550` | Actual scoped active record count; zero, legacy unknown, foreign/inactive exclusion and malformed-ledger CLI controls |

Worker summaries are `info` with worker authorship. Controller feedback is `episode` with null authorship. Both remain private and unverified even when the source revision is accepted. Only the exact parent's controller episode is supplied to a continuing worker. Receipts list supplied IDs and excluded records with reasons. Missing or invalid required feedback produces a setup failure before the worker call. Negative authorization controls exercise the pure projection seam; positive carry and isolation tests exercise the actual CLI, mock Pi sessions and executable Docker checks.

### Final checks: 105 passed, zero failed

| Suite | Result | Log |
|---|---:|---|
| Private-memory acceptance and regression | 37/37 | [Combined final log](private-scoreboard-final.txt) |
| Scoreboard CLI, historical compatibility and watch | 27/27 | [Combined final log](private-scoreboard-final.txt) |
| Existing coordinator acceptance | 30/30 | [Final log](coordinator-final.txt) |
| Actual Pi SDK offline tool protocol | 2/2 | [Final log](sdk-inspectors-final.txt) |
| Historical three-tree source/evidence inspector | 6/6 | [Final log](sdk-inspectors-final.txt) |
| Existing provider-recovery inspector | 3/3 | [Final log](sdk-inspectors-final.txt) |

The first private-ledger and measured-scoreboard tests failed against the frozen baseline before implementation: [private RED](private-red.txt), [scoreboard RED](scoreboard-red.txt). Every confirmed review defect received a failing control before its local correction:

- Source check scope and artifact ownership were not initially validated beyond the check snapshot hash: [three mutation failures](private-check-binding-red.txt). The projector now checks exact source ownership and both artifact fields.
- Raw-text truncation followed by redaction could exceed the bound: [worker text](private-redaction-bound-red.txt), [parent episode](private-diagnosis-bound-red.txt).
- Redacting the marker again changed stored hashes: [marker collision](private-redaction-idempotence-red.txt). The existing redactor now preserves marker spans.
- Truncation could split a marker, and controller-added truncation text could itself contain a secret: [combined boundary](private-combined-bound-red.txt), [suffix boundary](private-suffix-red.txt). The final canonical text is redacted and bounded with whole markers, with no later text addition before hashing.
- The initial import guard skipped symlink CLI invocations: [RED](symlink-red.txt), [GREEN](symlink-green.txt). Resolving the entry path preserves the original invocation behavior.

`private-initial-controls.txt` preserves an earlier synthetic-test fixture failure: that fixture omitted the canonical seed identity. The fixture was corrected to match the inspected caller; runtime behavior was not changed for it. Independent final review found no additional acceptance violation. No unresolved Part 2 defect was found by these checks.

## Inspectable final-source sample

[Run report](sample-final-run/run.json), [events](sample-final-run/events.jsonl), [actual mock SDK prompts](sample-final-run/sdk-calls.jsonl), [summary](sample-final-summary.json), and [scoreboard](sample-final-scoreboard.txt) are retained.

- A1 passed 14/14 executable cases but received REJECT; A2 used only A1's private episode and became the exact verified champion.
- A and B solved after two revisions; C stagnated after repeated failing state; D's simulated worker crash ended FAILED. Its readable files still passed checks/review, but D remained ineligible.
- 13 private records matched 13 creation events and both recorded hashes. Private counts: A=4, B=4, C=4, D=1. All private records stayed unverified. Existing shared arrays held seven diagnostic entries and two independently verified candidates.

Observe it using the unchanged command:

```sh
node pi_swarm.mjs --scoreboard reports/2026-10-04-extraction-part-2/sample-final-run
```

These are offline mechanics checks: model sessions were mocked, executable fixture checks ran in Docker, and the installed Pi SDK protocol replay used no hosted provider. There was no new DiffusionGemma request or speed/reliability comparison. Normal task/assignment/prompt sections remain unchanged; secret-bearing feedback intentionally becomes redacted bounded canonical text. Historical live-run acceptance remains bound to its own preserved tested source.

## Diff and scope

Baseline: `5144cd728de20ccbd5741306b48ae43cc2d227a953f1638518fae6f6a4b68a60`.

Final tested runtime: `b74d340115a0a9bce710c368b0906aca32644a164e5683aed5c70735de36ebb4`.

[Before source](runtime.before.txt), [final source](runtime.source.txt), [hash](runtime.sha256), and [reviewed diff](runtime.diff) are saved. Changes are confined to private record construction/projection, per-run/worker metadata, existing diagnosis carry, measured scoreboard support, redaction stability, and an import-safe CLI guard. Supporting changes are tests, opt-in mock prompt/summary fixtures, documentation and evidence. No dependencies or original-folder files changed. Four fixed concurrent branches, exact-parent files, bounded recovery, delayed selection, verified champion gates, original-baseline resets, provider configuration and usage behavior passed existing acceptance.

## Classification and next part

The deliberately failed checks, reviewer rejection and stagnation are expected behavior. The injected worker crash is a safely handled dependency failure. Failed and private claims cannot enter the existing verified candidate array. The reproduced implementation defects above are resolved, rather than being reported as remaining anomalies.

Known scope limits: memory is run-local; private worker `info` is saved but not automatically recalled; no remember/forget tools, history replay or cross-run import is implemented. Private records are not promoted by model opinion or source acceptance. Workspace copies are separate working directories, not OS security sandboxes.

Next delivery: Part 3, the original's evidence-backed shared promotion and bounded retrieval receipts. It has not been implemented in this part.

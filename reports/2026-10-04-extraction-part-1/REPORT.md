# Original extraction — Part 1: terminal scoreboard

Date: 2026-10-04, Asia/Kuala_Lumpur. **Part 1 completed.** The only runtime remains `pi_swarm.mjs`. The original repository was inspected read-only.

## Implemented path

```sh
node pi_swarm.mjs --scoreboard OUTPUT_DIR_OR_RUN_JSON
node pi_swarm.mjs --scoreboard OUTPUT_DIR_OR_RUN_JSON --watch
```

The command reads the existing schema-v2 report before loading dotenv, Pi SDK, model configuration, Docker, or workspace setup. It displays all started trees and four branch rows, revision/check/review details, measured run-local memory counts, planner context receipts, and the recorded champion.

Watch refreshes every two seconds, redraws in a TTY, emits changed snapshots when redirected, waits for a missing initial snapshot, and exits on a final report. Ctrl-C stops watching. A running snapshot older than 15 minutes is STALE. Invalid input exits with a named error. Displayed data has terminal control characters removed.

## Original source mapping

| Original behavior | Inspected source | Extracted behavior |
|---|---|---|
| View makes no coordination decisions | `pi-swarm/src/tui/swarm-tui-model.ts:3-5` | Read-only CLI path; source report unchanged |
| Branch/Expand/Verified/Eligible/Terminal/Private/Promoted/Injected | `swarm-tui-model.ts:166-175` | Same column names, adapted to v2 records |
| Unknown measurements render `?` | `swarm-tui-model.ts:142-159,548-550` | Missing/private measurements stay unknown |
| Latest expansion and terminal selection pool | `swarm-tui-model.ts:528-547` | Recorded revision details; eligibility after final board only |
| Stale running state after 15 minutes | `swarm-tui-model.ts:772-777` | Uses existing report-file modification time |
| Two-second refresh | `extensions/pi-swarm/index.ts:135,435-442` | `--watch` polling |
| One-shot CLI view | `src/tui/swarm-tui.ts:37-65` | Default snapshot command |

The original's production display leaves private/promoted/injected memory metrics unknown when its authority does not emit them. We keep Private unknown. Promoted uses the current script's measured **run-local verified candidates**; Injected means their exact IDs were supplied to a later planner. Diagnostic feedback is counted separately. This does not imply the original's full memory store is already implemented.

Our Verified column uses the agreed stricter recorded `PASS + ACCEPT` requirement with exact revision/check/artifact bindings and a complete review snapshot. The original labels a last-expansion `confirmed` verdict as verified. These semantics are explicitly stated in the display.

## Executed verification

| Check | Observed result | Evidence |
|---|---|---|
| First CLI test against previous script | 0/1 passed; scoreboard mode absent | `scoreboard-red.log` |
| Watch test before implementation | Snapshot passed; watch failed | `scoreboard-watch-red.log` |
| Missing check binding, incomplete review, conflicting board | 0/3 passed before local display fixes | `scoreboard-evidence-red.log` |
| Malformed structure reader | Failed before named-error guard | `scoreboard-reader-red.log` |
| Scoreboard CLI suite | **12/12 passed** | `scoreboard-green.log` |
| Existing coordinator acceptance with Docker | **30/30 passed** | `coordinator-tests.log` |
| Actual Pi SDK offline tool protocol | **2/2 passed** | `protocol-tests.log` |
| Historical three-tree inspector and tamper controls | **6/6 passed** | `historical-inspector-regression.log` |
| Existing provider-recovery inspector regression | **3/3 passed** | `prior-inspector-regression.log` |

Scoreboard tests cover actual T1/T2/T3 artifacts, exact diagnostic receipts, pending unknowns, missing sources, malformed JSON/structures, stale snapshots, wrong-hash/foreign-revision exclusion, terminal-control stripping, atomic watch updates and waiting for an initial report. SDK poisoning and source-byte comparisons confirm the display path is independent and read-only. A real PTY invocation also exercised the ANSI repaint path on the completed report; continuous refresh was tested through captured CLI output.

No hosted model calls were made in this part. The historical three-tree run remains evidence for its own source version. The new display was checked locally.

## Diagnoses and classifications

- **Related display defects, resolved:** the first view compared absent trusted hashes as equal and omitted the current review snapshot binding; it also accepted a final board row whose checks said FAIL. Actual cloned-report regressions reproduced each failure. Corrections stayed within the renderer/reader; champion selection was unchanged.
- **Related reader defect, resolved:** null tree data passed the shallow schema guard and threw a raw TypeError. Input shape validation now gives a named invalid-report error.
- **Related historical evaluator coupling, resolved:** adding a display changed today's script hash, causing old-run inspection to fail before checking its artifacts. Before editing, the actual tested source was preserved as `attempt-2/runtime.source.txt`, matching its existing `runtime.sha256`. The inspector now validates that preserved source when present and strictly rejects modified source bytes. Without it, the original current-script hash check remains. Output separately reports that today's script differs from the historical tested source. See `historical-inspector-before.log` and `historical-acceptance.json`.
- **Safely handled environment restriction:** the restricted child launcher returned empty output during the first green check despite direct CLI output. The approved invocation passed; no runtime patch was made for that environment observation. Detailed logs are retained.
- **Known limitation:** private memory records, full scoped promotion/retrieval and automatic cross-run loading are subsequent parts. Current data remains run-local. The scoreboard reflects recorded evidence; historical artifact auditing is a separate command.

No unresolved Part 1 acceptance defect was confirmed after the checks and independent source review.

## Diff and saved state

- [runtime.diff](runtime.diff): display helpers, early CLI dispatch, and help text only.
- [inspector.diff](inspector.diff): explicit historical source binding and separate current-version status.
- [scoreboard.txt](scoreboard.txt): actual displayed completed three-tree result.
- `runtime.before.txt`, `runtime.before.sha256`, `runtime.sha256`: preserved source and final identity.

The pre-existing core functions are byte-for-byte unchanged. The normal swarm execution body is byte-for-byte unchanged except for its additional help line. New runtime hash: `5144cd728de20ccbd5741306b48ae43cc2d227a953f1638518fae6f6a4b68a60`.

Next part: explicit durable task/tree/branch memory records and private ownership, followed by evidence-backed promotion and bounded retrieval receipts. Inspection found `task-cognitive-memory.ts` used by tests rather than production; later extraction will follow the active canonical memory/promotion/retrieval callers. See [the saved extraction plan](../../plan.md).

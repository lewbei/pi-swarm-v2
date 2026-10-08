# Original extraction — Part 3: shared facts and planner retrieval

Completed: the single runtime `pi_swarm.mjs` records source-bound shared verified facts and renders bounded planner memory. This part preserves private ownership, branch loops, exact-revision selection, SDK configuration, Docker checks and stop-on-success behavior.

## Acceptance map

Original references are relative to `/home/lewbei/deep_learning/pi+swarm+sol/pi-swarm/src`.

| Behavior | Original source | Implementation/evidence |
|---|---|---|
| Promote only independently verified sources after the tree finishes; preserve source | `memory/promotion-runtime.ts:389-606,956-1294`; `coordinator/tree-swarm.ts:1019-1146` | `promoteTreeMemory`, `terminalEligibilityError`; canonical record/source/event and mixed lifecycle tests |
| Reauthorize task, run, revision, check and actual artifact evidence | Promotion authority and `memory/planner-retrieval.ts:237-353` | `retrievePlannerMemory`; stale, tampered, foreign, missing, duplicate and incomplete-tree mutation controls |
| Deterministic original relevance ranking | `memory/retrieval.ts:267-325` | NFKC/lowercase/whitespace normalization; Unicode tokens; `3*tags + content + 2*phrase`; lexical ID tie breaking and zero-overlap rejection |
| Eight entries, 4096 UTF-8 bytes; oversized entries skipped | `memory/planner-retrieval.ts:65-66,237-353` | `projectPlannerMemory`; Unicode, exact rendered overhead, count and oversized-entry tests |
| Frozen rendered section and supplied-context receipts | `coordinator/planner-tree-runner.ts:158` | `tree.memorySection`, hashes/bytes/IDs/exclusions, actual initial and repair prompt test |
| Keep private histories branch-local | `coordinator/branch-expansion-runtime.ts:676-717` | Existing exact-parent episode behavior preserved; private scope excluded from planner receipts |

The original verifies a specific claim before promotion. Our verifier approves an artifact, so the shared content is a fixed controller statement that the exact terminal revision passed supplied checks and independent review. Worker prose remains private and unverified. Explicit task hashes are retained. Diagnostic observations follow verified facts under an untrusted label and share the same count/byte budget. These are stated adaptations, not full original memory parity.

## Offline acceptance: 158 passed, zero failed

| Suite | Result | Log |
|---|---:|---|
| Shared-memory acceptance/regression | 53/53 | [Combined final log](offline-final.txt) |
| Private memory | 37/37 | [Combined final log](offline-final.txt) |
| Scoreboard compatibility/watch | 27/27 | [Combined final log](offline-final.txt) |
| Coordinator behavior | 30/30 | [Combined final log](offline-final.txt) |
| Actual Pi SDK offline protocol and historical inspectors | 11/11 | [Final log](sdk-inspectors.txt) |

Baseline canonical shared acceptance failed before implementation: [RED](shared-red.txt). Review defects were reproduced before local corrections:

- Contradictory `PASS` plus nonzero check exit could authorize promotion: [RED](check-exit-red.txt). Selection and promotion now share the exact eligibility gate.
- A forged diagnostic ID could enter the planner section: [RED](diagnostic-id-red.txt). Creation and authorization now use the same source-derived identity. The same log includes a completed-tree boundary regression.
- Invalid UNKNOWN terminal evidence exposed stale check/review text in prior outcomes: [RED](prior-outcome-red.txt). Lifecycle outcomes remain, while invalid evidence receives explicit omission reasons.
- Redaction after hashing changed persisted controller text and normalized tags: [content RED](shared-redaction-red.txt), [tag RED](shared-tags-red.txt). Both are canonicalized before hashing and use the same construction/retrieval helpers.

Two initial private-memory failures were obsolete private-only ledger premises. Their authority assertions now explicitly filter worker scope; a new assertion ensures verified shared facts never copy a forged worker claim. No rejection guarantee was removed. One repair-test fixture used worker-style tree parsing for a planner; only the fixture parser was corrected. [Initial existing log](existing-initial.txt) retains these observations. Independent final read-only review found no further confirmed Part 3 acceptance violation.

## Source and live acceptance

Baseline SHA-256: `b74d340115a0a9bce710c368b0906aca32644a164e5683aed5c70735de36ebb4`.

Final runtime SHA-256: `79c2401a946de3cd5c4c13cfd49bb82afb89acf3ec911920c0f5cf17edeb6996`.

[Baseline source](runtime.before.txt), [tested source](runtime.source.txt), [hash](runtime.sha256), and [runtime diff](runtime.diff) are retained. Diff review found only the agreed promotion/retrieval, eligibility and ledger-reader changes.

## Live acceptance: PASS

The [invocation](live/invocation.json) used real Pi SDK/DiffusionGemma, three trees, four branches and up to three revisions each. The existing test bridge overwrote worker artifacts after genuine model work but before controller hashing/check/review in trees 1 and 2. Tree 3 was untouched. This tests replanning and diagnostic memory; it is not a natural failure-rate, speed or safety comparison.

| Tree | Outcome | Planner supplied memory | Rendered UTF-8 bytes | Exclusions |
|---|---|---:|---:|---|
| T1 | Four STAGNATED branches; checks FAIL/exit 1; no champion or verified promotion | 0 | 0 | None |
| T2 | Four STAGNATED branches; checks FAIL/exit 2; no champion or verified promotion | 6 diagnostics | 4009 | 2 byte-budget exclusions; 16 private records omitted |
| T3 | Four SOLVED branches; checks PASS/exit 0 and ACCEPT | 8 diagnostics | 2149 | 8 count exclusions; 32 private records omitted |

The run selected **T3/A1** only after all four branches terminated and the evidence board finalized. It saved 40 private records and four canonical global verified facts, each with an identical creation event and unchanged source. The [independent inspector](live/inspection.json) reconstructs bounded sections and validates all seven captured planner payloads (including SDK retries), lineage, artifact/check hashes, promotion eligibility and exported champion. No planner format repair occurred in this live run; the offline regression explicitly exercises that behavior.

The [exported champion replay](live/champion-replay.txt) passed **116/116** cases. Its exact artifact SHA-256 is `66122ed71142a91a5f23830ce17e0b9738d50f68c951c1cd2f9c87bf9f6bdebb`. The [hypothetical retrieval](live/hypothetical-retrieval.json) supplies all four verified facts plus four diagnostics in 3066 bytes and excludes all 40 private records. This uses the public retrieval seam; production ended at T3 and no T4 model call was made.

The new inspector's immutable-event, stale-approval, captured-prompt, byte-bound and parser controls passed **7/7**: [log](live/inspector-tests.txt). Combined with the offline suites, **165 durable checks passed, zero failed**. The runtime hash remained unchanged through the live run and final review.

Retained evidence: [run report](live/run/run.json), [events](live/run/events.jsonl), [scoreboard](live/scoreboard.txt), [console](live/console.txt), provider traces in `live/trace`, and [champion implementation](live/run/champion/solution.py).

## Observations and accounting

- **Expected behavior:** deliberate T1/T2 failures, rejection and stagnation; no promotion or early fallback.
- **Safely handled external failures:** 14 SDK-reported NVIDIA 429 outcomes recovered in the same session; one empty worker response recovered on the bounded retry; seven failed tool operations were recorded and could not bypass independent checks. Verifier format recovery also completed under the existing exact-revision contract. These are separate from defects.
- **Known measurement limitation:** the SDK response hook did not expose wire status for the failed requests; it remains null, with the SDK error and recovery recorded. Reasoning-token totals are unavailable and remain null.

Recorded usage: 47 measured attempts, 46 successful attempts, 85 tool calls, 324507 total tokens and 158.295 seconds elapsed. Cost is **$0 under the user's confirmed free NVIDIA NIM setting**; default zero provider pricing metadata is still treated as unknown per attempt. This is one controlled mechanics diagnostic, not evidence of a speed or safety advantage over one worker.

No unresolved Part 3 defect was found in these acceptance checks and final diff review.

## Scope

Memory persists to reports/events and remains run-local. There is no automatic historical import, general remember/recall/forget tool, SQLite replay or full session authorization framework. Production still stops on a verified champion; successful verified recall in a hypothetical later tree is checked through the public retrieval seam. Workspace copies are separate working directories, not OS security sandboxes.

# Comparative champion selection

## Result

Implemented the authorized comparison function in the single runtime `pi_swarm.mjs`. All four branch loops finish before the qualified pool is frozen. Only successful workers with executable PASS and fresh exact final-revision ACCEPT enter that pool. The controller then compares qualified solutions and binds the selection to the task, checks and exact artifact identities.

New controller acceptance checks pass. The hosted pilot demonstrated **safe refusal**, not successful live comparative ranking: four final revisions qualified, but both comparison replies contained invalid source quotations and an unsupported B2 diagnosis, so no champion was exported. No fallback tree or unverified candidate was substituted. Ranking accuracy and availability remain known limitations. No additional concrete blocking or related controller defect was found by the independent final source review.

## Frozen baseline and changed behavior

- Baseline runtime: `fee5674acd9259ff38cacb5f02280f4ce7ec7fd1e52b985e7e06475dbf879a12`; exact source/docs/tests preserved in `before/`. This workspace has no Git repository; hashes and saved copies provide the checkpoint.
- Final runtime: `8253072ea0f10438bb86328c62ec2f16d69f29c6ea48d01c455943b42633ff6e`. [Contract](CONTRACT.md) was saved before production edits/tests/provider calls. [Changed files](changed-files.json) and [runtime diff](runtime.diff) delimit the scope.
- RED: the saved baseline selected A despite the test's correct sorted-copy B2 implementation and its source-inferred efficiency advantage. This is an intended selection requirement change, not a bug against the old assignment-order contract. [Baseline RED](red.tap).
- Planner, worker and verifier prompts, four shared-plan independent branches, CLI/environment settings, Docker checks and report schema2 remain the baseline. No new runtime flag, dependency, extra acceptance judge or false-diagnosis detector was added. Supporting test fixtures are separate from the single runtime.

## Flow and observable results

1. All four branches terminate; source artifacts and final eligibility are revalidated; the evidence board is finalized.
2. Zero qualified candidates: NONE/no export/no comparison call. One: SOLE_VERIFIED/no comparative superiority claim/no comparison call.
3. Multiple: a read-only Pi SDK/DiffusionGemma comparison with task fit, robustness, source-supported efficiency and clarity. Aliases follow artifact hash order. The prompt excludes controller branch/workspace identity metadata and private repair histories; source text itself is not rewritten and remains untrusted.
4. Validate the frozen input digest, exhaustive unique candidate assessments, exact nonblank source quotations and top-ID/outcome cardinality. Malformed/binding failures have one bounded format recovery, plus the existing native empty-response recovery. Exhausted output or UNKNOWN stops without an export.
5. Recheck every qualified artifact and the trusted-check snapshot after comparison. Drift invalidates the proposed receipt and prevents export.
6. WINNER may be any qualified branch. TIE_REPRESENTATIVE means no unique quality winner; the existing champion interface exports only an explicitly labeled verified representative, chosen administratively by artifact hash then revision UID among tied top candidates.

`tree.selection`, `comparisonInput`, `comparisonResult`, `comparisonResponses` and `comparisonAttempts` expose the exact decision/evidence. Comparative explanations remain **model interpretation**. An exact quote proves source presence, not semantic truth or benchmark performance. Comparison interpretations never become verified-memory facts. Selection receipt hashes and fresh checks do not establish that a model explanation is correct.

Historical worlds keep the old first-eligible rule and effort criterion 1. New worlds validate their comparison receipt and use effort criterion 2 including comparison attempts. New comparative replay returns UNOBSERVED if redaction prevents reconstructing original task text from its hash; it cannot treat foreign task text as the original.

## Test evidence

| Check | Observed result | Evidence |
|---|---:|---|
| Focused comparison acceptance | 20/20 PASS | [comparison-final.tap](comparison-final.tap) |
| Coordinator, worlds, replay, historical policy comparison | 251/251 PASS | [replay-final.tap](replay-final.tap) |
| Prompt/progress/policy seams with inclusive effort | 53/53 PASS | [seam-regressions.tap](seam-regressions.tap) |
| Exploration actions and actual request receipts | 28/28 PASS | [exploration-green.tap](exploration-green.tap) |
| Saved real-SDK live protocol inspection | 11/11 PASS, safe-refusal scope | [inspection](live/inspection.json) |
| Frozen withheld checks on every final live branch | each 5,476/5,476 PASS | [independent replay](live/replay.json) |
| Syntax | node --check PASS | recorded command/run |

The final broad run completed **815 tests: 807 PASS, 8 FAIL**, no skips/cancellations ([full-final.tap](full-final.tap), [command](full-final-command.json)). It is not described as fully green. Classification of those eight:

- **Six pre-existing/unrelated historical fixture applicability defects:** preserved guards compare the current runtime against older frozen runtime hashes. The same six failures were already reproduced against the saved pre-change baseline in the prior [baseline confirmation](../2026-10-06-shared-plan/baseline-historical-confirmed.tap). Guards and historical artifacts were not weakened.
- **One pre-existing/unrelated test dependency failure:** the whitespace SDK seam imports the old private hashed `openai-completions-JXDDPZ23.js` chunk, absent from installed SDK 1.0.4. The unchanged saved-before test reproduces the same import failure ([baseline proof](baseline-sdk-bundle.tap)). This does not imply a runtime Pi SDK failure; the actual live public SDK and other offline SDK tests ran. That private-chunk seam was not exercised.
- **One test expectation exposed by the new phase, now resolved:** exploration accounting expected 13 calls rather than 13 original calls plus 1 comparator. The original planner/worker/verifier counts and action guarantees are preserved; the current fixture also validates the comparator's exact request receipt. Fresh rerun is 28/28 PASS.

Intermediate receipts remain intact. `full-first.tap` contains runtime edits during execution and a duplicate declaration development mistake; it is not completion evidence. `full-stable.tap` lacked the required real-SDK environment for several files and used older phase counts. Each genuine new integration failure was isolated before fixing it: repair instructions after the final JSON marker, existing EMPTY retry input binding, canonical prompt serialization, exact check-observation binding, task-text/hash authority, and stale proposed-selection reporting after mutation. Independent REDs and later GREENs are preserved. No failing guard was relaxed to make a result pass.

## One live DiffusionGemma run

Task: implement `has_close_elements(numbers, threshold)` for distinct list positions, strict absolute-difference threshold and input preservation, with explanation. Both14 visible checks and 5,476 withheld cases were frozen before provider calls. The same complete task and shared planner assignment reached all actual worker payloads, including the repair. Observation-only tracing did not alter prompts, provider replies or worker artifacts.

| Branch | Final revision | Executable checks | Exact verifier | Withheld |
|---|---|---|---|---|
| A | A1 | PASS 14/14 | ACCEPT | PASS 5,476/5,476 |
| B | B2 | PASS 14/14 | ACCEPT | PASS 5,476/5,476 |
| C | C1 | PASS 14/14 | ACCEPT | PASS 5,476/5,476 |
| D | D1 | PASS 14/14 | ACCEPT | PASS 5,476/5,476 |

B1 returned model tool-call text without native writes, failed checks and was rejected; the real B2 worker repaired it and obtained fresh checks/review. Only B2 entered the comparison. All branch-end events preceded the board and comparison start.

The comparison suggested a partial tie but invented/reindented source quotes and incorrectly called the valid B2 implementation broken. Both replies failed exact quote validation. **Safely handled external failure:** COMPARISON_FAILED/UNKNOWN, run FAILED, no champion directory, no extra tree. This is not an unresolved false-accept defect. The model's proposed ranking is not endorsed.

Observed SDK 1.0.4, provider `nvidia-diffusiongemma`, model `google/diffusiongemma-26b-a4b-it`: 13 sessions, 24 HTTP responses—all200; 11 native tool calls; 61,612 available tokens (57,763 input+3,849 output). Wall time 23.529 s; summed concurrent SDK attempt time 36.217 s. Cost **$0 under the user-confirmed free NIM billing assumption**, not measured provider pricing. No speedup, safety superiority or general ranking reliability claim follows from this run.

Executed runtime SHA was `e088699f73448fa538ce021eef6fdc3d586d46dc92f6c984c9dc82b58c0653a7`. [Invocation](live/invocation.json) binds the pre-call hash and actual SDK. The exact executed bytes are saved in [runtime-executed.mjs](live/runtime-executed.mjs), reconstructed afterward by reversing only the three documented post-live authority/replay/legacy-criterion edits and verified byte-for-byte against the independent pre-call hash ([reconstruction receipt](live/runtime-reconstruction.json)). Current final `8253072ea0f10438bb86328c62ec2f16d69f29c6ea48d01c455943b42633ff6e` was mechanically tested; its later replay guards were not live-executed. Every original live attempt is preserved; no extra hosted attempt was run to seek a favorable ranking.

## Preservation, review and limits

[Preservation audit](preservation.json):993 prior report files validated by their existing manifests (263+50+318+362=993), all unchanged; `.env` unchanged. The original folder was not modified. [Independent reviews](REVIEWS.json) found no additional concrete blocking/related source defect. Source review also confirmed the final exploration test update preserves old guarantees.

Known limitations: successful live comparative ranking remains unverified; valid quotes can still accompany incorrect model reasoning; malformed evidence can prevent exporting otherwise verified candidates. Exact task text unavailable after redaction is intentionally replay-UNOBSERVED. Workspace copies remain separate working directories, not an OS security sandbox. The earlier verifier/worker prompt pilots remain unadopted and their closed reports unchanged.

Cheapest useful next check: a focused citation-recovery pilot using this saved failed pool, before relying on model comparison for quality claims. This report completes the authorized implementation/inspection; no additional benchmark framework, prompt tuning or hosted run was added.

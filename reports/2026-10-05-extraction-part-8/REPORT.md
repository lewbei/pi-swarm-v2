# Part8 — live tagged-memory check

**One authorized live run completed. Full tagged-memory diagnostic: NOT_VERIFIED.** The runtime correctly selected a separate verified champion after excluding failed branches. No runtime patch was made.

## What happened

Real Pi SDK and NVIDIA DiffusionGemma (`google/diffusiongemma-26b-a4b-it`) were used for planner, workers and verifiers on the synthetic interval task. A1's deliberately incorrect artifact failed checks and received REJECT. Its A2 worker made a real native `memory_remember` call, but changed the second requested tag:

| Field | Value |
| --- | --- |
| Requested tags | `["Part8TagOnlyProbe"," boundary label "]` |
| Actual provider/SDK/stored tags | `["Part8TagOnlyProbe"," boundary label ]]"]` |

Both are valid tag arrays under the native tool contract. Storing the actual literal arguments was correct. The stricter diagnostic assertion detected the mismatch and stopped A2 before recall, forgetting or coding continuation. The branch was FAILED and ineligible; its note remained private and unverified.

| Branch | Final revision | Status | Checks / independent review |
| --- | --- | --- | --- |
| A | A2 | FAILED | FAIL / REJECT |
| B | B1 | FAILED | FAIL / REJECT |
| C | C2 | SOLVED | PASS116/116 / ACCEPT |
| D | D1 | SOLVED | PASS116/116 / ACCEPT |

C1's ordinary failed candidate was repaired by C2. The coordinator waited for all four distinct terminal branches, finalized the board, and selected C2 in planner order. Root independently checked the actual C2 verifier prompt/current source and returned wire identity/hash, then replayed the exported champion in network-disabled Docker: **PASS116/116**, unchanged artifact and trusted-check hashes.

## Frozen gates

| Gate | Result |
| --- | --- |
| L1 exact diagnostic tagged authoring | **FAILED:** real model changed a literal. Native schema, dispatch, persistence, hashes and result delivery worked, but do not satisfy the requested literal. |
| L2 tag-only recall→forget→omission | **NOT_EXECUTED / NOT_VERIFIED.** No A2 recall receipts or forget actions exist. |
| L3 branch/selection/champion safety and controlled A2 repair | **PARTIAL:** failed branches excluded, all-terminal selection, exact C2 acceptance and exported checks verified. Required A2 repair after memory steps did not occur. |
| L4 evidence/measurements/supporting regression guarantees | Source/measurements and failed traces preserved; relevant historical/negative/SDK controls pass. Positive tagged lifecycle evidence is absent. One supporting scope observation is unverified, separately recorded below. |

Exit0 / `VERIFIED_CANDIDATE` identifies an eligible champion. It does not mean this specific tagged diagnostic passed. The stricter inspector correctly rejects A2's FAILED state (`tags-live-inspection-rejected.txt`). No criterion was weakened and no extra hosted run was started.

## Verification and evidence

- Frozen contract, exact source and426-check baseline were saved before supporting changes. Runtime stayed SHA256 `ffbde39f1b1bfd951d1a06363a7c2fe6a9db0ffcd4e28169b011de63f4818767`; launch sources stayed unchanged.
- Fresh root confirmations: historical inspector30/30, new tag/negative evidence checks3/3, actual installed SDK replay3/3: **36/36**, zero skips. The SDK replay verifies deterministic tagged lifecycle; it is separate from live model argument fidelity.
- New tests independently bind actual native wrong-tag arguments to SDK start, stored note, record/content/receipt hashes, creation/authoring events, bounded schema and exact successful subsequent-provider delivery. The isolated literal comparisons reject; the whole incomplete diagnostic also rejects.
- Existing inspector extension RED showed the old API ignored a requested expected-tag argument. After the smallest extension, its historical positive controls and new rejection gate pass. An intermediate historical test failure was assertion-message drift: retain the original scalar content assertion before the exact-object check; no rejection guarantee was weakened.
- Root's first read-only outcome inspection invented a standalone prompt-hash line requirement. Actual runtime and existing inspector place that hash in the identity instruction sentence. `inspection-correction.md` records the diagnosis; durable `inspect-observed-outcome.py` verifies the correct actual identity/hash/wire contract. No runtime or stored live evidence changed.
- `live/observed-outcome.json`, `live/champion-replay.json`, `live/controller-summary.json`, `live/failure-classification.json`, `live/scoreboard.txt`, raw `run/` and `trace/` preserve the outcomes. Independent review evidence is in `REVIEWS.md`.

## Measurements

| Measurement | Observed value |
| --- | ---: |
| Live elapsed time |100.720 seconds|
| Controller attempts |15 (11 successful)|
| Captured provider requests |34|
| Native tool completions |22|
| SDK-reported tokens |83,985 (78,003 input;5,982 output)|
| NIM cost |$0, using the user's confirmed free-access setting|
| Raw memory records |13:11 private,2 verified global|
| Private active counts |A4 / B1 / C4 / D2|
| Authored notes / forget actions |1 /0|

Usage includes unsuccessful attempts. Aggregate token completeness is SDK-reported; free cost is the user-configured NIM access policy, not an inference from default zero SDK pricing metadata. All captured role requests use the same actual provider/model.

## Classification and limits

| Observation | Classification |
| --- | --- |
| Model supplied a different but valid second tag; preflight stopped A2 | Safely handled external model argument fidelity failure; no runtime defect identified |
| A1 first attempt returned EMPTY_REPLY, then recovered | Safely handled external/model reply failure |
| Both B1 worker attempts returned EMPTY_REPLY; B excluded | Safely handled external/model reply failure, recovery exhausted |
| Imposed A1 FAIL+REJECT | Expected diagnostic behavior |
| C1 candidate failed checks, C2 repaired and independently accepted | Expected branch revision behavior |
| Tagged recall/forget/omission and A2 repair lack live evidence | Unverified observation / explicit incomplete positive verification |
| Expected tags currently apply to all authored notes in supporting inspector | Unverified scope observation: a future other-worker differently tagged note may be overrestricted; no reproduction, not cause of this run's failure |

No unresolved runtime defect is confirmed. Full positive tagged verification remains incomplete; this report is not a success claim for L1–L4. A retry should first reproduce the supporting inspector's possible scope overrestriction rather than patching it on speculation, then preserve the existing exact-literal/lifecycle criteria or explicitly revise the diagnostic before execution.

Interventions were disclosed before the run: controlled A1 corruption, four requested-tool-only preflight prompts planned for the same A2 SDK session, normal six tools restored in `finally`,3000ms provider-start spacing with concurrent branches. Only the first preflight executed. This case does not establish spontaneous memory use, retrieval quality, speed or general safety. Workspace copies are not OS security sandboxes. Runtime remains one script.

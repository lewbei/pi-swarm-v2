# Ordinary-prompt recall observation

**Result: PASS. Zero explicit `memory_recall` calls were observed.** A2 received its exact A1 diagnosis automatically, repaired the code and passed fresh checks/review. The optional recall tool was available throughout.

## What ran

One real Pi SDK/DiffusionGemma tree with four concurrent branches, using the ordinary production worker prompts. The existing diagnostic bridge imposed the same known incorrect A1 artifact before coordinator hashing/check/review. It added no recall instruction. The normal prompt retained its optional `You may use memory_recall…` sentence and automatic parent diagnosis.

The [acceptance contract](acceptance-contract.json) was saved before execution. This is one controlled repair observation; no runtime or prompt changes were made. It does not measure a natural failure rate or compare memory usefulness, speed or safety.

## Observed behavior

| Item | Result |
|---|---|
| Explicit recall | 0 controller receipts/events, native SDK calls/executions/results and provider recall calls |
| Tool availability | Native recall declared for all five worker sessions: A1, A2, B1, C1, D1 |
| Normal prompts | Captured worker prompts exactly matched production prompts; no appended diagnostic recall instruction |
| Automatic memory | A2's initial request contained its own unverified A1 episode, matching the stored source content/hash |
| Repair | A1 FAIL + REJECT → A2 PASS116/116 + fresh ACCEPT |
| Other branches | B1, C1, D1 each SOLVED with PASS + ACCEPT |
| Champion | A2, selected after all four branches terminated and the board finalized |
| Exported champion replay | PASS116/116 with unchanged artifact and check hashes |

The [recall inspection](live/recall-inspection.json) records zero counts and exact production-prompt/source matches. [Core inspection](live/core-inspection.json) validates parent continuity, fresh verification, all-terminal selection, trusted checks and exported bytes. [Independent Docker replay](live/champion-replay.json) retains the command and before/after hashes; [output](live/champion-replay.txt) confirms116/116.

A second read-only [independent audit](live/independent-audit.json) matched all21 native tool calls to actual provider stream IDs/names/arguments and their later successful tool-result payloads. It independently confirmed the baseline/checks, all five revision artifacts, champion and14 memory records against retained hashes and creation events. No recall request or result appeared in any channel.

This case completed with automatic parent feedback and zero optional searches. It provides no evidence that the search tool is useless, or that the model will use it in another task. No defect follows from choosing not to call an optional tool.

## Classified observations

- **Expected behavior:** zero optional recalls; automatic exact-parent diagnosis delivery; a read of `solution.py` before its initial creation returned ENOENT.
- **Safely handled external failures:** two NVIDIA429 responses recovered within SDK sessions; one malformed write lacking `path` was rejected by SDK validation; a verifier's wrong/truncated artifact hash was rejected before bounded recovery produced an exact-hash ACCEPT. These did not authorize invalid artifacts.
- **Known measurement limitation:** failed HTTP responses did not reach the SDK response hook, so their wire status remains null with explicit SDK error/recovery evidence. Reasoning-token usage is unavailable and remains null.

[Classified evidence](live/observations.json). No unresolved defect was demonstrated within this run's acceptance scope.

## Run record

- Elapsed: **59.802 seconds**.
- SDK-reported usage: **77612 tokens**, 12 measured attempts, 21 native tool calls; 33 provider requests, 31 captured successful responses.
- Cost: **$0 under the user's confirmed free NVIDIA NIM setting**. Default zero per-attempt provider pricing remains unknown.
- Unchanged runtime SHA-256: `738646dc9882784828af6b1464c8ac434a8544b0792553b3c7ab33b4ef55b235`.
- Exported champion SHA-256: `e0d09232f3c52aa408210e4d1dbaeee14a71a394ed0418a047eb2a41a0920a38`.

Retained: [invocation](live/invocation.json), [source](runtime.source.txt), [hash](runtime.sha256), [run report](live/run/run.json), [events](live/run/events.jsonl), [console](live/console.txt), [scoreboard](live/scoreboard.txt) and actual provider traces in `live/trace`. The existing source-bound Part4 regression results remain separate; the219-test suite was not rerun for this unchanged-runtime observation.

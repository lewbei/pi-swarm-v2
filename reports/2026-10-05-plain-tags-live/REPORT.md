# Fresh live run: coding passes, full memory diagnostic not verified

## Result

One live run of the updated single runtime completed in **97.996 seconds** using actual Pi SDK **1.0.0** and NVIDIA **`google/diffusiongemma-26b-a4b-it`** for planner, workers and verifiers. Runtime, diagnostic adapter and bridge stayed unchanged throughout the run. No runtime code was modified for this test.

The coding result is **verified on this merge-intervals fixture**. B1 received executable **PASS 116/116** and independent **ACCEPT** bound to its current artifact. The exported champion independently passed **116/116** in network-disabled, read-only Docker; champion and trusted-check hashes stayed unchanged.

The full ordinary-tag memory diagnostic is **NOT_VERIFIED**. The unchanged strict inspector exits 1 because A finished `FAILED`, rather than the required `SOLVED` after actual A2 repair. Exit 0 and `VERIFIED_CANDIDATE` from the runtime describe the separate coding champion; they do not pass the memory diagnostic.

| Branch | Final revision | Lifecycle | Checks | Independent review |
| --- | --- | --- | --- | --- |
| A | A2 | FAILED | FAIL | REJECT |
| B | B1 | SOLVED | PASS 116/116 | ACCEPT |
| C | C1 | SOLVED | PASS 116/116 | ACCEPT |
| D | D1 | SOLVED | PASS 116/116 | ACCEPT |

All four branch terminal events occurred before the final board. Journal indexes are C=91, D=124, B=158, A=164, board=165 and the single B1 selection=166. B is the first eligible candidate in assignment order.

## Memory evidence and cause

Real A2 native `memory_remember` saved the exact body and tags `["Part9TagOnlyProbe","BoundaryLabel"]`. A real native tag-only recall supplied exactly that private, unverified record. Both native results reached subsequent successful provider requests. The query token is absent from the note body.

At forget, the HTTP 200 provider response contained tool-shaped **`delta.content`**, including `call:memory_forget{memoryId:...}`, with **no `delta.tool_calls`**. The SDK correctly delivered a text message: no forget callback executed and no retirement was persisted. The unchanged diagnostic gate stopped A2. Generation versus hosted parsing as the upstream cause is not established by these traces.

A2 never reached the original coding prompt or actual repair. It inherited its own deliberately failed A1 artifact unchanged; executable checks and a fresh independent review rejected that artifact. Its private note remains active and unverified. No forget, successful repair, acceptance or champion authority was fabricated.

| Frozen acceptance gate | Outcome in this run |
| --- | --- |
| O1 exact ordinary native authoring and delivery | PASS |
| O2 save → recall → forget → omitted recall, same session | NOT_VERIFIED: stopped at forget |
| O3 exact final A2 repair, checks and fresh approval | NOT_MET: repair not reached; separate B1 champion verified |
| O4 evidence and measurements | Current sources, traces, usage, events and replay inspected; no claim of a new full copied-tamper suite |

## Classification

- **Safely handled external failure:** NIM supplied native-call syntax as text instead of a native forget call. A failed and stayed ineligible.
- **Expected behavior:** the disclosed A1 corruption failed checks and review; unchanged A2 files also failed. The coordinator waited for every branch and selected the first eligible terminal revision.
- **Unverified observation:** full memory lifecycle and real A2 repair did not complete.
- **Known limitation:** this forced preflight precedes the updated coding prompt. It cannot establish spontaneous memory use or a benefit caused by the new tag guidance. The exact whitespace-tag case remains separate and unverified.

No local runtime defect was established by this run. The incomplete diagnostic remains visible; the successful coding result is not used to claim it passed.

## Measurements and prompt delivery

- **11 attempts**, **32 provider requests**, **25 native tool executions** recorded.
- Raw provider tokens: **83,587 input**, **8,341 output**, **91,928 total**. Raw NIM replies omit reasoning and cache breakdowns; those measurements are `null` with a reason in `verification-summary.json`. SDK-reported zeros are preserved separately.
- Cost: **$0**, sourced from the user's confirmed free NVIDIA NIM access and `PI_SWARM_NVIDIA_NIM_FREE=1`; this is not measured provider pricing.
- The new tag guidance appears in the actual A1/B1/C1/D1 coding requests. It is absent from planner/verifier prompts. A2 failed during preflight before receiving its original coding prompt.
- Runtime SHA256: `558eecb1332955a0dd6892845a12754308ee55ce727ea406be8be877c92d960f`.
- Champion SHA256: `3f3d02954b9a0fa6c9eab6794b05ca129fe864256ba6736e3af4b0210f77f365`.
- Trusted checks SHA256: `800f53d1626b94904d5b7d3c2024360da0955bae8791126bdab5bb7c0cc29a70`.

Workspace copies are separate working directories. Docker supplies the isolation for executable checks. This one synthetic case does not establish general correctness, speed or safety superiority.

## Evidence and repeatable inspection

- [Structured verification](verification-summary.json)
- [Run report](live/run/run.json), [events](live/run/events.jsonl), [provider/SDK traces](live/trace/)
- [Invocation](live/invocation.json), [console](live/console.txt)
- [Independent champion replay](live/champion-replay.json)
- [Strict inspector failure](strict-inspector.txt)
- [Frozen contract](CONTRACT.md), [frozen runtime](runtime.source.txt)
- [Independent evidence review](REVIEW.md)

The unchanged full inspector deliberately fails on this evidence:

```sh
node tests/diagnostics/check-worker-ordinary-tags-run.mjs \
  reports/2026-10-05-plain-tags-live/live \
  reports/2026-10-05-plain-tags-live
```

No second live run or provider probe was launched. No argument normalization, scripted native execution, repaired-code injection or acceptance weakening was used.

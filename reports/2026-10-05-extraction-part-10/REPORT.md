# Part10: exact whitespace-tag verification

## Result

**The original exact-tag lifecycle did not pass.** This is now a reproduced native-output failure: nine small NVIDIA response probes and one fresh full Pi SDK swarm run returned tags that differ from the requested literals. In the full run, the second tag was `" boundary label ]}]"` (19 ASCII characters), instead of `" boundary label "` (16). The incorrect value is already present in NVIDIA's native function arguments and is preserved unchanged through SDK callbacks, the successful native save, private source record and COMMITTED receipt.

**Local preservation and rejection checks pass: 79/79.** The actual installed SDK parser/serializer preserves the correct 16-character string when supplied. The diagnostic's exact-value guard stops the failed A2 worker before recall, forget or source repair; A remains FAILED/ineligible. There is no corrected tag, manufactured native call or substituted whitespace acceptance. The unchanged original inspector rejects this run.

The independent coding outcome is separate: **C1 received PASS116 + fresh exact ACCEPT and independently passed 116/116 on the exported champion.** Its success cannot establish the requested A2 memory lifecycle.

## Frozen acceptance

| Gate | Observed result |
| --- | --- |
| L1 exact native authoring | NOT SATISFIED. Same required body, but native/source second tag has three extra characters. Source is own-worker/private/unverified with no solution authority. |
| L2 save/recall/forget/omission | NOT VERIFIED. Only the native save and delivery of its result occurred; strict Step1 guard prevented the remaining steps. |
| L3 exact A2 repair and champion | NOT SATISFIED for A2. A1 and inherited A2 both FAIL+REJECT. Separate C1 champion selected after all four terminal branches; independent export PASS116. |
| L4 inspectable evidence | Real model/SDK requests, receipts, source/event hashes, measurements and frozen source retained. Missing provider token breakdowns are shown as null in the summary, separately from SDK defaults. |

Original L1-L4, old failed traces and successful Part9 ordinary-tag evidence remain unchanged. Runtime SHA256 is `ffbde39f1b1bfd951d1a06363a7c2fe6a9db0ffcd4e28169b011de63f4818767`; running the swarm still requires one runtime script. New files support verification only.

## Investigation before adaptation

The retained old native failures reproduced a mismatch before local parsing. Four new paired probes kept prompt, values, model and generic native schema fixed while comparing streaming/non-streaming and automatic/named native tool choice. None emitted the exact tag. Non-streaming was tested directly only: the installed Pi SDK streaming path requires streamed responses.

Google documents Gemma's `<|"|>` string delimiters. NVIDIA's self-hosted DiffusionGemma example selects a Gemma4 tool parser, which supports a prompt-format hypothesis; it does not establish the hosted endpoint's implementation. Five further probes tested native delimiters, argument order, multiline layout and complete native-call presentation. None passed. [Google prompt grammar](https://ai.google.dev/gemma/docs/core/prompt-formatting-gemma4), [NVIDIA model example](https://huggingface.co/nvidia/diffusiongemma-26B-A4B-it-NVFP4/blob/main/README.md).

Observed decoded tag endings were quote+bracket (18 characters), enclosing literal quotes (18), bracket (17), or bracket/brace/bracket (19). JSON display escaping is not an extra literal backslash: the retained codepoints make that distinction explicit.

The new full diagnostic adapter copies the successful Part9 simple-forget adapter. Only the two tags, Step1 native-format prompt and introductory comment differ. It keeps all existing exact-value, native execution, identity, private scope, receipt, inheritance and review guards. Real SDK executes the call; the adapter does not invoke a memory tool or inject a repair. The same disclosed A1 corruption is applied after its real worker finishes and before controller checks/review.

**Cause boundary:** failure is upstream of local SDK argument preservation. Generation versus hosted parsing remains unverified. No local decoder/parser change is justified by these traces.

## Fresh full run

| Branch | Final | Lifecycle | Checks | Review |
| --- | --- | --- | --- | --- |
| A | A2 | FAILED | FAIL | REJECT |
| B | B2 | STAGNATED | FAIL | REJECT |
| C | C1 | SOLVED | PASS116 | ACCEPT |
| D | D1 | SOLVED | PASS116 | ACCEPT |

The wrong-tag note remains private/unverified with immutable creation evidence. It was not recalled, forgotten, promoted to verified solution memory or supplied in planner/verifier contexts. A2's inherited failing source remained unchanged.

Terminal event indexes `[110,126,133,186]` precede evidence board187 and the single selection188. First eligible planner-order candidate C1 is selected. Export/check fingerprints agree before and after independent Docker replay, with network disabled and files mounted read-only. The scoreboard records6 source-linked diagnostics and2 verified candidate memories (C1/D1), all run-local.

## Measurements

- Full run elapsed: **177.387s**;15 controller/SDK attempts,36 real provider requests,26 native tool starts.
- Planner, workers and verifiers: `nvidia-diffusiongemma / google/diffusiongemma-26b-a4b-it`, actual `@earendil-works/pi-coding-agent`1.0.0.
- NVIDIA-reported totals: **113,681 tokens** (102,583 input;11,098 output), matching actual SDK/message totals.
- NVIDIA omits separate reasoning/cache breakdowns. The summary retains these as null with a reason and records raw SDK defaults separately; zero defaults are not measured provider breakdowns. Raw run evidence is preserved.
- Full-run reported cost: **$0**, using explicit user-confirmed free NIM access. Default SDK pricing is not pricing evidence.
- Nine direct probes are separate response tests, not native executions or completed swarm attempts; their payloads, chunks, available usage and elapsed times remain in individual probe files.

## Checks and classifications

Combined **79/79**: historical30 + old failed-live3 + scoped8 + earlier retry/probe6 + installed native SDK3 + ordinary13 + new exact SDK seam4 + new actual probe/full-run12. The new tests establish rejection and preservation evidence, not successful whitespace lifecycle acceptance. Existing copied-actual tamper controls remain in the relevant combined suite.

- Wrong exact native tag: **safely handled external output failure** in this diagnostic. The current hosted exact-tag compatibility test is a **known limitation**, material to the requested verification.
- Failed A2 exclusion and unchanged bad parent checks/review: **expected behavior**.
- B2 empty assistant reply and C1 malformed initial review prefix: **safely handled external failures**, recovered through existing bounded recovery. C1's fresh review authorizes its exact artifact; B2's later files remain rejected.
- B STAGNATED after repeated coarse FAIL+REJECT: **expected behavior**. Fine-grained criterion progress remains outside this version.
- Upstream generation versus parser attribution: **unverified observation**; no hosted parser-fix claim.
- Missing separate token breakdowns: **known measurement limitation**, reported explicitly.

No new runtime defect was identified in the tested literal-preservation/exclusion path. The external mismatch prevents completion of original L1-L3. Ordinary Part9 PASS is separate. These forced diagnostics do not prove spontaneous memory use, speed improvement or general safety; workspace copies are working directories, not OS security sandboxes.

## Evidence

- `CONTRACT.md`, `baseline.json`, `before/`, `runtime.sha256`: frozen criteria and baseline.
- `probe-*.json`: nine actual upstream response records; no tool execution authority.
- `local-sdk-seam-test-results.json`: actual packaged parser/serializer preserves exact16 and distinguishes invalid15/18 variants.
- `live/run/run.json`, `events.jsonl`, `trace/`, `scoreboard.txt`: actual execution and identity-bound memory/candidate records.
- `live/inspection.json`, `strict-whitespace-inspector.txt`: original full inspector rejection, not a relabeled success.
- `live/champion-replay.json`: separate C1 Docker116 replay and unchanged fingerprints.
- `final-confirmation.txt`, `verification-summary.json`: passing79 rejection/preservation checks and honest NOT_VERIFIED lifecycle result.
- `after/`, `final-manifest.json`, `final.diff`, `REVIEWS.md`: final source/evidence review.

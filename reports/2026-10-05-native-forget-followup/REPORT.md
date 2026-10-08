# Native forget follow-up: full controlled diagnostic PASS

## Result

The current-source ordinary-tag diagnostic passed its original O1–O4 acceptance gates. One fresh live run completed in **118.738 seconds**, using real Pi SDK **1.0.0** and NVIDIA **`google/diffusiongemma-26b-a4b-it`** for planner, workers and verifiers.

Real A2 native calls completed **save → tag-only recall → forget → recalled omission** in one session. The source note and authoring receipt remain immutable and private/unverified; retirement excludes the note from active retrieval. All four native results reached subsequent successful provider requests.

A1's disclosed failing artifact received FAIL + REJECT. A2 inherited that exact parent, read its source, repaired it through an actual SDK edit, passed **116/116 executable checks**, and received **fresh independent ACCEPT for its exact artifact**. After all four branches ended, A2 was the first eligible assignment-order champion. Its exported copy independently passed **116/116** in network-disabled, read-only Docker, with unchanged champion/check hashes.

| Branch | Final revision | Lifecycle | Checks | Review |
| --- | --- | --- | --- | --- |
| A | A2 | SOLVED | PASS 116/116 | ACCEPT |
| B | B1 | SOLVED | PASS 116/116 | ACCEPT |
| C | C2 | STAGNATED | FAIL | REJECT |
| D | D1 | SOLVED | PASS 116/116 | ACCEPT |

Terminal event indexes **112/139/146/197** precede board **198** and the single A2 selection **199**. C's rejected claims do not become verified solution memory.

## Small change and inspected interfaces

Only the new development adapter `tests/diagnostics/worker-native-forget-sdk.mjs` names `memory_forget` on the **initial T1/A/A2 diagnostic Step 3 request**. It uses the installed SDK's public `session.agent.onPayload`, chains the existing hook, and scopes the change to the target model/API, the exact diagnostic identity, a last user message and one enabled forget tool.

Actual A2 request **4** contains named `tool_choice`. Request **5**, which carries the genuine native result, returns to ordinary selection. Every other request remains unforced. No SDK method is replaced to execute prose, no arguments are corrected, and no repair or approval is injected.

Named selection is documented by [NVIDIA tool calling](https://docs.nvidia.com/nim/vision-language-models/1.7.0/function-calling.html), linked by the [DiffusionGemma API guide](https://docs.nvidia.com/nim/vision-language-models/1.7.0/examples/diffusiongemma-26b-a4b-it/api.html). The installed simple SDK options accept auto/none; the payload hook deliberately carries the provider-specific choice. The [official Pi SDK](https://github.com/earendil-works/pi/blob/main/packages/ai/README.md) and installed public interfaces were inspected.

The runtime `pi_swarm.mjs`, original ordinary-tag adapter, tracing bridge and ordinary-tag wrapper remained unchanged. Running the swarm still requires one runtime script. The new adapter is required only for this forced development diagnostic.

## Inspector defect: reproduce → diagnose → guard

The first strict inspection crashed on an actual earlier malformed A2 edit that lacked `path`. The SDK had rejected it and delivered its validation error to the worker; the real worker then produced a valid edit. The inspector incorrectly assumed every JSON-parsed file call already had a path and called `path.resolve` before checking the shape.

This is a **related defect in the supporting inspector**. It reveals an existing input-shape assumption, rather than a failure of the native-choice change. Relevant callers are the core repair predicate and the repair-after-memory predicate. Nearby native success/result delivery and artifact/review/lineage gates were inspected. Earlier reports contained other inspector assumption corrections; this exact missing-path failure was not established as a prior recurrence.

`tests/native-repair-inspector.test.mjs` uses the **exact fresh live trace**. Both tests failed before the fix: the intact recovery crashed; a copied trace containing only malformed repair arguments also crashed instead of failing the repair gate. The minimal fix adds `typeof call.arguments?.path === "string"` before each of the two `path.resolve` calls. It skips malformed candidates and still requires actual successful, delivered repair evidence.

Both regressions now pass. Removing the sole valid native repair from a copy yields the expected failed repair assertion. Existing missing/stale/tampered/native-result controls also pass. Original RED logs are retained; the live trace and acceptance criteria were not rewritten.

## Checks

**127/127 relevant checks passed**, with no skips:

- 82 native-choice scope/text controls, existing real-SDK controls and governed-forget authorization checks.
- 15 fresh ordinary-tag acceptance/copied-evidence controls and exact rejected-edit regression checks.
- 30 existing remember-inspector controls using their original frozen historical fixture.

The unchanged ordinary-tag wrapper applies the original literal body/tag/query and exact A2 repair requirements. Its final [inspection](live/inspection.json) reports PASS. The baseline missing-choice replay and inspector RED both remain available. No second full live run was needed for the inspector correction.

## Non-blocking observations

- **Safely handled external failures:** B1's first empty reply recovered through the existing bounded retry. A2's malformed edit was rejected by SDK schema validation and followed by a valid edit from the real worker.
- **Expected behavior:** deliberate A1 corruption failed checks/review; C repeated FAIL + REJECT and stagnated under the configured coarse progress policy. All four terminal branches precede finalization.
- **Related defect, fixed:** the supporting inspector's missing-path assumption described above.
- **Known limitation:** this one forced case establishes compatibility on this task, not general native-call reliability, spontaneous memory use, retrieval quality, a causal benefit from named selection, or speed/safety superiority. Exact whitespace-tag compatibility remains separate and unverified.

No unresolved defect remains in the tested O1–O4 gates. Upstream generation versus hosted parsing as the cause of the prior content-only response remains unknown; [NVIDIA troubleshooting](https://docs.nvidia.com/dynamo/dev/parsing/troubleshooting-tool-calls) explains why that response alone does not distinguish them. Ordinary workers still choose tools autonomously.

## Measurements and approval boundary

- **16 attempts**, **40 provider requests**, **21 native tool starts** in the live run.
- Provider-measured tokens: **94,575 input**, **5,936 output**, **100,511 total**. Reasoning/cache breakdowns are absent in raw responses and are `null` with a reason in the summary. SDK defaults are recorded separately.
- **$0**, sourced from the user's confirmed free NVIDIA NIM access, not measured pricing.
- Runtime SHA256: `558eecb1332955a0dd6892845a12754308ee55ce727ea406be8be877c92d960f`.
- Champion SHA256: `20db60f0e7dc16cd133f712c59584f7a31079f255e7a48010cdb82ed7a9772bf`.
- Trusted-check SHA256: `800f53d1626b94904d5b7d3c2024360da0955bae8791126bdab5bb7c0cc29a70`.

Automatic approval rejected a proposed replay of saved local context and identifiers **before it executed**. A materially safer alternative sent only a newly written synthetic prompt and invented memory ID. Automatic and named selection both returned native calls in those two separate response-only probes. Neither probe executed a tool or establishes an improvement from named choice. The fresh live run used the existing synthetic task and newly generated live session data, with no saved conversation replay.

Workspace copies are working directories; Docker isolates executable checks. Prior incomplete traces and reports remain unchanged.

## Evidence

- [Structured summary](verification-summary.json), [invocation](live/invocation.json), [console](live/console.txt)
- [Run JSON](live/run/run.json), [journal](live/run/events.jsonl), [provider/SDK traces](live/trace/)
- [Strict inspection PASS](live/inspection.json), [independent Docker replay](live/champion-replay.json)
- [Choice RED](choice-red.txt), [choice GREEN](choice-green.txt)
- [Inspector RED](repair-inspector-red.txt), [initial inspector crash](strict-inspector-before-fix.txt)
- [Final 127 checks](final-green.txt), [exact command/settings](final-test-command.json)
- [Response-only probe summary](probe-summary.json), [frozen contract](CONTRACT.md)
- [Independent review](REVIEW.md), [final diff](final.diff)

Repeat the strict read-only inspection:

```sh
node tests/diagnostics/check-worker-ordinary-tags-run.mjs \
  reports/2026-10-05-native-forget-followup/live \
  reports/2026-10-05-native-forget-followup
```

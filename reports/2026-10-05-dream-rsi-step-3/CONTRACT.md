# D3: prefix-only historical replay

User `next` advances D3 only from the saved D1–D5 plan. D2 source `b0f4ef48aa4c52346702c655eb7a5fc07e5cd92fb51182e57d373e89d1e1b2f4` and before snapshots are saved before tests/code. The independently anchored completed D2 mixed world is the reproducible historical baseline.

## Intent, facts and scope

Replay the observed exploration path one action at a time, so a later policy comparison can distinguish supported historical observations from unknown counterfactuals. This does not establish better performance, full provider-session reproduction or Dream-RSI fidelity. Preserve one runtime, normal Pi SDK/DiffusionGemma execution, four fixed branches, prompt/tool/check/review/memory/scoreboard authority and existing world schema. No adaptive live scheduling, policy editing/comparison/improvement, cross-tree replay, new model call, live artifact read or new runtime module.

Inspected source: D2 actions record a sequence/chain, exact request and contemporaneous observation; D1 worlds hold first-worker SDK request receipts and final revision evidence. Original `planner/replayability.ts` supplies exact-context/UNOBSERVED principles, not a prefix simulator. Worlds omit run STOP, full provider messages, raw prompts and archived baseline/files. In the mixed trace, the first accepted batch advances to a snapshot showing B1 while A/C/D remain busy; finishing all four at once would leak future evidence. Preserve that captured order, not sorted revision timestamps.

## Public interface and matching

`openHistoricalReplay(file, trustedReceipt, context)` reads through `readTreeWorld`, validates immutable action history, privately owns the frozen world, and returns a frozen session with synchronous `observe()` and `step(request, initialRequestHashes)` methods. Pure `validateExplorationAction` remains the legality gate. The session never exposes its full world, future action, total future action count, private notes, summaries, final board or usage before completion. Views/results are copied and frozen; rejected steps do not advance or alter the visible prefix.

View shape: `{schemaVersion:1,status,source,acceptedActions,observation,feedback,completion,reason,limitations}`. `acceptedActions` counts only consumed actions. READY exposes the current captured observation; UNOBSERVED import and COMPLETED have no action observation. Exact step returns `{status:"OBSERVED_EXACT",view}`; refused step returns `{status:"UNOBSERVED"|"INVALID_ACTION",reason,view}`. Completed diagnostics contain coarse `outcomes`, `recordedChampion`, `usage` and `historicalOnly:true`; prior feedback contains branch/head facts only.

Required context, matched exactly: `{schemaVersion:1, runId, treeId, taskSha256, runtimeSha256, policySha256, baselineSha256, checksSha256}`. A missing or changed context/history support returns `UNOBSERVED` with no observation or outcome. A missing/wrong external receipt or inconsistent/tampered anchored history refuses import; never reinterpret that as a model failure.

For each CONTINUE/BATCH target, caller supplies one ordered `{revisionUid, sha256}` in `initialRequestHashes`. UID is tree/branch/next-index. SHA-256 commits to exactly the recorded first worker SDK input projection: `scope`, `promptSha256`, `promptBytes`, `cwd`, ordered `tools`, `configuredProvider`, `configuredModel`, `configuredThinking`. `promptSubmitted` and provider-message markers are excluded from candidate input hashes. An actual first SDK invocation must nevertheless have been recorded to supply a historical outcome. Missing/changed projection or witness means `UNOBSERVED`; no later input or outcome is guessed. STOP branch has no discovery input and requires an empty witness list.

Legal requests must additionally equal the next recorded request byte-for-byte under canonical JSON, including action type and target order. A different legal batch, single expansion, context or ordering is `UNOBSERVED`, not zero reward, failure or an invented alternate trajectory. A malformed/controller-illegal request is `INVALID_ACTION`. Both leave the prefix unchanged. Hashes match known initial SDK inputs only; null recorded configuration stays explicitly unspecified, and complete provider/tool/retry equivalence remains unproved.

On `OBSERVED_EXACT`, advance one recorded action. The next captured observation determines which completed heads become visible. Feedback contains only coarse recorded revision/check/review facts for already revealed, previously admitted revisions; no worker/private-memory prose, prompts or newly authorized solution. Validate action/observation/chain hashes, world/task/policy/check/baseline/assignment identity, own-parent/action revision bindings, and causality of revealed heads. Never show a head before its expansion admission. Retain the actual ACTIVE/busy/finished distinctions rather than recomputing controller decisions.

After all tree actions are consumed, return `COMPLETED` with historical terminal outcomes, recorded selection and recorded tree usage. This is recorded evidence, not fresh PASS+ACCEPT authorization or an exported champion. Do not manufacture a final action observation or run STOP; those receipts are absent from immutable worlds. An extra step is `UNOBSERVED`. D1 worlds without actions remain unsupported.

CLI in the same script: `node pi_swarm.mjs --replay WORLD_JSON INPUT_JSON OUTPUT_JSON`. Input: `{schemaVersion:1, receipt, context, steps:[{request,initialRequestHashes}]}`. Persist observed transitions and final visible view, stop at first non-exact step, refuse output overwrite, and bypass dotenv/SDK/model/Docker/live-artifact initialization. Success exit 0 means all requested steps were exactly supported (an empty list is a valid prefix inspection); incomplete support/invalid actions exit 1 with a report. Import/input-integrity failures refuse without fabricating replay results. Existing normal CLI and scoreboard retain behavior.

## Acceptance gates

| ID | Observable criterion | Independent expected source |
| --- | --- | --- |
| R1 | Initial view has four seeds and no future results. Exact initial batch reveals only completed heads in the next captured snapshot; full trace advances through seven actions and reaches recorded mixed outcomes. Demonstrate missing replay seam RED on unchanged D2 first. | Anchored D2 CLI world, literal mixed lifecycle and its captured action prefixes. |
| R2 | Same D2 legality gate; valid different actions/order/batch grouping and missing/changed world or initial SDK context are UNOBSERVED with byte-identical prefix. Illegal actions are distinct INVALID_ACTION. | Literal legal seed actions, externally encoded first-input hashes and explicit mismatches. |
| R3 | Wrong receipt, tampering, broken action chains, foreign/stale lineage or future-head injection refuse; D1 history remains unsupported. Copies cannot alter later views. | Independent file/canonical hashes, source receipt, mutated negative controls and captured prefixes. |
| R4 | No future heads/approval/private prose/final selection/usage before recorded revelation; each shown head was admitted earlier. No fabricated final observation/run STOP or current solution authority. | Known source head schedule and withheld marker controls; completion labelled historical. |
| R5 | CLI produces an inspectable prefix/full replay report, stops on unsupported action, refuses overwrite and works with SDK/Docker disabled and historical artifact paths unavailable. | Actual subprocess with invalid SDK path, no tool/provider calls and unchanged source files. |
| R6 | Normal runtime SDK inputs, lifecycle, memory, scoreboard, request/world integrity and cost distinctions retain contracts. | D1/D2 and relevant existing offline regressions; actual baseline/final 13-request parity. |

## Work order and gates

1. Freeze this contract; one initial prefix acceptance RED before runtime edits.
2. Implement minimal import/step visibility slice, then context/refusal/causality controls vertically.
3. Add CLI after the public seam works; validate no live execution and exact-prefix reporting.
4. Run named acceptance/regressions and actual request parity, materialize non-Git scoped diff, independent Spec/Standards review, reconcile criteria and classifications.

Stage: **coherent, frozen implementation basis**. Areas included **3 of 9 — Code, Runtime, Verification**. Intent/System/Change are combined here; Product/Delivery/Operations expansion is outside D3. One compact contract suffices. The exact-trace limitation is an explicit boundary, not arbitrary counterfactual support. D4–D5 are unstarted.

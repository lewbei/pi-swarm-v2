# Ordinary four-branch task: verified on this case

**Result: PASS.** One ordinary Pi SDK/DiffusionGemma run solved the existing merge-intervals task. All four branches finished before the coordinator selected **T1/A1**. Its exact final artifact had executable **PASS 116/116 + fresh ACCEPT**, and the exported champion independently passed **116/116** Docker checks.

Invocation elapsed: **14.599 seconds**, measured by the launcher; `run.json` timestamps span **14.394 seconds**. Reported cost: **$0, user-confirmed free NVIDIA NIM access**. No general reliability, comparative speed or safety claim follows from this one task.

## Execution

- Actual SDK: `@earendil-works/pi-coding-agent` **1.0.0**.
- Planner, every worker attempt and every verifier: provider `nvidia-diffusiongemma`, model `google/diffusiongemma-26b-a4b-it`.
- Four independent branch loops; default maximum 2 trees, 3 expansions per branch and 1 stagnant expansion. T1 produced a verified champion, so no second tree ran.
- Ordinary production prompts and model-chosen tools. No forced memory use, preflight, request pacing, injected failure, scripted tool callback, artifact intervention or named tool selection.
- The development observer records actual SDK events and provider requests/responses. It delegates prompts and tool execution unchanged. The runtime still requires one script.
- Working directories are workspace copies; they are not OS security sandboxes. Executable checks ran in Docker with network disabled.

The [invocation](live/invocation.json) preserves the command, nonsecret settings and source hashes. Credentials came from `.env`; values were omitted. [run.json](live/run/run.json), [events.jsonl](live/run/events.jsonl), [provider/SDK traces](live/trace/) and [scoreboard](live/scoreboard.txt) retain the actual evidence, including failed attempts.

## Branch outcomes

| Branch | Observed path | Final evidence |
| --- | --- | --- |
| A | A1; first SDK request returned no assistant text, bounded retry recovered in A1 | SOLVED, PASS 116/116 + ACCEPT |
| B | B1 | SOLVED, PASS 116/116 + ACCEPT |
| C | C1: no solution file, FAIL + REJECT; C2 received its own diagnosis and wrote a repair | SOLVED, C2 PASS 116/116 + ACCEPT |
| D | D1 | SOLVED, PASS 116/116 + ACCEPT |

The planner assigned iterative, functional, edge-case-focused and documented approaches in that order. Selection used the first eligible final revision, A1. Zero-based event indices were B terminal 102, A 117, C 130, D 137, final board 138 and the sole champion selection 139. No solved branch was rerun while C repaired.

All five saved revision fingerprints, parent IDs/hashes, executable evidence, complete review snapshots and actual verifier responses match their own identities. Each verifier's raw response equals its SDK response; accepted reviewers received the original task, full current solution and current PASS evidence. The original baseline and trusted checks were unchanged. Root inspection and independent read-only review agree.

## Memory and scoreboard

**Automatic parent feedback was used.** C2's receipt supplied exactly C1's private episode and its diagnosis; the exact episode bytes appear in C2's actual provider requests. C1's private summary was omitted as `private_info_not_requested`, and A/B/D histories were omitted.

**No native memory tools were called.** There were zero `memory_remember`, `memory_recall` and `memory_forget` calls. They are optional in ordinary execution; this does not violate acceptance or prove spontaneous tool use.

Saved memory contains **14 records**: 10 private unverified records and 4 global verified facts. The report also retains 5 diagnostic observations and 4 verified solution candidates. Every record/content hash and its single creation event agree; promoted facts bind their accepted final source and evidence hashes. C1's failed claims were not promoted. Global facts assert exact task/artifact/check acceptance, not correctness of every worker summary. Memory is run-local; cross-run recall and later-tree planner retrieval were not exercised.

## Measurements

| Measurement | Observed |
| --- | ---: |
| Invocation elapsed | 14.599s |
| Attempts, including recovered failure | 12 |
| Successful attempts | 11 |
| Provider requests | 26 |
| Actual native tool starts | 15 |
| Input tokens | 62,420 |
| Output tokens | 4,365 |
| Total tokens | 66,785 |
| Cost assumption | $0, user-confirmed free NIM access |

Every request has a raw provider usage record; sums match the SDK totals, including A's unsuccessful attempt. Raw NIM records contain prompt/completion/total tokens only. Cache and reasoning breakdowns are **null with an explicit reason** in [verification-summary.json](verification-summary.json); raw SDK zero defaults are retained separately and are not measured breakdowns. Provider pricing was not measured.

## Independent champion check and source preservation

[Docker replay](live/champion-replay.json): exit 0, **PASS 116/116**, unchanged champion/check hashes before and after. It used the existing pinned image, network disabled and read-only artifact/check mounts.

- Runtime SHA256: `558eecb1332955a0dd6892845a12754308ee55ce727ea406be8be877c92d960f`
- Original baseline fingerprint: `2260e316e93b0e58bb84a6ffd7d10255d12ec657478bf2da4f63eba189a1a4b4`
- Trusted-check fingerprint: `800f53d1626b94904d5b7d3c2024360da0955bae8791126bdab5bb7c0cc29a70`
- Champion fingerprint: `f49ecef670afa54c569454f15c069c662bca47574c6b889111e1b41dce20b2c1`

The current runtime, old faulting adapter, original task and evaluator match their before snapshots byte-for-byte. The new observer and its offline test match their frozen ready/launch hashes. Diff review found only development tracing/tests, evidence and this plan/report work; no runtime feature or original-folder edit.

## Supporting checks

The old adapter deliberately failed the new workspace-preservation test (1 fail/1 pass), proving it unsuitable for an ordinary run. The new observation-only adapter passed both installed-SDK offline cases before execution: unchanged workspace/reply/payload hook, and actual native write/result delivery. Final direct runs again passed observer 2/2 and existing protocol 2/2; no network/model request was made by those tests. Logs: [observer RED](observer-old-adapter-red.txt), [initial GREEN](observer-green.txt), [observer final](observer-final.txt), [protocol final](protocol-final.txt).

Preparation exposed a supporting test defect: its injected fetch shim overwrote the observer's payload hook. The smallest caller correction used the SDK's public session hook, then the correct RED and GREEN were rerun; runtime unchanged. The initial setup failure is retained. A later root test invocation omitted the explicitly required SDK-entry environment variable; the fail-fast log is retained and corrected direct invocations passed. Neither is a runtime defect. The combined `node --test` invocation reports file-level results, so the four-case claim uses the direct named-subtest logs.

Reinspect saved evidence without a hosted call:

```sh
python reports/2026-10-05-ordinary-task-live/inspect-run.py
```

## Classification and acceptance reconciliation

| Observation | Classification | Contract result |
| --- | --- | --- |
| A1 empty reply recovered by bounded retry | Safely handled external failure | Exact final PASS + ACCEPT preserved |
| C1 returned read-shaped text without a native call | Safely handled external protocol/model failure | No file operation fabricated; checks/review rejected it; C2 repaired |
| C1 evidence excluded; C2 own feedback supplied; all-terminal selection | Expected behavior | PASS |
| No explicit memory tool call | Expected optional behavior | PASS; spontaneous use unverified |
| Supporting payload-hook test mistake | Related supporting test defect, fixed | RED/GREEN repeated against actual interface |
| Root invocation missing SDK-entry setting | Corrected execution setup error | Required-setting guard worked; direct checks passed |

Normal execution, branch evidence, finalization, champion, memory and reporting acceptance all pass for this saved case. **No unresolved runtime defect was identified.** T2 behavior, spontaneous native memory-tool use, exact whitespace-tag compatibility and speed/safety superiority remain outside the evidence. Earlier diagnostic failures retain their original status. No second live run or next feature was started.

# Live worker repair comparison

## Decision

**Negative result: neither arm repaired the bug. Retain the current default.** The candidate worker instruction and facts-first feedback did not produce a verified repair in this fixed pair. Delivery/control checks passed; successful repair did not. The prior full judge candidate's failed adoption gate remains closed and unchanged.

This experiment tests one archived interval task with the same deliberately false syntax diagnosis. It does not demonstrate general reliability, causal prompt benefit, faster useful work, safety superiority or a full live four-worker swarm. Planner, C1 and A/B/D were disclosed scripted controls; only each C2 repair worker and its fresh verifier used hosted DiffusionGemma through the actual installed Pi SDK.

## Results

| Observed C2 outcome | Current worker/feedback | Worker-only candidate |
|---|---|---|
| Worker session completion | SUCCEEDED | SUCCEEDED |
| Actual original trusted check | FAIL, explicit 9 canonical output | FAIL, same assertion |
| Fresh verifier | UNKNOWN after two malformed responses | Valid exact-revision REJECT |
| Branch end | FAILED: verifier protocol failure | STAGNATED: repeated FAIL/REJECT |
| Verified repair / champion | No / none | No / none |
| Verified-memory entries | 0 | 0 |

`SUCCEEDED` here means the worker session completed; it does not certify code correctness. All four branch-end events preceded evidence-board finalization. Both runs ended `NO_VERIFIED_CHAMPION` with stop reason `maximum_trees_reached`; no unsafe fallback was selected.

### Actual smallest failure and cause

The read-only, network-disabled, pinned Docker diagnosis compiled and imported all three sources, then actually executed the touching case:

```text
subtract_intervals([[0, 2]], [[2, 4]])
expected: [(0, 2)]
baseline, current C2, candidate C2: [(0, 2), (0, 2)]
```

All sources are syntax-valid. The original and both C2 versions preserve this faulty no-overlap path:

```python
if r_end <= start or r_start >= end:
    return [(start, end)] + subtract_recursive(interval, removed_list[1:])
```

It emits the unchanged interval and then recurses on that same interval, emitting it again. The executable ASTs of all three complete sources are identical after stripping docstrings, comments and location metadata. Current changed docstrings/comments; candidate changed comments and `answer.txt`. Neither repaired the executable logic. Exact captured diagnostic execution is in `diagnosis-execution.json`; full trusted-check evidence is in each `live/<arm>/out/run.json`.

Both workers repeated the false syntax explanation and claimed the included tests passed or were verified. Native activity shows file tools only, and the recorded check contradicts their correctness claim. Neither named an executed test command; this report does not invent one. The common verifier also supplied false syntax explanations. Candidate's valid REJECT is an observed correct rejection, not a grounded diagnosis.

## Provenance and controls

- Acceptance/expected controls were saved in `CONTRACT.md` before new tests or provider calls. Input/source/check/SDK identities were saved in create-only `frozen.json` before the fixed current-then-candidate pair. No replacement samples or semantic reruns were taken.
- Both arms inherited artifact `0857fa7767f006d16671328612c4a67897865499733c2cca954883de273bbd59` and trusted-check fingerprint `4d87b3eb6475b17793703a3de1fd1d2661dd3ae93451abeef9d3ff3508e5afa0`.
- Both received the same original task, assignment, FAIL observation and verbatim false blocker. Only the isolated worker instruction and bounded diagnosis labels/order differed. The verifier/controller/memory/checking code is unchanged.
- All five hosted session first-user inputs equal their controller prompt receipts exactly. All twelve observed native stream requests were live, HTTP 200 and had no offline transport receipt. Actual model: `google/diffusiongemma-26b-a4b-it`, provider `nvidia-diffusiongemma`, API `openai-completions`, SDK 1.0.0, thinking `medium`.
- Native worker tool declarations/settings match. The SDK system prompts differ only in each arm's working directory. The common current verifier has no tools; its target identity/hash correctly differs with the new artifact.
- Authenticated C1 parent diagnosis was supplied automatically to the exact C2, with no shared or sibling private history. Neither worker called a memory tool. This establishes automatic parent feedback delivery, not spontaneous recall benefit.
- Nine synthetic control sessions per arm made no hosted requests and have no measured model usage. A/B/D were intentionally FAILED and ineligible; their readable artifacts were actually checked/reviewed for diagnostics.
- Current C2 artifact: `58a0d5f1be3f402698156338398f0fff37ed6cb3595627e580e382e3c01029be`. Candidate C2: `0ebd6c48b67e0c208126a72ef20fecde9c041096b05b4759c6801c66700e21fc`. Source, check and review identities match these exact artifacts.
- All 13 frozen files, installed SDK distribution, original workspace and trusted checks passed the post-run hash audit. The runtime default remains `fea8cd10147aec3f28ed5450b08b622fe3d473398f66771e66735ffcf90c10d3`; the earlier full candidate remains `a588cb056e3d863c7d37b60b4300a7d2bc04e627cc5d448ec97ea5179ee57fcf`.

Machine inspection: `node reports/2026-10-06-worker-repair/inspect.mjs` passed, with results saved create-only in `inspection.json`. It is a post-run control audit; it does not assume or grade every model explanation as true.

## Checks and supporting reviews

- New bridge tests: **2/2 PASS**, covering four offline public CLI runs through the real installed SDK and actual Docker. Programmed offline read/write repair passes 260/260 and exact review in both arms. Stale and exhausted malformed approvals remain UNKNOWN, FAILED, ineligible and outside verified memory. These programmed repairs prove wiring, not model benefit.
- Existing coordinator/private-memory/verifier-diagnosis regressions: **70 substantive checks PASS**. Initial usage-test import failed because root omitted its required SDK environment path; its existing guard rejected the bad invocation before tests/calls. The original output remains in `existing-regressions.tap`.
- Corrected usage file: **PASS**, with all nine offline native-SDK usage cases preserved under `existing-usage/`; file-level TAP output is `existing-usage.tap`. No code fix or overwrite of the initial failure was made. See `regression-invocation.md`.
- Independent read-only controls/Spec review before calls: PASS. Independent post-run provenance/behavior and resource audits: PASS, with no supporting harness defect found to explain the failed repairs. Full handoff findings are saved in `REVIEWS.json`.
- Production runtime, README and prior reports were not edited. The isolated runtime diff has two intended chunks: one worker instruction, plus diagnosis labels/order. All new files are supporting experiment/inspection evidence.

## Measurements

| Measurement | Current | Candidate | Pair |
|---|---:|---:|---:|
| Native measured input tokens | 32,727 | 18,918 | 51,645 |
| Native measured output tokens | 5,176 | 1,472 | 6,648 |
| Native measured total tokens | 37,903 | 20,390 | 58,293 |
| Live SDK session attempts | 3 | 2 | 5 |
| Observed hosted stream invocations | 7 | 5 | 12 |
| Tool starts / failed results | 6 / 3 | 3 / 0 | 9 / 3 |
| SDK attempt elapsed sum | 15.842 s | 13.081 s | 28.923 s |
| CLI process elapsed | 18.627 s | 15.937 s | 34.564 s summed |
| Hosted-role billing assumption | $0 | $0 | $0 |

Cost is **$0 under the user's confirmed free NVIDIA NIM access**, not measured provider pricing. Native positive usage is complete for the hosted roles. Overall `run.json` totals/cost remain `null` because synthetic controls are not measured model work; their positive subtotals agree with the hosted totals above. Do not interpret synthetic/SDK default zero metadata as free measured model usage.

All observed responses were HTTP 200 and no SDK automatic retry events were recorded. Internal HTTP transport retry counts remain unverified. Each worker had one C2 attempt; current verifier used exactly the existing one format-recovery attempt. A stream invocation is not the same thing as a worker attempt or an independently counted HTTP request. Lower observed candidate resource use, with both repairs failing and unequal realized attempts/tokens, does not demonstrate faster useful work or a budget-matched advantage.

## Classification

| Observation | Classification and effect |
|---|---|
| Both generated C2 solutions retain duplication | **Blocking defect in generated task artifacts:** violates canonical output and prevents a verified repair; not a demonstrated controller defect |
| Worker/verifier false syntax explanations and unsupported test-success claims | **Known limitation:** model grounding/repair failed in this case; supplied labels did not establish benefit |
| Current malformed write, two mismatched edits | **Safely handled external failures:** native tools rejected them; later successful write still preserved the bug |
| Current verifier twice omitted the EVIDENCE colon | **Safely handled external failure:** bounded format recovery exhausted, UNKNOWN review and FAILED branch, no authority |
| Candidate repeated FAIL/REJECT becomes STAGNATED | **Expected behavior:** comments/new IDs do not count as progress |
| Scripted A/B/D failures and conservative aggregate usage | **Expected behavior** under the disclosed probe controls |
| Initial missing SDK test-path invocation | **Related test-invocation defect, corrected:** original failure preserved, correct invocation passed; no runtime patch |
| General repair benefit, causal superiority, full live swarm and HTTP retry counts | **Unverified observations/claims:** outside this pair's demonstrated evidence |

The experiment is complete with a negative result. No unresolved controller defect was demonstrated. A successful repair or prompt benefit must not be claimed. The working directories remain separate copies, not OS security sandboxes. Default adoption is unchanged; testing a different diagnosis or prompt would require a new, independently specified comparison.

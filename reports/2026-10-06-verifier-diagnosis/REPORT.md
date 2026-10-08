# Verifier repair diagnosis — completed verification

**The requested instruction and feedback mechanics are verified. The live diagnosis comparison is negative: DiffusionGemma still misdiagnosed this case.** No claim of better repair success, speed or safety follows from these tests.

## Change and preserved behavior

Added one instruction at [pi_swarm.mjs:2436](../../pi_swarm.mjs#L2436): failing checks should yield a concise, source-supported existing `BLOCKER` with the requirement, relevant source condition, cause and minimal repair target. Unknown causes must remain undetermined. Source-derived examples must be labeled reasoning, not executed tests.

The existing protected parent diagnosis already delivers blockers to that branch's next worker. No change to worker/planner prompts, parser fields, tools, retries, tree/branch lifecycle, memory authority or acceptance. A champion still requires fresh executable PASS and exact artifact-bound ACCEPT. Supporting fixtures/reports do not add a runtime dependency; the single runtime remains `pi_swarm.mjs`.

| Version | SHA256 |
| --- | --- |
| Before | `eed543d4fddf5e2394de171da1dfe82a32e41444f0e1feb3b7ad66b9eeb2b3ef` |
| After | `fea8cd10147aec3f28ed5450b08b622fe3d473398f66771e66735ffcf90c10d3` |

[Runtime diff](runtime.diff) contains exactly one added line. [Scoped diff](scoped.diff) includes only that change and its README/feature documentation. The [historical preservation check](historical-preservation.json) checked all 8,144 previously frozen files: only the three authorized living paths changed; historical reports, examples, existing tests and the symlink are intact. Previous reports remain evidence for their original version.

## Acceptance evidence

| Gate | Result | Evidence and boundary |
| --- | --- | --- |
| V1–V2 | PASS for requested instruction | New instruction explicitly requests supported cause/repair, unknown fallback and honest reasoning. Model compliance is separately tested below, with a negative result. |
| V3 | PASS | Existing authority/recovery contracts pass unchanged; unknown cause and legacy `BLOCKER: None` remain valid rejection formats. No invented success or extra verification calls. |
| V4 | PASS | [Baseline RED](tracer-red.tap) fails the new diagnosis requirement; [GREEN](tracer-green.tap) and [three final CLI cases](final-cases.tap) pass. |
| V5 | Verification complete; live quality negative | [730 configured current regressions](current-regression-configured.tap), separate [reviews](REVIEWS.md), and the original-input live pair below. |

**733 current swarm tests pass, zero fail or skip:** 730 existing cases plus three new acceptance cases. These are actual named TAP results, not file wrappers. The new cases use actual isolated Docker checks and a deterministic external SDK mock:

1. A1 fails the independently worked touching-boundary check. Its concrete blocker and inherited file reach exact-parent A2. A2 passes fresh checks8/8, receives fresh exact ACCEPT, and wins after all four branches finish.
2. An explicitly undetermined cause preserves failing evidence; A2 remains rejected and the branch stagnates. A separately verified sibling wins.
3. Legacy empty-blocker REJECT remains valid, gets no format recovery, and cannot authorize the failing branch. Again only a separately verified sibling wins.

Each case uses 11 scripted SDK calls: one planner, five workers and five independent reviews. No sibling receives A's private blocker. The fixture supplies a known repair; it proves prompt/feedback/check/selection mechanics, **not real model discovery or repair ability**. Retained case artifacts are in [final-cases](final-cases/).

## Real DiffusionGemma comparison

Two independent fresh Pi SDK 1.0.0 sessions reviewed the same archived T1/C/C1 artifact with no tools, extensions, skills or context files. Both used actual provider `nvidia-diffusiongemma`, model `google/diffusiongemma-26b-a4b-it`, medium thinking and identical SDK settings/system prompt. The after prompt adds only the generic instruction. Original TASK, check evidence, full artifact and worker summary are byte-identical; **no expected diagnosis or repair hint was supplied**. [Frozen inputs](frozen-pair.json), [grading rubric](live-grading-rubric.md), [before response](live-pair/before.json), [after response](live-pair-completion/after.json).

One prompt was submitted per arm and one provider invocation was observed per arm. Neither response was rerun for a better result. A local settings-comparison failure stopped the first after setup before submission; [bounded completion evidence](frozen-completion.json) proves zero original after requests and preserves the first before response. The completed after setup is labeled setup attempt2, submitted prompt attempt1. Native SDK payload callbacks confirm exact inputs; they are not HTTP wire acknowledgments. HTTP transport retry counts remain unmeasured. No SDK retry event or tool activity was observed.

| Observation | Before | After |
| --- | --- | --- |
| Raw decision | REJECT, matching trusted FAIL | REJECT, matching trusted FAIL |
| Diagnosis | Invented syntax errors; misses duplicate emission | Invented syntax errors; misses duplicate emission |
| Repair target | No valid duplication repair | Remove a valid bracket: unsupported and harmful suggestion |
| Identity format | Misspells `ARTIFACT_SHA256` as `ARTI_SHA256` | Misspells it as `ARTIFACTSHA256` |
| Actual parser result | UNKNOWN / formatError | UNKNOWN / formatError |
| Measured native tokens | 5,079 | 5,235 |
| Session elapsed | 17,314ms | 5,893ms |

The real cause is the no-overlap return in `subtract_recursive`, source lines45–46: it emits the unchanged interval and recursively processes that same interval again. This source trace is reasoning, not a newly executed candidate test. [Python syntax inspection](source-syntax-evidence.json) establishes that the claimed bracket syntax failures are false; candidate code was not executed by that inspection.

Both arms fail the same five combined diagnosis grading criteria. Their check citations are supported and their raw rejection is correct, but their source explanation, repair advice and exact identity are unsupported. [Actual parser inspection](before-parser-evidence.json), [after parser inspection](after-parser-evidence.json), and independent review agree. Comma-separated identity fields are supported; the after typo causes its rejection. The failing checks remain ineligible regardless of model claims. This isolated comparison does **not** run production format recovery or another real worker repair.

Native usage totals **10,314 tokens**; source is actual positive provider usage, not zero-default SDK pricing. Cost is **$0 under the user's confirmed free NVIDIA NIM billing assumption**, not measured provider pricing. The preserved unsubmitted setup adds8ms and zero provider invocations; total observed session/setup time is23,215ms. Fixed order, setup interruption and one artifact preclude a causal or general performance conclusion. Hypothesis of better diagnosis from this instruction: **Not enough evidence; this one-case result showed no improvement.**

## Failures, anomalies and limits

| Classification | Observation | Disposition |
| --- | --- | --- |
| Related defect, resolved | Root omitted the explicit SDK path in the first test invocation; eight files refused startup. | Preserve [failed setup TAP](current-regression.tap); corrected runner validates/pins SDK before spawn and all730 cases pass. No runtime patch. |
| Related defect, resolved | Supporting helper compared raw undefined-valued settings with JSON-persisted settings. | Actual-SDK RED2/3→GREEN3/3; seven snapshot/completion controls pass. Local evidence normalization changes no SDK configuration. [Failure analysis](HARNESS-FAILURES.md), [helper diff](completion-helper.diff), [proof](completion-proof.json). |
| Safely handled external failure | Both captured model replies have invalid exact identity. | Actual parser detects format error; trusted FAIL cannot become a champion. Production recovery outcome for these exact replies is unverified, not claimed. |
| Known limitation | Both live replies provide false source diagnoses; after proposes an incorrect edit. | Stronger instructions do not guarantee accurate model diagnosis. Live improvement and downstream repair benefit remain unproven. |
| Expected behavior | Unknown-cause/empty-blocker faulty fixture branches stagnate. | Valid rejections retain failed check evidence; no protocol failure or success is fabricated. |
| Safely handled external failure | One read-only shell call encountered a transient container mount error during Docker tests. | The next read succeeded; no artifact or acceptance behavior changed. |

**No unresolved blocking or related defect was found in the scoped runtime change.** The material live diagnosis limitation is explicit above. The supporting helper failures were reproduced and fixed locally before completion; their original logs remain. Baseline RED is an expected new-requirement failure, not proof that the old controller was broken. Working copies remain separate directories, not OS security sandboxes.

## Completion

V1–V5 scoped implementation and verification are complete, with negative live quality evidence retained. Separate Spec and Standards reviews found no unrelated runtime changes. The earlier negative benefit pilot stays closed. Further diagnosis optimization is not demonstrated or silently included in this change.

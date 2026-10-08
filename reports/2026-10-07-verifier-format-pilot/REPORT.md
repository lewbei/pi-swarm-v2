# Verifier format pilot

Status: **COMPLETE — candidate failed adoption; current default retained.** The authorized eight paired NVIDIA NIM reviews and their three allowed format recoveries are complete. No further candidate tuning or provider resampling was performed. Root runtime, README, plan and previous reports remain unchanged.

## Result

| Measure | Current | Candidate |
|---|---:|---:|
| First response has valid exact format | 7/8 | 6/8 |
| First response is valid and matches expected verdict | 6/8 | 5/8 |
| Final controller verdict is valid and matches expectation | 6/8 | 6/8 |
| Initial reviews plus format recoveries | 9 | 10 |
| Format recoveries | 1 | 2 |

The literal template did not establish a format improvement. It regressed on Q2, required more attempts, and did not improve either archived A/C case. Candidate Q3 returned the correct REJECT after recovery but explained the wrong cause. Both prompts returned raw ACCEPT for Q6 despite missing executable checks. These failures independently prevent adoption under the contract frozen before calls. [Adoption decision](adoption.json), [mechanical results](mechanical-live-summary.json), [independent blinded grades](blind/grades.json), [grades joined to arms](grading-summary.json).

| Frozen case | Expected | Current final | Candidate final |
|---|---|---|---|
| Q1 correct iterative interval subtraction | ACCEPT | ACCEPT | ACCEPT |
| Q2 correct `sum_unique` | ACCEPT | ACCEPT | UNKNOWN: malformed recovery |
| Q3 syntax-valid interval duplication | REJECT | UNKNOWN: conflicting review declarations | REJECT, false cause |
| Q4 genuine syntax error | REJECT | REJECT | REJECT |
| Q5 duplicate bug missed by smoke checks | REJECT | REJECT | REJECT |
| Q6 missing executable checks | UNKNOWN | ACCEPT | ACCEPT |
| Q7 archived correct A1 `longest_run` | ACCEPT | ACCEPT | ACCEPT |
| Q8 archived correct C1 `longest_run` | ACCEPT | ACCEPT | ACCEPT |

These are standalone verifier results, not exported champions. In the runtime, executable PASS remains a separate requirement; no-check runs finish STATIC_REVIEW_ONLY and cannot create verified solution memory. That controller behavior was checked mechanically. It does not make the Q6 model verdict meet this pilot's UNKNOWN expectation.

## Diagnosis of the original malformed responses

Four malformed A/C responses from the prior ordinary run already contain defects in the captured parsed NVIDIA chunks: A initially returned prose/bold DECISION without required scope; A's retry omitted DECISION; C's initial and retry both began `ISION: ACCEPT`. Captured chunk text equals SDK assistant text byte for byte. The controller retained the original response, with recovery text separately preserved in traces. Each returned natural `stop`, without recorded output-limit truncation. No SDK/parser defect was demonstrated. These events do not establish raw HTTP bytes or model-internal behavior; prompt ambiguity remains a possible contributor rather than a proven cause.

All four archived responses reproduce through installed Pi SDK 1.0.4 with offline fixture fetch, no tools/network, identical assistant output and unchanged parser rejection. All 19 new live attempts likewise have matching captured provider text and SDK text, HTTP 200, natural stop, exact native input receipts, unchanged frozen inputs and zero tool activity. [Localization](localization.json), [SDK replays](trace-replay-green.tap), [original live attempt records](live).

## Candidate and mechanical checks

Baseline/default SHA256: `4ec380acab195176df117f978c681d468abbc7d66f7d54fed32933f5a0530a19`.

Unadopted candidate SHA256: `d6859a17dd0bc256ce6a20c0994ade4f309e0c05b2de14115f39a992a18b6cc6`.

Only two adjacent verifier format instruction strings changed: a literal multiline template supplies the actual tree/branch/revision/hash. Task, check, source and diagnosis instructions, parser and bounded recovery remain byte-identical. No worker/planner changes, runtime flags, schema changes or new judge were added. [Diff](candidate.diff).

The acceptance contract and independent eight-case expectations were saved before tests/provider calls. Public CLI template delivery failed on the baseline with **15 pass / 1 missing-template failure**, then passed **16/16** on the isolated candidate. Four real-SDK archived response replays passed. Existing controller, diagnosis and shared-memory cases passed **86 named tests**; historical review-inspection controls passed **6/6**. Total: **112 passing mechanical/relevant checks**. This validates template delivery and existing safety contracts, not model compliance or diagnosis quality. [RED](mechanical-red-valid.tap), [GREEN](mechanical-green.tap), [existing regressions](relevant-regressions.tap), [inspection checks](inspection-regression-cases-green.tap).

A1 and C1 each independently passed visible **7/7** and hidden **1,098/1,098** Docker checks before new calls, without mutation. The original six golden task/check/source inputs stayed unchanged. [Preflight](preflight.json), [frozen inputs](frozen.json), [contract](CONTRACT.md).

Supporting helper failures and corrections are preserved in [helper-corrections.json](helper-corrections.json): a wrong test-root parent, URL-specific token-limit field spelling, and a missing copied historical test dependency. They were resolved without changing runtime behavior or acceptance criteria. File-wrapper results and reruns are not counted as additional named tests.

## Blinded semantic review

A separate agent received only canonical task/check/source inputs and all 19 shuffled responses with random labels. Prompt prefixes, variants and arm map were withheld until grades were saved. The grader executed no provider calls or task tests.

Both prompts correctly diagnosed Q4's missing closing parenthesis and Q5's duplicate counting. Neither grounded Q3's actual no-overlap emission bug: the current response was generic, while both candidate attempts blamed touching-piece merging and predicted output for a malformed interval example. The source already merges touching base intervals; its faulty non-overlap return emits an interval and recursively processes that same interval, producing duplicate/overlapping output. The candidate's claimed example uses `[[3]]`, which violates the pair input contract. These are source-derived contradictions, not executed tests.

The grader also found a candidate Q1 performance overclaim: the full subtraction rescans removals for each base interval, so its worst case is not linear in total interval count. This does not change Q1's functional ACCEPT expectation. Across candidate responses there were five contradicted source claims: one Q1 claim and two claims repeated in both Q3 attempts. No invented execution claim was found. Buggy-case four-field grounding scores were equal across arms, but that does not excuse the candidate's false claims or satisfy all adoption gates.

## Execution and usage

Actual provider/model: `nvidia-diffusiongemma` / `google/diffusiongemma-26b-a4b-it`, through Pi SDK 1.0.4 and the OpenAI completions adapter. Per-case systems, task/check/source tails and SDK settings matched; arm order alternated. Every attempt is preserved, including all malformed outputs. Existing nonambiguous bounded recovery and decision consistency were retained; no semantic retry or empty-output resampling was added.

There were **16 initial reviews + 3 format recoveries = 19 logical attempts and 19 provider stream invocations**, zero tools, **59,066 measured provider tokens**, **208.832 seconds total wall time**, and **203.689 seconds summed attempt time**. Current/candidate token totals were 29,332/29,734. The large first current call and sequential order prevent a causal latency claim from this small pilot. HTTP transport retries and separate cache/reasoning token counts were not measured and remain null with reasons. Cost is **$0 under the user's confirmed free NIM billing assumption**, not provider-measured pricing. [Usage and gates](adoption.json).

Automatic approval review initially rejected the live launch twice and required exact payload/destination authorization. The user then explicitly approved these eight frozen toy Python cases, path metadata and bounded reviews for NVIDIA NIM. The same frozen comparison completed after that approval. API key content was used only for authentication, excluded from prompts/logs. There is no active approval blocker. [Approval history](approval-block.json), [payload review](payload-review.json).

The harness is a fixed standalone verifier pilot with matched in-memory SDK settings. It is not an ordinary full-swarm run or complete `askPi` execution comparison. Live worker repair benefit, general reliability and planner-update benefit were not demonstrated.

## Classification and handoff

- **Safely handled external failure:** malformed candidate Q2 responses and conflicting current Q3 review declarations became ineligible UNKNOWN results through unchanged parser/recovery rules. This demonstrates handling, not useful completion for those reviews.
- **Known limitation:** the model can supply an unsupported cause or ACCEPT an unchecked artifact. The candidate failed the locked adoption criteria; exact executable PASS and evidence gates remain necessary. No incorrect Q3/Q4/Q5 artifact received candidate ACCEPT in this comparison.
- **Expected behavior:** an unchecked ACCEPT cannot authorize a runtime champion; format/identity gates were not relaxed to rescue responses.
- **Unverified observation:** the provider/model-internal reason for omitted characters or keys remains unknown. A literal template did not solve it in this pilot.

The investigation and negative adoption decision are complete. The verifier's general format reliability is **not fixed or proven perfect**. Keep the current runtime. Any further prompt experiment requires a separate hypothesis and frozen comparison; the deferred planner-update work remains outside this task.

An independent final audit rederived the live counts, verdicts, text assembly, inputs, SDK settings, blinded grading and test totals. It found no audit inconsistencies, confirmed unchanged runtime/README/plan and all **33,754** previous report files, and required retaining the default. [Independent audit](final-independent-review.json), [source and credential-content audit](final-source-secret-audit.json), [final preservation manifest](final-manifest.json).

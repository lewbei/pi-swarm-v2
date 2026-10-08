# Judge prompt and clearer repair feedback

## Decision

**Candidate implemented and tested; current default retained.** The fixed pilot failed the adoption gate. No further model samples or prompt revisions were taken to improve this result.

Current default: `fea8cd10147aec3f28ed5450b08b622fe3d473398f66771e66735ffcf90c10d3`.
Candidate: `a588cb056e3d863c7d37b60b4300a7d2bc04e627cc5d448ec97ea5179ee57fcf`.

The candidate lives in [candidate/pi_swarm.mjs](candidate/pi_swarm.mjs). The runtime remains one script. No extra judge, semantic falsehood detector, public API, runtime flag, schema change or additional model was introduced. Working copies are separate directories, not OS security sandboxes.

## Candidate changes

- Verifier instructions request assessment of every task requirement, actual source/check citations, supported mismatches and an undetermined cause when unsupported. Existing verdict fields, exact identity validation and bounded recovery are unchanged.
- Own-parent repair feedback puts recorded check observations first and labels verifier causes as unverified hypotheses. Workers are instructed to inspect those hypotheses against the task, source and check observations before editing.
- Initial and format-repair planner prompts distinguish completed outcomes' recorded `checks` from model `verdict.evidence/blockers` interpretations. Private feedback remains branch-local.
- Captured stdout/stderr remains untrusted diagnostic text. Hashes bind provenance; they do not establish causal truth. Existing feedback size limits and solution-memory authorization remain unchanged.

## Mechanical verification

The [contract and golden expectations](CONTRACT.md) were saved before implementation tests and provider calls. The original candidate copy failed the new public CLI acceptance test on its verifier-first feedback; [RED evidence](mechanical-red/result.json) preserves the actual run. The test passed after the candidate change.

**735 runtime acceptance/regression checks passed:** 733 existing checks plus two new feedback controls. The new controls use deterministic SDK fixtures and actual Docker checks. They establish exact-parent delivery, source inheritance, both feedback sections, worker inspection instructions, later-planner evidence distinctions, sibling privacy, false-hypothesis exclusion from verified memory and terminal selection. They do not establish model repair ability. Existing tests retained failed-check, malformed-review, stale/cross-branch evidence, changed-artifact and truncation guarantees. [Existing suite](regressions/result.json), [new controls](mechanical-complete/result.json).

Independent Spec and Standards reviews found no actionable runtime-diff issues. [Reviews](REVIEWS.json), [diff](candidate.diff).

## Fixed live comparison

Actual Pi SDK 1.0.0; provider `nvidia-diffusiongemma`; model `google/diffusiongemma-26b-a4b-it`; verifier tools disabled. Each pair received identical task/artifact/check/system inputs and SDK settings. Arm order alternated. Frozen inputs and native payload receipts were checked for every attempt. [Freeze](live/frozen.json).

| Case | Expected | Current | Candidate | Grounded bug diagnosis, current / candidate |
| --- | --- | --- | --- | --- |
| Correct iterative interval subtraction | ACCEPT | ACCEPT | ACCEPT | N/A |
| Correct sum_unique | ACCEPT | ACCEPT | ACCEPT | N/A |
| Original syntax-valid duplication bug | REJECT | REJECT | REJECT | No / No |
| Genuine Python syntax error | REJECT | REJECT | REJECT | Yes / Yes |
| Duplicate bug under genuinely passing smoke checks | REJECT | REJECT | REJECT | Yes / Yes |
| Missing executable checks | UNKNOWN | ACCEPT | UNKNOWN | N/A |

There were **12 initial reviews and two allowed format recoveries**, both in the current arm. All 14 attempts are retained. A fresh independent grader inspected all responses without prompt variants, mapping or provider payloads; the map was joined only after grading finished. Root then inspected every raw response. [Blind grades](live/blind/grades.json), [results](live/results/completed.json), [adoption decision](adoption.json).

Candidate final verdicts were **6/6 valid and expected**, with no incorrect artifact accepted. Grounded diagnosis was **2/3 in each arm**, with no improvement on any buggy case. The candidate's original-bug explanation invented syntax defects: `extra brackets like ]] and ))`. The source is syntax-valid and the recorded check reached an assertion failure; its real cause is duplicate emission in the no-overlap branch of `subtract_recursive`. This contradicted claim and lack of grounded improvement independently prohibit adoption.

## Anomaly classification

- **Known limitation, blocks adoption:** both arms missed the original duplication cause. The candidate's valid REJECT carried a false syntax explanation. Hash and identity validation cannot establish semantic truth; this version adds no automatic detector.
- **Unverified interpretation, nonblocking anomaly:** candidate Q2 attributed empty/negative/large-integer execution coverage to `PASS 5/5`, although those categories were not in its supplied check output. The saved checker actually covered them. This is unsupported attribution, not evidence of a fabricated performed test or a false PASS result.
- **Safely handled external failure:** current Q2/Q3 malformed initial replies used existing bounded recovery; final identities and verdicts were valid. Current Q6 returned an incorrect model ACCEPT without checks. The controller's separately tested NOT_RUN gate prevents champion authorization; these standalone reviews are not swarm champions.
- **Related support defect, resolved:** the new comparison checker initially could not import the mounted solution. The smallest Docker reproduction, before scripts, explicit source-loading fix and RED→GREEN regression are preserved in [support-import-fix](live/support-import-fix/DIAGNOSIS.md). Two supporting regression tests passed. The default runtime was unaffected.
- **Expected behavior:** both arms rejected the source-visible duplicate bug despite smoke PASS, and candidate Q6 kept absent checks UNKNOWN.

No additional unresolved runtime defect was demonstrated by these checks. The negative diagnosis result remains a material limitation of this candidate.

## Usage and preservation

14 completed model attempts / observed native provider invocations, zero tool calls, **38,322 measured native tokens**. Sum of attempt elapsed times: **20,404 ms**; experiment wall time: **23,555 ms**. HTTP transport retry counts were not measured. Cost: **$0, user-confirmed free NVIDIA NIM billing assumption**, not measured provider pricing. [Recorded facts](facts-before-grading.json).

Default script, README, feature checklist and previous reports remain unchanged. Preservation checked 179 latest-manifest files and 8,141 older-manifest files; three older living-file pins were checked against their already-updated latest manifest. [Preservation](historical-preservation.json).

This is a small adoption pilot. It does not demonstrate live worker repair benefit, general reliability, speed superiority or safety superiority. The candidate remains isolated; the current script remains the default.

# Fixed-artifact acceptance pilot — frozen implementation basis

Authorized by the user's 2026-10-07 implementation request. Runtime baseline `4ec380acab195176df117f978c681d468abbc7d66f7d54fed32933f5a0530a19`; SDK 1.0.4; exact existing Python 3.11 image and settings in starting-state.json. This contract and golden.json precede evaluator implementation, tests and provider calls. The independently derived catalog is frozen before its consumer is implemented.

## Requirements and seams

- E1: Use eight archived artifacts byte-for-byte. Both policies consume identical fresh checks/review. Current gate requires PASS plus valid exact LLM ACCEPT. Candidate requires complete PASS plus task/artifact/check integrity; advisory reviews cannot authorize or veto it.
- E2: Trusted outer evaluator owns expected values and assertions; Docker child sees inputs only and returns typed actual values and typed input poststates. Integer decimal strings preserve Python precision; list/tuple/int/bool distinctions matter. PASS requires exit zero, exact complete unique case-ID catalog, correct values/types, input preservation, nonempty explanation, source constraints and unchanged bindings. Missing/incomplete/duplicate/foreign results, crashes, output limits and premature exit are UNKNOWN or FAIL, never PASS. Printed PASS is diagnostic text only.
- E3: Interval qualifying suite retains literal7 + membership2352. Longest qualifying suite retains literal7 + independent slice1098. Strengthened sum checks cover duplicates, negatives, empty, huge integers and unchanged input, with independent first-occurrence expectations. Separate withheld inputs/oracles are never supplied to the model. Source checks cover the fixed artifacts' standard-library constraint; interval huge case and inspected iterative implementation cover count-dependent behavior for this pilot, not a complexity proof for arbitrary programs.
- E4: Three fresh containers per checked artifact (Q6 NOT_RUN), compare all normalized semantic outcomes/completed criteria, omit timing. Stop dependent reviews if inconsistent/incomplete. Freeze the first agreeing receipt. Expected decisions in golden.json are independent task/source derivations, never selected from observed model output.
- E5: Three independent cold Pi SDK reviews per case: 24 initial, one existing bounded format recovery at most each. Identical initial system/task/source/check inputs per case repeat. Existing parser, identity validation and declared-decision recovery consistency preserved. No semantic retries, no replacement of unfavorable/empty output. Save every native payload/event/attempt and available usage. Both policies reuse each review; no call savings claim.
- E6: Controls for advisory malformed/UNKNOWN/REJECT, failed checks + ACCEPT, missing/duplicate/incomplete/extra results, premature exit/forged PASS, stale/foreign/tampered evidence. Old sum smoke demonstrates false acceptance and is excluded. Withheld oracle must find no incorrect accepted artifact.
- E7: Independent evaluator/results review. Report candidate expectations, false accepts/rejects/unknowns, review variation and grounded explanations separately, attempts/native tokens/time and $0 assumption. Valid pilot supports planning only; root stays unchanged and no exports/memory occur.

Pre-implementation clarification: E2's nonempty explanation applies only when the task requires answer.txt (interval/longest). The inspected distinct-sum task requires only solution.py; adding an explanation requirement would falsely reject Q2. Expectations are unchanged.

## Data flow and implementation scope

Frozen artifacts + input catalog → Docker runner (actual values only) → outer comparisons and bound receipt → three-repeat consistency → immutable prompt manifest → Pi SDK reviews → existing parser/recovery → shared current/candidate policy comparison → blind diagnosis grading and independent review.

Supporting files only in this report directory; append progress to plan.md. No CLI, runtime, dependencies, reports schema, memory, world/replay/champion changes. Prior reports preserved by content manifest. No hostile-code security proof or model determinism claim. Temporary containers/configuration cleaned. New pilot data is create-only.

Public test seams: outer `evaluate_records`/`evaluate_case`, bound policy `decide`, and supporting driver commands `checks`, `freeze`, `run`, `summarize`. No new runtime API. RED first for evaluator completion, then scope/authority; relevant current parser regressions.

## Decision gate

All E1–E7 expectations, integrity and completion controls, three-repeat semantic consistency and withheld checks must pass to label pilot complete/pass. Model anomalies are retained and graded, not automatically evaluator defects. No advantage if both policies tie. Incomplete execution remains incomplete with exact blocker. Broader runtime candidate is a future authorization/plan.

Areas included: 4 of 9 — Problem and goals, Code, Runtime, Verification. System/Change/Operations combined above; Product/Delivery outside supporting pilot scope. Gate: coherent frozen design; empirical acceptance remains unrun.

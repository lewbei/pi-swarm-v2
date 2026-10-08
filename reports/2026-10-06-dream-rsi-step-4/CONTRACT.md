# D4: historical policy action-trace comparison

User asks whether replay was tested/useful, then `next`: authorize D4 only. Starting D3 runtime `35df663a99b45ce1d5d00eed5c42cf18a82fd2f1baf1359d30b97a87ecdd9dfe`, before snapshots and independently anchored world are preserved before tests/code.

## Intent and inspected limit

Give this single-script swarm an inspectable comparison of frozen policy action outputs against its incumbent, without assigning invented outcomes or cheap-success credit to unsupported alternatives. D3 proves repeatable inspection with zero new model calls; live speed/correctness/cost benefit is **not enough evidence**. Exact-history support means every complete supported trace on one world must tie. If meaningful alternative decisions all diverge into UNOBSERVED, replay cannot choose between them; a fresh resource-matched online test is needed. That test and policy improvement/deployment remain outside D4.

The saved D4 requirement calls for incumbent inclusion, fixed success/quality/call-cost criteria, versioned inputs/results and no bonus for useless parallel calls. The smallest supported implementation compares finite JSON action sequences, described explicitly as prescribed policy outputs, not executable/adaptive policies or Dream-RSI fidelity. The original's frozen decisions/replayability distinction and D3's exact support gate constrain this choice. No arbitrary policy code, new runtime module, live scheduling/prompt/tool/check/memory/scoreboard/provider change or hosted run.

## Public contract

`compareHistoricalPolicies(file, trustedReceipt, context, candidates)` returns a frozen schema-1 report. Receipt/context retain D3's exact recorded source identity. Candidates are copied before the first await. Each candidate is exactly `{schemaVersion:1,id,revision,steps:[{request,initialRequestHashes}]}`: nonblank bounded id (max128 UTF-8 bytes), nonnegative safe integer revision, array steps with exact fields. Id/revision pairs are unique; source policy's id/revision pair is reserved for the incumbent. Candidate identity is **separate** from source `context.policySha256`, not a replacement for it.

Each trace is a finite prescribed sequence, selected by its consumed-prefix index. Its requests already bind observations through D2. Hash canonical `{schemaVersion,id,revision,steps}` as `traceSha256`; this is an input identity, not an executable policy or proof of general behavior. Persist the copied trace and hash in its result. No reward or caller-supplied score/quality/usage/status field is accepted.

Build the incumbent internally from the recorded source policy identity, action sequence and known first-input witnesses. Every candidate uses a new isolated replay session through the same D3 gate. Continue until steps end or first refusal. Missing source context/history/SDK support is UNOBSERVED. Illegal actions retain INVALID_ACTION. A valid trace that stops before completion is UNOBSERVED with reason `trace_ended_before_recorded_completion`. Extra steps after completion are UNOBSERVED and lose comparison credit. Unknown/invalid/truncated/extra traces have `score:null` and `measurements:null`, even when a solved head or apparently cheaper prefix is visible. Retain their final prefix for diagnostics. Import/input-integrity failures refuse the comparison rather than fabricate results.

Report shape:

```
{schemaVersion:1,mode:"HISTORICAL_POLICY_COMPARISON",source,criterion,
 traces:[{role:"incumbent"|"candidate",trace,traceSha256,status,reason,
          acceptedActions,finalView,score,measurements}],
 comparison:{conclusion,comparableCandidates,unscoredCandidates},limitations}
```

`status` is COMPLETED only when all supplied steps succeed and the session reaches recorded completion. `source` is the D3 known-context/file/payload identity. The fixed criterion is `{schemaVersion:1,id:"verified-success-then-sdk-attempts",revision:1}` plus a literal definition and its canonical hash. Comparison reports `EQUIVALENT_SUPPORTED_TRACES` when incumbent and at least one candidate have scores; otherwise `NO_COMPARATIVE_EVIDENCE`. Other unsupported candidates remain separately counted. Do not call incumbent the winner because alternatives are unsupported.

## Fixed measurement and credit rule

Only a completed supported trace can score. `score:{verifiedSuccess,recordedSdkAttempts}`: one solution credit iff the **recorded champion** passes the existing exact terminal eligibility gate. Without one, success is0. Quality is the hard PASS+ACCEPT/exact-parent/artifact/check/review/worker/final-branch gate, not prose or number of accepted parallel candidates. No extra quality points for additional branches.

`recordedSdkAttempts` counts all recorded planner + planner-repair + worker + verifier attempt records, including failed attempts and retries. It does **not** use `usage.measuredAttempts` (token-measurement coverage). This effort unit is recorded Pi invocation attempts, not full provider wire requests; full provider calls are unavailable. Missing attempt arrays make call counts and score null with a reason. Empty arrays for actual setup failures are valid zero recorded attempts. A completed but unmeasurable trace remains COMPLETED and unscored.

Measurements include `{recordedSdkAttempts,attemptsByRole,newModelCalls:0,recordedUsage,reason}`. Available tree usage is copied as recorded, including nulls/reasons and the distinct user-confirmed free-NIM costSource. Historical effort is not replaced by replay's zero new calls. Keep missing measurements null; no fabricated token/billing/elapsed totals. Criterion ordering is success first, then fewer recorded attempts; same fully supported world yields identical outcome and effort, hence a tie.

DTO clarification frozen before implementation/P3-P4 tests: `attemptsByRole` keys are planner, worker, verifier; planner includes repair attempts. Missing arrays give null counts plus `historical_attempt_records_unavailable`. `comparison.comparableCandidates` and `unscoredCandidates` are integer candidate counts, excluding incumbent. Criterion `sha256` covers its schemaVersion/id/revision/definition, excluding sha256 itself. Missing/null whole usage also needs a reason under the null-measurement contract; the reproduced P4 RED records this reporting gap. Before its local correction, clarify literal `historical_usage_not_recorded`, without changing a known attempt-based score. Literal definition:

```
{
 success:"one credit for the recorded champion only if exact terminal eligibility passes",
 quality:"hard PASS + ACCEPT evidence gate; no bonus for additional candidates",
 effort:"all recorded planner, worker and verifier Pi SDK attempts, including failures and retries",
 ordering:["verifiedSuccess descending","recordedSdkAttempts ascending"],
 scope:"one fully supported historical tree"
}
```

CLI in the same script: `node pi_swarm.mjs --compare WORLD_JSON INPUT_JSON NEW_OUTPUT_JSON`. Input exactly `{schemaVersion:1,receipt,context,candidates}`. Dispatch before dotenv/SDK/checks/normal settings. Output create-only. Exit0 if incumbent and every candidate are fully comparable; exit1 with report for unsupported/invalid/unmeasurable traces. Malformed input/source-integrity failures refuse without a report. Empty candidates are a valid incumbent-only inspection, concluding no comparative evidence. Preserve existing `--replay`, scoreboard and normal command semantics.

## Acceptance gates / independent expectations

| ID | Observable criterion | Expected source |
| --- | --- | --- |
| P1 | Public seam RED on unchanged D3; internally reconstructed incumbent plus copied full trace under another version both complete and tie. Candidate identity/hash is separate from recorded policy context. | Anchored D2 world and literal seven-action schedule/13attempts/one champion. |
| P2 | Unsupported changed action/context/input, truncated or extra sequences are unscored, not failure rewards or cheap wins; illegal actions distinct. A prefix exposing A1 PASS/ACCEPT still gets no solution credit. | Existing pure legality/replay contract and explicit counterexamples. |
| P3 | Only exact eligible recorded champion receives one credit; failed-worker diagnostic PASS/ACCEPT earns none; multiple eligible branches add no bonus. Count all13 attempts despite0 measured token attempts; retries included; missing arrays remain unknown. | Captured A/B/C/D lifecycle and attempt receipts; re-anchored controlled source variants. |
| P4 | Strict copied/frozen identity/input/result; malformed score injection/duplicates/reserved incumbent fail; isolated candidate prefixes; honest null/free-cost fields and trace/criterion/source hashes. | Public DTO and independently canonical input hashes/negative controls. |
| P5 | Actual CLI exact/unsupported/empty/report/no-overwrite/integrity paths with unavailable SDK/checks/artifacts/settings; old replay and scoreboard preserved. | Real offline subprocess and source/world byte checks. |
| P6 | D3/action/world/runtime/memory/scoreboard/installed-SDK contracts and actual13request parity plus independent Docker export check remain passing; scoped diff/Spec/Standards review. | Durable existing suites, prior normal SDK inputs and frozen check fixture. |

## Work order / gates

1. Freeze this contract before tests/code; observe initial public-seam RED.
2. Add incumbent/full-trace comparison; vertically prove unknown/invalid/credit/count/identity rules.
3. Add early command after API behavior passes; exercise actual offline/overwrite paths.
4. Run named regressions and baseline parity, review the same explicit non-Git before/after scope independently, reconcile evidence/classifications and stop.

Stage: **coherent/frozen, implementation authorized**. Areas included **3 of9 — Code, Runtime, Verification**; intent/authority/change concerns combined here, product/delivery/operations expansion outside D4. A compact contract/table expresses the boundary. No scientific advantage claim or new research mechanism. D5 remains unstarted.

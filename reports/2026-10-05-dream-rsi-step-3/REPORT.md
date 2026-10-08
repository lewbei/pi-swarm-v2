# D3 complete: prefix-only historical replay

## Delivered

User `next` authorized D3 only from the saved D1–D5 plan. The [R1–R6 contract](CONTRACT.md), D2 source hash and explicit before snapshots preceded tests and code. Implementation remains in one `pi_swarm.mjs`; normal planner, worker and verifier execution still uses Pi SDK with the existing DiffusionGemma configuration.

`openHistoricalReplay(file, receipt, context)` imports an independently anchored world and returns frozen `observe()` / `step(request, initialRequestHashes)` methods. Import verifies file/payload receipts, action chains, strict observations, assignment/parent/admission identity, revealed-head causality and exact recorded champion identity. A first-worker request must belong to its recorded revision workspace and invocation.

Each step uses the existing action legality gate. An exact recorded request plus matching ordered first-worker SDK input hashes advances to the **next captured observation**. Initial BATCH admission reveals only B1 at its next snapshot, not all eventual branch results. Legal alternatives or missing/changed inputs return `UNOBSERVED`; illegal actions return `INVALID_ACTION`. Neither advances or guesses an outcome. Private prose, future selection and usage remain hidden until their permitted boundary.

After seven tree actions, completion contains coarse recorded terminal outcomes, historical selection and tree usage with `historicalOnly:true`. No final observation or run STOP is invented, and no current solution is authorized.

## Acceptance reconciliation

| Gate | Evidence | Result |
| --- | --- | --- |
| R1 | Missing public seam fails on unchanged D2 ([RED](red-r1.tap)); literal seeds, next-snapshot B1-only revelation, all seven recorded steps and mixed outcomes pass. | PASS |
| R2 | Existing legality gate; exact context and ordered first-input projection witnesses; unsupported legal order/grouping/context/input and illegal actions leave the prefix unchanged. | PASS |
| R3 | Independent receipt/file/payload pins; inconsistent chain, assignment, own-parent/admission, seed facts, foreign/stale champion and input provenance controls; pre-await copies and immutable views. Legitimate partial FAILED/null evidence and final artifact-check downgrades remain readable. | PASS |
| R4 | Private markers and future outcomes/selection/usage withheld; only already admitted recorded heads shown. Completion remains historical, without invented endpoint or run STOP. | PASS |
| R5 | Actual command writes empty prefixes/full trace, stops at first refusal, refuses overwrite and malformed/import-integrity inputs. PATH empty, SDK/check paths invalid, normal settings malformed and historical workspace paths unavailable still permit exact playback. | PASS |
| R6 | Existing runtime contracts pass; actual normal 13-request parity, unchanged policy/usage/baseline, independent artifact/check hashes and Docker export replay. Normal source is byte-identical after removing the isolated replay block, early mode and help line. | PASS |

Durable [public tests](../../tests/historical-replay.test.mjs) and [anchored fixture](../../tests/fixtures/historical-replay/world.json). Final named results: **94/94 replay checks** ([TAP](green-r1-r5-final.tap)), **405/405 existing regressions** ([TAP](regression-final-tests.tap)); no skips or failures. The existing named-TAP guard independently accepts both result logs, rather than relying on exit code alone.

The existing suite includes actual installed Pi SDK interception with fixture replies. No hosted DiffusionGemma call was needed or made for D3.

## Reproduce the historical command

From this project directory, choose an output path that does not exist:

```sh
node pi_swarm.mjs --replay tests/fixtures/historical-replay/world.json \
  reports/2026-10-05-dream-rsi-step-3/replay-input.json /tmp/pi-swarm-new-replay.json
```

[Input](replay-input.json) uses the external captured receipt, with only its path rebased to the byte-identical durable fixture. Its context identifies the historical D2 runtime, not today's replay implementation. SDK witnesses were independently encoded from the specified eight-field projection. The [actual output](replay.json) and [console](replay-cli.txt) show `COMPLETED`, seven accepted actions. This run disabled SDK/check initialization and used invalid normal-run limits.

| Branch | Historical final revision | Lifecycle | Checks / review |
| --- | --- | --- | --- |
| A | A1 | SOLVED | PASS / ACCEPT |
| B | B2 | SOLVED | PASS / ACCEPT |
| C | C2 | STAGNATED | FAIL / UNKNOWN |
| D | D1 | FAILED | PASS / ACCEPT, ineligible because worker failed |

The recorded champion is A1. That is a historical diagnostic; replay does not recheck or export it.

## Normal-runtime preservation

One separate offline normal CLI run is retained at [final-mixed/run/run.json](final-mixed/run/run.json), with events, actual SDK inputs, world and champion. [Parity check](final-mixed-parity.tap) compares **13 vs 13** SDK requests: one planner, six workers and six verifiers. Only controller output/temp directory prefixes, measured check duration and concurrent delivery order are normalized. Raw prompt SHA-256/UTF-8 byte count, cwd and tools are checked separately against actual SDK calls. Existing prompts, tool scopes, memory, scoreboard, limits, evidence and stopping contracts remain unchanged.

All four endings precede the final board and sole planner-order A1 selection. The independent exported champion check is **Docker PASS14/14** ([output](champion-replay.txt)), with unchanged artifact/check fingerprints. Champion SHA-256: `063e5767f852201aadb001e2ad59c27b423aa19c987eaf2b0c301fbc4a53d2fa`.

The reproducible [audit helper](audit_evidence.py) validates named evidence, frozen files, exact replay prefixes, normal-runtime preservation, world bytes, event order, raw SDK receipts, request parity, unchanged usage/policy and artifact/check hashes. [Audit result](final-audit.json).

## Related defects found and resolved

These three defects belonged to the new replay interface. Each was reproduced through its public seam before a local root-cause correction, with durable regressions. The existing runtime was not redesigned.

1. **Champion identity was only partially compared.** A re-anchored A1 UID/hash with A0 revision ID or foreign T2 tree ID imported. Exact tree ID and revision ID are now compared to the final eligible candidate. [RED](red-r3-champion-identity.tap), [GREEN](green-r3-selection-partial-finalization.tap).
2. **Seeds could carry invented results.** Consistent fake seed PASS/ACCEPT/worker/verifier fields bypassed later-head checks. Seeds have no execution evidence; import now requires all four fields to be null. [RED](red-r3-seed-input-provenance.tap), [GREEN](green-r3-seed-input-provenance.tap).
3. **First-input hashes lacked invocation provenance.** A foreign cwd or copied sibling attempt could borrow an outcome when its altered projection hash matched. Historical support now requires the first attempt number, exact tree/branch/revision worker label and its own recorded workspace. Inconsistent input remains `UNOBSERVED`, without advancing. Same RED/GREEN logs cover this case.

Earlier project work already guarded stale/foreign evidence in other interfaces. Inspection showed that this new import boundary needed its own observable gates; these regressions prevent recurrence here.

Two test assumptions were corrected against the independently anchored source: B1's review is REJECT, not an unsupported REVISE enum; C2's final review is UNKNOWN, not REJECT. These were evaluator assumptions, not runtime defects, and no source was changed to fit them. Initial REDs for absent completion/CLI/history validation were expected development gates before those slices were implemented.

## Anomalies and limitations

- **Expected behavior:** C stagnates; deliberate D worker failure remains ineligible even with diagnostic PASS/ACCEPT. These satisfy the fixture contract.
- **Expected behavior:** D1 worlds without action history and missing first SDK invocation are unsupported. Legal alternate actions return UNOBSERVED; illegal actions and integrity failures are separately classified. None invents an outcome.
- **Expected behavior:** fixture token/pricing measurements remain null with reasons; replay displays recorded usage only. The user-confirmed free-NIM billing assumption is unchanged, without interpreting default pricing metadata as measured free usage.
- **Safely handled external failure:** one sandbox read encountered a transient mount error; retry succeeded. It produced no passing test evidence and required no source change.
- **Known limitation:** one tree, exact captured action order and known initial SDK inputs only. Full provider sessions, arbitrary counterfactual schedules, archived artifact workspaces, cross-tree replay, policy comparison and automatic improvement are outside D3. Workspace copies remain working directories, not an OS security sandbox.
- **Unverified by this step:** hosted-model reliability, Dream-RSI fidelity and comparative speed/safety/agency benefits. No such claim is made.

**No unresolved D3 defect was found in the agreed checked scope.** The results establish mechanical contracts on controlled cases, not universal correctness.

## Change and review basis

Starting D2 runtime: `b0f4ef48aa4c52346702c655eb7a5fc07e5cd92fb51182e57d373e89d1e1b2f4`. Final D3 runtime: `35df663a99b45ce1d5d00eed5c42cf18a82fd2f1baf1359d30b97a87ecdd9dfe`.

Historical fixture file hash remains `5ea91e00b46d6107e61ac113036f8d235180514bcf13344a1c4451a06e349332`, independently pinned to the D2 controller receipt. The frozen [comparison basis](review-basis.json) and [diff](review.diff) cover seven implementation/supporting files. Independent [reviews](review-final.md): Standards 0 findings; Spec 0 findings. Source, tests and fixtures remain frozen after review. Completion report, audit, final plan reconciliation and manifest are evidence-only root additions. No original-folder edits or unrelated runtime changes were included.

**D3 is complete. Next dependency: D4 policy comparison; D4–D5 remain unstarted.**

# Final acceptance evidence review

Root completion annotation, added after live B inspection: the reviewer text below is preserved as a **pre-live C/G acceptance review**. B is now complete; see the separate [live peer review](review-live-final.md), [final audit with live evidence](final-audit-with-live.json) and [completion report](REPORT.md). No benefit was demonstrated. This annotation does not claim the original reviewer executed the live trials.

Runtime inspected and audited: `eed543d4fddf5e2394de171da1dfe82a32e41444f0e1feb3b7ad66b9eeb2b3ef`. Before snapshot: `edb06a114b9442848f921dbb5c0eefd51f1a044bbd7358101bad1643517b2159`. This review covers C/G mechanics and preserved controller behavior. The live net-benefit comparison is still pending; these mock acceptance runs do not establish efficiency, safety superiority, learned agency, or general Dream-RSI fidelity.

## Executed evidence

| Evidence | Actual result | Scope |
| --- | --- | --- |
| `current-regression-final.tap` | 730 named cases, 730 PASS, 0 FAIL, 0 SKIP | Current controller, SDK and acceptance contracts on final source; names and result lines are both counted. |
| `full-regression-final.tap` | 774 named cases, 768 PASS, 6 FAIL, 0 SKIP | Includes six unchanged historical inspectors whose earlier-runtime source pins reject the current source. Their exact names and failure messages are checked separately. This suite is not described as entirely passing. |
| `fixed-parity-final.tap` and `fixed-parity-final/run` | 1 named PASS; 13 actual SDK calls | Entire recorded request inputs equal the D2 baseline after replacing run/output paths and measured check durations. No guidance, proposal or evaluation calls were added. |
| `final-criterion-cases` | 7 current CLI cases | Actual two-command repair reaches A3; fake progress stops at A2; ABAB stops at A4; failed/unknown criteria cannot authorize a champion; malformed catalogs fail before SDK calls. |
| `final-guidance-cases/positive/run` | Verified T2/A1; 53 inclusive calls; 795 synthetic tokens | Discovery26 + proposal1 + evaluation26. Fresh evaluation arms use 17 incumbent and 9 candidate calls; actual normalized assignments differ and exact evaluated guidance reaches T2. Threshold remains1. |
| `final-policy-cases/win/run` | Verified T2/A3; 60 inclusive calls; 900 synthetic tokens | Existing threshold mode still evaluates17/13 fresh arm calls, then performs its own discovery repair and verification. |
| `audit-final-green.log` / `final-audit.json` | PASS | Independent canonical hashes, actual current files, source context and 18 read-only public historical replays checked. No model or executable suite was rerun by this audit. |

The positive criterion run contains 6 revisions, 6 ordinary suites and12 criterion executions. A's actual states are `FAIL/FAIL → PASS/FAIL → PASS/PASS`, with fresh A3 acceptance. The evaluation-catalog plumbing control also preserves its exact frozen catalog in both children and every measured result. Its two commands deliberately invoke the same existing suite; that control does not claim independent requirement coverage.

For selected exports, the checker hashes both the terminal revision workspace and exported champion, checks the trusted-check snapshot, and verifies current exact revision/check/verifier identities. Every audited tree is terminal before evidence-board finalization; selection follows that board. Completed worlds precede proposals/evaluation/update receipts and the next tree. Fresh child reports and worlds are hash-linked, use distinct task identities and original baselines, and disable nested proposals/updates.

## Authority and telemetry

The G fixture and public authority tests retain actual controller output, including immutable canonical child-world text. Final guards reject rehashed assignments absent from that world, changed configured initial limits, false success credits, reduced SDK counts, reduced token summaries, malformed/foreign proposal context, absent or stale delivery receipts, unsupported modes and broken receipt chains. Delivered guidance and measured assignment change are distinct observations. Guidance grants no solution authority; exact failed checks cannot become a historical champion.

Proposal work is included in the53-call/795-token total. Mock telemetry uses15 positive tokens per call and0 measured tool calls. Provider pricing is absent or zero-valued, so mock cost remains `null`. The user's free NVIDIA NIM access is a separate billing assumption; these mock counts are not a live pricing or benefit result.

`audit_evidence.py` independently rejects a TAP record missing its actual named cases and a rehashed evaluation with a stale READY context. Its initial execution exposed an incorrect audit assumption that every finalized tree emits a champion-selection event. Inspection showed that a no-champion tree emits only board finalization. The audit now verifies board order for every tree and selection order when a champion exists; the preserved `audit-first.log` records this supporting-audit error, not a runtime failure.

## Classification and outstanding scope

- **Expected behavior:** the six broader-suite failures refuse historical evidence under a different runtime source. They remain failures of those historical inspector assertions; they are not six unresolved current controller defects.
- **Safely handled external failures:** the CLI controls preserve malformed/empty/failed model outcomes and unknown consumption without granting deployment or solution acceptance. These successful controls are not reported as unresolved runtime bugs.
- **Related supporting defect, resolved:** the first live launcher attempt explicitly configured provider/model before NIM registration and stopped before submitting a provider prompt. The archived setup record contains1 controller attempt,0 provider requests and unknown tokens. This was not a completed benefit experiment. Root corrected the launcher in a separately prepared directory; this audit does not modify it.
- **Known limitation:** synthetic acceptance establishes the tested mechanism and authority boundaries. It does not establish net resource benefit or generalization. Equal configured ceilings are not strict token/time budget matching, and workspace copies are not OS security sandboxes.
- **Unverified observation:** B's four ordinary live comparison runs and independent selected-export evaluation are pending in this review. No live adaptation or net-benefit claim is made here.

No genuine unresolved C/G controller defect was observed in the audited acceptance scope. Overall completion of the requested live evidence remains conditional on B's recorded result, including negative or incomplete results.

## Reproduce the audit

```bash
python3 reports/2026-10-06-progress-and-guidance/audit_evidence.py
```

After the live inspector completes, its summary can be attached with `--benefit-summary reports/2026-10-06-progress-and-guidance/benefit-v2/summary.json`. A negative/incomplete comparison does not fail mechanical acceptance merely because it shows no benefit. Source/manifest or malformed evidence still fails the audit. Supporting files do not change the single runtime script.

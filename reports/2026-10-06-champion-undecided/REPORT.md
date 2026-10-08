# Completion: verified candidates with champion undecided

Implemented and verified on runtime `037fb3b2486a3462bb3534d6a28eb8c2b2a5f69642d9945f6204cf7319d36cb9`. Baseline `8253072ea0f10438bb86328c62ec2f16d69f29c6ea48d01c455943b42633ff6e` and all prior report bytes are preserved.

## Behavior

After all four branches finish, each final candidate still needs successful worker execution, executable PASS, fresh exact-revision ACCEPT and its own lineage. Supported comparison keeps the existing winner/tie/sole export behavior. If ranking is UNKNOWN, malformed, stale, unsupported or unavailable after bounded recovery, the fixed eligible pool is rehashed and recorded as `VERIFIED_CANDIDATES`; champion stays null. The coordinator earns `verified_candidates_champion_undecided` STOP after immutable world publication. No extra tree or policy update follows.

All eligible revisions are copied into `OUTPUT_DIR/verified/T1/<revisionId>`. Every identity and copied artifact hash must match before publication. CLI exits zero and says verified candidates; champion undecided. Artifact/check, completed-world, export and final-report failures remain fatal; partial public exports are removed. Earlier branch quarantine is preserved as documented in V4's clarification.

New frozen selection policy semantics and historical criterion revision3 distinguish this result from older worlds. Older legacy/comparative worlds retain their original criteria. Fresh policy evaluation validates every export and gives a pool one success credit, with comparison failures/retries included in effort. Private histories, memory authority, planner/worker/verifier prompts, SDK/provider/model configuration, limits, CLI arguments and report schema2 remain unchanged. No public runtime flag/API or dependency was added.

## Evidence

| Gate | Result |
|---|---|
| Frozen baseline + actual archived malformed-quotation reproduction | RED: four PASS+ACCEPT finals, exit1/FAILED/no export |
| New CLI outcome/export/failure controls | **21/21 PASS** |
| Independent offline world/replay/authority controls | **32/32 PASS** |
| Relevant existing comparison/coordinator/world/replay/STOP/policy/progress/scoreboard/usage regressions | **420/420 PASS** |
| Total distinct final named tests | **473/473 PASS**, zero fail/skip/cancel |
| Archived comparative-world compatibility | READY; old criterion revision2 and effort/one-champion success preserved |
| Previous closed comparison report integrity | **3278/3278 files unchanged** |
| Independent specification and caller/source reviews | PASS; zero confirmed unresolved blocking/related findings |

Exact current-runtime scripted replay: [run.json](green-fixed/pi-swarm-undecided-archived-invalid-P2moYD/run/run.json) exports A1, B2, C1, D1. Every final check and exact review passes; all four source-bound verified-memory entries are retained. The two real archived model replies are preserved verbatim, substituting only the current input digest. Controlled current artifacts are used for this controller regression; it is not a new evaluation of model ranking quality. All14 final scripted CLI runs share the frozen runtime;9 verified-pool successes and5 intentionally fatal fault controls are retained in `green-fixed/`.

Two introduced related defects were independently reproduced before local corrections: final report write failure left an obsolete RUNNING report after cleanup; an EMPTY_REPLY witness could falsely say its request was never submitted. The terminal independent failure write and one submission guard now pass their permanent regressions. Before-fix runtimes and RED logs remain saved. An initial provider-fault test incorrectly dereferenced deliberately unavailable token usage; its expected shape was corrected to null/reason after inspecting the existing SDK contract, without changing production accounting.

## Classifications and limits

- **Blocking/related unresolved defects:** none established in this scope after the final gates.
- **Safely handled external failure:** archived unsupported model quotations and scripted provider failures produce ranking uncertainty while retaining independently verified artifacts.
- **Expected behavior:** no guessed winner/tie; no T2 after an eligible pool is delivered; unavailable usage remains null. Integrity/publication fault controls deliberately exit1 with no public exports.
- **Known limitations:** model comparative explanations can still be wrong despite an exact quote. This change does not establish swarm speed/safety superiority or judge reliability. Permanent filesystem failure can prevent a replacement failure report, but cannot authorize successful publication. Workspace copies are not an OS security sandbox.
- **Not demonstrated:** a fresh hosted DiffusionGemma call or live comparative/worker benefit. No provider reruns were made; the original unfavorable trace stays unchanged. Cost accounting remains the user-confirmed $0 NIM billing assumption.

The full historical all-file suite was not rerun for this scoped fix; earlier historical source-pin refusals/private installed-SDK fixture incompatibility were not weakened or patched. The final relevant suite, permanent new tests, scoped diff and independent reviews are the completion basis. Source/tests are frozen through these final gates; this report/manifest/plan reconciliation is evidence-only.

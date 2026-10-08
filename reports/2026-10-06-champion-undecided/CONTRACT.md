# Verified candidates when comparison is undecided

Frozen before new tests or implementation, 2026-10-06.

## Objective and scope
The current controller conflates inability to rank with inability to produce a verified solution. The user authorizes changing this requirement: comparison failure preserves independently verified candidates and reports champion undecided. One runtime script, four independent branches, same shared plan, DiffusionGemma and exact terminal PASS + ACCEPT remain unchanged. No prompt change, extra judge, guessed tie/winner, favorable model rerun, or claim that four candidates are safer.

## Acceptance
| ID | Observable result |
|---|---|
| V1 | Actual archived invalid-quotation comparison is replayed through CLI and first fails on frozen baseline: verified pool exists but no export. Current controller exports the complete exact eligible pool under verified/T1/revision, with matching hashes. |
| V2 | Exhausted malformed/stale/foreign/unsupported ranking, explicit UNKNOWN, and provider comparison failure yield run/tree VERIFIED_CANDIDATES, champion null, selection UNKNOWN, exit zero; retain every attempt and raw response. No candidate is described as comparatively superior. |
| V3 | All branches finish before comparison/finalization. One authoritative run STOP has reason verified_candidates_champion_undecided, and no second tree or policy update follows. |
| V4 | Worker success, own-parent lineage, fresh exact-review ACCEPT, PASS checks, trusted-check snapshot and artifact rehash remain mandatory. Tampered source/checks, incomplete snapshots, persistence/export failures yield FAILED with no public candidate exports. |
| V5 | World/replay bind candidate identities and unknown ranking to exact task/check/pool/request evidence. Mutation, omission, stale or foreign authority is rejected. Old world policy semantics remain unchanged. |
| V6 | Scoreboard and CLI distinguish verified solutions from undecided ranking. Historical/fresh policy evaluation credit one verified outcome, not number of solutions, with all comparison effort counted. Successful winner, tie representative, sole candidate and empty pool behavior remain unchanged. |

## Implementation and validation sequence
1. Preserve source hash and previous reports; reproduce smallest failed comparison using actual archived responses.
2. Make ranking failure a recorded outcome while keeping independent integrity gates fatal. Bind the new semantics to a distinct frozen selection policy; old policies stay readable.
3. Derive source-bound verified-candidate records only after postcomparison integrity checks, persist the completed world, then earn STOP.
4. Export all candidates atomically at the controller level: publish records only after every copy matches; remove partial exports on failure. Extend existing reporting/replay/evaluation callers without a new runtime flag/API.
5. Run regression, relevant existing tests and independent review; inspect scoped diff. Preserve known unrelated historical-source/SDK fixture failures separately.

## Limits
Model ranking accuracy is not guaranteed; quotation presence alone proves no superiority. This change does not establish live worker benefit or general swarm safety. Workspace copies are separate working directories, not an OS sandbox. Cost zero remains the user-confirmed NIM billing assumption.

### V4 clarification from caller inspection, before export implementation

The existing finalization gate quarantines invalidated earlier branches and excludes their evidence; unchanged intact branches may still qualify. Preserve that existing behavior. V4's fatal source-integrity boundary applies to the fixed qualified pool during comparison/finalization/export; it does not turn earlier branch quarantine into a new whole-run failure. No invalidated branch may be exported. This narrows an initially ambiguous acceptance phrase to the already agreed branch-local failure contract rather than broadening the runtime to fix ranking coupling.

# Phase 2 compatibility and architecture decision

Status: report only. No production files are changed by this document.

## Environment and version receipts

| Item | Measured value | Command |
| --- | --- | --- |
| Node | `v22.23.1` | `PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH" node --version` |
| Runtime | `b84cdbb6432af9c62847c0ab6aa4359394074a44a6d2852f227c99c7fd2c921f` | `sha256sum pi_swarm.mjs` |
| SDK | `1.0.4` | `PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH" node -p "require('./node_modules/@earendil-works/pi-coding-agent/package.json').version"` |
| SDK session methods | `steer`, `followUp`, `abort`, `waitForIdle`, `prompt`, `dispose`, `_queueSteer`, `_queueFollowUp` | `AgentSession.prototype` key inspection under the pinned PATH |
| SessionManager statics | `create`, `open`, `inMemory` present; full set also includes `continueRecent`, `forkFrom`, `findById`, `list`, `listAll` | static key inspection under the pinned PATH |
| SQLite | `node:sqlite` available with `DatabaseSync`, `StatementSync`, `backup`, `constants`; experimental warning under v22.23.1 | `PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH" node --input-type=module -e 'const s=await import("node:sqlite"); console.log(Object.keys(s).slice(0,4).join(","))'` |
| Docker check image | `python:3.11-slim` → `sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9` | `docker images --format '{{.Repository}}:{{.Tag}} {{.Digest}}' | grep python` |
| Phase 0 gate | baseline 1304 tests / 1296 pass / 7 fail / 1 skipped; after 1319 tests / 1312 pass / 6 fail / 1 skipped; zero added failure names, one removed, zero cause differences | `npm test` under the pinned PATH and pinned image; `evidence/baseline-full-tests.tap`, `evidence/after-full-tests.tap`, `evidence/regression-comparison.json` |

The default shell on this host resolves Node to `v24.22.0`. All receipts above use the explicit pinned PATH command shown, which is the deployment target under AACI §13.1. The runtime has 9,791 lines at the measured hash; 9,635 is the historical figure in §13.1 for commit `d5bc262`.

The Phase 0 pair was regenerated into durable evidence because the earlier `/tmp` logs did not survive a daemon restart. Two detached worktrees at `5224b8a` used the same `node_modules`, PATH, Docker images and test-file set except the 15 focused regression tests added in Phase 0. The baseline worktree used runtime `a801739f…`, its matching frozen pin and the pre-fix verification model; the after worktree used runtime `b84cdbb6…` unchanged. Suites ran sequentially, not concurrently. The full TAP logs, failure-name lists, comparison JSON and SHA-256 hashes are in `evidence/`.

Limitation: historical report fixtures under `reports/2026-10-06-*` are untracked and therefore absent from both worktrees. Three failures in each arm are `ENOENT` on those fixtures (`comparative-selection/live/run/run.json`, `live-replay/live/run/run.json`). They are environment-blocked in both arms with identical names and causes; they are not code regressions and are not counted as new failures. The comparison is matched between arms, but it does not re-verify those historical fixtures.

SDK identity is confirmed at the version named in AACI §13.1. The package is present with the needed session methods. Persistence technology is not mandated by the spec; `node:sqlite` is available but experimental, so it is a prototype candidate rather than an adopted dependency.

## Three-option comparison

| Option | Assessment | Decision |
| --- | --- | --- |
| Extend `pi_swarm.mjs` in place | Reuses all provenance and replay logic directly, but the runtime is a single 9,791-line script with hash-pinned contracts. Adding persistent agents, durable events and authority services in place raises blast radius on gates that Phase 0 just stabilised. | Rejected for the first integration slice. |
| Wrap the runtime behind versioned interfaces | Keeps `runBranch`, `runRevision`, exploration action validation and historical replay unchanged. AACI components call the existing engine as a scoped exploration service through versioned requests and receipts. New durable state lives outside the runtime until a conformance case justifies moving it in. | Selected. |
| Reuse a compatible extension or external framework | No audited candidate was supplied. Pi Agent Teams and Pi Messenger are named in §13.2 as candidates, but their compatibility, authority model and persistence are unverified at the pinned version. | Deferred. Owner: Phase 3. Gate: a pinned-version probe must record identity, authority model, persistence guarantees and a message-replay test before adoption. |

The selected arrangement is a logical wrapper, not a new repository or a forced new process. AACI §0 line 13 says components need not be separate services, databases or LLM roles.

## Component-to-facility map

| AACI responsibility | Existing facility | Boundary rule |
| --- | --- | --- |
| SDK invocation | `askPi` at `pi_swarm.mjs:4906`, SDK 1.0.4 session methods | Session adapter only. SDK lifecycle is not project or task state. |
| Independent exploration engine | `runBranch` at `:7809`, `runRevision` at `:7334`, `validateExplorationAction` at `:3280` | Submit scoped objective, baseline, constraints, comparison protocol and budget. Return versioned candidates and receipts. Never leak sibling history. |
| Workspace isolation | branch revision workspaces under `OUTPUT_DIR/trees/.../branches/.../revisions/...` | Reuse isolated drafts. Collaborative integration adds explicit versioned merge and checks. |
| Execution checks and verifier | `prepareDefaultPlanCheck` at `:5312`, check and review receipts | Reuse only after evaluator adequacy and the Phase 1 mutants are addressed. Acceptance authority stays external to the producer. |
| Provenance and replay | `openHistoricalReplay` at `:3560`, world receipts and event journal | Extend dependency links and operation reconciliation; retain originals. |
| Experience store | `recordPrivateMemory` at `:4095` and verified-memory logic at `:6456`–`:6620` (`verifiedMemoryContent`, `verifiedMemoryId`, `verifiedMemoryTags`) | Strict same-task and evaluation isolation, with the whitespace and per-arm fixes from Phase 0. |
| Policy evaluation | `improvePolicyForNextTree` at `:8649` | Extend separate capability and efficiency endpoints. Phase 0 removed the arm collision. |
| Resource controller | NIM limiter and run budget | Integrate project-wide reserves and uncertain in-flight costs with real reconciliation. |
| Durable state and authority | New adapter, outside the runtime in the first slice | Versioned permissions, CAS, event/outbox atomicity. Technology chosen by prototype. |

The following AACI control-plane components have no existing facility and are added as a new module boundary, not folded into the runtime:

| New component | Boundary rule | Phase 3 interface |
| --- | --- | --- |
| Acceptance service | Frozen rules; independent of producer; no self-versioning | `evaluateAcceptance(candidate, manifest, receipts, snapshot)` returns typed status |
| Requirement-manifest compiler | Authority-derived; non-empty; complete for scope | `compileManifest(projectContract, authority)` returns `RequirementManifest` |
| Evidence ledger | Validates schema, provenance, versions and dependency closure | `validateEvidence(record, snapshot)` returns applicable or rejected |
| Capability broker | Last-send-boundary grant recheck; uncertain effect states | `authoriseOperation(grant, operation, snapshot)` returns admitted or denied |
| Durable inbox and outbox | Consumed event, state effects and wake entries commit together | `transactSerializable(reduce, outbox)` |
| Lease and fencing service | Monotone generation; current token required for mutation | `acquire`, `renew`, `release`, `fence` |
| Peer transport | Authenticates sender at broker, not by message text | `send`, `receive`, `ack`, `expire` |

## Threat model and authority kernel

Trust boundary: the implementing agent, its model output, peer text and retrieved data are untrusted. Independence is separation of evidence authority, access authority and decision authority, not unanimity of reviewers.

Trusted computing base, following AACI §8.1. Each component carries a version and a named serialisation point; the versions below are the receipts from the section above or the pinned package hashes, not placeholders.

| TCB component | Version receipt | Serialisation point |
| --- | --- | --- |
| Authority and admission kernel | project contract revision + authority signature | decision dispatch transaction |
| Durable state and operation journal | runtime `b84cdbb6…`, store schema revision | `consumeEvent` `BEGIN IMMEDIATE` → `COMMIT` in `verification/phase3-durable-store.mjs` |
| Artifact and evaluation isolation | workspace/evaluator manifest digest | evaluator admission at request boundary |
| Receipt generation and evidence ledger | receipt schema version + evaluator version | receipt write inside the acceptance commit |
| Dependency freshness checks | evidence epoch and fence | invalidation before promotion, same transaction |
| Acceptance rules and service | AACI v1.1 spec `94257336…`, acceptance rule set | `evaluateAcceptance` / `promote` atomic commit |
| Independent promotion procedure | promotion authority version | policy promotion commit |
| Requirement-manifest compiler | manifest compiler version + authority ref | `compileManifest` before scheduling |
| Capability broker | SDK `1.0.4`, grant version | last controlled local send boundary |
| Evaluator registry | frozen evaluator version | evaluator selection at receipt validation |

Residual assumptions: hashes identify bytes but do not authenticate who authorised them; provider idempotency and billing are not guaranteed; clocks can drift; a passing development fixture can diverge from production. These remain limitations after Phase 3 tests pass.

Threats in scope: producer self-acceptance; stale or foreign evidence; sibling-history leakage; forged peer messages; replayed or duplicated events; uncertain provider effects and partial billing; sealed-cohort access before exposure; evaluator self-versioning; correlated reviewer error; tool and evaluator failure; test-production divergence; hash-only identity mistaken for authorisation.

Authority rules: the user or explicitly delegated authority owns objectives and permission changes. Agents propose tasks, computations and claims. The scheduler admits. The evidence ledger validates schema, provenance and versions. The capability broker authorises external actions. Independent promotion authority accepts policies. No agent changes the kernel by declaring a leader.

## Persistence decision

Decision for the first slice: use `node:sqlite` `DatabaseSync` on the same host as the controller, in WAL mode, with an explicit transaction that commits the consumed-event record, state effects and outbox entries at one serialisation point. Immutable IDs and version columns are stored in the same database. This is selected over an append-only JSONL journal because the AACI loop requires CAS, fencing and atomic multi-record commit, which JSONL alone cannot provide. No external service is introduced.

Deployment is single-process and host-local initially. The experimental status of `node:sqlite` is an accepted risk only if the prototype gate passes. Prototype gate: a crash-injection test must stop the process before commit, after commit and between outbox write and ack, then replay; the outcome must be no lost committed event and no duplicate local mutation.

Prototype result, measured: `PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH" node --test tests/phase3-durable-store.test.mjs` returns `# tests 6 / # pass 6 / # fail 0`, exit 0. The prototype is `verification/phase3-durable-store.mjs` (SHA-256 `58ea4a40…e34a`) and the test is `tests/phase3-durable-store.test.mjs` (SHA-256 `f25489a5…6a87`). The six cases cover atomic single-point commit, crash before commit with replay, crash after commit before ack with replay, duplicate and conflicting payloads, reorder convergence, and dispatch tracking. The output is stored at `evidence/phase3-durable-store-prototype.tap`. The gate passes, so the `node:sqlite` decision is retained and the rollback branch is not taken. This is a verification prototype, not production code; Phase 3 hardens it before integration.

## Invariant map

Owner means the phase that enforceably implements the invariant. Test is the concrete negative or conformance test to land. Phase 2 creates no code stubs; every row is a requirement for a later phase, with a named enforcement mechanism and, where one already exists in the pinned runtime, the producing symbol. This report does not claim any row is already implemented.

| ID | Owner | Enforcing symbol or mechanism | Test |
| --- | --- | --- | --- |
| I01 | Phase 4 P05 / Phase 3 broker | capability broker grant recheck | wrong scope, revoked grant, expired grant and revoked unsent action all denied |
| I02 | Phase 5 | acceptance service independent of producer | self-promotion, self-verify, sealed-evaluator change and contract weakening rejected |
| I03 | Phase 5 | receipt-bound claims | prose-only claim marked unverified |
| I04 | Phase 5 | exact artifact/evaluator/protocol binding | subject swap and stale protocol rejected |
| I05 | Phase 4 P02 | invalidation fencing and immutable history | stale root cannot promote; immutable history remains intact after invalidation |
| I06 | Phase 3 | resource ledger with uncertain costs | reservation bounds enumeration plus release of resources no longer held and retention of uncertain in-flight cost |
| I07 | Phase 3 / Phase 4 P04 | monotone lease and base version CAS | stale generation rejected |
| I08 | Phase 3 | event idempotency and reconciliation | duplicate event and unknown effect |
| I09 | Phase 6 | cohort and memory isolation | cross-family leakage rejected |
| I10 | Phase 4 P06 | authenticated peer transport | injected peer text has no authority |
| I11 | Phase 5 | non-empty authority-derived manifest | unresolved or omitted mandatory criterion blocks; partial, blocked and exhausted outcomes remain legitimate statuses |
| I12 | Phase 6 | isolated policy evaluation | candidate self-approval, sealed-answer access and historical corruption rejected |
| I13 | Phase 6 | comparable experiment contract | confounded comparison rejected |
| I14 | Phase 4 P02 | critical invalidation fences dependents | promotion during pending invalidation blocked |
| I15 | Phase 4 P01 | authority-derived required manifest | omitted mandatory criterion and another candidate's receipts rejected |
| I16 | Phase 4 P02 | least grounded fixed point | unsupported cycle rejected; invalidated last root cannot establish or preserve acceptance |
| I17 | Phase 5 | atomic commit of final checks and write | `mayPromote`-then-write race rejected; stale decision causes explicit recovery or reassessment |
| I18 | Phase 3 / Phase 4 P04 | event, state and outbox committed together | crash before and after commit plus a scheduling path or explicit wait reason for every ready task |
| I19 | Phase 4 P03 | persistent family and lifetime allowances | identity regeneration does not reset cap and feasible productive work still receives opportunity under the configured service rule |
| I20 | Phase 3 / Phase 4 P05 | send-intent and uncertain-effect states | revoked unsent action and partial billing |
| I21 | Phase 6 | exposure registry before sealed access | reused cohort not fresh confirmation |

### Phase 1 survivor tests carried forward

| Finding | Required negative test | Owner |
| --- | --- | --- |
| ORACLE-3 | `FAIL` status with `metrics.success=1` is rejected by the evaluator | Phase 6 |
| MANIFEST-3 | duplicate criterion IDs are rejected by the manifest compiler | Phase 4 P01 |
| RECEIPT-4 | two different receipts under one ID are rejected as a collision | Phase 6 |

## Measurable exit gate for Phase 2

Phase 2 is closed only when all of the following commands succeed and their outputs match:

1. `PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH" node --test tests/confirmed-defects.test.mjs tests/stagnation-model.test.mjs tests/plan-rsi-sync-lint.test.mjs` reports zero failures. Measured: 34 pass, 0 fail, exit 0; log at `evidence/phase2-gate1.tap`.
2. `npm test` under the pinned PATH and pinned Docker image reports no new failing name or cause relative to the regenerated baseline. Measured with `node verification/compare-tap.mjs evidence/baseline-full-tests.tap evidence/after-full-tests.tap`: baseline 1296 pass / 7 fail / 1 skipped, after 1312 pass / 6 fail / 1 skipped, zero added failure names, one removed (`Terminal-RSI SPR reward…` same-task experience leak), zero cause differences, `gate: PASS`. Result at `evidence/regression-comparison.json`.
3. This report contains every required section, all three survivor tests, all I01–I21 rows with owner and named enforcement mechanism, and two reviewer signatures.
4. The durable-store prototype command in the persistence section passes. Measured: 6 pass, 0 fail, exit 0; log at `evidence/phase3-durable-store-prototype.tap`. The rollback branch is not taken.

A missing section, an unsigned report, an unfrozen survivor test or a new suite failure keeps Phase 2 open. No production AACI code is written before closure.

## Review signatures

Reviewer 1: ACCEPT — independent re-reviewer (verified durable Phase 0 logs, the comparison gate at PASS, the 6/6 prototype run, and the resolved TCB and invariant findings).
Reviewer 2: ACCEPT — independent re-reviewer (verified all four prior blockers closed, including the second clauses of I05/I16/I17 and the untracked-fixture limitation).

Phase 2 status: CLOSED. IEIF G0 status: CLOSED. All four exit-gate conditions measured pass; no verification or branch-isolation gate was weakened. This closure authorises Phase 3 work only under the plan's separate-branch and coverage-map gates.

# Pi Swarm

The runtime is one script: `pi_swarm.mjs`. Planner, workers, and independent verifiers use Pi SDK sessions. With `NVIDIA_API_KEY` in `.env`, the default model is DiffusionGemma.

The planner creates **one shared solution plan per tree**. All four workers independently solve the complete same task using that plan. The controller copies its strategy, instruction and focus to A/B/C/D; each branch has its own workspace, verifier, private history and repair revisions. This is the user's chosen planning policy; the original folder requested distinct branch strategies.

## Run

```sh
PI_SWARM_CHECK=/path/to/check.json node pi_swarm.mjs /path/to/workspace /path/to/new-output "Your task"
```

The output directory must be new and outside the source workspace. Verified selection requires executable checks and the configured local Docker image. Four fixed branches revise independently; selection waits until all branches finish.

### Official Benchmark (`benchmarks/humaneval-plus/`)

`benchmarks/humaneval-plus/` is tracked as an empty folder in Git (`.gitkeep`), while local dataset files and generated task workspaces inside `benchmarks/humaneval-plus/*` are gitignored. Point `PI_SWARM_CHECK` and the workspace argument at your locally prepared HumanEval+ task directory:

```sh
PI_SWARM_CHECK="$PWD/benchmarks/humaneval-plus/tasks/HumanEval_132/check.json" \
  node pi_swarm.mjs \
  "$PWD/benchmarks/humaneval-plus/tasks/HumanEval_132/workspace" \
  "$PWD/benchmarks/humaneval-plus/runs/HumanEval_132/out" \
  "$(cat "$PWD/benchmarks/humaneval-plus/tasks/HumanEval_132/workspace/task.md")"
```

### Live Monitor (`--monitor`)

Launch the read-only local web dashboard directly from `pi_swarm.mjs` (or via `npm run monitor`):

```sh
# Launch monitor on default port 4173:
node pi_swarm.mjs --monitor

# Specify port or point at an active/historical run:
node pi_swarm.mjs --monitor --port 8787
node pi_swarm.mjs --monitor --run /path/to/output --mode live-tail --port 4173

# Run offline verification suite:
node pi_swarm.mjs --verify-offline
```

Key Monitor Features:
- **4-Branch Comparison & Verdict Diff**: Canonical side-by-side comparison across branches 1–4, gold champion attribution ribbon (`🏆 CHAMPION`), checks summary badges, `R_SPR` reward badges, deduplicated blockers, and LCS line-by-line diffs.
- **Live Rate & Benchmark Control Plane**: Real-time `API / minute` rate card (`#metric-rpm`, 40 RPM NVIDIA NIM ceiling), `▶ Resume Benchmark`, `↻ Retry Interrupted`, and graceful `⏸ Pause After Task` controls, plus `/api/health` and PC local-timezone timestamps.
- **Interactive Replay Timeline Scrubber**: Step-by-step playback (Play/Pause/Step/Jump), direct seek slider (`#replay-slider`), and dynamic workspace state reconstruction at any step.
- **Live Conversations & Auto-Follow**: Real-time keyword search, role and branch filtering, auto-follow streaming toggle, and chat-bubble view.
- **Standalone Offline Exports**: One-click export to self-contained static HTML (works over local `file://` with 0 external network requests) and structured session JSON.

## NVIDIA NIM HTTP limits

Live SDK HTTP is supported only for HTTPS NVIDIA NIM requests to `integrate.api.nvidia.com`; other SDK sessions may run offline only when they make no native HTTP request. One shared controller covers planners, workers, verifiers, comparators, proposals and inherited policy-evaluation children in the active process tree. Its defaults are 10 physical attempts per rolling minute, one in-flight response stream, separate 6-second minimum spacing, and offline engineering ceilings of 200 attempts or one hour per run. These are per-run limits; each later top-level run starts a new rolling window, so they are not account-wide quotas. Each 429 retry is a new attempt. SDK retries are disabled while the controller applies bounded shared 429 backoff. Empty-output recovery retries only after complete, known-safe telemetry; otherwise the attempt stops as unresolved. Historical comparison and replay commands stay offline. The run ceilings are not approved live budgets, and physical-attempt-inclusive tokens/spend remain unknown without provider-side usage and pricing evidence. Settings and report semantics are documented in [NIM HTTP transport and run budgets](docs/nim-http-limiter.md).

## Comparative selection

After all four branches finish, only each final revision with successful worker execution, executable PASS and fresh exact-revision ACCEPT enters the pool. Zero qualified candidates means no export; one is `SOLE_VERIFIED`, with no superiority claim. Multiple qualified solutions receive a read-only DiffusionGemma comparison using the same Pi SDK/model. The rubric is task fit, robustness, source-supported efficiency and clarity. The controller validates the input digest, complete candidate assessments and candidate-scoped source references, then rechecks artifacts and trusted checks. Malformed output has one bounded format recovery; exhausted or UNKNOWN comparison preserves all eligible solutions as `VERIFIED_CANDIDATES`, leaves `champion` null, and stops without a guessed ranking. Copies are exported to `OUTPUT_DIR/verified/T1/A1` (and each other eligible final revision); CLI exit status is zero. Artifact/check integrity, world publication and export failures remain fatal.

`tree.selection`, `comparisonInput`, `comparisonResult`, `comparisonResponses` and `comparisonAttempts` record the decision and evidence. An undecided ranking adds source-bound `tree.verifiedCandidates` and checked export records in `run.verifiedCandidates`; the stop reason is `verified_candidates_champion_undecided`. Comparative explanations are **model interpretations**, not additional verified facts or measured benchmarks. New comparison inputs use protocol version 2: readable source lines have IDs such as `candidate-2:L17`, and evidence cites `{ "sourceRef": "candidate-2:L17" }`. Each reference resolves to a nonblank source line of that exact candidate. A bounded repair receives the actual validation error. References prove source presence; they do not prove an explanation correct. Archived protocol version 1 retains its literal quote and exact request semantics. Private branch histories are excluded.

A `TIE_REPRESENTATIVE` means **no unique quality winner**. The existing `champion` export contains a verified representative, chosen administratively by artifact hash then revision UID from the tied top candidates; its `selectionKind` and receipt make this explicit. Historical worlds retain their original recorded selection rule and effort criterion. For new comparative worlds, a redacted task whose original text hash cannot be reconstructed remains publishable, but historical replay returns `UNOBSERVED` with `task_text_unavailable_after_redaction`; it cannot certify a different task as the original. Comparison attempts are included in tokens, elapsed time and the user-confirmed free NIM billing assumption. No additional runtime flag or dependency is required.

## Scoreboard

Show one snapshot:

```sh
node pi_swarm.mjs --scoreboard /path/to/output
```

Watch the run in a second terminal:

```sh
node pi_swarm.mjs --scoreboard /path/to/output --watch
```

You can also supply the path to `run.json`. Watch refreshes every two seconds, waits if the initial snapshot is missing, and exits when a final report arrives. Ctrl-C stops watching. This command reads the report without loading `.env`, Pi SDK, or Docker.

The columns follow the original scoreboard: Branch, Expand, Verified, Eligible, Terminal, Private, Promoted, Injected. Details show the current revision, checks, review, and recorded champion. `?` means unknown. A running snapshot older than 15 minutes is marked STALE.

- Verified means a recorded exact-revision `PASS + ACCEPT` with matching check and artifact identities.
- Eligible means the finalized selection pool.
- Private counts active records owned by that exact run, task, tree and worker. Older reports without the ledger show `?`.
- Promoted counts this run's verified solution candidates.
- Injected tracks verified candidate IDs supplied to a later planner. Diagnostic feedback supplied to planners is shown separately.

Example from the completed three-tree diagnostic:

```sh
node pi_swarm.mjs --scoreboard reports/2026-10-04-three-trees/attempt-2/run
```

## Extraction progress

Parts 1–6 implement the terminal scoreboard, durable private memory, verified shared facts, bounded planner retrieval, native own-worker recall, protected forgetting and deliberate note authoring. `run.json` contains `memorySchemaVersion: 1`, `memoryRecords`, a run UUID, a task hash and stable per-tree worker identities. Records have source revision bindings, content and record hashes, and an identical `memory_created` entry in `events.jsonl`. Completed summaries and diagnoses also bind final artifact/check evidence.

Worker summaries are private `info`; controller diagnoses are private `episode`. Both remain unverified, including records from accepted revisions. A continuing worker receives only its exact parent's episode through the existing diagnosis prompt. `revision.memoryReceipt` records supplied private IDs and exclusions with reasons. Invalid required parent evidence prevents that worker from running. Worker summaries are saved but are not automatically injected.

After all four branches finish, an eligible terminal `PASS + ACCEPT` revision can produce a global verified fact linked to its unchanged private source. The fact certifies that exact artifact and check snapshot; it does not verify every sentence of the worker's summary. `tree.memoryPromotions` and events record successful, skipped and rejected promotions with reasons.

Later planners reauthorize source records and actual artifacts/checks before retrieval. Verified facts use the original relevance ranking; measured diagnostic observations have a separate untrusted label. One section shares an eight-entry, 4096-byte UTF-8 budget. `tree.memorySection` and `tree.memoryReceipt` record exact supplied bytes, IDs, hash and omissions, including the same frozen section in format repair prompts. Invalid prior-outcome evidence is omitted with a reason.

Workers can call the native Pi SDK tool `memory_recall({query, limit?})` to search earlier completed history and their newly authored notes, belonging to their own run, tree and branch. Queries are limited to 2048 UTF-8 bytes; the entry limit defaults to eight and is capped at eight. Original relevance ranking selects that many entries before packing a 4096-byte untrusted JSONL section. Completed summaries and diagnoses require unchanged source files and check bindings. Failed-revision notes remain useful diagnostics and never become verified through recall.

`memory_remember({content,tags?})` saves a private unverified `info` note that can be recalled or forgotten immediately in the same worker revision. Input and redacted content must each fit 4000 UTF-8 bytes; there is no silent truncation. Optional tags accept at most 16 distinct nonblank strings, each at most 64 UTF-8 bytes. Omitted tags default to `[]`; literal order, case and spacing are preserved. Tags are copied and redacted before hashing; invalid bounds or duplicates after redaction also reject. Controller-bound `revision.memoryRemembers` receipts and `memory_remember` events prove authorship before success. Notes use `origin: "worker_remember"` and null final artifact/check hashes, remain unverified after completion, and cannot supply verified promotion. Relevance, entry and rendering limits still apply: a valid stored note may be omitted from a recall result. Only workers receive these tools.

For example, `memory_remember({content:"Equality needs a strict comparator.",tags:["boundary"]})` allows `memory_recall({query:"boundary"})` to find that note even though its body lacks the label. The existing scorer uses three points per matching tag token, one per matching body token, and two for a body phrase match. Matching normalizes tokens; stored tags and the recall result JSON stay unchanged. Tags do not change a note's trust.

`revision.memoryRecalls` and `memory_recall` events record query hashes, cutoff revision, supplied IDs, omissions, exact bytes and text hashes. `PREPARED` means the controller prepared text; model delivery requires separate SDK/provider evidence. Rejected callbacks record a reason and no returned-memory hash. Other workers' exclusions stay in the controller report. Planner and verifier sessions cannot use this tool.

Workers can call `memory_forget({memoryId, reason?})` to retire a deliberately authored note or an earlier completed summary they authored. Reasons are limited to 1024 UTF-8 bytes. Controller episodes, verified facts and their source summaries are protected. The original `memoryRecords`, authoring receipts and creation events stay unchanged; `memoryForgetSchemaVersion: 1`, append-only `memoryForgets` and `memory_forgotten` events bind each action to its source hash and authenticated revision. Forgotten notes are omitted from recall with reason `forgotten` and excluded from the scoreboard's active private count. Invalid lifecycle evidence fails closed. A successful result follows persistence; cancellation after the commit point can suppress the result while retaining the audited action. Persistence failure cannot produce a success result.

Retirement affects future recall and active counts. Text already delivered in the current SDK session remains in its conversation history.

Later-tree workers start from the original baseline with new private identities. Private histories stay branch-local. A new run does not automatically load old memory. Workers have no global recall or verified write authority. A verified champion or an undecided verified pool ends the run.

Remember is limited to private info and 4000 UTF-8 bytes rather than the original's broader types and 4096-byte content ceiling. Full session authorization and cross-run loading are outside this extraction.

See the [Part 3 evidence](reports/2026-10-04-extraction-part-3/REPORT.md), [Part 4 evidence](reports/2026-10-05-extraction-part-4/REPORT.md), [Part 5 evidence](reports/2026-10-05-extraction-part-5/REPORT.md) and [Part 6 evidence](reports/2026-10-05-extraction-part-6/REPORT.md).

## Completed-tree records

Each finalized tree now publishes `OUTPUT_DIR/trees/T1/world.json` (and `T2`, etc.). Publication follows all four branch endings, the final evidence board and memory promotion; it precedes the next tree or verified-solution export. `run.json` stays schema 2 and records the world receipt. `events.jsonl` gains `tree_world_recorded`. Trees stopped by planning/shared-integrity failures before finalization do not publish a completed world. A publication failure ends the run before another tree or verified-solution export.

The world records the task, original baseline and trusted-check hashes, assignments, revision lineage, final board/champion, scoped memory receipts and tree-local usage. A versioned `explorationPolicy` identifies the fixed four-branch rules and configured limits; every tree binds the hash of its redacted persisted view. `runtimeSha256` separately identifies the script bytes. This identity does not introduce an editable policy or change prompts, scheduling or selection.

World schema 1 wraps a canonical JSON `payload` with `payloadSha256`. `tree.worldReceipt` additionally binds the exact file bytes, path and run/tree/task/policy identities. The script exports `readTreeWorld(file, receipt)` to check those bindings against the controller receipt in `run.json`. `writeTreeWorldOnce` publishes a complete file atomically and refuses an existing destination, even if its contents match. Files are read-only by default; their owner can still alter or delete them, which a trusted unchanged receipt detects.

Attempt `request` receipts hash the exact UTF-8 string passed to `session.prompt`, including retry changes, and record tools, cwd and configured model/thinking context. They do not add raw prompts. `promptSubmitted` records whether the controller invoked that SDK method, not provider delivery. SDK system messages and tool continuation content are not captured. Missing measurements retain their existing null/reason fields, including the separate user-confirmed free-NIM billing assumption.

These records prepare auditable history. Artifact paths are references, not embedded baseline/artifact archives; file integrity does not certify later artifact changes or authorize a solution. The snapshot precedes final run stopping and exported-champion validation. Historical reports without request receipts cannot be treated as exact replay context.

## Exploration actions

The fixed controller now records its execution requests using action schema 1:

- `BATCH` admits the four initial own-head expansions together. Branch loops then finish independently.
- `CONTINUE` admits one next revision from its exact completed parent and unchanged assignment.
- `STOP` seals a controller-determined branch ending, or applies the existing run stopping rule after the immutable completed world is recorded.

The script exports `observeExploration`, `validateExplorationAction` and `dispatchExplorationAction`. The pure validator uses a controller observation; live dispatch builds that observation again and checks the same rules. Requests bind the run/tree/task/policy and observed-prefix hash. Continuation targets also bind the branch, parent UID/hash, assignment hash and next revision index. Dispatch reserves all targets synchronously before awaiting persistence, so a duplicate or stale request cannot admit the same head again. A rejected batch reserves nothing.

`tree.explorationActions` stores copied, frozen admission receipts; each revision's `explorationActionId` links to its admitting target. Observations contain completed heads and controller check/review/lifecycle signals, with ongoing output and private prose omitted. `exploration_action` events persist the same receipts. Run-stop receipts live in `coordinator.explorationActions` after publication, preserving the world file. `ADMITTED` records a validated reservation; a successful dispatch return follows persistence. It does not mean the worker succeeded or the revision was verified.

Actions request execution steps. Checks, fresh review, lineage and final controller eligibility still determine solution authority. Action fields cannot supply a verdict, status, champion, alternate assignment or modified checks. STOP requests must match the existing controller ending; voluntary early stopping and configurable scheduling are outside this step. The command, four-branch policy, prompts, tools, report/world schemas and memory rules retain their contracts.

This supplies the shared legality gate for live execution and historical replay. D1 worlds without action receipts cannot be treated as observed action histories. See the [D2 contract](reports/2026-10-05-dream-rsi-step-2/CONTRACT.md).

## Historical replay

```sh
node pi_swarm.mjs --replay WORLD_JSON INPUT_JSON NEW_OUTPUT_JSON
```

Input schema 1 contains `receipt`, `context` and `steps:[{request,initialRequestHashes}]`. Use the independent world receipt from `run.json`; do not derive a replacement anchor from the world being checked. Context binds the recorded run, tree, task, runtime, policy, baseline and checks. Each expansion requires ordered `{revisionUid,sha256}` witnesses for its recorded first worker SDK input. The exact projection and schema are in the [D3 contract](reports/2026-10-05-dream-rsi-step-3/CONTRACT.md).

Replay starts with four seeds. An exact action and matching inputs advance to the next captured observation, revealing only the completed heads visible there. A different legal action or missing input returns `UNOBSERVED`; an illegal action returns `INVALID_ACTION`. Neither advances the prefix. The command stops on the first refusal, writes the visible transitions and final view, and refuses to overwrite an output file. Empty steps inspect the starting prefix. Exit 0 means every requested step was supported; a reported refusal exits 1. Import or input-integrity failures produce no replay report.

The import API is `openHistoricalReplay(file, receipt, context)`, returning frozen `observe()` and `step(request, initialRequestHashes)` methods. Neither API nor command runs Pi SDK, a model, tools, Docker or historical artifact checks. Command dispatch precedes `.env` and normal-run settings.

After the recorded tree actions, completion exposes coarse terminal outcomes, historical selection and tree usage with `historicalOnly:true`. This does not authorize a current solution. Full provider sessions, arbitrary alternate schedules, run STOP, cross-tree replay, adaptive policy evaluation and automatic improvement remain outside this step. The implementation is exact historical playback, without a Dream-RSI fidelity or performance claim.

## Historical policy action-trace comparison

```sh
node pi_swarm.mjs --compare WORLD_JSON INPUT_JSON NEW_OUTPUT_JSON
```

Input schema 1 contains `receipt`, the recorded source `context`, and `candidates`. Each candidate is a versioned prescribed output sequence: `{schemaVersion:1,id,revision,steps:[{request,initialRequestHashes}]}`. The incumbent is reconstructed from the recorded policy and history. Candidate identity is separate from the recorded source-policy hash. Reports preserve copied inputs, canonical trace/criterion hashes, outcomes and the visible prefix of each isolated replay. Empty candidates inspect only the incumbent. The API is `compareHistoricalPolicies(file, receipt, context, candidates)`; [D4 contract](reports/2026-10-06-dream-rsi-step-4/CONTRACT.md).

Only a complete, fully supported trace can score. For new worlds, one solution credit requires an exactly eligible recorded champion or an undecided verified pool; more accepted branches add no bonus. Its criterion is revision 3. Older worlds retain their recorded champion-only criteria. Effort includes comparison SDK attempts for comparative policies, alongside planner, worker and verifier attempts, including failures and retries. Token-measurement coverage is separate. Recorded usage retains nulls/reasons and the user-confirmed free-NIM billing assumption. Replay's zero new model calls does not erase historical effort.

Unsupported, truncated, extra or illegal traces remain unscored. Complete matching traces on the same world tie. An unsupported alternative provides no comparative evidence; the report does not name the incumbent a winner. Exit0 means all traces are comparable; exit1 retains a report for incomplete support. Malformed input/source integrity and existing output paths refuse publication. This command bypasses dotenv, SDK, model and Docker initialization.

This compares finite policy outputs, without executing adaptive policy code or deploying changes. Mechanical tests establish inspectable comparison and coverage. Faster work, better correctness and lower live cost require fresh resource-matched online evidence; historical ties cannot establish those benefits.

## Bounded branch continuation replay

```sh
node pi_swarm.mjs --compare-continuations tests/fixtures/continuation-replay/pool.json /tmp/continuation-comparison.json
```

The output must be a new file. This offline command replays each branch's own recorded revision chain under stagnation tolerances1 and2, using the same declared world pool. It keeps the recorded expansion ceiling, shared plan, checks and exact-revision verification gates. It does not run the SDK, tools or Docker, change live defaults, or export a champion. Source runtimes are restricted to the pinned compatible7c,0c and1dc versions and the exact executing script.

Input schema1 is `{schemaVersion:1,worlds:[{id,file,receipt,context}]}`. Every world has a unique ID and independent file/payload receipt; use its controller `worldReceipt` and exact source context. File and receipt paths resolve relative to the input JSON. The API `openContinuationReplay(file,receipt,context,{schemaVersion:1,id,maxStagnantExpansions})` exposes frozen `observe()` and `step(branchId)` views, showing only consumed revisions. `compareContinuationPolicies(input)` evaluates both rules and identifies each world's recorded incumbent. Raw private histories and future revisions are omitted.

A completed supported world earns one historical solution credit if at least one final branch head passes the exact eligibility gate. Effort counts its planner/format repairs and consumed worker/verifier attempts, including failures and retries. Historical comparator calls are excluded: champion comparison remains unobserved in this pilot. Missing continuations are `UNOBSERVED`; missing attempt coverage nulls scores. Either condition in any world blocks all aggregate scores, while diagnostic views remain available. Available token/tool/elapsed measurements retain unknown fields and reasons. New replay elapsed time is reported separately. The source's user-confirmed $0 NIM billing assumption, if applicable, retains that label.

The two captured oracle worlds demonstrate a trade-off: tolerance1 obtains0/2 eligible worlds with34 recorded attempts; tolerance2 obtains1/2 with50. These are deterministic offline SDK captures with real Docker checks. They demonstrate replay mechanics, without establishing live DiffusionGemma repair benefit, speed, safety, learned policy improvement or automatic adoption. Stored transitions remain conditional observations; complete provider conversations and scheduling effects are not captured. [Contract and evidence](reports/2026-10-07-continuation-replay/CONTRACT.md).

Exit0 means the whole pool is supported and scored. Exit1 retains diagnostics for an unsupported/unscorable pool. Malformed or changed source evidence publishes no report. Existing `--replay` and `--compare` keep their original contracts.

### Dream-RSI paper objective

The report now includes a separate `paperObjective` for [Dream-RSI v2, Equation1](https://arxiv.org/html/2609.14858v2#S3): normalized quality–discovery-call hypervolume minus `lambda` times mean completed batches per discovery call, averaged across the unchanged world pool. Its five budget preferences are0/.25/.5/.75/1. Zero-call entries contribute zero to the penalty with denominator5. Dominated points leave the quality frontier but still contribute to the penalty.

The pure exported API is `scoreDreamRsiObjective({schemaVersion:1,lambda,worlds})`. Each world has `{id,referenceDiscoveryNodes,referenceBestScore,budgetSweep}`; each sweep entry has `{rho,discoveryNodes,bestRevealedScore,completedBatches}`. Quality is `clip(bestRevealedScore/referenceBestScore,0,1)`. The reference counts all evaluated non-root historical nodes, and the reference score is the world's best recorded node score. A completed nonempty batch counts one sequential round; it is not branch depth or an SDK attempt. Inputs are copied, validated and outputs frozen. Caller-supplied numbers are arithmetic inputs, not authenticated measurements or solution authority.

Supply `lambda` explicitly: the paper gives no numeric default. Null inputs, incomplete sweeps or nonpositive normalizers produce `UNAVAILABLE` with named reasons. Available components survive, but an unavailable world prevents an aggregate score; it is never dropped. Invalid or inconsistent inputs are rejected. A negative objective is permitted when the penalty exceeds the area.

Existing continuation replay captures lack task-defined best-revealed quality, the five-preference trajectories and decision-batch measurements. Their `paperObjective.value` therefore stays null, with receipt-linked source node counts and missing terms. Both policies are marked unevaluated for this objective. Historical eligible-world/SDK-attempt scores and CLI exit semantics remain unchanged. This arithmetic and continuation-report interface does not establish fresh repair benefit or adopt a policy. The separate opt-in planner update below collects fresh captures and adds an adoption gate. [Arithmetic contract and verification](reports/2026-10-07-replay-equation/CONTRACT.md).

### Fresh policy pilot

The [D5a report](reports/2026-10-06-dream-rsi-step-5-pilot/REPORT.md) compares the existing stagnation settings1 and2 on two fresh tasks, keeping four branches and equal tree/revision ceilings. Three selected exports passed independent withheld checks. The changed continuation rule was never exercised, and rate limits affected the runs, so the observed effort differences do not establish a policy improvement. The default fixed policy is retained.

SDK default zero token metadata is reported as unknown with a reason. Known positive subtotals survive partially measured sessions, including failed calls. An explicit provider zero is indistinguishable from SDK defaults through this interface and is also left unknown. The NVIDIA NIM $0 billing assumption is unchanged.

## Evaluated changes between trees

Enable the bounded automatic controller with:

```sh
PI_SWARM_POLICY_IMPROVEMENT=1 \
PI_SWARM_POLICY_EVAL_TASKS=/path/to/policy-evaluation-tasks.json \
PI_SWARM_CHECK=/path/to/your/check.json \
node pi_swarm.mjs /path/to/workspace /path/to/new-output "Your task"
```

After a completed unsuccessful tree, eligible stagnation can propose one more tolerated repeated state. Four branches, maximum revisions/trees, assignments, checks, fresh verification and all-terminal selection stay fixed. The next tree uses a changed policy only after fresh independent-task evaluations pass: the changed continuation actually occurred, no task lost a verified result, SDK attempts decreased, and fully measured tokens/tools did not increase. Otherwise the controller records `RETAINED`. Stopping on a champion, an undecided verified pool, limits, repeated outcomes, missing checks or infrastructure failure precedes policy evaluation.

A policy evaluation pack uses `{"schemaVersion":1,"tasks":[{"id":"unique-id","workspace":"./workspace","check":"./check.json","task":"Independent evaluation task"}]}`; paths are relative to the pack. Tasks require executable checks and differ from the discovery task. Every arm is a fresh one-tree ordinary run with policy improvement disabled. Evaluation overhead is additional work and is included in overall usage; per-tree worlds retain discovery-only usage.

`run.json` keeps the initial `explorationPolicy`, each tree's frozen `explorationPolicy`, paired `policyEvaluations`, and source-bound chained `policyUpdates`. Evaluation outputs live under `policy-evaluations/E1/...`; events record evaluation boundaries and `policy_update_recorded`. Each completed arm requires a validated schema1 historical context and records its `READY` proof. Missing usage or failed trials cannot earn deployment. Changed input/check/report/world/export/source evidence stops continuation. Positive measured provider costs aggregate numerically; incomplete coverage remains unknown, and NIM $0 remains a user-confirmed assumption.

The default proposal is a bounded fixed heuristic with an evidence gate. The optional guidance mode below revises planner instructions; it does not train model weights or execute arbitrary learned policy code. Pack identity checks cannot prove semantic task independence. Passing development evaluations is provisional evidence; general speed, safety or agency benefit is unproven. [D5b report](reports/2026-10-06-dream-rsi-step-5b/REPORT.md), [contract](reports/2026-10-06-dream-rsi-step-5b/CONTRACT.md) and [gap audit](reports/2026-10-06-dream-rsi-step-5b/GAPS.md).


## Measured partial repairs

An optional `criteria` catalog in your existing check JSON runs each trusted executable criterion as well as the main suite:

```json
{"image":"python:3.11-slim","files":"./checks","command":["python","/checks/check.py"],"timeoutMs":20000,
 "criteria":[{"id":"boundary","command":["python","/checks/boundary.py"]},
             {"id":"duplicates","command":["python","/checks/duplicates.py"]}]}
```

Stable unique IDs identify measured progress. If one criterion starts passing while the overall check still fails, that branch can make another repair within its existing limits. Unchanged states and cycles still stagnate. Overall PASS requires both the suite and every criterion to pass; executable failure/UNKNOWN and model claims cannot manufacture success. Evidence is bound to the exact revision, artifact, check snapshot and catalog, including private feedback and shared memory. Without a catalog, the existing coarse progress behavior is retained. Additional criterion commands incur additional checks.

## Evaluated planner instructions

Add `PI_SWARM_POLICY_PROPOSAL=planner-guidance` to the evaluated-update command above. After an unsuccessful completed tree, one no-tool Pi session asks the configured model for reusable planner guidance. The controller accepts only bounded guidance JSON, then runs fresh incumbent/candidate development arms. Deployment requires the exact guidance to reach the planner input, genuinely changed assignments, no verified loss, and the existing measured resource gate. Guidance-only updates preserve branch limits and require fresh discovery checks and verification.

To supply initial instructions explicitly, set `PI_SWARM_PLANNER_GUIDANCE=/path/guidance.json`:

```json
{"schemaVersion":1,"guidance":["Check strict boundaries, duplicates and preservation of the input in every approach."]}
```

Empty guidance adds no bytes to the default planner prompt or policy. Nonempty lines are normalized, redacted and bounded to eight unique lines and 4096 UTF-8 bytes. The same frozen guidance reaches planner format repair. Malformed, unchanged, failed, unmeasured or unexercised proposals keep the incumbent.

`policyProposals` records model authorship and attempts. Evaluations and deployment receipts name the exact proposal hash and source world. Planner input receipts and the actual child-world witness bind assignment/delivery evidence. Overall usage includes discovery, proposal and evaluation work; per-tree worlds contain discovery only. Session input receipts do not prove provider delivery. These mechanisms do not establish net speed, safety, generalization or agency; the [C/G/B contract](reports/2026-10-06-progress-and-guidance/CONTRACT.md) defines the verification and live comparison gates.

The [completion report](reports/2026-10-06-progress-and-guidance/REPORT.md) records 730 passing current checks and four ordinary live DiffusionGemma runs. All three selected exports passed visible and withheld checks. The pilot showed no benefit: adaptive runs verified 1/2 tasks with 71 inclusive SDK attempts, versus fixed 2/2 with 25. Guidance was proposed and evaluated once, but no update reached later discovery; aggregate tokens were incomplete. [Gap audit](reports/2026-10-06-progress-and-guidance/GAPS.md).

### Equation score connected to planner updates

Use the schema2 evaluation pack to require a higher Equation1 score before adopting planner guidance:

```sh
PI_SWARM_POLICY_IMPROVEMENT=1 \
PI_SWARM_POLICY_PROPOSAL=planner-guidance \
PI_SWARM_POLICY_EVAL_TASKS=/path/to/planner-equation-evaluation-tasks.json \
PI_SWARM_CHECK=/path/to/your/check.json \
node pi_swarm.mjs /path/to/workspace /path/to/new-output "Your task"
```

The new pack is `{schemaVersion:2,objective:{schemaVersion:1,id:"dream-rsi-v2-equation-1",lambda:0.1},tasks:[...]}`. Supply finite nonnegative `lambda` explicitly; 0.1 is a project choice. Schema1 packs retain their existing adoption rules.

Changed guidance changes worker inputs, so the controller runs both guidance versions afresh. For each task it freezes both captures as a shared reference: B counts their non-root revisions and S is their best measured binary exact PASS+ACCEPT quality. Each version then independently replays its own recorded admission groups at five budgets, `floor((1-rho)*B)`, resetting the revealed prefix each time. Groups must fit wholly and have revealed parents; the initial four-worker batch cannot be split. The score uses best revealed quality and completed nonempty **offline replay batches**, without treating asynchronous live actions as measured sequential latency.

This is a `FRESH_PAIRED_CAPTURE_BUDGET_REPLAY` adaptation of the equation. The paper evaluates policies on one common fixed historical world; this implementation compares changed planner guidance using separate fresh captures and shared reference values. It does not reproduce that same-world policy experiment. Budget sweeps consume recorded outcomes; they do not rerun model/tool interactions under alternate budgets or schedules. Binary quality supplies no partial credit; these budget cuts are a project rule. Any unknown review, missing measurement, incomplete task pool or S=0 makes adoption unavailable.

Deployment requires strictly greater complete candidate score **and** all existing gates: changed planning exercised, no per-task verified loss, fewer inclusive SDK attempts, and fully measured tokens/tools without increase. A tie, worse score or unavailable evidence records `RETAINED`. Source-linked `plannerObjective` references, trajectories and batch receipts are recorded in `policyEvaluations`; deployment authorization recomputes them. Removing or changing evidence cannot substitute a claimed score. Hashes detect disagreement with retained controller evidence; they do not authenticate a report against its owner's replacement of every anchor.

The selected guidance reaches the next tree's planner. Its four workers receive the same resulting plan and still need fresh executable PASS and exact-revision ACCEPT. Replay grants no solution authority and adds no model, tool or check calls; fresh evaluation overhead remains in usage. The user-confirmed $0 NIM billing assumption remains labeled as an assumption. Offline acceptance tests establish this connection; live DiffusionGemma repair benefit, net speed and general reliability remain unverified. [Acceptance contract](reports/2026-10-07-planner-equation-update/CONTRACT.md).

## Verifier repair diagnosis

For failed checks, the verifier now requests a concise existing `BLOCKER` naming the failed requirement, supported source condition and minimal repair target. It must state an undetermined cause when the evidence does not establish one. Source-derived examples are labeled as reasoning rather than executed checks. The same branch's next worker receives this feedback through the existing protected parent diagnosis; acceptance still requires fresh exact PASS + ACCEPT. This instruction improves the requested diagnosis format; it does not guarantee that the model finds the cause or repairs the task. [Scope and checks](reports/2026-10-06-verifier-diagnosis/CONTRACT.md).

## Terminal-RSI × Harness² Production Architecture

For live multi-tree benchmarks (including the 80-task Official LiveCodeBench v6 Hard suite in `benchmarks/livecodebench-hard/`), `pi_swarm.mjs` integrates:

1. **Success-Prioritized Reward (`computeTerminalRsiReward`, $R_{\text{SPR}} = S + \frac{P}{P + D'_f}$)**:
   - Strictly separates unverified partial test progress ($R_{\text{SPR}} < 1.0$) from verified completion ($R_{\text{SPR}} \ge 1.0$).
   - Parses LiveCodeBench (`PASS X/Y`, `PUBLIC`/`PRIVATE` case index), `criteria` manifests, CTRF JSON, `pytest`, Node.js TAP (`node --test`), `cargo test`, and JUnit XML reports out of the box.
2. **Uniform Shared Plan with Post-`T1` Adaptive Branch Count (`determineAdaptiveBranchCount`)**:
   - `T1` always executes all **4 branches (`A, B, C, D`)** on the exact same shared planner plan, prompt, and tools.
   - In `T2` and `T3`, the planner can output `"recommendedBranches": 1..4` (with an automatic system fallback based on $R_{\text{SPR}}$ and failure convergence) to dynamically adjust the number of parallel branches (`1` to `4`) while every spawned branch in that tree still executes that tree's single shared plan.
3. **`INV` vs. `DOM` Failure Splitting & Verified Experience Library (`benchmarks/livecodebench-hard/library/`)**:
   - `planTree()` separates prior tree failures into `invExecutionFailures` (syntax/runtime crashes) and `domAlgorithmicFailures` (counterexamples and `TimeLimitExceeded`).
   - Verified `R1 -> R2` and cross-tree (`T1 -> T2/T3`) rescues are screened by `screenRunbookLeakage()` and persisted into domain-indexed `INDEX.md` / `EXPERIENCE.md` files for future planner retrieval.
4. **40 RPM NVIDIA NIM Rate Pacing & Cross-Process Sliding Window (`PI_SWARM_NIM_WINDOW_PATH`)**:
   - Live `nvidia-diffusiongemma` runs default to `40 RPM` (`1500ms` min spacing, 12 bounded 429 retries) and persist their rolling 60-second request timestamps across sequential benchmark tasks so back-to-back runs never burst past the provider rate limit.
5. **Configurable Workspace Deliverables**:
   - `check.json` supports an optional `"deliverables": ["path/to/file.py", ...]` array (defaulting to `["solution.py", "answer.txt"]`) injected into worker instructions.

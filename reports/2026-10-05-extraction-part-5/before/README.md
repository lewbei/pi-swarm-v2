# Pi Swarm

The runtime is one script: `pi_swarm.mjs`. Planner, workers, and independent verifiers use Pi SDK sessions. With `NVIDIA_API_KEY` in `.env`, the default model is DiffusionGemma.

## Run

```sh
PI_SWARM_CHECK=/path/to/check.json node pi_swarm.mjs /path/to/workspace /path/to/new-output "Your task"
```

The output directory must be new and outside the source workspace. Verified selection requires executable checks and the configured local Docker image. Four fixed branches revise independently; selection waits until all branches finish.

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

Parts 1–4 implement the terminal scoreboard, durable private memory, verified shared facts, bounded planner retrieval and native own-worker recall. `run.json` contains `memorySchemaVersion: 1`, `memoryRecords`, a run UUID, a task hash and stable per-tree worker identities. Each record has source revision/artifact/check bindings, content and record hashes, and an identical `memory_created` entry in `events.jsonl`.

Worker summaries are private `info`; controller diagnoses are private `episode`. Both remain unverified, including records from accepted revisions. A continuing worker receives only its exact parent's episode through the existing diagnosis prompt. `revision.memoryReceipt` records supplied private IDs and exclusions with reasons. Invalid required parent evidence prevents that worker from running. Worker summaries are saved but are not automatically injected.

After all four branches finish, an eligible terminal `PASS + ACCEPT` revision can produce a global verified fact linked to its unchanged private source. The fact certifies that exact artifact and check snapshot; it does not verify every sentence of the worker's summary. `tree.memoryPromotions` and events record successful, skipped and rejected promotions with reasons.

Later planners reauthorize source records and actual artifacts/checks before retrieval. Verified facts use the original relevance ranking; measured diagnostic observations have a separate untrusted label. One section shares an eight-entry, 4096-byte UTF-8 budget. `tree.memorySection` and `tree.memoryReceipt` record exact supplied bytes, IDs, hash and omissions, including the same frozen section in format repair prompts. Invalid prior-outcome evidence is omitted with a reason.

Workers can call the native Pi SDK tool `memory_recall({query, limit?})` to search earlier completed notes belonging to their own run, tree and branch. Queries are limited to 2048 UTF-8 bytes; the entry limit defaults to eight and is capped at eight. Original relevance ranking selects that many entries before packing a 4096-byte untrusted JSONL section. Actual source files and check bindings are revalidated. Failed-revision notes remain useful diagnostics and never become verified through recall.

`revision.memoryRecalls` and `memory_recall` events record query hashes, cutoff revision, supplied IDs, omissions, exact bytes and text hashes. `PREPARED` means the controller prepared text; model delivery requires separate SDK/provider evidence. Rejected callbacks record a reason and no returned-memory hash. Other workers' exclusions stay in the controller report. Planner and verifier sessions cannot use this tool.

Later-tree workers start from the original baseline with new private identities. Private histories stay branch-local. A new run does not automatically load old memory. There are no remember/forget tools or global worker recall. A verified champion still ends the run.

See [plan.md](plan.md), the [Part 3 evidence](reports/2026-10-04-extraction-part-3/REPORT.md) and [Part 4 evidence](reports/2026-10-05-extraction-part-4/REPORT.md).

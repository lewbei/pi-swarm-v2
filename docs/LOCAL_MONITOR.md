# Local Pi Swarm monitor

The monitor is a read-only Node HTTP server with a buildless HTML/CSS/JavaScript interface. It was tested with Node 22.23.1 and needs no package install. It binds only to `127.0.0.1`, reads the selected run report and JSONL journals, and refreshes that snapshot every 2.5 seconds. Its session index scans `run.json` records under `--sessions-root`, or the nearest ancestor named `reports` (falling back to this checkout's `reports` directory). The sidebar switches only among those saved records; it never creates placeholder sessions. It has no write route, provider client, browser action, external asset, or CORS allowance. The server emits only its loopback URL in its terminal log. The browser uses `textContent` for record values; the server redacts credential-like strings and sensitive field names before returning data, hides local filesystem path fields, caps JSONL reads at 1 MiB and 500 rows, and caps run/manifest JSON reads at 2 MiB.

All monitor routes require a loopback peer address and a `Host` header naming
`127.0.0.1`, `localhost`, or `[::1]` on the configured port. This rejects
DNS-rebinding Host values. Each JSON document is opened once, checked as a
regular file, and read from that same handle up to the configured byte cap
plus one byte, so concurrent file growth cannot bypass the limit.

## Inspect a saved run

From this checkout, launch the monitor directly from `pi_swarm.mjs` (or via `npm run monitor` / `scripts/local-monitor-server.mjs`):

```sh
# Browse saved runs under reports/ (defaults to the newest session on port 4173):
npm run monitor
node pi_swarm.mjs --monitor --port 8787

# Or point at a specific run directory and any matching journals:
node pi_swarm.mjs --monitor \
  --run "$RUN_RESULT" \
  --sessions-root "$REPORTS_ROOT" \
  --journal "$ATTEMPT_JOURNAL" \
  --manifest "$RUN_MANIFEST" \
  --accounting "$ACCOUNTING" \
  --mode replay --source-label "Saved historical replay"
```

Open `http://127.0.0.1:4173/` in a browser in the same environment. A replay is always labeled historical; refreshing only rereads files. The session index is refreshed by the page's Refresh button, while the selected snapshot polls every 2.5 seconds. Event timestamps come from saved records; when no separate arrival timestamp exists, the UI shows each record's source order instead of inventing a time. A live tail polls a local file and reports freshness as recent, stale after 15 seconds, or unknown. It does not call or subscribe to a provider.

The workspace features three primary tabs: **Timeline**, **4 Branches**, and **Conversations**, along with standalone export capabilities in the top header.

### 4-Branch Comparison & Verdict Diff

The **4 Branches** tab (`#tab-branches`) provides a canonical side-by-side comparison across all 4 swarm branches (`1`, `2`, `3`, `4`):
- **Canonical Model**: Standardizes any recorded branch naming (`1`–`4`, `A`–`D`, `branch-1`–`branch-4`) into the 4 canonical lanes, displaying cards even for unstarted or missing branches.
- **Champion Attribution Ribbon**: When a champion is decided or projected, the winning branch card is highlighted with a gold border and a prominent `🏆 CHAMPION` ribbon detailing the selection rationale.
- **Verdict & Checks Badges**: Displays formatted status badges (`PASS`, `FAIL`, `UNDECIDED`, `BLOCKED`, `PENDING`) and verification details for each branch revision.
- **Code Diff Metrics**: Summarizes additions, deletions, and total modifications (`+X -Y`), and renders syntax-highlighted LCS line diffs directly comparing worker code revisions against baseline or between branches.

### Interactive Replay Timeline Scrubber

The **Timeline** tab includes an interactive replay scrubber toolbar directly below the time axis:
- **Playback Controls**: Step Backward (`⏮`), Play / Pause (`▶` / `⏸`), Step Forward (`⏭`), Jump to Start (`⏮ Start`), and Jump to Live (`Live ⏭`).
- **Interactive Scrubber Slider**: Drag or click the range slider (`#replay-slider`) to time-travel directly to any recorded step across planner, worker, and verifier phases.
- **State Reconstruction**: Reconstructs the workspace state dynamically at the selected step index, displaying active role badges, active branch indicators, step summaries, and cumulative token/request usage up to that point.

### Live Conversation Search, Role/Branch Filtering & Auto-Follow

The **Conversations** tab features real-time search and multi-facet filtering:
- **Text Search**: Filter live and recorded messages or tool payloads by keyword in real time (`#conversation-search`).
- **Role & Branch Selectors**: Narrow the visible transcript by role (`#filter-role`: Planner, Worker, Verifier) and branch (`#filter-branch`: Branch 1–4).
- **Auto-Follow**: The **Follow live** toggle (`#follow-live-toggle`, enabled by default) automatically tracks and scrolls to the newest streaming attempt updates, gracefully suspending auto-scroll when the user manually scrolls up.

### Standalone Offline Session Exports

Export current session state directly from the top bar:
- **Export HTML (`#btn-export-html`)**: Generates a self-contained, standalone `.html` bundle embedding the complete session JSON in a safe `<script type="application/json">` tag. The exported file runs completely offline via local `file://` protocols with zero network requests or CDN dependencies, rendering the 4-branch cards and event tables.
- **Export JSON (`#btn-export-json`)**: Downloads the formatted, structured snapshot JSON for external auditing, post-mortem analysis, or offline toolchains.

No real saved-run artifacts or screenshots are included in this change; the tests use only the synthetic fixture. For another already-authorized local run, pass its directory containing `run.json` and `events.jsonl`, plus matching journal, manifest, and accounting paths when available.

## Isolation boundary

Pi Swarm branch directories keep worker files and histories separate by workflow convention; they do not create OS filesystem sandboxes. Planners receive checked Pi SDK `read`, `grep`, `find`, and `ls` tools rooted at their baseline workspace. Each worker receives checked `read`, `write`, and `edit` tools rooted at its own revision workspace; verifiers receive no file tools. The wrappers reject traversal, external absolute paths, unsafe symlink targets, and protected paths. This remains application-level containment: Node's path-based calls have a time-of-check/time-of-use race window, and the process retains its OS user's permissions. See [the file-tool boundary notes](FILE_TOOL_BOUNDARY.md) for the exact limits and offline test scope.

The checker is separate: `checkBranch` runs it in Docker with `--network none`, a read-only container, and read-only mounts for the branch and trusted checks; the container does not receive Pi API keys. The localhost monitor is separate from both paths and only reads durable records.

## Offline verification

The synthetic fixture exercises cancellation, worker and verifier states, failed tools, provider summary text, checker blocks, partial usage, redaction, bounded-log, freshness, session discovery and switching, and event ordering/deduplication without provider access. Run `node --test tests/local-monitor.test.mjs` for parser, session, event, redaction, bounded-log, freshness, and loopback/read-only route checks. A saved replay can be checked optionally by setting `PI_SWARM_LOCAL_MONITOR_REPLAY_RUN_DIRECTORY`, `PI_SWARM_LOCAL_MONITOR_REPLAY_JOURNAL_FILE`, `PI_SWARM_LOCAL_MONITOR_REPLAY_MANIFEST_FILE`, and `PI_SWARM_LOCAL_MONITOR_REPLAY_ACCOUNTING_FILE`; without them that test is skipped.

This verification uses saved local files only. It does not start a provider run or contact a model. A future live-tail run requires its own scoped authorization and a new run directory; it must not reuse an earlier budget or retry an uncertain submission.

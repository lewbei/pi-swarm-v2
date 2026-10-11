# Local Pi Swarm monitor

The monitor is a read-only Node HTTP server with a buildless HTML/CSS/JavaScript interface. It was tested with Node 22.23.1 and needs no package install. It binds only to `127.0.0.1`, reads the selected run report and JSONL journals, and refreshes that snapshot every 2.5 seconds. Its session index scans `run.json` records under `--sessions-root`, or the nearest ancestor named `reports` (falling back to this checkout's `reports` directory). The sidebar switches only among those saved records; it never creates placeholder sessions. It has no write route, provider client, browser action, external asset, or CORS allowance. The server emits only its loopback URL in its terminal log. The browser uses `textContent` for record values; the server redacts credential-like strings and sensitive field names before returning data, hides local filesystem path fields, caps JSONL reads at 1 MiB and 500 rows, and caps run/manifest JSON reads at 2 MiB.

All monitor routes require a loopback peer address and a `Host` header naming
`127.0.0.1`, `localhost`, or `[::1]` on the configured port. This rejects
DNS-rebinding Host values. Each JSON document is opened once, checked as a
regular file, and read from that same handle up to the configured byte cap
plus one byte, so concurrent file growth cannot bypass the limit.

## Inspect a saved run

From this checkout, point the monitor at a run directory and any matching journals:

```sh
node scripts/local-monitor-server.mjs \
  --run "$RUN_RESULT" \
  --sessions-root "$REPORTS_ROOT" \
  --journal "$ATTEMPT_JOURNAL" \
  --manifest "$RUN_MANIFEST" \
  --accounting "$ACCOUNTING" \
  --mode replay --source-label "Saved historical replay"
```

Open `http://127.0.0.1:4173/` in a browser in the same environment. A replay is always labeled historical; refreshing only rereads files. The session index is refreshed by the page's Refresh button, while the selected snapshot polls every 2.5 seconds. Event timestamps come from saved records; when no separate arrival timestamp exists, the UI shows each record's source order instead of inventing a time. A live tail polls a local file and reports freshness as recent, stale after 15 seconds, or unknown. It does not call or subscribe to a provider.

The workspace has separate **Timeline** and **Conversations** tabs. Timeline is a horizontal UTC time axis with separate agent/branch lanes when the saved records identify them, including distinct named agents that share a role. Points use recorded event timestamps; events without usable times remain in an untimed section. Duration bars appear only when the record supplies a valid start and end pair, or matching saved start/end events in the same lane; a missing end remains pending. A recorded interval can have a bar even when its event timestamp is unavailable, while the event itself stays untimed. Use the horizontal scrollbar or zoom controls for detail; **Fit run** gives an overview at the available timeline width. Selecting a point opens the saved-record inspector, which links to its matching recorded conversation when the run provides enough branch or revision identity. Duplicate suppression requires an explicit saved event ID; identical unkeyed records keep their separate source occurrences.

Conversations groups recorded attempts under their saved tree, branch, and revision IDs; selecting an attempt shows prompt messages in stored role order and expands recorded tool inputs/results. It shows parent revision IDs and artifact hashes when present. A saved worker or verifier summary is labeled as a summary rather than a transcript. If prompt or tool details were not retained, the UI says so instead of reconstructing them from summaries, labels, or events. The selected session, view, event, and conversation are kept in the URL, so refresh and browser history retain the selection. Each saved run also keeps its view and scroll positions while switching between sessions in the same page.

The monitor displays only message bodies retained in records, shows provider summaries only when saved explicitly, removes raw reasoning and trace fields, and preserves missing measurements as unknown.

No real saved-run artifacts or screenshots are included in this change; the tests use only the synthetic fixture. For another already-authorized local run, pass its directory containing `run.json` and `events.jsonl`, plus matching journal, manifest, and accounting paths when available.

## Isolation boundary

Pi Swarm branch directories keep worker files and histories separate by workflow convention; they do not create OS filesystem sandboxes. Planners receive checked Pi SDK `read`, `grep`, `find`, and `ls` tools rooted at their baseline workspace. Each worker receives checked `read`, `write`, and `edit` tools rooted at its own revision workspace; verifiers receive no file tools. The wrappers reject traversal, external absolute paths, unsafe symlink targets, and protected paths. This remains application-level containment: Node's path-based calls have a time-of-check/time-of-use race window, and the process retains its OS user's permissions. See [the file-tool boundary notes](FILE_TOOL_BOUNDARY.md) for the exact limits and offline test scope.

The checker is separate: `checkBranch` runs it in Docker with `--network none`, a read-only container, and read-only mounts for the branch and trusted checks; the container does not receive Pi API keys. The localhost monitor is separate from both paths and only reads durable records.

## Offline verification

The synthetic fixture exercises cancellation, worker and verifier states, failed tools, provider summary text, checker blocks, partial usage, redaction, bounded-log, freshness, session discovery and switching, and event ordering/deduplication without provider access. Run `node --test tests/local-monitor.test.mjs` for parser, session, event, redaction, bounded-log, freshness, and loopback/read-only route checks. A saved replay can be checked optionally by setting `PI_SWARM_LOCAL_MONITOR_REPLAY_RUN_DIRECTORY`, `PI_SWARM_LOCAL_MONITOR_REPLAY_JOURNAL_FILE`, `PI_SWARM_LOCAL_MONITOR_REPLAY_MANIFEST_FILE`, and `PI_SWARM_LOCAL_MONITOR_REPLAY_ACCOUNTING_FILE`; without them that test is skipped.

This verification uses saved local files only. It does not start a provider run or contact a model. A future live-tail run requires its own scoped authorization and a new run directory; it must not reuse an earlier budget or retry an uncertain submission.

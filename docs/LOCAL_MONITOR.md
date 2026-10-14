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

The workspace has separate **Timeline** and **Conversations** tabs. Timeline uses a horizontal UTC time axis with three shared lanes: **Input**, **Model**, and **Tools**. Classification comes from saved message roles, event types, and tool-call records; branch and revision identity remains attached to each event. Points use recorded event timestamps; events without usable times remain in an untimed section. Duration bars appear only when the record supplies a valid start and end pair, or matching saved start/end events in the same branch/revision context; a missing end remains pending. Use the horizontal scrollbar, zoom, or **Fit run** for detail. The chronological event ledger and selected-event inspector expose the retained, redacted record, with grouping, search, duration, turn, and call controls. Selecting an event updates the URL, which preserves the selected session, view, and event across refresh and browser history. Duplicate suppression requires an explicit saved event ID; identical unkeyed records keep their separate source occurrences. Unkeyed file records bind their IDs to the file generation, absolute byte offset, and row bytes, so a retained event keeps its URL identity when the 500-row or 1 MiB tail rolls.

Conversations groups saved attempts and event-only contexts under their recorded tree, branch, revision, role, and named agent identities, and includes a **Follow live** toggle (`#follow-live-toggle`, enabled by default) that automatically tracks the active worker/planner/verifier attempt and refreshes its expanded chat-bubble transcript as new events or attempt updates arrive. Selecting a context opens a scoped chronological view of the actual messages and tool inputs/results retained in both the snapshot and logs. **Browse earlier saved contexts** scans the configured sources in bounded pages, making contexts outside the current tail selectable. The selected history pages from the start of those sources, beyond the initial tail window, and includes provenance for each payload. Copies with the same immutable record identity or an explicit saved message/tool ID and matching payload are shown once with all matching provenance and each source timestamp. Identical unkeyed payloads in different sources remain distinct because their identity is ambiguous. Saved message time is used when available, otherwise the recording time is labeled as such; untimed records stay unknown. It shows parent revision IDs and artifact hashes when present. A saved worker or verifier summary is labeled as a summary rather than a transcript. If prompt or tool details were not retained, the UI says so instead of reconstructing them from summaries, labels, or events. Initial message/tool values remain bounded previews (4000 characters, 100 array/object entries); truncated previews are labeled. **Open retained record** and **Load more retained content** page through the complete redacted value in at most 8192-character responses. History pages contain at most 25 payloads and scan at most 1 MiB/500 rows per read. Snapshot input remains limited to 2 MiB and each JSONL row to 128 KiB; missing, invalid, oversized, or unavailable sources are reported explicitly. Detail projection keeps a 32-level structural bound and excludes raw reasoning, credentials, and path fields. The record references bind to the selected session and configured source, and changed records require refreshing history. History/context cursors bind to the observed snapshot and log generation, size, and modification metadata; any source change (including an append) rejects the stale cursor and requires **Refresh recorded history** or **Refresh saved contexts**, preventing pages from mixing old and new file contents. **Refresh recorded history** rereads saved files; open paged records survive the regular snapshot poll. The selected session, view, event, and conversation are kept in the URL, so refresh and browser history retain the selection. Each saved run also keeps its view and scroll positions while switching between sessions in the same page.

The monitor displays only message bodies retained in records, shows provider summaries only when saved explicitly, removes raw reasoning and trace fields, and preserves missing measurements as unknown.

No real saved-run artifacts or screenshots are included in this change; the tests use only the synthetic fixture. For another already-authorized local run, pass its directory containing `run.json` and `events.jsonl`, plus matching journal, manifest, and accounting paths when available.

## Isolation boundary

Pi Swarm branch directories keep worker files and histories separate by workflow convention; they do not create OS filesystem sandboxes. Planners receive checked Pi SDK `read`, `grep`, `find`, and `ls` tools rooted at their baseline workspace. Each worker receives checked `read`, `write`, and `edit` tools rooted at its own revision workspace; verifiers receive no file tools. The wrappers reject traversal, external absolute paths, unsafe symlink targets, and protected paths. This remains application-level containment: Node's path-based calls have a time-of-check/time-of-use race window, and the process retains its OS user's permissions. See [the file-tool boundary notes](FILE_TOOL_BOUNDARY.md) for the exact limits and offline test scope.

The checker is separate: `checkBranch` runs it in Docker with `--network none`, a read-only container, and read-only mounts for the branch and trusted checks; the container does not receive Pi API keys. The localhost monitor is separate from both paths and only reads durable records.

## Offline verification

The synthetic fixture exercises cancellation, worker and verifier states, failed tools, provider summary text, checker blocks, partial usage, redaction, bounded-log, freshness, session discovery and switching, and event ordering/deduplication without provider access. Run `node --test tests/local-monitor.test.mjs` for parser, session, event, redaction, bounded-log, freshness, and loopback/read-only route checks. A saved replay can be checked optionally by setting `PI_SWARM_LOCAL_MONITOR_REPLAY_RUN_DIRECTORY`, `PI_SWARM_LOCAL_MONITOR_REPLAY_JOURNAL_FILE`, `PI_SWARM_LOCAL_MONITOR_REPLAY_MANIFEST_FILE`, and `PI_SWARM_LOCAL_MONITOR_REPLAY_ACCOUNTING_FILE`; without them that test is skipped.

This verification uses saved local files only. It does not start a provider run or contact a model. A future live-tail run requires its own scoped authorization and a new run directory; it must not reuse an earlier budget or retry an uncertain submission.

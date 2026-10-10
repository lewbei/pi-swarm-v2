# Local Pi Swarm monitor

The monitor is a read-only Node HTTP server with a buildless HTML/CSS/JavaScript interface. It was tested with Node 22.23.1 and needs no package install. It binds only to `127.0.0.1`, reads the configured run report and JSONL journals, and refreshes the snapshot every 2.5 seconds. It has no write route, provider client, browser action, external asset, or CORS allowance. The server emits only its loopback URL in its terminal log. The browser uses `textContent` for record values; the server redacts credential-like strings and sensitive field names before returning data, hides local filesystem path fields, caps JSONL reads at 1 MiB and 500 rows, and caps run/manifest JSON reads at 2 MiB.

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
  --journal "$ATTEMPT_JOURNAL" \
  --manifest "$RUN_MANIFEST" \
  --accounting "$ACCOUNTING" \
  --mode replay --source-label "Saved historical replay"
```

Open `http://127.0.0.1:4173/` in a browser in the same environment. A replay is always labeled historical; refreshing only rereads files. A live tail polls a local file and reports freshness as recent, stale after 15 seconds, or unknown. It does not call or subscribe to a provider. The monitor displays only message bodies retained in records, shows provider summaries only when saved explicitly, removes raw reasoning and trace fields, and preserves missing measurements as unknown.

No real saved-run artifacts or screenshots are included in this change; the tests use only the synthetic fixture. For another already-authorized local run, pass its directory containing `run.json` and `events.jsonl`, plus matching journal, manifest, and accounting paths when available.

## Isolation boundary

Pi Swarm branch directories keep worker files and histories separate by workflow convention; they do not create OS filesystem sandboxes. Planners receive checked Pi SDK `read`, `grep`, `find`, and `ls` tools rooted at their baseline workspace. Each worker receives checked `read`, `write`, and `edit` tools rooted at its own revision workspace; verifiers receive no file tools. The wrappers reject traversal, external absolute paths, unsafe symlink targets, and protected paths. This remains application-level containment: Node's path-based calls have a time-of-check/time-of-use race window, and the process retains its OS user's permissions. See [the file-tool boundary notes](FILE_TOOL_BOUNDARY.md) for the exact limits and offline test scope.

The checker is separate: `checkBranch` runs it in Docker with `--network none`, a read-only container, and read-only mounts for the branch and trusted checks; the container does not receive Pi API keys. The localhost monitor is separate from both paths and only reads durable records.

## Offline verification

The synthetic fixture exercises cancellation, worker and verifier states, failed tools, provider summary text, checker blocks, partial usage, redaction, and remaining budget without provider access. Run `node --test tests/local-monitor.test.mjs` for parser, redaction, bounded-log, freshness, and loopback/read-only route checks. A saved replay can be checked optionally by setting `PI_SWARM_LOCAL_MONITOR_REPLAY_RUN_DIRECTORY`, `PI_SWARM_LOCAL_MONITOR_REPLAY_JOURNAL_FILE`, `PI_SWARM_LOCAL_MONITOR_REPLAY_MANIFEST_FILE`, and `PI_SWARM_LOCAL_MONITOR_REPLAY_ACCOUNTING_FILE`; without them that test is skipped.

This verification uses saved local files only. It does not start a provider run or contact a model. A future live-tail run requires its own scoped authorization and a new run directory; it must not reuse an earlier budget or retry an uncertain submission.

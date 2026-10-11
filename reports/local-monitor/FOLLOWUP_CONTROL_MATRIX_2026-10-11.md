# Local monitor control QA follow-up — 2026-10-11

This addendum completes the control families left open in `CONTROL_MATRIX_2026-10-11.md`. The earlier report is preserved unchanged. Browser interactions were performed on the already-running 4173 monitor and on a disposable fixture; the fixture changed only files under `/tmp/pi-swarm-monitor-qa-20261011/fixture`.

## Run and source identity

- Real representative: run `61f068bb-f4b4-44a9-b1d5-a21a5603a211`, with 151 events, 123 timeline markers, 31 duration hit targets, 23 recorded contexts, and 974 saved sessions in the index.
- Session states represented by six clicked rows: STATIC REVIEW ONLY (14), VERIFIED CANDIDATE (395), NO VERIFIED CHAMPION (218), FAILED (210), VERIFIED CANDIDATES (119), and RUNNING (18). **Not every saved session was opened:** six representative rows were tested; the other 968 were not individually opened.
- Synthetic fixture: run `synthetic-ui-qa-20261011`, loopback monitor port 4174 and loopback delay proxy port 4175. It contained 35 distinct contexts, 63 retained records for A1, and a 19,897-character redacted detail value. The proxy delayed the first A1 history response by 4,000 ms. All fixture files and proxy code are under `/tmp`; no real records were modified.
- No application source changed in this follow-up. The 4173 server (PID 3806730) and other applications were left running. The full offline gate was not rerun because the change is QA evidence only.

## Final control-family matrix

| Family | Run | Final status | Assertion / limitation |
|---|---|---|---|
| Refresh sessions and snapshot | 61f | **PASS** | Refreshed timestamp changed; 974 sessions and 151 events remained visible. Two earlier toast-only assertions failed; the corrected timestamp assertion passed. |
| Session search | 61f | **PASS** | `61f068bb` returned one row; a no-match query returned zero; clearing restored 974. |
| Saved-session row selection | 61f plus the six status representatives | **PASS** for six distinct status representatives; **NOTEXERCISED** for 968 other rows | Immediate observations initially lagged on four of six clicks; waiting for the selected run ID made all six pass. |
| Timeline / Conversations tabs and keyboard selection | 61f | **PASS** | Both tabs and ArrowLeft/ArrowRight/Home/End were exercised in the prior sweep. |
| Event filters | 61f | **PASS, 5/5** | All 151, Errors 3, Tools 22, Messages 21, Transport 0. |
| Latest, Fit, Zoom in, Zoom out | 61f | **PASS, 4/4** | Direct Zoom out changed 100% to 80%. Latest at Fit had no scroll range on the first assertion; zooming in then clicking Latest moved the scroll position to the end. |
| Timeline viewport | 61f | **PASS** | Latest moved horizontal scroll from 60 to 120 at the fitted/zoomed state. |
| Event markers | 61f | **PASS, 123/123** | Earlier bounded sweep covered every marker. This follow-up's second locator attempt timed out; the same target then passed with a direct click. |
| Duration hit targets | 61f | **PASS, 31/31** | Every recorded duration target was pointer-tested in the prior sweep. |
| Disclosure controls | 61f | **PASS, 17/17** | Opened and closed selected-run context, 13 attempt summaries, sanitized recorded fields, and the saved worker/verifier summary disclosures. |
| Timeline-to-conversation links | 61f | **PASS, 6/6** | All six selected the expected context; two same-label verifier links resolved to distinct attempt keys. |
| Recorded contexts | 61f | **PASS, 23/23** | Every context row was clicked and its selected key checked. The first assertion incorrectly treated the expected no-payload/unavailable notice as failure; 19 passed after correcting that assertion and the remaining four passed on targeted rerun. |
| Browse earlier contexts / Refresh saved contexts | 61f | **PASS** | Scan completed at 23; refresh reread the same 23 contexts. Terminal “Saved context scan complete” is disabled because there is no next page. |
| Refresh recorded history | 61f | **PASS** | Refresh completed and retained the expected `0 retained records loaded` state. “Saved source scan complete” is disabled because this real run has no retained message/tool payload and no next page. Real detail/history continuation is therefore **NOTEXERCISED** on this run; synthetic paging below covers it. |
| Saved context pagination and refresh | Synthetic | **PASS** | First page 25 contexts, then 35 after the second page, then scan-complete after the bounded-source remainder; refresh restarted at 25. Appending one synthetic row rejected the stale cursor; Refresh saved contexts cleared the error and restarted. |
| Recorded history pagination and refresh | Synthetic | **PASS** | Pages loaded 25, 50, then all 63 retained records; a final empty source page reached the scan end. The pre-append cursor was rejected with the stale-source message; Refresh recorded history restarted and completed the scan. |
| Retained detail pagination | Synthetic | **PASS** | A 19,897-character value loaded in 8,192 + 8,192 + 3,513 character pages. Final marker was present, `Bearer` content was redacted, and the fixture secret was absent. Tool input and tool result detail controls also opened successfully. |
| Out-of-order response | Synthetic | **PASS** | With the first A1 response delayed 4 seconds, selecting A2 before it returned left A2 selected and its A2 history visible after the delayed response completed. |
| Reconnect / refresh recovery | Synthetic | **PASS** | Stopping 4174 showed the selected-run and session-index read errors. Restarting 4174 and clicking Refresh removed the error, restored the snapshot and showed the refresh confirmation. |

## Preserved failed observations and corrections

The adjacent `FOLLOWUP_ACTIONS_2026-10-11.jsonl` keeps the concise attempt-level receipts. Failed observations were test timing or assertion mistakes; the corrected UI checks passed. Specifically: two refresh-toast observations, one Fit/Latest scroll assertion, four immediate row-switch observations, one marker locator timeout, the initial context-scan orchestration timeout, and the over-strict 23-context assertion are retained alongside their successful corrections. These are not reported as product failures.

## Remaining limits

- **NOTEXERCISED:** 968 of 974 real saved-session rows were not opened individually. Six rows covered all six distinct status families.
- **NOTEXERCISED on real data:** history pagination and retained-detail paging, because run 61f has no retained message/tool payload. Both passed against the isolated synthetic fixture.
- No pixel-diff or viewport-size comparison was added. No provider, wallet, deployment, hosted CI, or live external service was used.

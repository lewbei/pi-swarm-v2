# Local monitor control QA — 2026-10-11

## Coverage summary

**Not every button was individually tested.** The real browser census counted 1,120 interactive elements on the saved-run page: 1,099 initially rendered and 21 hidden in the inactive Conversations panel. Counts are for the 79fc477b inventory snapshot; alternate-run counts below are separate and must not be added to that total.

| Control family | Census / observed count | Real browser outcome | Synthetic coverage / not exercised |
|---|---:|---|---|
| Refresh | 1 | **PASS after correction.** The action log has 2 earlier **FAIL** observations because the short-lived toast was missed; a registered-wait retry showed the refresh confirmation. | Refresh/session snapshot logic covered by the 46-pass monitor suite. |
| Search | 1 input | **PASS:** saved run ID → 1, provider `nvidia` → 45, status `failed` → 210, sentinel → 0, clear → 974. | Search/index logic covered by the monitor suite. |
| Saved-session rows | 974 | **PASS** for 2 distinct clicked rows, reselect, Back, and Forward. **NOTEXERCISED:** 972 rows were not individually clicked. The initial selected page was loaded from its saved URL. | Selection/routing covered; does not prove all rows. |
| Timeline / Conversations tabs | 2 | **PASS, 2/2** by click; ArrowLeft/ArrowRight/Home/End also passed. | No synthetic result substitutes for these clicks. |
| Event filter | 1 select, 5 options | **PASS, 5/5** (All, Errors, Tools, Messages, Transport) on run 61f068bb-f4b. | Rendering/data tests supplement these actions. |
| Latest / Fit / zoom | 4 buttons | **PASS, 3/4:** Latest, Fit, Zoom in. **NOTEXERCISED:** direct browser click on Zoom out. | Fit/zoom behavior covered, including zoom out. |
| Timeline viewport | 1 | **PASS:** Latest moved the horizontal scroll; Fit restored the run. | Layout/fit checks covered. |
| Event markers | 83 in the census run; 123 on run 61f | **PASS, 123/123** on run 61f after replaying 3 initial click-observation misses. The census run’s 83 markers were not individually swept. | Grouping, exact timestamps, and raw-record selection covered. |
| Duration controls | 18 in the census run; 31 on run 61f | **PASS, 31/31** by pointer on run 61f. The census run’s 18 controls were not separately swept. | Interval pairing and separate hit-target behavior covered. |
| Disclosure summaries | 11 (1 selected-run context, 9 attempt summaries, 1 sanitized-fields summary) | **PASS** for one worker summary: stayed open through polling and stayed collapsed after explicit collapse/refresh. **NOTEXERCISED:** the other 10 summaries were not individually checked. | Duplicate-attempt disclosure-state regression and polling behavior covered. |
| Timeline conversation links | 3 | **NOTEXERCISED** individually. | No claim of complete link coverage. |
| Conversation entries | 18 hidden in census run; 23 contexts on run 61f | **PASS** for one worker context. **NOTEXERCISED:** the other 22 contexts on run 61f were not individually opened; the 18 census controls were hidden in the inactive tab. | Conversation rendering exercised by the monitor suite. |
| Conversation-panel links | 3 (2 enabled, 1 disabled), hidden in census run | **NOTEXERCISED** individually. | No claim of complete link coverage. |

Action receipts: **18 PASS, 2 FAIL, 0 BLOCKED** across 20 recorded browser actions. Both failures were transient refresh-toast observations; a later registered-wait action passed. No persistent browser failure was observed. The 2 receipt failures are attempts, not two distinct failed controls.

## Synthetic and offline verification

- Real CUA browser interaction is reported separately above; synthetic tests are not counted as button clicks.
- `tests/local-monitor.test.mjs`: 46 PASS, 0 FAIL, 1 optional historical replay skipped (47 total).
- Full offline gate: 58 current suites PASS and 3 historical checks PASS; 0 BLOCKED/FAIL/NOTRUN.
- Runtime: Node `v22.23.1`; installed `@earendil-works/pi-coding-agent@1.0.4`. No provider calls or credential use.

## Visual comparison and known limits

The timeline follows the DeepSeek reference’s useful structure: agent/branch lanes, saved-time axis, and selected-record inspector. Exact same-lane/same-time records use compact count markers; saved timestamps remain unchanged, and duration bars retain true intervals with separate hit targets. The fit, zoom, latest, and filter controls remain available.

This is a structural match, not a pixel-for-pixel reproduction. A mixed-category group marker inherits styling from its first event, so a later error/tool event may not tint the marker; the inspector still shows each original event and category. The page was not pixel-diffed across viewport sizes.

## Branch, source, and restarted preview proof

- Delivered code commit: `607d870bf6751021d84e0f9fb72582408b705ebe`; parent: `6a8baeff19e04f499f36b0292919e9745ec8d271`. The QA note is stored under ignored `reports/` so it does not change the runtime source identity; it is explicitly included in this branch.
- Final runtime source identity: **256 entries**, SHA-256 `f482ef689999875957bc3ba65bc7f6dd7cfa4fb81c4780ddd7076e1c2028ff6c` (same at verifier start and finish).
- After restart, PID **3806730** ran Node 22.23.1 with working directory `/home/lewbei/deep_learning/pi-swarm-v2-current-refresh-20261011` and served `127.0.0.1:4173`. A fresh loopback fetch matched the committed file hashes:
  - HTML: `3687e3747aedf5f9f5af7563065843b95fdf9d647139bafd6ffefadefee341eb`
  - CSS: `8f04f73c6425c373bc7134b907e2061326b4afa2fc36a4dc814aa4ed24fc168f`
  - Main JS: `bb43e7714e08d22398d4f58a6e5e0c6a41d8fd06b5484023f054bdfb64371100`
  - Timeline module: `3d90c5cebfd47fb0c91982792648f937adac0e8d70c99d2b2b7ea624866cf401`
  - Conversations module: `1bb2d47498b4249e810f7e9cf3825cdd2176debc3a97a4fb986d1dc49690a248`
- Screenshot after branch restart: `06_BRANCH_RESTART_LIVE.png` in the local QA evidence folder. The original main checkout was left untouched; no merge was performed.

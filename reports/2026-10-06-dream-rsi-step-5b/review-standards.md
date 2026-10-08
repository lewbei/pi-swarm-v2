# Independent Standards review

Comparison basis: saved `before/pi_swarm.mjs` versus current runtime SHA256 `edb06a114b9442848f921dbb5c0eefd51f1a044bbd7358101bad1643517b2159`, plus the new policy-improvement acceptance tests, authority controls and SDK mock. No usable Git comparison was assumed. Standards sources: the user's supplied AGENTS instructions and the code-review skill's judgment-only smell baseline.

## Code

**0 documented-standard violations; 0 material code smells.**

The change keeps one runtime script and adds a bounded parameter proposal, ordinary child executions, an explicit evidence gate, tree-local policy binding and source-linked decision receipts. There is no arbitrary policy-code runner, scheduling framework or unrelated runtime module. The integrity, accounting and replay corrections stay at their existing interfaces.

The final replay caller supplies the complete schema1 context required by `openHistoricalReplay`, requires its `READY` observation and records a context/world-bound proof. The evidence gate rechecks that proof. This fixes the caller contract without weakening replay's rejection behavior.

Completed evaluation records and decision receipts are frozen. Failed evaluations receive terminal status, elapsed time, usage coverage and hashes. Numeric provider cost aggregation uses numeric values. Normal child runs execute the existing cleanup path and preserve output evidence.

The two stagnation reconstructions duplicate a small logic shape. This is a non-blocking maintenance observation: both reducers reset correctly, and the reported explicit reset control passed. No refactor or reset-bug claim is warranted.

Forced process termination can bypass child `finally` cleanup. No failure was reproduced by this reviewer; the gap audit appropriately classifies this as an unverified supporting observation rather than an unresolved acceptance defect.

## Documentation reconciliation

Final README, FEATURES, REPORT, GAPS and plan reconciliation have been read against the unchanged source hash above. They correctly describe opt-in setup, additional evaluation overhead, provisional development evidence, unchanged authority and unproven general benefit. A prior read encountered a stale pilot sentence; a subsequent current-byte read confirmed it now says the default fixed policy is retained. That observation is reconciled and is not an unresolved finding. FEATURES links I1-I6 to the fresh CLI and authority controls; GAPS identifies accepted exclusions and known limitations separately from tested defects.

Read-only inspection of the final named TAP confirms646 pass,0 fail/cancel/skip. The final audit records13 fixed requests and7 changed-policy replay actions. Actual JSON records confirm the controlled adaptive case has30 discovery plus30 evaluation attempts, while its disabled fixture has28 attempts. The documents explicitly avoid calling this end-to-end savings. The current live report has all four branches SOLVED at revision1, no policy evaluation/update,10 SDK attempts,22 tool calls and75787 known tokens with total unknown. Both independent export receipts record Docker PASS14/14 and unchanged before/after hashes. The report keeps those live/default checks separate from synthetic adaptive controls and from unproven live adaptive benefit.

**Final result:0 documented-standard violations;0 unresolved material Standards findings.** No additional architecture or refactor is recommended for this scope.

## Review boundary

This was a read-only code/document/evidence review except this review artifact. No tests, SDK calls, hosted models or implementation edits were performed by this reviewer. Passing runtime checks are separate executed evidence supplied by the root; this reviewer inspected their saved results. Final report/document refresh is complete.

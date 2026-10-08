# Plain-tag worker guidance

Basis: the proposed next small change was a worker-prompt instruction to use short labels without outer spaces. User answered `yeah, i want`. An optional clarification distinguished this from requiring the failing exact-space native compatibility case; absent a different answer, proceed with that proposed guidance. Explicit task-required tag literals still take priority.

Baseline runtime SHA256: `ffbde39f1b1bfd951d1a06363a7c2fe6a9db0ffcd4e28169b011de63f4818767`. Saved source/test snapshots in `before/`; current baseline core354/354 passes in `baseline-core.txt`.

Acceptance: the CLI-generated prompt supplied to every worker contains `Choose short memory tags without leading or trailing spaces, e.g. BoundaryLabel.` plus a sentence preserving explicit task-required literals. The original task remains authoritative. All worker tools and private-note rules remain. Planner/verifier prompts do not receive the worker-only guidance.

Change only the worker prompt and its existing recorded-prompt integration assertion. No native schema, validator, storage, retrieval, authoring receipt, hash, SDK parsing, coordinator, model or tag-value normalization changes. Existing literal-spacing preservation tests and rejection rules continue to pass. The new instruction is guidance, not proof that the provider will comply.

The original exact-whitespace compatibility test remains strict and unpassed. Archived native runs authorize only their frozen source versions; current-source hash guards must not be weakened to make old evidence authorize a new runtime. Run current core/native SDK checks against the new source; historical source-sensitive evidence checks may be replayed against an unchanged frozen-source checkout. No new hosted compatibility claim follows from this edit.

Work: observed354 baseline -> recorded-worker-prompt regression RED -> one prompt instruction GREEN -> relevant core/native/literal/rejection checks -> review two-file diff and record source hashes. Supporting evidence remains separate from the single runtime script.

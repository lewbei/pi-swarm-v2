# Plain-tag worker guidance

Added one instruction line in `pi_swarm.mjs`:

> Choose short memory tags without leading or trailing spaces, e.g. BoundaryLabel. If the task explicitly requires an exact tag, preserve that literal value.

This is guidance for worker-chosen labels. An explicit task requirement remains authoritative. The same single runtime script, Pi SDK, provider/model settings, native schemas, validators, literal storage, hashes, private scope, retrieval, checks and champion acceptance rules remain.

## Verification

- Saved pre-change source and test snapshots; baseline354/354 passed.
- Extended the existing recorded-prompt CLI integration test. It failed before the edit with `every worker receives ordinary-tag guidance`, then passed after the one-line change.
- Actual recorded SDK prompts cover all four branches A-D. Every worker receives guidance and explicit-literal priority; planner/verifier prompts do not receive the worker-only guidance. Existing tool/role exclusions remain asserted.
- Current regression suite358/358 passed,0 failures/skips. It includes coordinator, memory, scoreboard, protocol, real installed SDK deterministic native dispatch and exact-whitespace parser/serializer tests.
- The two-file diff and hashes were independently reviewed; no unrelated changes or acceptance weakening found.

These checks establish prompt delivery and preserved local behavior. **No new hosted NVIDIA request was run.** Model compliance with the new instruction is not claimed. The original exact-whitespace compatibility case remains unpassed; its criteria and retained failures are unchanged.

Historical source-sensitive evidence is audited only against its frozen source. An old live run must not authorize this new prompt version by ignoring a source mismatch. Archive replay output and metadata are saved separately under `archive-frozen-*`.

The independent archived replay passed72/72 with0 failures/skips, using the exact frozen pre-change runtime and unchanged guards. These checks validate those historical runs only. Its temporary layout was removed; current source and archived evidence were unchanged.

## Source versions and evidence

- Before runtime: `ffbde39f1b1bfd951d1a06363a7c2fe6a9db0ffcd4e28169b011de63f4818767`.
- Current runtime: `558eecb1332955a0dd6892845a12754308ee55ce727ea406be8be877c92d960f`.
- `CONTRACT.md`, `before/`, `after/`, `source-hashes.json`, `diff.patch`: scope, source and review evidence.
- `baseline-core.txt`, `prompt-red.txt`, `prompt-green.txt`, `current-green.txt`, `test-results.json`: observed baseline, RED/GREEN and current checks.

No new runtime defect was identified in this scope. Exact-whitespace hosted compatibility remains a known limitation; SDK-supplied local exact strings remain preserved.

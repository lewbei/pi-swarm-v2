# Root causes and regression evidence

These findings concern the new opt-in objective bridge, rather than old swarm behavior. The default remains unchanged.

1. UNKNOWN quality: the verifier status records protocol success, not a measured ACCEPT/REJECT verdict. Converting `scoreboardVerified(...) === true` to a number hid a valid UNKNOWN as0. The CLI red-unknown.tap reproduced DEPLOYED where RETAINED was required. The fix requires explicit ACCEPT/REJECT before assigning binary quality; a valid UNKNOWN leaves reference and aggregate scores unavailable. green-final.tap has10/10 passing behavioral tests on runtime8eef.
2. Schema downgrade: guard activation depended only on present configuration/evaluation fields, overlooking deployment receipt markers. authority-development.tap preserves missing-config/downgrade bypasses. Reauthorization now activates on any report, evaluation or receipt equation marker and requires consistent configuration.
3. Source receipt envelope: the first helper compared content hashes and only some envelope identities. The same RED contains altered schemaVersion/treeId/taskSha256/policySha256. Reauthorization now compares the complete receipt generated from the retained world and expected arm output path. authority-final.tap has43/43 passing before the next newly added probes.
4. Source check semantics: live evaluatePolicyArm already checks timeout, criterion catalog and its manifest, but the new objective helper initially compared only files/image/command. red-check-contract.tap reproduces2/2 missing rejection assertions for rehashed timeout/criterion-manifest substitution. Fix belongs locally in the helper: match the live arm's semantic snapshot fields. Full regression run on the earlier frozen source will be preserved; final source will be rerun after this change.

The first green-cases.tap also preserves one wrong hand oracle (9pass/1fail); ORACLE-CORRECTION.md gives the independently derived correction. This was a reasoning/test-expectation error, not a runtime defect.

Existing rejection and source-bound evidence tests were inspected before fixes. New adverse cases run the actual public CLI/observer; mutation tests renew hashes to reach semantic guards. No ordinary scheduler, shared plan, verifier prompt, memory or champion rule was rewritten. Missing/tied/worse objectives intentionally retain guidance. Safely retaining guidance does not establish that the original task was solved.

Closure of source-check semantics: added the same timeout/catalog/manifest comparisons used by the live arm validator, in the new helper only. authority-check-contract-green.tap passes45/45 on final runtime4ec380ac. Independent Spec re-review finds0unresolved defects. The preserved first full-suite run has1033/1035passing: its only failures are these2new probes. Final full-suite rerun is in progress.

Final current-source full-suite result:1035/1035PASS in35files,0fail/skip/cancel. All relevant original regressions and the exact adverse cases pass. Original RED traces remain unchanged.

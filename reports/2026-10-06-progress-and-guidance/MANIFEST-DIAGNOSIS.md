# Supporting manifest producer contract

Final closure reproduced an `AttributeError: 'list' object has no attribute 'items'` in the unchanged recorded-evidence auditor. The [original manifest](manifest-before-audit-interface-fix.json) and [actual failing invocation log](manifest-interface-red.log) preserve the smallest integration failure. Per-file SHA verification had passed; the final auditor could not consume that format.

Root cause: root's new manifest producer used an array of file records, while `audit_evidence.py:395–400` and the prior D5b manifest contract require a path-to-SHA mapping. This is a related supporting-file interface defect, not a runtime or live-result defect. Inspected the auditor, prior manifest, independent verifier and the one known local symlink (`tests/mocks/pi → pi.mjs`). No auditor/runtime/test acceptance rule is changed.

The producer now uses `files:{relativePath:contentSha256}`, with a separate `symlinks` target mapping to preserve topology. The auditor hashes file content through that existing interface; independent manifest verification also rejects a changed symlink target and checks the installed SDK pin. Self-reference and post-manifest verification outputs are explicitly excluded to avoid circular hashes.

Completion requires the original failing auditor to pass after this producer-only change, unchanged named/evidence gates, and every manifest entry plus symlink/SDK pin to validate. Actual closure results are recorded in `manifest-audit.json`, `manifest-audit.log` and `manifest-verification.json`; the original RED remains immutable.

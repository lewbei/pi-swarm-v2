# Observed-outcome inspection correction

The first root read-only inspection stopped at an invented requirement that `ARTIFACT_SHA256: <hash>` appear as a standalone verifier-prompt line. Smallest failing case: C2's captured verifier prompt includes the exact hash in the identity instruction sentence, not its own line. This is the existing runtime interface, not a failure of fresh verification.

Inspected the actual prompt and existing `check-worker-remember-run.mjs` selected-verifier checks, which require standalone tree/branch/revision identities, hash presence, actual current source/check context and exact identity/hash fields in the real returned verdict. The incorrect extra layout requirement was removed from the read-only inspection; those actual contract checks remain. The durable `inspect-observed-outcome.py` identifies that distinction explicitly, with exact returned wire/hash assertions. Historical30 verifier/authoring inspector regressions remain passing.

Classification: a corrected local inspection assumption, not a runtime defect and not a reason to relax the strict tagged-memory gate. No runtime, provider, adapter or stored live evidence was changed. The full tagged lifecycle is still NOT_VERIFIED.

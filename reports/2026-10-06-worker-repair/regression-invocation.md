# Existing-regression invocation correction

The initial combined command completed 70 substantive checks successfully, but `tests/usage-provenance.test.mjs` could not import because root omitted its required `PI_SWARM_REAL_SDK_MODULE` environment variable. The original TAP output is preserved in `existing-regressions.tap` (70 pass, one file-level setup failure).

Smallest failure: importing that test without the required SDK entry raises its existing line-10 guard before any test, transport or provider work. Root inspected the test and its transport wrapper: all requests are intercepted against `offline.invalid`; no hosted request is forwarded. This is a test invocation error, not evidence of a runtime defect. No code patch is warranted: the existing machine guard already rejects the missing prerequisite.

Corrected action: run only that test file with the actual installed SDK entry and durable evidence directory. Preserve its output separately in `existing-usage.tap`; do not overwrite the first failure or rerun the 70 passing checks. The live pair remains blocked until this file passes. Frozen comparison code/input files are unchanged.

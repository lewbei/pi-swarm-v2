# Standards review — C/G extension

## Comparison pins

- Before: `before/pi_swarm.mjs`, SHA256 `edb06a114b9442848f921dbb5c0eefd51f1a044bbd7358101bad1643517b2159`.
- Current: `pi_swarm.mjs`, SHA256 `eed543d4fddf5e2394de171da1dfe82a32e41444f0e1feb3b7ad66b9eeb2b3ef`.
- Materialized `runtime.diff`, SHA256 `7494f99944b1a6c857439c04f8b519a0beb785527cafb621bea9aeba79c17787`.

Scope: C/G runtime hunks; criterion/guidance tests, mocks and supporting fixtures; the optional criterion case in `policy-improvement.test.mjs`; README and FEATURES against their saved snapshots. Standards basis: supplied AGENTS simplicity rule, user bug/recovery/reporting instructions, and the code-review skill's subjective smell baseline. The required single runtime overrides generic module-splitting advice.

## Documented standards

**0 violations found.** Criteria reuse the existing Docker check path; guidance extends the frozen policy and existing paired-evaluation seam. The additions serve the requested behaviors without a new framework, arbitrary policy execution or new architectural layer. Supporting fixtures remain separate from the single runtime. README and FEATURES distinguish mechanics, safely handled failures, input receipts and unproven benefit. Saved RED evidence and corresponding acceptance controls are present; this review does not substitute for running them.

## Subjective smell

**One minor possible Duplicated Code observation**, not an unresolved defect: the new `EMPTY_REPLY_SUFFIX` at `pi_swarm.mjs:2906` repeats the exact existing literal used by `askPi` at line1575: `"The previous call returned no assistant text..."`. Proposal and planner receipt validation now depend on that constant. The copies currently match. The smallest optional maintenance correction is to use the constant in `askPi` too, preserving identical prompt bytes; no refactor or architecture change is needed.

No other material smell found in scope. Explicit field checks are appropriate to the persisted evidence authority; consolidating them into a generic validator would add abstraction without a demonstrated need.

## Review boundary

Read-only review; no tests or hosted models executed in this refresh. This reviewer previously authored the guidance tracer/mock and negative controls, so those supporting files are not an independent authorship review. The Standards axis is separate from the Spec review and experimental evidence.

Summary: **0 documented-standard violations; 1 minor subjective maintenance observation; 0 blocking Standards findings.**

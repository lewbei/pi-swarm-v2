# Supporting report token aggregation correction

Scope: correct only final report consumption. Preserve the original frozen
`summarize.py`, all pilot inputs, runtime, live attempts, policy decisions and
create-only output paths. The replacement remains beside the original and
continues to verify the original frozen manifest before consuming live results.

## Actual reproduction and root cause

`live/Q1-repeat1-1.json` records two SDK provider invocations. Request 0 timed
out without native usage. Request 1 has native prompt_tokens 2518 and
completion_tokens 151: the independently checked available subtotal is 2669.
The attempt correctly records tokens null and measuredPositiveTokenSubtotal
2669. The original summary aggregates only non-null complete attempt totals,
so this real attempt contributes zero to availableTokenSubtotal.

This is a report aggregation defect, not a provider or acceptance-policy defect.
A comparable partial-coverage omission was documented in the earlier
2026-10-06-dream-rsi-step-5-pilot/usage-fix contract. The report consumer must
sum available native positive subtotals independently from completeness.

## Acceptance and public supporting seam

`aggregate_usage(attempts)` returns tokens, availableTokenSubtotal and tokenReason.

- The real Q1 attempt returns tokens null, availableTokenSubtotal 2669 and
  a missing-coverage reason.
- Mixed complete and partial attempts preserve every measured subtotal once.
- A complete aggregate retains its complete total and null reason.
- Missing measurements never become measured zero. An available subtotal of
  zero denotes no recorded positive usage and is not a complete total.
- Preserve provider invocation accounting, unknown HTTP request count, missing
  detail measurements and user-confirmed $0 NIM billing assumption unchanged.
- Demonstrate RED using old-equivalent aggregation in the new copy before the
  minimal correction; demonstrate GREEN through the public supporting seam.

No model calls or main summary execution in this correction. Final live
comparison consumption remains root-owned after all 24 reviews finish.

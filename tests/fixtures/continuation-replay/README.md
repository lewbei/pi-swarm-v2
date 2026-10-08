# Captured continuation replay fixtures

These are ordinary CLI runs of the independently frozen runtime
`7c00b24c2cf4d5d7a40e707b1d5129ffa342f49bc0305536b745e5b734456017`,
with a deterministic offline SDK seam and actual Docker executable checks.
They are not hosted DiffusionGemma runs or evidence of general policy benefit.

`manifest.json` declares all six worlds. `pool.json` declares the indivisible
helpful/useless pilot pool. `provenance.json` independently preserves original
controller receipts, raw world hashes, captured SDK-call hashes, source runtime
and seam hashes, Docker image identity, and predeclared capture oracles.
Only the copied receipt's path is rebased. Captured world bytes are unchanged.

The controller records all four workers using one shared plan. SDK fixture
outputs depend on scenario, branch and revision, never stagnation tolerance.
Every SDK attempt emits 15 mock tokens and zero tool calls. Pricing remains
unknown; this is not measured NVIDIA billing. Worker file writes are performed
by the offline SDK seam, not actual tool execution.

| World | Recorded tolerance | Branch endings A/B/C/D | SDK attempts before comparison | Mock tokens before comparison |
| --- | --- | --- | ---: | ---: |
| helpful | 2 | SOLVED3 / STAGNATED3 / STAGNATED3 / STAGNATED3 | 25 | 375 |
| useless | 2 | STAGNATED3 / STAGNATED3 / STAGNATED3 / STAGNATED3 | 25 | 375 |
| missing | 1 | STAGNATED2 / STAGNATED2 / STAGNATED2 / STAGNATED2 | 17 | 255 |
| mixed | 2 | SOLVED1 / SOLVED3 / STAGNATED3 / FAILED1 | 18 | 270 |
| mixed-missing | 1 | SOLVED1 / STAGNATED2 / STAGNATED2 / FAILED1 | 14 | 210 |
| unknown | 2 | SOLVED2 / STAGNATED3 / STAGNATED3 / STAGNATED3 | 23 | 345 |

Helpful and useless share repeated FAIL+REJECT observations in their first two
revisions. Only helpful A3 repairs the bug. Therefore tolerance1 consumes eight
revisions / 17 attempts / 255 tokens, while tolerance2 consumes twelve
revisions / 25 attempts / 375 tokens. Helpful verified availability changes
from0 to1; useless remains0. The restrictive missing world has no third
revision, so permissive replay must report UNOBSERVED.

Mixed D1 has PASS checks but two malformed verifier attempts, ending FAILED.
The actual mixed run also makes one comparator attempt: source totals19
attempts / 285 tokens. Replay's precomparison accounting excludes that call.
Mixed-missing has an eligible A1 and no B3/C3, proving that an already verified
branch cannot make unavailable continuations scorable. Unknown A1 has PASS
checks and a valid UNKNOWN review; A2 receives fresh exact ACCEPT. Its
tolerance1 replay uses17 attempts / 255 tokens with verified availability1.

Original run workspaces, checks, events, SDK prompt captures, and console logs
remain under `reports/2026-10-07-continuation-replay/captures`. The generation
script is `reports/2026-10-07-continuation-replay/capture-worlds.mjs`. It refuses
existing capture command/output paths instead of rewriting evidence. To
generate another independent collection, use a separate output directory and
retain its own receipts; never replace these worlds with recaptured bytes.

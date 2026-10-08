# Live Pi SDK controlled repair: 2026-10-04

Result: **PASS** for one synthetic interval-merging task with 116 executable cases and a deliberately failed first revision.

The runtime used installed Pi SDK 1.0.0 with NVIDIA provider `nvidia-diffusiongemma`, model `google/diffusiongemma-26b-a4b-it`, API `openai-completions`. Planner, workers, and verifiers all used that model. The test bridge recorded 25 provider requests across 11 completed session invocations. The run measured 59,100 tokens and 15 executed tools. NVIDIA NIM cost is $0 based on user-confirmed free access; this is an account billing assumption, not a measurement from provider pricing metadata. Token usage remains measured separately.

| Branch/revision | Checks | Independent review | Result |
|---|---|---|---|
| A1, controlled incorrect artifact | FAIL | REJECT | REJECTED |
| A2, real model repair | PASS 116/116 | ACCEPT | SOLVED; champion |
| B1 | PASS 116/116 | ACCEPT | SOLVED |
| C1 | PASS 116/116 | ACCEPT | SOLVED |
| D1 | PASS 116/116 | ACCEPT | SOLVED |

A real worker first produced A1. The bridge then imposed a known incorrect implementation before fingerprinting/checks/review. A2 inherited that exact failed parent, read its source with a native tool, rewrote it, and received a fresh verifier decision bound to its new artifact hash. A1 was excluded from verified solution memory. The final evidence board and champion selection occurred after all four branch-end events.

The inspector compared exported champion files and modes to A2, and compared the trusted check snapshot to its unchanged source. The exported champion was also checked again inside Docker: PASS 116/116. The evaluator itself rejected the known incorrect control and accepted a known correct reference before the live run.

All five verifier sessions had an empty allowlist, `noTools: all`, no tools in their provider payloads, and zero executed tools. Captured live requests contained native JSON tool calls, with zero textual tool-call markup occurrences.

## Protocol investigation and classification

- **Expected behavior:** the imposed A1 failure was rejected, its own branch repaired it, and champion selection waited for all terminal branches.
- **Safely handled external failures:** A1 and D1 initially tried to read absent `solution.py` files; the SDK returned ENOENT and the workers then wrote the files successfully.
- **Unverified observation:** the preceding addition run's A1 returned literal tool syntax as text and executed zero tools. That run did not record the original provider chunks. Offline replay through the actual SDK reproduces text remaining text; its native JSON control successfully executes a file operation. The precise origin of the preceding malformed text remains unverified, and the live interval run did not reproduce it.
- **Related defect in supporting diagnostics, resolved:** the new inspector initially assumed an order between check and verifier feedback. The contract requires both facts, and existing tests check them independently. The inspector now does the same and passes on the actual report.
- **Blocking/runtime related defects:** none confirmed by these checks.
- **Known limitation:** these results cover one task and finite executable cases. They do not establish general model reliability.

During the benchmark, the production runtime hash stayed `60cdfbd179dcbff0205040c12c84d79766245300cf9ba9f57883b7eea43e49b9`. Supporting protocol tests, a synthetic benchmark, a tracing/intervention bridge, and an acceptance inspector were added.

## Evidence

- `acceptance.json`: passing assertions and usage summary.
- `run/run.json` and `run/events.jsonl`: original report/event copies.
- `run/champion/solution.py`: exported real-worker repair.
- `trace/`: per-session provider payloads/chunks and native SDK events, with the controlled intervention receipt.
- `prior-textual-tool-output.json`: observed assistant output and check/review result from the preceding synthetic addition run.
- `workspace/`, `checks/`, `check.json`: the synthetic baseline and original trusted evaluator.
- `preflight/`: reference candidate used only for evaluator validation; it was outside the live worker workspace.

The original run location was `/tmp/pi-swarm-interval-20261004T101518Z`. Paths in the copied original JSON retain that location. The inspector accepts this durable directory and derives artifact locations relative to it.

Cost annotation: the saved run configuration and aggregate usage were updated after the run to record user-confirmed free NVIDIA NIM access. Original per-attempt provider pricing observations remain unchanged. Future runs use `PI_SWARM_NVIDIA_NIM_FREE=1` from `.env`; this applies only when every recorded invocation uses the NVIDIA DiffusionGemma provider.

After the benchmark, `pi_swarm.mjs` received only the cost-reporting configuration change. `runtime.sha256` identifies the runtime used for the recorded benchmark, not the later cost-reporting revision. No new live run was performed for this annotation.

# Frozen-runtime fixture captures

The contract and runtime snapshot preceded the SDK seam and generation calls.
Six ordinary CLI runs of frozen7c completed using the actual local Docker
engine29.8.2 and existing `python:3.11-slim` image
`sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9`.
No hosted provider call was made. The SDK seam's workers ignore tolerance.

The generator checked independently predeclared branch counts, expected CLI
exit codes, exact SDK prompt bytes/cwd/tools against runtime attempt receipts,
15 tokens per call, zero measured tool calls, world/controller receipt hashes,
unchanged copied world bytes, and valid baseline historical imports. All six
imports were READY. No-champion exit1 is expected behavior.

| ID | Raw world SHA-256 | Source SDK calls | Precomparison SDK calls |
| --- | --- | ---: | ---: |
| helpful | 592b77233a176ba945b9cb387a79ee869721c1d0480d66371ad05a04ee3c41bf | 25 | 25 |
| useless | fee141100b810f940ba0193b7aae5624f3eb903ff63c4b676a621cc5c4651e19 | 25 | 25 |
| missing | 6dff3ba1627bf13d7ecb77541289e101dff2ebfe9078c971523a1232850fd61d | 17 | 17 |
| mixed | 8a63f80b8081e9aed90cb20b57478c5f941c08adc3f52e698c2adcb8a62e3593 | 19 | 18 |
| mixed-missing | c86432b4bc4944f04572db1b22d463c1cb4c132b8f847464fb74b5cc628994a8 | 14 | 14 |
| unknown | 210805bf109384c25ee0d58989ab5f0bb6d6aec822a866c3e9244f55f729ce98 | 23 | 23 |

The durable manifest and complete provenance are under
`tests/fixtures/continuation-replay`. Captured source artifacts and prompts
remain in this report's `captures` directories. The two-world pilot pool is
declared separately; additional worlds are regression controls.

This establishes controlled recorded transitions and accounting, not fresh
replay implementation acceptance, hosted-model reliability or scientific
benefit. Pricing is unknown for mock calls. Direct file writes by the test SDK
are not recorded tool executions. Workspace copies are not an OS sandbox.

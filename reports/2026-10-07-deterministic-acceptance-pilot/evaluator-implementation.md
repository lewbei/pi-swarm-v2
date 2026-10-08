# Isolated evaluator implementation handoff

Implemented supporting files `evaluator.py`, `child.py`, and `execute.py`. The root runtime and archived artifacts were not edited by this implementation agent. Docker and provider execution belong to the root agent.

## Data and authority

The outer evaluator reads the frozen input/expectation catalog and never imports candidate source. The child receives only function name, unique input IDs, and typed input arguments. Exact decimal integer strings preserve large integers; tuple/list and bool/int distinctions are retained. The child returns actual values, input poststates and exceptions. The outer evaluator compares those values with its own expectations.

Successful module load and every required unique result are necessary. A function exception or Python syntax-load exception is a completed failing observation; load failures mark every row `invoked: false`. Missing/duplicate/foreign/incomplete rows, invalid envelopes, output truncation, nonzero process exit and timeout are UNKNOWN and cannot PASS. Raw printed PASS text is insufficient.

Receipts carry task/artifact/catalog/checker scope, before/after scope equality, all semantic outcomes, failures, process stdout/stderr, actual command, elapsed time and a canonical digest. The checker digest includes the three implementation files, pinned Docker image and frozen checker configuration. A receipt digest is an integrity checksum, not an authentication credential. The root pilot must additionally freeze and verify each exact receipt file before comparison; it must not treat a newly resealed modified receipt as the original observed receipt.

Candidate decisions ignore review approval and diagnosis. Current decisions require valid exact-artifact review identity, nonempty supporting ACCEPT evidence, no ACCEPT blockers, and complete executable PASS. Failed or missing checks cannot be overridden. Both policies are pilot-only and authorize no runtime export or verified memory.

## Observed local tests

- `evaluator-red.log`: saved prior missing-module RED, before implementation.
- `evaluator-completion-green.log`: initial nine completion tests passed.
- `evaluator-authority-red.log`: 15 tests run; three failed before the narrow authority/envelope fixes. They exposed unchecked empty ACCEPT evidence, resealed incomplete outcomes, and missing load-exception envelope field.
- `evaluator-authority-green.log`: all 15 passed after those fixes.
- `evaluator-full-green.log`: all 20 passed, including archived fingerprint equality, no outer candidate import, required explanation/source constraints, and changed task/artifact rejection.

The five final outer-binding tests were added after the implementation and passed on first execution; they are additional acceptance checks, not claimed pre-fix RED tests. These unit tests use simulated child receipts where applicable and do not establish live Docker execution.

## Docker driver prepared for root execution

`python3 -B execute.py checks` is create-only. It prepares three fresh qualifying containers per checked artifact (21), one separate withheld container per checked artifact (7), and four controls (32 total). Q6 receives an explicit NOT_RUN receipt. Semantic repeat comparison excludes timing/container names; only the first receipt from three agreeing, complete observations is exposed to later provider reviews. Unknown/inconsistent qualifying results prevent a PASS `executable.json` and therefore prevent prompt freezing.

The old Q5 smoke suite is explicitly nonqualifying; its PASS would expose a hypothetical weak checks-only false acceptance. The Docker premature-exit source calls `print`, but child redirection plus `os._exit(0)` may discard that captured text before serialization: classify its actual recorded stdout accurately. It proves premature successful exit cannot establish completion. Literal forged PASS text rejection is independently tested at the outer evaluator seam.

## Limits

Static import checks and source inspection apply to these fixed toy artifacts. Huge interval endpoints plus inspected source support count-dependent behavior here; this is not a complexity proof for arbitrary Python. Structured child results remain untrusted measurements compared against independent outer expectations. The work does not establish general hostile-code isolation, correct model diagnoses, successful repair, or a runtime policy migration.

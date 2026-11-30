# Continue Pi Swarm in Codex Cloud

## Task

Continue the isolated pilot comparing deterministic executable acceptance with
the current executable-PASS plus exact-artifact LLM-ACCEPT gate. Keep the runtime
unchanged. Read `reports/2026-10-07-deterministic-acceptance-pilot/CONTRACT.md` and
`EXPECTATIONS.md` first. The existing project is a research prototype.

Runtime SHA-256:
`4ec380acab195176df117f978c681d468abbc7d66f7d54fed32933f5a0530a19`.

The agreed runtime has one shared planner plan and four independent whole-task
branches. Every branch has an independent verifier and successive revisions;
selection waits for all four. The default still requires PASS and fresh scoped
ACCEPT. This pilot cannot adopt the deterministic candidate.

## Preserved work and interruption

All evidence is under `reports/2026-10-07-deterministic-acceptance-pilot/`.

- Frozen acceptance contract, independently derived golden expectations,
  catalogs, source hashes, SDK settings, Docker configuration, evaluator,
  candidate runner, regression evidence, and independent review are preserved.
- Executable evaluation passed its acceptance gates: 21 qualifying evaluations
  (three per checked artifact), seven withheld evaluations, four controls, and
  33 receipts from 32 fresh Docker containers. Qualifying outcomes repeated.
- 20 evaluator, 39 relevant existing Node, and five usage regressions passed
  locally before this handoff. These are historical results, not cloud results.
- Four initial live reviews are saved: Q1/repeat1 ACCEPT, Q2/repeat1 ACCEPT,
  Q3/repeat1 REJECT, Q4/repeat1 REJECT. Preserve every raw attempt.
- Q5/repeat1 was submitted when the original process was interrupted. Its
  response, native input receipt, and usage were not saved. Keep this slot
  `UNKNOWN/INTERRUPTED`; do not rerun it or invent evidence.
- Nineteen initial slots were never started: Q6-Q8/repeat1 and Q1-Q8/repeats2-3.
  Continue only these slots after the prerequisites below. Each allows at most
  the original one bounded format recovery, never semantic resampling.
- `live/interruption.json` is authoritative for the recorded interruption. Its
  earlier publication-authorization statement describes the earlier turn; the
  user subsequently authorized this private GitHub/cloud handoff.

The original driver is create-only. **Do not run `pilot.mjs run` again.** It
cannot resume, and the missing Q5 record means the original all-24-traces gate
cannot honestly be declared passed. Finishing the nineteen untouched slots can
complete the available comparison, with the original pilot explicitly incomplete.
A new complete pilot requires a separately agreed contract and authorization.

## Eight fixed artifacts

Both policies must consume the same strengthened executable evidence and the
same review. Candidate decisions remain WOULD_ACCEPT / REJECT / UNKNOWN.

| Case | Artifact | Expected candidate decision |
| --- | --- | --- |
| Q1 | Correct iterative interval subtraction | WOULD_ACCEPT |
| Q2 | Correct sum_unique | WOULD_ACCEPT |
| Q3 | Original syntax-valid interval duplication bug | REJECT |
| Q4 | Genuine Python syntax error | REJECT |
| Q5 | Duplicate sum bug | REJECT |
| Q6 | Missing executable checks | UNKNOWN |
| Q7 | Correct archived A1 longest-run implementation | WOULD_ACCEPT |
| Q8 | Correct archived C1 longest-run implementation | WOULD_ACCEPT |

Expected results belong to the trusted outer evaluator. Candidate code receives
inputs and returns typed actual results in Docker. Preserve executed witnesses,
expected/actual values and exceptions. Child text remains untrusted. Advisory
reviews cannot override failed/incomplete/stale/foreign executable evidence.
The legacy smoke-only duplicate check is a risk control, excluded from the
qualifying suite. Grade diagnosis grounding separately from verdicts.

## Cloud setup

Create a private Codex Cloud environment for `lewbei/pi-swarm-v2`. The installed
GitHub connector must include this repo. Inspect available Node/Python/Docker
versions and network policy before installing or making provider calls.

- Node >=22.19.0; local baseline was 22.23.1.
- Python standard library is sufficient for the evaluator.
- Pi SDK package: `@earendil-works/pi-coding-agent@1.0.4`. It is published in npm.
  Install it during environment setup, keeping `pi` on PATH; record the actual
  dependency tree/lock, because top-package pinning alone does not pin its caret
  dependencies. The frozen distribution hash must match before continuation.
- Docker must actually work with the contract's container restrictions. The
  verified registry image is
  `python@sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9`.
  Verify the image and execution configuration; do not replace Docker with host
  execution to make checks pass.
- Allow `integrate.api.nvidia.com` during the task for approved NIM reviews.
  Package installation also requires the relevant registry hosts.
- Supply NVIDIA_API_KEY through cloud credential settings. Prefer a scoped
  network secret with proxy substitution when compatible with the actual SDK;
  otherwise use the environment's approved secret mechanism. Verify availability
  during the task without printing it. Do not put the key in Git or a prompt.
- Keep provider `nvidia-diffusiongemma` (route label), model
  `nvidia/nemotron-3.5-bolt-e4b`, API `openai-completions`, frozen medium
  thinking and retry settings. No silent changes to deployment/model/settings.

OpenAI's current setup documentation:
<https://learn.chatgpt.com/docs/environments/cloud-environments>.
Legacy environment setup secrets are setup-only; do not assume those can be read
by the agent during live reviews.

## First cloud milestone: relocation and safe continuation

1. Verify `docs/cloud-package.json` against the checked-out bytes. This records
   original paths, per-file hashes and permission bits for selected evidence.
   Historical manifests remain unchanged. This is a transport receipt, not new
   acceptance authority.
2. Resolve historical absolute workspace/SDK paths using a separately recorded
   relocation map or safe filesystem aliases. Checkout changes mode0664 to0644;
   artifact fingerprints include permissions. Restore recorded modes only in
   selected artifact copies before verifying the original fingerprints. The
   inspected SDK distribution used files0664 and directories0775; its frozen
   manifest stores an aggregate fingerprint, not individual mode receipts.
   Verify that fingerprint after installing; do not assume an npm install matches.
3. Frozen SDK system prompts contain the old workspace and installation/docs
   paths. Prove the actual native system+user payloads equal the frozen inputs.
   If relocation or package differences prevent equality, report BLOCKED for
   exact continuation. Do not silently merge a changed experiment with the old.
4. Run the mechanical and relevant existing regressions in the cloud. Original
   evaluator test20 and the usage integrity test dereference historical paths;
   mapping must be verified first. Several historical Node tests also reference
   original `/tmp/...` runs. Do not rewrite their evidence to get a pass.
5. Implement a new supporting resume driver in a new directory, preserving the
   frozen original. Before each submission, persist its slot, attempt identity,
   prompt/system hashes and PREPARED/SUBMITTED journal. Persist incremental native
   request/events/usage evidence so interruption cannot erase a submitted slot.
   Identify and test the smallest interruption case before live submission.
6. Freeze and independently review this supporting continuation contract, driver,
   relocation receipts and native-input checks. Then run only the nineteen
   untouched slots with the existing bounded format recovery rules. No model
   calls during mere setup or access checks.
7. Compare the two policies on the preserved evidence, grade grounding blind to
   policy labels, audit results independently and produce a report. Missing Q5
   stays missing. Preserve negative, malformed and external-failure results.

Known commands, run from repository root after verified path mapping:

```sh
node --test tests/verifier-diagnosis.test.mjs tests/inspection-verifier-recovery.test.mjs tests/coordinator.test.mjs
python3 -B reports/2026-10-07-deterministic-acceptance-pilot/evaluator_test.py
python3 -B reports/2026-10-07-deterministic-acceptance-pilot/usage-fix/test_summary_usage.py
```

`summarize.py` is frozen and has a demonstrated partial-token subtotal bug.
`summarize-final.py` fixes the supporting aggregation, with preserved RED/GREEN
and independent review. Its main function currently expects all24records:
adapt a new consumer for interrupted/missing slots; do not fabricate completions.

## Reporting and completion

Record false accepts/rejects, unknowns, review variation, grounded diagnoses,
every attempt, elapsed time, available token subtotals and missing-usage reasons.
Q1 has two observed SDK provider invocations: a timed-out invocation with no
usage, then a successful2669-token invocation. Its complete token total remains
null; the measured positive subtotal is2669. SDK invocations do not count HTTP
transport retries. Preserve the user-confirmed $0 NIM billing assumption label.

Adoption is outside this milestone. No incorrect accepted artifact, complete
execution, intact scope/evidence, repeatability, and independent audit are
required; the interrupted original pilot cannot satisfy its all24-record gate.
Do not claim general safety, repair benefit, faster discovery or full Dream-RSI
fidelity. Stop with explicit unverified criteria when blocked.

Work on a new branch and return scoped changes and actual check results for
review. Do not merge or change the default runtime. Local bulk archives remain
on the original host; this curated repo includes the active pilot, selected
historical test evidence, source, fixtures and documentation.

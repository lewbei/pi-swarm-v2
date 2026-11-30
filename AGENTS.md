# Pi Swarm working rules

Read `CLOUD_HANDOFF.md`, `README.md`, and the current milestone contract before work.
The runtime is the single `pi_swarm.mjs` script. Preserve the user's shared-plan
policy: four workers independently solve the whole task using the same planner
plan. Each branch has its own revisions, verifier, files, and private history.

The current task is the isolated deterministic acceptance pilot. Do not change
runtime acceptance, CLI, schema, memory, replay, or champion selection. Candidate
decisions authorize no exports or verified memory. Use the Pi SDK and the model
authorized by `verification/nim-model-authorization.json`
(`nvidia/nemotron-3.5-bolt-e4b`).

Inspect actual inputs and evidence before claiming success. Plan substantial work
before editing. For bugs, reproduce a small failing case, find the root cause,
inspect contracts/callers/tests, demonstrate a failing regression, make the
smallest fix, rerun relevant checks, and review the diff. Preserve existing work.

Never overwrite frozen experiment inputs, archived evidence, or prior reports.
Do not resample failed, unfavorable, or interrupted provider calls. Only the
contract's bounded format recovery is allowed. Journal submissions before calls.
No credentials in Git, prompts, logs, or reports. Use secret settings; never copy
the local `.env` to the repository. New reports are ignored by default: inspect
and scan selected files before explicitly adding them.

Classify observations by acceptance criteria: blocking defect, related defect,
pre-existing/unrelated defect, safely handled external failure, known limitation,
expected behavior, or unverified observation. Handling a failure safely does not
prove useful task completion. Unknown measurements remain null with reasons.

Separate measured checks from model hypotheses and research claims. Historical
replay and toy pilot results do not establish speed, general safety, learned
agency, or complete Dream-RSI fidelity. Use matched baselines for such claims.

Use a separate Git branch for substantial work, independently review important
changes, and stop when the requested acceptance criteria pass. If blocked, report
the exact missing access/dependency and unverified criteria. Do not weaken gates
or silently substitute another model, evaluator, or execution environment.

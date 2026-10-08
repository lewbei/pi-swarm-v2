# D5b bounded evaluated policy updates

Intent: allow the controller to evaluate one bounded parameter revision after a completed unsuccessful tree, then automatically use it in the next discovery tree only when the frozen evaluation gate passes. This is a fixed controller mechanism, not learned agency, a general speedup, or Dream-RSI reproduction.

Opt in with `PI_SWARM_POLICY_IMPROVEMENT=1` and `PI_SWARM_POLICY_EVAL_TASKS=/path/tasks.json`. Defaults remain fixed. The task pack is schema1, `tasks:[{id,workspace,check,task}]`, with paths relative to the pack; at least one independent task, unique IDs/task identities, and supplied executable checks. Evaluation tasks differ from the discovery task. Supporting packs/checks are configuration; one runtime script remains sufficient.

## I1 Per-tree freeze

Keep `report.explorationPolicy` as the initial policy. Each discovery tree snapshots its actual frozen `explorationPolicy`; action observations/continuation ceilings, branch execution, and immutable world all bind that policy. Max trees/revisions, four branches, assignments, original-baseline restarts, prompts, SDK roles, memory/check/reviewer/selection authority and stopping remain unchanged. Policy changes preserve ID and increment revision once, only between trees.

## I2 Bounded proposal and boundary

Only after all branches finish, finalization/memory/world publication succeeds, and ordinary run stopping allows another tree: a genuine eligible STAGNATED branch below the revision ceiling warrants proposing `maxStagnantExpansions+1`, bounded below `maxExpansions`. No arbitrary code, scheduling, prompt, verifier or budget changes. No proposal based solely on model opinion, failed execution, unknown checks, a champion, missing checks, repeated-tree stop or a reached tree ceiling.

## I3 Fresh evaluation before deployment

Freeze the task pack and copied original evaluation workspaces/check snapshots before SDK calls. Run the same runtime ordinarily for one fresh four-branch tree per arm/task, alternating incumbent/candidate order. New memory/output for every run; disable nested policy improvement. Equal revision ceilings, model/configuration and task inputs; retain invocations, sources, worlds, reports/events and exported hashes. Recheck original pack/workspace/check identities and discovery world/checks before promotion. A child infrastructure/run failure yields an explicit unverified evaluation and retains the incumbent.

## I4 Evidence gate

Candidate must actually exercise a continuation disallowed by the incumbent threshold. Every arm requires complete SDK-attempt/token/tool measurements; no candidate verified-success loss on any task; strictly fewer aggregate SDK attempts; no more aggregate measured tokens or tools. Verified credit requires exact final PASS+fresh ACCEPT, terminal branch eligibility, trusted-check and export integrity. Unknown/unexercised evidence, D5a results, malformed/tampered/foreign source or input evidence cannot promote. This predeclared gate is provisional development evidence, not a statistically established advantage. Evaluation overhead is reported separately and included in overall usage; no zero invented for unavailable measurements.

## I5 Audited transition

Append a policy decision receipt binding run/task, previous completed-world hash, incumbent/candidate/next policy, frozen inputs, paired evidence/criterion, result/reason and deployment tree ID. Persist before starting the next tree. `RETAINED` is a valid explicit result. Persisted receipt and event agree; no mutation of earlier worlds, private memory or policy identities. Evaluation cannot authorize discovery artifacts. Failure to persist/integrity loss stops the run. Replay/comparison remain exact historical diagnostics and support the new tree policy identity.

## I6 Acceptance and gap audit

First demonstrate the missing tree-local policy/automatic update through a failing CLI acceptance test on frozen8306824. Then vertical tests: fixed parity, no-op/positive fresh paired gate, real extra revision under candidate, boundary ordering, stale/tampered policy refusal, unsafe/unmeasured/no-opportunity evidence rejection, no recursion, source/check changes, honest overhead, world/action/replay binding. Run relevant existing and installed-SDK suites, inspect exported champion with Docker, review the diff and report original gaps separately as defects, accepted exclusions, limitations or unverified benefit.

Historical source pins stay strict; current code does not inherit older live evidence. Do not claim a fresh live D5b benefit without an executed matched study.

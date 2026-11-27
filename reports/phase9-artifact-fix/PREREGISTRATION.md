# Artifact-hash fix: matched live pre-registration

Registered before any model call in this stage. Committed ahead of both launches.

## Claim

Removing `reviewedArtifact` from `stagnationState` lets a branch stagnate when the verifier repeatedly rejects its plan. This is a scoped control-flow check, not a capability or superiority claim.

## Arms

- Old: runtime SHA-256 `923ea92c34caec8d3aa737c3f15dc6f68e73a9e55224cc4f31a1181ebe45413e` from commit `90d5eb9`. Its gate key carries a fresh artifact hash on each `llm_judge_reject`.
- New: runtime SHA-256 `ae06451b39c8ca17c68d8a57a3a026ab45dcbfc3602f67c10d6088bf2363f3f6` from the current branch. No artifact hash in the gate key.

Both arms use the PayPal hackathon brief from `benchmarks/livecodebench-hard/runs-plan-demo/PAYPAL_HACKATHON_PLAN_V36/out/champion/HACKATHON_BRIEF.md`, the same Markdown plan check, four branches, `PI_SWARM_MAX_EXPANSIONS=6`, `PI_SWARM_MAX_STAGNANT_EXPANSIONS=2`, 100 HTTP attempts and 45 minutes. Both use the NVIDIA model `nvidia/nemotron-3.5-bolt-e4b`, sourced from the untracked local `.env`. `PI_SWARM_SDK_MODULE` is unset. Arms run sequentially, old first, with separate empty experience libraries. Failed or interrupted provider calls are not resampled.

## Endpoint and decision rule

Primary endpoint: each branch's terminal status and stop reason, plus whether repeated `llm_judge_reject` revisions occur. The fix is demonstrated for this task only if the old arm has at least one branch that reaches `INTERRUPTED` at expansion 6 under repeated judge rejections, and the new arm has at least one branch that reaches `STAGNATED` before expansion 6 under repeated judge rejections. If the old arm does not reproduce the ceiling loop, the stage is inconclusive and no fix effect is claimed. If the new arm also reaches the ceiling under repeated rejections, the fix fails this gate and is reverted.

## Limitations

One exposed task, development oracle, fixed arm order, model-dependent verifier behaviour, no sealed family. No capability claim is registered. Token and call differences are observations only.

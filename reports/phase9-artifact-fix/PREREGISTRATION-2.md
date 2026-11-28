# Artifact-hash fix: second matched live attempt

Registered before any model call in this attempt. The first attempt made planner calls only and ended `FAILED` when the model emitted JSON missing a closing brace; format repair also failed. No branch was created and no provider call is resampled here. This attempt uses a different, shorter task.

## Claim

Unchanged. Removing `reviewedArtifact` from `stagnationState` lets a branch stagnate when the verifier repeatedly rejects its plan. Scoped control-flow check only.

## Arms

- Old runtime SHA-256 `923ea92c34caec8d3aa737c3f15dc6f68e73a9e55224cc4f31a1181ebe45413e`.
- New runtime SHA-256 `ae06451b39c8ca17c68d8a57a3a026ab45dcbfc3602f67c10d6088bf2363f3f6`.

Both use the LCB/13 task and Markdown plan check from `benchmarks/livecodebench-hard/runs-plan-demo/PLAN_DEMO_1`, four branches, `PI_SWARM_MAX_EXPANSIONS=6`, `PI_SWARM_MAX_STAGNANT_EXPANSIONS=2`, 100 HTTP attempts and 45 minutes, NVIDIA model `nvidia/nemotron-3.5-bolt-e4b` from the untracked local `.env`, `PI_SWARM_SDK_MODULE` unset, separate empty experience libraries, old arm first.

## Endpoint and decision rule

Primary endpoint: branch terminal status and stop reason, plus the count of revisions whose `sprReward.failureStage` is `llm_judge_reject`. Demonstrated only if the old arm has a branch reaching `INTERRUPTED` at expansion 6 under repeated judge rejections and the new arm has a branch reaching `STAGNATED` before expansion 6 under repeated judge rejections. Otherwise inconclusive. No capability claim.

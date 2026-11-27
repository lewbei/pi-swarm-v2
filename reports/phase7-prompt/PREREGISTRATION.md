# Prompt intervention pre-registration

Registered before any model call in this stage. Commit `222e2d4` changed planner, worker and verifier instruction text after an evidence audit of saved runs.

## Claim

The prompt intervention does not reduce verified-candidate success on the LCB_0 task under matched resources. This is a non-inferiority check, not a superiority claim. No general capability claim is registered.

## Arms

- Old prompts: runtime `93f404929f29351f42398b399744485289f80fc9bb19f71858aa9bc06a810325` from the persistent arm-I directory.
- New prompts: runtime at commit `222e2d4`, SHA-256 `923ea92c34caec8d3aa737c3f15dc6f68e73a9e55224cc4f31a1181ebe45413e`.

Both arms use the same NVIDIA model `nvidia/nemotron-3.5-bolt-e4b`, the same LCB_0 task, the same pinned Docker check, separate empty experience libraries, 100 HTTP attempts and 30 minutes. Arms run sequentially, old first. Token measurement is reported as recorded; it is not a preset cap.

## Endpoint and decision rule

Primary endpoint: `run.json` status. Non-inferiority holds if the new arm also reaches `VERIFIED_CANDIDATE` when the old arm does. If the old arm is verified and the new arm is not, the intervention fails this gate and must be reverted. If neither arm is verified, the stage is inconclusive and no claim is made.

## Limitations

One exposed task, development oracle, fixed order, no sealed family. Evidence supports scoped non-inferiority only, not improvement or general capability.

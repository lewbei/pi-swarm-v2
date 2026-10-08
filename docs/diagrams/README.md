# Current Pi Swarm diagrams

Open [pi-swarm-current.drawio](pi-swarm-current.drawio) in draw.io. It contains **Overview** and **One branch** pages. Each PNG also embeds the editable diagram:

- [Overview](pi-swarm-current-overview.drawio.png)
- [Revision and private memory loop](pi-swarm-current-branch.drawio.png)

Drawn from the current single runtime on 2026-10-05, SHA256 `558eecb1332955a0dd6892845a12754308ee55ce727ea406be8be877c92d960f`.

Source: [planner](../../pi_swarm.mjs:1531), [revision](../../pi_swarm.mjs:1584), [branch loop](../../pi_swarm.mjs:1803), [memory promotion](../../pi_swarm.mjs:1902), [selection](../../pi_swarm.mjs:2040), [parallel coordinator](../../pi_swarm.mjs:2082), [export](../../pi_swarm.mjs:2489).

`A0` is the original-baseline seed; `A1`, `A2`, etc. are successive revisions of one fixed branch. The four branches are complete alternative approaches to the same task. Planner, workers and verifiers use Pi SDK/DiffusionGemma; scheduling and authorization are controller code. Memory is run-local; optional memory tools access only the worker's authorized private history. A verified champion ends the run.

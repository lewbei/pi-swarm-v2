# One ordinary live Equation1 planner smoke

Authorized by user: "yeah sure. go" after recommendation to start one ordinary real DiffusionGemma run. Areas included:2of9—Runtime and Verification; existing design, delivery, operation and change are combined here. No new runtime feature, provider substitution, forced failure/adoption, retry of an unfavorable completed run, or matched-benefit experiment. Runtime baseline4ec380ac and installed Pi SDK1.0.4 inspected. Goal: observe ordinary provider execution, solve a small task if possible, and audit the conditional planner-update path. The hypothesis that guidance improves real task outcomes remains unverified; this single run cannot establish it.

## Frozen task and expected behavior

Implement longest_run(values) in solution.py using only Python's standard library. values is a list of integers. Return (start,end), a tuple of integer half-open indices of the longest contiguous run of equal values. Break equal-length ties by earliest start. Empty input returns (0,0). Preserve the input. Explain the implementation in answer.txt.

Visible literals fixed before implementation/provider calls: []→(0,0); [4]→(0,1); [1,2,3]→(0,1); [5,5,2,2]→(0,2); [2,7,7,7,2]→(1,4); [-1,-1,0,0,0]→(2,5); [8,8,8]→(0,3). Hidden oracle enumerates all constant nonempty slices, selects maximum length then minimum start, rather than scanning runs. Exhaust all1093arrays over{-1,0,1} at lengths0–6 and five explicit large/edge arrays. Expected1098hidden cases. Groupby reference must pass both; deliberately latest-tie and input-mutation implementations must fail both with assertion failures, not infrastructure/import failure. Freeze all sources before tests/calls; run registration with offline dummy credential and no network.

## L1–L6 acceptance

L1: real installed Pi SDK and registered nvidia-diffusiongemma/google/diffusiongemma-26b-a4b-it, fresh output, four concurrent branch loops, trees2/expansions3/stagnation1. Empty explicit selector overrides avoid earlier registration setup error. Observer forwards exact native calls without interventions; current-version offline parity is required. Credentials read from root.env, never copied/logged.
L2: preserve invocation, console, run.json, events, every provider attempt and available usage. Missing usage stays null; user-confirmed NIM billing assumption is$0. Report useful task completion separately from safety/format recovery. A dependency refusal/outage may BLOCK execution; do not silently substitute a model.
L3: one shared frozen assignment per tree, own-parent chains, per-revision successful worker and exact check+verifier binding. All four branches terminal before eligible selection/export. Audit every eligible final revision and any champion/undecided exports.
L4: if T1 has no verified champion/pool and continuation is permitted, observe existing guidance proposer/fresh paired evaluation/Equation1+old gates before T2. No forced adoption. If T1 solves or stops before proposal, label NOT_EXERCISED. If proposal is retained, distinguish exercised evaluation from absent deployment.
L5: replay visible and independently frozen hidden checks on each eligible final artifact and exported solution, without writing to it. Require unchanged artifact/check/input/source hashes. Hidden checker/reference/negatives not supplied in task, visible mounts or evaluation pack; inspect provider/tool receipts for access. This is trace evidence, not an OS security guarantee.
L6: inspect reports/receipts/actual provider identity and output, independently review evidence, classify anomalies as defects/external failures/limitations/expected/unverified. No speed/safety/generalization benefit claim without a separate matched heldout comparison. Preserve previous files/reports.

Stage coherent/frozen: simplest real CLI vertical slice, independent oracle and baseline before calls; no scientific benefit conclusion authorized by one sample.

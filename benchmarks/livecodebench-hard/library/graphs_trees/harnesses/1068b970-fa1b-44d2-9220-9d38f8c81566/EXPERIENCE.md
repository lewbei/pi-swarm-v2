# Official LiveCodeBench v6 (Hard) Task: LCB/63 (`atcoder:abc397_e` — Path Decompo

- **domain**: `graphs_trees`
- **adopted**: `T2/B1` (artifact `1c58bc9e18e2`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/63 (`atcoder:abc397_e` — Path Decompo — failed initially with: T1/A2: FAIL on PUBLIC case #0: COUNTEREXAMPLE input='3 2\n1 2\n2 3\n3 4\n2 5\n5 6' returned='No' expected='Yes'
- **lesson**: Implement a DFS-based greedy strategy. For each vertex, retrieve the lengths of incomplete paths from its child subtrees. Use a frequency map or two-pointer approach on the sorted lengths to pair them such that their sum is exactly K. If a path is already length K, increment the global count. If after pairing, exactly one path remains, pass its length plus 1 (the current edge) to the parent. If multiple paths remain or a single path length exceeds K, mark the branch as impossible.
- **evidence**: Rescued at T2/B1 (cross-tree replan) passing PASS 42/42 (2 public + 40 private)

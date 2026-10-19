# Official LiveCodeBench v6 (Hard) Task: LCB/18 (`atcoder:abc394_f` — Alkane)

- **domain**: `graphs_trees`
- **adopted**: `T2/C1` (artifact `bc6797c7def0`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/18 (`atcoder:abc394_f` — Alkane) — failed initially with: T1/A2: FAIL on PUBLIC case #0: COUNTEREXAMPLE input='9\n1 2\n2 3\n3 4\n4 5\n2 6\n2 7\n3 8\n3 9' returned='-1' expected='8'
- **lesson**: Use dynamic programming on the tree. Let dp[u][d] be the maximum vertices in a connected subgraph within the subtree of u such that u has degree d in that subgraph (where d in {0, 1, 2, 3, 4}). However, an alkane requires degrees to be 1 or 4. We refine the state: dp[u][0]: max size of a subgraph in u's subtree where u is degree 0 (size 1). dp[u][1]: max size of a subgraph in u's subtree where u is degree 1 (leaf of the component). dp[u][4]: max size where u is degree 4. To form a valid alkane, 
- **evidence**: Rescued at T2/C1 (cross-tree replan) passing PASS 43/43 (3 public + 40 private)

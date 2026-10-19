# Official LiveCodeBench v6 (Hard) Task: LCB/25 (`atcoder:abc388_f` — Dangerous Su

- **domain**: `dp_constructive`
- **adopted**: `T3/D1` (artifact `22df1f101eed`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/25 (`atcoder:abc388_f` — Dangerous Su — failed initially with: T1/A2: FAIL on PUBLIC case #0: COUNTEREXAMPLE input='24 2 3 5\n7 8\n17 20' returned='' expected='Yes'
- **lesson**: Maintain the set of reachable squares as disjoint intervals. Since jumps are small, we can track the furthest reachable square for each segment. However, a more robust way is to observe that a square 'x' is reachable if there exists a reachable square 'y' such that x-B <= y <= x-A, and 'x' is not in a bad interval. Because the bad intervals are disjoint and sorted, we can process the gaps between bad intervals. For each gap, we determine the range of reachable squares using a segment tree or a s
- **evidence**: Rescued at T3/D1 (cross-tree replan) passing PASS 43/43 (3 public + 40 private)

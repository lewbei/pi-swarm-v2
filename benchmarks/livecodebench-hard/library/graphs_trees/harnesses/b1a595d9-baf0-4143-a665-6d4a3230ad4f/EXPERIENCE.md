# Official LiveCodeBench v6 (Hard) Task: LCB/75 (`leetcode:3789` — maximize-subarr

- **domain**: `graphs_trees`
- **adopted**: `T1/B2` (artifact `133cafe1523b`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/75 (`leetcode:3789` — maximize-subarr — failed initially with: R1 (B1): FAIL on PUBLIC case #0: COUNTEREXAMPLE args=[4, [[2, 3], [1, 4]]] returned=6 expected=9
- **lesson**: 1. For each index i from 1 to n, let L1[i] be the largest index such that [L1[i], i] contains at least one conflicting pair, and L2[i] be the second largest such index. If no pair exists for i, L1[i] = 0. 2. The base number of subarrays without any conflicting pairs is sum(i - L1[i]) for i = 1 to n. 3. For each conflicting pair (a, b) with min(a,b) = u and max(a,b) = v, removing it allows subarrays [L, R] to be valid if L <= u, v <= R and [L, R] contains no other conflicting pairs. 4. Specifical
- **evidence**: Rescued at T1/B2 (R1->R2 branch repair) passing PASS 42/42 (2 public + 40 private)

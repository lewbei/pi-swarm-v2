# Official LiveCodeBench v6 (Hard) Task: LCB/5 (`leetcode:3783` — permutations-iv)

- **domain**: `graphs_trees`
- **adopted**: `T2/C1` (artifact `5b746a2ba184`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/5 (`leetcode:3783` — permutations-iv) — failed initially with: T1/B2: FAIL on PUBLIC case #0: COUNTEREXAMPLE args=[4, 6] returned=[] expected=[3, 4, 1, 2]
- **lesson**: 1. Identify the count of odd (n_odd) and even (n_even) numbers in the range [1, n]. n_odd = (n+1)//2, n_even = n//2.
2. Define a DP state dp(o, e, last_type): the number of ways to complete an alternating permutation given 'o' odd and 'e' even numbers remaining, where the last placed number was of 'last_type' (0 for odd, 1 for even).
3. Transitions:
   - dp(o, e, 0) = dp(o, e-1, 1) (if last was odd, next must be even)
   - dp(o, e, 1) = dp(o-1, e, 0) (if last was even, next must be odd)
   - Bas
- **evidence**: Rescued at T2/C1 (cross-tree replan) passing PASS 43/43 (3 public + 40 private)

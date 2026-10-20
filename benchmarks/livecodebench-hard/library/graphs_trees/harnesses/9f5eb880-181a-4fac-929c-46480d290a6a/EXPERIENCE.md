# Official LiveCodeBench v6 (Hard) Task: LCB/5 (`leetcode:3783` — permutations-iv)

- **domain**: `graphs_trees`
- **adopted**: `T1/A2` (artifact `9df7c328598f`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/5 (`leetcode:3783` — permutations-iv) — failed initially with: R1 (A1): FAIL on PUBLIC case #0: COUNTEREXAMPLE args=[4, 6] returned=[] expected=[3, 4, 1, 2]
- **lesson**: Use DP to compute count(odd, even, last_parity), the number of alternating permutations possible given 'odd' remaining and 'even' remaining numbers, where the previously placed number had 'last_parity'. The recurrence is simple: dp(o, e, ODD) = dp(o, e-1, EVEN) and dp(o, e, EVEN) = dp(o-1, e, ODD), with the base case dp(0, 0, _) = 1. Since we need lexicographical order, we iterate through available numbers for each position, checking if picking one satisfies the parity constraint and if k is les
- **evidence**: Rescued at T1/A2 (R1->R2 branch repair) passing PASS 43/43 (3 public + 40 private)

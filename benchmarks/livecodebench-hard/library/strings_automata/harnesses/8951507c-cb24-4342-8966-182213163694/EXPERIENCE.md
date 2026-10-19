# Official LiveCodeBench v6 (Hard) Task: LCB/12 (`atcoder:abc391_g` — Many LCS)

- **domain**: `strings_automata`
- **adopted**: `T1/D2` (artifact `1f65c19237d1`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/12 (`atcoder:abc391_g` — Many LCS) — failed initially with: R1 (D1): FAIL on PUBLIC case #0: COUNTEREXAMPLE input='2 2\nab' returned='' expected='576 99 1'
- **lesson**: Use DP where dp[i][mask] is the number of strings of length i such that the LCS of the string with S[0:j] is represented by mask. Since N is small (up to 10), the mask can be a tuple of N+1 integers (l_0, l_1, ..., l_N) where l_j is the LCS of the generated string and S[0:j]. To optimize, note l_j <= l_{j+1} and l_j - l_{j-1} <= 1. For each character 'a'-'z', we compute the next mask using the standard LCS transition. The complexity will be O(M * 26 * number of valid masks), which is within limi
- **evidence**: Rescued at T1/D2 (R1->R2 branch repair) passing PASS 43/43 (3 public + 40 private)

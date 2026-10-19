# Official LiveCodeBench v6 (Hard) Task: LCB/50 (`atcoder:abc390_e` — Vitamin Bala

- **domain**: `dp_constructive`
- **adopted**: `T1/A2` (artifact `6b4f9a1fef79`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/50 (`atcoder:abc390_e` — Vitamin Bala — failed initially with: R1 (A1): FAIL on PRIVATE case #9: TimeLimitExceeded (>3.50s) on input='4844 4599\n2 95084 1163\n1 66186 4392\n2 171822 1939\n1 63383 1558\n1 61754 1262\n1 43967 465\n3 125966 628\n
- **lesson**: The problem asks to maximize the minimum intake of three vitamins given a calorie limit X. Since N, X $\le 5000$, we can use dynamic programming. We binary search on the answer $K$. For a fixed $K$, we determine if it is possible to obtain at least $K$ units of each vitamin with $\le X$ calories. To do this efficiently, we use DP where $dp[i][j]$ is the minimum calories required to get at least $i$ units of vitamin 1 and $j$ units of vitamin 2. However, $i$ and $j$ can be up to $K$, and $K$ can 
- **evidence**: Rescued at T1/A2 (R1->R2 branch repair) passing PASS 42/42 (2 public + 40 private)

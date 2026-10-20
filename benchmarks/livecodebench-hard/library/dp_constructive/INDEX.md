# Verified Experience Library — dp_constructive

Verified contrastive lessons (only Docker PASS + ACCEPT rescues):

- **[890b49ef-27cc-4fd5-a95f-f0dfb9c3c3b5] Cue**: Official LiveCodeBench v6 (Hard) Task: LCB/25 (`atcoder:abc388_f` — Dangerous Su — failed initially with: T1/A2: FAIL on PUBLIC case #0: COUNTEREXAMPLE input='24 2 3 5\n7 8\n17 20' returned='' expected='Yes'
  **Lesson**: Maintain the set of reachable squares as disjoint intervals. Since jumps are small, we can track the furthest reachable square for each segment. However, a more robust way is to observe that a square 'x' is reachable if there exists a reachable square 'y' such
- **[8d51347b-2620-427b-b9d1-f4840881262a] Cue**: Official LiveCodeBench v6 (Hard) Task: LCB/50 (`atcoder:abc390_e` — Vitamin Bala — failed initially with: R1 (A1): FAIL on PRIVATE case #9: TimeLimitExceeded (>3.50s) on input='4844 4599\n2 95084 1163\n1 66186 4392\n2 171822 1939\n1 63383 1558\n1 61754 1262\n1 43967 465\n3 125966 628\n
  **Lesson**: The problem asks to maximize the minimum intake of three vitamins given a calorie limit X. Since N, X $\le 5000$, we can use dynamic programming. We binary search on the answer $K$. For a fixed $K$, we determine if it is possible to obtain at least $K$ units o
- **[c9c4cc61-7e7d-4585-aad2-2896e9c7bdfe] Cue**: Official LiveCodeBench v6 (Hard) Task: LCB/23 (`atcoder:abc397_f` — Variety Spli — failed initially with: R1 (B1): FAIL on PUBLIC case #1: COUNTEREXAMPLE input='10\n2 5 6 4 4 1 1 3 1 4' returned='8' expected='9'
  **Lesson**: Let f(i) be the count of distinct elements in A[1..i], g(i+1, j) the count in A[i+1..j], and h(j+1, N) the count in A[j+1..N]. We want to maximize f(i) + g(i+1, j) + h(j+1, N) over 1 <= i < j <= N-1. For a fixed j, we need to find i (1 <= i < j that maximizes 
- **[fd292f2d-9da6-4332-b509-7040d42ac65c] Cue**: Official LiveCodeBench v6 (Hard) Task: LCB/45 (`atcoder:abc389_e` — Square Price — failed initially with: R1 (B1): FAIL on PUBLIC case #0: COUNTEREXAMPLE input='3 9\n4 1 9' returned='' expected='3'
  **Lesson**: Use binary search on the marginal cost $\lambda$. For a fixed $\lambda$, the number of units $k_i$ for each product $i$ is the largest integer such that $(2k_i+1)P_i \le \lambda$, which is $k_i = \max(0, \lfloor rac{\lambda/P_i - 1}{2} floor)$. Calculate the

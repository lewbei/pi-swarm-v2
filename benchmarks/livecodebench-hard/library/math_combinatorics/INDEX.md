# Verified Experience Library — math_combinatorics

Verified contrastive lessons (only Docker PASS + ACCEPT rescues):

- **[e702332e-bef1-47f5-8805-943a2a72133f] Cue**: Official LiveCodeBench v6 (Hard) Task: LCB/33 (`atcoder:abc387_f` — Count Arrays — failed initially with: R1 (B1): FAIL on PUBLIC case #2: COUNTEREXAMPLE input='10 5\n9 4 5 5 4 2 1 5 7 2' returned='4895' expected='10010'
  **Lesson**: Represent the constraints as a functional graph where edges are i -> A_i. For each component, use dynamic programming: dp[u][v] is the number of ways to color the subtree rooted at u given that x_u = v. The transition is dp[u][v] = product_{w in children(u)} (

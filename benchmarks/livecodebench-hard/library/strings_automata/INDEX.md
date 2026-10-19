# Verified Experience Library — strings_automata

Verified contrastive lessons (only Docker PASS + ACCEPT rescues):

- **[8951507c-cb24-4342-8966-182213163694] Cue**: Official LiveCodeBench v6 (Hard) Task: LCB/12 (`atcoder:abc391_g` — Many LCS) — failed initially with: R1 (D1): FAIL on PUBLIC case #0: COUNTEREXAMPLE input='2 2\nab' returned='' expected='576 99 1'
  **Lesson**: Use DP where dp[i][mask] is the number of strings of length i such that the LCS of the string with S[0:j] is represented by mask. Since N is small (up to 10), the mask can be a tuple of N+1 integers (l_0, l_1, ..., l_N) where l_j is the LCS of the generated st
- **[9936cfc1-ca28-4fda-98f8-b21a725533ac] Cue**: Official LiveCodeBench v6 (Hard) Task: LCB/15 (`atcoder:arc194_d` — Reverse Brac — failed initially with: T1/A2: FAIL on PRIVATE case #0: COUNTEREXAMPLE input='8\n(())()()' returned='6' expected='3'
  **Lesson**: Represent the valid parenthesis sequence as a rooted tree. Each node represents a matching pair ( ), and its children are the valid parenthesis sequences directly contained within it. For each node, the number of ways to arrange its k children is given by the 

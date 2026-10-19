# Official LiveCodeBench v6 (Hard) Task: LCB/64 (`leetcode:3692` — shortest-matchi

- **domain**: `graphs_trees`
- **adopted**: `T2/A2` (artifact `3926b5ca722f`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/64 (`leetcode:3692` — shortest-matchi — failed initially with: R1 (A1): FAIL on PUBLIC case #0: COUNTEREXAMPLE args=['abaacbaecebce', 'ba*c*ce'] returned=-1 expected=8
- **lesson**: Split p into three segments s1, s2, and s3 based on the two '*' characters. Use a sliding window or precomputed indices to find all occurrences of s1, s2, and s3. For each occurrence of s2, find the earliest possible end of s1 that occurs before s2 starts and the latest possible start of s3 that occurs after s2 ends. This minimizes the length (end_of_s3 - start_of_s1).
- **evidence**: Rescued at T2/A2 (cross-tree replan) passing PASS 44/44 (4 public + 40 private)

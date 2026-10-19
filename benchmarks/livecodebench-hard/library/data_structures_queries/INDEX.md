# Verified Experience Library — data_structures_queries

Verified contrastive lessons (only Docker PASS + ACCEPT rescues):

- **[477078b5-cba8-4bd1-a18c-5455a0da6052] Cue**: Official LiveCodeBench v6 (Hard) Task: LCB/35 (`atcoder:abc394_g` — Dense Buildi — failed initially with: R1 (A1): FAIL on PUBLIC case #0: COUNTEREXAMPLE input='3 3\n12 10 6\n1 1 3\n8 6 7\n2\n1 1 10 3 1 6\n1 1 6 1 2 4' returned='10\n0' expected='10\n2'
  **Lesson**: Model the grid as a graph where each block (i, j) is a node. Create edges between adjacent blocks with weight equal to \min(F_{i,j}, F_{i',j'}). Construct a Maximum Spanning Tree (MST) using Kruskal's algorithm to find the optimal bottleneck path. For each que

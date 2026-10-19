# Official LiveCodeBench v6 (Hard) Task: LCB/35 (`atcoder:abc394_g` — Dense Buildi

- **domain**: `data_structures_queries`
- **adopted**: `T2/A2` (artifact `cf65cd2f05f9`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/35 (`atcoder:abc394_g` — Dense Buildi — failed initially with: R1 (A1): FAIL on PUBLIC case #0: COUNTEREXAMPLE input='3 3\n12 10 6\n1 1 3\n8 6 7\n2\n1 1 10 3 1 6\n1 1 6 1 2 4' returned='10\n0' expected='10\n2'
- **lesson**: Model the grid as a graph where each block (i, j) is a node. Create edges between adjacent blocks with weight equal to \min(F_{i,j}, F_{i',j'}). Construct a Maximum Spanning Tree (MST) using Kruskal's algorithm to find the optimal bottleneck path. For each query (A,B,Y) to (C,D,Z), find the minimum edge weight $M$ on the unique path between (A,B) and (C,D) in the MST using binary lifting (LCA). The answer for each query is \max(0, Y-M) + \max(0, Z-M).
- **evidence**: Rescued at T2/A2 (cross-tree replan) passing PASS 41/41 (1 public + 40 private)

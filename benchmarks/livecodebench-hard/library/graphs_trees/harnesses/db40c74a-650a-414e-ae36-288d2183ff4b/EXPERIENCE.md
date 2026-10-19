# Official LiveCodeBench v6 (Hard) Task: LCB/31 (`atcoder:arc196_b` — Torus Loop)

- **domain**: `graphs_trees`
- **adopted**: `T3/A1` (artifact `7b1d2c44a2d7`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/31 (`atcoder:arc196_b` — Torus Loop) — failed initially with: T1/A2: FAIL on PUBLIC case #0: COUNTEREXAMPLE input='3\n3 3\nAAB\nAAB\nBBB\n3 3\nBBA\nABA\nAAB\n3 4\nBAAB\nBABA\nBBAA' returned='0\n0\n2' expected='2\n0\n2'
- **lesson**: The 'no dead ends' condition implies every cell must have exactly 2 incident segments. This means the segments form a set of disjoint cycles. Type B tiles connect two opposite edges (horizontal or vertical), while Type A tiles connect two adjacent edges. We can model this using dynamic programming over the rows. For each row, the state is defined by the vertical segments crossing the boundary between current and next row. However, a simpler observation is that each cell $(i,j)$ has four potentia
- **evidence**: Rescued at T3/A1 (cross-tree replan) passing PASS 2/2 (1 public + 1 private)

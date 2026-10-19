# Official LiveCodeBench v6 (Hard) Task: LCB/34 (`leetcode:3733` — length-of-longe

- **domain**: `graphs_trees`
- **adopted**: `T1/A2` (artifact `8891b83ecd8b`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/34 (`leetcode:3733` — length-of-longe — failed initially with: R1 (A1): FAIL on PRIVATE case #17: TimeLimitExceeded (>3.50s) with args='[[[0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0,
- **lesson**: Use dynamic programming or memoization to precompute the longest path starting from any cell (r, c) moving in one of the four diagonal directions, following the 2, 0, 2, 0 sequence. Since only one clockwise turn is allowed, we can define the state as (r, c, direction, has_turned). Alternatively, for each cell containing '1', we explore all four initial diagonal directions. For each direction, we traverse as far as possible, and at each point attempt a 90-degree clockwise turn to continue.
- **evidence**: Rescued at T1/A2 (R1->R2 branch repair) passing PASS 44/44 (4 public + 40 private)

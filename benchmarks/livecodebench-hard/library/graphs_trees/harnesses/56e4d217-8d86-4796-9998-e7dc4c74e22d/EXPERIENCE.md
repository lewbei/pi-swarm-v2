# Official LiveCodeBench v6 (Hard) Task: LCB/20 (`leetcode:3765` — minimum-cost-to

- **domain**: `graphs_trees`
- **adopted**: `T1/C2` (artifact `8d6d4774884b`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/20 (`leetcode:3765` — minimum-cost-to — failed initially with: R1 (C1): FAIL on PUBLIC case #0: COUNTEREXAMPLE args=[[3, 1, 4], [4, 6, 6], 1] returned=76 expected=110
- **lesson**: Use dynamic programming where dp[i][j] represents the minimum cost to divide the prefix of length i into exactly j subarrays. To compute dp[i][j], iterate over all possible split points p < i, where the j-th subarray spans from index p to i-1. The recurrence is dp[i][j] = min(dp[p][j-1] + (sum(nums[p...i-1]) + k*j) * sum(cost[p...i-1])). To optimize, precompute prefix sums for 'nums' and 'cost' to calculate subarray sums in O(1). Since the number of subarrays j can be up to i, the state space is
- **evidence**: Rescued at T1/C2 (R1->R2 branch repair) passing PASS 42/42 (2 public + 40 private)

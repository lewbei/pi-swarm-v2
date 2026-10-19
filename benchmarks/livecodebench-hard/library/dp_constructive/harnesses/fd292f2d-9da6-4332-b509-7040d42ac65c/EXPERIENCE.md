# Official LiveCodeBench v6 (Hard) Task: LCB/45 (`atcoder:abc389_e` — Square Price

- **domain**: `dp_constructive`
- **adopted**: `T1/B2` (artifact `da5620b9b6bc`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/45 (`atcoder:abc389_e` — Square Price — failed initially with: R1 (B1): FAIL on PUBLIC case #0: COUNTEREXAMPLE input='3 9\n4 1 9' returned='' expected='3'
- **lesson**: Use binary search on the marginal cost $\lambda$. For a fixed $\lambda$, the number of units $k_i$ for each product $i$ is the largest integer such that $(2k_i+1)P_i \le \lambda$, which is $k_i = \max(0, \lfloor rac{\lambda/P_i - 1}{2} floor)$. Calculate the total cost for this $\lambda$ using $\sum k_i^2 P_i$. If the cost is $\le M$, $\lambda$ is potentially feasible. After finding the maximum $\lambda$, use the remaining budget to buy additional units from products with the next smallest mar
- **evidence**: Rescued at T1/B2 (R1->R2 branch repair) passing PASS 42/42 (2 public + 40 private)

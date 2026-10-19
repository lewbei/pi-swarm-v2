# Official LiveCodeBench v6 (Hard) Task: LCB/15 (`atcoder:arc194_d` — Reverse Brac

- **domain**: `strings_automata`
- **adopted**: `T3/A1` (artifact `1d2a8f4f62f0`)
- **cue**: Official LiveCodeBench v6 (Hard) Task: LCB/15 (`atcoder:arc194_d` — Reverse Brac — failed initially with: T1/A2: FAIL on PRIVATE case #0: COUNTEREXAMPLE input='8\n(())()()' returned='6' expected='3'
- **lesson**: Represent the valid parenthesis sequence as a rooted tree. Each node represents a matching pair ( ), and its children are the valid parenthesis sequences directly contained within it. For each node, the number of ways to arrange its k children is given by the multinomial coefficient k! / product(count_i!), where count_i is the frequency of each unique subtree among the children. The final answer is the product of these values across all nodes in the tree.
- **evidence**: Rescued at T3/A1 (cross-tree replan) passing PASS 42/42 (2 public + 40 private)

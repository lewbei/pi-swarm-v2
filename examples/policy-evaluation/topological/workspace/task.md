Implement stable_toposort(nodes, edges) in solution.py.

nodes is a list of unique strings, in any input order. edges is a list of
two-item sequences (u, v), where u and v are in nodes. Each edge requires u
to appear before v. Ignore duplicate edges.

Return the lexicographically smallest valid topological ordering as a list
of the original node strings. Use Python's ordinary string ordering. Include
every node exactly once, including disconnected nodes. Empty nodes return [].
If the graph contains any cycle, including a self-loop, raise ValueError.

Do not mutate nodes, edges, or any edge sequence, including when raising
ValueError. All inputs meet the stated node and edge requirements; behavior
for other inputs is unspecified.

Explain the implementation in answer.txt.

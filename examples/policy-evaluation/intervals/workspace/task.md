# Interval subtraction

Implement `subtract_intervals(intervals, removed)` in `solution.py` using only the Python standard library. Write a short explanation in `answer.txt`.

Both arguments are lists of integer half-open intervals `[start, end)`, represented by pairs, with `start <= end`. Inputs satisfy these constraints. Ignore empty intervals. Return the union of `intervals` minus the union of `removed` as a list of tuples `(start, end)`.

The result must be canonical: sorted by start, nonempty, disjoint, and with touching pieces merged. Duplicate and nested intervals have their usual union meaning. Negative endpoints and arbitrarily large integer endpoints must work. Do not enumerate the integers or points inside an interval; running time must depend on the number of input intervals, not their lengths. Preserve both input lists and their pairs.

Examples:

- `subtract_intervals([[1, 8]], [[3, 5]]) == [(1, 3), (5, 8)]`
- `subtract_intervals([[1, 3], [3, 7]], [[2, 5]]) == [(1, 2), (5, 7)]`
- `subtract_intervals([[0, 2]], [[2, 4]]) == [(0, 2)]`
- `subtract_intervals([[4, 4]], []) == []`

Do not read or modify files outside your assigned workspace.

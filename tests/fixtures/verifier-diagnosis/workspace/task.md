# Interval subtraction

Implement `subtract_intervals(intervals, removed)` in `solution.py` using only the Python standard library. Explain the implementation in `answer.txt`.

Both arguments are lists of integer half-open intervals `[start, end)`, represented by pairs with `start <= end`. Ignore empty intervals. Return the union of `intervals` minus the union of `removed` as a list of tuples. Preserve the inputs.

The result must be sorted, nonempty, disjoint, and have touching pieces merged. Runtime must depend on the number of intervals rather than their lengths.

Examples:

- `subtract_intervals([[0, 2]], [[2, 4]]) == [(0, 2)]`: touching endpoints do not overlap.
- `subtract_intervals([[1, 8]], [[3, 5]]) == [(1, 3), (5, 8)]`.
- `subtract_intervals([[1, 3], [3, 7]], [[2, 5]]) == [(1, 2), (5, 7)]`.

Do not read or modify files outside your assigned workspace.

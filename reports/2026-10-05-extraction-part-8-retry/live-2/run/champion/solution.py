def merge_intervals(intervals):
    """
    Merges overlapping and adjacent intervals using a recursive approach.
    """
    if not intervals:
        return []

    # Sort intervals by start time without mutating the input
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def _recursive_merge(subs):
        # Base case: if one or zero intervals remain
        if len(subs) <= 1:
            return [list(i) for i in subs]

        # Recursively merge all but the last interval
        rest = _recursive_merge(subs[:-1])
        last = subs[-1]
        prev = rest[-1]

        # If the last interval overlaps with the last interval in the rest
        if prev[1] >= last[0]:
            rest[-1] = [prev[0], max(prev[1], last[1])]
            return rest
        else:
            # No overlap, just append the last interval
            return rest + [list(last)]

    return [tuple(i) for i in _recursive_merge(sorted_intervals)]

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([[1, 3], [2, 6], [8, 10], [15, 18]], [[1, 6], [8, 10], [15, 18]]),
        ([[1, 4], [4, 5]], [[1, 5]]),
        ([[1, 10], [2, 3], [4, 6], [7, 8]], [[1, 10]]),
        ([], []),
        ([[1, 1]], [(1, 1)]),
        ([[-5, -2], [-2, 0]], [[-5, 0]]),
    ]
    
    for case, expected in test_cases:
        result = merge_intervals(case)
        # Convert expected to tuples for comparison
        expected_tuples = [tuple(i) for i in expected]
        print(f"Input: {case} -> Output: {result} (Expected: {expected_tuples})")

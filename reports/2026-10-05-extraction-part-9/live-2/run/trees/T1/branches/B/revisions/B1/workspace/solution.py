def merge_intervals(intervals):
    """
    Merges overlapping and adjacent closed intervals.
    Returns a list of (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Sort intervals by start point to allow linear merging
    # We create a copy to avoid mutating the input
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    for start, end in sorted_intervals:
        if not merged or start > merged[-1][1]:
            # No overlap, add a new interval
            merged.append([start, end])
        else:
            # Overlap or adjacent, merge with the end of the last interval
            prev_start, prev_end = merged[-1]
            merged[-1] = [prev_start, max(prev_end, end)]

    return [tuple(interval) for interval in merged]

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([], []),
        ([[1, 3], [2, 6]], [(1, 6)]),
        ([[1, 4], [4, 5]], [(1, 5)]),
        ([[1, 10], [2, 3], [4, 5]], [(1, 10)]),
        ([[1, 4], [6, 8]], [(1, 4), (6, 8)]),
        ([[-10, -5], [-6, -2]], [(-10, -2)]),
        ([[1, 1]], [(1, 1)]),
        ([[1, 5], [1, 5]], [(1, 5)]),
    ]

    for inp, expected in test_cases:
        result = merge_intervals(inp)
        assert result == expected, f"Failed on {inp}: expected {expected}, got {result}"
    print("All test cases passed!")

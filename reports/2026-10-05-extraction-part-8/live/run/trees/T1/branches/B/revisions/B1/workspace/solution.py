def merge_intervals(intervals):
    """
    Merges overlapping intervals.
    
    Args:
        intervals: A list of two-item integer sequences [start, end].
        
    Returns:
        A list of (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Sort intervals by start point to ensure linear merging
    # We do not mutate the input
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    for start, end in sorted_intervals:
        # If merged is empty or the current interval does not overlap with the previous one
        if not merged or start > merged[-1][1]:
            merged.append((start, end))
        else:
            # There is an overlap, merge the current interval with the last one
            prev_start, prev_end = merged[-1]
            merged[-1] = (prev_start, max(prev_end, end))

    return merged

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([], []),
        ([[1, 4], [2, 6]], [(1, 6)]),
        ([[1, 4], [2, 3], [8, 10], [15, 18]], [(1, 4), (8, 10), (15, 18)]),
        ([[1, 4]], [(1, 4)]),
        ([[1, 4], [4, 5]], [(1, 5)]),
        ([[-10 -5], [-6, -2]], [(-10, -2)]),
        ([[1, 1], [1, 1]], [(1, 1)]),
        ([[1, 5], [2, 4]], [(1, 5)]),
    ]

    for inp, expected in test_cases:
        result = merge_intervals(inp)
        assert result == expected, f"Failed on {inp}: expected {expected}, got {result}"
    
    print("All test cases passed!")

def merge_intervals(intervals):
    """
    Merges overlapping numerical intervals.
    
    Args:
        intervals (list): A list of [start, end] sequences.
        
    Returns:
        list: A list of (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Sort intervals by start time to avoid mutating input
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    for start, end in sorted_intervals:
        # If merged is empty or current interval does not overlap with the last merged
        if not merged or start > merged[-1][1]:
            merged.append((start, end))
        else:
            # Current interval overlaps, merge with the last interval in merged
            last_start, last_end = merged[-1]
            merged[-1] = (last_start, max(last_end, end))

    return merged

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([[1, 3], [2, 6]], [(1, 6)]),
        ([[1, 4], [4, 5]], [(1, 5)]),
        ([[1, 10], [2, 3], [4, 5]], [(1, 10)]),
        ([[1, 4], [6, 8]], [(1, 4), (6, 8)]),
        ([], []),
        ([[1, 1]], [(1, 1)]),
        ([[ -5, -2], [-3, 0]], [(-5, 0)]),
    ]

    for inp, expected in test_cases:
        result = merge_intervals(inp)
        print(f"Input: {inp}, Expected: {expected}, Result: {result}")
        assert result == expected

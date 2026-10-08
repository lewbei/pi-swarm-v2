def merge_intervals(intervals):
    """
    Merges overlapping closed intervals.
    
    Args:
        intervals (list of list): A list of [start, end] intervals.
        
    Returns:
        list of tuple: A sorted list of merged intervals.
    """
    if not intervals:
        return []

    # Sort intervals by start point, then by end point
    sorted_intervals = sorted(intervals, key=lambda x: (x[0], x[1]))

    merged = []
    for start, end in sorted_intervals:
        # If the merged list is empty or the current interval does not overlap with the last, add it
        if not merged or start > merged[-1][1]:
            merged.append([start, end])
        else:
            # There is an overlap, merge the current interval with the last one
            merged[-1][1] = max(merged[-1][1], end)

    # Convert to tuples as per requirement
    return [tuple(interval) for interval in merged]

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([[1, 3], [2, 6], [8, 10]], [(1, 6), (8, 10)]),
        ([[1, 4], [4, 5]], [(1, 5)]),
        ([[1, 10], [2, 3], [4, 5], [6, 7]], [(1, 10)]),
        ([[-10, -5], [-6, -2]], [(-10, -2)]),
        ([[1, 1], [1, 2], [2, 2]], [(1, 2)]),  # Zero-width and duplicates
        ([[1, 5], [6, 6]], [(1, 5), (6, 6)]),
        ([], [])
    ]

    for intervals, expected in test_cases:
        result = merge_intervals(intervals)
        assert result == expected, f"Failed for {intervals}: expected {expected}, got {result}"
    
    print("All test cases passed!")

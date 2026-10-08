def merge_intervals(intervals):
    """
    Merges overlapping or touching intervals.
    
    Args:
        intervals (list of list[int]): A list of [start, end] intervals.
        
    Returns:
        list of tuple: A sorted list of (start, end) tuples.
    """
    if not intervals:
        return []

    # Sort by start time to allow linear merging.
    # We create a new list to avoid mutating the input.
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def _merge_generator():
        """Generator that yields merged intervals."""
        if not sorted_intervals:
            return

        current_start, current_end = sorted_intervals[0]

        for next_start, next_end in sorted_intervals[1:]:
            if next_start <= current_end:
                # Overlap or touch detected, extend the current interval
                current_end = max(current_end, next_end)
            else:
                # No overlap, yield the completed interval and move to the next
                yield (current_start, current_end)
                current_start, current_end = next_start, next_end
        
        # Yield the final interval
        yield (current_start, current_end)

    return list(_merge_generator())

if __name__ == "__main__":
    # Simple test cases
    test_cases = [
        ([[1, 3], [2, 6], [8, 10]], [(1, 6), (8, 10)]),
        ([[1, 4], [4, 5]], [(1, 5)]),
        ([[1, 10], [2, 3], [4, 5]], [(1, 10)]),
        ([], []),
        ([[1, 1]], [(1, 1)]),
        ([[ -5, -2], [-3, 0]], [(-5, 0)]),
    ]

    for inp, expected in test_cases:
        result = merge_intervals(inp)
        assert result == expected, f"Failed on {inp}: expected {expected}, got {result}"
    print("All test cases passed!")

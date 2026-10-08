def merge_intervals(intervals):
    """
    Merges overlapping or touching intervals.
    
    Args:
        intervals (list of tuple): A list of intervals as tuples.
        
    Returns:
        list of tuple: A list of merged intervals.
    """
    if not intervals:
        return []

    # Sort intervals by start time
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    merged = []
    for start, end in sorted_intervals:
        # If the list is empty or the current interval does not overlap/touch the last one, add it.
        if not merged or start > merged[-1][1]:
            merged.append((start, end))
        else:
            # The current interval overlaps or touches the last one, so merge them.
            last_start, last_end = merged.pop()
            merged.append((last_start, max(last_end, end)))
            
    return merged

if __name__ == "__main__":
    # Test cases from assignment
    test_cases = [
        ([(1, 3), (2, 4)], [(1, 4)]),
        ([(1, 4), (4, 5), (8, 10), (9, 12)], [(1, 5), (8, 12)]),
        ([(1, 5), (5, 6)], [(1, 6)]),
        ([], []),
        ([(1, 2)], [(1, 2)])
    ]
    
    for intervals, expected in test_cases:
        result = merge_intervals(intervals)
        print(f"Input: {intervals}, Expected: {expected}, Got: {result}")
        assert result == expected

def merge_intervals(intervals):
    """
    Merges overlapping intervals using a divide and conquer strategy.
    The input is a list of [start, end] sequences.
    Returns a list of (start, end) tuples sorted by start.
    """
    if not intervals:
        return []
    
    if len(intervals) == 1:
        return [(intervals[0][0], intervals[0][1])]

    # Divide
    mid = len(intervals) // 2
    left_merged = merge_intervals(intervals[:mid])
    right_merged = merge_intervals(intervals[mid:])

    # Conquer
    return _merge_two_lists(left_merged, right_merged)

def _merge_two_lists(left, right):
    """
    Merge two sorted lists of intervals.
    """
    merged = []
    i, j = 0, 0
    
    # Use a two-pointer approach to pick intervals in order
    while i < len(left) and j < len(right):
        if left[i][0] <= right[j][0]:
            current = left[i]
            i += 1
        else:
            current = right[j]
            j += 1
        
        if not merged:
            merged.append(list(current))
        else:
            prev_start, prev_end = merged[-1]
            curr_start, curr_end = current
            
            if curr_start <= prev_end:
                # Overlap or adjacent, merge
                merged[-1][1] = max(prev_end, curr_end)
            else:
                merged.append(list(current))
                
    return [tuple(x) for x in merged]

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([[1, 3], [2, 6], [8, 10], [15, 18]], [(1, 6), (8, 10), (15, 18)]),
        ([[1, 4], [4, 5]], [(1, 5)]),
        ([[1, 10], [2, 3], [4, 5]], [(1, 10)]),
        ([], []),
        ([[1, 2]], [(1, 2)]),
        ([[1, 2], [3, 4]], [(1, 2), (3, 4)])
    ]
    
    for inp, expected in test_cases:
        result = merge_intervals(inp)
        assert result == expected, f"Failed on {inp}: expected {expected}, got {result}"
    print("All test cases passed!")

def subtract_intervals(intervals, removed):
    """
    Subtracts the union of removed intervals from the union of intervals.
    
    Args:
        intervals: List of [start, end] pairs representing half-open intervals.
        removed: List of [start, end] pairs representing half-open intervals.
        
    Returns:
        List of (start, end) tuples representing the difference.
    """
    def merge_intervals(iv):
        if not iv:
            return []
        # Create a copy to avoid mutating input list
        sorted_iv = sorted([tuple(i) for i in iv if i[0] < i[1]])
        if not sorted_iv:
            return []
        
        merged = []
        curr_start, curr_end = sorted_iv[0]
        for next_start, next_end in sorted_iv[1:]:
            if next_start <= curr_end:
                curr_end = max(curr_end, next_end)
            else:
                merged.append((curr_start, curr_end))
                curr_start, curr_end = next_start, next_end
        merged.append((curr_start, curr_end))
        return merged

    base_merged = merge_intervals(intervals)
    removed_merged = merge_intervals(removed)
    
    def subtract_recursive(interval, removed_list):
        """
        Recursively subtract a list of removed intervals from a single interval.
        """
        start, end = interval
        if start >= end or not removed_list:
            return [(start, end)]
        
        r_start, r_end = removed_list[0]
        
        # No overlap with the first removed interval
        if r_end <= start or r_start >= end:
            return [(start, end)] + subtract_recursive(interval, removed_list[1:])
        
        # Overlap exists
        res = []
        # Part before the removed interval
        if r_start > start:
            res.append((start, r_start))
        
        # Part after the removed interval
        if r_end < end:
            # We only need to check removed intervals that could overlap with the remaining part
            # Since removed_list is sorted, we can just continue slicing
            res.extend(subtract_recursive((r_end, end), removed_list[1:]))
            
        return res

    result = []
    for b in base_merged:
        result.extend(subtract_recursive(b, removed_merged))
        
    return result

if __name__ == "__main__":
    # Test cases
    assert subtract_intervals([[1, 8]], [[3, 5]]) == [(1, 3), (5, 8)]
    assert subtract_intervals([[1, 3], [3, 7]], [[2, 5]]) == [(1, 2), (5, 7)]
    assert subtract_intervals([[0, 2]], [[2, 4]]) == [(0, 2)]
    assert subtract_intervals([[4, 4]], []) == []
    # Additional cases
    assert subtract_intervals([[1, 10]], [[2, 3], [5, 6], [8, 9]]) == [(1, 2), (3, 5), (6, 8), (9, 10)]
    assert subtract_intervals([[1, 5]], [[0, 10]]) == []
    assert subtract_intervals([[0, 10]], [[1, 5]]) == [(0, 1), (5, 10)]
    assert subtract_intervals([[1, 5], [2, 6]], [[3]]) == [(1, 3), (3, 6)]
    print("All tests passed!")

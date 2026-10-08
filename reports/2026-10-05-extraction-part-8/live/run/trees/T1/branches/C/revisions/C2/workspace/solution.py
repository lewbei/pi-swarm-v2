def merge_intervals(intervals):
    """
    Merges overlapping intervals using a functional approach.
    
    Args:
        intervals (list[list[int]]): A list of intervals.
        
    Returns:
        list[tuple[int, int]]: A list of merged intervals as tuples.
    """
    if not intervals:
        return []

    # Sort intervals by the start time to ensure sequential processing
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def _merge(current, remaining):
        if not remaining:
            return [tuple(current)]
        
        next_interval = remaining[0]
        rest = remaining[1:]
        
        # Check for overlap
        if next_interval[0] <= current[1]:
            # Merge current with next_interval and recurse with rest
            merged = [current[0], max(current[1], next_interval[1])]
            return _merge(merged, rest)
        else:
            # No overlap, keep current and move to the next
            return [tuple(current)] + _merge(next_interval, rest)

    return _merge(sorted_intervals[0], sorted_intervals[1:])

def merge_intervals(intervals):
    """
    Merges overlapping and adjacent closed intervals.
    
    Args:
        intervals (list[list[int]]): List of [start, end] intervals.
        
    Returns:
        list[tuple[int, int]]: A sorted list of merged (start, end) tuples.
    """
    if not intervals:
        return []

    # Sort by start time to process linearly
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    merged = []
    for start, end in sorted_intervals:
        # If merged is empty or the current interval does not overlap
        # with the previous one, append it.
        if not merged or start > merged[-1][1]:
            merged.append([start, end])
        else:
            # There is an overlap or adjacency, so merge the current
            # interval by updating the end time.
            merged[-1][1] = max(merged[-1][1], end)
            
    return [tuple(interval) for interval in merged]

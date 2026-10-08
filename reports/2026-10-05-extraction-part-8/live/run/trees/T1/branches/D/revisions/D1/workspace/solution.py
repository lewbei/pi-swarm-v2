def merge_intervals(intervals):
    """
    Merges overlapping or adjacent closed intervals.
    
    Args:
        intervals (list[list[int]]): A list of [start, end] sequences.
        
    Returns:
        list[tuple[int, int]]: A list of merged (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Sort intervals by the start point
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    for start, end in sorted_intervals:
        # If merged is empty or the current interval does not overlap
        # with the previous one, append it.
        if not merged or start > merged[-1][1]:
            merged.append([start, end])
        else:
            # There is an overlap or they are adjacent, so merge current
            # interval with the previous one by updating the end point.
            merged[-1][1] = max(merged[-1][1], end)

    return [tuple(interval) for interval in merged]

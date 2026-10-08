def merge_intervals(intervals):
    """
    Merges overlapping closed intervals.
    
    Args:
        intervals (list[list[int]]): A list of [start, end] intervals.
        
    Returns:
        list[tuple[int, int]]: A list of merged (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Sort by start time to allow linear merging
    # We avoid mutating the original input
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    curr_start, curr_end = sorted_intervals[0]

    for i in range(1, len(sorted_intervals)):
        next_start, next_end = sorted_intervals[i]

        # If the next interval overlaps or touches the current interval
        if next_start <= curr_end:
            # Update the end to the maximum of both
            curr_end = max(curr_end, next_end)
        else:
            # No overlap, push the current interval and start a new one
            merged.append((curr_start, curr_end))
            curr_start, curr_end = next_start, next_end

    # Push the last interval
    merged.append((curr_start, curr_end))

    return merged

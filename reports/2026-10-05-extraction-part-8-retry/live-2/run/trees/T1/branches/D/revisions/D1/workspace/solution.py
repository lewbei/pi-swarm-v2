def merge_intervals(intervals):
    """
    Merges overlapping and adjacent intervals.
    
    Args:
        intervals (list of list[int]): A list of [start, end] intervals.
        
    Returns:
        list of tuple: A list of merged (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Sort intervals by start time
    # We create a copy to avoid mutating the input
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    # Initialize the current interval with the first one
    current_start, current_end = sorted_intervals[0]

    for i in range(1, len(sorted_intervals)):
        next_start, next_end = sorted_intervals[i]

        # If the next interval overlaps or touches the current interval
        if next_start <= current_end:
            # Update the current end if the next interval ends later
            current_end = max(current_end, next_end)
        else:
            # No overlap, push the current interval and move to next
            merged.append((current_start, current_end))
            current_start, current_end = next_start, next_end

    # Append the last interval
    merged.append((current_start, current_end))

    return merged

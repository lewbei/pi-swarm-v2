def merge_intervals(intervals):
    """
    Merges overlapping and touching closed numerical intervals.
    
    Args:
        intervals (list): List of [start, end] where start <= end.
        
    Returns:
        list: List of (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Create a copy and sort by start time to handle merging linearly
    # This avoids mutating the input list
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    # Initialize with the first interval
    current_start, current_end = sorted_intervals[0]

    for i in range(1, len(sorted_intervals)):
        next_start, next_end = sorted_intervals[i]

        # If the next interval overlaps or touches the current interval
        if next_start <= current_end:
            # Update the current end if the next interval ends further
            current_end = max(current_end, next_end)
        else:
            # No overlap, push the current interval and move to the next
            merged.append((current_start, current_end))
            current_start, current_end = next_start, next_end

    # Append the last interval
    merged.append((current_start, current_end))

    return merged

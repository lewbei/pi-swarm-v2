def merge_intervals(intervals):
    """
    Merges overlapping and adjacent closed intervals.
    
    Args:
        intervals (list): A list of [start, end] where start <= end.
        
    Returns:
        list: A list of (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Sort by start point to process them linearly
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    merged = []
    current_start, current_end = sorted_intervals[0]
    
    for i in range(1, len(sorted_intervals)):
        next_start, next_end = sorted_intervals[i]
        
        # If the next interval overlaps or touches the current interval
        if next_start <= current_end:
            # Extend the end if the next interval ends later
            current_end = max(current_end, next_end)
        else:
            # No overlap, push the current interval and start a new one
            merged.append((current_start, current_end))
            current_start, current_end = next_start, next_end
            
    # Append the last interval
    merged.append((current_start, current_end))
    
    return merged

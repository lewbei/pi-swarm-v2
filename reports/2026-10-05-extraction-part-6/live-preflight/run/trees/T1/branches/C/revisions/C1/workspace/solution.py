def merge_intervals(intervals):
    """
    Merges overlapping or adjacent closed intervals.
    
    Args:
        intervals: A list of [start, end] sequences where start <= end.
        
    Returns:
        A list of (start, end) tuples sorted by the start value.
    """
    if not intervals:
        return []

    # Sort intervals by start time to allow linear merging
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    merged = []
    current_start, current_end = sorted_intervals[0]

    for i in range(1, len(sorted_intervals)):
        next_start, next_end = sorted_intervals[i]
        
        # If the next interval overlaps or touches the current interval
        if next_start <= current_end:
            # Update the current end if the next interval extends further
            current_end = max(current_end, next_end)
        else:
            # No overlap, push the current interval and move to the next
            merged.append((current_start, current_end))
            current_start, current_end = next_start, next_end
            
    # Add the last interval
    merged.append((current_start, current_end))
    
    return merged

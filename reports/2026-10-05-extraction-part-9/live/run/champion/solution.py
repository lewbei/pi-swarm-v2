def merge_intervals(intervals):
    """
    Merges overlapping and adjacent intervals.
    
    Args:
        intervals: A list of [start, end] integer sequences.
        
    Returns:
        A list of (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Sort intervals by start time to process them linearly
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    merged = []
    for start, end in sorted_intervals:
        # If merged is empty or the current interval does not overlap with the last one
        if not merged or start > merged[-1][1]:
            merged.append((start, end))
        else:
            # There is an overlap or adjacency, so merge the current interval with the last one
            last_start, last_end = merged[-1]
            merged[-1] = (last_start, max(last_end, end))
            
    return merged

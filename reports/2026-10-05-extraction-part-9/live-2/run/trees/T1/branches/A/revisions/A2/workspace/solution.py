def merge_intervals(intervals):
    if not intervals:
        return []
    
    # Sort intervals by start time
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    merged = [sorted_intervals[0]]
    
    for current_start, current_end in sorted_intervals[1:]:
        prev_start, prev_end = merged[-1]
        
        # If the current interval overlaps or is adjacent to the previous one
        if current_start <= prev_end:
            # Update the end of the previous interval if necessary
            merged[-1] = (prev_start, max(prev_end, current_end))
        else:
            # No overlap, add the current interval
            merged.append((current_start, current_end))
            
    return merged

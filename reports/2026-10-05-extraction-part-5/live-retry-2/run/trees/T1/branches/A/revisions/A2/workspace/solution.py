def merge_intervals(intervals):
    if not intervals:
        return []
    
    # Sort intervals by start time
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    merged = [list(sorted_intervals[0])]
    for current in sorted_intervals[1:]:
        previous = merged[-1]
        if current[0] <= previous[1]:
            # Overlap detected, merge by updating the end time
            previous[1] = max(previous[1], current[1])
        else:
            # No overlap, add the current interval
            merged.append(list(current))
            
    return [tuple(interval) for interval in merged]

def merge_intervals(intervals):
    if not intervals:
        return []

    # Sort intervals by the start time
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    merged = []
    for current in sorted_intervals:
        # If merged list is empty or the current interval does not overlap with the previous one
        if not merged or current[0] > merged[-1][1]:
            merged.append(list(current))
        else:
            # There is an overlap, so merge the current interval with the previous one
            merged[-1][1] = max(merged[-1][1], current[1])
            
    return [tuple(interval) for interval in merged]

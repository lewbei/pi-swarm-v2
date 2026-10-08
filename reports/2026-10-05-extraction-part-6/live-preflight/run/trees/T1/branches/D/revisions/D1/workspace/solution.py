def merge_intervals(intervals):
    if not intervals:
        return []

    # Sort intervals by start time to process them in order
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    merged = []
    for start, end in sorted_intervals:
        # If merged is empty or the current interval does not overlap with the last,
        # add it.
        if not merged or start > merged[-1][1]:
            merged.append([start, end])
        else:
            # There is an overlap (or shared endpoint), so merge the current
            # interval with the last by updating the end of the last interval.
            merged[-1][1] = max(merged[-1][1], end)
            
    # Return as a list of tuples
    return [tuple(interval) for interval in merged]

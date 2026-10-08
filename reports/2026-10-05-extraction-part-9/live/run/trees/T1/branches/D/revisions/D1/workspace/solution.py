def merge_intervals(intervals):
    if not intervals:
        return []

    # Sort intervals by start time to avoid mutating input
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    merged = []
    for current in sorted_intervals:
        # If merged is empty or current interval does not overlap with the last, add it
        if not merged or current[0] > merged[-1][1]:
            merged.append(tuple(current))
        else:
            # There is an overlap, merge current with the last merged interval
            last_start, last_end = merged[-1]
            merged[-1] = (last_start, max(last_end, current[1]))
            
    return merged

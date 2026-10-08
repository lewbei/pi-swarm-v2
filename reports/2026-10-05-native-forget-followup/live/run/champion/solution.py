def merge_intervals(intervals):
    if not intervals:
        return []

    # Sort intervals by start time
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    merged = []
    for current in sorted_intervals:
        if not merged or current[0] > merged[-1][1]:
            merged.append(list(current))
        else:
            # Overlap detected, merge with previous interval by updating end time
            merged[-1][1] = max(merged[-1][1], current[1])
            
    return [tuple(interval) for interval in merged]

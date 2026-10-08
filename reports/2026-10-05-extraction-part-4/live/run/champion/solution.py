def merge_intervals(intervals):
    if not intervals:
        return []

    # Sort intervals by start time
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    for interval in sorted_intervals:
        # If the list is empty or no overlap with the previous interval, append
        if not merged or merged[-1][1] < interval[0]:
            merged.append(list(interval))
        else:
            # There is overlap, so merge the current interval with the previous one
            merged[-1][1] = max(merged[-1][1], interval[1])

    return [tuple(i) for i in merged]

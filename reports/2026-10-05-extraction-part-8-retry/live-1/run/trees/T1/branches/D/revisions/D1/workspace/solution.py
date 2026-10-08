def merge_intervals(intervals):
    if not intervals:
        return []

    # Sort intervals by start time
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    if not sorted_intervals:
        return merged

    curr_start, curr_end = sorted_intervals[0]

    for i in range(1, len(sorted_intervals)):
        next_start, next_end = sorted_intervals[i]

        # Check if the next interval overlaps or is adjacent
        if next_start <= curr_end:
            # Update the current end if the next interval ends further
            curr_end = max(curr_end, next_end)
        else:
            # Push the current interval and start a new one
            merged.append((curr_start, curr_end))
            curr_start, curr_end = next_start, next_end

    # Append the last interval
    merged.append((curr_start, curr_end))

    return merged

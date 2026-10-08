def merge_intervals(intervals):
    """
    Merges overlapping or adjacent intervals.
    """
    if not intervals:
        return []

    # Sort intervals by start time to allow linear scan
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    if not sorted_intervals:
        return merged

    curr_start, curr_end = sorted_intervals[0]

    for i in range(1, len(sorted_intervals)):
        next_start, next_end = sorted_intervals[i]

        # If the next interval overlaps or touches the current interval
        if next_start <= curr_end:
            # Update the end of the current interval if necessary
            curr_end = max(curr_end, next_end)
        else:
            # No overlap, push the current interval and start a new one
            merged.append((curr_start, curr_end))
            curr_start, curr_end = next_start, next_end

    # Push the last interval
    merged.append((curr_start, curr_end))

    return merged

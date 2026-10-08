def merge_intervals(intervals):
    """
    Merges overlapping intervals and returns a list of merged tuples.
    """
    if not intervals:
        return []

    # Sort intervals by start time (to avoid mutating the input)
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    if not sorted_intervals:
        return merged

    current_start, current_end = sorted_intervals[0]

    for i in range(1, len(sorted_intervals)):
        next_start, next_end = sorted_intervals[i]

        if next_start <= current_end:
            # Overlap detected, merge by updating the end
            current_end = max(current_end, next_end)
        else:
            # No overlap, push the current interval and move to the next
            merged.append((current_start, current_end))
            current_start, current_end = next_start, next_end

    # Append the last interval
    merged.append((current_start, current_end))

    return merged

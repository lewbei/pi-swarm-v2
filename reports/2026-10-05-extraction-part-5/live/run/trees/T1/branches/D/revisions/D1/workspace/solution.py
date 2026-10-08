def merge_intervals(intervals):
    """
    Merges overlapping and adjacent intervals.
    Returns a list of (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Sort intervals by start point to allow merging in one pass.
    # We create a new list to avoid mutating the input.
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    for start, end in sorted_intervals:
        # If merged is empty or the current interval does not overlap with the last one, add it
        if not merged or start > merged[-1][1]:
            merged.append([start, end])
        else:
            # There is an overlap, so merge the current interval with the last one
            last_start, last_end = merged[-1]
            merged[-1][1] = max(last_end, end)

    # Convert the sub-lists to tuples as required
    return [tuple(interval) for interval in merged]

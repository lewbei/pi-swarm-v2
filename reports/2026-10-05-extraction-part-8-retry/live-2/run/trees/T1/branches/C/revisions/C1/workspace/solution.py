def merge_intervals(intervals):
    """
    Merges overlapping and adjacent intervals.
    Returns a list of (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Sort by start time to avoid mutating original input
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def generate_merged():
        if not sorted_intervals:
            return

        curr_start, curr_end = sorted_intervals[0]

        for next_start, next_end in sorted_intervals[1:]:
            if next_start <= curr_end:
                # Overlap or adjacent, extend the current interval
                curr_end = max(curr_end, next_end)
            else:
                # No overlap, yield current and move
                yield (curr_start, curr_end)
                curr_start, curr_end = next_start, next_end
        
        yield (curr_start, curr_end)

    return list(generate_merged())

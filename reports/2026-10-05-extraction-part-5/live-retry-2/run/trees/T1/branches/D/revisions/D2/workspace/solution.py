def merge_intervals(intervals):
    """
    Merges overlapping intervals and returns a list of (start, end) tuples.
    """
    if not intervals:
        return []

    # Sort intervals by start time to avoid mutating the original input
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def generator():
        current_start, current_end = sorted_intervals[0]

        for next_start, next_end in sorted_intervals[1:]:
            if next_start <= current_end:
                # Overlap or touch, extend the current interval if necessary
                current_end = max(current_end, next_end)
            else:
                # No overlap, yield current interval and move to next
                yield (current_start, current_end)
                current_start, current_end = next_start, next_end
        
        # Yield the last interval
        yield (current_start, current_end)

    return list(generator())

from functools import reduce

def merge_intervals(intervals):
    """
    Merges overlapping and adjacent intervals.
    Returns a list of (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Sort intervals by start time to allow linear merging
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def merge(acc, current):
        if not acc:
            return [tuple(current)]
        
        last_start, last_end = acc[-1]
        curr_start, curr_end = current

        # If current interval overlaps or touches the last interval
        if curr_start <= last_end:
            # Merge by updating the last interval
            merged_interval = (last_start, max(last_end, curr_end))
            return acc[:-1] + [merged_interval]
        else:
            # No overlap, add the current interval as a new entry
            return acc + [tuple(current)]

    # Use reduce for a functional approach
    return reduce(merge, sorted_intervals, [])

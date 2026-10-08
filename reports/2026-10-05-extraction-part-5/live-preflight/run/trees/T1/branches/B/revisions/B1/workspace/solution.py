def merge_intervals(intervals):
    if not intervals:
        return []

    # Sort intervals by start time to ensure linear merging process
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    # Use reduce to merge intervals
    def reducer(acc, current):
        if not acc:
            return [tuple(current)]
        
        last_start, last_end = acc[-1]
        curr_start, curr_end = current

        # If the current interval overlaps or touches the last interval
        if curr_start <= last_end:
            # Merge by updating the last interval in the accumulator
            new_merged = (last_start, max(last_end, curr_end))
            return acc[:-1] + [new_merged]
        else:
            # No overlap, add the current interval as a new entry
            return acc + [tuple(current)]

    from functools import reduce
    return reduce(reducer, sorted_intervals, [])

from functools import reduce

def merge_intervals(intervals):
    if not intervals:
        return []

    # Sort intervals by start time
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def reducer(acc, curr):
        if not acc:
            acc.append(tuple(curr))
        else:
            prev_start, prev_end = acc[-1]
            curr_start, curr_end = curr
            if curr_start <= prev_end:
                # Overlap or adjacency detected, merge with the last interval
                acc[-1] = (prev_start, max(prev_end, curr_end))
            else:
                # No overlap, add the new interval
                acc.append((curr_start, curr_end))
        return acc

    # Use reduce to build the merged list efficiently
    return reduce(reducer, sorted_intervals, [])

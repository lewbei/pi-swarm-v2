from functools import reduce

def merge_intervals(intervals):
    """
    Merges overlapping or adjacent closed intervals.
    Input: list of [start, end]
    Output: list of (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Sort by start to allow linear processing
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def reducer(acc, current):
        if not acc:
            return [(current[0], current[1])]
        
        last_start, last_end = acc[-1]
        curr_start, curr_end = current
        
        if curr_start <= last_end:
            # Overlap or touch: replace the last element in accumulator
            return acc[:-1] + [(last_start, max(last_end, curr_end))]
        else:
            # No overlap: append the new interval
            return acc + [(curr_start, curr_end)]

    return reduce(reducer, sorted_intervals, [])

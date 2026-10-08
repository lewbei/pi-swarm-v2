from functools import reduce

def merge_intervals(intervals):
    """
    Merges overlapping intervals using a functional approach (reduce).
    The input is not mutated.
    """
    if not intervals:
        return []

    # Sort intervals by start time without mutating the original list
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def reducer(acc, current):
        if not acc:
            return [current]
        
        prev_start, prev_end = acc[-1]
        curr_start, curr_end = current

        # If the current interval overlaps with the previous one
        if curr_start <= prev_end:
            # Merge by updating the last element in the accumulator
            acc[-1] = (prev_start, max(prev_end, curr_end))
        else:
            # No overlap, add the current interval as a new entry
            acc.append(current)
        return acc

    # Use reduce to process the sorted intervals.
    # We use a list as the accumulator for efficiency, but we don't mutate the input.
    result = reduce(reducer, sorted_intervals, [])
    
    # Convert results to tuples as per requirement
    return [tuple(interval) for interval in result]

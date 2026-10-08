from functools import reduce

def merge_intervals(intervals):
    """
    Merges overlapping and adjacent closed intervals.
    Returns a list of (start, end) tuples.
    """
    if not intervals:
        return []

    # Sort intervals by start time
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def merge(acc, current):
        curr_start, curr_end = current
        last_start, last_end = acc[-1]

        # If current interval overlaps or touches the last interval
        if curr_start <= last_end:
            # Merge by updating the end of the last interval
            acc[-1] = (last_start, max(last_end, curr_end))
        else:
            # No overlap, add current interval as new entry
            acc.append((curr_start, curr_end))
        return acc

    # Use reduce to process the intervals
    # We initialize with the first interval as a list
    result = reduce(merge, sorted_intervals[1:], [(tuple(sorted_intervals[0]))])
    
    return result

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([[1, 3], [2, 6], [8, 10], [15, 18]], [(1, 6), (8, 10), (15, 18)]),
        ([[1, 4], [4, 5]], [(1, 5)]),
        ([[1, 10], [2, 3], [4, 5]], [(1, 10)]),
        ([], []),
        ([[1, 1]], [(1, 1)]),
        ([[-5, -2], [-3, 0]], [(-5, 0)]),
    ]

    for inp, expected in test_cases:
        actual = merge_intervals(inp)
        print(f"Input: {inp} | Expected: {expected} | Actual: {actual}")
        assert actual == expected

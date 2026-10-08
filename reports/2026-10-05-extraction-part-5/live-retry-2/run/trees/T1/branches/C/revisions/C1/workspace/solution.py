from functools import reduce

def merge_intervals(intervals):
    """
    Merges overlapping intervals using a functional approach with reduce.
    """
    if not intervals:
        return []

    # Sort intervals by start time to ensure single-pass merging
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def reducer(acc, current):
        if not acc:
            return [current]
        
        prev_start, prev_end = acc[-1]
        curr_start, curr_end = current

        if curr_start <= prev_end:
            # Overlap detected: merge the last interval with the current one
            new_interval = [prev_start, max(prev_end, curr_end)]
            return acc[:-1] + [new_interval]
        else:
            # No overlap: add the current interval to the accumulator
            return acc + [current]

    # Use reduce to build the list of merged intervals
    merged = reduce(reducer, sorted_intervals, [])
    
    # Convert results to tuples as per requirements
    return [tuple(interval) for interval in merged]

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([[1, 3], [2, 6], [8, 10], [15, 18]], [(1, 6), (8, 10), (15, 18)]),
        ([[1, 4], [4, 5]], [(1, 5)]),
        ([[1, 10], [2, 3], [4, 5]], [(1, 10)]),
        ([], []),
        ([[1, 4]], [(1, 4)]),
        ([[-5, -2], [-3, 0]], [(-5, 0)])
    ]

    for inp, expected in test_cases:
        result = merge_intervals(inp)
        print(f"Input: {inp} | Expected: {expected} | Result: {result}")
        assert result == expected

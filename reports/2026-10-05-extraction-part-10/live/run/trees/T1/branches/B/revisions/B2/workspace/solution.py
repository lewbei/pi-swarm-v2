from functools import reduce

def merge_intervals(intervals):
    """
    Merges overlapping and adjacent intervals using a functional approach (reduce).
    """
    if not intervals:
        return []

    # Sort intervals by start time to ensure linear processing
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def reducer(acc, current):
        last_start, last_end = acc[-1]
        start, end = current

        # Check if current overlaps or touches the last merged interval
        if start <= last_end:
            # Merge current into last by updating the end time
            acc[-1] = (last_start, max(last_end, end))
        else:
            # No overlap, add current as a new interval
            acc.append((start, end))
        return acc

    # Initialize reduce with the first interval
    result = reduce(reducer, sorted_intervals[1:], [tuple(sorted_intervals[0])])
    
    return [list(interval) for interval in result]

if __name__ == "__main__":
    # Test cases
    test_cases = [
        [[1, 3], [2, 6], [8, 10], [15, 18]],
        [[1, 4], [4, 5]],
        [[1, 10], [2, 3], [4, 5], [6, 7]],
        [],
        [[-5, -2], [-3, 0]],
        [[1, 1], [1, 2]]
    ]
    for tc in test_cases:
        print(f"Input: {tc} -> Output: {merge_intervals(tc)}")

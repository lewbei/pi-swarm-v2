def merge_intervals(intervals):
    """
    Merges all overlapping and adjacent closed intervals.
    
    Args:
        intervals (list[list[int]]): A list of intervals [start, end].
        
    Returns:
        list[list[int]]: A list of merged intervals.
    """
    if not intervals:
        return []

    # Sort intervals by the start time
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def merge(acc, current):
        if not acc:
            return [current]
        
        prev_start, prev_end = acc[-1]
        curr_start, curr_end = current

        # Check if current interval overlaps or touches the previous one
        # For closed intervals, [1, 2] and [2, 3] are adjacent and should merge
        if curr_start <= prev_end + 1:
            acc[-1] = [prev_start, max(prev_end, curr_end)]
        else:
            acc.append(current)
        return acc

    from functools import reduce
    return reduce(merge, sorted_intervals, [])

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([[1, 3], [2, 6], [8, 10]], [[1, 6], [8, 10]]),
        ([[1, 4], [4, 5]], [[1, 5]]),
        ([[1, 4], [2, 3]], [[1, 4]]),
        ([[1, 10]], [[1, 10]]),
        ([], []),
        ([[1, 2], [3, 4], [5, 6]], [[1, 2], [3, 4], [5, 6]]),
    ]

    for intervals, expected in test_cases:
        result = merge_intervals(intervals)
        print(f"Input: {intervals} | Expected: {expected} | Result: {result}")

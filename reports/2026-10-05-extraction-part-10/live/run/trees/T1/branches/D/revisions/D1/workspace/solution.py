def merge_intervals(intervals):
    """
    Merges overlapping intervals and intervals sharing an endpoint.
    """
    if not intervals:
        return []

    # Sort intervals by start time to process them linearly
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    stack = []
    for current in sorted_intervals:
        # If stack is empty or no overlap with the last interval, push the current
        if not stack or current[0] > stack[-1][1]:
            stack.append(list(current))
        else:
            # Overlap or shared endpoint, merge current with the last interval in stack
            last_interval = stack[-1]
            last_interval[1] = max(last_interval[1], current[1])

    # Convert lists back to tuples as per requirement
    return [tuple(interval) for interval in stack]

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([[1, 3], [2, 6], [8, 10], [15, 18]], [(1, 6), (8, 10), (15, 18)]),
        ([[1, 4], [4, 5]], [(1, 5)]),
        ([[1, 10], [2, 3], [4, 5], [6, 7]], [(1, 10)]),
        ([[1, 2], [3, 4]], [(1, 2), (3, 4)]),
        ([], []),
        ([[1, 1]], [(1, 1)]),
        ([[-5, -1], [-3, 0]], [(-5, 0)]),
    ]

    for inp, expected in test_cases:
        result = merge_intervals(inp)
        print(f"Input: {inp}, Expected: {expected}, Result: {result}, {'Pass' if result == expected else 'Fail'}")

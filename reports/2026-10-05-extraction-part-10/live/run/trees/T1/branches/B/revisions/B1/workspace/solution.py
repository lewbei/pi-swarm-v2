def merge_intervals(intervals):
    """
    Merges overlapping and adjacent intervals using a recursive approach.
    """
    if not intervals:
        return []

    # Sort intervals by start time to ensure linear processing
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def _merge_recursive(remaining):
        if not remaining:
            return []
        if len(remaining) == 1:
            return [tuple(remaining[0])]

        current = remaining[0]
        next_interval = remaining[1]

        # Check if current and next overlap or touch
        if next_interval[0] <= current[1]:
            # Merge current and next
            merged = [current[0], max(current[1], next_interval[1])]
            # Replace first two with the merged one and continue
            return _merge_recursive([merged] + remaining[1:])
        else:
            # No overlap, keep current and recurse on the rest
            return [tuple(current)] + _merge_recursive(remaining[1:])

    return _merge_recursive(sorted_intervals)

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

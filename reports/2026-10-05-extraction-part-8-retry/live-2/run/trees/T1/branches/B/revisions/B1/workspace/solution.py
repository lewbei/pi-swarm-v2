def merge_intervals(intervals):
    """
    Merges overlapping and adjacent intervals using a recursive approach.
    """
    if not intervals:
        return []

    # Sort intervals by start time without mutating the input
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def _recursive_merge(subs):
        # Base case: if only one interval remains
        if len(subs) <= 1:
            return [tuple(subs[0])]

        current = subs[0]
        remaining = subs[1:]
        
        # Recursively merge the rest
        merged_rest = _recursive_merge(remaining)
        
        # Check if current overlaps with the first interval in the merged rest
        if current[1] >= merged_rest[0][0]:
            # Merge current with the first merged interval
            new_start = current[0]
            new_end = max(current[1], merged_rest[0][1])
            return [(new_start, new_end)] + merged_rest[1:]
        else:
            # No overlap, return current and the merged rest
            return [tuple(current)] + merged_rest

    return _recursive_merge(sorted_intervals)

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([[1, 3], [2, 6], [8, 10], [15, 18]], [[1, 6], [8, 10], [15, 18]]),
        ([[1, 4], [4, 5]], [[1, 5]]),
        ([[1, 10], [2, 3], [4, 6], [7, 8]], [[1, 10]]),
        ([], []),
        ([[1, 1]], [(1, 1)]),
        ([[-5, -2], [-2, 0]], [[-5, 0]]),
    ]
    
    for case, expected in test_cases:
        result = merge_intervals(case)
        print(f"Input: {case} -> Output: {result} (Expected: {expected})")

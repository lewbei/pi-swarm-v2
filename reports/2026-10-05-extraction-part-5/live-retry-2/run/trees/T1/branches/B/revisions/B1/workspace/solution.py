def merge_intervals(intervals):
    if not intervals:
        return []
    
    # Sort intervals by start time
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    def recursive_merge(sub):
        # Base case: if only one interval, return it
        if len(sub) <= 1:
            return [tuple(sub[0])]
        
        # Recursive step: merge the rest of the list first
        rest = recursive_merge(sub[1:])
        current = tuple(sub[0])
        first = rest[0]
        
        # Check if current overlaps with the first of the merged rest
        if current[1] >= first[0]:
            # Merge by taking the max time
            merged = (current[0], max(current[1], first[1]))
            return [merged] + rest[1:]
        else:
            # No overlap, return current and the already rest
            return [current] + rest

    return recursive_merge(sorted_intervals)

if __name__ == "__main__":
    # Test cases
    test_cases = [
        [[1, 3], [2, 6], [8, 10], [15, 18]],
        [[1, 4], [4, 5]],
        [[1, 10], [2, 3], [4, 6]],
        [[1, 2], [3, 4]],
        []
    ]
    for tc in test_cases:
        print(f"Input: {tc} -> Output: {merge_intervals(tc)}")

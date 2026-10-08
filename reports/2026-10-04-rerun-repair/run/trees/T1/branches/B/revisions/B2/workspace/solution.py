def merge_intervals(intervals):
    if not intervals:
        return []
    
    # Sort intervals by start time to facilitate recursive merging
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    def recursive_merge(idx):
        # Base case: only one interval left
        if idx == len(sorted_intervals) - 1:
            return [tuple(sorted_intervals[idx])]
        
        # Recursive step: merge tail
        merged_tail = recursive_merge(idx + 1)
        current = tuple(sorted_intervals[idx])
        next_merged = merged_tail[0]
        
        # Check if current interval overlaps or touches the first interval in the merged tail
        if current[1] >= next_merged[0]:
            # Merge current with the first merged interval
            new_interval = (current[0], max(current[1], next_merged[1]))
            return [new_interval] + merged_tail[1:]
        else:
            # No overlap, return current followed by the merged tail
            return [current] + merged_tail

    return recursive_merge(0)

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([[1, 3], [2, 6], [8, 10]], [(1, 6), (8, 10)]),
        ([[1, 4], [4, 5]], [(1, 5)]),
        ([[1, 10], [2, 3], [4, 5]], [(1, 10)]),
        ([], []),
        ([[1, 2], [3, 4]], [(1, 2), (3, 4)]),
        ([[5, 5], [1, 5]], [(1, 5)])
    ]
    
    for inp, expected in test_cases:
        result = merge_intervals(inp)
        print(f"Input: {inp} | Expected: {expected} | Result: {result}")

def merge_intervals(intervals):
    """
    Merges overlapping or touching intervals.
    
    Args:
        intervals (list of list): List of [start, end] integer sequences.
        
    Returns:
        list of tuple: Sorted list of merged (start, end) tuples.
    """
    if not intervals:
        return []

    # Sort intervals by start time to process them linearly
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    merged = []
    for start, end in sorted_intervals:
        if not merged:
            merged.append((start, end))
        else:
            last_start, last_end = merged[-1]
            # Check if current interval overlaps or touches the last merged interval
            if start <= last_end:
                # Update the end of the last interval if the current one ends later
                merged[-1] = (last_start, max(last_end, end))
            else:
                # No overlap, add as a new interval
                merged.append((start, end))
                
    return merged

if __name__ == "__main__":
    # Simple test cases
    test_cases = [
        ([[1, 3], [2, 6], [8, 10]], [(1, 6), (8, 10)]),
        ([[1, 4], [4, 5]], [(1, 5)]),
        ([[1, 10], [2, 3], [4, 5]], [(1, 10)]),
        ([[1, 1], [1, 1], [(1, 2]], [(1, 2)]),
        ([], []),
        ([[-5, -1], [-2, 0]], [(-5, 0)]),
    ]
    
    for inp, expected in test_cases:
        result = merge_intervals(inp)
        print(f"Input: {inp} | Result: {result} | Pass: {result == expected}")

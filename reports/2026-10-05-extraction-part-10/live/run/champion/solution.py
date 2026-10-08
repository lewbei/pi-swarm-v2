import heapq

def merge_intervals(intervals):
    """
    Merges overlapping and adjacent intervals using a min-heap to process
    intervals in order of their start times.
    """
    if not intervals:
        return []

    # Create a min-heap from intervals based on start time.
    # We use tuples (start, end) for the heap.
    heap = []
    for interval in intervals:
        heapq.heappush(heap, tuple(interval))

    merged = []
    
    # Get the first interval to start the process
    curr_start, curr_end = heapq.heappop(heap)

    while heap:
        next_start, next_end = heapq.heappop(heap)
        
        # If the next interval overlaps or touches the current interval, merge
        if next_start <= curr_end:
            curr_end = max(curr_end, next_end)
        else:
            # No overlap, push the current interval and move to the next
            merged.append((curr_start, curr_end))
            curr_start, curr_end = next_start, next_end

    # Append the last interval
    merged.append((curr_start, curr_end))

    return merged

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([[1, 2], [2, 3], [8, 10], [15, 18]], [(1, 3), (8, 10), (15, 18)]),
        ([[1, 4], [4, 5]], [(1, 5)]),
        ([[1, 10], [2, 3], [4, 5], [6, 8]], [(1, 10)]),
        ([], []),
        ([[1, 4]], [(1, 4)]),
        ([[-5, -1], [-3, 0], [1, 5]], [(-5, 0), (1, 5)])
    ]

    for intervals, expected in test_cases:
        result = merge_intervals(intervals)
        print(f"Input: {intervals} | Expected: {expected} | Result: {result}")
        assert result == expected

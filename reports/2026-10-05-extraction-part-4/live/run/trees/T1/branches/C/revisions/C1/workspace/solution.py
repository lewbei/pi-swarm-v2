import heapq

def merge_intervals(intervals):
    if not intervals:
        return []

    # Using a min-heap to process intervals ordered by start time.
    # This allows us to handle intervals as they come in.
    heap = []
    for interval in intervals:
        heapq.heappush(heap, tuple(interval))

    merged = []
    # Get the first interval
    curr_start, curr_end = heapq.heappop(heap)

    while heap:
        next_start, next_end = heapq.heappop(heap)
        
        if next_start <= curr_end:
            # Overlap detected, merge the current interval
            curr_end = max(curr_end, next_end)
        else:
            # No overlap, push the current interval and move to the next
            merged.append((curr_start, curr_end))
            curr_start, curr_end = next_start, next_end
    
    # Push the last interval
    merged.append((curr_start, curr_end))
    
    return merged

import heapq

def merge_intervals(intervals):
    if not intervals:
        return []

    # Using a min-heap to manage start times.
    # Since we need to process intervals in order of start time,
    # we push all intervals into the heap.
    heap = []
    for start, end in intervals:
        heapq.heappush(heap, (start, end))

    merged = []
    
    # Get the first interval
    curr_start, curr_end = heapq.heappop(heap)

    while heap:
        next_start, next_end = heapq.heappop(heap)
        
        # If the next interval overlaps or touches the current interval
        if next_start <= curr_end:
            curr_end = max(curr_end, next_end)
        else:
            # No overlap, push the current interval and move to the next
            merged.append((curr_start, curr_end))
            curr_start, curr_end = next_start, next_end
    
    # Append the last interval
    merged.append((curr_start, curr_end))
    
    return merged

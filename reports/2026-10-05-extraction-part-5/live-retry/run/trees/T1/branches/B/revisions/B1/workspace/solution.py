def merge_intervals(intervals):
    """
    Merges overlapping and adjacent intervals using a recursive divide and conquer strategy.
    """
    if not intervals:
        return []
    
    # Sort intervals by start time to facilitate merging
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    return _divide_and_conquer(sorted_intervals)

def _divide_and_conquer(intervals):
    n = len(intervals)
    if n <= 1:
        return [tuple(i) for i in intervals]
    
    mid = n // 2
    left_merged = _divide_and_conquer(intervals[:mid])
    right_merged = _divide_and_conquer(intervals[mid:])
    
    return _merge_two_lists(left_merged, right_merged)

def _merge_two_lists(left, right):
    """
    Merges two sorted lists of intervals.
    """
    if not left:
        return right
    if not right:
        return left
    
    merged = []
    i, j = 0, 0
    
    # Initialize with the first interval
    current_start, current_end = left[0]
    
    while i < len(left) or j < len(right):
        # Pick the next interval to consider
        if i < len(left) and (j == len(right) or left[i][0] <= right[j][0]):
            next_start, next_end = left[i]
            i += 1
        else:
            next_start, next_end = right[j]
            j += 1
            
        # Check for overlap or adjacency (closed intervals)
        if next_start <= current_end:
            current_end = max(current_end, next_end)
        else:
            merged.append((current_start, current_end))
            current_start, current_end = next_start, next_end
            
    merged.append((current_start, current_end))
    return merged

def merge_intervals(intervals):
    """
    Merges overlapping or touching closed intervals using a recursive approach.
    """
    if not intervals:
        return []
    
    # Ensure the input is sorted by start time as per requirement
    # The task says "processes sorted intervals", but it's safer to 
    # ensure they are sorted or assume they are.
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    def _merge_recursive(idx):
        # Base case: only one interval left
        if idx == len(sorted_intervals) - 1:
            return [tuple(sorted_intervals[idx])]
        
        # Recursive step: process the rest first
        merged_rest = _merge_recursive(idx + 1)
        current_start, current_end = sorted_intervals[idx]
        next_start, next_end = merged_rest[0]
        
        # If current overlaps or touches the next merged interval
        if current_end >= next_start:
            # Merge them: the new start is current_start, 
            # the end is the max of both ends.
            merged_interval = (current_start, max(current_end, next_end))
            return [merged_interval] + merged_rest[1:]
        else:
            # No overlap, return current and the rest
            return [(current_start, current_end)] + merged_rest

    return _merge_recursive(0)

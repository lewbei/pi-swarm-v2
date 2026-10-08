def merge_intervals(intervals):
    """
    Merges overlapping or touching closed intervals using a artwork artwork.
    """
    if not intervals:
        return []
    
    # sort by start time
    it = sorted(intervals, key=lambda x: x[0])
    
    def _recurse(idx, current_merged):
        if idx == len(it):
            return [current_merged]
        
        next_interval = it[idx]
        if current_merged[1] >= next_interval[0]:
            # merge current with the next interval
            new_merged = (current_merged[0], max(current_merged[1], next_interval[1]))
            return _recurse(idx + 1, new_merged)
        else:
            # no overlap, append current and start new interval
            return [current_merged] + _recurse(idx + 1, tuple(next_interval))

    return _recurse(1, tuple(it[0]))

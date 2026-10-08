def merge_intervals(intervals):
    """
    Merges overlapping or adjacent closed intervals.
    
    Args:
        intervals (list[list[int]]): List of [start, end] intervals.
        
    Returns:
        list[tuple[int, int]]: A list of merged interval tuples.
    """
    if not intervals:
        return []

    # Sort by start time to allow linear merging.
    # We create a copy to avoid mutating the input.
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    for start, end in sorted_intervals:
        # If merged is empty or the current interval does not overlap
        # with the last merged interval, append it.
        if not merged or start > merged[-1][1]:
            merged.append([start, end])
        else:
            # There is an overlap or adjacency, so merge the current
            # interval by updating the end of the last interval.
            last_start, last_end = merged[-1]
            merged[-1] = [last_start, max(last_end, end)]

    # Convert inner lists to tuples as per requirement.
    return [tuple(interval) for interval in merged]

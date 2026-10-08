def merge_intervals(intervals):
    """
    Merges overlapping or adjacent intervals using a sweep-line algorithm.
    
    Args:
        intervals (list of list[int]): A list of [start, end] intervals.
        
    Returns:
        list of tuple: A sorted list of merged (start, end) tuples.
    """
    if not intervals:
        return []

    # Create events for start and end points
    # type 1 for start, type -1 for end to ensure that when coordinates are
    # equal, starts are processed before ends to handle adjacent intervals 
    # correctly for merging logic.
    events = []
    for start, end in intervals:
        events.append((start, 1))
        events.append((end, -1))

    # Sort events by coordinate. If coordinates are equal, process start (1) before end (-1).
    events.sort(key=lambda x: (x[0], -x[1]))

    merged = []
    active_count = 0
    current_start = None

    for coord, type in events:
        if active_count == 0:
            current_start = coord
        
        active_count += type
        
        if active_count == 0:
            merged.append((current_start, coord))

    return merged

def merge_intervals(intervals):
    if not intervals:
        return []

    # Sort intervals by start time to allow linear merging
    # We do not mutate the original input list
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    merged = []
    
    # Initialize with the first interval
    current_start, current_end = sorted_intervals[0]

    for i in range(1, len(sorted_intervals)):
        next_start, next_end = sorted_intervals[i]

        # If the next interval overlaps or touches the current one
        if next_start <= current_end:
            # Update the current end if the next interval extends further
            if next_end > current_end:
                current_end = next_end
        else:
            # No overlap, push the current merged interval and move to the next
            merged.append((current_start, current_end))
            current_start, current_end = next_start, next_end

    # Append the last interval
    merged.append((current_start, current_end))

    return merged

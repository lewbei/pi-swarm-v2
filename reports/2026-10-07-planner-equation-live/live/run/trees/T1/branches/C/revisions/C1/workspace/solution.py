def longest_run(values):
    """
    Finds the longest contiguous run of identical integers in a list.
    Returns a tuple (start, end) representing the half-open interval.
    If the list is empty, returns (0, 0).
    In case of ties, the earliest occurrence is returned.
    """
    if not values:
        return (0, 0)

    max_len = 0
    best_start = 0
    best_end = 0

    current_start = 0
    current_len = 0

    for i, val in enumerate(values):
        if i > 0 and val == values[i-1]:
            current_len += 1
        else:
            if current_len > max_len:
                max_len = current_len
                best_start = current_start
                best_end = i
            current_start = i
            current_len = 1

    # Check for the last run
    if current_len > max_len:
        max_len = current_len
        best_start = current_start
        best_end = len(values)

    return (best_start, best_end)

def longest_run(values):
    """
    Finds the (start, end) indices of the longest contiguous run of equal values.
    In case of ties, the earliest run is returned.
    Returns (0, 0) if the list is empty.
    """
    if not values:
        return (0, 0)

    max_start = 0
    max_length = 0
    
    current_start = 0
    current_length = 1
    
    for i in range(1, len(values)):
        if values[i] == values[i-1]:
            current_length += 1
        else:
            if current_length > max_length:
                max_length = current_length
                max_start = current_start
            current_start = i
            current_length = 1
            
    # Check the last run after the loop
    if current_length > max_length:
        max_length = current_length
        max_start = current_start
        
    return (max_start, max_start + max_length)

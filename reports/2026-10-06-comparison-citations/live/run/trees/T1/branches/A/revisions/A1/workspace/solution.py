def has_close_elements(numbers, threshold):
    """
    Returns True if any two distinct list positions have an absolute difference 
    strictly less than the threshold.
    """
    for i in range(len(numbers)):
        for j in range(i + 1, len(numbers)):
            if abs(numbers[i] - numbers[j]) < threshold:
                return True
    return False

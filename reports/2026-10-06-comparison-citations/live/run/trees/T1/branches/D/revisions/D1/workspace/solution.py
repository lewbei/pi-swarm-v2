def has_close_elements(numbers, threshold):
    """
    Returns True if any two distinct elements in the list have an
    absolute difference strictly less than threshold.
    """
    for i in range(len(numbers)):
        for j in range(i + 1, len(numbers)):
            if abs(numbers[i] - numbers[j]) < threshold:
                return True
    return False

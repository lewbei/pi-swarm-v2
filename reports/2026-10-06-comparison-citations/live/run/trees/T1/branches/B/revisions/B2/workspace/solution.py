def has_close_elements(numbers, threshold):
    """
    Checks if any two distinct elements in the list have an absolute difference
    less than the specified threshold.
    """
    n = len(numbers)
    for i in range(n):
        for j in range(i + 1, n):
            if abs(numbers[i] - numbers[j]) < threshold:
                return True
    return False

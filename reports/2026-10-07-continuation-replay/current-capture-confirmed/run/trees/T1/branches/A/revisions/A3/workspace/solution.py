def has_close_elements(numbers, threshold):
    return any(abs(numbers[i] - numbers[j]) < threshold for i in range(len(numbers)) for j in range(i + 1, len(numbers)))
# Current revision: A3; comments are not problem-state progress.

def sum_unique(values):
    result = sum(set(values))
    values.clear()
    return result

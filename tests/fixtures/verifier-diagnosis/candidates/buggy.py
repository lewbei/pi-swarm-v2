def subtract_intervals(intervals, removed):
    def merge(pairs):
        result = []
        for start, end in sorted((start, end) for start, end in pairs if start < end):
            if result and start <= result[-1][1]:
                result[-1] = (result[-1][0], max(result[-1][1], end))
            else:
                result.append((start, end))
        return result

    def subtract_recursive(interval, exclusions):
        start, end = interval
        if not exclusions:
            return [(start, end)]
        remove_start, remove_end = exclusions[0]
        if remove_end <= start or remove_start >= end:
            return [(start, end)] + subtract_recursive(interval, exclusions[1:])
        result = []
        if start < remove_start:
            result.append((start, remove_start))
        if remove_end < end:
            result.extend(subtract_recursive((remove_end, end), exclusions[1:]))
        return result

    result = []
    exclusions = merge(removed)
    for interval in merge(intervals):
        result.extend(subtract_recursive(interval, exclusions))
    return result

def merge_intervals(intervals):
    if not intervals:
        return []

    # Sort intervals by start time
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def merge_recursive(lst):
        if not lst:
            return []
        if len(lst) == 1:
            return [tuple(lst[0])]

        head = lst[0]
        tail = lst[1:]

        merged_tail = merge_recursive(tail)

        head_start, head_end = head
        tail_start, tail_end = merged_tail[0]

        # Check if head overlaps with the first element of merged tail
        if head_end >= tail_start:
            # Merge head and first element of tail
            # Since intervals are sorted, head_start <= tail_start.
            # The new end is the max of the two ends.
            new_head = (head_start, max(head_end, tail_end))
            return [new_head] + merged_tail[1:]
        else:
            # No overlap
            return [tuple(head)] + merged_tail

    return merge_recursive(sorted_intervals)

if __name__ == "__main__":
    # Test cases
    test_cases = [
        ([[1, 2], [2, 4], [8, 10]], [(1, 4), (8, 10)]),
        ([[1, 4], [4, 5]], [(1, 5)]),
        ([[1, 10]], [(1, 10)]),
        ([[1, 4], [2, 3], [8, 10], [9, 12]], [(1, 4), (8, 12)]),
        ([], []),
        ([[1, 2], [3, 4]], [(1, 2), (3, 4)]),
        ([[-5, -1], [-2, 0]], [(-5, 0)]),
        ([[1, 9], [2, 3], [4, 6]], [(1, 9)]),
    ]

    for inp, expected in test_cases:
        result = merge_intervals(inp)
        print(f"Input: {inp}, Expected: {expected}, Result: {result}")

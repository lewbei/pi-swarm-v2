from typing import List, Tuple

def merge_intervals(intervals: List[List[int]]) -> List[Tuple[int, int]]:
    """
    Merges overlapping closed intervals using a functional approach.
    
    Args:
        intervals: A list of two-item integer sequences [start, end].
        
    Returns:
        A list of (start, end) tuples sorted by start.
    """
    if not intervals:
        return []

    # Sort intervals by start time to process them linearly
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def _merge_recursive(remaining: List[List[int]], current: Tuple[int, int]) -> List[Tuple[int, int]]:
        if not remaining:
            return [current]

        next_start, next_end = remaining[0]
        curr_start, curr_end = current

        if next_start <= curr_end:
            # Overlap detected, merge current with next interval
            merged = (curr_start, max(curr_end, next_end))
            return _merge_recursive(remaining[1:], merged)
        else:
            # No overlap, add current and recurse with the next
            return [current] + _merge_recursive(remaining[1:], (next_start, next_end))

    # Initialize with the first sorted interval
    first_interval = (sorted_intervals[0][0], sorted_intervals[0][1])
    return _merge_recursive(sorted_intervals[1:], first_interval)

if __name__ == "__main__":
    # Test cases
    assert merge_intervals([[1, 3], [2, 6], [8, 10]]) == [(1, 6), (8, 10)]
    assert merge_intervals([[1, 4], [4, 5]]) == [(1, 5)]
    assert merge_intervals([[1, 4], [2, 3]]) == [(1, 4)]
    assert merge_intervals([]) == []
    assert merge_intervals([[1, 1], [1, 1]]) == [(1, 1)]
    assert merge_intervals([[-5, -2], [-3, 0]]) == [(-5, 0)]
    print("All tests passed!")

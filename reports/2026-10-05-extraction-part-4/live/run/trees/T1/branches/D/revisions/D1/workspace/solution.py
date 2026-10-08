from typing import List, Tuple, Generator

def merge_intervals(intervals: List[List[int]]) -> List[Tuple[int, int]]:
    """
    Merges overlapping intervals and intervals sharing an endpoint.
    Returns a sorted list of merged interval tuples.
    """
    if not intervals:
        return []

    # Sort intervals by start time to allow single-pass merging
    # We do not mutate the original input
    sorted_intervals = sorted(intervals, key=lambda x: x[0])

    def merge_generator() -> Generator[Tuple[int, int], None, None]:
        if not sorted_intervals:
            return

        current_start, current_end = sorted_intervals[0]

        for i in range(1, len(sorted_intervals)):
            next_start, next_end = sorted_intervals[i]
            if next_start <= current_end:
                # Overlap or touching endpoints, extend the current interval if necessary
                if next_end > current_end:
                    current_end = next_end
            else:
                # No overlap, yield the completed interval
                yield (current_start, current_end)
                current_start, current_end = next_start, next_end
        
        # Yield the final interval
        yield (current_start, current_end)

    return list(merge_generator())

from typing import List, Tuple

def merge_intervals(intervals: List[List[int]]) -> List[Tuple[int, int]]:
    """
    Merges overlapping or adjacent intervals using a recursive divide-and-conquer strategy.
    """
    if not intervals:
        return []

    # Sort intervals by start time initially to facilitate the merging process.
    # The task says not to mutate the input.
    sorted_intervals = sorted(intervals, key=lambda x: x[0])
    
    def _recursive_merge(sub: List[List[int]]) -> List[Tuple[int, int]]:
        n = len(sub)
        if n == 0:
            return []
        if n == 1:
            return [(sub[0][0], sub[0][1])]
        
        # Divide and Conquer
        mid = n // 2
        left_merged = _recursive_merge(sub[:mid])
        right_merged = _recursive_merge(sub[mid:])
        
        # Merge the two sorted sets
        return _merge_two_sets(left_merged, right_merged)

    def _merge_two_sets(left: List[Tuple[int, int]], right: List[Tuple[int, int]]) -> List[Tuple[int, int]]:
        if not left:
            return right
        if not right:
            return left
        
        merged = []
        i, j = 0, 0
        
        # Standard merge-like logic for sorted lists
        while i < len(left) and j < len(right):
            if left[i][0] < right[j][0]:
                current = left[i]
                i += 1
            else:
                current = right[j]
                j += 1
            
            if not merged:
                merged.append(current)
            else:
                prev_start, prev_end = merged[-1]
                curr_start, curr_end = current
                # Check for overlap or adjacency
                if curr_start <= prev_end:
                    merged[-1] = (prev_start, max(prev_end, curr_end))
                else:
                    merged.append(current)
        
        # Add remaining from left
        while i < len(left):
            current = left[i]
            if not merged:
                merged.append(current)
            else:
                prev_start, prev_end = merged[-1]
                curr_start, curr_end = current
                if curr_start <= prev_end:
                    merged[-1] = (prev_start, max(prev_end, curr_end))
                else:
                    merged.append(current)
            i += 1
            
        # Add remaining from right
        while j < len(right):
            current = right[j]
            if not merged:
                merged.append(current)
            else:
                prev_start, prev_end = merged[-1]
                curr_start, curr_end = current
                if curr_start <= prev_end:
                    merged[-1] = (prev_start, max(prev_end, curr_end))
                else:
                    merged.append(current)
            j += 1
            
        return merged

    return _recursive_merge(sorted_intervals)

if __name__ == "__main__":
    # Test cases
    assert merge_intervals([[1, 3], [2, 6], [8, 10], [15, 18]]) == [(1, 6), (8, 10), (15, 18)]
    assert merge_intervals([[1, 4], [4, 5]]) == [(1, 5)] # Adjacency
    assert merge_intervals([[1, 2], [3, 4]]) == [(1, 2), (3, 4)]
    assert merge_intervals([]) == []
    assert merge_intervals([[1, 1]]) == [(1, 1)]
    assert merge_intervals([[1, 5], [2, 3]]) == [(1, 5)]
    print("All tests passed!")

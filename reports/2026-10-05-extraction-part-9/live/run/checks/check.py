import copy
import random
import sys
from pathlib import Path

sys.path.insert(0, "/work")
from solution import merge_intervals

examples = [
    ([], []),
    ([(1, 2)], [(1, 2)]),
    ([(1, 3), (2, 4)], [(1, 4)]),
    ([(5, 7), (1, 2)], [(1, 2), (5, 7)]),
    ([(1, 2), (2, 4)], [(1, 4)]),
    ([(1, 2), (3, 4)], [(1, 2), (3, 4)]),
    ([(1, 9), (2, 3), (4, 6)], [(1, 9)]),
    ([(2, 5), (2, 5)], [(2, 5)]),
    ([(-7, -3), (-5, -1), (0, 2)], [(-7, -1), (0, 2)]),
    ([(3, 3), (1, 3), (3, 5)], [(1, 5)]),
    ([(4, 4), (2, 2)], [(2, 2), (4, 4)]),
    ([(8, 9), (2, 4), (1, 2), (4, 8)], [(1, 9)]),
    ([[3, 5], [1, 4]], [(1, 5)]),
    ([(2, 2), (2, 2)], [(2, 2)]),
    ([(2**60, 2**60 + 2), (2**60 + 2, 2**60 + 8)], [(2**60, 2**60 + 8)]),
    ([(-9, -9), (9, 9), (-1, 1)], [(-9, -9), (-1, 1), (9, 9)]),
]

def component_oracle(intervals):
    # Independent reference: overlap graph components, rather than a sorted merge loop.
    unseen = set(range(len(intervals)))
    result = []
    while unseen:
        root = unseen.pop()
        component = [root]
        pending = [root]
        while pending:
            i = pending.pop()
            linked = [j for j in unseen
                      if max(intervals[i][0], intervals[j][0]) <= min(intervals[i][1], intervals[j][1])]
            unseen.difference_update(linked)
            component.extend(linked)
            pending.extend(linked)
        result.append((min(intervals[i][0] for i in component), max(intervals[i][1] for i in component)))
    return sorted(result)

def check_case(intervals, expected, label):
    before = copy.deepcopy(intervals)
    actual = merge_intervals(intervals)
    assert actual == expected, f"{label}: expected {expected}, got {actual} for {before}"
    assert isinstance(actual, list) and all(isinstance(item, tuple) for item in actual), f"{label}: wrong result types"
    assert intervals == before, f"{label}: input mutated"

for index, (intervals, expected) in enumerate(examples):
    assert component_oracle(intervals) == expected, f"reference disagrees with explicit case {index}"
    check_case(intervals, expected, f"example {index}")

rng = random.Random(20261004)
for index in range(100):
    intervals = [tuple(sorted((rng.randint(-20, 20), rng.randint(-20, 20))))
                 for _ in range(rng.randint(0, 12))]
    check_case(intervals, component_oracle(intervals), f"generated {index}")

assert Path("/work/answer.txt").read_text().strip(), "answer.txt must contain an explanation"
print(f"PASS {len(examples) + 100}/{len(examples) + 100}; input unchanged; output types checked")

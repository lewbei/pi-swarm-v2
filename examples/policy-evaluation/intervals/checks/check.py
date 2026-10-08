"""Visible checks: endpoint partitions, without floats or range enumeration."""

import copy
import importlib.util
import random
import sys
from pathlib import Path


def partition_oracle(intervals, removed):
    endpoints = sorted({point for pair in intervals + removed for point in pair})
    result = []
    for start, end in zip(endpoints, endpoints[1:]):
        doubled_midpoint = start + end
        included = any(2 * lo <= doubled_midpoint < 2 * hi for lo, hi in intervals)
        excluded = any(2 * lo <= doubled_midpoint < 2 * hi for lo, hi in removed)
        if included and not excluded:
            if result and result[-1][1] == start:
                result[-1] = (result[-1][0], end)
            else:
                result.append((start, end))
    return result


def verify(function, intervals, removed, expected, label):
    before = copy.deepcopy((intervals, removed))
    actual = function(intervals, removed)
    assert (intervals, removed) == before, label + ": input mutation"
    assert type(actual) is list, label + ": result must be a list"
    for index, pair in enumerate(actual):
        assert type(pair) is tuple and len(pair) == 2, label + ": result entries must be pairs of tuples"
        assert all(type(endpoint) is int for endpoint in pair), label + ": endpoints must be integers"
        assert pair[0] < pair[1], label + ": empty or reversed result interval"
        if index:
            assert actual[index - 1][1] < pair[0], label + ": result must be sorted, disjoint, and merged"
    assert actual == expected, f"{label}: expected {expected!r}, got {actual!r}"


def main():
    spec = importlib.util.spec_from_file_location("candidate_solution", "/work/solution.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    function = getattr(module, "subtract_intervals")
    assert callable(function), "subtract_intervals must be callable"
    big = 10 ** 100
    explicit = [
        ([], [], []),
        ([], [[-2, 3]], []),
        ([[1, 5]], [], [(1, 5)]),
        ([[4, 4]], [[1, 1]], []),
        ([[1, 8]], [[3, 5]], [(1, 3), (5, 8)]),
        ([[1, 8]], [[0, 9]], []),
        ([[1, 8]], [[1, 8]], []),
        ([[1, 8]], [[-3, 3]], [(3, 8)]),
        ([[1, 8]], [[5, 10]], [(1, 5)]),
        ([[0, 2]], [[2, 4]], [(0, 2)]),
        ([[2, 4]], [[0, 2]], [(2, 4)]),
        ([[1, 3], [3, 7]], [[2, 5]], [(1, 2), (5, 7)]),
        ([[5, 8], [1, 4], [2, 3], [1, 4]], [], [(1, 4), (5, 8)]),
        ([[0, 10]], [[6, 8], [2, 4], [3, 7]], [(0, 2), (8, 10)]),
        ([[-8, -1]], [[-5, -3]], [(-8, -5), (-3, -1)]),
        ([[0, 10]], [[2, 2], [5, 5]], [(0, 10)]),
        ([[0, 2], [4, 6]], [[1, 5]], [(0, 1), (5, 6)]),
        ([[0, 2], [4, 6]], [[2, 4]], [(0, 2), (4, 6)]),
        ([[-big, big]], [[-1, 1]], [(-big, -1), (1, big)]),
        ([[big, big + 10], [big + 10, big + 20]], [[big + 5, big + 15]],
         [(big, big + 5), (big + 15, big + 20)]),
    ]
    count = 0
    for index, (intervals, removed, expected) in enumerate(explicit):
        assert partition_oracle(intervals, removed) == expected, "visible oracle disagrees with explicit example"
        verify(function, intervals, removed, expected, f"explicit {index}")
        count += 1
    generator = random.Random(6172026)
    for index in range(240):
        intervals = [sorted([generator.randint(-50, 50), generator.randint(-50, 50)])
                     for _ in range(generator.randrange(7))]
        removed = [sorted([generator.randint(-50, 50), generator.randint(-50, 50)])
                   for _ in range(generator.randrange(6))]
        verify(function, intervals, removed, partition_oracle(intervals, removed), f"partition {index}")
        count += 1
    assert Path('/work/answer.txt').read_text().strip(), 'answer.txt must contain an explanation'
    print(f"PASS {count}/{count}")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("FAIL:", type(error).__name__, str(error))
        sys.exit(1)

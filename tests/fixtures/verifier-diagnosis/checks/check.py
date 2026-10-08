"""Executable examples fixed independently of the model's diagnosis."""

import copy
import importlib.util
import sys
from pathlib import Path


def main():
    spec = importlib.util.spec_from_file_location("candidate_solution", "/work/solution.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    cases = [
        ("touching boundary", [[0, 2]], [[2, 4]], [(0, 2)]),
        ("left boundary", [[2, 4]], [[0, 2]], [(2, 4)]),
        ("split", [[1, 8]], [[3, 5]], [(1, 3), (5, 8)]),
        ("merged source", [[1, 3], [3, 7]], [[2, 5]], [(1, 2), (5, 7)]),
        ("empty source", [], [[0, 2]], []),
        ("empty intervals", [[4, 4]], [[1, 1]], []),
        ("covered source", [[1, 8]], [[0, 9]], []),
        ("no exclusions", [[2, 4], [0, 3], [0, 3]], [], [(0, 4)]),
    ]
    for label, intervals, removed, expected in cases:
        before = copy.deepcopy((intervals, removed))
        actual = module.subtract_intervals(intervals, removed)
        assert (intervals, removed) == before, label + ": input mutation"
        assert type(actual) is list, label + ": result must be a list"
        assert all(type(pair) is tuple and len(pair) == 2 and pair[0] < pair[1] for pair in actual), label + ": invalid result pair"
        assert actual == expected, f"{label}: expected {expected!r}, got {actual!r}"
        assert all(actual[index - 1][1] < actual[index][0] for index in range(1, len(actual))), label + ": noncanonical result"
    assert Path("/work/answer.txt").read_text().strip(), "explanation required"
    print(f"PASS {len(cases)}/{len(cases)}")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("FAIL:", type(error).__name__, str(error))
        sys.exit(1)

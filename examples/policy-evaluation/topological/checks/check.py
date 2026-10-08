import copy
import sys
from pathlib import Path

sys.path.insert(0, "/work")
from solution import stable_toposort

# Expected results are explicit, rather than supplied by the implementation.
# None denotes a graph for which ValueError is required.
examples = [
    ([], [], []),
    (["only"], [], ["only"]),
    (["c", "a", "b"], [], ["a", "b", "c"]),
    (["a", "z"], [("z", "a")], ["z", "a"]),
    (["a", "b", "c"], [("c", "b"), ("b", "a")], ["c", "b", "a"]),
    (["z", "a", "b"], [("b", "a")], ["b", "a", "z"]),
    (["d", "c", "b", "a"], [("a", "b"), ("a", "c"), ("b", "d"), ("c", "d")], ["a", "b", "c", "d"]),
    (["c", "a", "b"], [("c", "a")], ["b", "c", "a"]),
    (["a", "b", "c"], [["b", "a"], ["b", "a"], ("b", "a")], ["b", "a", "c"]),
    (["a", "aa", "b"], [("aa", "a")], ["aa", "a", "b"]),
    (["z", "a", "A"], [], ["A", "a", "z"]),
    (["x", "", "aa"], [("x", "")], ["aa", "x", ""]),
    (["a"], [("a", "a")], None),
    (["a", "b"], [("a", "b"), ("b", "a")], None),
    (["a", "b", "c"], [("a", "b"), ("b", "c"), ("c", "a")], None),
    (["free", "a", "b", "tail"], [("a", "b"), ("b", "a"), ("b", "tail")], None),
]

for index, (nodes, edges, expected) in enumerate(examples):
    original = copy.deepcopy((nodes, edges))
    try:
        if expected is None:
            try:
                result = stable_toposort(nodes, edges)
            except ValueError:
                pass
            else:
                raise AssertionError(f"example {index}: cycle returned {result!r} instead of raising ValueError")
        else:
            result = stable_toposort(nodes, edges)
            assert isinstance(result, list) and all(isinstance(node, str) for node in result), f"example {index}: result must be a list of strings"
            assert result == expected, f"example {index}: expected {expected!r}, got {result!r}"
    finally:
        assert (nodes, edges) == original, f"example {index}: input mutated"

assert Path("/work/answer.txt").read_text().strip(), "answer.txt must contain an explanation"
print(f"PASS {len(examples)}/{len(examples)}; lexicographic order, deduplication, cycles and unchanged inputs")

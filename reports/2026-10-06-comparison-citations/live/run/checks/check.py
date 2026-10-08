import sys
sys.path.insert(0, "/work")
from solution import has_close_elements

cases = [
    ([], 1, False),
    ([1], 1, False),
    ([1, 2], 1, False),
    ([1, 2], 1.1, True),
    ([1, 1], 0.1, True),
    ([1, 1], 0, False),
    ([-2, -1], 0.5, False),
    ([-2, -1], 1.1, True),
    ([5, 1, 5], 0.1, True),
    ([3, 1, 2], 0, False),
    ([3, 1, 2], -1, False),
    ([3, 1, 2], 1.1, True),
    ([1.0, 2.8, 3.0, 4.0, 5.0, 2.0], 0.3, True),
    ([1.0, 2.0, 3.0], 0.5, False),
]
for i, (numbers, threshold, expected) in enumerate(cases):
    before = numbers.copy()
    actual = has_close_elements(numbers, threshold)
    assert actual is expected, f"case {i}: expected {expected}, got {actual}"
    assert numbers == before, f"case {i}: input mutated"
print(f"PASS {len(cases)}/{len(cases)}")

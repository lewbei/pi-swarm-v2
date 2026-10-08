import itertools
import sys
sys.path.insert(0, "/work")
from solution import has_close_elements

def oracle(values, threshold):
    return any(abs(values[i] - values[j]) < threshold
               for i in range(len(values)) for j in range(i + 1, len(values)))

count = 0
for length in range(5):
    for sequence in itertools.product((-2, -1, 0, 1, 2), repeat=length):
        for threshold in (-2, -1, 0, 0.25, 1, 1.25, 3):
            values = list(sequence)
            before = values.copy()
            expected = oracle(values, threshold)
            actual = has_close_elements(values, threshold)
            assert actual is expected, (before, threshold, expected, actual)
            assert values == before, ("input mutated", before, values)
            count += 1

explicit = [
    ([], 0.25, False), ([0.5], 1, False),
    ([0, 0.25], 0.25, False), ([0, 0.25], 0.2501, True),
    ([0.5, 0.5], 0, False), ([0.5, 0.5], 0.0001, True),
    ([-0.5, 0, 0.5], 0.5, False), ([-0.5, 0, 0.5], 0.51, True),
    ([10, 0.25, 0], 0.25, False),
]
for values, threshold, expected in explicit:
    assert oracle(values, threshold) is expected
    before = values.copy()
    actual = has_close_elements(values, threshold)
    assert actual is expected, (before, threshold, expected, actual)
    assert values == before
    count += 1
assert count == 5476
print(f"PASS {count}/{count} withheld cases and input preservation")

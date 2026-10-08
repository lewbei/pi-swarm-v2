from pathlib import Path
import sys

sys.path.insert(0, "/work")
from solution import has_close_elements

# A literal specification oracle for this controlled CLI fixture. The scripted
# SDK supplies candidate files; executable checks alone produce PASS or FAIL.
cases = [
    ([], 1, False),
    ([1], 1, False),
    ([1, 2], 1, False),
    ([1, 2], 1.1, True),
    ([4, 4], 0.1, True),
    ([4, 4], 0, False),
    ([-2, -1], 1.1, True),
    ([7, 1, 7], 0.1, True),
    ([3, 1, 2], -1, False),
]
for index, (numbers, threshold, expected) in enumerate(cases):
    before = list(numbers)
    actual = has_close_elements(numbers, threshold)
    assert actual is expected, f"case {index}: expected {expected}, got {actual}"
    assert numbers == before, f"case {index}: input changed"
assert Path("/work/answer.txt").read_text().strip(), "missing implementation explanation"
print(f"PASS {len(cases)}/{len(cases)}")

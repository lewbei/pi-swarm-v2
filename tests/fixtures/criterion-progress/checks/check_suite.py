import sys
from pathlib import Path

sys.path.insert(0, "/work")
from solution import double, increment

for value in (-4, 0, 3):
    assert increment(value) == value + 1, "increment requirement fails"
    assert double(value) == value * 2, "double requirement fails"
assert Path("/work/answer.txt").read_text().strip(), "explanation required"
print("PASS full suite")

import sys

sys.path.insert(0, "/work")
from solution import increment

for value in (-4, 0, 3):
    assert increment(value) == value + 1, "increment requirement fails"
print("PASS increment")

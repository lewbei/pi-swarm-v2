import sys

sys.path.insert(0, "/work")
from solution import double

for value in (-4, 0, 3):
    assert double(value) == value * 2, "double requirement fails"
print("PASS double")

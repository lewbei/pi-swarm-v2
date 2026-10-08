import unittest
from solution import merge_intervals

class TestMergeIntervals(unittest.TestCase):
    def test_empty_input(self):
        self.assertEqual(merge_intervals([]), [])

    def test_single_interval(self):
        self.assertEqual(merge_intervals([[1, 5]]), [(1, 5)])

    def test_overlapping_intervals(self):
        self.assertEqual(merge_intervals([[1, 4], [2, 6]]), [(1, 6)])

    def test_nested_intervals(self):
        self.assertEqual(merge_intervals([[1, 10], [2, 5]]), [(1, 10)])

    def test_adjacent_intervals(self):
        self.assertEqual(merge_intervals([[1, 2], [2, 4]]), [(1, 4)])

    def test_non_overlapping_intervals(self):
        self.assertEqual(merge_intervals([[1, 2], [3, 4]]), [(1, 2), (3, 4)])

    def test_duplicates(self):
        self.assertEqual(merge_intervals([[1, 5], [1, 5]]), [(1, 5)])

    def test_negative_endpoints(self):
        self.assertEqual(merge_intervals([[-10, -5], [-6, -2]]), [(-10, -2)])

    def test_zero_width_intervals(self):
        self.assertEqual(merge_intervals([[1, 1], [1, 2]]), [(1, 2)])

    def test_complex_case(self):
        self.assertEqual(
            merge_intervals([[1, 3], [2, 6], [8, 10], [15, 18]]),
            [(1, 6), (8, 10), (15, 18)]
        )

    def test_input_is_not_mutated_atall(self):
        data = [[1, 4], [2, 3]]
        original = list(data)
        merge_intervals(data)
        self.assertEqual(data, original)

if __name__ == "__main__":
    unittest.main()

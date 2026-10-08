from solution import merge_intervals

if __name__ == "__main__":
    assert merge_intervals([(1, 9), (2, 3), (4, 6)]) == [(1, 9)]
    assert merge_intervals([(1, 4), (4, 5), (8, 10)]) == [(1, 5), (8, 10)]
    assert merge_intervals([(1, 4), (2, 3), (3, 4)]) == [(1, 4)]
    assert merge_intervals([]) == []
    print("All tests passed!")

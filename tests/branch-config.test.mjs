import assert from "node:assert/strict";
import { test } from "node:test";
import { readBranchConfiguration } from "../branch-config.mjs";

test("branch count defaults to four and permits the opt-in one-branch smoke", () => {
  assert.deepEqual(readBranchConfiguration(undefined), { count: 4, ids: ["A", "B", "C", "D"] });
  assert.deepEqual(readBranchConfiguration("1"), { count: 1, ids: ["A"] });
  assert.deepEqual(readBranchConfiguration("4"), { count: 4, ids: ["A", "B", "C", "D"] });
});

test("branch count rejects values outside the supported smoke and full configurations", () => {
  for (const value of ["0", "2", "3", "5", "", "four"]) {
    assert.throws(() => readBranchConfiguration(value), /PI_SWARM_BRANCH_COUNT must be 1 or 4/);
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { classifySuiteResult } from "../scripts/offline-suite-classifier.mjs";

const counts = (tests, pass, fail) => ({ tests, pass, fail, cancelled: 0, skipped: 0, todo: 0 });
const makeLog = (failures, total) => [
  ...failures.flatMap((failure, index) => [
    `not ok ${index + 1} - ${failure.testName}`,
    "  ---",
    `  error: ${JSON.stringify(failure.message)}`,
    "  code: ERR_TEST_FAILURE",
    "  ...",
  ]),
  `1..${total}`,
  `# tests ${total}`,
  `# pass ${total - failures.length}`,
  `# fail ${failures.length}`,
].join("\n");

const historicalCases = [
  {
    suite: "tests/champion-undecided.test.mjs",
    counts: counts(21, 20, 1),
    failure: {
      testName: "the captured reply fixture retains the original report and both exact invalid quotation responses",
      message: "ENOENT: no such file or directory, open '/runner/reports/2026-10-06-comparative-selection/live/run/run.json'",
    },
  },
  {
    suite: "tests/comparison-citations.test.mjs",
    counts: counts(32, 30, 2),
    failures: [
      {
        testName: "both actual failed replies remain byte-preserved permanent fixtures with source report provenance",
        message: "ENOENT: no such file or directory, open '/runner/reports/2026-10-06-live-replay/live/run/run.json'",
      },
      {
        testName: "original v1 quote requests and actual failed reply receipts still authorize their historical verified-pool replay",
        message: "ENOENT: no such file or directory, open '/runner/reports/2026-10-06-live-replay/live/run/run.json'",
      },
    ],
  },
  {
    suite: "tests/criterion-progress-authority.test.mjs",
    counts: counts(32, 31, 1),
    failure: {
      testName: "criterion authority excludes rehashed cross-branch evidence from shared and diagnostic planner recall",
      message: "Trusted checks changed before planner memory projection",
    },
  },
];

function classify(item, failures = item.failures || [item.failure]) {
  return classifySuiteResult({
    suite: item.suite,
    exitCode: 1,
    spawnError: null,
    counts: item.counts,
    log: makeLog(failures, item.counts.tests),
  });
}

test("the three preserved historical failures classify as BLOCKED only by exact failing assertions and evidence", () => {
  for (const item of historicalCases) assert.equal(classify(item).status, "BLOCKED", item.suite);
});

test("an unrelated assertion failure with the same historical suite counts remains FAIL", () => {
  const item = historicalCases[0];
  const result = classify(item, [{
    testName: "new unrelated regression",
    message: "unexpected assertion failure",
  }]);
  assert.deepEqual(result, { status: "FAIL", blockerReason: null });
});

test("a historical test name with a different error remains FAIL", () => {
  const item = historicalCases[0];
  const result = classify(item, [{
    ...item.failure,
    message: "new source regression in the same test",
  }]);
  assert.equal(result.status, "FAIL");
});

test("a changed failure count remains FAIL even if the known blocker is present", () => {
  const item = historicalCases[0];
  const log = makeLog([item.failure, { testName: "additional failure", message: "assertion" }], item.counts.tests);
  const result = classifySuiteResult({ suite: item.suite, exitCode: 1, spawnError: null,
    counts: counts(21, 19, 2), log });
  assert.equal(result.status, "FAIL");
});

test("execution failures remain NOTRUN, while clean suites pass", () => {
  assert.deepEqual(classifySuiteResult({ suite: "tests/missing.test.mjs", exitCode: null,
    spawnError: "spawn failed", counts: counts(0, 0, 0), log: "" }),
  { status: "NOTRUN", blockerReason: null });
  assert.deepEqual(classifySuiteResult({ suite: "tests/ordinary.test.mjs", exitCode: 0,
    spawnError: null, counts: counts(3, 3, 0), log: "1..3\n# pass 3\n# fail 0" }),
  { status: "PASS", blockerReason: null });
});

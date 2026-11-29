import assert from "node:assert/strict";
import { test } from "node:test";
import { classifySuiteResult, historicalAssertionsForSuite, historicalTestSuites,
  overallVerificationStatus, testNamePatternForProfile } from "../scripts/offline-suite-classifier.mjs";

const makeLog = (failures, counts) => [
  ...failures.flatMap((failure, index) => [
    `not ok ${index + 1} - ${failure.testName}`,
    "  ---",
    `  error: ${JSON.stringify(failure.message)}`,
    "  code: ERR_TEST_FAILURE",
    "  ...",
  ]),
  `1..${counts.tests}`,
  `# tests ${counts.tests}`,
  `# pass ${counts.pass}`,
  `# fail ${counts.fail}`,
  `# cancelled ${counts.cancelled || 0}`,
  `# skipped ${counts.skipped || 0}`,
  `# todo ${counts.todo || 0}`,
].join("\n");

const blockedCounts = (suite, assertions) => {
  return { tests: assertions.length, pass: 0, fail: assertions.length, cancelled: 0, skipped: 0, todo: 0 };
};

test("only the exact archived assertions classify as historical BLOCKED", () => {
  for (const suite of historicalTestSuites()) {
    const historic = historicalAssertionsForSuite(suite);
    const counts = blockedCounts(suite, historic.assertions);
    const log = makeLog(historic.assertions.map(item => ({ testName: item.testName,
      message: `ENOENT: no such file or directory, ${suite === "tests/criterion-progress-authority.test.mjs" ? "lstat" : "open"} '${item.missingPath}'` })), counts);
    const result = classifySuiteResult({ suite, profile: "historical_reproduction", exitCode: 1,
      spawnError: null, counts, log });
    assert.equal(result.status, "BLOCKED", suite);
    assert.match(result.blockerReason, /unavailable/);
  }
});

test("a restored historical input passes, and an unexpected replay failure is FAIL", () => {
  for (const suite of historicalTestSuites()) {
    const historic = historicalAssertionsForSuite(suite);
    const passCounts = { tests: historic.assertions.length, pass: historic.assertions.length, fail: 0,
      cancelled: 0, skipped: 0, todo: 0 };
    assert.equal(classifySuiteResult({ suite, profile: "historical_reproduction", exitCode: 0,
      spawnError: null, counts: passCounts, log: makeLog([], passCounts) }).status, "PASS");
  }

  const suite = historicalTestSuites()[0], historic = historicalAssertionsForSuite(suite);
  const failedCounts = blockedCounts(suite, historic.assertions);
  const wrongLog = makeLog([{ testName: "new unrelated regression", message: "assertion failed" }], failedCounts);
  assert.deepEqual(classifySuiteResult({ suite, profile: "historical_reproduction", exitCode: 1,
    spawnError: null, counts: failedCounts, log: wrongLog }), { status: "FAIL", blockerReason: null });
});

test("permission errors at expected archive paths remain FAIL", () => {
  for (const suite of historicalTestSuites()) {
    const historic = historicalAssertionsForSuite(suite), counts = blockedCounts(suite, historic.assertions);
    const log = makeLog(historic.assertions.map(item => ({ testName: item.testName,
      message: `EACCES: permission denied, open '${item.missingPath}'` })), counts);
    assert.deepEqual(classifySuiteResult({ suite, profile: "historical_reproduction", exitCode: 1,
      spawnError: null, counts, log }), { status: "FAIL", blockerReason: null }, suite);
  }
});

test("ENOENT for an unrelated path remains FAIL", () => {
  for (const suite of historicalTestSuites()) {
    const historic = historicalAssertionsForSuite(suite), counts = blockedCounts(suite, historic.assertions);
    const log = makeLog(historic.assertions.map(item => ({ testName: item.testName,
      message: `ENOENT: no such file or directory, open '/tmp/unrelated/${item.missingPath.split("/").at(-1)}'` })), counts);
    assert.deepEqual(classifySuiteResult({ suite, profile: "historical_reproduction", exitCode: 1,
      spawnError: null, counts, log }), { status: "FAIL", blockerReason: null }, suite);
  }
});

test("changed or corrupted archive snapshots remain FAIL without ENOENT", () => {
  for (const suite of historicalTestSuites()) {
    const historic = historicalAssertionsForSuite(suite), counts = blockedCounts(suite, historic.assertions);
    const log = makeLog(historic.assertions.map(item => ({ testName: item.testName,
      message: `archived input changed after restoration: ${item.missingPath}` })), counts);
    assert.deepEqual(classifySuiteResult({ suite, profile: "historical_reproduction", exitCode: 1,
      spawnError: null, counts, log }), { status: "FAIL", blockerReason: null }, suite);
  }
});

test("unknown suite or generic snapshot-change errors are not historical blockers", () => {
  const suite = historicalTestSuites()[0], historic = historicalAssertionsForSuite(suite);
  const counts = blockedCounts(suite, historic.assertions);
  const changedLog = makeLog([{ testName: historic.assertions[0].testName,
    message: "Trusted checks changed before planner memory projection" }], counts);
  assert.deepEqual(classifySuiteResult({ suite, profile: "historical_reproduction", exitCode: 1,
    spawnError: null, counts, log: changedLog }), { status: "FAIL", blockerReason: null });

  const unknownSuite = "tests/unknown.test.mjs";
  const unknownLog = makeLog([{ testName: historic.assertions[0].testName,
    message: `ENOENT: no such file or directory, open '${historic.assertions[0].missingPath}'` }], counts);
  assert.deepEqual(classifySuiteResult({ suite: unknownSuite, profile: "historical_reproduction", exitCode: 1,
    spawnError: null, counts, log: unknownLog }), { status: "FAIL", blockerReason: null });
});

test("overall verification ignores only recognized historical blockers", () => {
  assert.equal(overallVerificationStatus("PASS", "BLOCKED"), "PASS");
  assert.equal(overallVerificationStatus("PASS", "PASS"), "PASS");
  assert.equal(overallVerificationStatus("PASS", "FAIL"), "FAIL");
  assert.equal(overallVerificationStatus("PASS", "NOTRUN"), "NOTRUN");
  assert.equal(overallVerificationStatus("FAIL", "BLOCKED"), "FAIL");
  assert.equal(overallVerificationStatus("BLOCKED", "BLOCKED"), "BLOCKED");
  assert.throws(() => overallVerificationStatus("PASS", "UNKNOWN"), /Unknown verification status pair/);
});

test("the current profile does not convert a missing historic input into a runtime blocker", () => {
  const suite = historicalTestSuites()[0];
  const counts = { tests: 21, pass: 20, fail: 0, cancelled: 0, skipped: 1, todo: 0 };
  assert.equal(classifySuiteResult({ suite, profile: "current_engineering", exitCode: 0,
    spawnError: null, counts, log: makeLog([], counts) }).status, "PASS");
  const broken = { ...counts, pass: 19, fail: 1 };
  assert.equal(classifySuiteResult({ suite, profile: "current_engineering", exitCode: 1,
    spawnError: null, counts: broken, log: makeLog([{ testName: "new regression", message: "assertion" }], broken) }).status, "FAIL");
});

test("profile patterns select the historical assertion or exclude it from current engineering", () => {
  const suite = historicalTestSuites()[0];
  const historicalName = historicalAssertionsForSuite(suite).assertions[0].testName;
  const historicPattern = new RegExp(testNamePatternForProfile(suite, "historical_reproduction"));
  assert.equal(historicPattern.test(historicalName), true);
  assert.equal(historicPattern.test("a different current test"), false);
  assert.equal(testNamePatternForProfile(suite, "current_engineering"), null);
  assert.equal(testNamePatternForProfile("tests/ordinary.test.mjs", "historical_reproduction"), null);
});

test("current suites with zero executed assertions fail", () => {
  for (const counts of [
    { tests: 1, pass: 0, fail: 0, cancelled: 0, skipped: 1, todo: 0 },
    { tests: 1, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 1 },
  ]) {
    assert.equal(classifySuiteResult({ suite: "tests/ordinary.test.mjs", profile: "current_engineering",
      exitCode: 0, spawnError: null, counts, log: makeLog([], counts) }).status, "FAIL");
  }
});

test("execution failures remain NOTRUN, while an ordinary clean current suite passes", () => {
  assert.deepEqual(classifySuiteResult({ suite: "tests/missing.test.mjs", exitCode: null,
    spawnError: "spawn failed", counts: { tests: 0, pass: 0, fail: 0 }, log: "" }),
  { status: "NOTRUN", blockerReason: null });
  const counts = { tests: 3, pass: 3, fail: 0, cancelled: 0, skipped: 0, todo: 0 };
  assert.deepEqual(classifySuiteResult({ suite: "tests/ordinary.test.mjs", profile: "current_engineering",
    exitCode: 0, spawnError: null, counts, log: makeLog([], counts) }),
  { status: "PASS", blockerReason: null });
});

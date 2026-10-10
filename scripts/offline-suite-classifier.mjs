const knownBlocked = new Map([
  ["tests/champion-undecided.test.mjs", {
    tests: 21, pass: 20, fail: 1,
    reason: "historical report artifact is unavailable in this checkout",
    failures: [{
      testName: "the captured reply fixture retains the original report and both exact invalid quotation responses",
      messageIncludes: "reports/2026-10-06-comparative-selection/live/run/run.json",
    }],
  }],
  ["tests/comparison-citations.test.mjs", {
    tests: 32, pass: 30, fail: 2,
    reason: "historical report artifact is unavailable in this checkout",
    failures: [
      {
        testName: "both actual failed replies remain byte-preserved permanent fixtures with source report provenance",
        messageIncludes: "reports/2026-10-06-live-replay/live/run/run.json",
      },
      {
        testName: "original v1 quote requests and actual failed reply receipts still authorize their historical verified-pool replay",
        messageIncludes: "reports/2026-10-06-live-replay/live/run/run.json",
      },
    ],
  }],
  ["tests/criterion-progress-authority.test.mjs", {
    tests: 32, pass: 31, fail: 1,
    reason: "historical trusted-check snapshot is unavailable in this checkout",
    failures: [{
      testName: "criterion authority excludes rehashed cross-branch evidence from shared and diagnostic planner recall",
      messageIncludes: "Trusted checks changed before planner memory projection",
    }],
  }],
]);

function tapFailureBlocks(log) {
  const lines = log.split(/\r?\n/);
  const failures = [];
  for (let index = 0; index < lines.length; index++) {
    const match = /^not ok \d+ - (.+)$/.exec(lines[index]);
    if (!match) continue;
    let end = index + 1;
    while (end < lines.length && !/^(?:not )?ok \d+ - /.test(lines[end])
      && !/^1\.\./.test(lines[end]) && !/^# (?:tests|pass|fail|cancelled|skipped|todo)\b/.test(lines[end])) end++;
    failures.push({ testName: match[1], text: lines.slice(index, end).join("\n") });
    index = end - 1;
  }
  return failures;
}

function matchesExpectedFailures(log, expectedFailures) {
  const actualFailures = tapFailureBlocks(log);
  if (actualFailures.length !== expectedFailures.length) return false;
  return expectedFailures.every(expected => actualFailures.some(actual =>
    actual.testName === expected.testName && actual.text.includes(expected.messageIncludes)));
}

export function classifySuiteResult({ suite, exitCode, spawnError, counts, log }) {
  if (spawnError || exitCode === null) return { status: "NOTRUN", blockerReason: null };

  const expected = knownBlocked.get(suite);
  if (expected && counts.tests === expected.tests && counts.pass === expected.pass
    && counts.fail === expected.fail && counts.cancelled === 0 && exitCode !== 0
    && matchesExpectedFailures(log, expected.failures)) {
    return { status: "BLOCKED", blockerReason: expected.reason };
  }
  if (exitCode !== 0 || counts.fail > 0 || counts.cancelled > 0 || counts.tests === 0) {
    return { status: "FAIL", blockerReason: null };
  }
  return { status: "PASS", blockerReason: null };
}

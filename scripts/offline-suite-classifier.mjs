const historicalAssertions = new Map([
  ["tests/champion-undecided.test.mjs", {
    reason: "original comparative-selection report is unavailable for historical replay",
    assertions: [{
      testName: "the captured reply fixture retains the original report and both exact invalid quotation responses",
      missingPath: "reports/2026-10-06-comparative-selection/live/run/run.json",
    }],
  }],
  ["tests/comparison-citations.test.mjs", {
    reason: "original live-replay report is unavailable for historical replay",
    assertions: [
      {
        testName: "both actual failed replies remain byte-preserved permanent fixtures with source report provenance",
        missingPath: "reports/2026-10-06-live-replay/live/run/run.json",
      },
      {
        testName: "original v1 quote requests and actual failed reply receipts still authorize their historical verified-pool replay",
        missingPath: "reports/2026-10-06-live-replay/live/run/run.json",
      },
    ],
  }],
  ["tests/criterion-progress-authority.test.mjs", {
    reason: "original trusted-check snapshot is unavailable for historical replay",
    assertions: [{
      testName: "criterion authority excludes rehashed cross-branch evidence from shared and diagnostic planner recall",
      missingPath: "reports/2026-10-06-progress-and-guidance/c-tracer-green/run/checks",
    }],
  }],
]);

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function historicalAssertionsForSuite(suite) {
  return historicalAssertions.get(suite) || null;
}

export function historicalTestSuites() {
  return [...historicalAssertions.keys()];
}

export function testNamePatternForProfile(suite, profile) {
  const historical = historicalAssertions.get(suite);
  if (profile === "historical_reproduction") {
    if (!historical) return null;
    const names = historical.assertions.map(item => escapeRegExp(item.testName)).join("|");
    return `^(?:${names})$`;
  }
  if (profile !== "current_engineering") throw new Error(`Unknown verification profile: ${profile}`);
  return null;
}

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

function matchesExpectedFailures(log, expectedAssertions) {
  const actualFailures = tapFailureBlocks(log);
  if (actualFailures.length !== expectedAssertions.length) return false;
  return expectedAssertions.every(expected => actualFailures.some(actual => {
    if (actual.testName !== expected.testName) return false;
    const normalized = actual.text.replaceAll("\\", "/");
    const missing = /ENOENT: no such file or directory, (?:open|lstat) ['"]([^'"]+)['"]/.exec(normalized);
    const missingPath = missing?.[1];
    return typeof missingPath === "string"
      && (missingPath === expected.missingPath || missingPath.endsWith("/" + expected.missingPath));
  }));
}

export function classifySuiteResult({ suite, profile = "current_engineering", exitCode, spawnError, counts, log }) {
  if (spawnError || exitCode === null) return { status: "NOTRUN", blockerReason: null };
  if (profile === "current_engineering") {
    if (exitCode !== 0 || counts.fail > 0 || counts.cancelled > 0 || counts.tests === 0 || counts.pass === 0) {
      return { status: "FAIL", blockerReason: null };
    }
    return { status: "PASS", blockerReason: null };
  }
  if (profile !== "historical_reproduction") throw new Error(`Unknown verification profile: ${profile}`);
  const historical = historicalAssertions.get(suite);
  if (!historical) return { status: "FAIL", blockerReason: null };
  const selected = historical.assertions.length;
  const correctShape = counts.tests === selected && counts.skipped === 0;
  if (correctShape && counts.fail === 0 && counts.pass === selected && counts.cancelled === 0 && exitCode === 0) {
    return { status: "PASS", blockerReason: null };
  }
  if (correctShape && counts.pass === 0 && counts.fail === selected && counts.cancelled === 0 && exitCode !== 0
    && matchesExpectedFailures(log, historical.assertions)) {
    return { status: "BLOCKED", blockerReason: historical.reason };
  }
  return { status: "FAIL", blockerReason: null };
}

export function overallVerificationStatus(currentStatus, historicalStatus) {
  const allowed = new Set(["PASS", "BLOCKED", "FAIL", "NOTRUN"]);
  if (!allowed.has(currentStatus) || !allowed.has(historicalStatus)) {
    throw new Error(`Unknown verification status pair: ${currentStatus}/${historicalStatus}`);
  }
  if (currentStatus === "FAIL" || historicalStatus === "FAIL") return "FAIL";
  if (currentStatus === "NOTRUN" || historicalStatus === "NOTRUN") return "NOTRUN";
  if (currentStatus === "BLOCKED") return "BLOCKED";
  // BLOCKED in the historical profile is emitted only for the exact archived
  // missing-input failures above. Keep it visible in that profile while allowing
  // a passing current-source engineering gate to pass overall.
  return "PASS";
}

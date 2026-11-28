// Compare two node:test TAP logs by pass/fail/skipped counts, failure names and
// normalised failure causes. Verification helper for the Phase 2 regression gate.
import { readFileSync } from 'node:fs';

function parse(path) {
  const text = readFileSync(path, 'utf8');
  const summary = {};
  for (const m of text.matchAll(/^# (tests|pass|fail|skipped|cancelled|todo) (\d+)$/gm)) {
    summary[m[1]] = Number(m[2]);
  }
  const blocks = text.split(/^not ok \d+ - /m).slice(1).map((block) => {
    const name = block.split('\n')[0].trim();
    const errorMatch = block.match(/\n\s+error: ([\s\S]*?)\n\s+code:/);
    const raw = errorMatch ? errorMatch[1].trim() : '';
    const cause = raw
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[0-9a-f]{8,}/g, '<hex>')
      .replace(/\/[^ ]+/g, '<path>')
      .replace(/'[^']*'/g, "'<value>'")
      .slice(0, 240);
    return { name, cause };
  });
  return { summary, failures: blocks };
}

const [baselinePath, afterPath] = process.argv.slice(2);
if (!baselinePath || !afterPath) {
  console.error('usage: node verification/compare-tap.mjs <baseline.tap> <after.tap>');
  process.exit(2);
}
const baseline = parse(baselinePath);
const after = parse(afterPath);
const baseNames = new Set(baseline.failures.map((f) => f.name));
const afterNames = new Set(after.failures.map((f) => f.name));
const added = [...afterNames].filter((n) => !baseNames.has(n)).sort();
const removed = [...baseNames].filter((n) => !afterNames.has(n)).sort();
const causeDiffs = baseline.failures
  .filter((f) => afterNames.has(f.name))
  .map((f) => {
    const other = after.failures.find((g) => g.name === f.name);
    return other.cause === f.cause ? null : { name: f.name, baseline: f.cause, after: other.cause };
  })
  .filter(Boolean);

console.log(JSON.stringify({
  baseline: baseline.summary,
  after: after.summary,
  addedFailureNames: added,
  removedFailureNames: removed,
  causeDifferences: causeDiffs,
  gate: added.length === 0 && causeDiffs.length === 0 ? 'PASS' : 'FAIL',
}, null, 2));

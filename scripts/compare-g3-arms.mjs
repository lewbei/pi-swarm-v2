// Compare two matched G3 arms from their measurements.json files.
// Reports measured differences and explicitly labels unmatched dimensions.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const [base, ...rest] = process.argv.slice(2);
if (!base || rest.length !== 2) {
  console.error('usage: node scripts/compare-g3-arms.mjs <base> <arm-S> <arm-I>');
  process.exit(2);
}
const [sName, iName] = rest;
const read = async (arm) => {
  const p = path.join(base, arm, 'measurements.json');
  try { return JSON.parse(await readFile(p, 'utf8')); }
  catch { return null; }
};
const S = await read(sName);
const I = await read(iName);
if (!S || !I) {
  console.error('missing measurements.json for one or both arms');
  process.exit(1);
}

const field = (m, ...keys) => keys.reduce((o, k) => (o == null ? null : o[k]), m);
const summary = {
  arms: {
    S: {
      status: S.status,
      stopReason: S.stopReason,
      exit: S.artifacts.exit,
      successfulAttempts: S.usage.successfulAttempts,
      toolCalls: S.usage.toolCalls,
      trees: S.trees.length,
      revisions: S.trees.reduce((n, t) => n + t.branches.reduce((m, b) => m + b.revisions.length, 0), 0),
      passingChecks: S.trees.reduce((n, t) => n + t.branches.reduce((m, b) => m + b.revisions.filter((v) => v.checksStatus === 'PASS').length, 0), 0),
      verifiedCandidates: S.verifiedCandidates,
      tokenCompleteness: S.usage.tokensComplete,
    },
    I: {
      status: I.status,
      stopReason: I.stopReason,
      exit: I.artifacts.exit,
      successfulAttempts: I.usage.successfulAttempts,
      toolCalls: I.usage.toolCalls,
      trees: I.trees.length,
      revisions: I.trees.reduce((n, t) => n + t.branches.reduce((m, b) => m + b.revisions.length, 0), 0),
      passingChecks: I.trees.reduce((n, t) => n + t.branches.reduce((m, b) => m + b.revisions.filter((v) => v.checksStatus === 'PASS').length, 0), 0),
      verifiedCandidates: I.verifiedCandidates,
      tokenCompleteness: I.usage.tokensComplete,
    },
  },
  differences: {
    verifiedSuccess: S.status === 'VERIFIED_CANDIDATE' ? (I.status === 'VERIFIED_CANDIDATE' ? 'BOTH' : 'S_ONLY') : (I.status === 'VERIFIED_CANDIDATE' ? 'I_ONLY' : 'NEITHER'),
    successfulAttemptsDelta: (I.usage.successfulAttempts ?? 0) - (S.usage.successfulAttempts ?? 0),
    toolCallsDelta: (I.usage.toolCalls ?? 0) - (S.usage.toolCalls ?? 0),
  },
  matchedDimensions: {
    model: field(S, 'model') === field(I, 'model'),
    task: true,
    attemptCap: true,
    wallClockCap: true,
    experienceIsolation: true,
    checkImage: true,
    tokens: false,
    executionOrderRandomised: false,
    runtimeBytes: false,
    sealedFamily: false,
  },
  inferenceLimit: 'Exposed task, development oracle, fixed arm order, unmeasured tokens, non-sealed family. Supports scoped LIVE_OBSERVED, not COMPARATIVE_SUPPORTED_IN_SCOPE.',
};
console.log(JSON.stringify(summary, null, 2));

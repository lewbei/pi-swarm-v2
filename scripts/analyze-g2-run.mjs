// Extract measured values from a G2 run for the post-run report.
// Verification helper; it does not interpret or grade the run.
import { readFile, writeFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const runDir = process.argv[2];
if (!runDir) {
  console.error('usage: node scripts/analyze-g2-run.mjs <run-dir>');
  process.exit(2);
}

const runJsonPath = path.join(runDir, 'run', 'run.json');
const raw = await readFile(runJsonPath, 'utf8');
const r = JSON.parse(raw);
const govPath = path.join(runDir, 'run', 'aaci-governance', 'governance.json');
let governance = null;
try {
  const g = JSON.parse(await readFile(govPath, 'utf8'));
  governance = {
    schema: g.schema,
    generatedAt: g.generatedAt,
    runtimeSha256: g.runtimeSha256,
    provider: g.provider,
    sdkModuleMocked: g.sdkModuleMocked,
    acceptance: g.acceptance?.status ?? null,
    projectStatus: g.projectStatus ?? null,
    decision: g.decision ?? null,
  };
} catch { /* receipt may be absent on a failed run */ }

const trees = (r.trees ?? []).map((t) => ({
  id: t.id,
  status: t.status,
  branches: (t.branches ?? []).map((b) => ({
    id: b.id,
    status: b.status,
    revisions: (b.revisions ?? []).map((v) => ({
      id: v.id,
      workerStatus: v.workerStatus ?? null,
      verifierStatus: v.verifierStatus ?? null,
      checksStatus: v.checks?.status ?? null,
      spr: v.sprReward?.spr ?? null,
    })),
  })),
}));

const measurements = {
  runJsonSha256: createHash('sha256').update(raw).digest('hex'),
  status: r.status ?? null,
  error: r.error ?? null,
  stopReason: r.coordinator?.stopReason ?? null,
  provider: r.provider ?? null,
  model: r.model ?? null,
  finishedAt: r.finishedAt ?? null,
  verifiedCandidates: (r.verifiedCandidates ?? []).length,
  usage: {
    measuredAttempts: r.usage?.measuredAttempts ?? null,
    successfulAttempts: r.usage?.successfulAttempts ?? null,
    toolCalls: r.usage?.toolCalls ?? null,
    tokensComplete: r.usage?.tokens?.completeness ?? null,
    tokenReason: r.usage?.tokens?.reason ?? null,
  },
  trees,
  governance,
  artifacts: {
    runJson: await stat(runJsonPath).then((s) => s.size),
    log: await stat(path.join(runDir, 'live-run.log')).then((s) => s.size).catch(() => null),
    exit: await readFile(path.join(runDir, 'live-run.exit'), 'utf8').then((s) => s.trim()).catch(() => null),
  },
};

await writeFile(path.join(runDir, 'measurements.json'), `${JSON.stringify(measurements, null, 2)}\n`);
console.log(JSON.stringify({
  status: measurements.status,
  stopReason: measurements.stopReason,
  successfulAttempts: measurements.usage.successfulAttempts,
  toolCalls: measurements.usage.toolCalls,
  trees: trees.length,
  revisions: trees.reduce((n, t) => n + t.branches.reduce((m, b) => m + b.revisions.length, 0), 0),
  verifiedCandidates: measurements.verifiedCandidates,
  governance: governance?.schema ?? null,
}, null, 2));

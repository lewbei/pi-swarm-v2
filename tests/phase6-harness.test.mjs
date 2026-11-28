import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ARMS, RESOURCE_DIMENSIONS, CapabilityRegistry, experimentalContract,
  accountFailure, claimsLedgerLint, coverageLint,
} from '../verification/phase6-harness.mjs';

function fullVector() {
  return Object.fromEntries(RESOURCE_DIMENSIONS.map((d) => [d, 1]));
}

test('agents can propose capability tests but cannot alter frozen active definitions', () => {
  const registry = new CapabilityRegistry();
  registry.publish({ id: 'C01', version: '1', definition: 'dev test', evaluatorVersion: 'ev1' });
  registry.propose('C01', 'agent rewrite');
  assert.equal(registry.resolve('C01').definition, 'dev test');
  assert.equal(registry.resolve('C01').frozen, true);
  assert.equal(registry.proposals.length, 1);
});

test('experimental contract requires three independent artifacts and the full budget vector', () => {
  const base = {
    taskId: 't1',
    artifacts: ['a', 'b', 'c'],
    roster: { frozen: true, tasks: ['t1'], sharedEvaluator: 'ev1' },
    resourceVector: fullVector(),
    privateLabels: { sealed: true },
    evidenceRecords: [{}, {}, {}],
  };
  assert.equal(experimentalContract(base).valid, true);
  assert.deepEqual(experimentalContract(base).arms, [...ARMS]);
  assert.equal(experimentalContract({ ...base, artifacts: ['a', 'a', 'c'] }).valid, false);
  assert.equal(experimentalContract({ ...base, roster: { ...base.roster, frozen: false } }).valid, false);
  const partial = { ...base, resourceVector: { ...fullVector() } };
  delete partial.resourceVector.toolCalls;
  assert.match(experimentalContract(partial).reason, /toolCalls/);
  assert.equal(experimentalContract({ ...base, privateLabels: { sealed: false } }).valid, false);
});

test('unmatched comparisons are labelled non-causal', () => {
  assert.equal(accountFailure({ status: 'PASS', matched: false }).label, 'NON_CAUSAL_UNMATCHED');
  assert.equal(accountFailure({ status: 'FAIL', matched: true }).label, 'FAILED_IN_SCOPE');
});

test('claims ledger lint rejects a status stronger than its evidence', () => {
  const result = claimsLedgerLint([
    { claim: 'A', status: 'DEVELOPMENT_TESTED', evidenceLevel: 'contract', matched: true },
    { claim: 'B', status: 'LIVE_OBSERVED', evidenceLevel: 'contract', matched: true },
    { claim: 'C', status: 'COMPARATIVE_SUPPORTED_IN_SCOPE', evidenceLevel: 'sealed_pair', matched: false },
    { claim: 'D', status: 'UNRESOLVED', evidenceLevel: 'none', matched: false },
  ]);
  assert.equal(result.ok, false);
  assert.equal(result.failures.length, 2);
  assert.ok(result.failures.some((f) => f.startsWith('B:')));
  assert.ok(result.failures.some((f) => f.startsWith('C:')));
});

test('a single-arm live observation supports LIVE_OBSERVED but not a comparative status', () => {
  const result = claimsLedgerLint([
    { claim: 'E1', status: 'LIVE_OBSERVED', evidenceLevel: 'live_single_arm', matched: false },
    { claim: 'E2', status: 'LIVE_OBSERVED', evidenceLevel: 'contract', matched: false },
    { claim: 'E3', status: 'COMPARATIVE_SUPPORTED_IN_SCOPE', evidenceLevel: 'live_single_arm', matched: false },
  ]);
  assert.equal(result.failures.length, 3);
  assert.ok(result.failures.some((f) => f.startsWith('E2:')));
  assert.equal(result.failures.filter((f) => f.startsWith('E3:')).length, 2);
});

test('coverage lint fails on a missing patch and accepts an explicit scoped omission', () => {
  const cells = {};
  for (const p of ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08']) cells[p] = { implementation: 'verification module' };
  const map = {
    patches: cells,
    layers: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`V${i}`, { implementation: 'x' }])),
    capabilities: Object.fromEntries(Array.from({ length: 23 }, (_, i) => [`C${String(i + 1).padStart(2, '0')}`, { scopedOmission: 'no private family' }])),
    arms: Object.fromEntries(ARMS.map((a) => [a, { implementation: 'x' }])),
    invariants: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`I${String(i + 1).padStart(2, '0')}`, { implementation: 'x' }])),
  };
  assert.equal(coverageLint(map).ok, true);
  const broken = structuredClone(map);
  delete broken.patches.P05;
  assert.ok(coverageLint(broken).failures.some((f) => f === 'patches.P05: missing'));
  const unlabelled = structuredClone(map);
  unlabelled.arms.A = {};
  assert.ok(coverageLint(unlabelled).failures.some((f) => f.startsWith('arms.A:')));
});

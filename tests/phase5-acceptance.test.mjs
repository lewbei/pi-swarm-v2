import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  projectStatus, transitionGuard, userReceipt, domainAdapter,
} from '../verification/phase5-acceptance.mjs';

const manifest = { required: ['C1', 'C2'] };
const pass = (id) => ({ criterionId: id, status: 'PASS', current: true });

test('VERIFIED_COMPLETE requires every mandatory criterion currently satisfied', () => {
  assert.equal(projectStatus({ manifest, receipts: [pass('C1'), pass('C2')], readyActions: [], evidence: {} }), 'VERIFIED_COMPLETE');
  assert.equal(projectStatus({ manifest, receipts: [pass('C1')], readyActions: ['a'], evidence: {} }), 'PARTIAL');
  assert.equal(projectStatus({ manifest, receipts: [{ ...pass('C1'), current: false }, pass('C2')], readyActions: ['a'], evidence: {} }), 'PARTIAL');
});

test('WAITING is not completion and no ready action is not infeasibility', () => {
  assert.equal(projectStatus({ manifest, receipts: [pass('C1')], readyActions: [], evidence: {} }), 'WAITING');
  assert.deepEqual(transitionGuard('WAITING', 'FAILED'), { allowed: false, reason: 'no ready action is not infeasibility' });
  assert.equal(transitionGuard('PARTIAL', 'VERIFIED_COMPLETE').allowed, false);
});

test('blocked and inconclusive receipts map to honest statuses', () => {
  assert.equal(projectStatus({ manifest, receipts: [{ criterionId: 'C1', status: 'BLOCKED' }], readyActions: ['a'], evidence: {} }), 'BLOCKED');
  assert.equal(projectStatus({ manifest, receipts: [{ criterionId: 'C1', status: 'INCONCLUSIVE' }], readyActions: ['a'], evidence: {} }), 'UNRESOLVED');
  assert.equal(projectStatus({ manifest: { required: [] }, receipts: [], readyActions: [], evidence: {} }), 'UNRESOLVED');
});

test('user receipt lists verified, unverified, blocked criteria and artifacts', () => {
  const receipt = userReceipt({
    manifest,
    receipts: [pass('C1'), { criterionId: 'C2', status: 'BLOCKED' }, { criterionId: 'C2', status: 'BLOCKED' }],
    artifacts: ['PLAN.md', 'run.json'],
    status: 'BLOCKED',
  });
  assert.deepEqual(receipt.verifiedClaims, ['C1']);
  assert.deepEqual(receipt.unverifiedClaims, ['C2']);
  assert.deepEqual(receipt.blockedCriteria, ['C2']);
  assert.deepEqual(receipt.artifactManifest, ['PLAN.md', 'run.json']);
});

test('domain adapters report truthful partial, blocked and negative outcomes', () => {
  assert.equal(domainAdapter({ name: 'research', outcome: 'PARTIAL', evidencePresent: true }).truthful, true);
  assert.equal(domainAdapter({ name: 'product', outcome: 'BLOCKED', evidencePresent: true }).status, 'BLOCKED');
  assert.equal(domainAdapter({ name: 'ml', outcome: 'PASS', evidencePresent: false }).status, 'UNRESOLVED');
});

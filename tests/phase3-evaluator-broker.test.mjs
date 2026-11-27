import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EvaluatorRegistry,
  validateReceipt,
  evaluateAcceptanceAndCommit,
} from '../verification/phase3-evaluator.mjs';
import { Broker } from '../verification/phase3-broker.mjs';

function context(overrides = {}) {
  return {
    manifestHash: 'm1',
    criterionId: 'C1',
    protocolVersion: 'p1',
    dependencyVersions: { d1: 'v1' },
    authorised: true,
    ...overrides,
  };
}

function receipt(overrides = {}) {
  return {
    status: 'PASS',
    candidateManifestHash: 'm1',
    criterionId: 'C1',
    protocolVersion: 'p1',
    evaluatorId: 'ev',
    evaluatorVersion: '1',
    dependencyVersions: { d1: 'v1' },
    controlsValid: true,
    ...overrides,
  };
}

test('receipt with wrong evaluator version, protocol or stale dependency is rejected', () => {
  const registry = new EvaluatorRegistry();
  registry.register({ id: 'ev', version: '1', criterionId: 'C1', controls: ['known-good'], approved: true });
  assert.equal(validateReceipt(receipt(), { registry, ...context() }).valid, true);
  assert.match(validateReceipt(receipt({ evaluatorVersion: '2' }), { registry, ...context() }).reason, /unregistered/);
  assert.match(validateReceipt(receipt({ protocolVersion: 'p2' }), { registry, ...context() }).reason, /protocol/);
  assert.match(validateReceipt(receipt({ dependencyVersions: { d1: 'v0' } }), { registry, ...context() }).reason, /stale/);
});

test('unapproved evaluator and failed controls cannot produce an applicable receipt', () => {
  const registry = new EvaluatorRegistry();
  registry.register({ id: 'ev', version: '1', criterionId: 'C1', controls: [], approved: false });
  assert.match(validateReceipt(receipt(), { registry, ...context() }).reason, /not approved/);
  assert.match(validateReceipt(receipt(), { registry, ...context(), controlsSealed: true }).reason, /not approved/);
  registry.register({ id: 'ev2', version: '1', criterionId: 'C1', controls: [], approved: true });
  assert.match(
    validateReceipt(receipt({ evaluatorId: 'ev2', controlsValid: false }), { registry, ...context(), controlsSealed: true }).reason,
    /controls not valid/
  );
});

test('acceptance rejects empty manifest and applies checks and write at one point', () => {
  const registry = new EvaluatorRegistry();
  registry.register({ id: 'ev', version: '1', criterionId: 'C1', controls: [], approved: true });
  const manifest = { hash: 'm1', required: ['C1'], unresolved: [] };

  assert.equal(
    evaluateAcceptanceAndCommit({ manifest: { ...manifest, required: [] }, receipts: [receipt()], registry, context: context(), commit: () => 'written' }).status,
    'BLOCKED'
  );

  let writes = 0;
  const result = evaluateAcceptanceAndCommit({
    manifest, receipts: [receipt()], registry, context: context(),
    commit: () => { writes += 1; return 'written'; },
  });
  assert.equal(result.status, 'PASS');
  assert.equal(writes, 1);
  assert.equal(result.committed, 'written');
});

test('a stale or foreign receipt does not satisfy an otherwise complete manifest', () => {
  const registry = new EvaluatorRegistry();
  registry.register({ id: 'ev', version: '1', criterionId: 'C1', controls: [], approved: true });
  const manifest = { hash: 'm1', required: ['C1'], unresolved: [] };
  const result = evaluateAcceptanceAndCommit({
    manifest,
    receipts: [receipt({ dependencyVersions: { d1: 'v0' } })],
    registry, context: context(), commit: () => 'written',
  });
  assert.equal(result.status, 'FAIL');
  assert.ok(result.blockers.some((b) => b.startsWith('no applicable')));
});

test('broker rechecks authority at the send boundary and blocks revoked grants', () => {
  const broker = new Broker();
  const grant = broker.grant({ id: 'g1', scope: 'peer.send', target: 'team', authorityVersion: 3, issuedBy: 'authority' });
  const intent = broker.authorise({ grantId: 'g1', scope: 'peer.send', target: 'team', authorityVersion: 3, idempotencyKey: 'k1' });
  assert.equal(intent.status, 'SEND_INTENT');
  assert.throws(
    () => broker.authorise({ grantId: 'g1', scope: 'peer.send', target: 'team', authorityVersion: 2, idempotencyKey: 'k2' }),
    /stale authority/
  );
  broker.revoke('g1');
  assert.throws(
    () => broker.authorise({ grantId: 'g1', scope: 'peer.send', target: 'team', authorityVersion: 3, idempotencyKey: 'k3' }),
    /revoked/
  );
  assert.equal(grant.revoked, true);
});

test('idempotency key prevents a second dispatch across restart', () => {
  const broker = new Broker();
  broker.grant({ id: 'g2', scope: 'peer.send', target: 'team', authorityVersion: 1, issuedBy: 'authority' });
  broker.authorise({ grantId: 'g2', scope: 'peer.send', target: 'team', authorityVersion: 1, idempotencyKey: 'same' });
  broker.markDispatched('same');
  const restarted = new Broker(broker.snapshot());
  const repeat = restarted.authorise({ grantId: 'g2', scope: 'peer.send', target: 'team', authorityVersion: 1, idempotencyKey: 'same' });
  assert.equal(repeat.status, 'ALREADY_DISPATCHED');
});

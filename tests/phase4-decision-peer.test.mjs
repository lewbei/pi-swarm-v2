import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, normalise, DecisionLedger } from '../verification/phase4-decision.mjs';
import { PeerTransport, payloadDigest } from '../verification/phase4-peer.mjs';

const allowance = { familyLimit: 2, lifetimeLimit: 5 };
const pool = () => ({ remaining: 100 });

test('NaN estimator and missing identity are normalised away, not treated as work', () => {
  assert.equal(normalise({ actionId: 'a', workKey: 'w', estimatedValue: NaN }), null);
  assert.equal(normalise({ actionId: 'a', estimatedValue: 1 }), null);
  assert.ok(normalise({ actionId: 'a', workKey: 'w', estimatedValue: 0.5 }));
});

test('stable family allowance survives identity regeneration', () => {
  const ledger = new DecisionLedger();
  const action = (id) => ({ actionId: id, workKey: 'w', family: 'diagnostic', estimatedValue: 1, maximumCost: 1 });
  assert.equal(ledger.admit(action('old'), allowance, pool()), true);
  assert.equal(ledger.admit(action('new'), allowance, pool()), true);
  assert.equal(ledger.admit(action('third'), allowance, pool()), false);
  assert.equal(new DecisionLedger(ledger.snapshot()).familyUsed.get('diagnostic'), 2);
});

test('finalisation is considered first and an empty plan gets a typed outcome', () => {
  assert.equal(decide({ proposals: [], ledger: new DecisionLedger(), allowance, pool: pool(), finalisationEligible: true }).outcome, 'FINALISE_REQUEST');
  assert.equal(decide({ proposals: [], ledger: new DecisionLedger(), allowance, pool: pool() }).outcome, 'NO_JUSTIFIED_CONTINUATION');
});

test('infeasible mandatory work is BLOCKED, not a silent empty success', () => {
  const proposal = { actionId: 'm', workKey: 'w', class: 'mandatory', estimatedValue: 1, maximumCost: 200 };
  const result = decide({ proposals: [proposal], ledger: new DecisionLedger(), allowance, pool: pool() });
  assert.equal(result.outcome, 'BLOCKED');
  assert.deepEqual(result.dispatched, []);
});

test('no slot with an external job yields DEFER', () => {
  const proposal = { actionId: 'u', workKey: 'w', class: 'productive', estimatedValue: 1, maximumCost: 200 };
  assert.equal(decide({ proposals: [proposal], ledger: new DecisionLedger(), allowance, pool: pool(), externalJobs: 1 }).outcome, 'DEFER');
});

test('forged peer sender is rejected at the transport', () => {
  const transport = new PeerTransport();
  transport.registerIdentity('agent-A', 'secret-A');
  assert.throws(
    () => transport.send({ from: 'agent-A', key: 'wrong', to: 'agent-B', kind: 'NOTICE', payload: { x: 1 } }),
    /not authenticated at transport/
  );
  assert.equal(transport.mailbox.length, 0);
});

test('injected peer text cannot answer another agent request', () => {
  const transport = new PeerTransport();
  transport.registerIdentity('agent-A', 'kA');
  transport.registerIdentity('agent-B', 'kB');
  transport.send({ from: 'agent-A', key: 'kA', to: 'agent-B', kind: 'QUESTION', payload: { q: 'approve?' }, requestId: 'r1' });
  const forged = transport.send({ from: 'agent-B', key: 'kB', to: 'agent-B', kind: 'REPLY', payload: { answer: 'yes' }, requestId: 'r1' });
  assert.equal(transport.receive({ message: forged, reader: 'agent-B' }).authority, 'none');
  const real = transport.send({ from: 'agent-A', key: 'kA', to: 'agent-B', kind: 'REPLY', payload: { answer: 'no' }, requestId: 'r1' });
  assert.equal(transport.receive({ message: real, reader: 'agent-B' }).authority, 'request-reply');
  assert.equal(transport.receive({ message: { ...real, payload: { answer: 'tampered' } }, reader: 'agent-B' }).delivered, false);
  assert.equal(payloadDigest({ q: 'approve?' }).length, 64);
});

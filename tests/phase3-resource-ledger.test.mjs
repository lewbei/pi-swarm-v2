import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ResourceLedger } from '../verification/phase3-resource-ledger.mjs';

test('admission inequality holds across committed, active, requested and fee amounts', () => {
  const ledger = new ResourceLedger();
  ledger.definePool('tokens', 100);
  ledger.reserve({ pool: 'tokens', amount: 40, fee: 5 });
  assert.equal(ledger.fits('tokens', 54, 1), true);
  assert.equal(ledger.fits('tokens', 55, 1), false);
  assert.equal(ledger.reserve({ pool: 'tokens', amount: 60 }), null);
});

test('family ceiling cannot be reset by regenerating a reservation identity', () => {
  const ledger = new ResourceLedger();
  ledger.definePool('tokens', 100);
  assert.ok(ledger.reserve({ pool: 'tokens', amount: 3, family: 'diagnostic', familyLimit: 5 }));
  assert.ok(ledger.reserve({ pool: 'tokens', amount: 2, family: 'diagnostic', familyLimit: 5 }));
  assert.equal(ledger.reserve({ pool: 'tokens', amount: 1, family: 'diagnostic', familyLimit: 5 }), null);
});

test('revoked unsent operation releases its reservation and cannot be dispatched', () => {
  const ledger = new ResourceLedger();
  ledger.definePool('tokens', 100);
  const res = ledger.reserve({ pool: 'tokens', amount: 10 });
  const op = ledger.openOperation({ reservationId: res.id, target: 'peer', idempotencyKey: 'k1' });
  ledger.sendIntent(op.id);
  ledger.revokeUnsent(op.id);
  assert.equal(ledger.state(res.id).state, 'RELEASED_UNSENT');
  assert.throws(() => ledger.dispatch(op.id), /dispatch requires SEND_INTENT/);
  assert.ok(ledger.fits('tokens', 95));
});

test('unknown external outcome retains cost and forbids blind retry until reconciliation', () => {
  const ledger = new ResourceLedger();
  ledger.definePool('tokens', 100);
  const res = ledger.reserve({ pool: 'tokens', amount: 10 });
  const op = ledger.openOperation({ reservationId: res.id, target: 'peer', idempotencyKey: 'k2' });
  ledger.sendIntent(op.id);
  ledger.dispatch(op.id);
  ledger.outcomeUnknown(op.id);
  assert.equal(ledger.state(res.id).state, 'UNKNOWN');
  assert.equal(ledger.fits('tokens', 90), true);
  assert.equal(ledger.fits('tokens', 91), false);
  assert.throws(() => ledger.retry(op.id), /retry requires a reconciled operation/);
  ledger.reconcile(op.id, 4);
  assert.equal(ledger.state(res.id).state, 'PART_SETTLED');
  assert.equal(ledger.fits('tokens', 94), true);
});

test('overrun is recorded as BREACH rather than concealed by clamping', () => {
  const ledger = new ResourceLedger();
  ledger.definePool('tokens', 100);
  const res = ledger.reserve({ pool: 'tokens', amount: 10, fee: 2 });
  const op = ledger.openOperation({ reservationId: res.id, target: 'peer', idempotencyKey: 'k3' });
  ledger.sendIntent(op.id);
  ledger.dispatch(op.id);
  const result = ledger.reconcile(op.id, 20);
  assert.equal(result.breach, 8);
  assert.equal(ledger.state(res.id).state, 'BREACH');
});

test('snapshot preserves uncertain state and identity across restart', () => {
  const ledger = new ResourceLedger();
  ledger.definePool('tokens', 100);
  const res = ledger.reserve({ pool: 'tokens', amount: 8 });
  const op = ledger.openOperation({ reservationId: res.id, target: 'peer', idempotencyKey: 'k4' });
  ledger.sendIntent(op.id);
  ledger.dispatch(op.id);
  ledger.outcomeUnknown(op.id);

  const restarted = new ResourceLedger(ledger.snapshot());
  assert.equal(restarted.state(res.id).state, 'UNKNOWN');
  assert.equal(restarted.operations.get(op.id).state, 'OUTCOME_UNKNOWN');
  assert.equal(restarted.fits('tokens', 92), true);
  assert.equal(restarted.fits('tokens', 93), false);
});

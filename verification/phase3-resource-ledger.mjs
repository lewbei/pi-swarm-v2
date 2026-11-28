// Phase 3 resource ledger prototype. Verification artifact, not production code.
// Admission inequality: C_r + sum(active R_jr) + R_ar + F_r <= B_r.
// Reservation lifecycle and operation lifecycle are tracked separately so an
// uncertain external effect retains its cost until reconciliation.

export const RESERVATION_STATES = Object.freeze([
  'RESERVED', 'IN_FLIGHT', 'UNKNOWN', 'PART_SETTLED', 'SETTLED',
  'RELEASED_UNSENT', 'BREACH',
]);

export const OPERATION_STATES = Object.freeze([
  'ADMITTED', 'SEND_INTENT', 'DISPATCHED', 'OUTCOME_UNKNOWN',
  'RECONCILED_CLEAN', 'RECONCILED_PARTIAL', 'BLOCKED',
]);

export class ResourceLedger {
  constructor(snapshot = null) {
    this.pools = new Map(snapshot ? Object.entries(snapshot.pools) : []);
    this.reservations = new Map(snapshot ? Object.entries(snapshot.reservations) : []);
    this.operations = new Map(snapshot ? Object.entries(snapshot.operations) : []);
    this.seq = snapshot?.seq ?? 0;
  }

  definePool(name, budget) {
    this.pools.set(name, { budget, committed: 0 });
  }

  activeReserved(pool) {
    let total = 0;
    for (const r of this.reservations.values()) {
      if (r.pool === pool && ['RESERVED', 'IN_FLIGHT', 'UNKNOWN', 'PART_SETTLED'].includes(r.state)) {
        total += r.held;
      }
    }
    return total;
  }

  fits(pool, request, fee = 0) {
    const p = this.pools.get(pool);
    if (!p) return false;
    return p.committed + this.activeReserved(pool) + request + fee <= p.budget;
  }

  reserve({ pool, amount, fee = 0, family, familyLimit = Infinity }) {
    if (!this.fits(pool, amount, fee)) return null;
    if (family !== undefined) {
      let used = 0;
      for (const r of this.reservations.values()) if (r.family === family) used += r.amount;
      if (used + amount > familyLimit) return null;
    }
    const id = `res-${++this.seq}`;
    this.reservations.set(id, {
      id, pool, amount, fee, family: family ?? null,
      held: amount + fee, state: 'RESERVED',
    });
    return this.reservations.get(id);
  }

  state(id) {
    return this.reservations.get(id) ?? null;
  }

  transitionReservation(id, next) {
    const r = this.reservations.get(id);
    if (!r) throw new Error(`unknown reservation ${id}`);
    if (!RESERVATION_STATES.includes(next)) throw new Error(`unknown reservation state ${next}`);
    r.state = next;
    return r;
  }

  openOperation({ reservationId, target, idempotencyKey }) {
    const r = this.reservations.get(reservationId);
    if (!r) throw new Error(`unknown reservation ${reservationId}`);
    if (r.state !== 'RESERVED') throw new Error(`operation requires RESERVED, got ${r.state}`);
    const id = `op-${++this.seq}`;
    const op = {
      id, reservationId, target, idempotencyKey,
      state: 'ADMITTED', settled: false, actualCost: null,
    };
    this.operations.set(id, op);
    this.transitionReservation(reservationId, 'IN_FLIGHT');
    return op;
  }

  sendIntent(opId) {
    const op = this.operations.get(opId);
    if (!op || op.state !== 'ADMITTED') throw new Error(`send_intent requires ADMITTED: ${opId}`);
    op.state = 'SEND_INTENT';
    return op;
  }

  dispatch(opId) {
    const op = this.operations.get(opId);
    if (!op || op.state !== 'SEND_INTENT') throw new Error(`dispatch requires SEND_INTENT: ${opId}`);
    op.state = 'DISPATCHED';
    return op;
  }

  revokeUnsent(opId) {
    const op = this.operations.get(opId);
    if (!op) throw new Error(`unknown operation ${opId}`);
    if (op.state === 'DISPATCHED') throw new Error(`cannot revoke a dispatched operation ${opId}`);
    op.state = 'BLOCKED';
    this.transitionReservation(op.reservationId, 'RELEASED_UNSENT');
    return op;
  }

  outcomeUnknown(opId) {
    const op = this.operations.get(opId);
    if (!op || op.state !== 'DISPATCHED') throw new Error(`outcome_unknown requires DISPATCHED: ${opId}`);
    op.state = 'OUTCOME_UNKNOWN';
    this.transitionReservation(op.reservationId, 'UNKNOWN');
    return op;
  }

  // No blind retry: an OUTCOME_UNKNOWN operation must be reconciled first.
  retry(opId) {
    const op = this.operations.get(opId);
    if (!op) throw new Error(`unknown operation ${opId}`);
    if (['SEND_INTENT', 'DISPATCHED', 'OUTCOME_UNKNOWN'].includes(op.state)) {
      throw new Error(`retry requires a reconciled operation: ${opId}`);
    }
    return op;
  }

  reconcile(opId, actualCost) {
    const op = this.operations.get(opId);
    if (!op) throw new Error(`unknown operation ${opId}`);
    if (!['DISPATCHED', 'OUTCOME_UNKNOWN'].includes(op.state)) {
      throw new Error(`reconcile requires DISPATCHED or OUTCOME_UNKNOWN: ${opId}`);
    }
    const r = this.reservations.get(op.reservationId);
    op.actualCost = actualCost;
    op.settled = true;
    if (actualCost > r.amount + r.fee) {
      this.transitionReservation(r.id, 'BREACH');
      op.state = 'RECONCILED_PARTIAL';
      return { op, breach: actualCost - (r.amount + r.fee) };
    }
    if (actualCost < r.amount + r.fee) {
      this.transitionReservation(r.id, 'PART_SETTLED');
    } else {
      this.transitionReservation(r.id, 'SETTLED');
    }
    r.held = actualCost;
    op.state = 'RECONCILED_CLEAN';
    return { op, breach: 0 };
  }

  snapshot() {
    return {
      pools: Object.fromEntries(this.pools),
      reservations: Object.fromEntries(this.reservations),
      operations: Object.fromEntries(this.operations),
      seq: this.seq,
    };
  }
}

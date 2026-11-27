// Phase 3 capability broker prototype. Verification artifact, not production
// code. Authority is rechecked at the last controlled local send boundary and
// revoked unsent actions cannot cross it.

export class Broker {
  constructor(snapshot = null) {
    this.grants = new Map(snapshot ? Object.entries(snapshot.grants) : []);
    this.dispatched = new Set(snapshot?.dispatched ?? []);
    this.seq = snapshot?.seq ?? 0;
  }

  grant({ id, scope, target, authorityVersion, issuedBy }) {
    const record = { id, scope, target, authorityVersion, issuedBy, revoked: false, generation: ++this.seq };
    this.grants.set(id, record);
    return record;
  }

  revoke(id) {
    const grant = this.grants.get(id);
    if (!grant) return null;
    grant.revoked = true;
    grant.generation += 1;
    return grant;
  }

  // The last controlled local boundary. Everything is rechecked here, not at
  // proposal time. Returns a send intent or throws.
  authorise({ grantId, scope, target, authorityVersion, idempotencyKey }) {
    const grant = this.grants.get(grantId);
    if (!grant) throw new Error(`authorise: unknown grant ${grantId}`);
    if (grant.revoked) throw new Error(`authorise: grant ${grantId} revoked`);
    if (grant.scope !== scope) throw new Error(`authorise: scope mismatch`);
    if (grant.target !== target) throw new Error(`authorise: target mismatch`);
    if (grant.authorityVersion !== authorityVersion) throw new Error(`authorise: stale authority`);
    if (this.dispatched.has(idempotencyKey)) {
      return { status: 'ALREADY_DISPATCHED', idempotencyKey };
    }
    return { status: 'SEND_INTENT', idempotencyKey, grantGeneration: grant.generation };
  }

  markDispatched(idempotencyKey) {
    this.dispatched.add(idempotencyKey);
  }

  snapshot() {
    return {
      grants: Object.fromEntries(this.grants),
      dispatched: [...this.dispatched],
      seq: this.seq,
    };
  }
}

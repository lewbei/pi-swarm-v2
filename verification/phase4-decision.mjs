// Phase 4 P03 prototype: decision normalisation, admission and typed outcomes.
// Verification artifact, not production code.

export const OUTCOMES = Object.freeze([
  'DISPATCH', 'DEFER', 'RECOVER', 'REASSESS', 'FINALISE_REQUEST',
  'BLOCKED', 'EXHAUSTED', 'PARTIAL', 'NO_JUSTIFIED_CONTINUATION',
]);

export function normalise(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!raw.actionId || !raw.workKey) return null;
  const estimatedValue = Number(raw.estimatedValue);
  if (!Number.isFinite(estimatedValue)) return null;
  return {
    actionId: raw.actionId,
    workKey: raw.workKey,
    family: raw.family ?? 'default',
    class: raw.class ?? 'productive',
    estimatedValue,
    maximumCost: Number.isFinite(Number(raw.maximumCost)) ? Number(raw.maximumCost) : 0,
    deadline: raw.deadline ?? null,
    reversibility: raw.reversibility ?? 'reversible',
    dependsOn: [...(raw.dependsOn ?? [])],
  };
}

export class DecisionLedger {
  constructor(snapshot = null) {
    this.familyUsed = new Map(snapshot?.familyUsed ? Object.entries(snapshot.familyUsed) : []);
    this.lifetimeUsed = snapshot?.lifetimeUsed ?? 0;
  }

  fits(action, allowance, pool) {
    if (!allowance || !pool) return false;
    if (this.familyUsed.get(action.family) >= allowance.familyLimit) return false;
    if (this.lifetimeUsed >= allowance.lifetimeLimit) return false;
    return action.maximumCost <= pool.remaining;
  }

  admit(action, allowance, pool) {
    if (!this.fits(action, allowance, pool)) return false;
    this.familyUsed.set(action.family, (this.familyUsed.get(action.family) ?? 0) + 1);
    this.lifetimeUsed += 1;
    pool.remaining -= action.maximumCost;
    return true;
  }

  snapshot() {
    return {
      familyUsed: Object.fromEntries(this.familyUsed),
      lifetimeUsed: this.lifetimeUsed,
    };
  }
}

// Finalisation is considered before slot selection. An empty candidate set is
// always reported as a typed outcome, never as objective success.
export function decide({ proposals, ledger, allowance, pool, finalisationEligible = false, externalJobs = 0 }) {
  const actions = proposals.map(normalise).filter(Boolean);
  if (finalisationEligible) {
    return { outcome: 'FINALISE_REQUEST', dispatched: [] };
  }
  if (actions.length === 0) {
    return { outcome: 'NO_JUSTIFIED_CONTINUATION', dispatched: [] };
  }

  const urgent = actions.filter((a) => a.class === 'urgent');
  const sorted = [...urgent, ...actions.filter((a) => a.class !== 'urgent')]
    .sort((a, b) => (b.estimatedValue - a.estimatedValue) || a.actionId.localeCompare(b.actionId));

  const dispatched = [];
  for (const action of sorted) {
    if (action.dependsOn.some((d) => !dispatched.some((a) => a.actionId === d) && !d.startsWith('satisfied:'))) continue;
    if (ledger.admit(action, allowance, pool)) dispatched.push(action);
  }

  if (dispatched.length) return { outcome: 'DISPATCH', dispatched };
  if (externalJobs > 0) return { outcome: 'DEFER', dispatched: [] };
  if (actions.some((a) => a.class === 'mandatory')) return { outcome: 'BLOCKED', dispatched: [] };
  return { outcome: 'NO_JUSTIFIED_CONTINUATION', dispatched: [] };
}

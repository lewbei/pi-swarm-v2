// Phase 3 independent evaluator and acceptance prototype. Verification
// artifact, not production code. A receipt is valid only for the exact
// candidate manifest, criterion, evaluator and protocol it names.

export const RECEIPT_STATUSES = Object.freeze([
  'PASS', 'FAIL', 'INCONCLUSIVE', 'BLOCKED', 'EVALUATOR_ERROR', 'INFRA_ERROR',
]);

export class EvaluatorRegistry {
  constructor(snapshot = null) {
    this.evaluators = new Map(snapshot ? Object.entries(snapshot.evaluators) : []);
  }

  register({ id, version, criterionId, controls, approved }) {
    const key = `${id}@${version}`;
    const entry = { id, version, criterionId, controls: [...controls], approved };
    this.evaluators.set(key, entry);
    return entry;
  }

  resolve(id, version) {
    return this.evaluators.get(`${id}@${version}`) ?? null;
  }

  snapshot() {
    return { evaluators: Object.fromEntries(this.evaluators) };
  }
}

export function validateReceipt(receipt, { registry, manifestHash, criterionId, protocolVersion, dependencyVersions, controlsSealed = true }) {
  if (!RECEIPT_STATUSES.includes(receipt.status)) return { valid: false, reason: 'unknown receipt status' };
  if (receipt.candidateManifestHash !== manifestHash) return { valid: false, reason: 'candidate manifest mismatch' };
  if (receipt.criterionId !== criterionId) return { valid: false, reason: 'criterion mismatch' };
  if (receipt.protocolVersion !== protocolVersion) return { valid: false, reason: 'protocol mismatch' };

  const evaluator = registry.resolve(receipt.evaluatorId, receipt.evaluatorVersion);
  if (!evaluator) return { valid: false, reason: 'unregistered evaluator version' };
  if (!evaluator.approved) return { valid: false, reason: 'evaluator not approved' };
  if (evaluator.criterionId !== criterionId) return { valid: false, reason: 'evaluator not scoped to criterion' };

  for (const [key, value] of Object.entries(dependencyVersions)) {
    if (receipt.dependencyVersions?.[key] !== value) return { valid: false, reason: `dependency ${key} stale` };
  }
  if (controlsSealed && !receipt.controlsValid) return { valid: false, reason: 'controls not valid' };
  if (receipt.status === 'EVALUATOR_ERROR' || receipt.status === 'INFRA_ERROR') {
    return { valid: true, status: receipt.status, reason: 'not a task outcome' };
  }
  return { valid: true, status: receipt.status, reason: 'applicable' };
}

// All checks and the promotion write share one serialisation point. There is
// no mayPromote boolean followed by an unguarded later write.
export function evaluateAcceptanceAndCommit({ manifest, receipts, registry, context, commit }) {
  const blockers = [];
  if (!context.authorised) return { status: 'BLOCKED', blockers: ['authority not current'] };
  if (!manifest?.required?.length) return { status: 'BLOCKED', blockers: ['empty requirement manifest'] };

  if (manifest.unresolved?.length) blockers.push(...manifest.unresolved.map((c) => `unresolved:${c}`));

  for (const criterion of manifest.required) {
    const applicable = receipts
      .map((r) => validateReceipt(r, { registry, ...context, criterionId: criterion }))
      .filter((v) => v.valid && ['PASS', 'FAIL', 'INCONCLUSIVE', 'BLOCKED'].includes(v.status));
    if (applicable.length === 0) {
      blockers.push(`no applicable receipt for ${criterion}`);
      continue;
    }
    if (applicable.some((v) => v.status === 'FAIL')) blockers.push(`failed:${criterion}`);
    if (applicable.some((v) => v.status === 'INCONCLUSIVE')) blockers.push(`inconclusive:${criterion}`);
    if (applicable.some((v) => v.status === 'BLOCKED')) blockers.push(`blocked:${criterion}`);
    if (!applicable.some((v) => v.status === 'PASS')) blockers.push(`no pass:${criterion}`);
  }

  if (blockers.length) return { status: blockers.some((b) => b.startsWith('inconclusive') || b.startsWith('blocked')) ? 'INCONCLUSIVE' : 'FAIL', blockers };

  const result = commit({
    manifestHash: manifest.hash,
    candidateManifestHash: context.manifestHash,
    protocolVersion: context.protocolVersion,
    dependencyVersions: context.dependencyVersions,
    evaluatorVersions: receipts.map((r) => `${r.evaluatorId}@${r.evaluatorVersion}`),
  });
  return { status: 'PASS', blockers: [], committed: result };
}

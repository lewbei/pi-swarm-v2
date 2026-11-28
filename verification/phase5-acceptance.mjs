// Phase 5 prototype: project statuses, transition guards and user receipt.
// Verification artifact, not production code.

export const STATUSES = Object.freeze([
  'VERIFIED_COMPLETE', 'PARTIAL', 'BLOCKED', 'WAITING', 'UNRESOLVED', 'FAILED',
]);

export function projectStatus({ manifest, receipts, readyActions, evidence }) {
  const required = manifest?.required ?? [];
  if (!required.length) return 'UNRESOLVED';
  const satisfied = required.filter((id) => receipts.some((r) => r.criterionId === id && r.status === 'PASS' && r.current));
  if (satisfied.length === required.length) return 'VERIFIED_COMPLETE';

  const blocked = required.some((id) => receipts.some((r) => r.criterionId === id && r.status === 'BLOCKED'));
  if (blocked) return 'BLOCKED';

  const inconclusive = receipts.some((r) => ['INCONCLUSIVE', 'EVALUATOR_ERROR', 'INFRA_ERROR'].includes(r.status));
  if (inconclusive) return 'UNRESOLVED';

  // WAITING is not completion; no ready action is not evidence of infeasibility.
  if (!readyActions.length) return 'WAITING';
  return 'PARTIAL';
}

export function transitionGuard(from, to) {
  if (to === 'VERIFIED_COMPLETE' && from !== 'VERIFIED_COMPLETE') {
    // Only a current, complete mandatory set can reach VERIFIED_COMPLETE;
    // checked by projectStatus, not by the label alone.
    return { allowed: false, reason: 'VERIFIED_COMPLETE requires current complete mandatory evidence' };
  }
  if (from === 'WAITING' && to === 'FAILED') {
    return { allowed: false, reason: 'no ready action is not infeasibility' };
  }
  return { allowed: true };
}

export function userReceipt({ manifest, receipts, artifacts, status }) {
  const verified = receipts.filter((r) => r.status === 'PASS' && r.current).map((r) => r.criterionId);
  const unverified = (manifest?.required ?? []).filter((c) => !verified.includes(c));
  const blockedCriteria = receipts.filter((r) => r.status === 'BLOCKED').map((r) => r.criterionId);
  return Object.freeze({
    status,
    verifiedClaims: Object.freeze([...new Set(verified)]),
    unverifiedClaims: Object.freeze([...new Set(unverified)]),
    blockedCriteria: Object.freeze([...new Set(blockedCriteria)]),
    artifactManifest: Object.freeze([...artifacts]),
  });
}

export function domainAdapter({ name, outcome, evidencePresent }) {
  if (!evidencePresent) return { domain: name, status: 'UNRESOLVED', truthful: true };
  return { domain: name, status: outcome, truthful: ['PASS', 'PARTIAL', 'BLOCKED', 'FAIL'].includes(outcome) };
}

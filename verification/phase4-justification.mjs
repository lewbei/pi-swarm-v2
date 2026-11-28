// Phase 4 P02 prototype: grounded justification as a least grounded fixed
// point, plus atomic invalidation fencing. Verification artifact, not
// production code.

export function groundedSupport(snapshot) {
  const evidence = snapshot.evidence ?? new Map();
  const claims = snapshot.claims ?? new Map();
  const approvedRoots = snapshot.approvedRoots ?? [];
  const grounded = new Set();

  for (const id of approvedRoots) {
    const node = evidence.get(id) ?? claims.get(id);
    if (node?.current) grounded.add(id);
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const claim of claims.values()) {
      if (grounded.has(claim.id)) continue;
      if (claim.current === false) continue;
      const premises = claim.premises ?? [];
      if (premises.length === 0) continue;
      if (!premises.every((p) => grounded.has(p))) continue;
      if (!claim.inferenceRule) continue;
      grounded.add(claim.id);
      changed = true;
    }
  }
  return grounded;
}

export function invalidate({ snapshot, ref, reason, trustedEvent, epoch }) {
  if (!trustedEvent?.authoritative) throw new Error('invalidation requires a trusted event');
  const evidence = snapshot.evidence ?? new Map();
  const claims = snapshot.claims ?? new Map();
  const node = evidence.get(ref) ?? claims.get(ref);
  if (!node) throw new Error(`unknown evidence ref ${ref}`);

  node.current = false;
  node.invalidatedAt = epoch;
  node.invalidatedBy = trustedEvent.id;
  node.reason = reason;

  const dirty = new Set([ref]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const claim of claims.values()) {
      if (dirty.has(claim.id)) continue;
      if ((claim.premises ?? []).some((p) => dirty.has(p))) {
        dirty.add(claim.id);
        changed = true;
      }
    }
  }

  for (const id of dirty) {
    const claim = claims.get(id);
    if (claim) {
      claim.current = false;
      claim.dirty = true;
      claim.epoch = epoch;
    }
  }
  return { invalidated: ref, dirty: [...dirty], epoch };
}

export function acceptanceFenced(snapshot) {
  for (const claim of (snapshot.claims ?? new Map()).values()) {
    if (claim.dirty) return true;
  }
  return false;
}

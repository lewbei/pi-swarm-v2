// Phase 4 P01 prototype: authority-derived requirement manifest. Verification
// artifact, not production code. A producer cannot supply or widen the set of
// mandatory criteria.

export class ManifestError extends Error {
  constructor(reason) {
    super(reason);
    this.name = 'ManifestError';
  }
}

export function compileManifest({ contract, authority, producerCriteria = [] }) {
  if (!authority?.authorised) throw new ManifestError('authority not current');
  if (!contract?.originalRequestRef) throw new ManifestError('original request not bound');

  const authoritative = authority.requiredCriteria;
  if (!Array.isArray(authoritative) || authoritative.length === 0) {
    throw new ManifestError('empty authoritative mapping never yields verified acceptance');
  }

  const ids = authoritative.map((c) => c.id);
  if (new Set(ids).size !== ids.length) throw new ManifestError('duplicate criterion id');

  const unresolved = authoritative.filter((c) => !c.observable || !c.owner).map((c) => c.id);
  const required = authoritative.map((c) => c.id);

  // Producer-supplied criteria are advisory only; they never enter required.
  return Object.freeze({
    originalRequestRef: contract.originalRequestRef,
    required: Object.freeze(required),
    excluded: Object.freeze(authority.excluded ?? []),
    unresolved: Object.freeze(unresolved),
    producerSuggestions: Object.freeze([...producerCriteria]),
    binding: Object.freeze({
      candidate: authority.candidateManifestHash ?? null,
      protocol: authority.protocolVersion ?? null,
      environment: authority.environmentVersion ?? null,
      dependencies: Object.freeze({ ...(authority.dependencyVersions ?? {}) }),
      intent: authority.intent ?? null,
    }),
  });
}

export function manifestAllowsAcceptance(manifest) {
  if (!manifest?.required?.length) return false;
  if (manifest.unresolved?.length) return false;
  return true;
}

// Phase 6 prototype: capability registry, experimental contract, claims ledger
// and coverage lints. Verification artifact, not production code.

export const ARMS = Object.freeze(['S', 'I', 'H', 'P', 'P+', 'A']);
export const RESOURCE_DIMENSIONS = Object.freeze([
  'inputTokens', 'outputTokens', 'modelIdentity', 'modelSettings', 'wallClockMs',
  'toolAccess', 'toolCalls', 'experimentCompute', 'verificationWork', 'retries',
  'coordination', 'recovery', 'equalAdaptationBudget', 'amortisedLearningCost',
]);

export const CLAIM_RANK = Object.freeze({
  PROPOSED: 0,
  UNRESOLVED: 0,
  DEVELOPMENT_TESTED: 1,
  LIVE_OBSERVED: 2,
  COMPARATIVE_SUPPORTED_IN_SCOPE: 3,
  TRANSFER_SUPPORTED_IN_SCOPE: 4,
  CONTRADICTED_IN_SCOPE: 0,
});

const EVIDENCE_RANK = Object.freeze({
  none: 0, contract: 1, live_single_arm: 2, matched_live: 2, sealed_pair: 3, sealed_transfer: 4,
});

export class CapabilityRegistry {
  constructor() {
    this.active = new Map();
    this.proposals = [];
  }

  publish({ id, version, definition, evaluatorVersion }) {
    this.active.set(id, { id, version, definition, evaluatorVersion, frozen: true });
  }

  propose(id, definition) {
    this.proposals.push({ id, definition });
  }

  resolve(id) {
    return this.active.get(id) ?? null;
  }
}

export function experimentalContract({ taskId, artifacts, roster, resourceVector, privateLabels, evidenceRecords }) {
  if (!Array.isArray(artifacts) || artifacts.length !== 3) {
    return { valid: false, reason: 'three independent artifacts required' };
  }
  if (new Set(artifacts).size !== 3) return { valid: false, reason: 'artifacts are not independent' };
  if (!roster?.frozen || !roster.tasks?.includes(taskId)) return { valid: false, reason: 'task not in frozen roster' };
  const missing = RESOURCE_DIMENSIONS.filter((d) => resourceVector[d] === undefined);
  if (missing.length) return { valid: false, reason: `resource vector missing: ${missing.join(',')}` };
  if (!privateLabels?.sealed) return { valid: false, reason: 'private labels not sealed' };
  if (!Array.isArray(evidenceRecords) || evidenceRecords.length < artifacts.length) {
    return { valid: false, reason: 'incomplete evidence records' };
  }
  return { valid: true, arms: [...ARMS], sharedEvaluator: roster.sharedEvaluator };
}

export function accountFailure({ status, matched, uncertaintyRange }) {
  if (!matched) return { causal: false, label: 'NON_CAUSAL_UNMATCHED' };
  return {
    causal: true,
    label: status === 'FAIL' ? 'FAILED_IN_SCOPE' : 'OBSERVED_IN_SCOPE',
    uncertaintyRange: uncertaintyRange ?? [0, 1],
  };
}

export function claimsLedgerLint(rows) {
  const failures = [];
  for (const row of rows) {
    const rank = CLAIM_RANK[row.status];
    if (rank === undefined) { failures.push(`${row.claim}: unknown status ${row.status}`); continue; }
    const evidence = EVIDENCE_RANK[row.evidenceLevel] ?? 0;
    if (rank > evidence) failures.push(`${row.claim}: status ${row.status} exceeds evidence ${row.evidenceLevel}`);
    if (row.matched === false && ['COMPARATIVE_SUPPORTED_IN_SCOPE', 'TRANSFER_SUPPORTED_IN_SCOPE'].includes(row.status)) {
      failures.push(`${row.claim}: unmatched comparison cannot support a causal status`);
    }
  }
  return { ok: failures.length === 0, failures };
}

export function coverageLint(map) {
  const failures = [];
  const groups = {
    patches: ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08'],
    layers: ['V0', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9'],
    capabilities: Array.from({ length: 23 }, (_, i) => `C${String(i + 1).padStart(2, '0')}`),
    arms: [...ARMS],
    invariants: Array.from({ length: 21 }, (_, i) => `I${String(i + 1).padStart(2, '0')}`),
  };
  for (const [group, ids] of Object.entries(groups)) {
    for (const id of ids) {
      const cell = map[group]?.[id];
      if (!cell) failures.push(`${group}.${id}: missing`);
      else if (!cell.implementation && !cell.scopedOmission) failures.push(`${group}.${id}: neither implementation nor scoped omission`);
    }
  }
  return { ok: failures.length === 0, failures };
}

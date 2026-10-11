// Merge copies only when immutable record identity or an explicit saved
// message/tool identity supports it. Ambiguous source occurrences stay distinct.
export function bindDisclosureState(details, state, key, defaultOpen = false) {
  details.open = state.has(key) ? state.get(key) : Boolean(defaultOpen);
  details.dataset.disclosureKey = key;
  details.addEventListener("toggle", () => state.set(key, details.open));
  return details;
}

export function attemptDisclosureIdentity(attempt, duplicateIndex = 0) {
  return [attempt.treeId ?? null, attempt.branchId ?? null, attempt.revisionId ?? null, attempt.role ?? null,
    attempt.scope ?? null, attempt.attempt ?? null, attempt.label ?? null, attempt.startedAt ?? null, duplicateIndex];
}

export function mergeConversationRecords(records) {
  const byId = new Map(), merged = new Map();
  for (const record of records) {
    const recordIdentity = JSON.stringify([record.contextKey ?? null, record.id]);
    if (byId.has(recordIdentity)) {
      const existing = byId.get(recordIdentity);
      if (!existing.provenances.some(source => JSON.stringify(source) === JSON.stringify(record.provenance))) existing.provenances.push(record.provenance);
      continue;
    }
    const explicit = record.messageId ?? record.toolCallId ?? null;
    const key = explicit === null ? recordIdentity
      : JSON.stringify([record.contextKey ?? null, record.kind, explicit, record.fingerprint]);
    const existing = merged.get(key);
    if (existing) {
      if (!existing.provenances.some(source => JSON.stringify(source) === JSON.stringify(record.provenance))) existing.provenances.push(record.provenance);
      byId.set(recordIdentity, existing);
    } else {
      const item = { ...record, provenances: [record.provenance] };
      merged.set(key, item); byId.set(recordIdentity, item);
    }
  }
  return [...merged.values()].sort((a, b) => {
    const aTime = a.at ? Date.parse(a.at) : NaN, bTime = b.at ? Date.parse(b.at) : NaN;
    if (Number.isFinite(aTime) !== Number.isFinite(bTime)) return Number.isFinite(aTime) ? -1 : 1;
    if (Number.isFinite(aTime) && aTime !== bTime) return aTime - bTime;
    return 0;
  });
}

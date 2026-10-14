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

/**
 * Normalizes branch ID into canonical string ("1", "2", "3", "4") or null.
 */
function normalizeBranch(id) {
  if (id === null || id === undefined) return null;
  const str = String(id).trim().toLowerCase();
  const map = { a: "1", b: "2", c: "3", d: "4", "branch-a": "1", "branch-b": "2", "branch-c": "3", "branch-d": "4" };
  if (str in map) return map[str];
  const m = str.match(/^(?:branch[-_\s]*|b)?([1-4])$/i);
  return m ? m[1] : null;
}

/**
 * Checks if a conversation record matches given filters.
 *
 * @param {object} record - Conversation record or message
 * @param {object} [filters={}]
 * @param {string} [filters.query=""] - Substring text to search (case-insensitive)
 * @param {string} [filters.role=""] - Role to filter by ("planner", "worker", "verifier")
 * @param {string} [filters.branchId=""] - Branch ID to filter by
 * @returns {boolean} True if record matches all active filters
 */
export function matchesConversationFilter(record, { query = "", role = "", branchId = "" } = {}) {
  if (!record || typeof record !== "object") return false;

  // 1. Role filter
  if (role) {
    const targetRole = String(role).trim().toLowerCase();
    const recordRole = String(record.role ?? record.category ?? record.kind ?? "").trim().toLowerCase();
    if (!recordRole || (!recordRole.includes(targetRole) && !targetRole.includes(recordRole))) {
      return false;
    }
  }

  // 2. Branch filter
  if (branchId) {
    const targetCanonical = normalizeBranch(branchId);
    const recordCanonical = normalizeBranch(record.branchId ?? record.branch ?? record.arm);
    if (targetCanonical && recordCanonical) {
      if (targetCanonical !== recordCanonical) return false;
    } else if (branchId) {
      const targetStr = String(branchId).trim().toLowerCase();
      const recordStr = String(record.branchId ?? "").trim().toLowerCase();
      if (recordStr !== targetStr) return false;
    }
  }

  // 3. Text query filter
  if (query) {
    const q = String(query).trim().toLowerCase();
    if (q) {
      const textsToSearch = [
        record.text,
        record.content,
        typeof record.value === "string" ? record.value : record.value?.content,
        record.value?.text,
        record.summary,
        record.label,
        record.name,
        record.role,
        record.kind,
        record.agent,
        record.branchId,
        record.revisionId,
        record.toolName,
        record.toolCall?.name,
        typeof record.toolOutcome?.output === "string" ? record.toolOutcome.output : null,
      ].filter(Boolean).map(t => String(t).toLowerCase());

      const matchesQuery = textsToSearch.some(t => t.includes(q));
      if (!matchesQuery) return false;
    }
  }

  return true;
}

/**
 * Filters an array of conversation records by text query, role, and branch.
 *
 * @param {Array} records - Array of conversation records
 * @param {object} filters - { query, role, branchId }
 * @returns {Array} Filtered records
 */
export function filterConversationRecords(records = [], filters = {}) {
  if (!Array.isArray(records)) return [];
  if (!filters.query && !filters.role && !filters.branchId) return records;
  return records.filter(record => matchesConversationFilter(record, filters));
}

/**
 * Determines whether the conversation view should auto-scroll to follow live updates.
 *
 * @param {object} options
 * @param {boolean} [options.userHasScrolledUp=false] - Whether user has explicitly scrolled away from bottom
 * @param {boolean} [options.followToggleChecked=true] - UI toggle state
 * @returns {boolean} True if UI should auto-scroll
 */
export function shouldAutoFollow({ userHasScrolledUp = false, followToggleChecked = true } = {}) {
  return Boolean(followToggleChecked && !userHasScrolledUp);
}

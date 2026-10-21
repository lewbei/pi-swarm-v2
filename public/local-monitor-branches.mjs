/**
 * local-monitor-branches.mjs
 * 
 * Pure ESM module for 4-Branch comparison data modeling, verdict formatting,
 * semantic HTML card rendering, and revision diff computation.
 * 
 * Zero external dependencies. Compatible with modern browsers and Node.js test runner.
 */

export const CANONICAL_BRANCH_IDS = ["1", "2", "3", "4"];

export const BRANCH_NAME_MAP = {
  "1": "Branch 1",
  "2": "Branch 2",
  "3": "Branch 3",
  "4": "Branch 4"
};

/**
 * Escapes unsafe HTML characters to prevent XSS.
 * @param {any} str 
 * @returns {string}
 */
export function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Normalizes any branch identifier ("1", 1, "branch-1", "branch_2", "b4", "BRANCH-4", etc.) to canonical format ("1", "2", "3", "4").
 * @param {string|number|any} id 
 * @returns {string|null}
 */
export function normalizeBranchId(id) {
  if (id === null || id === undefined) return null;
  if (typeof id === "object") return null;
  const s = String(id).trim();
  if (!s) return null;

  const mNum = s.match(/^(?:branch[-_\s]*|b)?([1-4])$/i);
  if (mNum) return mNum[1];

  const mLetter = s.match(/^(?:branch[-_\s]*|b)?([a-d])$/i);
  if (mLetter) {
    const code = mLetter[1].toLowerCase().charCodeAt(0) - 96;
    return String(code);
  }

  return null;
}

/**
 * Formats a verdict into decision badges, blocker lists, and evidence snippets.
 * @param {string|object|null} verdict 
 * @returns {object}
 */
export function formatVerdictSummary(verdict) {
  if (verdict === null || verdict === undefined) {
    return {
      status: "unknown",
      summary: "Undecided",
      label: "Undecided",
      badgeClass: "status-badge status-unknown",
      blocker: null,
      blockers: [],
      blockerCount: 0,
      evidenceSnippet: "",
      rawEvidence: "",
      protocolFailure: false,
      raw: null
    };
  }

  if (typeof verdict === "string") {
    const s = verdict.trim();
    const upper = s.toUpperCase();
    let status = "unknown";
    if (["PASS", "PASSED", "ACCEPT", "ACCEPTED", "SUCCEEDED", "VERIFIED", "SOLVED"].includes(upper) || upper.startsWith("PASS")) {
      status = "pass";
    } else if (["FAIL", "FAILED", "REJECT", "REJECTED"].includes(upper) || upper.startsWith("FAIL") || upper.includes("ERROR")) {
      status = "fail";
    } else if (upper.includes("BLOCKED")) {
      status = "blocked";
    }
    const badgeClass = `status-badge status-${status}`;
    return {
      status,
      summary: s || "Undecided",
      label: s || "Undecided",
      badgeClass,
      blocker: status === "fail" || status === "blocked" ? s : null,
      blockers: status === "fail" || status === "blocked" ? [s] : [],
      blockerCount: status === "fail" || status === "blocked" ? 1 : 0,
      evidenceSnippet: "",
      rawEvidence: "",
      protocolFailure: false,
      raw: verdict
    };
  }

  const rawStatus = String(verdict.status || verdict.decision || "").trim().toUpperCase();
  let status = "unknown";
  if (rawStatus === "BLOCKED" || verdict.blocked) {
    status = "blocked";
  } else if (verdict.passed === true || ["PASS", "PASSED", "ACCEPT", "ACCEPTED", "SUCCEEDED", "VERIFIED", "SOLVED"].includes(rawStatus)) {
    status = "pass";
  } else if (verdict.passed === false || ["FAIL", "FAILED", "REJECT", "REJECTED"].includes(rawStatus) || verdict.blocker) {
    status = "fail";
  } else if (rawStatus) {
    status = rawStatus.toLowerCase();
  }

  const blockers = Array.isArray(verdict.blockers)
    ? verdict.blockers.map(b => (typeof b === "string" ? b : JSON.stringify(b)))
    : (verdict.blocker ? [String(verdict.blocker)] : []);
  const blocker = verdict.blocker || (blockers.length > 0 ? blockers[0] : null);

  const parts = [];
  if (status === "pass") {
    parts.push("PASS");
    if (verdict.score != null) parts.push(`Score: ${verdict.score}`);
    if (verdict.testsPassed != null) parts.push(`${verdict.testsPassed} passed`);
    if (verdict.testsFailed != null && verdict.testsFailed > 0) parts.push(`${verdict.testsFailed} failed`);
    if (verdict.reason) parts.push(verdict.reason);
  } else if (status === "fail") {
    parts.push("FAIL");
    if (blocker) parts.push(blocker);
    if (verdict.reason && verdict.reason !== blocker) parts.push(verdict.reason);
    if (verdict.testsFailed != null) parts.push(`${verdict.testsFailed} failed`);
  } else if (status === "blocked") {
    parts.push("BLOCKED");
    if (blocker) parts.push(blocker);
  } else {
    parts.push(rawStatus || "Undecided");
    if (verdict.reason) parts.push(verdict.reason);
  }

  const summary = parts.join(" - ") || "Undecided";
  const evidence = typeof verdict.evidence === "string" ? verdict.evidence : (verdict.evidence ? JSON.stringify(verdict.evidence) : "");
  const evidenceSnippet = evidence.length > 200 ? evidence.slice(0, 197) + "..." : evidence;

  return {
    status,
    summary,
    label: status.toUpperCase(),
    badgeClass: `status-badge status-${status}`,
    blocker,
    blockers,
    blockerCount: blockers.length,
    evidenceSnippet,
    rawEvidence: evidence,
    protocolFailure: Boolean(verdict.protocolFailure),
    raw: verdict
  };
}

/**
 * Extracts champion branch ID and rationale from arbitrary snapshot formats.
 * @param {object} snapshot 
 * @returns {{ branch: string|null, championBranchId: string|null, isChampion: boolean, confidence: number|null, reason: string|null, rationale: string|null, selectionRationale: string|null }}
 */
export function extractChampionInfo(snapshot) {
  let rawBranch = null;
  let rawTreeId = null;
  let rawRevisionId = null;
  let confidence = null;
  let reason = null;

  if (snapshot?.champion) {
    if (typeof snapshot.champion === "string") {
      rawBranch = snapshot.champion;
    } else {
      rawBranch = snapshot.champion.branch ?? snapshot.champion.winner ?? snapshot.champion.branchId ?? snapshot.champion.id ?? null;
      rawTreeId = snapshot.champion.treeId ?? null;
      rawRevisionId = snapshot.champion.revisionId ?? null;
      confidence = snapshot.champion.confidence ?? null;
      reason = snapshot.champion.reason ?? snapshot.champion.rationale ?? null;
    }
  } else if (snapshot?.projectedChampion) {
    rawBranch = snapshot.projectedChampion.winner ?? snapshot.projectedChampion.branch ?? snapshot.projectedChampion.branchId ?? null;
    rawTreeId = snapshot.projectedChampion.treeId ?? null;
    rawRevisionId = snapshot.projectedChampion.revisionId ?? null;
    confidence = snapshot.projectedChampion.confidence ?? null;
    reason = snapshot.projectedChampion.reason ?? snapshot.projectedChampion.notes ?? null;
  } else if (snapshot?.championBranchId) {
    rawBranch = snapshot.championBranchId;
    rawTreeId = snapshot.championTreeId ?? null;
    rawRevisionId = snapshot.championRevisionId ?? null;
  } else if (snapshot?.run?.champion) {
    if (typeof snapshot.run.champion === "string") {
      rawBranch = snapshot.run.champion;
    } else {
      rawBranch = snapshot.run.champion.branch ?? snapshot.run.champion.winner ?? snapshot.run.champion.branchId ?? snapshot.run.champion.id ?? null;
      rawTreeId = snapshot.run.champion.treeId ?? null;
      rawRevisionId = snapshot.run.champion.revisionId ?? null;
      confidence = snapshot.run.champion.confidence ?? null;
      reason = snapshot.run.champion.reason ?? snapshot.run.champion.rationale ?? null;
    }
  } else if (Array.isArray(snapshot?.checks)) {
    const winnerCheck = snapshot.checks.find(c => c.winner);
    if (winnerCheck) {
      rawBranch = winnerCheck.branch ?? winnerCheck.branchId ?? null;
      rawTreeId = winnerCheck.treeId ?? null;
      rawRevisionId = winnerCheck.revisionId ?? null;
      reason = winnerCheck.reason ?? null;
    }
  }

  if (!rawBranch) {
    const trees = snapshot?.trees || snapshot?.run?.trees;
    if (Array.isArray(trees)) {
      for (const tree of trees) {
        if (tree?.champion) {
          rawBranch = typeof tree.champion === "string" ? tree.champion : (tree.champion.branch ?? tree.champion.winner ?? tree.champion.branchId ?? tree.champion.id);
          rawTreeId = rawTreeId || tree.treeId || tree.id || null;
          rawRevisionId = rawRevisionId || tree.champion.revisionId || null;
          reason = reason || tree.champion.reason || tree.champion.rationale || null;
          confidence = confidence ?? tree.champion.confidence ?? null;
          break;
        }
      }
      if (!rawBranch) {
        const repCand = snapshot?.run?.verifiedCandidates?.[0]
          || trees.flatMap(t => Array.isArray(t?.verifiedCandidates) ? t.verifiedCandidates : [])[0]
          || null;
        if (repCand) {
          rawBranch = repCand.branchId ?? repCand.branch ?? null;
          rawTreeId = rawTreeId || repCand.treeId || null;
          rawRevisionId = rawRevisionId || repCand.revisionId || null;
          reason = reason || "Verified candidate pool representative (multiple branches passed checks + review)";
        }
      }
    }
  }

  const normalized = normalizeBranchId(rawBranch);
  const isChampion = Boolean(normalized !== null);

  return {
    branch: normalized,
    championBranchId: normalized,
    treeId: rawTreeId,
    revisionId: rawRevisionId,
    isChampion,
    confidence,
    reason,
    rationale: reason,
    selectionRationale: reason
  };
}

/**
 * Extracts branch objects from various snapshot formats.
 * @param {object} snapshot 
 * @returns {Array}
 */
export function extractBranchesFromSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return [];
  const srcBranches = snapshot.branches ?? snapshot.run?.branches;
  if (Array.isArray(srcBranches)) {
    if (srcBranches.length > 0 && Array.isArray(srcBranches[0]?.branches)) {
      return srcBranches.flatMap((tree, treeIdx) =>
        (tree.branches || []).map(branch => ({
          treeId: tree.treeId ?? tree.id ?? `T${treeIdx + 1}`,
          treeIndex: treeIdx,
          ...branch
        }))
      );
    }
    return srcBranches;
  }
  if (srcBranches && typeof srcBranches === "object") {
    return Object.entries(srcBranches).map(([key, val]) => ({
      branchId: key,
      ...(typeof val === "object" && val !== null ? val : { status: val })
    }));
  }
  const trees = snapshot.trees ?? snapshot.run?.trees;
  if (Array.isArray(trees)) {
    return trees.flatMap((t, treeIdx) =>
      (t.branches || []).map(branch => ({
        treeId: t.treeId ?? t.id ?? `T${treeIdx + 1}`,
        treeIndex: treeIdx,
        ...branch
      }))
    );
  }
  return [];
}

/**
 * Builds normalized 4-branch comparison model from snapshot.
 * Guarantees exactly 4 canonical branches in fixed order [1, 2, 3, 4].
 * @param {object} snapshot 
 * @param {object} [options]
 * @returns {object}
 */
export function buildBranchComparisonModel(snapshot, options = {}) {
  const champInfo = extractChampionInfo(snapshot);
  const rawBranches = extractBranchesFromSnapshot(snapshot);

  const treeIds = [];
  for (const raw of rawBranches) {
    if (raw.treeId && !treeIds.includes(raw.treeId)) {
      treeIds.push(raw.treeId);
    }
  }
  const rawTreesList = Array.isArray(snapshot?.run?.trees)
    ? snapshot.run.trees
    : (Array.isArray(snapshot?.trees)
        ? snapshot.trees
        : (Array.isArray(snapshot?.branches) && snapshot.branches.length > 0 && Array.isArray(snapshot.branches[0]?.branches)
            ? snapshot.branches
            : []));
  for (const t of rawTreesList) {
    const tid = t?.treeId ?? t?.id ?? null;
    if (tid && !treeIds.includes(tid)) treeIds.push(tid);
  }

  const requestedTreeId = options?.treeId ? String(options.treeId) : null;
  const selectedTreeId = requestedTreeId && treeIds.includes(requestedTreeId)
    ? requestedTreeId
    : (treeIds.at(-1) ?? null);

  function extractRevisionFindingText(rev) {
    if (!rev || typeof rev !== "object") return null;
    const stdout = rev.checks?.stdout;
    if (typeof stdout === "string" && stdout.trim()) {
      const trimmed = stdout.trim();
      if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
        try {
          const parsed = JSON.parse(trimmed);
          if (typeof parsed?.message === "string" && parsed.message.trim()) return parsed.message.trim();
          if (typeof parsed?.summary === "string" && parsed.summary.trim()) return parsed.summary.trim();
        } catch { /* fall through */ }
      }
      const lines = stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const ce = lines.find(l => /^(?:FAIL\s+on\s+(?:PUBLIC|PRIVATE|HIDDEN)|COUNTEREXAMPLE|TimeLimitExceeded)/i.test(l));
      if (ce) return ce;
      const fl = lines.find(l => /^(?:FAIL|BLOCKED|SyntaxError|IndentationError|RuntimeError|TypeError|ValueError|ZeroDivisionError|IndexError|KeyError|RecursionError)\b/i.test(l));
      if (fl) return fl;
    }
    if (typeof rev.checks?.summary === "string" && rev.checks.summary.trim()) {
      return rev.checks.summary.trim();
    }
    if (typeof rev.diagnosis === "string" && rev.diagnosis.trim()) {
      const lines = rev.diagnosis.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const ce = lines.find(l => /^(?:FAIL\s+on\s+(?:PUBLIC|PRIVATE|HIDDEN)|COUNTEREXAMPLE|TimeLimitExceeded)/i.test(l));
      if (ce) return ce;
      return lines[0] || rev.diagnosis.trim();
    }
    if (rev.diagnosis && typeof rev.diagnosis === "object") {
      const parts = [
        rev.diagnosis.summary,
        ...(Array.isArray(rev.diagnosis.failures) ? rev.diagnosis.failures : []),
      ].filter(Boolean);
      if (parts.length > 0) return parts.join(" · ");
    }
    return null;
  }

  function parseDiagnosticsFromSection(sectionText) {
    if (typeof sectionText !== "string" || !sectionText.trim()) return [];
    const items = [];
    for (const rawLine of sectionText.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line.startsWith("- ")) continue;
      const m = line.match(/^-\s*\[([^\]]+)\]\s*(.+)$/);
      const tagOrId = m ? m[1].trim() : null;
      let body = m ? m[2].trim() : line.slice(2).trim();
      if (body.startsWith('"') && body.endsWith('"')) {
        try { body = JSON.parse(body); } catch { body = body.slice(1, -1); }
      }
      const revMatch = body.match(/^(T\d+)\/(([A-D]|B[1-4])(\d+)?)\s+CHECKS\s+(PASS|FAIL)\s*(?:\(exit\s+(-?\d+)\))?[^:]*:\s*(.+)$/is);
      if (revMatch) {
        const [, tId, revId, bPrefix, , chkSt, exitStr, summaryRest] = revMatch;
        items.push({
          id: tagOrId,
          treeId: tId,
          branchId: bPrefix,
          revisionId: revId,
          checkStatus: chkSt.toUpperCase(),
          exitCode: exitStr !== undefined ? Number(exitStr) : null,
          summary: summaryRest.trim(),
        });
      } else {
        items.push({
          id: tagOrId,
          treeId: null,
          branchId: null,
          revisionId: null,
          checkStatus: "FAIL",
          exitCode: null,
          summary: body,
        });
      }
    }
    return items;
  }

  function synthesizeTreeInheritedMemory(treeObj, tid, idx) {
    const priorTrees = rawTreesList.slice(0, idx);
    const fromTrees = priorTrees.map((t, pIdx) => String(t?.treeId ?? t?.id ?? `T${pIdx + 1}`));
    const synthesizedPriorTreePlans = [];
    const priorOutcomes = [];
    for (const [pIdx, prevTree] of priorTrees.entries()) {
      const pTreeId = String(prevTree?.treeId ?? prevTree?.id ?? `T${pIdx + 1}`);
      const distinctCheckFailures = [];
      for (const prevBranch of Array.isArray(prevTree?.branches) ? prevTree.branches : []) {
        const pBranchId = prevBranch?.id ?? prevBranch?.branchId ?? null;
        const revs = Array.isArray(prevBranch?.revisions) ? prevBranch.revisions : [];
        const terminal = revs.at(-1) ?? null;
        const blocker = Array.isArray(terminal?.verdict?.blockers) && terminal.verdict.blockers.length > 0
          ? String(terminal.verdict.blockers[0])
          : null;
        const checkFinding = extractRevisionFindingText(terminal || revs[0]);
        if (checkFinding && !distinctCheckFailures.includes(checkFinding) && distinctCheckFailures.length < 6) {
          distinctCheckFailures.push(checkFinding);
        }
        priorOutcomes.push({
          treeId: pTreeId,
          branchId: pBranchId ? String(pBranchId) : null,
          status: String(prevBranch?.status ?? "unknown"),
          terminalRevisionId: terminal?.id ?? terminal?.revisionId ?? prevBranch?.terminalRevisionId ?? null,
          checkStatus: terminal?.checks?.status ?? terminal?.checkStatus ?? null,
          verifierDecision: terminal?.verdict?.decision ?? null,
          checkFinding,
          blocker,
        });
      }
      if (prevTree?.plan && typeof prevTree.plan === "object") {
        synthesizedPriorTreePlans.push({
          treeId: pTreeId,
          status: String(prevTree?.status ?? "unknown"),
          summary: prevTree.plan.summary ?? null,
          strategy: prevTree.plan.strategy ?? null,
          instruction: prevTree.plan.instruction ?? null,
          focus: prevTree.plan.focus ?? null,
          distinctCheckFailures,
        });
      }
    }
    if (treeObj?.inheritedMemory && typeof treeObj.inheritedMemory === "object") {
      return {
        ...treeObj.inheritedMemory,
        priorTreePlanCount: treeObj.inheritedMemory.priorTreePlanCount ?? synthesizedPriorTreePlans.length,
        priorTreePlans: Array.isArray(treeObj.inheritedMemory.priorTreePlans)
          ? treeObj.inheritedMemory.priorTreePlans
          : synthesizedPriorTreePlans,
      };
    }
    const memorySection = treeObj?.memorySection ?? null;
    const memoryReceipt = treeObj?.memoryReceipt ?? null;
    const suppliedDiagnostics = parseDiagnosticsFromSection(memorySection);
    const priorTreePlanCount = memoryReceipt?.priorTreePlanCount ?? synthesizedPriorTreePlans.length;
    const priorOutcomeCount = memoryReceipt?.priorOutcomeCount ?? priorOutcomes.length;
    const diagnosticMemoryCount = memoryReceipt?.diagnosticMemoryCount ?? suppliedDiagnostics.length;
    const verifiedMemoryCount = memoryReceipt?.verifiedMemoryCount ?? 0;
    const excludedPrivateMemoryCount = memoryReceipt?.excludedPrivateMemoryCount ?? 0;
    const omittedCount = memoryReceipt?.omittedCount ?? (Array.isArray(memoryReceipt?.omitted) ? memoryReceipt.omitted.length : 0);

    if (idx === 0 && !memorySection && priorOutcomeCount === 0 && diagnosticMemoryCount === 0 && verifiedMemoryCount === 0) {
      return null;
    }
    return {
      treeId: tid,
      fromTrees: fromTrees.length > 0 ? fromTrees : (idx > 0 ? [`T${idx}`] : ["T1"]),
      priorTreePlanCount,
      priorOutcomeCount,
      diagnosticMemoryCount,
      verifiedMemoryCount,
      excludedPrivateMemoryCount,
      omittedCount,
      priorTreePlans: synthesizedPriorTreePlans,
      priorOutcomes,
      suppliedDiagnostics,
      suppliedVerified: [],
    };
  }

  const treeSummaries = treeIds.map((tid, idx) => {
    const treeObj = rawTreesList.find(t => String(t?.treeId ?? t?.id ?? `T${idx + 1}`) === String(tid)) || null;
    const branchesForTree = rawBranches.filter(b => String(b.treeId ?? "") === String(tid));
    const solvedCount = branchesForTree.filter(b => {
      const st = String(b.status ?? "").toUpperCase();
      if (/^(FAILED|REJECTED|STAGNATED|COMPLETED_UNVERIFIED|UNVERIFIED|INTERRUPTED|BLOCKED)$/i.test(st)) return false;
      const acc = String(b.acceptanceStatus ?? "").toUpperCase();
      return st === "SOLVED" || acc === "ACCEPTED";
    }).length;
    return {
      treeId: tid,
      treeIndex: idx,
      status: treeObj?.status ?? (solvedCount > 0 ? "SOLVED" : "COMPLETED"),
      planSummary: treeObj?.plan?.summary ?? null,
      memorySection: treeObj?.memorySection ?? null,
      memoryReceipt: treeObj?.memoryReceipt ?? null,
      inheritedMemory: synthesizeTreeInheritedMemory(treeObj, tid, idx),
      memoryPromotions: Array.isArray(treeObj?.memoryPromotions) ? treeObj.memoryPromotions : [],
      unifiedObjective: treeObj?.unifiedObjective ?? null,
      replanDiagnostics: treeObj?.replanDiagnostics ?? null,
      adaptiveBranchReceipt: treeObj?.adaptiveBranchReceipt ?? null,
      solvedCount,
      verifiedCount: solvedCount,
      totalBranches: branchesForTree.length || 4,
      isChampionTree: Boolean(champInfo.isChampion && (!champInfo.treeId || String(champInfo.treeId) === String(tid))),
      isSelected: String(tid) === String(selectedTreeId),
    };
  });

  const matchedByCanonicalId = new Map();
  const previousTreesByCanonicalId = new Map();
  const selectedTreeIndex = selectedTreeId ? treeIds.indexOf(selectedTreeId) : -1;

  for (const raw of rawBranches) {
    const rawId = raw.id ?? raw.branchId ?? raw.name;
    const canId = normalizeBranchId(rawId);
    if (!canId) continue;

    if (selectedTreeId && raw.treeId && String(raw.treeId) !== String(selectedTreeId)) {
      const rawIdx = treeIds.indexOf(raw.treeId);
      if (selectedTreeIndex === -1 || rawIdx < selectedTreeIndex) {
        if (!previousTreesByCanonicalId.has(canId)) previousTreesByCanonicalId.set(canId, []);
        const priorRevs = Array.isArray(raw.revisions) ? raw.revisions : [];
        const termRev = priorRevs.at(-1) || priorRevs[0] || null;
        const blocker = Array.isArray(termRev?.verdict?.blockers) && termRev.verdict.blockers[0]
          ? String(termRev.verdict.blockers[0])
          : (typeof termRev?.verdict?.blocker === "string" ? termRev.verdict.blocker : null);
        previousTreesByCanonicalId.get(canId).push({
          treeId: raw.treeId,
          status: raw.status || "unknown",
          revisions: priorRevs.map(r => r.revisionId ?? r.id ?? r.revision).filter(Boolean),
          terminalRevisionId: termRev?.revisionId ?? termRev?.id ?? null,
          checkStatus: termRev?.checks?.status ?? termRev?.checkStatus ?? null,
          verifierDecision: termRev?.verdict?.decision ?? null,
          checkFinding: extractRevisionFindingText(termRev || priorRevs[0] || raw),
          blocker,
        });
      }
      continue;
    }

    const existing = matchedByCanonicalId.get(canId);
    if (!existing) {
      matchedByCanonicalId.set(canId, raw);
    } else {
      const rawTreeIdx = raw.treeIndex ?? 0;
      const existingTreeIdx = existing.treeIndex ?? 0;
      if (rawTreeIdx > existingTreeIdx) {
        matchedByCanonicalId.set(canId, raw);
      } else if (rawTreeIdx === existingTreeIdx && (raw.revisions?.length || 0) >= (existing.revisions?.length || 0)) {
        matchedByCanonicalId.set(canId, raw);
      }
    }
  }

  const selectedTreeSummary = treeSummaries.find(ts => ts.isSelected) || treeSummaries.at(-1) || null;

  const branches = CANONICAL_BRANCH_IDS.map(canId => {
    const raw = matchedByCanonicalId.get(canId) || null;
    const previousTrees = previousTreesByCanonicalId.get(canId) || [];
    const name = BRANCH_NAME_MAP[canId] || `Branch ${canId}`;
    const treeMatchesChampion = !champInfo.treeId || !raw?.treeId || String(raw.treeId) === String(champInfo.treeId);
    const isChampion = Boolean(champInfo.isChampion && canId === champInfo.branch && treeMatchesChampion);
    const championReason = isChampion ? (raw?.championReason || champInfo.reason || champInfo.selectionRationale || "") : "";

    if (!raw) {
      return {
        id: canId,
        branchId: canId,
        rawBranchId: null,
        treeId: selectedTreeId,
        previousTrees,
        name,
        displayName: name,
        status: "missing",
        isPlaceholder: true,
        isChampion: false,
        championReason: "",
        assignmentTitle: null,
        strategy: null,
        instruction: null,
        focus: [],
        memoryPromotion: null,
        privateMemory: null,
        acceptanceStatus: "unknown",
        workerSummary: null,
        verifierSummary: null,
        latestRevision: null,
        latestRevisionUid: null,
        revisionCount: 0,
        revisions: [],
        verdict: null,
        verdictSummary: formatVerdictSummary(null),
        blockers: [],
        checks: { summary: "Undecided", status: "unknown", passed: 0, failed: 0, total: 0, items: [] },
        checksSummary: "Undecided",
        durations: {},
        durationMs: 0,
        durationText: "--",
        diff: null,
        diffStat: "No diff",
        files: [],
        artifactFiles: [],
        metrics: { durationMs: 0, durationText: "--", checks: { passed: 0, failed: 0, total: 0 } },
        raw: null
      };
    }

    const revisions = Array.isArray(raw.revisions) ? raw.revisions : [];
    const latestRev = revisions.length > 0 ? revisions[revisions.length - 1] : (raw.latestRevision || null);

    const status = raw.status || latestRev?.status || "pending";
    const isBranchFailedStatus =
      /^(FAILED|REJECTED|STAGNATED|COMPLETED_UNVERIFIED|UNVERIFIED|INTERRUPTED|BLOCKED)$/i.test(String(status)) ||
      /^(FAILED|REJECTED)$/i.test(String(latestRev?.status || "")) ||
      String(latestRev?.workerStatus || "").toUpperCase() === "FAILED" ||
      String(latestRev?.verifierStatus || "").toUpperCase() === "FAILED";
    const isInternalStopReason =
      /^(exact_revision_passed_checks_and_review|repeated_controller_observed_problem_state|maximum_expansions_reached_after_evaluation|worker_execution_failed|verifier_protocol_or_execution_failed|check_execution_unknown|passed|accepted|solved|verified)$/i.test(
        String(raw.reason || "").trim()
      );
    const rawReasonIsFailure =
      isBranchFailedStatus &&
      raw.reason &&
      !isInternalStopReason;
    const revError = latestRev?.error || raw.error || (rawReasonIsFailure ? raw.reason : null) || null;
    const isDisqualifiedOrRejected = isBranchFailedStatus || Boolean(revError);

    let rawVerdict = raw.verdict || latestRev?.verdict || null;
    if (!rawVerdict && raw.checks?.blocker) {
      rawVerdict = { blocker: raw.checks.blocker, status: raw.checks.status || status, passed: false };
    }
    const verdictSummary = formatVerdictSummary(rawVerdict || status);
    const checkStderr = String(latestRev?.checks?.stderr || raw.checks?.stderr || "").trim();
    if (checkStderr && !verdictSummary.blockers.some(b => b.includes(checkStderr.slice(0, 60)))) {
      verdictSummary.blockers = [checkStderr.slice(0, 320), ...verdictSummary.blockers];
      if (!verdictSummary.blocker) verdictSummary.blocker = checkStderr.slice(0, 320);
    }
    if (revError) {
      const strippedRevError = revError.replace(/^(?:verifier|worker):\s*/i, "").trim();
      const alreadyHas = verdictSummary.blockers.some(b => {
        const sb = String(b).replace(/^(?:verifier|worker):\s*/i, "").trim();
        return b === revError || sb === strippedRevError;
      });
      if (!alreadyHas) {
        verdictSummary.blockers = [...verdictSummary.blockers, revError];
        if (!verdictSummary.blocker) verdictSummary.blocker = revError;
      }
    }
    if (isDisqualifiedOrRejected && verdictSummary.status === "pass") {
      verdictSummary.status = "fail";
      verdictSummary.label = "FAIL";
      verdictSummary.badgeClass = "status-badge status-fail";
      const overrideReason = revError || "Deterministic checks or worker execution failed despite verifier ACCEPT";
      if (!verdictSummary.blockers.includes(overrideReason)) {
        verdictSummary.blockers = [...verdictSummary.blockers, overrideReason];
      }
      verdictSummary.blocker = verdictSummary.blocker || overrideReason;
      verdictSummary.summary = `FAIL - ${overrideReason}`;
    }
    const verdict = rawVerdict || verdictSummary;

    let passedChecks = 0, failedChecks = 0, totalChecks = 0;
    const checkItems = Array.isArray(latestRev?.checks?.items) ? latestRev.checks.items : (Array.isArray(raw.checks?.items) ? raw.checks.items : []);
    if (checkItems.length > 0) {
      totalChecks = checkItems.length;
      for (const item of checkItems) {
        const itemStatus = String(item.status || "").toLowerCase();
        if (itemStatus === "pass" || itemStatus === "passed" || itemStatus === "true") passedChecks++;
        else if (itemStatus === "fail" || itemStatus === "failed" || itemStatus === "false") failedChecks++;
      }
    } else if (raw.checks && typeof raw.checks === "object") {
      passedChecks = raw.checks.testsPassed ?? 0;
      failedChecks = raw.checks.testsFailed ?? 0;
      totalChecks = passedChecks + failedChecks;
    }

    const durationMs = raw.durationMs || raw.durations?.totalMs || raw.elapsedMs || latestRev?.elapsedMs || 0;
    const durationText = durationMs > 0 ? (durationMs >= 60000 ? `${(durationMs / 60000).toFixed(1)}m` : `${(durationMs / 1000).toFixed(1)}s`) : "--";

    const diff = raw.diff || latestRev?.diff || null;
    const modifiedFilesCount = latestRev?.modifiedFilesCount ?? raw.modifiedFilesCount ?? (diff ? 1 : 0);
    const diffStat = diff?.summary || latestRev?.diffSummary || (diff && (diff.additions != null || diff.deletions != null) ? `+${diff.additions || 0} -${diff.deletions || 0}` : (modifiedFilesCount > 0 ? `${modifiedFilesCount} files modified` : "No diff"));
    const artifactFiles = Array.isArray(latestRev?.artifactFiles) ? latestRev.artifactFiles : (Array.isArray(raw.artifactFiles) ? raw.artifactFiles : []);
    const checksSummaryText = totalChecks > 0 ? `${passedChecks}/${totalChecks} passed` : (latestRev?.checks?.summary || verdictSummary.summary);

    const rawAcceptanceStatus = latestRev?.acceptanceStatus || raw.acceptanceStatus || "unknown";
    const acceptanceStatus = isDisqualifiedOrRejected && String(rawAcceptanceStatus).toUpperCase() === "ACCEPTED"
      ? "REJECTED"
      : rawAcceptanceStatus;

    const rawBranchId = raw.id || raw.branchId || null;
    const memoryPromotion = raw.memoryPromotion
      || (Array.isArray(selectedTreeSummary?.memoryPromotions)
          ? selectedTreeSummary.memoryPromotions.find(p => normalizeBranchId(p?.branchId) === canId)
          : null)
      || null;

    const revWithPrivateMemory = revisions.find(
      r => (r?.memoryReceipt?.branchMemoryCount > 0)
        || (Array.isArray(r?.memoryReceipt?.suppliedPrivateMemoryIds) && r.memoryReceipt.suppliedPrivateMemoryIds.length > 0)
        || Boolean(r?.memoryReceipt?.suppliedRevisionDiagnosis)
    ) || null;
    const r1DiagnosisText = typeof revisions[0]?.diagnosis === "string"
      ? revisions[0].diagnosis
      : (revisions[0]?.diagnosis?.summary || null);
    const privateMemory = revWithPrivateMemory
      ? {
          usedInRevisionId: revWithPrivateMemory.revisionId || revWithPrivateMemory.id || "R2",
          suppliedPrivateMemoryIds: revWithPrivateMemory.memoryReceipt?.suppliedPrivateMemoryIds || [],
          branchMemoryCount: revWithPrivateMemory.memoryReceipt?.branchMemoryCount
            ?? (Array.isArray(revWithPrivateMemory.memoryReceipt?.suppliedPrivateMemoryIds) && revWithPrivateMemory.memoryReceipt.suppliedPrivateMemoryIds.length > 0
                ? revWithPrivateMemory.memoryReceipt.suppliedPrivateMemoryIds.length
                : 1),
          suppliedRevisionDiagnosis: Boolean(revWithPrivateMemory.memoryReceipt?.suppliedRevisionDiagnosis || r1DiagnosisText),
          diagnosisSummary: revWithPrivateMemory.memoryReceipt?.diagnosisText || r1DiagnosisText || null,
          excludedCrossBranchMemoryCount: revWithPrivateMemory.memoryReceipt?.excludedCrossBranchMemoryCount
            ?? revWithPrivateMemory.memoryReceipt?.excludedOtherBranchPrivateCount
            ?? 0,
          recovered: !isDisqualifiedOrRejected && (String(status).toUpperCase() === "SOLVED" || String(acceptanceStatus).toUpperCase() === "ACCEPTED"),
        }
      : null;

    const sprReward = latestRev?.sprReward || raw.sprReward || null;

    return {
      id: canId,
      branchId: canId,
      rawBranchId,
      sprReward,
      treeId: raw.treeId || selectedTreeId || null,
      previousTrees,
      name,
      displayName: name,
      status,
      error: revError,
      isPlaceholder: Boolean(raw.isPlaceholder),
      isChampion,
      championReason,
      assignmentTitle: raw.assignmentTitle || null,
      strategy: raw.strategy || null,
      instruction: raw.instruction || null,
      focus: Array.isArray(raw.focus) ? raw.focus : [],
      memoryPromotion,
      privateMemory,
      acceptanceStatus,
      workerSummary: latestRev?.workerSummary || raw.workerSummary || null,
      verifierSummary: latestRev?.verifierSummary || raw.verifierSummary || null,
      latestRevision: latestRev?.revisionId || latestRev?.id || null,
      latestRevisionUid: latestRev?.revisionUid || null,
      revisionCount: revisions.length,
      revisions,
      verdict,
      verdictSummary,
      blockers: verdictSummary.blockers,
      checks: {
        passed: passedChecks,
        failed: failedChecks,
        total: totalChecks,
        status: verdictSummary.status,
        summary: checksSummaryText,
        detailSummary: latestRev?.checks?.summary || null,
        items: checkItems,
        ...(raw.checks && typeof raw.checks === "object" ? raw.checks : {})
      },
      checksSummary: checksSummaryText,
      durations: raw.durations || { totalMs: durationMs },
      durationMs,
      durationText,
      modifiedFilesCount,
      diff,
      diffStat,
      files: latestRev?.files || raw.files || [],
      artifactFiles,
      metrics: {
        durationMs,
        durationText,
        checks: { passed: passedChecks, failed: failedChecks, total: totalChecks }
      },
      raw
    };
  });

  const branchMap = Object.fromEntries(branches.map(b => [b.branchId, b]));

  let activeCount = 0, passedCount = 0, failedCount = 0, blockedCount = 0, pendingCount = 0, totalRevisions = 0;
  for (const b of branches) {
    totalRevisions += b.revisionCount;
    if (b.verdictSummary.status === "pass") passedCount++;
    else if (b.verdictSummary.status === "fail") failedCount++;
    else if (b.verdictSummary.status === "blocked") blockedCount++;
    else if (b.verdictSummary.status === "pending") pendingCount++;

    if (b.status === "running" || b.status === "active") activeCount++;
  }

  return {
    branches,
    branchMap,
    treeIds,
    treeCount: treeIds.length,
    selectedTreeId,
    selectedTreeMemorySection: selectedTreeSummary?.memorySection ?? null,
    selectedTreeMemoryReceipt: selectedTreeSummary?.memoryReceipt ?? null,
    selectedTreeInheritedMemory: selectedTreeSummary?.inheritedMemory ?? null,
    selectedTreeUnifiedObjective: selectedTreeSummary?.unifiedObjective ?? null,
    selectedTreeReplanDiagnostics: selectedTreeSummary?.replanDiagnostics ?? null,
    selectedTreeAdaptiveBranchReceipt: selectedTreeSummary?.adaptiveBranchReceipt ?? null,
    treeSummaries,
    champion: champInfo,
    championBranchId: champInfo.branch,
    selectionRationale: champInfo.reason,
    stats: {
      activeCount,
      passedCount,
      failedCount,
      blockedCount,
      pendingCount,
      totalRevisions
    }
  };
}

/**
 * Pure LCS (Longest Common Subsequence) diff between two strings.
 * Zero external dependencies.
 * @param {string} oldText 
 * @param {string} newText 
 * @param {string} filename 
 * @returns {{ hasDiff: boolean, filename: string, additions: number, deletions: number, totalChanges: number, lines: Array, stats: object }}
 */
export function computeFileDiff(oldText = "", newText = "", filename = "") {
  const oldLines = (oldText || "").split(/\r?\n/);
  const newLines = (newText || "").split(/\r?\n/);
  const n = oldLines.length;
  const m = newLines.length;

  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      if (oldLines[i] === newLines[j]) {
        dp[i + 1][j + 1] = dp[i][j] + 1;
      } else {
        dp[i + 1][j + 1] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const lines = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
      lines.unshift({ type: "same", content: oldLines[i - 1], oldLine: i, newLine: j });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      lines.unshift({ type: "add", content: newLines[j - 1], oldLine: null, newLine: j });
      j--;
    } else if (i > 0 && (j === 0 || dp[i][j - 1] < dp[i - 1][j])) {
      lines.unshift({ type: "del", content: oldLines[i - 1], oldLine: i, newLine: null });
      i--;
    }
  }

  let additions = 0, deletions = 0;
  for (const line of lines) {
    if (line.type === "add") additions++;
    else if (line.type === "del") deletions++;
  }

  const hasDiff = additions > 0 || deletions > 0;
  const totalChanges = additions + deletions;

  return {
    hasDiff,
    filename: filename || "unknown",
    additions,
    deletions,
    totalChanges,
    lines,
    stats: { additions, deletions, total: totalChanges }
  };
}

/**
 * Parses unified git diff text into structured file and hunk objects.
 * @param {string} diffText 
 * @returns {Array<object>}
 */
export function parseGitDiff(diffText = "") {
  if (!diffText || typeof diffText !== "string") {
    const empty = [];
    empty.hasDiff = false;
    empty.additions = 0;
    empty.deletions = 0;
    return empty;
  }
  const files = [];
  const lines = diffText.split(/\r?\n/);
  let currentFile = null;
  let currentHunk = null;

  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      const match = line.match(/^diff --git a\/(.+) b\/(.+)$/);
      currentFile = {
        oldPath: match ? match[1] : null,
        newPath: match ? match[2] : null,
        path: match ? match[2] : "unknown",
        hunks: [],
        additions: 0,
        deletions: 0
      };
      files.push(currentFile);
      currentHunk = null;
      continue;
    }

    if (!currentFile && (line.startsWith("--- ") || line.startsWith("+++ "))) {
      currentFile = { oldPath: null, newPath: null, path: line.slice(4), hunks: [], additions: 0, deletions: 0 };
      files.push(currentFile);
    }

    if (line.startsWith("@@ ")) {
      if (!currentFile) {
        currentFile = { path: "unknown", hunks: [], additions: 0, deletions: 0 };
        files.push(currentFile);
      }
      currentHunk = { header: line, lines: [] };
      currentFile.hunks.push(currentHunk);
      continue;
    }

    if (currentHunk) {
      if (line.startsWith("+") && !line.startsWith("+++")) {
        currentHunk.lines.push({ type: "add", content: line.slice(1) });
        currentFile.additions++;
      } else if (line.startsWith("-") && !line.startsWith("---")) {
        currentHunk.lines.push({ type: "del", content: line.slice(1) });
        currentFile.deletions++;
      } else if (line.startsWith(" ") || line === "") {
        currentHunk.lines.push({ type: "same", content: line.startsWith(" ") ? line.slice(1) : line });
      }
    }
  }

  let totalAdd = 0;
  let totalDel = 0;
  for (const f of files) {
    totalAdd += f.additions || 0;
    totalDel += f.deletions || 0;
  }

  files.hasDiff = totalAdd > 0 || totalDel > 0;
  files.additions = totalAdd;
  files.deletions = totalDel;

  return files;
}

/**
 * Formats a diff statistics summary badge string.
 * @param {object|Array|string|null} diff 
 * @returns {string}
 */
export function formatDiffSummary(diff) {
  if (!diff) return "No diff";
  if (typeof diff === "string") return diff.trim();
  const adds = diff.additions ?? diff.stats?.additions ?? 0;
  const dels = diff.deletions ?? diff.stats?.deletions ?? 0;
  if (diff.filename || diff.hasDiff !== undefined) {
    return `+${adds} -${dels} (1 modified)`;
  }
  if (Array.isArray(diff)) {
    let totalAdds = 0;
    let totalDels = 0;
    for (const f of diff) {
      totalAdds += f.additions || 0;
      totalDels += f.deletions || 0;
    }
    const fileCount = diff.length;
    return `+${totalAdds} -${totalDels} (${fileCount} modified)`;
  }
  return `+${adds} -${dels}`;
}

/**
 * Renders diff lines or parsed git diff hunks to a semantic HTML string.
 * @param {object|Array} diff 
 * @returns {string}
 */
export function renderDiffHtml(diff) {
  if (!diff) return `<div class="diff-empty"><p>No diff available.</p></div>`;

  if (Array.isArray(diff.lines)) {
    const statsHtml = `<div class="diff-stats"><span class="diff-stat-add">+${diff.stats?.additions || diff.additions || 0}</span> <span class="diff-stat-del">-${diff.stats?.deletions || diff.deletions || 0}</span></div>`;
    const rows = diff.lines.map(line => {
      const cls = line.type === "add" ? "diff-line diff-line-add diff-line--add" : line.type === "del" ? "diff-line diff-line-del diff-line--del" : "diff-line diff-line--same";
      const oldNo = line.oldLine != null ? line.oldLine : "";
      const newNo = line.newLine != null ? line.newLine : "";
      const sign = line.type === "add" ? "+" : line.type === "del" ? "-" : " ";
      return `<tr class="${cls}"><td class="diff-lineno">${oldNo}</td><td class="diff-lineno">${newNo}</td><td class="diff-marker">${sign}</td><td class="diff-content">${escapeHtml(line.content)}</td></tr>`;
    }).join("");
    return `<div class="diff-viewer">${statsHtml}<table class="diff-table"><tbody>${rows}</tbody></table></div>`;
  }

  if (Array.isArray(diff)) {
    if (diff.length === 0) return `<div class="diff-empty"><p>No file changes.</p></div>`;
    const filesHtml = diff.map(file => {
      const hunksHtml = (file.hunks || []).map(hunk => {
        const lines = (hunk.lines || []).map(l => {
          const cls = l.type === "add" ? "diff-line diff-line-add diff-line--add" : l.type === "del" ? "diff-line diff-line-del diff-line--del" : "diff-line diff-line--same";
          const sign = l.type === "add" ? "+" : l.type === "del" ? "-" : " ";
          return `<div class="${cls}"><span class="diff-marker">${sign}</span><span class="diff-content">${escapeHtml(l.content)}</span></div>`;
        }).join("");
        return `<div class="diff-hunk"><div class="diff-hunk-header">${escapeHtml(hunk.header)}</div>${lines}</div>`;
      }).join("");

      return `
<div class="diff-file" data-file="${escapeHtml(file.path || file.newPath || "file")}">
  <div class="diff-file-header">
    <span class="diff-file-name">${escapeHtml(file.path || file.newPath || "unknown")}</span>
    <span class="diff-stats"><span class="diff-stat-add">+${file.additions || 0}</span> <span class="diff-stat-del">-${file.deletions || 0}</span></span>
  </div>
  <div class="diff-file-body">${hunksHtml}</div>
</div>`.trim();
    }).join("\n");

    return `<div class="diff-viewer diff-viewer--files">${filesHtml}</div>`;
  }

  return `<div class="diff-empty"><p>Unsupported diff format.</p></div>`;
}

/**
 * Pure helper rendering the Tree T2 / T3 Starting Memory & Findings panel as semantic HTML.
 * @param {object} treeOrModel 
 * @returns {string}
 */
export function renderTreeInheritedMemoryHtml(treeOrModel) {
  if (!treeOrModel || typeof treeOrModel !== "object") return "";
  const activeTreeId = treeOrModel.selectedTreeId || treeOrModel.treeId || treeOrModel.id || null;
  const inherited = treeOrModel.selectedTreeInheritedMemory || treeOrModel.inheritedMemory || null;
  const memorySection = treeOrModel.selectedTreeMemorySection ?? treeOrModel.memorySection ?? "";
  const memoryReceipt = treeOrModel.selectedTreeMemoryReceipt ?? treeOrModel.memoryReceipt ?? null;

  const priorOutcomeCount = inherited?.priorOutcomeCount ?? memoryReceipt?.priorOutcomeCount ?? 0;
  const diagCount = inherited?.diagnosticMemoryCount
    ?? memoryReceipt?.diagnosticMemoryCount
    ?? (Array.isArray(memoryReceipt?.suppliedDiagnosticMemoryIds) ? memoryReceipt.suppliedDiagnosticMemoryIds.length : 0);
  const verifiedCount = inherited?.verifiedMemoryCount ?? memoryReceipt?.verifiedMemoryCount ?? 0;
  const isolatedCount = inherited?.excludedPrivateMemoryCount ?? memoryReceipt?.excludedPrivateMemoryCount ?? 0;
  const omittedCount = inherited?.omittedCount ?? memoryReceipt?.omittedCount ?? 0;
  const priorTreePlans = Array.isArray(inherited?.priorTreePlans) ? inherited.priorTreePlans : [];
  const priorTreePlanCount = inherited?.priorTreePlanCount ?? memoryReceipt?.priorTreePlanCount ?? priorTreePlans.length;
  const priorOutcomes = Array.isArray(inherited?.priorOutcomes) ? inherited.priorOutcomes : [];
  const suppliedDiagnostics = Array.isArray(inherited?.suppliedDiagnostics) ? inherited.suppliedDiagnostics : [];
  const suppliedVerified = Array.isArray(inherited?.suppliedVerified) ? inherited.suppliedVerified : [];

  const isReplannedTree = Boolean(activeTreeId && String(activeTreeId).toUpperCase() !== "T1");
  if (!isReplannedTree && !memorySection && priorOutcomeCount === 0 && diagCount === 0 && verifiedCount === 0 && priorOutcomes.length === 0) {
    return "";
  }

  const fromTrees = Array.isArray(inherited?.fromTrees) && inherited.fromTrees.length > 0
    ? inherited.fromTrees.join(" → ")
    : (String(activeTreeId).toUpperCase() === "T3" ? "T1 → T2" : "T1");

  const pills = [
    `<span class="tree-memory-metric is-origin">Inherited from ${escapeHtml(fromTrees)}</span>`,
    priorTreePlanCount > 0 ? `<span class="tree-memory-metric">${priorTreePlanCount} prior tree plan${priorTreePlanCount === 1 ? "" : "s"}</span>` : "",
    `<span class="tree-memory-metric">${priorOutcomeCount} prior branch outcome${priorOutcomeCount === 1 ? "" : "s"}</span>`,
    `<span class="tree-memory-metric is-diag">${diagCount} diagnostic counterexample${diagCount === 1 ? "" : "s"} supplied${omittedCount > 0 ? ` (${omittedCount} capped)` : ""}</span>`,
    `<span class="tree-memory-metric ${verifiedCount > 0 ? "is-verified" : ""}">${verifiedCount} verified candidate${verifiedCount === 1 ? "" : "s"}</span>`,
    `<span class="tree-memory-metric is-isolated">${isolatedCount} prior private memor${isolatedCount === 1 ? "y" : "ies"} isolated</span>`,
  ].filter(Boolean).join("");

  let priorTreePlansHtml = "";
  if (priorTreePlans.length > 0) {
    const planCards = priorTreePlans.map(ptp => {
      const pId = ptp.treeId || "Prior";
      const stUpper = String(ptp.status || ptp.treeStatus || "unknown").toUpperCase();
      const failures = Array.isArray(ptp.distinctCheckFailures) ? ptp.distinctCheckFailures.filter(Boolean) : [];
      const failuresHtml = failures.length > 0
        ? `<div class="prior-outcome-blocker"><strong>Distinct Check Failures:</strong> ${escapeHtml(failures.join(" | "))}</div>`
        : "";
      return `
        <div class="prior-outcome-card prior-tree-plan-card">
          <div class="prior-outcome-header">
            <span class="prior-outcome-title">Tree ${escapeHtml(pId)} Shared Plan</span>
            <span class="prior-outcome-badges">
              <span class="prior-outcome-badge">${escapeHtml(stUpper)}</span>
            </span>
          </div>
          ${ptp.summary ? `<div class="prior-outcome-finding"><strong>Summary:</strong> ${escapeHtml(ptp.summary)}</div>` : ""}
          ${ptp.strategy ? `<div class="prior-outcome-finding"><strong>Strategy:</strong> ${escapeHtml(ptp.strategy)}</div>` : ""}
          ${ptp.instruction ? `<div class="prior-outcome-finding"><strong>Instruction:</strong> ${escapeHtml(ptp.instruction)}</div>` : ""}
          ${failuresHtml}
        </div>`.trim();
    }).join("");
    priorTreePlansHtml = `
      <div class="tree-memory-subsection">
        <div class="tree-memory-sublabel">Prior Tree Plans Passed to ${escapeHtml(activeTreeId || "T2")} Planner (${priorTreePlans.length})</div>
        <div class="prior-outcomes-grid">${planCards}</div>
      </div>`;
  }

  let outcomesHtml = "";
  if (priorOutcomes.length > 0) {
    const cards = priorOutcomes.map(po => {
      const label = `${po.treeId || "Prior"} / Branch ${po.branchId || "?"}${po.terminalRevisionId ? ` (${po.terminalRevisionId})` : ""}`;
      const stUpper = String(po.status || "unknown").toUpperCase();
      const chkUpper = String(po.checkStatus || "").toUpperCase();
      const finding = po.checkFinding || po.blocker || "No check output recorded";
      const blockerHtml = po.blocker && po.blocker !== po.checkFinding
        ? `<div class="prior-outcome-blocker"><strong>Verifier Blocker:</strong> ${escapeHtml(po.blocker)}</div>`
        : "";
      return `
        <div class="prior-outcome-card">
          <div class="prior-outcome-header">
            <span class="prior-outcome-title">${escapeHtml(label)}</span>
            <span class="prior-outcome-badges">
              ${chkUpper ? `<span class="prior-outcome-badge is-${chkUpper === "PASS" ? "pass" : "fail"}">Checks ${escapeHtml(chkUpper)}</span>` : ""}
              <span class="prior-outcome-badge">${escapeHtml(stUpper)}</span>
            </span>
          </div>
          <div class="prior-outcome-finding"><strong>Finding:</strong> ${escapeHtml(finding)}</div>
          ${blockerHtml}
        </div>`.trim();
    }).join("");
    outcomesHtml = `
      <div class="tree-memory-subsection">
        <div class="tree-memory-sublabel">Prior Tree Branch Outcomes &amp; Findings Passed to ${escapeHtml(activeTreeId || "T2")} Planner (${priorOutcomes.length})</div>
        <div class="prior-outcomes-grid">${cards}</div>
      </div>`;
  }

  let diagnosticsHtml = "";
  if (suppliedDiagnostics.length > 0) {
    const rows = suppliedDiagnostics.map((d, idx) => {
      const scopeTag = d.treeId && d.revisionId
        ? `${d.treeId}/${d.revisionId}`
        : (d.id && d.id.length <= 24 ? d.id : `#${idx + 1}`);
      const chkBadge = d.checkStatus ? `CHECKS ${d.checkStatus}${d.exitCode !== null && d.exitCode !== undefined ? ` (exit ${d.exitCode})` : ""}` : "DIAGNOSTIC";
      return `
        <div class="supplied-diag-row">
          <span class="supplied-diag-tag">${escapeHtml(scopeTag)}</span>
          <span class="supplied-diag-status">${escapeHtml(chkBadge)}</span>
          <span class="supplied-diag-summary">${escapeHtml(d.summary || "")}</span>
        </div>`.trim();
    }).join("");
    diagnosticsHtml = `
      <div class="tree-memory-subsection">
        <div class="tree-memory-sublabel">Injected Diagnostic Observations &amp; Counterexamples (${suppliedDiagnostics.length})</div>
        <div class="supplied-diag-list">${rows}</div>
      </div>`;
  }

  let verifiedHtml = "";
  if (suppliedVerified.length > 0) {
    const vRows = suppliedVerified.map(v => {
      const scopeTag = v.treeId && v.revisionId ? `${v.treeId}/${v.revisionId}` : (v.id || "Verified");
      return `<div class="supplied-diag-row is-verified"><span class="supplied-diag-tag">${escapeHtml(scopeTag)}</span><span class="supplied-diag-summary">${escapeHtml(v.content || "")}</span></div>`;
    }).join("");
    verifiedHtml = `
      <div class="tree-memory-subsection">
        <div class="tree-memory-sublabel">Injected Verified Memory from Prior Trees (${suppliedVerified.length})</div>
        <div class="supplied-diag-list">${vRows}</div>
      </div>`;
  }

  const rawPromptHtml = memorySection
    ? `<details class="tree-memory-raw-details"${priorOutcomes.length === 0 && suppliedDiagnostics.length === 0 ? " open" : ""}>
        <summary class="tree-memory-raw-summary">Raw Planner Cross-Tree MEMORY Prompt Section (${escapeHtml(String(diagCount))} counterexample${diagCount === 1 ? "" : "s"} supplied · ${escapeHtml(String(isolatedCount))} prior branch private memor${isolatedCount === 1 ? "y" : "ies"} isolated)</summary>
        <pre class="task-plan-text task-memory-text">${escapeHtml(memorySection)}</pre>
      </details>`
    : "";

  return `
    <div class="task-plan-box task-memory-box" data-tree-memory="${escapeHtml(activeTreeId || "T2")}">
      <div class="task-plan-label">Planner Cross-Tree Memory &amp; Findings Received at ${escapeHtml(activeTreeId || "T2")} Start (from ${escapeHtml(fromTrees)} · ${diagCount} counterexample${diagCount === 1 ? "" : "s"} supplied · ${isolatedCount} prior branch private memor${isolatedCount === 1 ? "y" : "ies"} isolated)</div>
      <div class="tree-memory-metrics-bar">${pills}</div>
      ${priorTreePlansHtml}
      ${outcomesHtml}
      ${verifiedHtml}
      ${diagnosticsHtml}
      ${rawPromptHtml}
    </div>`.trim();
}

/**
 * Pure helper rendering 4 side-by-side branch comparison cards as semantic HTML string.
 * @param {Array<object>|object} branchesOrModel 
 * @param {string|null} championBranchId 
 * @returns {string}
 */
export function renderBranchCards(branchesOrModel, championBranchId = null) {
  let branches = [];
  let champId = championBranchId;
  let modelInherited = null;
  let modelReceipt = null;

  if (Array.isArray(branchesOrModel)) {
    branches = branchesOrModel;
  } else if (branchesOrModel && typeof branchesOrModel === "object") {
    if (Array.isArray(branchesOrModel.branches)) {
      branches = branchesOrModel.branches;
    }
    if (!champId) {
      champId = branchesOrModel.champion?.branch || branchesOrModel.championBranchId || null;
    }
    modelInherited = branchesOrModel.selectedTreeInheritedMemory || null;
    modelReceipt = branchesOrModel.selectedTreeMemoryReceipt || null;
  }

  if (!branches || branches.length === 0) {
    return `<div class="branches-empty"><p>No branches available to display.</p></div>`;
  }

  const cardsHtml = branches.map(b => {
    const isChamp = Boolean(b.isChampion || (champId && (b.branchId === champId || b.id === champId)));
    const cardClass = isChamp ? "branch-card branch-card-champion" : "branch-card";
    const champRibbon = isChamp ? `<div class="champion-ribbon">⭐ Champion</div>` : "";

    const verdictSummary = b.verdictSummary || formatVerdictSummary(b.verdict || b.status);
    const branchUpper = String(b.status || "").toUpperCase();
    const badgeStatus = /^(FAILED|REJECTED|STAGNATED|COMPLETED_UNVERIFIED|UNVERIFIED|INTERRUPTED|ERROR)$/i.test(branchUpper)
      ? "fail"
      : (/^(BLOCKED)$/i.test(branchUpper)
          ? "blocked"
          : (/^(SOLVED|VERIFIED|ACCEPTED|PASS|PASSED)$/i.test(branchUpper)
              ? "pass"
              : (verdictSummary.status || "unknown")));
    const statusBadge = `<span class="status-badge status-${badgeStatus}">${escapeHtml(b.status || verdictSummary.label)}</span>`;
    const isAccepted = !/^(FAILED|REJECTED|STAGNATED|COMPLETED_UNVERIFIED|UNVERIFIED|INTERRUPTED|BLOCKED|ERROR)$/i.test(branchUpper)
      && (String(b.acceptanceStatus || "").toUpperCase() === "ACCEPTED" || branchUpper === "SOLVED");
    const verifiedBadge = isAccepted ? `<span class="status-badge status-pass">✓ Verified</span>` : "";
    const isMultiTree = Boolean(b.treeId && String(b.treeId).toUpperCase() !== "T1") || (Array.isArray(b.previousTrees) && b.previousTrees.length > 0);
    const treeBadge = b.treeId
      ? `<span class="status-badge branch-tree-badge ${isMultiTree ? "is-replanned-tree" : ""}">Tree ${escapeHtml(b.treeId)}</span>`
      : "";

    const nameText = escapeHtml(b.displayName || b.name || `Branch ${b.branchId || b.id}`);
    const idText = escapeHtml(b.rawBranchId || b.branchId || b.id);
    const checksSummary = escapeHtml(b.checks?.summary || b.checksSummary || "Undecided");
    const durationText = escapeHtml(b.durationText || (b.durations?.totalMs ? `${(b.durations.totalMs / 1000).toFixed(1)}s` : "--"));
    const diffStat = escapeHtml(b.diff?.summary || b.diffStat || "");

    let revisionChipsHtml = "";
    if (Array.isArray(b.revisions) && b.revisions.length > 0) {
      const chips = b.revisions.map((rev, idx) => {
        const revId = String(rev.revision ?? rev.revisionId ?? rev.id ?? `r${idx + 1}`);
        const label = b.treeId && !revId.startsWith(`${b.treeId}/`) ? `${b.treeId}/${revId}` : revId;
        const revSt = String(rev.status || "").toUpperCase();
        const wSt = String(rev.workerStatus || "").toUpperCase();
        const vSt = String(rev.verifierStatus || "").toUpperCase();
        const isRevFail = revSt === "FAILED" || revSt === "REJECTED" || wSt === "FAILED" || vSt === "FAILED" || Boolean(rev.error);
        const isRevPass = !isRevFail && (revSt === "ACCEPTED" || revSt === "SOLVED" || revSt === "PASS");
        const chipCls = isRevFail ? "rev-chip is-fail" : (isRevPass ? "rev-chip is-pass" : "rev-chip");
        const titleText = rev.error ? `${label}: ${rev.error}` : (revSt ? `${label} (${revSt})` : label);
        return `<span class="${chipCls}" title="${escapeHtml(titleText)}">${escapeHtml(label)}</span>`;
      }).join('<span class="rev-arrow">→</span>');
      revisionChipsHtml = `<div class="rev-stepper">${chips}</div>`;
    }

    const previousTreesHtml = Array.isArray(b.previousTrees) && b.previousTrees.length > 0
      ? `<div class="branch-prev-tree-note">
          <div class="branch-prev-tree-lineage">${b.previousTrees.map(pt => {
            const revs = Array.isArray(pt.revisions) && pt.revisions.length > 0 ? pt.revisions.join(" → ") : "no revisions";
            return `<span class="prev-tree-tag">Prior ${escapeHtml(pt.treeId)}: ${escapeHtml(revs)} (${escapeHtml(pt.status)})</span>`;
          }).join(" · ")} <span class="prev-tree-arrow">→ Replanned in ${escapeHtml(b.treeId || "T2")}</span></div>
          ${b.previousTrees.some(pt => pt.checkFinding || pt.blocker)
            ? `<div class="branch-prev-tree-findings">${b.previousTrees.filter(pt => pt.checkFinding || pt.blocker).map(pt => {
                const findingText = pt.checkFinding || pt.blocker;
                const blockerExtra = pt.blocker && pt.checkFinding && pt.blocker !== pt.checkFinding ? ` · Blocker: ${pt.blocker}` : "";
                return `<div class="branch-prev-finding-item"><strong>${escapeHtml(pt.treeId)} Finding:</strong> ${escapeHtml(findingText)}${escapeHtml(blockerExtra)}</div>`;
              }).join("")}</div>`
            : ""}
        </div>`
      : "";

    const checkItems = Array.isArray(b.checks?.items) ? b.checks.items : [];
    const checkItemsHtml = checkItems.length > 0
      ? `<div class="branch-criteria-pills">${checkItems.map(item => {
          const st = String(item.status || "").toLowerCase();
          const ok = st === "pass" || st === "passed" || st === "true";
          const cls = ok ? "criterion-pill is-pass" : (st === "fail" || st === "failed" ? "criterion-pill is-fail" : "criterion-pill");
          const icon = ok ? "✓" : (st === "fail" || st === "failed" ? "✗" : "•");
          return `<span class="${cls}">${icon} ${escapeHtml(item.name || item.id || item.status)}</span>`;
        }).join("")}</div>`
      : "";

    const focusList = Array.isArray(b.focus) ? b.focus.filter(Boolean) : [];
    const focusHtml = focusList.length > 0
      ? `<div class="branch-focus-strip"><strong>Focus:</strong> ${focusList.map(f => `<span class="branch-focus-chip">${escapeHtml(f)}</span>`).join(" ")}</div>`
      : "";
    const strategyHtml = (b.strategy || focusHtml)
      ? `<div class="branch-strategy">${b.strategy ? `<div><strong>Strategy:</strong> ${escapeHtml(b.strategy)}</div>` : ""}${focusHtml}</div>`
      : "";

    const memoryParts = [];
    if (isMultiTree && (b.previousTrees?.length > 0 || modelInherited || modelReceipt)) {
      const fromTreesLabel = Array.isArray(modelInherited?.fromTrees) && modelInherited.fromTrees.length > 0
        ? modelInherited.fromTrees.join(" → ")
        : (Array.isArray(b.previousTrees) && b.previousTrees.length > 0
            ? b.previousTrees.map(pt => pt.treeId).join(" → ")
            : "T1");
      const diagCount = modelInherited?.diagnosticMemoryCount
        ?? modelReceipt?.diagnosticMemoryCount
        ?? (Array.isArray(modelReceipt?.suppliedDiagnosticMemoryIds) ? modelReceipt.suppliedDiagnosticMemoryIds.length : 0);
      const outcomeCount = modelInherited?.priorOutcomeCount
        ?? modelReceipt?.priorOutcomeCount
        ?? (Array.isArray(b.previousTrees) ? b.previousTrees.length * 4 : 0);
      const isoTreeCount = modelInherited?.excludedPrivateMemoryCount
        ?? modelReceipt?.excludedPrivateMemoryCount
        ?? 0;
      const lastPriorWithFinding = Array.isArray(b.previousTrees)
        ? [...b.previousTrees].reverse().find(pt => pt.checkFinding || pt.blocker)
        : null;
      const priorSnippet = lastPriorWithFinding ? (lastPriorWithFinding.checkFinding || lastPriorWithFinding.blocker) : null;
      memoryParts.push(
        `<div class="branch-memory-pill is-cross-tree"><strong>Tree Start Memory (${escapeHtml(fromTreesLabel)} → ${escapeHtml(b.treeId || "T2")}):</strong> ${diagCount} diagnostic counterexample${diagCount === 1 ? "" : "s"} · ${outcomeCount} prior branch outcome${outcomeCount === 1 ? "" : "s"} · ${isoTreeCount} prior private isolated${priorSnippet ? ` · <strong>Prior ${escapeHtml(lastPriorWithFinding.treeId)} Finding:</strong> ${escapeHtml(priorSnippet)}` : ""}</div>`
      );
    }
    if (b.privateMemory) {
      const epCount = b.privateMemory.branchMemoryCount
        ?? (Array.isArray(b.privateMemory.suppliedPrivateMemoryIds) ? b.privateMemory.suppliedPrivateMemoryIds.length : 0);
      const isoCount = b.privateMemory.excludedCrossBranchMemoryCount
        ?? b.privateMemory.excludedOtherBranchPrivateCount
        ?? 0;
      const diagText = b.privateMemory.diagnosisSummary || b.privateMemory.suppliedRevisionDiagnosis;
      const cls = b.privateMemory.recovered ? "branch-memory-pill is-recovered" : "branch-memory-pill is-episode";
      memoryParts.push(
        `<div class="${cls}"><strong>Private Memory (R1 → R2):</strong> ${epCount} episode${epCount === 1 ? "" : "s"} · ${isoCount} cross-branch isolated${diagText ? ` · <strong>R1 Diagnosis:</strong> ${escapeHtml(diagText)}` : ""}</div>`
      );
    }
    if (b.memoryPromotion && (b.memoryPromotion.status || b.memoryPromotion.decision)) {
      const statusLabel = b.memoryPromotion.status || b.memoryPromotion.decision;
      const isPromoted = String(statusLabel).toUpperCase() === "PROMOTED" || b.memoryPromotion.promoted === true;
      const promoCls = isPromoted ? "branch-memory-pill is-promoted" : "branch-memory-pill is-skipped";
      const reasonSuffix = b.memoryPromotion.reason ? ` (${b.memoryPromotion.reason})` : "";
      memoryParts.push(
        `<div class="${promoCls}"><strong>Memory Gate:</strong> ${escapeHtml(statusLabel)}${escapeHtml(reasonSuffix)}</div>`
      );
    }
    const memoryHtml = memoryParts.length > 0
      ? `<div class="branch-memory-strip">${memoryParts.join("")}</div>`
      : "";

    const workerNote = typeof b.workerSummary === "string" && b.workerSummary.trim()
      ? b.workerSummary.trim()
      : (typeof b.workerSummary?.summary === "string" ? b.workerSummary.summary.trim() : "");
    const verifierNote = typeof b.verifierSummary === "string" && b.verifierSummary.trim()
      ? b.verifierSummary.trim()
      : (typeof b.verifierSummary?.summary === "string"
          ? b.verifierSummary.summary.trim()
          : (verdictSummary.evidenceSnippet || ""));

    const summariesHtml = (workerNote || verifierNote)
      ? `<div class="branch-summaries">
          ${workerNote ? `<div class="branch-summary-item"><span class="branch-summary-role">Worker</span><p>${escapeHtml(workerNote)}</p></div>` : ""}
          ${verifierNote ? `<div class="branch-summary-item"><span class="branch-summary-role is-verifier">Verifier</span><p>${escapeHtml(verifierNote)}</p></div>` : ""}
        </div>`
      : "";

    const artifactFiles = Array.isArray(b.artifactFiles) ? b.artifactFiles.filter(f => f.name !== "task.md") : [];
    let artifactsHtml = "";
    if (artifactFiles.length > 0) {
      const filesBlocks = artifactFiles.map(file => `
        <div class="branch-artifact-file">
          <div class="branch-artifact-header">
            <span class="branch-artifact-name">${escapeHtml(file.name)}</span>
            <span class="branch-artifact-meta">${file.lineCount || 0} lines · ${file.bytes || 0} B</span>
          </div>
          <pre class="branch-artifact-code">${escapeHtml(file.content)}</pre>
        </div>`).join("");
      artifactsHtml = `
        <details class="branch-artifacts-details" open>
          <summary class="branch-artifacts-summary">Generated Artifacts (${artifactFiles.length})</summary>
          <div class="branch-artifacts-body">${filesBlocks}</div>
        </details>`;
    } else if (b.diff && (Array.isArray(b.diff.lines) || Array.isArray(b.diff))) {
      artifactsHtml = `
        <details class="branch-artifacts-details" open>
          <summary class="branch-artifacts-summary">Code Diff</summary>
          <div class="branch-artifacts-body">${renderDiffHtml(b.diff)}</div>
        </details>`;
    }

    const blockers = b.blockers || verdictSummary.blockers || [];
    const blockersHtml = blockers.length > 0
      ? `<div class="branch-blockers"><strong>Blockers:</strong> <ul>${blockers.map(bl => `<li>${escapeHtml(bl)}</li>`).join("")}</ul></div>`
      : "";

    return `
<article class="${cardClass}" data-branch-id="${escapeHtml(b.branchId || b.id)}" ${b.treeId ? `data-tree-id="${escapeHtml(b.treeId)}"` : ""} ${isChamp ? 'data-champion="true"' : ""}>
  ${champRibbon}
  <header class="branch-card-header">
    <div class="branch-card-title-group">
      <h3 class="branch-card-title">${nameText}</h3>
      <span class="branch-card-id">Branch ${idText}${b.treeId ? ` · ${escapeHtml(b.treeId)}` : ""}${formatBranchSprSubtitle(b.sprReward)}</span>
    </div>
    <div class="branch-card-badges">
      ${treeBadge}
      ${verifiedBadge}
      ${statusBadge}
    </div>
  </header>
  <div class="branch-card-body">
    ${previousTreesHtml}
    <div class="branch-metrics-strip">
      <div class="branch-metric-cell">
        <span class="branch-metric-key">Checks</span>
        <span class="branch-metric-data">${checksSummary}</span>
      </div>
      <div class="branch-metric-cell">
        <span class="branch-metric-key">Duration</span>
        <span class="branch-metric-data">${durationText}</span>
      </div>
      <div class="branch-metric-cell">
        <span class="branch-metric-key">Revisions</span>
        <span class="branch-metric-data">${b.revisions?.length ?? b.revisionCount ?? 0}</span>
      </div>
    </div>
    ${checkItemsHtml}
    ${revisionChipsHtml}
    ${memoryHtml}
    ${diffStat && diffStat !== "No diff" ? `<div class="branch-diff-stat"><span>Artifacts:</span> <span>${diffStat}</span></div>` : ""}
    ${strategyHtml}
    ${summariesHtml}
    ${artifactsHtml}
    ${blockersHtml}
    ${b.championReason ? `<div class="champion-reason"><em>${escapeHtml(b.championReason)}</em></div>` : ""}
  </div>
</article>`.trim();
  }).join("\n");

  const equationTelemetryHtml = renderTreeUnifiedTelemetryHtml(branchesOrModel);

  return `${equationTelemetryHtml}<div class="branch-comparison-grid branches-grid" role="region" aria-label="4-Branch Comparison">\n${cardsHtml}\n</div>`;
}

export function formatBranchSprSubtitle(sprReward) {
  if (typeof sprReward?.spr !== "number") return "";
  const parts = [`SPR ${sprReward.spr.toFixed(2)}`];
  if (typeof sprReward.deltaSpr === "number") {
    const sign = sprReward.deltaSpr >= 0 ? "+" : "";
    parts[0] += ` (${sign}${sprReward.deltaSpr.toFixed(2)})`;
  }
  if (typeof sprReward.fdr === "number") {
    parts.push(`FDR ${sprReward.fdr.toFixed(2)}`);
  }
  return " · " + parts.join(" · ");
}

export function renderTreeUnifiedTelemetryHtml(branchesOrModel) {
  const uObj = branchesOrModel?.selectedTreeUnifiedObjective ?? null;
  const rDiag = branchesOrModel?.selectedTreeReplanDiagnostics ?? null;
  const aBranch = branchesOrModel?.selectedTreeAdaptiveBranchReceipt ?? null;
  if (!uObj && !rDiag && !aBranch) return "";

  const eqPills = [];
  if (typeof uObj?.objectiveScore === "number") {
    eqPills.push(`<span class="tree-memory-metric is-origin">J_unified = ${uObj.objectiveScore.toFixed(4)}</span>`);
    eqPills.push(`<span class="tree-memory-metric">Q* = ${Number(uObj.bestQuality ?? 0).toFixed(4)} (best SPR = ${Number(uObj.bestSpr ?? 0).toFixed(2)})</span>`);
    eqPills.push(`<span class="tree-memory-metric">Revisions = ${uObj.discoveryRevisions ?? 0} · Batches = ${uObj.sequentialBatches ?? 0} · SDK Calls = ${uObj.sdkAttempts ?? 0}</span>`);
  }
  if (rDiag?.regime) {
    eqPills.push(`<span class="tree-memory-metric is-diag">Regime: ${escapeHtml(rDiag.regime)} (INV=${rDiag.invFailureCount ?? 0}, DOM=${rDiag.domFailureCount ?? 0})</span>`);
  }
  if (aBranch?.branchCount) {
    eqPills.push(`<span class="tree-memory-metric">Adaptive Branches: ${aBranch.branchCount} (${escapeHtml(aBranch.reason || "shared plan")})</span>`);
  }
  if (eqPills.length === 0) return "";
  const treeLabel = escapeHtml(branchesOrModel?.selectedTreeId || "T1");
  return `<div class="task-plan-box" style="margin-bottom:10px;padding:8px 12px;border:1px solid #2d5d4b;border-radius:8px;background:#101c19;"><div class="task-plan-label" style="color:#8ad9bd;font-size:10px;font-weight:700;margin-bottom:5px;">Unified Equation &amp; Trial-and-Error Telemetry (${treeLabel})</div><div class="tree-memory-metrics-bar">${eqPills.join("")}</div></div>\n`;
}

/**
 * Browser / test runner DOM mounting helper.
 * Safely mounts branch comparison cards into a container element.
 * @param {HTMLElement|object|string} target 
 * @param {any} data 
 * @param {string|null} championBranchId 
 * @returns {boolean}
 */
export function renderBranchCardsToElement(target, data, championBranchId = null) {
  if (!target) return false;
  let container = target;
  if (typeof target === "string") {
    if (typeof document !== "undefined") {
      container = document.querySelector(target);
    } else {
      return false;
    }
  }
  if (!container || typeof container !== "object") return false;

  let model = data;
  if (data && typeof data === "object" && !Array.isArray(data) && !Array.isArray(data.branches)) {
    model = buildBranchComparisonModel(data);
  }
  const html = renderBranchCards(model, championBranchId);
  container.innerHTML = html;
  return true;
}


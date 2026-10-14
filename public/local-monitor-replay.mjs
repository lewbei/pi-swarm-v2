// Pure ESM Replay Timeline Scrubber & State Reconstruction Engine
// Zero external npm dependencies

/**
 * Normalizes branch ID into canonical string ("1", "2", "3", "4") or null.
 */
function normalizeBranch(id) {
  if (id === null || id === undefined) return null;
  const str = String(id).trim();
  const letterMap = { a: "1", b: "2", c: "3", d: "4" };
  const lower = str.toLowerCase();
  if (lower in letterMap) return letterMap[lower];
  const m = lower.match(/^(?:branch[-_\s]*|b)?([1-4])$/i);
  return m ? m[1] : null;
}

/**
 * Normalizes role string to canonical lowercase.
 */
function normalizeRole(role) {
  if (!role) return "unknown";
  const r = String(role).trim().toLowerCase();
  if (r.includes("plan")) return "planner";
  if (r.includes("verif") || r.includes("check")) return "verifier";
  if (r.includes("work") || r.includes("exec") || r.includes("agent")) return "worker";
  return r;
}

/**
 * Parses timestamp to integer milliseconds, returns 0 if invalid.
 */
function parseTime(val) {
  if (!val) return 0;
  const t = typeof val === "number" ? val : Date.parse(val);
  return Number.isFinite(t) ? t : 0;
}

/**
 * Extracts and chronologically indexes all replay steps across planner, worker, and verifier.
 *
 * @param {object} snapshot - Live monitor snapshot or persisted run object
 * @returns {Array<{ stepIndex: number, timestamp: string | null, event: string, branchId: string | null, role: string, attemptId: string | null, phase: string, summary: string, rawEvent: any }>}
 */
export function indexTimelineSteps(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return [];

  const rawSteps = [];
  let seq = 0;

  // 1. Ingest recorded events from snapshot.events
  if (Array.isArray(snapshot.events)) {
    for (const ev of snapshot.events) {
      seq++;
      const timeMs = parseTime(ev.timestamp ?? ev.at ?? ev.time ?? ev.startedAt);
      const role = normalizeRole(ev.role ?? ev.category ?? ev.kind);
      const branchId = normalizeBranch(ev.branchId ?? ev.branch ?? ev.arm);
      const attemptId = ev.attemptId ?? ev.attempt ?? (ev.id ? String(ev.id) : null);
      const eventType = String(ev.event ?? ev.type ?? ev.kind ?? "event");
      const summary = ev.summary ?? ev.label ?? ev.text ?? `${eventType} [${role}]`;

      rawSteps.push({
        seq,
        timeMs,
        timestamp: ev.timestamp ?? ev.at ?? (timeMs > 0 ? new Date(timeMs).toISOString() : null),
        event: eventType,
        branchId,
        role,
        attemptId,
        phase: role === "planner" ? "planning" : role === "verifier" ? "verification" : "execution",
        summary: String(summary),
        rawEvent: ev,
      });
    }
  }

  // 2. Ingest attempts from trees / branches / attempts if events were empty
  if (rawSteps.length === 0 && Array.isArray(snapshot.trees)) {
    for (const tree of snapshot.trees) {
      if (Array.isArray(tree.branches)) {
        for (const branch of tree.branches) {
          const branchId = normalizeBranch(branch.branchId ?? branch.id);
          if (Array.isArray(branch.revisions)) {
            for (const rev of branch.revisions) {
              if (Array.isArray(rev.attempts)) {
                for (const att of rev.attempts) {
                  seq++;
                  const timeMs = parseTime(att.startedAt ?? att.at);
                  const role = normalizeRole(att.role);
                  rawSteps.push({
                    seq,
                    timeMs,
                    timestamp: att.startedAt ?? att.at ?? (timeMs > 0 ? new Date(timeMs).toISOString() : null),
                    event: "attempt_" + (att.status ?? "recorded"),
                    branchId,
                    role,
                    attemptId: att.attemptId ?? att.id ?? String(seq),
                    phase: role === "planner" ? "planning" : role === "verifier" ? "verification" : "execution",
                    summary: att.label ?? `Attempt ${att.attempt ?? seq} (${role})`,
                    rawEvent: att,
                  });
                }
              }
            }
          }
        }
      }
    }
  }

  // 3. Ingest run-level messages if events were sparse
  if (rawSteps.length === 0 && Array.isArray(snapshot.messages)) {
    for (const msg of snapshot.messages) {
      seq++;
      const timeMs = parseTime(msg.timestamp ?? msg.at);
      const role = normalizeRole(msg.role);
      const branchId = normalizeBranch(msg.branchId);
      rawSteps.push({
        seq,
        timeMs,
        timestamp: msg.timestamp ?? msg.at ?? null,
        event: "message",
        branchId,
        role,
        attemptId: msg.attemptId ?? null,
        phase: role === "planner" ? "planning" : role === "verifier" ? "verification" : "execution",
        summary: msg.text ? msg.text.slice(0, 80) : `Message from ${role}`,
        rawEvent: msg,
      });
    }
  }

  // Sort steps: first by timeMs (if non-zero), then by seq order
  rawSteps.sort((a, b) => {
    if (a.timeMs > 0 && b.timeMs > 0 && a.timeMs !== b.timeMs) {
      return a.timeMs - b.timeMs;
    }
    if (a.timeMs > 0 && b.timeMs === 0) return -1;
    if (b.timeMs > 0 && a.timeMs === 0) return 1;
    return a.seq - b.seq;
  });

  // Assign 0-based sequential stepIndex
  return rawSteps.map((step, index) => ({
    stepIndex: index,
    timestamp: step.timestamp,
    event: step.event,
    branchId: step.branchId,
    role: step.role,
    attemptId: step.attemptId,
    phase: step.phase,
    summary: step.summary,
    rawEvent: step.rawEvent,
  }));
}

/**
 * Reconstructs the workspace, active role, active branch, and cumulative metrics at stepIndex.
 *
 * @param {Array} indexedSteps - Array produced by indexTimelineSteps()
 * @param {number} stepIndex - Target step index (0-based)
 * @returns {object} Reconstructed state
 */
export function reconstructStateAtStep(indexedSteps, stepIndex) {
  if (!Array.isArray(indexedSteps) || indexedSteps.length === 0) {
    return {
      currentStep: 0,
      totalSteps: 0,
      isAtLiveTail: true,
      activeBranch: null,
      activeRole: null,
      activeAttemptId: null,
      eventsUpToStep: [],
      messagesUpToStep: [],
      cumulativeCost: { totalTokens: 0, promptTokens: 0, completionTokens: 0, requestCount: 0, toolCallCount: 0 },
      branchStates: {
        "1": { status: "pending", latestRevision: null, activeRole: null },
        "2": { status: "pending", latestRevision: null, activeRole: null },
        "3": { status: "pending", latestRevision: null, activeRole: null },
        "4": { status: "pending", latestRevision: null, activeRole: null },
      },
    };
  }

  // Clamp stepIndex
  const maxIndex = indexedSteps.length - 1;
  const clampedIndex = Math.max(0, Math.min(Math.floor(Number(stepIndex) || 0), maxIndex));
  const stepsSlice = indexedSteps.slice(0, clampedIndex + 1);
  const currentStepRecord = indexedSteps[clampedIndex];

  let activeBranch = currentStepRecord.branchId;
  let activeRole = currentStepRecord.role;
  let activeAttemptId = currentStepRecord.attemptId;

  // If current step record lacks branch/role, scan backward in slice
  if (!activeBranch) {
    for (let i = clampedIndex - 1; i >= 0; i--) {
      if (indexedSteps[i].branchId) {
        activeBranch = indexedSteps[i].branchId;
        break;
      }
    }
  }
  if (!activeRole || activeRole === "unknown") {
    for (let i = clampedIndex - 1; i >= 0; i--) {
      if (indexedSteps[i].role && indexedSteps[i].role !== "unknown") {
        activeRole = indexedSteps[i].role;
        break;
      }
    }
  }

  // Branch states tracking
  const branchStates = {
    "1": { status: "pending", latestRevision: null, activeRole: null, eventCount: 0 },
    "2": { status: "pending", latestRevision: null, activeRole: null, eventCount: 0 },
    "3": { status: "pending", latestRevision: null, activeRole: null, eventCount: 0 },
    "4": { status: "pending", latestRevision: null, activeRole: null, eventCount: 0 },
  };

  const messagesUpToStep = [];
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let requestCount = 0;
  let toolCallCount = 0;

  for (const step of stepsSlice) {
    const raw = step.rawEvent ?? {};
    if (step.branchId && branchStates[step.branchId]) {
      branchStates[step.branchId].eventCount++;
      branchStates[step.branchId].activeRole = step.role;
      if (step.event.includes("pass") || step.event.includes("verdict")) {
        branchStates[step.branchId].status = "verified";
      } else if (step.event.includes("fail") || step.event.includes("block")) {
        branchStates[step.branchId].status = "failed";
      } else {
        branchStates[step.branchId].status = "active";
      }
    }

    // Accumulate metrics if present
    if (raw.tokens || raw.usage) {
      const u = raw.tokens ?? raw.usage ?? {};
      promptTokens += Number(u.promptTokens ?? u.prompt ?? 0);
      completionTokens += Number(u.completionTokens ?? u.completion ?? 0);
      totalTokens += Number(u.totalTokens ?? u.total ?? (promptTokens + completionTokens));
    }
    if (raw.request || step.event === "turn_start" || step.event === "provider_call") {
      requestCount++;
    }
    if (step.event === "tool_call" || raw.toolCallId || raw.tool) {
      toolCallCount++;
    }

    // Collect messages
    if (step.event === "message" || raw.text || raw.content || raw.messageId) {
      messagesUpToStep.push({
        id: step.attemptId ?? `step-${step.stepIndex}`,
        role: step.role,
        branchId: step.branchId,
        at: step.timestamp,
        text: raw.text ?? raw.content ?? step.summary,
      });
    }
  }

  return {
    currentStep: clampedIndex,
    totalSteps: indexedSteps.length,
    isAtLiveTail: clampedIndex === maxIndex,
    currentStepRecord,
    activeBranch,
    activeRole,
    activeAttemptId,
    eventsUpToStep: stepsSlice,
    messagesUpToStep,
    cumulativeCost: {
      totalTokens,
      promptTokens,
      completionTokens,
      requestCount,
      toolCallCount,
    },
    branchStates,
  };
}

/**
 * Creates an interactive replay playback controller.
 *
 * @param {object} options
 * @param {Array} options.steps - Indexed timeline steps
 * @param {function} options.onStepChange - Callback invoked when step changes: (state) => void
 * @param {number} [options.playbackSpeedMs=800] - Interval between automatic step advances
 * @param {number} [options.initialIndex=0] - Initial step index
 * @returns {object} Controller API
 */
export function createReplayController({ steps = [], onStepChange, playbackSpeedMs = 800, initialIndex = 0 } = {}) {
  let currentIndex = Math.max(0, Math.min(Math.floor(Number(initialIndex) || 0), Math.max(0, steps.length - 1)));
  let playing = false;
  let timerId = null;

  function notify() {
    if (typeof onStepChange === "function") {
      const state = reconstructStateAtStep(steps, currentIndex);
      onStepChange(state);
    }
  }

  function pause() {
    playing = false;
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function play() {
    if (steps.length === 0) return;
    if (currentIndex >= steps.length - 1) {
      currentIndex = 0;
    }
    playing = true;
    if (timerId !== null) clearInterval(timerId);
    timerId = setInterval(() => {
      if (currentIndex < steps.length - 1) {
        currentIndex++;
        notify();
      } else {
        pause();
        notify();
      }
    }, playbackSpeedMs);
    notify();
  }

  function stepForward() {
    pause();
    if (currentIndex < steps.length - 1) {
      currentIndex++;
      notify();
    }
  }

  function stepBackward() {
    pause();
    if (currentIndex > 0) {
      currentIndex--;
      notify();
    }
  }

  function goToStep(index) {
    pause();
    const clamped = Math.max(0, Math.min(Math.floor(Number(index) || 0), Math.max(0, steps.length - 1)));
    currentIndex = clamped;
    notify();
  }

  function jumpToLive() {
    goToStep(Math.max(0, steps.length - 1));
  }

  function jumpToStart() {
    goToStep(0);
  }

  function setSteps(nextSteps = []) {
    if (!Array.isArray(nextSteps)) return;
    const wasAtLiveTail = steps.length === 0 || currentIndex >= steps.length - 1;
    steps = nextSteps;
    const maxIdx = Math.max(0, steps.length - 1);
    if (playing) {
      currentIndex = Math.max(0, Math.min(currentIndex, maxIdx));
    } else if (wasAtLiveTail) {
      currentIndex = maxIdx;
    } else {
      currentIndex = Math.max(0, Math.min(currentIndex, maxIdx));
    }
  }

  function destroy() {
    pause();
  }

  return {
    play,
    pause,
    stepForward,
    stepBackward,
    goToStep,
    jumpToLive,
    jumpToStart,
    setSteps,
    destroy,
    isPlaying: () => playing,
    getCurrentStep: () => currentIndex,
    getTotalSteps: () => steps.length,
  };
}

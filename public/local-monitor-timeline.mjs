const START_END_TYPES = new Map([
  ["agent_start", ["agent", "agent_end"]],
  ["turn_start", ["turn", "turn_end"]],
  ["tool_execution_start", ["tool", "tool_execution_end"]],
  ["tool_call_start", ["tool", "tool_call_end"]],
  ["request_start", ["request", "request_end"]],
]);
const END_START_TYPES = new Map([...START_END_TYPES].map(([start, [kind, end]]) => [end, [kind, start]]));
const TIMELINE_LANES = Object.freeze([
  Object.freeze({ key: "input", label: "Input" }),
  Object.freeze({ key: "model", label: "Model" }),
  Object.freeze({ key: "tools", label: "Tools" }),
]);
const INPUT_EVENT_TYPES = new Set(["input", "user_input", "system_prompt", "prompt", "prompt_submitted", "task_input", "request", "revision_start", "branch_start"]);

function validTime(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || !value.trim()) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function normalizedType(event) {
  return String(event?.type ?? "unknown").toLowerCase().replace(/[\s-]+/g, "_");
}

function part(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function timelineLane(event) {
  const treeId = part(event?.treeId);
  const branchId = part(event?.branchId);
  const revisionId = part(event?.revisionId);
  const role = part(event?.role);
  const agent = part(event?.agent);
  const actor = role ?? agent ?? (branchId ? "branch" : treeId ? "tree" : "run");
  const identityKey = JSON.stringify([treeId, branchId, revisionId, actor, agent]);
  const type = normalizedType(event);
  const messageRole = (part(event?.message?.role) ?? role)?.toLowerCase();
  const hasInputMessage = Array.isArray(event?.messages) && event.messages.some(message => {
    const savedRole = part(message?.role)?.toLowerCase();
    return savedRole === "user" || savedRole === "system" || savedRole === "prompt";
  });
  const isTool = type.includes("tool") || part(event?.toolName) !== null
    || part(event?.toolCallId) !== null || part(event?.toolCall?.id) !== null;
  const key = isTool ? "tools"
    : INPUT_EVENT_TYPES.has(type) || messageRole === "user" || messageRole === "system" || messageRole === "prompt" || hasInputMessage ? "input"
      : "model";
  const definition = TIMELINE_LANES.find(lane => lane.key === key);
  return { ...definition, identityKey, treeId, branchId, revisionId, actor, agent };
}

function correlation(event) {
  const details = event?.details ?? {};
  const value = event?.toolCallId ?? details.toolCallId ?? details.httpAttemptId ?? details.attempt ?? details.number;
  return value === null || value === undefined || value === "" ? null : String(value);
}

function recordKey(event, sourceIndex) {
  return event?.eventKey ?? JSON.stringify([event?.stream ?? null, event?.at ?? null, event?.type ?? null,
    event?.treeId ?? null, event?.branchId ?? null, event?.revisionId ?? null, sourceIndex]);
}

function niceInterval(raw) {
  if (!(raw > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const scaled = raw / power;
  return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10) * power;
}

function makeTicks(minMs, maxMs, width) {
  if (minMs === null || maxMs === null) return [];
  if (minMs === maxMs) return [{ atMs: minMs, xPx: width / 2 }];
  if (width < 280) return [{ atMs: minMs, xPx: 0 }, { atMs: maxMs, xPx: width }];
  const spanMs = maxMs - minMs;
  const stepMs = niceInterval(spanMs / Math.max(2, Math.floor(width / 150)));
  const ticks = [];
  for (let atMs = Math.ceil(minMs / stepMs) * stepMs; atMs <= maxMs; atMs += stepMs) {
    const xPx = ((atMs - minMs) / spanMs) * width;
    if (xPx > 0 && xPx < 68) continue;
    if (xPx < width && width - xPx < 68) continue;
    ticks.push({ atMs, xPx });
    if (ticks.length >= 40) break;
  }
  if (!ticks.length || ticks[0].atMs > minMs) ticks.unshift({ atMs: minMs, xPx: 0 });
  if (ticks.at(-1).atMs < maxMs) ticks.push({ atMs: maxMs, xPx: width });
  return ticks;
}

export function timelineDurationHitTopPx(barSlot) {
  const slot = Number.isSafeInteger(barSlot) && barSlot >= 0 ? barSlot : 0;
  return 20 + slot * 16;
}

export function timelineDurationHitHeightPx() {
  return 15;
}

export function rememberTimelineScroll(view, timeline) {
  if (!view || !timeline) return;
  view.timelineInitialized = true;
  view.timelineScrollTop = timeline.scrollTop;
  view.timelineScrollLeft = timeline.scrollLeft;
}

export function buildTimelineModel(events, { zoom = 1, fitWidth = null, minWidth = 980, maxWidth = 12000, includeSpanBounds = true } = {}) {
  const decorated = (Array.isArray(events) ? events : []).map((event, sourceIndex) => {
    const lane = timelineLane(event);
    return { event, sourceIndex, key: recordKey(event, sourceIndex), lane, atMs: validTime(event?.at) };
  });
  const timed = decorated.filter(item => item.atMs !== null)
    .sort((a, b) => a.atMs - b.atMs || a.sourceIndex - b.sourceIndex);
  const untimed = decorated.filter(item => item.atMs === null).sort((a, b) => a.sourceIndex - b.sourceIndex);

  const lanesByKey = new Map(TIMELINE_LANES.map(lane => [lane.key, { ...lane, events: [], untimedEvents: [] }]));
  const laneFor = lane => lanesByKey.get(lane.key);
  for (const item of timed) {
    const lane = laneFor(item.lane);
    lane.events.push({ ...item, xPx: null, endPending: false, unmatchedEnd: false });
  }
  for (const item of untimed) laneFor(item.lane).untimedEvents.push(item);

  const spans = [];
  const pending = [];
  const unmatchedEnds = [];
  const incompleteIntervals = [];
  const stacks = new Map();
  const explicitlySpanned = new Set();
  for (const item of [...timed, ...untimed]) {
    const explicitStartMs = validTime(item.event?.details?.startedAt);
    const explicitEndMs = validTime(item.event?.details?.finishedAt);
    if (explicitStartMs !== null && explicitEndMs !== null && explicitEndMs >= explicitStartMs) {
      spans.push({
        laneKey: item.lane.key, laneLabel: item.lane.label, kind: "recorded", event: item.event,
        eventKey: item.key, startMs: explicitStartMs, endMs: explicitEndMs, durationMs: explicitEndMs - explicitStartMs,
      });
      explicitlySpanned.add(item.key);
    } else if (explicitStartMs !== null && explicitEndMs === null) {
      incompleteIntervals.push({ ...item, kind: "recorded", startMs: explicitStartMs });
    }

    if (item.atMs === null) continue;

    const type = normalizedType(item.event);
    const startInfo = START_END_TYPES.get(type);
    const endInfo = END_START_TYPES.get(type);
    if (startInfo) {
      const [kind, endType] = startInfo;
      const stackKey = JSON.stringify([item.lane.key, item.lane.identityKey, kind, endType]);
      if (!stacks.has(stackKey)) stacks.set(stackKey, []);
      if (!explicitlySpanned.has(item.key)) stacks.get(stackKey).push({ ...item, kind, endType });
    } else if (endInfo) {
      const [kind, startType] = endInfo;
      const stackKey = JSON.stringify([item.lane.key, item.lane.identityKey, kind, type]);
      const stack = stacks.get(stackKey) ?? [];
      const endCorrelation = correlation(item.event);
      let matchIndex = -1;
      const exactMatches = endCorrelation === null ? [] : stack.flatMap((start, index) =>
        correlation(start.event) === endCorrelation ? [index] : []);
      if (exactMatches.length === 1) matchIndex = exactMatches[0];
      else if (exactMatches.length === 0 && stack.length === 1
        && (endCorrelation === null || correlation(stack[0].event) === null)) matchIndex = 0;
      if (matchIndex < 0) unmatchedEnds.push({ ...item, kind, startType });
      else {
        const [start] = stack.splice(matchIndex, 1);
        spans.push({
          laneKey: item.lane.key, laneLabel: item.lane.label, kind, event: start.event,
          eventKey: start.key, endEvent: item.event, endEventKey: item.key,
          startMs: start.atMs, endMs: item.atMs, durationMs: item.atMs - start.atMs,
        });
      }
    }
  }
  for (const stack of stacks.values()) {
    for (const start of stack) pending.push(start);
  }
  const completedKeys = new Set(spans.map(span => span.eventKey));
  const pendingKeys = new Set(pending.map(item => item.key));
  for (const item of incompleteIntervals) {
    if (!completedKeys.has(item.key) && !pendingKeys.has(item.key)) {
      pending.push(item);
      pendingKeys.add(item.key);
    }
  }
  pending.sort((a, b) => a.sourceIndex - b.sourceIndex);

  const rangeValues = timed.map(item => item.atMs);
  if (includeSpanBounds || rangeValues.length === 0) {
    for (const span of spans) rangeValues.push(span.startMs, span.endMs);
  }
  const minMs = rangeValues.length ? Math.min(...rangeValues) : null;
  const maxMs = rangeValues.length ? Math.max(...rangeValues) : null;
  const spanMs = minMs === null || maxMs === null ? 0 : maxMs - minMs;
  const safeZoom = Number.isFinite(zoom) ? Math.max(0.001, Math.min(4, zoom)) : 1;
  const baseWidth = Math.min(maxWidth, Math.max(minWidth, (spanMs / 3_600_000) * 600));
  const width = Math.max(48, Math.min(maxWidth, Number.isFinite(fitWidth) && fitWidth > 0 ? fitWidth : baseWidth * safeZoom));
  const inset = 12;
  const xFor = atMs => spanMs === 0 ? width / 2 : inset + ((atMs - minMs) / spanMs) * (width - inset * 2);

  const unmatchedEndKeys = new Set(unmatchedEnds.map(item => item.key));
  const minMarkerSpacingPx = 12; // Compact markers aggregate nearby points during rendering.
  for (const lane of lanesByKey.values()) {
    const lastXBySlot = [];
    const groupsByTime = new Map();
    for (const item of lane.events) {
      item.xPx = xFor(item.atMs);
      const groupKey = String(item.atMs);
      let group = groupsByTime.get(groupKey);
      if (!group) {
        let slot = lastXBySlot.findIndex(lastX => item.xPx - lastX >= minMarkerSpacingPx);
        if (slot < 0) slot = lastXBySlot.length;
        lastXBySlot[slot] = item.xPx;
        group = { key: JSON.stringify([lane.key, item.atMs]), laneKey: lane.key, atMs: item.atMs,
          xPx: item.xPx, slot, items: [] };
        groupsByTime.set(groupKey, group);
      }
      group.items.push(item);
      item.slot = group.slot;
      item.groupKey = group.key;
      item.endPending = pendingKeys.has(item.key);
      item.unmatchedEnd = unmatchedEndKeys.has(item.key);
    }
    lane.pointGroups = [...groupsByTime.values()];
    lane.maxSlots = lastXBySlot.length;
    for (const item of lane.untimedEvents) item.endPending = pendingKeys.has(item.key);
  }
  const positionedSpans = spans.map(span => ({
    ...span,
    startXPx: xFor(span.startMs),
    endXPx: xFor(span.endMs),
    widthPx: xFor(span.endMs) - xFor(span.startMs),
  }));
  for (const span of positionedSpans) {
    span.hitWidthPx = Math.max(15, span.widthPx);
    const center = (span.startXPx + span.endXPx) / 2;
    span.hitLeftPx = Math.max(0, Math.min(width - span.hitWidthPx, center - span.hitWidthPx / 2));
    span.hitRightPx = span.hitLeftPx + span.hitWidthPx;
  }
  const spansByLane = new Map();
  for (const span of positionedSpans) {
    if (!spansByLane.has(span.laneKey)) spansByLane.set(span.laneKey, []);
    spansByLane.get(span.laneKey).push(span);
  }
  for (const lane of lanesByKey.values()) {
    const lastHitRightPxBySlot = [];
    const laneSpans = (spansByLane.get(lane.key) ?? []).sort((left, right) =>
      left.hitLeftPx - right.hitLeftPx || left.hitRightPx - right.hitRightPx || left.eventKey.localeCompare(right.eventKey));
    for (const span of laneSpans) {
      let slot = lastHitRightPxBySlot.findIndex(lastHitRightPx => span.hitLeftPx >= lastHitRightPx + 1);
      if (slot < 0) slot = lastHitRightPxBySlot.length;
      lastHitRightPxBySlot[slot] = span.hitRightPx;
      span.barSlot = slot;
    }
    lane.maxBarSlots = lastHitRightPxBySlot.length;
    lane.heightPx = lane.maxBarSlots
      ? Math.max(24, timelineDurationHitTopPx(lane.maxBarSlots - 1) + timelineDurationHitHeightPx())
      : 24;
  }
  const lanes = [...lanesByKey.values()];
  return {
    lanes,
    timedEvents: timed.map(item => ({ ...item, xPx: xFor(item.atMs), endPending: pendingKeys.has(item.key), unmatchedEnd: unmatchedEndKeys.has(item.key) })),
    untimedEvents: untimed.map(item => ({ ...item, endPending: pendingKeys.has(item.key) })),
    spans: positionedSpans,
    pending,
    unmatchedEnds,
    minMs,
    maxMs,
    spanMs,
    widthPx: width,
    baseWidthPx: baseWidth,
    ticks: makeTicks(minMs, maxMs, width).map(tick => ({ ...tick, xPx: xFor(tick.atMs) })),
  };
}

export function formatTimelineTick(atMs, spanMs) {
  const date = new Date(atMs);
  if (spanMs < 10_000) {
    const hh = String(date.getHours()).padStart(2, "0");
    const mm = String(date.getMinutes()).padStart(2, "0");
    const ss = String(date.getSeconds()).padStart(2, "0");
    const ms = String(date.getMilliseconds()).padStart(3, "0");
    return `${hh}:${mm}:${ss}.${ms}`;
  }
  let options;
  if (spanMs < 3_600_000) options = { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false };
  else if (spanMs < 86_400_000) options = { hour: "2-digit", minute: "2-digit", hour12: false };
  else options = { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false };
  return new Intl.DateTimeFormat(undefined, options).format(date);
}

export function formatTimelineDuration(durationMs) {
  if (!Number.isFinite(durationMs) || durationMs < 0) return "Duration unknown";
  if (durationMs < 1000) return `${Math.round(durationMs)} ms`;
  if (durationMs < 60_000) return `${(durationMs / 1000).toFixed(durationMs < 10_000 ? 2 : 1)} s`;
  if (durationMs < 3_600_000) return `${(durationMs / 60_000).toFixed(1)} min`;
  return `${(durationMs / 3_600_000).toFixed(1)} hr`;
}

import { buildTimelineModel, formatTimelineDuration, formatTimelineTick, rememberTimelineScroll, timelineDurationHitHeightPx, timelineDurationHitTopPx } from "./local-monitor-timeline.mjs";
import { attemptDisclosureIdentity, bindDisclosureState, filterConversationRecords, matchesConversationFilter, mergeConversationRecords, shouldAutoFollow } from "./local-monitor-conversations.mjs";
import { isCurrentSnapshotResponse, ledgerPageWindow } from "./local-monitor-state.mjs";
import { buildBranchComparisonModel, formatVerdictSummary, normalizeBranchId, renderBranchCards, renderBranchCardsToElement, renderTreeInheritedMemoryHtml } from "./local-monitor-branches.mjs";
import { createReplayController, indexTimelineSteps, reconstructStateAtStep } from "./local-monitor-replay.mjs";
import { exportSessionJson, generateStaticHtmlBundle, triggerDownload } from "./local-monitor-export.mjs";

const $ = (id) => document.getElementById(id);
const LEDGER_PAGE_SIZE = 200;
let currentSnapshot = null;
let selectedEventKey = null;
let currentVisibleEvents = [];
let currentRenderedPointGroups = [];
let currentInspectorScrollKey = null;
let currentSessionKey = null;
const initialViewParam = new URL(location.href).searchParams.get("view");
let currentView = initialViewParam === "conversations" ? "conversations" : initialViewParam === "branches" ? "branches" : "timeline";
let selectedConversationKey = new URL(location.href).searchParams.get("conversation");
let timelineZoom = 1;
let timelineFit = true;
let timelineFitWidth = 980;
let currentTimelineModel = null;
let currentConversationEntries = [];
let sessionIndex = { state: "loading", truncated: false, activeSessionKey: null, sessions: [] };
let userPinnedSession = Boolean(new URL(location.href).searchParams.get("sessionKey"));
let sessionRequestId = 0;
let snapshotRequestId = 0;
const sessionViews = new Map();
let toastTimer = null;
let replaySteps = [];
let replayController = null;
let currentReplayState = null;

function displayToast(msg) {
  const toast = $("toast");
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 1800);
}

function safeText(value, fallback = "Unknown") {
  if (value === null || value === undefined || value === "") return fallback;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try { return JSON.stringify(value); } catch { return fallback; }
}

function cleanText(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function statusClass(status) {
  const value = String(status ?? "unknown").toLowerCase();
  if (/interrupted/.test(value)) return "interrupted";
  if (/failed|error|blocked/.test(value)) return "bad";
  if (/completed|pass|succeed|verified/.test(value)) return "good";
  return "";
}

function statusToken(status) {
  return String(status ?? "unknown").toLowerCase().replace(/[^a-z0-9-]/g, "-");
}

function prettyStatus(status) {
  return safeText(status, "Unknown").replaceAll("_", " ").replaceAll("-", " ");
}

function formatTime(value, includeDate = false) {
  if (!value || !Number.isFinite(Date.parse(value))) return "Time unavailable";
  const date = new Date(value);
  return new Intl.DateTimeFormat(undefined, includeDate
    ? { dateStyle: "medium", timeStyle: "medium" }
    : { timeStyle: "medium" }).format(date);
}

function formatStoredTime(value) {
  if (typeof value === "number" && Number.isFinite(value)) return formatTime(new Date(value).toISOString(), true);
  return formatTime(value, true);
}

function element(tag, className = "", content = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== null && content !== undefined) node.textContent = String(content);
  return node;
}

function sessionView(sessionKey = currentSessionKey) {
  if (!sessionKey) return null;
  if (!sessionViews.has(sessionKey)) sessionViews.set(sessionKey, {
    view: currentView, selectedEventKey: null, timelineScrollTop: 0, timelineScrollLeft: 0, timelineInitialized: false,
    conversationKey: null, conversationScrollTop: 0, conversationTreeScrollTop: 0,
    branchesScrollTop: 0, selectedBranchTreeId: null,
    followLive: !new URL(location.href).searchParams.get("conversation"),
    disclosures: new Map(),
    ledgerPageStart: 0, ledgerScrollTop: 0, ledgerInitialized: false,
    inspectorTabs: new Map(), inspectorScrollPositions: new Map(),
    durationEnabled: false, collapseTurns: false, collapseCalls: false, timelineSearch: "",
  });
  return sessionViews.get(sessionKey);
}

function saveSessionView() {
  const view = sessionView();
  if (!view) return;
  view.view = currentView;
  view.selectedEventKey = selectedEventKey;
  view.conversationKey = selectedConversationKey;
  if ($("follow-live-toggle")?.checked !== undefined) {
    view.followLive = Boolean($("follow-live-toggle").checked);
  }
  if (currentView === "timeline") {
    view.timelineScrollTop = $("timeline").scrollTop;
    view.timelineScrollLeft = $("timeline").scrollLeft;
    view.ledgerScrollTop = $("event-ledger-list").scrollTop;
    view.ledgerPageStart = Number($("event-ledger-list").dataset.pageStart ?? view.ledgerPageStart);
    const selectedEvent = currentVisibleEvents.find(event => eventIdentity(event) === selectedEventKey);
    if (selectedEvent && currentInspectorScrollKey) {
      view.inspectorScrollPositions.set(currentInspectorScrollKey, $("selected-event").scrollTop);
    }
    view.timelineSearch = $("timeline-search").value;
    view.durationEnabled = $("duration-toggle").checked;
    view.collapseTurns = $("turns-toggle").checked;
    view.collapseCalls = $("calls-toggle").checked;
  }
  else if (currentView === "branches") {
    const scrollRegion = $("view-branches")?.querySelector(".branches-scroll") ?? $("view-branches");
    if (scrollRegion) view.branchesScrollTop = scrollRegion.scrollTop;
  }
  else {
    view.conversationScrollTop = $("conversation-history").scrollTop;
    view.conversationTreeScrollTop = $("conversation-tree").scrollTop;
  }
}

function sessionTreeIds(session) {
  if (Array.isArray(session?.treeIds) && session.treeIds.length > 0) return session.treeIds;
  if (Number.isSafeInteger(session?.treeCount) && session.treeCount > 1) {
    return Array.from({ length: session.treeCount }, (_, idx) => `T${idx + 1}`);
  }
  if (session?.latestTreeId && String(session.latestTreeId).toUpperCase() !== "T1") {
    return ["T1", String(session.latestTreeId)];
  }
  return ["T1"];
}

let currentSessionQuickFilter = "all";
let currentSessionFolder = "runs";
let userPinnedFolder = false;
let currentSessionSort = "grouped";
let customSessionFolders = new Set(["runs"]);
const sessionGroupOpenState = new Map([
  ["running", true],
  ["solved", true],
  ["unsolved", false],
]);

function parseSessionTaskInfo(session) {
  const raw = String(session?.taskTitle ?? "").trim();
  const codeAndParenMatch = raw.match(/\b(LCB\/\d+|HumanEval\/\d+)\s*(?:\(([^)]+)\))?/i);
  const code = codeAndParenMatch ? codeAndParenMatch[1].toUpperCase() : null;
  const numMatch = code ? code.match(/\/(\d+)$/) : null;
  const taskNumber = numMatch ? Number.parseInt(numMatch[1], 10) : null;
  const afterCodeParen = codeAndParenMatch?.[2] ?? null;
  let problemName = raw;
  let platformId = null;
  if (afterCodeParen) {
    const inside = afterCodeParen.trim();
    const parts = inside.split(/\s*[—–-]\s*/);
    if (parts.length >= 2) {
      platformId = parts[0].trim();
      problemName = parts.slice(1).join(" - ").trim();
    } else {
      problemName = inside;
    }
  } else if (code) {
    problemName = raw.replace(/^.*?\b(?:LCB\/\d+|HumanEval\/\d+)\s*:?\s*/i, "").trim() || code;
  }
  const primaryTitle = code
    ? `${code}${problemName && problemName !== code ? ` · ${problemName}` : ""}`
    : (raw || (session?.runId ? `Run · ${session.runId.slice(0, 12)}` : "Run ID not recorded"));
  return { code, taskNumber, problemName, platformId, primaryTitle };
}

function isSessionSolved(session) {
  const st = String(session?.status ?? "").toUpperCase();
  return st === "VERIFIED_CANDIDATE" || st === "VERIFIED_CANDIDATES" || st === "VERIFIED_CHAMPION"
    || (Number.isSafeInteger(session?.verifiedCandidateCount) && session.verifiedCandidateCount > 0);
}

function matchesSessionQuickFilter(session, filterMode) {
  if (!filterMode || filterMode === "all") return true;
  const st = String(session?.status ?? "").toUpperCase();
  const isSolved = isSessionSolved(session);
  switch (filterMode) {
    case "solved":
      return isSolved;
    case "running":
      return st === "RUNNING";
    case "failed":
      return !isSolved && st !== "RUNNING";
    case "t2": {
      const treeIds = sessionTreeIds(session);
      return treeIds.length > 1 || (Number.isSafeInteger(session?.treeCount) && session.treeCount > 1);
    }
    case "plan":
      return session?.runMode === "plan" || session?.runMode === "plan-then-execute";
    default:
      return true;
  }
}

function createSessionCardNode(session) {
  const item = element("div");
  item.setAttribute("role", "listitem");
  const button = element("button", "session-entry");
  button.type = "button";
  button.setAttribute("aria-pressed", String(session.sessionKey === currentSessionKey));
  const titleLine = element("span", "session-title-line");
  const taskInfo = parseSessionTaskInfo(session);
  titleLine.append(element("span", "session-title", taskInfo.primaryTitle));
  const treeIds = sessionTreeIds(session);
  const isMultiTree = treeIds.length > 1 || (Number.isSafeInteger(session.treeCount) && session.treeCount > 1);
  const badgesWrap = element("span", "session-badges-wrap");
  if (session.runMode && session.runMode !== "execute") {
    const modeLabel = session.runMode === "plan" ? "PLAN RSI" : "PLAN→EXEC";
    badgesWrap.append(element("span", "session-tree-badge is-multi-tree", modeLabel));
  }
  if (isMultiTree) {
    badgesWrap.append(element("span", "session-tree-badge is-multi-tree", treeIds.join(" → ")));
  }
  badgesWrap.append(element("span", `session-status ${statusClass(session.status) || "unknown"}`, prettyStatus(session.status)));
  titleLine.append(badgesWrap);
  button.append(titleLine);

  const subParts = [];
  if (taskInfo.platformId) subParts.push(taskInfo.platformId);
  if (session.championId) subParts.push(`★ ${session.championId}`);
  if (Number.isSafeInteger(session.verifiedCandidateCount) && session.verifiedCandidateCount > 0) {
    subParts.push(`${session.verifiedCandidateCount} verified`);
  }
  if (session.runId) subParts.push(`#${session.runId.slice(0, 8)}`);
  if (subParts.length > 0) {
    button.append(element("span", "session-provider", subParts.join(" · ")));
  }
  button.append(element("span", "session-meta", session.startedAt ? formatTime(session.startedAt, true) : "Start time not recorded"));
  button.addEventListener("click", () => void selectSession(session.sessionKey));
  item.append(button);
  return item;
}

function renderSessions() {
  const list = $("sessions");
  const savedScrollTop = list.scrollTop;
  const status = $("sessions-status");
  const query = $("session-search").value.trim().toLocaleLowerCase();
  const allSessions = sessionIndex.sessions ?? [];

  // Populate folder dropdown with any discovered session folders
  for (const s of allSessions) {
    if (s.sessionFolder) customSessionFolders.add(s.sessionFolder);
  }
  if (!userPinnedFolder) {
    const activeEntry = allSessions.find(s => s.sessionKey === sessionIndex.activeSessionKey)
      ?? allSessions.find(s => String(s.status ?? "").toUpperCase() === "RUNNING");
    if (activeEntry?.sessionFolder) {
      currentSessionFolder = activeEntry.sessionFolder;
    }
  }
  const folderSelect = $("session-folder-select");
  if (folderSelect && typeof folderSelect.replaceChildren === "function") {
    const folders = [...customSessionFolders];
    folderSelect.replaceChildren();
    for (const f of folders) {
      const countInFolder = allSessions.filter(s => (s.sessionFolder || "runs") === f).length;
      const solvedInFolder = allSessions.filter(s => (s.sessionFolder || "runs") === f && isSessionSolved(s)).length;
      const opt = element("option", "", `${f} (${solvedInFolder}/${countInFolder} solved)`);
      opt.value = f;
      if (f === currentSessionFolder) opt.selected = true;
      folderSelect.append(opt);
    }
  }

  const sessions = allSessions.filter(s => !s.sessionFolder || s.sessionFolder === currentSessionFolder || allSessions.every(x => !x.sessionFolder));
  const visible = sessions.filter(session => {
    if (!matchesSessionQuickFilter(session, currentSessionQuickFilter)) return false;
    if (!query) return true;
    const treeIds = sessionTreeIds(session);
    const isMultiTree = treeIds.length > 1 || (Number.isSafeInteger(session.treeCount) && session.treeCount > 1);
    const treeSearchTokens = isMultiTree
      ? `${treeIds.join(" ")} ${treeIds.join("->")} ${treeIds.join("→")} tree2 tree 2 multi-tree replan`
      : `${treeIds.join(" ")} tree1 tree 1`;
    return [
      session.runId, session.taskTitle, session.status, session.provider,
      session.model, session.startedAt, session.latestTreeId, session.championId, treeSearchTokens,
    ].some(value => String(value ?? "").toLocaleLowerCase().includes(query));
  });

  const sortByTaskNumber = (a, b) => {
    const na = parseSessionTaskInfo(a).taskNumber;
    const nb = parseSessionTaskInfo(b).taskNumber;
    if (na !== null && nb !== null && na !== nb) return na - nb;
    if (na !== null && nb === null) return -1;
    if (na === null && nb !== null) return 1;
    return String(b.startedAt ?? "").localeCompare(String(a.startedAt ?? ""));
  };
  if (currentSessionSort === "task-order") {
    visible.sort(sortByTaskNumber);
  }

  list.replaceChildren();
  $("session-count").textContent = (query || currentSessionQuickFilter !== "all")
    ? `${visible.length} / ${sessions.length}`
    : `${sessions.length} in ${currentSessionFolder}`;

  status.className = "sessions-status";
  if (sessionIndex.state === "loading") status.textContent = "Loading persisted sessions…";
  else if (sessionIndex.state === "unavailable" || sessionIndex.state === "missing") {
    status.textContent = "The local session index could not be read.";
    status.classList.add("is-error");
  } else if (sessionIndex.state === "empty" || !sessions.length) {
    status.textContent = `Session folder "${currentSessionFolder}" has 0 runs. Click ▶ Resume Benchmark to start running in "${currentSessionFolder}".`;
  } else if (sessionIndex.state === "partial") status.textContent = sessionIndex.truncated
    ? "Showing a bounded session index; some records may be omitted."
    : "Some saved run records could not be read.";
  else {
    const verifiedRuns = sessions.filter(isSessionSolved).length;
    const interruptedRuns = sessions.filter(s => String(s.status ?? "").toUpperCase() === "INTERRUPTED").length;
    const t2Runs = sessions.filter(s => sessionTreeIds(s).length > 1
      || (Number.isSafeInteger(s.treeCount) && s.treeCount > 1)).length;
    status.textContent = `Folder "${currentSessionFolder}": ${sessions.length} task${sessions.length === 1 ? "" : "s"}${verifiedRuns > 0 ? ` · ${verifiedRuns}/${sessions.length} solved` : ""}${interruptedRuns > 0 ? ` · ${interruptedRuns} interrupted` : ""}${t2Runs > 0 ? ` · ${t2Runs} multi-tree` : ""}`;
  }

  if (!visible.length && sessionIndex.state !== "loading") {
    list.append(element("p", "no-data", sessions.length ? "No saved runs match this filter." : `No tasks run yet in folder "${currentSessionFolder}".`));
    list.scrollTop = savedScrollTop;
    return;
  }

  const useGroupedSections = currentSessionSort === "grouped" && currentSessionQuickFilter === "all" && !query && visible.length > 4;
  if (useGroupedSections) {
    const runningGroup = visible.filter(s => String(s.status ?? "").toUpperCase() === "RUNNING").sort(sortByTaskNumber);
    const solvedGroup = visible.filter(s => String(s.status ?? "").toUpperCase() !== "RUNNING" && isSessionSolved(s)).sort(sortByTaskNumber);
    const otherGroup = visible.filter(s => String(s.status ?? "").toUpperCase() !== "RUNNING" && !isSessionSolved(s)).sort(sortByTaskNumber);
    const groups = [
      { key: "running", label: `⚡ Active / Running (${runningGroup.length})`, items: runningGroup, open: true },
      { key: "solved", label: `✓ Verified Solved (${solvedGroup.length})`, items: solvedGroup, open: true },
      { key: "unsolved", label: `✕ Unsolved / Interrupted (${otherGroup.length})`, items: otherGroup, open: runningGroup.length === 0 && solvedGroup.length === 0 },
    ].filter(g => g.items.length > 0);
    for (const grp of groups) {
      const det = element("details", "session-group-section");
      const savedOpen = sessionGroupOpenState.get(grp.key);
      det.open = typeof savedOpen === "boolean" ? savedOpen : grp.open;
      det.addEventListener("toggle", () => {
        sessionGroupOpenState.set(grp.key, det.open);
      });
      const sum = element("summary", "session-group-summary", grp.label);
      det.append(sum);
      const box = element("div", "session-group-items");
      for (const session of grp.items) {
        box.append(createSessionCardNode(session));
      }
      det.append(box);
      list.append(det);
    }
  } else {
    for (const session of visible) {
      list.append(createSessionCardNode(session));
    }
  }
  list.scrollTop = savedScrollTop;
}

function renderLoadingSnapshot() {
  const error = $("load-error");
  error?.remove();
  $("timeline-axis").replaceChildren();
  $("timeline-lanes").replaceChildren();
  $("timeline-untimed").replaceChildren();
  $("event-ledger-list").replaceChildren();
  $("inspector-tabs").replaceChildren();
  $("timeline-canvas").style.setProperty("--track-width", "980px");
  $("event-count").textContent = "Loading";
  $("empty-state").textContent = "Loading saved events…";
  $("empty-state").hidden = false;
  $("selected-event").replaceChildren(element("p", "empty-state", "Loading selected session…"));
  $("detail-position").textContent = "Loading";
  $("conversation-tree").replaceChildren(element("p", "no-data", "Loading saved branch and agent records…"));
  $("conversation-count").textContent = "Loading";
  $("conversation-tree-empty").hidden = true;
  $("conversation-history").replaceChildren(element("p", "empty-state", "Loading selected session…"));
  $("conversation-position").textContent = "Loading";
  if ($("branches-summary")) $("branches-summary").textContent = "Loading branches…";
  $("branches-container")?.replaceChildren(element("p", "empty-state", "Loading branch comparison…"));
}

function updateJumpButton() {
  const timeline = $("timeline");
  const atLatest = timeline.scrollWidth - timeline.clientWidth - timeline.scrollLeft <= 12;
  $("jump-latest").disabled = !currentSnapshot?.events?.length || atLatest;
}

function changeTimelineZoom(direction) {
  const timeline = $("timeline");
  const oldWidth = Math.max(1, timeline.scrollWidth);
  const centerRatio = (timeline.scrollLeft + timeline.clientWidth / 2) / oldWidth;
  if (timelineFit && currentTimelineModel) timelineZoom = currentTimelineModel.widthPx / currentTimelineModel.baseWidthPx;
  timelineFit = false;
  const minZoom = 48 / (currentTimelineModel?.baseWidthPx || 980);
  timelineZoom = Math.max(minZoom, Math.min(4, timelineZoom * direction));
  if (currentSnapshot) renderTimeline(currentSnapshot);
  timeline.scrollLeft = Math.max(0, centerRatio * timeline.scrollWidth - timeline.clientWidth / 2);
  const view = sessionView();
  if (view) view.timelineScrollLeft = timeline.scrollLeft;
  updateJumpButton();
}

function contentText(value) {
  if (typeof value === "string") return value;
  try { return JSON.stringify(value, null, 2); } catch { return safeText(value); }
}

function bindDetailsState(details, key, open = false) {
  const view = sessionView();
  if (!view) {
    details.open = Boolean(open);
    return details;
  }
  bindDisclosureState(details, view.disclosures, JSON.stringify([currentSessionKey, key]), open);
  return details;
}

function appendDisclosure(parent, title, value, { open = false, key = null } = {}) {
  const details = element("details", "detail-section");
  const owner = currentView === "conversations"
    ? ["conversation", selectedConversationKey]
    : ["event", selectedEventKey];
  bindDetailsState(details, key ?? [owner, title], open);
  details.append(element("summary", "", title));
  const body = element("div", "detail-section-body");
  if (typeof value === "string") body.append(element("pre", "event-content", value));
  else body.append(element("pre", "event-content", contentText(value)));
  details.append(body);
  parent.append(details);
  return details;
}

function appendMessageDisclosure(parent, message, index, ownerKey = ["message", index]) {
  const role = safeText(message?.role, `message ${index + 1}`);
  const content = message && Object.hasOwn(message, "content") ? message.content : message;
  appendDisclosure(parent, `Recorded ${role} message`, content, { key: [ownerKey, index, role] });
}

function eventIdentity(event) {
  if (event.eventKey) return event.eventKey;
  const details = event.details ?? {};
  return JSON.stringify([
    event.stream, event.at, event.type, event.label, event.role, event.treeId,
    event.branchId, event.revisionId, details.number ?? details.attempt,
    details.httpAttemptId, details.toolCallId,
  ]);
}

function isErrorEvent(event) {
  return Boolean(event.error) || event.isError === true
    || /error|failed|blocked/.test(`${event.type ?? ""} ${event.status ?? ""}`.toLowerCase());
}

function stripHiddenData(value) {
  if (Array.isArray(value)) return value.map(stripHiddenData).filter(item => item !== undefined);
  if (!value || typeof value !== "object") return value;
  const type = String(value.type ?? "").toLowerCase();
  if (/^(analysis|reasoning|thought|thinking)(?:_|$)/.test(type)) return undefined;
  const output = {};
  for (const [key, child] of Object.entries(value)) {
    if (/^(reasoning|analysis|thought|thinking)(?:_|$)/i.test(key)) continue;
    const safe = stripHiddenData(child);
    if (safe !== undefined) output[key] = safe;
  }
  return output;
}

function isHiddenMessage(message) {
  if (!message || typeof message !== "object") return false;
  const role = String(message.role ?? "").toLowerCase();
  const channel = [message.channel, message.meta?.channel, message.type]
    .filter(value => typeof value === "string").join(" ").toLowerCase();
  return /^(analysis|reasoning|thought|thinking)$/.test(role)
    || /(^|[\s_-])(analysis|reasoning|thought|thinking)([\s_-]|$)/.test(channel);
}

function isDisplayableMessage(message) {
  if (isHiddenMessage(message)) return false;
  const role = String(message?.role ?? "").toLowerCase();
  return !role || ["system", "user", "assistant", "prompt"].includes(role);
}

function messageText(message) {
  const value = message && Object.hasOwn(message, "content") ? message.content : message;
  return readableText(value);
}

function readableText(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(readableText).filter(Boolean).join(" ");
  if (typeof value === "object") {
    if (isHiddenMessage(value)) return "";
    if (typeof value.text === "string") return value.text;
    if (Object.hasOwn(value, "content")) return readableText(value.content);
    return contentText(stripHiddenData(value));
  }
  return "";
}

function eventMessages(event, attempt = null) {
  const source = Array.isArray(event?.messages) && event.messages.length ? event.messages
    : event?.message && typeof event.message === "object" ? [event.message]
      : attempt?.prompt?.state === "recorded" && Array.isArray(attempt.prompt.messages) ? attempt.prompt.messages : [];
  return source.filter(isDisplayableMessage);
}

function toolCallId(event) {
  const details = event?.details ?? {};
  const value = event?.toolCallId ?? details.toolCallId ?? event?.toolCall?.id ?? details.toolCall?.id;
  return value === null || value === undefined || value === "" ? null : String(value);
}

function explicitTurnId(event) {
  const details = event?.details ?? {};
  const value = event?.turnId ?? details.turnId ?? event?.turn?.id ?? details.turn?.id;
  return value === null || value === undefined || value === "" ? null : String(value);
}

function eventScopeIdentity(event) {
  return JSON.stringify([event?.treeId ?? null, event?.branchId ?? null, event?.revisionId ?? null,
    event?.role ?? null, event?.agent ?? null]);
}

function isToolEvent(event) {
  return String(event?.type ?? "").toLowerCase().includes("tool")
    || Boolean(event?.toolName) || toolCallId(event) !== null;
}

function isMessageEvent(event, messages = []) {
  const type = String(event?.type ?? "").toLowerCase();
  return messages.length > 0 || type.includes("message") || type.includes("prompt")
    || event?.messageState === "recorded" || event?.messageState === "not-recorded";
}

function toolData(event, attempt = null) {
  const details = event?.details ?? {};
  const executions = Array.isArray(details.toolExecutions) ? details.toolExecutions
    : Array.isArray(event?.toolExecutions) ? event.toolExecutions
      : Array.isArray(attempt?.toolExecutions) ? attempt.toolExecutions : [];
  const callId = toolCallId(event);
  const candidates = executions.filter(execution => {
    const executionCallId = execution?.toolCallId ?? execution?.callId ?? execution?.id;
    if (callId && executionCallId != null) return String(executionCallId) === callId;
    return Boolean(event?.toolName && execution?.toolName === event.toolName);
  });
  const execution = candidates.length === 1 ? candidates[0]
    : !callId && !event?.toolName && executions.length === 1 ? executions[0] : null;
  const input = event?.toolInput ?? details.toolInput ?? details.input ?? details.arguments ?? details.args
    ?? event?.toolCall?.arguments ?? details.toolCall?.arguments
    ?? execution?.toolInput ?? execution?.input ?? execution?.arguments ?? execution?.args;
  const result = event?.toolResult ?? details.result ?? details.output ?? details.toolResult
    ?? execution?.result ?? execution?.output;
  const schema = event?.toolSchema ?? event?.toolDefinition ?? details.toolSchema ?? details.toolDefinition
    ?? details.schema ?? event?.toolCall?.schema ?? details.toolCall?.schema
    ?? execution?.schema ?? execution?.toolSchema ?? execution?.toolDefinition;
  return { executions, execution, input, result, schema };
}

function eventPreviewText(event, snapshot) {
  const attempt = findMatchingAttempt(event, snapshot);
  const messages = eventMessages(event, attempt);
  if (isToolEvent(event)) {
    const data = toolData(event, attempt);
    const name = event.toolName ?? data.execution?.toolName ?? "tool name unavailable";
    const args = data.input === undefined ? "arguments unavailable" : readableText(data.input);
    const result = data.result === undefined ? "result unavailable" : readableText(data.result);
    return name + " · args: " + (args || "unavailable") + " · result: " + (result || "unavailable");
  }
  const text = messages.map(messageText).filter(Boolean).join(" · ");
  if (text) return text;
  const details = event.details ?? {};
  const fallback = [
    event.label, event.status ? prettyStatus(event.status) : null,
    event.error ? readableText(event.error) : null,
    details.reason, details.armId,
  ].filter(Boolean).map(safeText);
  return fallback.join(" · ") || "No saved text preview";
}

function eventSearchText(event, snapshot) {
  const attempt = findMatchingAttempt(event, snapshot);
  const tool = isToolEvent(event) ? toolData(event, attempt) : null;
  return [
    event.type, event.status, event.label, event.role, event.agent, event.treeId, event.branchId,
    event.revisionId, event.toolName, timelineSummary(event), eventPreviewText(event, snapshot),
    ...eventMessages(event, attempt).map(messageText),
    tool?.input === undefined ? "" : readableText(tool.input),
    tool?.result === undefined ? "" : readableText(tool.result),
    contentText(stripHiddenData(event.details ?? {})),
  ].filter(Boolean).join(" ").toLocaleLowerCase();
}

function renderTop(snapshot) {
  const run = snapshot.run;
  const stream = snapshot.stream;
  const runTreeIds = Array.isArray(run?.trees) ? run.trees.map(t => t?.treeId).filter(Boolean) : [];
  const treeProgression = runTreeIds.length > 1 ? ` · Trees ${runTreeIds.join(" → ")}` : "";
  $("source-label").textContent = stream?.sourceLabel ?? stream?.label ?? "Source unavailable";
  $("run-title").textContent = run?.id ? `Pi Swarm run · ${String(run.id).slice(0, 12)}` : "Pi Swarm run · ID unavailable";
  $("run-subtitle").textContent = run?.provider && run?.model
    ? `${run.provider} · ${run.model}${treeProgression}` : `Provider and model not recorded${treeProgression}`;
  const status = run?.status ?? "unknown";
  const badge = $("run-status");
  badge.textContent = prettyStatus(status);
  badge.className = `status-badge status-${statusToken(status)}`;
  const times = [];
  if (run?.startedAt) times.push(`Started ${formatTime(run.startedAt, true)}`);
  if (run?.finishedAt) times.push(`Finished ${formatTime(run.finishedAt, true)}`);
  $("run-time").textContent = times.join(" · ") || "Run timestamps not recorded";

  const budget = snapshot.budget ?? {};
  const usage = run?.usage;
  const nativeHttpObserved = usage?.physicalAttemptAccounting?.nativeHttpAttemptsObserved;
  const sdkTurns = usage?.totals?.attempts ?? snapshot.attempts?.length ?? null;
  const toolCalls = usage?.totals?.toolCallsKnown ?? null;
  if (Number.isSafeInteger(budget.charged) && Number.isSafeInteger(budget.total)) {
    $("metric-budget").textContent = `${budget.charged} / ${budget.total}`;
  } else if (Number.isSafeInteger(nativeHttpObserved)) {
    $("metric-budget").textContent = `${nativeHttpObserved} HTTP calls`;
  } else if (Number.isSafeInteger(sdkTurns)) {
    $("metric-budget").textContent = `${sdkTurns} SDK turns`;
  } else {
    $("metric-budget").textContent = "Unknown";
  }
  const budgetNotes = [];
  if (runTreeIds.length > 1) budgetNotes.push(`Trees ${runTreeIds.join(" → ")}`);
  if (Number.isSafeInteger(budget.dispatched)) budgetNotes.push(`${budget.dispatched} HTTP dispatch${budget.dispatched === 1 ? "" : "es"}`);
  else if (Number.isSafeInteger(nativeHttpObserved)) budgetNotes.push(`${nativeHttpObserved} native HTTP dispatches`);
  if (Number.isSafeInteger(budget.remaining)) budgetNotes.push(`${budget.remaining} remaining`);
  if (Number.isSafeInteger(sdkTurns)) budgetNotes.push(`${sdkTurns} role attempt${sdkTurns === 1 ? "" : "s"}`);
  if (Number.isSafeInteger(toolCalls)) budgetNotes.push(`${toolCalls} tool call${toolCalls === 1 ? "" : "s"}`);
  if (Number.isSafeInteger(run?.verifiedCandidateCount)) budgetNotes.push(`${run.verifiedCandidateCount} verified`);
  $("metric-budget-note").textContent = budgetNotes.join(" · ") || "Charged attempts and dispatches not recorded";

  const apiRate = snapshot.apiRate ?? {};
  const rpmEl = $("metric-rpm");
  const rpmNoteEl = $("metric-rpm-note");
  if (rpmEl && rpmNoteEl) {
    const isRunningNow = String(run?.status ?? "").toUpperCase() === "RUNNING";
    const isNvidiaProvider = /nvidia/i.test(String(run?.provider ?? ""));
    const maxRpm = apiRate.maxRequestsPerMinute ?? (isNvidiaProvider ? 40 : null);
    if (isRunningNow && Number.isSafeInteger(apiRate.requestsInWindow)) {
      rpmEl.textContent = maxRpm ? `${apiRate.requestsInWindow} / ${maxRpm} RPM` : `${apiRate.requestsInWindow} RPM`;
    } else if (typeof apiRate.avgPerMinute === "number" && Number.isFinite(apiRate.avgPerMinute)) {
      rpmEl.textContent = maxRpm ? `${apiRate.avgPerMinute.toFixed(1)} / ${maxRpm} RPM` : `${apiRate.avgPerMinute.toFixed(1)} / min`;
    } else if (Number.isSafeInteger(apiRate.requestsInWindow)) {
      rpmEl.textContent = maxRpm ? `${apiRate.requestsInWindow} / ${maxRpm} RPM` : `${apiRate.requestsInWindow} RPM`;
    } else {
      rpmEl.textContent = maxRpm ? `0 / ${maxRpm} RPM` : "Unknown";
    }
    const rpmNotes = [];
    if (maxRpm === 40 || isNvidiaProvider) {
      rpmNotes.push("NVIDIA NIM max 40 RPM");
    } else if (maxRpm) {
      rpmNotes.push(`Max ${maxRpm} RPM`);
    }
    if (typeof apiRate.avgPerMinute === "number" && Number.isFinite(apiRate.avgPerMinute)) {
      rpmNotes.push(`Avg ${apiRate.avgPerMinute.toFixed(1)}/min`);
    }
    if (Number.isSafeInteger(apiRate.peakPerMinute)) {
      rpmNotes.push(maxRpm ? `Peak ${apiRate.peakPerMinute}/${maxRpm} RPM` : `Peak ${apiRate.peakPerMinute} RPM`);
    }
    if (Number.isSafeInteger(apiRate.totalCalls) && typeof apiRate.elapsedMs === "number" && apiRate.elapsedMs > 0) {
      rpmNotes.push(`${apiRate.totalCalls} calls in ${(apiRate.elapsedMs / 60000).toFixed(1)}m`);
    }
    if (Number.isSafeInteger(apiRate.retries429) && apiRate.retries429 > 0) {
      rpmNotes.push(`${apiRate.retries429}× HTTP 429`);
    }
    rpmNoteEl.textContent = rpmNotes.join(" · ") || "Rate telemetry unavailable";
  }

  const tokens = usage?.tokens;
  const complete = tokens?.completeness === "complete" && Number.isSafeInteger(tokens.total);
  const hasSubtotal = Number.isSafeInteger(tokens?.measuredSubtotal) && tokens.measuredSubtotal > 0;
  $("metric-usage").textContent = complete
    ? `${tokens.total.toLocaleString()} tokens`
    : hasSubtotal
      ? `≥ ${tokens.measuredSubtotal.toLocaleString()} tokens`
      : "Unknown";
  const usageNotes = [];
  const knownAttempts = usage?.knownSdkSubtotals?.total?.knownAttemptCount
    ?? usage?.knownSdkSubtotals?.input?.knownAttemptCount
    ?? usage?.measuredAttempts;
  const unknownAttempts = usage?.knownSdkSubtotals?.total?.unknownAttemptCount
    ?? usage?.knownSdkSubtotals?.input?.unknownAttemptCount;
  if (!complete && hasSubtotal && Number.isSafeInteger(knownAttempts) && knownAttempts > 0) {
    const totalAttempts = Number.isSafeInteger(unknownAttempts) ? knownAttempts + unknownAttempts : null;
    usageNotes.push(totalAttempts
      ? `${knownAttempts}/${totalAttempts} attempts measured (${tokens.measuredSubtotal.toLocaleString()} measured subtotal)`
      : `${tokens.measuredSubtotal.toLocaleString()} measured subtotal`);
  } else if (Number.isSafeInteger(tokens?.measuredSubtotal)) {
    usageNotes.push(`${tokens.measuredSubtotal.toLocaleString()} measured subtotal`);
  }
  if (Number.isSafeInteger(unknownAttempts) && unknownAttempts > 0) usageNotes.push(`${unknownAttempts} attempt${unknownAttempts === 1 ? "" : "s"} with unknown usage`);
  if (!complete && tokens?.reason) usageNotes.push(tokens.reason);
  $("metric-usage-note").textContent = usageNotes.join(" · ") || (complete ? "Complete usage recorded" : "No complete token usage record");

  const freshness = stream?.freshness;
  $("metric-freshness").textContent = freshness === "historical" ? "Historical"
    : freshness === "recent" ? "Recent local" : freshness === "stale" ? "Stale local" : "Unknown";
  const freshnessNote = stream?.lastEventAt ? `Last record ${formatTime(stream.lastEventAt)}` : "Last record time unknown";
  $("metric-freshness-note").textContent = stream?.mode === "live-tail" && stream?.ageMs != null
    ? `${freshnessNote} · local file age ${Math.round(stream.ageMs / 1000)}s` : freshnessNote;
}

function renderArms(snapshot) {
  const list = $("arms");
  list.replaceChildren();
  for (const arm of snapshot.arms ?? []) {
    const card = element("div", "arm-card");
    const title = element("div", "arm-title");
    title.append(element("span", "", arm.armId === "pi_swarm" ? "Pi Swarm" : "Baseline"));
    title.append(element("span", `inline-state ${statusClass(arm.status)}`, prettyStatus(arm.status)));
    card.append(title);
    const notes = [];
    if (arm.requestState) notes.push(`request ${prettyStatus(arm.requestState)}`);
    if (Number.isInteger(arm.actualHttpDispatches)) notes.push(`${arm.actualHttpDispatches} dispatch${arm.actualHttpDispatches === 1 ? "" : "es"}`);
    if (Number.isInteger(arm.chargedAttempts)) notes.push(`${arm.chargedAttempts} charged`);
    if (Number.isInteger(arm.processExitCode)) notes.push(`exit ${arm.processExitCode}`);
    if (arm.usageStatus) notes.push(`usage ${prettyStatus(arm.usageStatus)}`);
    card.append(element("div", "arm-note", notes.join(" · ") || "Outcome details not recorded"));
    list.append(card);
  }
  if (!snapshot.arms?.length) list.append(element("div", "no-data", "Arm records unavailable."));
}

function renderRoles(snapshot) {
  const roles = $("roles");
  roles.replaceChildren();
  const savedRoles = snapshot.run?.roles ?? [];
  $("role-count").textContent = `${savedRoles.length} role${savedRoles.length === 1 ? "" : "s"}`;
  for (const role of savedRoles) roles.append(element("span", "role-chip", role));
  if (!savedRoles.length) roles.append(element("div", "no-data", "Role records unavailable."));
}

function renderTrees(snapshot) {
  const trees = $("trees");
  trees.replaceChildren();
  if (!snapshot.run?.trees?.length) {
    trees.append(element("div", "no-data", "Tree records unavailable."));
    return;
  }
  for (const [treeIdx, tree] of snapshot.run.trees.entries()) {
    const card = element("div", "tree-card");
    const titleRow = element("div", "tree-title");
    titleRow.append(element("span", "", `${tree.treeId ?? "Tree"} · ${prettyStatus(tree.status)}`));
    if (tree.treeId) {
      const openBtn = element("button", "tree-jump-btn", "Open Tree");
      openBtn.type = "button";
      openBtn.addEventListener("click", () => {
        const view = sessionView();
        if (view) view.selectedBranchTreeId = tree.treeId;
        if (currentView === "branches") renderBranchesView(snapshot);
        else activateView("branches");
      });
      titleRow.append(openBtn);
    }
    card.append(titleRow);

    const inherited = tree.inheritedMemory ?? null;
    const receipt = tree.memoryReceipt ?? null;
    const priorOutcomeCount = inherited?.priorOutcomeCount ?? receipt?.priorOutcomeCount ?? 0;
    const diagCount = inherited?.diagnosticMemoryCount
      ?? receipt?.diagnosticMemoryCount
      ?? (Array.isArray(receipt?.suppliedDiagnosticMemoryIds) ? receipt.suppliedDiagnosticMemoryIds.length : 0);
    const verifiedCount = inherited?.verifiedMemoryCount ?? receipt?.verifiedMemoryCount ?? 0;
    const isolatedCount = inherited?.excludedPrivateMemoryCount ?? receipt?.excludedPrivateMemoryCount ?? 0;
    if (treeIdx > 0 || priorOutcomeCount > 0 || diagCount > 0 || tree.memorySection) {
      const fromTrees = Array.isArray(inherited?.fromTrees) && inherited.fromTrees.length > 0
        ? inherited.fromTrees.join(" → ")
        : (treeIdx > 1 ? "T1 → T2" : "T1");
      const memBadge = element(
        "div",
        "tree-start-memory-note",
        `Start Memory (from ${fromTrees}): ${diagCount} diagnostic finding${diagCount === 1 ? "" : "s"} · ${priorOutcomeCount} prior outcome${priorOutcomeCount === 1 ? "" : "s"}${verifiedCount > 0 ? ` · ${verifiedCount} verified` : ""} · ${isolatedCount} private isolated`
      );
      card.append(memBadge);
      const priorOutcomes = Array.isArray(inherited?.priorOutcomes) ? inherited.priorOutcomes : [];
      const suppliedDiags = Array.isArray(inherited?.suppliedDiagnostics) ? inherited.suppliedDiagnostics : [];
      if (priorOutcomes.length > 0 || suppliedDiags.length > 0 || tree.memorySection) {
        const details = element("details", "tree-start-memory-details");
        bindDetailsState(details, ["sidebar-tree-memory", tree.treeId ?? treeIdx], false);
        details.append(element("summary", "tree-start-memory-summary", `View ${tree.treeId ?? "Tree"} starting findings & memory`));
        const body = element("div", "tree-start-memory-body");
        if (tree.plan?.summary) {
          body.append(element("div", "revision-note", `Replanned Strategy: ${tree.plan.summary}`));
        }
        for (const po of priorOutcomes) {
          const finding = po.checkFinding || po.blocker || po.status || "No finding";
          body.append(element("div", "revision-note", `${po.treeId ?? "Prior"}/${po.terminalRevisionId ?? po.branchId ?? "?"} (${po.checkStatus ?? po.status}): ${finding}`));
        }
        for (const diag of suppliedDiags.slice(0, 6)) {
          const tag = diag.treeId && diag.revisionId ? `${diag.treeId}/${diag.revisionId}` : "Diag";
          body.append(element("div", "revision-note", `[${tag}] ${diag.summary ?? ""}`));
        }
        details.append(body);
        card.append(details);
      }
    }

    if (!tree.branches?.length) card.append(element("div", "no-data", "No branch records saved."));
    else {
      const branches = element("div", "branch-list");
      for (const branch of tree.branches) {
        const row = element("div", "branch-row");
        row.append(element("span", "", branch.branchId ?? "Branch ID unavailable"));
        row.append(element("span", "", prettyStatus(branch.status)));
        branches.append(row);
        for (const revision of branch.revisions ?? []) {
          const values = [`${revision.revisionId ?? "revision"}`, `worker ${prettyStatus(revision.workerStatus)}`,
            `verifier ${prettyStatus(revision.verifierStatus)}`];
          if (revision.checkStatus) values.push(`checks ${prettyStatus(revision.checkStatus)}`);
          branches.append(element("div", "revision-note", values.join(" · ")));
        }
      }
      card.append(branches);
    }
    const attempts = Number.isSafeInteger(tree.plannerAttempts) ? `${tree.plannerAttempts} planner attempt${tree.plannerAttempts === 1 ? "" : "s"}` : "Planner attempts unknown";
    card.append(element("div", "revision-note", attempts));
    trees.append(card);
  }
}

function appendAttemptContent(parent, attempt, { includeRecordedBodies = true, identityKey = attemptDisclosureIdentity(attempt) } = {}) {
  const facts = [];
  if (attempt.model) facts.push(`${attempt.provider ?? "Provider unknown"} · ${attempt.model}`);
  if (Number.isFinite(attempt.elapsedMs)) facts.push(`${Math.round(attempt.elapsedMs)} ms`);
  if (attempt.startedAt) facts.push(`Started ${formatTime(attempt.startedAt)}`);
  if (attempt.prompt?.state === "recorded") facts.push("Prompt messages recorded");
  if (attempt.prompt?.state === "not-recorded") facts.push("Prompt messages not recorded");
  if (Number.isSafeInteger(attempt.toolCallsKnown)) facts.push(`${attempt.toolCallsKnown} tool calls observed`);
  if (attempt.toolTelemetryComplete === false) facts.push("Tool telemetry incomplete");
  else if (attempt.toolTelemetryComplete === true) facts.push("Tool telemetry complete");
  if (facts.length) parent.append(element("div", "attempt-meta", facts.join(" · ")));
  if (includeRecordedBodies) {
  if (attempt.prompt?.state === "recorded" && attempt.prompt.messages?.length) {
    for (const [index, message] of attempt.prompt.messages.entries()) {
      const role = safeText(message?.role, `message ${index + 1}`);
      appendDisclosure(parent, `Message ${index + 1} · ${role}`, message && Object.hasOwn(message, "content") ? message.content : message,
        { key: ["attempt-message", identityKey, index, role] });
    }
  } else if (attempt.prompt?.state === "not-recorded") {
    const evidence = [attempt.prompt.promptBytes != null ? `${attempt.prompt.promptBytes} bytes` : null,
      attempt.prompt.promptSha256 ? `SHA-256 ${attempt.prompt.promptSha256}` : null].filter(Boolean).join(" · ");
    parent.append(element("p", "no-data", `Prompt body was not retained${evidence ? ` · ${evidence}` : ""}.`));
  } else if (attempt.prompt?.state === "recorded") {
    parent.append(element("p", "no-data", "The saved attempt marks its prompt recorded but contains no displayable messages."));
  } else {
    parent.append(element("p", "no-data", "No prompt message record is available for this attempt."));
  }
  if (attempt.toolExecutions?.length) {
    for (const [index, execution] of attempt.toolExecutions.entries()) {
      const toolName = safeText(execution?.toolName ?? execution?.name ?? execution?.startToolName, `tool ${index + 1}`);
      const details = element("details", "detail-section");
      bindDetailsState(details, ["attempt-tool", identityKey, index]);
      const summary = element("summary", "", `Tool ${index + 1} · ${toolName}${execution?.isError === true ? " · error" : ""}`);
      details.append(summary);
      const body = element("div", "detail-section-body");
      const args = execution && Object.hasOwn(execution, "arguments") ? execution.arguments
        : execution && Object.hasOwn(execution, "input") ? execution.input
          : execution && Object.hasOwn(execution, "args") ? execution.args : undefined;
      const result = execution && Object.hasOwn(execution, "result") ? execution.result
        : execution && Object.hasOwn(execution, "output") ? execution.output : undefined;
      if (args !== undefined) appendDisclosure(body, "Recorded input", args, { key: ["attempt-tool-input", identityKey, index] });
      else body.append(element("p", "no-data", "Tool input was not retained."));
      if (result !== undefined) appendDisclosure(body, "Recorded result", result, { key: ["attempt-tool-result", identityKey, index] });
      else body.append(element("p", "no-data", "Tool result was not retained."));
      if (execution?.error !== undefined) appendDisclosure(body, "Recorded tool error", execution.error,
        { key: ["attempt-tool-error", identityKey, index] });
      details.append(body);
      parent.append(details);
    }
  } else if (attempt.toolCallsKnown > 0 || attempt.toolTelemetryComplete === false) {
    const count = Number.isSafeInteger(attempt.toolCallsKnown) ? `${attempt.toolCallsKnown} tool call${attempt.toolCallsKnown === 1 ? "" : "s"} observed. ` : "";
    parent.append(element("p", "no-data", `${count}Tool inputs and results were not retained${attempt.toolTelemetryComplete === false ? "; telemetry is incomplete" : ""}.`));
  } else if (attempt.toolTelemetryComplete === true) {
    parent.append(element("p", "no-data", "No tool executions were recorded for this attempt."));
  } else {
    parent.append(element("p", "no-data", "Tool execution details are unavailable in the saved attempt."));
  }
  }
  if (attempt.error) appendDisclosure(parent, "Recorded error", attempt.error, { key: ["attempt-error", identityKey] });
  if (attempt.errorDetails) appendDisclosure(parent, "Recorded error details", attempt.errorDetails,
    { key: ["attempt-error-details", identityKey] });
}

function renderAttempts(snapshot) {
  const list = $("attempts");
  list.replaceChildren();
  const attempts = snapshot.attempts ?? [];
  const duplicateOccurrences = new Map();
  $("attempt-count").textContent = `${attempts.length} recorded`;
  if (!attempts.length) {
    list.append(element("div", "no-data", "No role attempts recorded."));
    return;
  }
  for (const attempt of attempts) {
    const details = element("details", "attempt-entry");
    const identityBase = attemptDisclosureIdentity(attempt);
    const signature = JSON.stringify(identityBase.slice(0, -1));
    const duplicateIndex = duplicateOccurrences.get(signature) ?? 0;
    duplicateOccurrences.set(signature, duplicateIndex + 1);
    const identityKey = attemptDisclosureIdentity(attempt, duplicateIndex);
    bindDetailsState(details, ["attempt-entry", identityKey]);
    const summary = element("summary", "attempt-summary");
    summary.append(element("span", "", `${attempt.role} · ${attempt.treeId ?? "tree unknown"}${attempt.branchId ? ` / ${attempt.branchId}` : ""}`));
    summary.append(element("span", `inline-state ${statusClass(attempt.status)}`, prettyStatus(attempt.status)));
    details.append(summary);
    appendAttemptContent(details, attempt, { identityKey });
    appendRoleOutputCard(details, snapshot, attempt, matchingRevision(snapshot, attempt));
    list.append(details);
  }
}

function conversationIdentity(attempt, duplicateIndex) {
  return JSON.stringify(["attempt", attempt.treeId ?? null, attempt.branchId ?? null, attempt.revisionId ?? null,
    attempt.role ?? null, attempt.scope ?? null, attempt.attempt ?? null, attempt.label ?? null, attempt.startedAt ?? null, duplicateIndex]);
}

function matchingRevision(snapshot, attempt) {
  if (!attempt?.treeId || !attempt?.branchId || !attempt?.revisionId) return null;
  for (const tree of snapshot.run?.trees ?? []) {
    if (tree.treeId !== attempt.treeId) continue;
    for (const branch of tree.branches ?? []) {
      if (branch.branchId !== attempt.branchId) continue;
      return (branch.revisions ?? []).find(revision => revision.revisionId === attempt.revisionId) ?? null;
    }
  }
  return null;
}

const recordedConversationViews = new Map();
const recordedContextScans = new Map();

function snapshotConversationSignature(snapshot) {
  return JSON.stringify([
    snapshot?.events?.length ?? 0,
    snapshot?.events?.at(-1)?.eventKey ?? snapshot?.events?.at(-1)?.at ?? null,
    snapshot?.log?.combinedCount ?? null,
    snapshot?.stream?.lastEventAt ?? null,
    snapshot?.attempts?.length ?? 0,
    (snapshot?.attempts ?? []).map(attempt => [
      attempt?.contextKey ?? null,
      attempt?.status ?? null,
      attempt?.toolCallsKnown ?? null,
      attempt?.finishedAt ?? null,
    ]),
    snapshot?.run?.status ?? null,
  ]);
}

function findLiveConversationEntry(snapshot, entries) {
  if (!entries.length) return null;
  const activeEntries = entries.filter(entry =>
    /^(running|in_progress|planning|active|started|dispatched)$/i.test(String(entry.attempt?.status ?? "")));
  if (activeEntries.length) return activeEntries.at(-1);
  const events = snapshot?.events ?? [];
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (!ev?.treeId && !ev?.branchId && !ev?.revisionId && !ev?.role) continue;
    const match = entries.find(entry => {
      const a = entry.attempt;
      if (ev.treeId && ev.treeId !== a.treeId) return false;
      if (ev.branchId && ev.branchId !== a.branchId) return false;
      if (ev.revisionId && ev.revisionId !== a.revisionId) return false;
      if (ev.role && ev.role !== a.role) return false;
      return true;
    });
    if (match) return match;
  }
  return entries.at(-1) ?? entries[0];
}

function appendRecordedConversation(parent, contextKey) {
  if (!contextKey) {
    parent.append(element("p", "no-data", "This saved attempt has no recorded context identifier."));
    return;
  }
  const sessionKey = currentSessionKey;
  const cacheKey = JSON.stringify([sessionKey, contextKey]);
  const currentSignature = snapshotConversationSignature(currentSnapshot);
  let state = recordedConversationViews.get(cacheKey);
  if (!state) {
    const panel = element("section", "recorded-conversation");
    panel.append(element("h4", "detail-title", "Live & recorded messages and tool activity"));
    panel.append(element("p", "no-data", "Pages include saved snapshot and event records for this exact tree, branch, revision, role, and named agent. Active conversations auto-refresh as new events arrive."));
    const status = element("p", "no-data", "Open Conversations to load saved history.");
    const list = element("div", "recorded-message-list");
    const more = element("button", "conversation-link", "Load recorded history");
    const refresh = element("button", "conversation-link", "Refresh recorded history");
    more.type = refresh.type = "button";
    panel.append(status, list, more, refresh);
    state = {
      panel, status, list, more, refresh,
      records: [], nodes: new Map(), cursor: null,
      started: false, busy: false, sources: [],
      lastSnapshotSignature: null, lastRenderedCount: 0,
    };
    recordedConversationViews.set(cacheKey, state);
    if (recordedConversationViews.size > 20) recordedConversationViews.delete(recordedConversationViews.keys().next().value);
    const endpoint = (name, values) => {
      const query = new URLSearchParams(values);
      if (sessionKey) query.set("sessionKey", sessionKey);
      return `/api/${name}?${query}`;
    };
    const renderRecords = () => {
      const query = $("conversation-search")?.value?.trim() || "";
      const roleFilter = $("filter-role")?.value || "";
      const branchFilter = $("filter-branch")?.value || "";
      const merged = mergeConversationRecords(state.records);
      const filtered = filterConversationRecords(merged, { query, role: roleFilter, branchId: branchFilter });
      state.list.replaceChildren();
      for (const record of filtered) {
        let saved = state.nodes.get(record.id);
        if (!saved) {
          const node = element("details", "detail-section recorded-record");
          const recordKey = ["retained-record", contextKey, record.id];
          bindDetailsState(node, recordKey, true);
          node.dataset.kind = record.kind;
          const roleUpper = record.kind === "message"
            ? safeText(record.value?.role, "MESSAGE").toUpperCase()
            : record.kind === "tool_input" ? "TOOL INPUT" : "TOOL RESULT";
          node.dataset.role = roleUpper;
          const title = record.kind === "message" ? `${safeText(record.value?.role, "Message")} message`
            : `${record.toolName ?? "Tool"} · ${record.kind === "tool_input" ? "recorded input" : "recorded result"}`;
          node.append(element("summary", "", `${title}${record.excerpt ? " · excerpt" : ""}`));
          const body = element("div", "detail-section-body");
          const bubble = element("div", "chat-bubble");
          const bubbleHeader = element("div", "chat-bubble-header");
          const roleBadge = element("span", "chat-role", roleUpper);
          roleBadge.dataset.role = roleUpper;
          bubbleHeader.append(roleBadge);
          if (record.toolName) bubbleHeader.append(element("span", "chat-tool-name", record.toolName));
          if (record.at) bubbleHeader.append(element("span", "chat-time", formatTime(record.at, true)));
          bubble.append(bubbleHeader);
          const textBody = record.kind === "message"
            ? (messageText(record.value) || contentText(stripHiddenData(record.value)))
            : (readableText(record.value) || contentText(stripHiddenData(record.value)));
          bubble.append(element("pre", "event-content chat-bubble-text", textBody || "Saved content unavailable."));
          body.append(bubble);
          const provenance = element("p", "no-data");
          body.append(provenance);
          appendDisclosure(body, record.excerpt ? "Bounded preview · truncated" : "Recorded value preview", record.value,
            { key: [recordKey, "preview"] });
          if (record.detailLimit) body.append(element("p", "no-data", record.detailLimit));
          const open = element("button", "conversation-link", "Open retained record");
          open.type = "button";
          const full = element("pre", "payload");
          full.hidden = true;
          const position = element("p", "no-data");
          let offset = 0, loading = false;
          open.addEventListener("click", async () => {
            if (loading) return;
            loading = true; open.disabled = true;
            try {
              const response = await fetch(endpoint("conversation-detail", { record: record.detailRef, offset: String(offset) }), { cache: "no-store" });
              const page = await response.json();
              if (!response.ok) throw new Error(page.error ?? "Retained record could not be read.");
              full.hidden = false;
              full.textContent += page.text;
              offset = page.nextOffset;
              position.textContent = `Showing ${full.textContent.length} / ${page.totalChars} retained redacted characters${offset === null ? " · complete" : " · more available"}.`;
              open.textContent = offset === null ? "Retained record complete" : "Load more retained content";
            } catch (error) {
              position.textContent = error.message;
            } finally { loading = false; open.disabled = offset === null; }
          });
          body.append(open, position, full);
          node.append(body);
          saved = { node, provenance };
          state.nodes.set(record.id, saved);
        }
        const stamp = record.at ? `${formatTime(record.at, true)} · ${record.timeBasis === "message" ? "saved message time" : "saved recording time"}` : "Time not recorded";
        saved.provenance.textContent = `${stamp}. Sources: ${record.provenances.map(source => `${source.stream}${Number.isSafeInteger(source.byteOffset) ? ` at byte ${source.byteOffset}` : ""} · ${source.field}${source.observedAt ? ` · ${formatTime(source.observedAt, true)} (${source.timeBasis === "message" ? "message" : "recording"})` : " · time not recorded"}`).join("; ")}.`;
        state.list.append(saved.node);
      }
      const unavailable = state.sources.filter(source => !["available", "not-configured"].includes(source.state));
      const skipped = state.sources.reduce((sum, source) => sum + (source.invalidRows ?? 0) + (source.oversizedRows ?? 0), 0);
      state.status.textContent = `${merged.length} retained records loaded${state.cursor ? " · more saved source pages available" : " · reached the end of the configured sources"}.${unavailable.length ? ` Some source records are unavailable (${unavailable.map(source => `${source.stream}: ${source.state}`).join(", ")}).` : ""}${skipped ? ` ${skipped} invalid or oversized rows were skipped within the reader limits.` : ""}${!merged.length ? " No message or tool payload was found in the scanned records; missing bodies remain unavailable." : ""} Auto-refreshing on live updates; use Refresh recorded history to reread manually.`;
      const view = sessionView();
      if (view?.followLive && merged.length > state.lastRenderedCount) {
        const historyNode = $("conversation-history");
        if (historyNode) {
          historyNode.scrollTop = historyNode.scrollHeight ?? 999999;
          view.conversationScrollTop = historyNode.scrollTop;
        }
      }
      state.lastRenderedCount = merged.length;
    };
    const load = async (reset = false) => {
      if (state.busy) return;
      state.busy = true;
      state.more.disabled = state.refresh.disabled = true;
      if (reset) { state.records = []; state.nodes.clear(); state.cursor = null; state.sources = []; }
      try {
        const response = await fetch(endpoint("conversation", { context: contextKey, ...(state.cursor ? { cursor: state.cursor } : {}) }), { cache: "no-store" });
        const page = await response.json();
        if (!response.ok) throw new Error(page.error ?? "Recorded history could not be read.");
        state.records.push(...page.records);
        state.sources.push(...page.sources);
        state.cursor = page.nextCursor;
        state.started = true;
        renderRecords();
        state.more.textContent = state.cursor ? "Load more saved records" : "Saved source scan complete";
      } catch (error) { state.status.textContent = error.message; }
      finally { state.busy = false; state.more.disabled = state.started && !state.cursor; state.refresh.disabled = false; }
    };
    state.load = load;
    state.renderRecords = renderRecords;
    more.addEventListener("click", () => load());
    refresh.addEventListener("click", () => load(true));
  }
  parent.append(state.panel);
  if (!state.busy && currentView === "conversations") {
    if (!state.started) {
      state.lastSnapshotSignature = currentSignature;
      state.load();
    } else if (state.lastSnapshotSignature !== currentSignature) {
      state.lastSnapshotSignature = currentSignature;
      state.load(true);
    } else if (typeof state.renderRecords === "function") {
      state.renderRecords();
    }
  }
}

function matchingTreeAndBranch(snapshot, attempt) {
  const trees = snapshot?.run?.trees ?? [];
  const tree = trees.find(t => (t.treeId ?? t.id) === attempt?.treeId) ?? trees[0] ?? null;
  const branch = (tree?.branches ?? []).find(b => (b.branchId ?? b.id) === attempt?.branchId) ?? null;
  return { tree, branch };
}

function parseScopeFromLabel(label) {
  const text = String(label ?? "").trim();
  if (!text) return {};
  const m = text.match(/^(T\d+)(?:\/([A-Za-z0-9_-]+)(?:\/([A-Za-z0-9_-]+))?)?\s+(.+)$/i);
  if (m) {
    const [, treeId, branchId, revisionId, rolePart] = m;
    const roleLower = rolePart.toLowerCase();
    const role = roleLower.includes("planner") ? "planner"
      : roleLower.includes("worker") ? "worker"
      : roleLower.includes("verifier") ? "verifier"
      : (roleLower.includes("comparison") || roleLower.includes("compare")) ? "comparison"
      : null;
    return { treeId, branchId: branchId ?? null, revisionId: revisionId ?? null, role };
  }
  const lower = text.toLowerCase();
  const role = lower.includes("planner") ? "planner"
    : lower.includes("worker") ? "worker"
    : lower.includes("verifier") ? "verifier"
    : (lower.includes("comparison") || lower.includes("compare")) ? "comparison"
    : null;
  const treeMatch = text.match(/\b(T\d+)\b/i);
  return { treeId: treeMatch ? treeMatch[1] : null, branchId: null, revisionId: null, role };
}

function resolveEventAgentContext(event, snapshot, matchedAttempt = null) {
  if (!event || !snapshot) return { attempt: null, revision: null };
  if (matchedAttempt) {
    return { attempt: matchedAttempt, revision: matchingRevision(snapshot, matchedAttempt) };
  }
  const parsed = parseScopeFromLabel(event.label);
  const treeId = event.treeId ?? parsed.treeId ?? snapshot.run?.trees?.[0]?.treeId ?? null;
  const branchId = event.branchId ?? parsed.branchId ?? null;
  const revisionId = event.revisionId ?? parsed.revisionId ?? null;
  const role = event.role ?? parsed.role ?? null;
  const candidates = (snapshot.attempts ?? []).filter(a => {
    if (treeId && a.treeId && a.treeId !== treeId) return false;
    if (branchId && a.branchId !== branchId) return false;
    if (revisionId && a.revisionId !== revisionId) return false;
    if (role && a.role !== role) return false;
    return Boolean(treeId || branchId || revisionId || role);
  });
  const syntheticAttempt = candidates[0] ?? {
    treeId,
    branchId,
    revisionId,
    role,
    label: event.label ?? null,
    status: event.status ?? null,
  };
  let revision = matchingRevision(snapshot, syntheticAttempt);
  if (!revision && treeId && branchId) {
    const tree = (snapshot.run?.trees ?? []).find(t => (t.treeId ?? t.id) === treeId) ?? snapshot.run?.trees?.[0];
    const branch = (tree?.branches ?? []).find(b => (b.branchId ?? b.id) === branchId);
    revision = branch?.revisions?.at(-1) ?? null;
  }
  return { attempt: syntheticAttempt, revision };
}

function extractStrategyEntries(plan) {
  if (!plan) return [];
  if (Array.isArray(plan.assignments) && plan.assignments.length > 0) {
    return plan.assignments.map((a, idx) => ({
      branchId: String(a.branchId ?? a.id ?? ["A", "B", "C", "D"][idx] ?? "?"),
      title: a.title ? String(a.title) : null,
      strategy: String(a.strategy ?? ""),
      instruction: a.instruction ? String(a.instruction) : "",
      focus: Array.isArray(a.focus) ? a.focus.filter(Boolean).map(String) : [],
    }));
  }
  const strategies = plan.branchStrategies;
  if (strategies && typeof strategies === "object" && Object.keys(strategies).length > 0) {
    return Object.entries(strategies).map(([bKey, strategyText]) => ({
      branchId: String(bKey),
      title: null,
      strategy: String(strategyText ?? ""),
      instruction: "",
      focus: [],
    }));
  }
  return [];
}

function appendRoleOutputCard(parent, snapshot, attempt, revision) {
  if (!snapshot) return;
  const { tree, branch } = matchingTreeAndBranch(snapshot, attempt);
  const role = String(attempt?.role ?? "").toLowerCase();
  const taskPrompt = snapshot?.run?.task ? String(snapshot.run.task) : null;
  const strategyEntries = extractStrategyEntries(tree?.plan);
  const inherited = tree?.inheritedMemory ?? null;
  const receipt = tree?.memoryReceipt ?? null;
  const priorOutcomeCount = inherited?.priorOutcomeCount ?? receipt?.priorOutcomeCount ?? 0;
  const diagCount = inherited?.diagnosticMemoryCount
    ?? receipt?.diagnosticMemoryCount
    ?? (Array.isArray(receipt?.suppliedDiagnosticMemoryIds) ? receipt.suppliedDiagnosticMemoryIds.length : 0);
  const isolatedCount = inherited?.excludedPrivateMemoryCount ?? receipt?.excludedPrivateMemoryCount ?? 0;
  const hasTreeMemory = Boolean(tree?.memorySection || priorOutcomeCount > 0 || diagCount > 0 || (Array.isArray(inherited?.priorOutcomes) && inherited.priorOutcomes.length > 0));
  const hasPlannerData = Boolean(taskPrompt || tree?.plan?.summary || strategyEntries.length > 0 || tree?.plannerResponse || hasTreeMemory);

  if (role === "planner" && hasPlannerData) {
    const card = element("section", "role-output-card");
    const treeTag = tree?.treeId ? ` (${tree.treeId})` : "";
    card.append(element("div", "role-output-header", `Planner Agent · Prompt & Output${treeTag}`));
    if (hasTreeMemory) {
      const memBox = element("div", "role-output-section");
      const fromTrees = Array.isArray(inherited?.fromTrees) && inherited.fromTrees.length > 0
        ? inherited.fromTrees.join(" → ")
        : (String(tree?.treeId).toUpperCase() === "T3" ? "T1 → T2" : "T1");
      memBox.append(
        element(
          "div",
          "role-output-label",
          `Agent Prompt · Inherited Memory & Findings at ${tree?.treeId ?? "T2"} Start (from ${fromTrees} · ${diagCount} counterexample${diagCount === 1 ? "" : "s"} · ${priorOutcomeCount} prior outcome${priorOutcomeCount === 1 ? "" : "s"} · ${isolatedCount} private isolated)`
        )
      );
      const priorOutcomes = Array.isArray(inherited?.priorOutcomes) ? inherited.priorOutcomes : [];
      if (priorOutcomes.length > 0) {
        const list = element("div", "role-strategy-grid");
        for (const po of priorOutcomes) {
          const item = element("div", "role-strategy-item");
          const heading = `${po.treeId ?? "Prior"} / Branch ${po.branchId ?? "?"}${po.terminalRevisionId ? ` (${po.terminalRevisionId})` : ""} · ${po.checkStatus ? `Checks ${po.checkStatus}` : (po.status ?? "")}`;
          item.append(element("span", "role-output-label", heading));
          const findingText = po.checkFinding || po.blocker || "No check output";
          item.append(element("p", "role-output-text", `Finding: ${findingText}`));
          if (po.blocker && po.blocker !== po.checkFinding) {
            item.append(element("p", "role-output-text", `Blocker: ${po.blocker}`));
          }
          list.append(item);
        }
        memBox.append(list);
      }
      if (tree?.memorySection) {
        memBox.append(element("pre", "role-output-pre", String(tree.memorySection)));
      }
      card.append(memBox);
    }
    if (taskPrompt) {
      const taskBox = element("div", "role-output-section");
      taskBox.append(element("div", "role-output-label", "Agent Prompt · Benchmark / Task Input"));
      taskBox.append(element("pre", "role-output-pre", taskPrompt));
      card.append(taskBox);
    }
    if (tree?.plan?.summary) {
      const planBox = element("div", "role-output-section");
      planBox.append(element("div", "role-output-label", "Agent Output · Shared Plan Summary"));
      planBox.append(element("p", "role-output-text", String(tree.plan.summary)));
      card.append(planBox);
    }
    if (strategyEntries.length > 0) {
      const assignBox = element("div", "role-output-section");
      assignBox.append(element("div", "role-output-label", `Agent Output · 4-Branch Strategy Assignments (${strategyEntries.length})`));
      const grid = element("div", "role-strategy-grid");
      for (const entry of strategyEntries) {
        const item = element("div", "role-strategy-item");
        const heading = entry.title ? `Branch ${entry.branchId} — ${entry.title}` : `Branch ${entry.branchId}`;
        item.append(element("span", "role-output-label", heading));
        if (entry.strategy) item.append(element("p", "role-output-text", `Strategy: ${entry.strategy}`));
        if (entry.instruction && entry.instruction !== entry.strategy) {
          item.append(element("p", "role-output-text", `Instruction: ${entry.instruction}`));
        }
        if (entry.focus?.length > 0) {
          item.append(element("p", "role-output-text", `Focus: ${entry.focus.join(" · ")}`));
        }
        grid.append(item);
      }
      assignBox.append(grid);
      card.append(assignBox);
    }
    if (tree?.plannerResponse) {
      const rawBox = element("div", "role-output-section");
      const det = element("details", "branch-artifact-file");
      det.open = !tree?.plan?.summary && strategyEntries.length === 0;
      det.append(element("summary", "branch-artifact-filename", "Agent Output · Raw Planner LLM Response"));
      det.append(element("pre", "role-output-pre", String(tree.plannerResponse)));
      rawBox.append(det);
      card.append(rawBox);
    }
    parent.append(card);
    return;
  }

  const rawFiles = revision?.artifactFiles;
  const files = Array.isArray(rawFiles)
    ? rawFiles
        .filter(f => f && (f.name || f.path) && (f.name || f.path) !== "task.md")
        .map(f => ({
          name: String(f.name || f.path),
          content: typeof f.content === "string" ? f.content : JSON.stringify(f, null, 2),
          meta: f.lineCount != null ? ` (${f.lineCount} lines)` : "",
        }))
    : (rawFiles && typeof rawFiles === "object"
        ? Object.entries(rawFiles)
            .filter(([k]) => k !== "task.md")
            .map(([k, v]) => ({
              name: k,
              content: typeof v === "string" ? v : (v?.content ?? JSON.stringify(v, null, 2)),
              meta: "",
            }))
        : []);
  const hasWorkerData = Boolean(branch?.strategy || revision?.workerSummary || files.length > 0);

  if (role === "worker" && hasWorkerData) {
    const card = element("section", "role-output-card");
    const bId = branch?.branchId ?? attempt?.branchId ?? "?";
    const rId = revision?.revisionId ?? attempt?.revisionId ?? "Revision";
    card.append(element("div", "role-output-header", `Worker Agent · Prompt & Output · Branch ${bId} (${rId})`));
    if (taskPrompt || tree?.plan?.summary || branch?.strategy || hasTreeMemory || revision?.memoryReceipt?.suppliedRevisionDiagnosis) {
      const promptBox = element("div", "role-output-section");
      const titleSuffix = branch?.assignmentTitle ? ` — ${branch.assignmentTitle}` : "";
      promptBox.append(element("div", "role-output-label", `Agent Prompt · Input to Worker (Branch ${bId}${titleSuffix})`));
      if (hasTreeMemory) {
        const fromTrees = Array.isArray(inherited?.fromTrees) && inherited.fromTrees.length > 0
          ? inherited.fromTrees.join(" → ")
          : (String(tree?.treeId).toUpperCase() === "T3" ? "T1 → T2" : "T1");
        promptBox.append(
          element(
            "p",
            "role-output-text",
            `Tree Start Context (${tree?.treeId ?? "T2"}): Plan synthesized from ${fromTrees} findings (${diagCount} diagnostic counterexample${diagCount === 1 ? "" : "s"}, ${priorOutcomeCount} prior branch outcome${priorOutcomeCount === 1 ? "" : "s"}; ${isolatedCount} prior private notes isolated).`
          )
        );
      }
      if (branch?.strategy) {
        promptBox.append(element("p", "role-output-text", `Assigned Branch Strategy: ${branch.strategy}`));
      }
      if (branch?.instruction && branch.instruction !== branch.strategy) {
        promptBox.append(element("p", "role-output-text", `Assigned Instruction: ${branch.instruction}`));
      }
      if (Array.isArray(branch?.focus) && branch.focus.length > 0) {
        promptBox.append(element("p", "role-output-text", `Focus Checklist: ${branch.focus.join(" · ")}`));
      }
      if (tree?.plan?.summary) {
        promptBox.append(element("p", "role-output-text", `Shared Plan: ${tree.plan.summary}`));
      }
      if (revision?.memoryReceipt?.suppliedRevisionDiagnosis) {
        promptBox.append(element("div", "role-output-label", "Prior Revision Diagnosis (R1 → R2 Private Memory)"));
        promptBox.append(element("pre", "role-output-pre", String(revision.memoryReceipt.suppliedRevisionDiagnosis)));
      }
      if (taskPrompt) {
        promptBox.append(element("pre", "role-output-pre", taskPrompt));
      }
      card.append(promptBox);
    }
    if (revision?.workerSummary) {
      const sumBox = element("div", "role-output-section");
      sumBox.append(element("div", "role-output-label", "Agent Output · Worker Response Summary"));
      sumBox.append(element("pre", "role-output-pre", String(revision.workerSummary)));
      card.append(sumBox);
    }
    if (files.length > 0) {
      const filesBox = element("div", "role-output-section");
      filesBox.append(element("div", "role-output-label", `Agent Output · Generated Workspace Artifacts (${files.length})`));
      for (const file of files) {
        const det = element("details", "branch-artifact-file");
        det.open = true;
        det.append(element("summary", "branch-artifact-filename", `${file.name}${file.meta}`));
        det.append(element("pre", "role-output-pre", String(file.content)));
        filesBox.append(det);
      }
      card.append(filesBox);
    }
    parent.append(card);
    return;
  }

  const checkItems = Array.isArray(revision?.checks?.items)
    ? revision.checks.items
    : (Array.isArray(revision?.checks) ? revision.checks : []);
  const decisionVal = revision?.verdict?.decision ?? revision?.verdict?.status ?? null;
  const hasRealVerdict = Boolean(decisionVal && decisionVal !== "UNKNOWN" && decisionVal !== "NOT_RUN");
  const hasVerifierData = Boolean(
    hasRealVerdict || revision?.verdict?.evidence || revision?.verdict?.reason
    || revision?.verifierSummary || checkItems.length > 0 || revision?.checks?.summary
  );

  if (role === "verifier" && hasVerifierData) {
    const card = element("section", "role-output-card role-verifier");
    const bId = branch?.branchId ?? attempt?.branchId ?? "?";
    const rId = revision?.revisionId ?? attempt?.revisionId ?? "Revision";
    card.append(element("div", "role-output-header", `Verifier Agent · Prompt & Output · Branch ${bId} (${rId})`));
    if (taskPrompt || branch?.strategy || revision?.workerSummary) {
      const promptBox = element("div", "role-output-section");
      promptBox.append(element("div", "role-output-label", `Agent Prompt · Input to Verifier (Candidate Revision ${rId})`));
      if (branch?.strategy) {
        promptBox.append(element("p", "role-output-text", `Branch Strategy: ${branch.strategy}`));
      }
      if (revision?.workerSummary) {
        promptBox.append(element("p", "role-output-text", `Worker Summary Under Review: ${revision.workerSummary}`));
      }
      if (taskPrompt) {
        promptBox.append(element("pre", "role-output-pre", taskPrompt));
      }
      card.append(promptBox);
    }
    if (hasRealVerdict || revision?.score != null || revision?.acceptanceStatus || revision?.verdict?.evidence || revision?.verdict?.reason) {
      const verdictBox = element("div", "role-output-section");
      const statusText = decisionVal ?? revision?.acceptanceStatus ?? (revision?.passed ? "PASS" : "EVALUATED");
      const scoreText = revision?.score != null ? ` · Score: ${revision.score}` : "";
      const summaryCheck = revision?.checks?.summary ? ` · Checks: ${revision.checks.summary}` : "";
      const blockers = Array.isArray(revision?.verdict?.blockers) && revision.verdict.blockers.length > 0
        ? ` · Blockers: ${revision.verdict.blockers.join(", ")}`
        : "";
      const reasonText = revision?.verdict?.evidence || revision?.verdict?.reason
        ? String(revision.verdict.evidence || revision.verdict.reason)
        : "";
      verdictBox.append(element("div", "role-output-label", `Agent Output · Verdict: ${statusText}${scoreText}${summaryCheck}${blockers}`));
      if (reasonText) verdictBox.append(element("p", "role-output-text", reasonText));
      card.append(verdictBox);
    }
    if (revision?.verifierSummary) {
      const sumBox = element("div", "role-output-section");
      sumBox.append(element("div", "role-output-label", "Agent Output · Full Verifier Response"));
      sumBox.append(element("pre", "role-output-pre", String(revision.verifierSummary)));
      card.append(sumBox);
    }
    if (checkItems.length > 0) {
      const checksBox = element("div", "branch-criteria-pills");
      for (const chk of checkItems) {
        const st = String(chk.status ?? (chk.passed ? "pass" : "fail")).toLowerCase();
        const ok = st === "pass" || st === "passed" || st === "true";
        const pill = element("span", `criterion-pill ${ok ? "is-pass" : "is-fail"}`,
          `${ok ? "✓" : "✗"} ${chk.name || chk.id || "check"}${chk.details ? ` (${chk.details})` : ""}`);
        checksBox.append(pill);
      }
      card.append(checksBox);
    }
    parent.append(card);
    return;
  }

  if ((role === "comparison" || role.includes("comparison")) && (tree?.selection || tree?.comparisonResponses?.length || taskPrompt)) {
    const card = element("section", "role-output-card");
    card.append(element("div", "role-output-header", `Candidate Comparison Agent · Prompt & Output (${tree?.treeId ?? "T1"})`));
    if (taskPrompt) {
      const promptBox = element("div", "role-output-section");
      promptBox.append(element("div", "role-output-label", "Agent Prompt · Task & Verified Candidates Under Comparison"));
      promptBox.append(element("pre", "role-output-pre", taskPrompt));
      card.append(promptBox);
    }
    if (tree?.selection) {
      const selBox = element("div", "role-output-section");
      selBox.append(element("div", "role-output-label",
        `Agent Output · Selected Champion: Branch ${tree.selection.branchId ?? "?"} (${tree.selection.revisionId ?? "?"})`));
      if (tree.selection.summary) selBox.append(element("p", "role-output-text", String(tree.selection.summary)));
      card.append(selBox);
    }
    if (Array.isArray(tree?.comparisonResponses) && tree.comparisonResponses.length > 0) {
      const compBox = element("div", "role-output-section");
      compBox.append(element("div", "role-output-label", "Agent Output · Raw Candidate Comparison Response"));
      const formattedResponses = tree.comparisonResponses.map(c =>
        typeof c === "string" ? c : (c?.response ?? JSON.stringify(c, null, 2))
      );
      compBox.append(element("pre", "role-output-pre", formattedResponses.join("\n\n---\n\n")));
      card.append(compBox);
    }
    parent.append(card);
    return;
  }

  if (!role) {
    if (hasWorkerData) {
      appendRoleOutputCard(parent, snapshot, { ...attempt, role: "worker" }, revision);
    }
    if (hasVerifierData) {
      appendRoleOutputCard(parent, snapshot, { ...attempt, role: "verifier" }, revision);
    }
    if (!hasWorkerData && !hasVerifierData && hasPlannerData) {
      appendRoleOutputCard(parent, snapshot, { ...attempt, role: "planner" }, revision);
    }
  }
}

function renderConversations(snapshot) {
  const treePanel = $("conversation-tree");
  const history = $("conversation-history");
  const view = sessionView();
  const followToggle = $("follow-live-toggle");
  if (followToggle && view) followToggle.checked = Boolean(view.followLive);
  const savedTreeScrollTop = view?.conversationTreeScrollTop ?? 0;
  const savedHistoryScrollTop = view?.conversationScrollTop ?? 0;
  const attempts = snapshot.attempts ?? [];
  const counts = new Map();
  const allEntries = attempts.map(attempt => {
    const base = JSON.stringify([attempt.treeId ?? null, attempt.branchId ?? null, attempt.revisionId ?? null,
      attempt.role ?? null, attempt.scope ?? null, attempt.attempt ?? null, attempt.label ?? null, attempt.startedAt ?? null]);
    const duplicateIndex = counts.get(base) ?? 0;
    counts.set(base, duplicateIndex + 1);
    return { key: conversationIdentity(attempt, duplicateIndex), attempt, used: false };
  });
  const scanKey = currentSessionKey ?? "primary";
  let contextScan = recordedContextScans.get(scanKey);
  if (!contextScan) {
    contextScan = { contexts: new Map(), cursor: null, started: false, busy: false, error: null };
    recordedContextScans.set(scanKey, contextScan);
  }
  for (const context of [...(snapshot.conversationScopes ?? []), ...contextScan.contexts.values()]) {
    if (allEntries.some(entry => entry.attempt.contextKey === context.contextKey)) continue;
    if (!context.role && attempts.some(attempt =>
      (attempt.treeId ?? null) === (context.treeId ?? null)
      && (attempt.branchId ?? null) === (context.branchId ?? null)
      && (!context.revisionId || (attempt.revisionId ?? null) === context.revisionId))) {
      continue;
    }
    allEntries.push({ key: `context:${context.contextKey}`, contextOnly: true, used: false,
      attempt: { ...context, label: "Saved event history", status: "RECORDED", attempt: null } });
  }

  const queryFilter = $("conversation-search")?.value?.trim() || "";
  const roleFilter = $("filter-role")?.value || "";
  const branchFilter = $("filter-branch")?.value || "";
  const hasEntryFilter = Boolean(queryFilter || roleFilter || branchFilter);
  const entries = hasEntryFilter && typeof matchesConversationFilter === "function"
    ? allEntries.filter(entry => {
        const rev = matchingRevision(snapshot, entry.attempt);
        const { tree, branch } = matchingTreeAndBranch(snapshot, entry.attempt);
        const searchable = {
          ...entry.attempt,
          summary: [rev?.workerSummary, rev?.verifierSummary, branch?.strategy, tree?.plan?.summary].filter(Boolean).join(" "),
        };
        return matchesConversationFilter(searchable, { query: queryFilter, role: roleFilter, branchId: branchFilter });
      })
    : allEntries;
  currentConversationEntries = entries;

  treePanel.replaceChildren();
  $("conversation-count").textContent = hasEntryFilter
    ? `${entries.length} / ${allEntries.length} recorded contexts`
    : `${entries.length} recorded contexts`;
  $("conversation-tree-empty").hidden = entries.length > 0;

  const appendEntry = (parent, entry) => {
    entry.used = true;
    const button = element("button", "conversation-entry");
    button.type = "button";
    button.setAttribute("role", "treeitem");
    button.setAttribute("aria-selected", String(entry.key === selectedConversationKey));
    button.dataset.conversationKey = entry.key;
    const title = element("span", "conversation-entry-title");
    title.append(element("span", "", entry.attempt.role ?? "Role not recorded"));
    title.append(element("span", `inline-state ${statusClass(entry.attempt.status)}`, prettyStatus(entry.attempt.status)));
    button.append(title);
    const details = [entry.attempt.agent ? `agent ${entry.attempt.agent}` : null, entry.attempt.label, entry.attempt.attempt != null ? `attempt ${entry.attempt.attempt}` : null,
      entry.attempt.startedAt ? formatTime(entry.attempt.startedAt, true) : null].filter(Boolean);
    button.append(element("span", "conversation-entry-meta", details.join(" · ") || "Attempt details not recorded"));
    button.addEventListener("click", () => {
      selectedConversationKey = entry.key;
      if (view) {
        view.conversationKey = entry.key;
        view.followLive = false;
      }
      if (followToggle) followToggle.checked = false;
      syncRoute({ push: true });
      renderConversations(currentSnapshot);
    });
    parent.append(button);
  };

  const appendGroupTitle = (parent, className, title, status = null) => {
    const group = element("div", `conversation-group${className ? ` ${className}` : ""}`);
    group.setAttribute("role", "group");
    const heading = element("p", "conversation-group-title", title);
    if (status) heading.append(element("span", `inline-state ${statusClass(status)}`, ` · ${prettyStatus(status)}`));
    group.append(heading);
    parent.append(group);
    return group;
  };

  const appendMatching = (parent, predicate) => {
    for (const entry of entries) if (!entry.used && predicate(entry.attempt)) appendEntry(parent, entry);
  };
  const appendOptionalAttemptGroup = (parent, title, predicate) => {
    const matches = entries.filter(entry => !entry.used && predicate(entry.attempt));
    if (!matches.length) return;
    const group = appendGroupTitle(parent, "attempt-group", title);
    for (const entry of matches) appendEntry(group, entry);
  };

  for (const tree of snapshot.run?.trees ?? []) {
    const treeId = tree.treeId ?? null;
    const treeGroup = appendGroupTitle(treePanel, "tree-group", `Tree · ${treeId ?? "ID not recorded"}`, tree.status);
    appendOptionalAttemptGroup(treeGroup, "Tree-level attempts", attempt =>
      (attempt.treeId ?? null) === treeId && !attempt.branchId && !attempt.revisionId);
    for (const branch of tree.branches ?? []) {
      const branchId = branch.branchId ?? null;
      const branchHasMatching = entries.some(entry =>
        !entry.used && (entry.attempt.treeId ?? null) === treeId && (entry.attempt.branchId ?? null) === branchId);
      if (hasEntryFilter && !branchHasMatching) continue;
      const branchGroup = appendGroupTitle(treeGroup, "branch-group", `Branch · ${branchId ?? "ID not recorded"}`, branch.status);
      for (const revision of branch.revisions ?? []) {
        const revisionId = revision.revisionId ?? null;
        const revHasMatching = entries.some(entry =>
          !entry.used && (entry.attempt.treeId ?? null) === treeId
          && (entry.attempt.branchId ?? null) === branchId && (entry.attempt.revisionId ?? null) === revisionId);
        if (hasEntryFilter && !revHasMatching) continue;
        const revisionGroup = appendGroupTitle(branchGroup, "revision-group",
          `Revision · ${revisionId ?? "ID not recorded"}`, revision.status);
        appendMatching(revisionGroup, attempt => (attempt.treeId ?? null) === treeId
          && (attempt.branchId ?? null) === branchId && (attempt.revisionId ?? null) === revisionId);
      }
      appendOptionalAttemptGroup(branchGroup, "Branch-level attempts", attempt =>
        (attempt.treeId ?? null) === treeId && (attempt.branchId ?? null) === branchId && !attempt.revisionId);
    }
  }
  appendOptionalAttemptGroup(treePanel, "Other recorded contexts", () => true);
  const browse = element("button", "conversation-link", contextScan.started
    ? contextScan.cursor ? "Browse more saved contexts" : "Saved context scan complete" : "Browse earlier saved contexts");
  browse.type = "button";
  browse.disabled = contextScan.busy || (contextScan.started && !contextScan.cursor);
  const scanContexts = async (reset = false) => {
    if (contextScan.busy) return;
    if (reset) { contextScan.contexts.clear(); contextScan.cursor = null; contextScan.started = false; contextScan.error = null; }
    contextScan.busy = true; browse.disabled = true;
    try {
      const query = new URLSearchParams();
      if (scanKey !== "primary") query.set("sessionKey", scanKey);
      if (contextScan.cursor) query.set("cursor", contextScan.cursor);
      const response = await fetch(`/api/conversation-scopes?${query}`, { cache: "no-store" });
      const page = await response.json();
      if (!response.ok) throw new Error(page.error ?? "Saved contexts could not be read.");
      for (const context of page.contexts) contextScan.contexts.set(context.contextKey, context);
      contextScan.started = true; contextScan.cursor = page.nextCursor; contextScan.error = null;
    } catch (error) { contextScan.error = error.message; }
    finally {
      contextScan.busy = false;
      if ((currentSessionKey ?? "primary") === scanKey && currentSnapshot) renderConversations(currentSnapshot);
    }
  };
  browse.addEventListener("click", () => scanContexts());
  treePanel.append(browse);
  if (contextScan.started) {
    const restart = element("button", "conversation-link", "Refresh saved contexts");
    restart.type = "button"; restart.disabled = contextScan.busy;
    restart.addEventListener("click", () => scanContexts(true));
    treePanel.append(restart);
  }
  if (contextScan.error) treePanel.append(element("p", "no-data", contextScan.error));

  let selected = entries.find(entry => entry.key === selectedConversationKey) ?? null;
  const isLiveRun = snapshot.stream?.mode === "live-tail"
    || /^(running|in_progress|planning|active|started)$/i.test(String(snapshot.run?.status ?? ""));
  if (view?.followLive && isLiveRun) {
    selected = findLiveConversationEntry(snapshot, entries) ?? selected;
  }
  if (!selected && entries.length) {
    selected = view?.followLive ? (findLiveConversationEntry(snapshot, entries) ?? entries[0]) : entries[0];
  }
  selectedConversationKey = selected?.key ?? null;
  if (view) view.conversationKey = selectedConversationKey;
  syncRoute();
  if (selected) {
    const selectedButton = [...treePanel.querySelectorAll("[data-conversation-key]")]
      .find(button => button.dataset.conversationKey === selected.key);
    selectedButton?.setAttribute("aria-selected", "true");
  }

  history.replaceChildren();
  if (!selected) {
    $("conversation-position").textContent = "No selection";
    history.append(element("p", "empty-state", attempts.length
      ? "Select a recorded role attempt to inspect its messages and tool activity."
      : "No role attempt records are available for this run."));
  } else {
    const attempt = selected.attempt;
    const revision = matchingRevision(snapshot, attempt);
    $("conversation-position").textContent = `${attempt.role ?? "Role unavailable"} · ${prettyStatus(attempt.status)}`;
    history.append(element("h4", "detail-title", `${attempt.role ?? "Role"} conversation`));
    const lineageItems = [
      ["Tree", attempt.treeId], ["Branch", attempt.branchId], ["Revision", attempt.revisionId], ["Named agent", attempt.agent],
      ["Revision UID", revision?.revisionUid], ["Parent revision", revision?.parentRevisionId],
      ["Parent revision UID", revision?.parentRevisionUid], ["Parent artifact SHA-256", revision?.parentArtifactSha256],
    ];
    const presentLineage = lineageItems.filter(([, value]) => value !== null && value !== undefined && value !== "");
    const lineage = element("details", "lineage-note lineage-details");
    const lineageSummary = element("summary", "lineage-summary");
    lineageSummary.append(element("strong", "", "Recorded lineage"));
    if (presentLineage.length) {
      const chips = element("span", "lineage-chips");
      for (const [label, value] of presentLineage) {
        chips.append(element("span", "detail-chip", `${label} · ${value}`));
      }
      lineageSummary.append(chips);
    }
    lineage.append(lineageSummary);
    const lineageBody = element("div", "lineage-body");
    for (const [label, value] of lineageItems) {
      lineageBody.append(element("div", "", `${label} · ${value ?? "Not recorded"}`));
    }
    lineage.append(lineageBody);
    history.append(lineage);
    appendRoleOutputCard(history, snapshot, attempt, revision);
    if (attempt.scope) history.append(element("p", "attempt-meta", `Recorded scope · ${attempt.scope}`));
    if (!selected.contextOnly) appendAttemptContent(history, attempt, { includeRecordedBodies: false, identityKey: selected.key });
    else history.append(element("p", "no-data", "This context is retained in event records; saved attempt metadata is unavailable."));
    appendRecordedConversation(history, attempt.contextKey);
    if (revision?.workerSummary != null) appendDisclosure(history, "Saved worker summary · not a transcript", revision.workerSummary,
      { key: ["revision-summary", selected.key, "worker"] });
    if (revision?.verifierSummary != null) appendDisclosure(history, "Saved verifier summary · not a transcript", revision.verifierSummary,
      { key: ["revision-summary", selected.key, "verifier"] });
  }
  treePanel.scrollTop = savedTreeScrollTop;
  history.scrollTop = savedHistoryScrollTop;
  if (view) {
    view.conversationTreeScrollTop = treePanel.scrollTop;
    view.conversationScrollTop = history.scrollTop;
  }
}

function eventMatches(event, query, snapshot) {
  return !query || eventSearchText(event, snapshot).includes(query);
}

function timelineSummary(event) {
  const parts = [];
  if (event.label) parts.push(event.label);
  if (event.treeId) parts.push(event.treeId);
  if (event.branchId) parts.push(event.branchId);
  if (event.toolName) parts.push(`tool: ${event.toolName}`);
  if (event.error) parts.push(safeText(event.error));
  else if (event.details?.reason) parts.push(safeText(event.details.reason));
  if (event.details?.armId) parts.push(`arm ${event.details.armId}`);
  if (Number.isInteger(event.details?.chargedAttempts)) parts.push(`${event.details.chargedAttempts} charged`);
  if (Number.isInteger(event.details?.remainingAttemptBudget)) parts.push(`${event.details.remainingAttemptBudget} remain`);
  return parts.join(" · ");
}

function ledgerRole(event, snapshot) {
  if (isToolEvent(event)) return "TOOL";
  const attempt = findMatchingAttempt(event, snapshot);
  const message = eventMessages(event, attempt).find(item => item.role);
  const role = String(message?.role ?? event.role ?? "").toUpperCase();
  return ["SYSTEM", "USER", "ASSISTANT", "PROMPT"].includes(role) ? role : "SYSTEM";
}

function ledgerIdentity(event) {
  const actor = event.agent && event.agent !== event.role ? event.role + " / " + event.agent : event.role ?? event.agent;
  const scope = [event.treeId, event.branchId, event.revisionId].filter(Boolean).join("/");
  return [actor, scope].filter(Boolean).join(" · ") || "run identity unavailable";
}

function compactPreview(value, maxLength = 190) {
  const compact = String(value ?? "").replace(/\s+/g, " ").trim();
  return compact.length > maxLength ? compact.slice(0, maxLength - 1) + "…" : compact;
}

function renderEventLedger(events) {
  const list = $("event-ledger-list");
  const view = sessionView();
  const savedScrollTop = view?.ledgerInitialized ? view.ledgerScrollTop : list.scrollTop;
  const previousCount = view?.ledgerEventCount ?? events.length;
  const previousStart = view?.ledgerPageStart ?? 0;
  const latestStart = events.length ? Math.floor((events.length - 1) / LEDGER_PAGE_SIZE) * LEDGER_PAGE_SIZE : 0;
  if (view) {
    if (!view.ledgerInitialized || previousStart + LEDGER_PAGE_SIZE >= previousCount) {
      view.ledgerPageStart = latestStart;
    }
  }
  const page = ledgerPageWindow(events.length, view?.ledgerPageStart ?? 0, LEDGER_PAGE_SIZE);
  const start = page.start;
  const end = page.end;
  if (view) view.ledgerPageStart = start;
  $("ledger-page").textContent = events.length
    ? "Showing " + (start + 1) + "–" + end + " of " + events.length
    : "No events";
  $("ledger-earlier").disabled = !page.hasPrevious;
  $("ledger-later").disabled = !page.hasNext;
  list.dataset.pageStart = String(start);
  list.replaceChildren();
  if (!events.length) {
    const item = element("div", "event-ledger-item");
    item.setAttribute("role", "listitem");
    item.append(element("p", "no-data", "No saved events match this search."));
    list.append(item);
  }
  for (let index = start; index < end; index++) {
    const event = events[index];
    const key = eventIdentity(event);
    const preview = compactPreview(eventPreviewText(event, currentSnapshot));
    const item = element("div", "event-ledger-item");
    item.setAttribute("role", "listitem");
    const row = element("button", "event-ledger-row" + (isErrorEvent(event) ? " is-error" : ""));
    row.type = "button";
    row.id = "ledger-row-" + index;
    row.setAttribute("aria-pressed", String(key === selectedEventKey));
    row.dataset.eventKey = key;
    row.title = [ledgerRole(event, currentSnapshot), event.type, ledgerIdentity(event), preview,
      event.at ? formatTime(event.at, true) : "Time unavailable"].filter(Boolean).join(" · ");
    const role = element("span", "ledger-role", ledgerRole(event, currentSnapshot));
    role.dataset.role = role.textContent;
    row.append(role);
    row.append(element("span", "ledger-type", String(event.type ?? "unknown").replaceAll("_", " ")));
    row.append(element("span", "ledger-preview", preview || "Saved text unavailable"));
    row.append(element("span", "ledger-identity", ledgerIdentity(event)));
    row.append(element("span", "ledger-time", event.at ? formatTime(event.at, true) : "Time unavailable"));
    row.addEventListener("click", () => selectTimelineEvent(event, { scrollLedger: false }));
    item.append(row);
    list.append(item);
  }
  list.scrollTop = savedScrollTop;
  if (view) {
    view.ledgerInitialized = true;
    view.ledgerEventCount = events.length;
    view.ledgerPageStart = start;
    view.ledgerScrollTop = list.scrollTop;
  }
}

function pointGroupForTime(groups, item) {
  let group = groups.find(candidate => candidate.atMs === item.atMs);
  if (!group) {
    group = { key: JSON.stringify([item.lane.key, item.atMs]), laneKey: item.lane.key,
      atMs: item.atMs, xPx: item.xPx, items: [], collapsedKind: null, clustered: false };
    groups.push(group);
  }
  group.items.push(item);
  return group;
}

function mergePointGroups(groups, getKey, kind) {
  const merged = [];
  const byKey = new Map();
  for (const group of groups) {
    const item = group.items[0];
    const key = getKey(item.event);
    if (!key) {
      merged.push(group);
      continue;
    }
    const existing = byKey.get(key);
    if (!existing) {
      group.collapsedKind = kind;
      byKey.set(key, group);
      merged.push(group);
    } else {
      existing.items.push(...group.items);
      existing.atMs = Math.min(existing.atMs, group.atMs);
      existing.xPx = existing.items.reduce((first, entry) => entry.xPx < first ? entry.xPx : first, existing.xPx);
    }
  }
  return merged;
}

function compactTimelineGroups(lane, collapseTurns, collapseCalls) {
  let groups = lane.events.map(item => ({
    key: item.groupKey, laneKey: lane.key, atMs: item.atMs, xPx: item.xPx,
    items: [item], collapsedKind: null, clustered: false,
  }));
  if (collapseCalls) groups = mergePointGroups(groups, event => {
    const id = toolCallId(event);
    return id ? JSON.stringify([eventScopeIdentity(event), id]) : null;
  }, "call");
  if (collapseTurns) groups = mergePointGroups(groups, event => {
    const id = explicitTurnId(event);
    return id ? JSON.stringify([eventScopeIdentity(event), id]) : null;
  }, "turn");
  groups.sort((a, b) => a.atMs - b.atMs || a.xPx - b.xPx);
  const byTime = [];
  for (const group of groups) {
    const sameTime = byTime.find(candidate => candidate.atMs === group.atMs);
    if (sameTime) {
      sameTime.items.push(...group.items);
      sameTime.collapsedKind ??= group.collapsedKind;
    } else byTime.push(group);
  }
  const compact = [];
  for (const group of byTime) {
    const prior = compact.at(-1);
    if (prior && group.xPx - prior.xPx < 13) {
      prior.items.push(...group.items);
      prior.clustered = true;
      prior.collapsedKind ??= group.collapsedKind;
    } else compact.push(group);
  }
  currentRenderedPointGroups.push(...compact);
  return compact;
}

function currentEvent(snapshot, visible) {
  let selected = visible.find(event => eventIdentity(event) === selectedEventKey);
  if (!selected) selected = visible.at(-1) ?? null;
  selectedEventKey = selected ? eventIdentity(selected) : null;
  const view = sessionView();
  if (view) view.selectedEventKey = selectedEventKey;
  return selected;
}

function findMatchingAttempt(event, snapshot) {
  if (!event.label) return null;
  const matches = (snapshot.attempts ?? []).filter(attempt => attempt.label === event.label
    && (!event.role || event.role === attempt.role)
    && (!event.treeId || event.treeId === attempt.treeId)
    && (!event.branchId || event.branchId === attempt.branchId)
    && (!event.revisionId || event.revisionId === attempt.revisionId));
  return matches.length === 1 ? matches[0] : null;
}

function matchingConversationEntries(event) {
  let matches = currentConversationEntries.filter(entry => {
    const attempt = entry.attempt;
    if (event.treeId && event.treeId !== attempt.treeId) return false;
    if (event.branchId && event.branchId !== attempt.branchId) return false;
    if (event.revisionId && event.revisionId !== attempt.revisionId) return false;
    if (event.role && event.role !== attempt.role) return false;
    return Boolean(event.treeId || event.branchId || event.revisionId || event.role);
  });
  if (event.label) {
    const exactLabel = matches.filter(entry => entry.attempt.label === event.label);
    if (exactLabel.length) matches = exactLabel;
  }
  return matches;
}

function openConversation(entry) {
  if (!entry) return;
  if (currentView !== "conversations") saveSessionView();
  currentView = "conversations";
  selectedConversationKey = entry.key;
  const view = sessionView();
  if (view) {
    view.view = currentView;
    view.conversationKey = entry.key;
  }
  updateViewVisibility();
  syncRoute({ push: true });
  if (currentSnapshot) renderConversations(currentSnapshot);
}

function appendConversationLinks(parent, event) {
  const matches = matchingConversationEntries(event);
  if (!matches.length) return;
  const section = element("section", "detail-section related-conversations");
  section.append(element("div", "detail-section-body", "Open the recorded branch conversation related to this event."));
  const list = element("div", "conversation-link-list");
  for (const entry of matches.slice(0, 6)) {
    const attempt = entry.attempt;
    const ids = [attempt.treeId, attempt.branchId, attempt.revisionId].filter(Boolean).join(" / ");
    const label = [attempt.role ?? "Role unavailable", ids, attempt.attempt != null ? `attempt ${attempt.attempt}` : null]
      .filter(Boolean).join(" · ");
    const button = element("button", "conversation-link", label);
    button.type = "button";
    button.addEventListener("click", () => openConversation(entry));
    list.append(button);
  }
  if (matches.length > 6) list.append(element("p", "no-data", `${matches.length - 6} more matching attempts are available in Conversations.`));
  section.append(list);
  parent.append(section);
}

function appendEventMetadata(parent, event) {
  const meta = element("div", "detail-meta");
  const sourceName = event.stream === "attempt-journal" ? "Attempt journal"
    : event.stream === "run-events" ? "Run events" : "Saved source";
  const arrival = event.arrivalAt ? ["Arrival time", formatTime(event.arrivalAt, true)]
    : ["Arrival order", sourceName + " #" + (event.arrivalSequence ?? "?")];
  const fields = [
    ["Event time", event.at ? formatTime(event.at, true) : null],
    arrival, ["Source stream", sourceName], ["Agent", event.agent], ["Role", event.role],
    ["Tree", event.treeId], ["Branch", event.branchId], ["Revision", event.revisionId],
    ["Status", event.status ? prettyStatus(event.status) : null], ["Tool", event.toolName],
  ];
  for (const [label, value] of fields) if (value) meta.append(element("span", "detail-chip", label + " · " + value));
  parent.append(meta);
}

function appendSourceContent(parent, event) {
  const source = element("dl", "source-fields");
  const sourceName = event.stream === "attempt-journal" ? "Attempt journal"
    : event.stream === "run-events" ? "Run events" : "Saved source";
  const entries = [
    ["Event key", event.eventKey], ["Event time", event.at ? formatTime(event.at, true) : null],
    ["Arrival time", event.arrivalAt ? formatTime(event.arrivalAt, true) : null],
    ["Arrival order", event.arrivalSequence], ["Stream", sourceName], ["Tree", event.treeId],
    ["Branch", event.branchId], ["Revision", event.revisionId], ["Role", event.role], ["Agent", event.agent],
  ];
  for (const [label, value] of entries) {
    const row = element("div", "source-field");
    row.append(element("dt", "", label));
    row.append(element("dd", "", value === null || value === undefined || value === "" ? "Unavailable" : safeText(value)));
    source.append(row);
  }
  parent.append(source);
}

function appendMessagePreview(parent, event, attempt) {
  const messages = eventMessages(event, attempt);
  if (!messages.length) {
    const prompt = attempt?.prompt ?? event;
    const evidence = [
      prompt?.promptBytes != null ? prompt.promptBytes + " bytes" : null,
      prompt?.promptSha256 ? "SHA-256 " + prompt.promptSha256 : null,
    ].filter(Boolean).join(" · ");
    const note = prompt?.state === "not-recorded" || event.messageState === "not-recorded"
      ? "Unavailable — the saved record confirms the message body was not retained" + (evidence ? " · " + evidence : "") + "."
      : "Unavailable — no eligible saved message body is present.";
    parent.append(element("p", "no-data", note));
    const { attempt: resolvedAttempt, revision: resolvedRevision } = resolveEventAgentContext(event, currentSnapshot, attempt);
    appendRoleOutputCard(parent, currentSnapshot, resolvedAttempt, resolvedRevision);
    return;
  }
  for (const [index, message] of messages.entries()) {
    const card = element("section", "message-preview-card");
    card.append(element("div", "message-preview-role", safeText(message.role, "Message").toUpperCase()));
    card.append(element("pre", "event-content message-preview-content", messageText(message) || "Saved message content unavailable."));
    parent.append(card);
  }
}

function appendToolValue(parent, title, value) {
  parent.append(element("h4", "inspector-subtitle", title));
  if (value === undefined || value === null) {
    const note = title === "Arguments" ? "Unavailable — no arguments were retained."
      : title === "Result" ? "Unavailable — no tool result was retained."
        : "Unavailable — no tool definition or schema was retained.";
    parent.append(element("p", "no-data", note));
    return;
  }
  parent.append(element("pre", "event-content", contentText(stripHiddenData(value))));
}

function appendToolTiming(parent, event, data) {
  const identity = eventIdentity(event);
  const span = currentTimelineModel?.spans.find(item =>
    eventIdentity(item.event) === identity || item.endEvent && eventIdentity(item.endEvent) === identity);
  const details = event.details ?? {};
  const execution = data.execution;
  const startedAt = details.startedAt ?? event.startedAt ?? execution?.startedAt
    ?? (span ? new Date(span.startMs).toISOString() : null);
  const finishedAt = details.finishedAt ?? event.finishedAt ?? execution?.finishedAt
    ?? (span ? new Date(span.endMs).toISOString() : null);
  const elapsed = details.elapsedMs ?? event.elapsedMs ?? execution?.elapsedMs ?? span?.durationMs;
  const rows = [];
  if (startedAt !== null && startedAt !== undefined) rows.push(["Started", formatStoredTime(startedAt)]);
  if (finishedAt !== null && finishedAt !== undefined) rows.push(["Finished", formatStoredTime(finishedAt)]);
  if (Number.isFinite(elapsed)) rows.push(["Elapsed", formatTimelineDuration(elapsed)]);
  if (!rows.length) {
    parent.append(element("p", "no-data", "Unavailable — no saved start, finish, or elapsed duration is attached to this call."));
    return;
  }
  const list = element("dl", "source-fields");
  for (const [label, value] of rows) {
    const row = element("div", "source-field");
    row.append(element("dt", "", label));
    row.append(element("dd", "", value));
    list.append(row);
  }
  parent.append(list);
}

function appendEventSummary(parent, event, attempt, pointGroup) {
  parent.append(element("h4", "detail-title", String(event.type ?? "Unknown event").replaceAll("_", " ")));
  appendEventMetadata(parent, event);
  const { attempt: resolvedAttempt, revision: resolvedRevision } = resolveEventAgentContext(event, currentSnapshot, attempt);
  appendRoleOutputCard(parent, currentSnapshot, resolvedAttempt, resolvedRevision);
  const summary = timelineSummary(event);
  if (summary) parent.append(element("p", "detail-summary" + (isErrorEvent(event) ? " detail-error" : ""), summary));
  if (attempt) {
    const context = element("section", "detail-section");
    context.append(element("div", "detail-section-body",
      "Matching saved attempt · " + safeText(attempt.role, "role unavailable") + " · " + prettyStatus(attempt.status)));
    if (attempt.label) context.append(element("div", "detail-section-body", attempt.label));
    parent.append(context);
  }
  if (event.providerSummary !== null && event.providerSummary !== undefined) {
    const section = element("section", "detail-section");
    section.append(element("div", "summary-label", "Provider-supplied summary · saved field"));
    section.append(element("div", "provider-summary", readableText(event.providerSummary)));
    parent.append(section);
  }
  const error = event.error ?? attempt?.error ?? null;
  const errorDetails = event.details?.errorDetails ?? attempt?.errorDetails ?? null;
  if (error) {
    parent.append(element("h4", "inspector-subtitle", "Recorded error"));
    parent.append(element("pre", "event-content detail-error", contentText(stripHiddenData(error))));
  }
  if (errorDetails) {
    parent.append(element("h4", "inspector-subtitle", "Recorded error details"));
    parent.append(element("pre", "event-content detail-error", contentText(stripHiddenData(errorDetails))));
  }
  appendConversationLinks(parent, event);
  if (pointGroup?.items.length > 1) {
    const group = element("section", "detail-section co-timed-records");
    group.append(element("div", "detail-section-body",
      pointGroup.clustered ? "These records share a compact timeline marker. Select a row to inspect its exact saved time and identity."
        : pointGroup.collapsedKind ? "These records share an explicit " + pointGroup.collapsedKind + " identifier. Select a row to inspect it."
          : pointGroup.items.length + " saved records share this lane and timestamp. Select a record to inspect its retained fields."));
    const list = element("div", "co-timed-record-list");
    for (const item of pointGroup.items) {
      const record = item.event;
      const label = String(record.type ?? "Unknown event").replaceAll("_", " ");
      const detail = [record.label, record.toolName, record.branchId, record.revisionId,
        record.status ? prettyStatus(record.status) : null].filter(Boolean).join(" · ");
      const button = element("button", "conversation-link co-timed-record",
        label + (detail ? " · " + detail : "") + (record.at ? " · " + formatTime(record.at) : ""));
      button.type = "button";
      button.setAttribute("aria-pressed", String(eventIdentity(record) === selectedEventKey));
      button.addEventListener("click", () => selectTimelineEvent(record));
      list.append(button);
    }
    group.append(list);
    parent.append(group);
  }
}

function renderInspectorTab(parent, tab, event, attempt, messages, data) {
  if (tab === "summary") {
    const pointGroup = currentRenderedPointGroups.find(group =>
      group.items.some(item => eventIdentity(item.event) === eventIdentity(event)));
    appendEventSummary(parent, event, attempt, pointGroup);
  } else if (tab === "preview") {
    appendMessagePreview(parent, event, attempt);
  } else if (tab === "raw") {
    if (messages.length) parent.append(element("pre", "event-content",
      contentText(stripHiddenData(messages))));
    else if (isMessageEvent(event, messages)) parent.append(element("p", "no-data",
      "Unavailable — no eligible saved message content is retained for this event."));
    else parent.append(element("pre", "event-content", contentText(stripHiddenData(event))));
  } else if (tab === "source") {
    appendSourceContent(parent, event);
  } else if (tab === "payload") {
    appendToolValue(parent, "Arguments", data.input);
  } else if (tab === "result") {
    appendToolValue(parent, "Result", data.result);
  } else if (tab === "schema") {
    appendToolValue(parent, "Tool definition or schema", data.schema);
  } else if (tab === "timing") {
    appendToolTiming(parent, event, data);
  }
}

function renderSelectedEvent(snapshot, visible) {
  const panel = $("selected-event");
  const tabsNode = $("inspector-tabs");
  const view = sessionView();
  if (view && currentInspectorScrollKey) {
    view.inspectorScrollPositions.set(currentInspectorScrollKey, panel.scrollTop);
  }
  panel.replaceChildren();
  tabsNode.replaceChildren();
  const event = currentEvent(snapshot, visible);
  if (!event) {
    $("detail-position").textContent = "No selection";
    panel.append(element("p", "empty-state", "No saved event matches this search."));
    currentInspectorScrollKey = null;
    return;
  }
  const all = snapshot.events ?? [];
  const index = all.findIndex(item => eventIdentity(item) === eventIdentity(event));
  $("detail-position").textContent = (index >= 0 ? index + 1 : "?") + " / " + all.length;
  const attempt = findMatchingAttempt(event, snapshot);
  const messages = eventMessages(event, attempt);
  const kind = isToolEvent(event) ? "tool" : isMessageEvent(event, messages) ? "message" : "event";
  const tabs = kind === "tool" ? [
    ["summary", "Summary"], ["payload", "Payload"], ["result", "Result"], ["schema", "Schema"], ["timing", "Timing"],
  ] : kind === "message" ? [
    ["summary", "Summary"], ["preview", "Preview"], ["raw", "Raw"], ["source", "Source"],
  ] : [
    ["summary", "Summary"], ["raw", "Raw"], ["source", "Source"],
  ];
  const key = eventIdentity(event);
  let activeTab = view?.inspectorTabs.get(key) ?? "summary";
  if (!tabs.some(([id]) => id === activeTab)) activeTab = "summary";
  const scrollKey = JSON.stringify([key, activeTab]);
  currentInspectorScrollKey = scrollKey;
  const data = kind === "tool" ? toolData(event, attempt) : {};
  for (const [id, label] of tabs) {
    const button = element("button", "inspector-tab", label);
    button.type = "button";
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(id === activeTab));
    button.tabIndex = id === activeTab ? 0 : -1;
    button.addEventListener("click", () => {
      const activeView = sessionView();
      if (activeView) {
        activeView.inspectorTabs.set(key, id);
        activeView.inspectorScrollPositions.set(currentInspectorScrollKey, panel.scrollTop);
      }
      renderSelectedEvent(snapshot, visible);
    });
    tabsNode.append(button);
  }
  renderInspectorTab(panel, activeTab, event, attempt, messages, data);
  panel.scrollTop = view?.inspectorScrollPositions.get(scrollKey) ?? 0;
}
function selectTimelineEvent(event, { scrollLedger = true } = {}) {
  selectedEventKey = eventIdentity(event);
  const view = sessionView();
  if (view) {
    view.selectedEventKey = selectedEventKey;
    rememberTimelineScroll(view, $("timeline"));
    if (scrollLedger) {
      const index = currentVisibleEvents.findIndex(item => eventIdentity(item) === selectedEventKey);
      if (index >= 0) {
        view.ledgerPageStart = Math.floor(index / LEDGER_PAGE_SIZE) * LEDGER_PAGE_SIZE;
        view.ledgerInitialized = true;
      }
    }
  }
  renderTimeline(currentSnapshot);
  syncRoute();
  if (scrollLedger) {
    const row = [...$("event-ledger-list").querySelectorAll("[data-event-key]")]
      .find(item => item.dataset.eventKey === selectedEventKey);
    row?.scrollIntoView({ block: "nearest" });
    if (view) view.ledgerScrollTop = $("event-ledger-list").scrollTop;
  }
}

function pointClass(event) {
  return "timeline-point" + (isErrorEvent(event) ? " is-error" : "");
}

function appendAxisTick(axis, tick, model) {
  const node = element("div", "timeline-tick");
  if (tick.atMs === model.maxMs) node.classList.add("is-last");
  node.style.left = `${tick.xPx}px`;
  node.append(element("span", "timeline-tick-label", formatTimelineTick(tick.atMs, model.spanMs)));
  axis.append(node);
}

function appendTimelinePoint(track, group, lane) {
  const item = group.items[0];
  const event = item.event;
  const type = group.collapsedKind ? group.items.length + " records in explicit " + group.collapsedKind
    : group.clustered ? group.items.length + " saved events in compact marker"
      : group.items.length > 1 ? group.items.length + " co-timed saved events"
        : String(event.type ?? "unknown").replaceAll("_", " ");
  const flags = [...new Set(group.items.flatMap(entry => [entry.endPending ? "end pending" : null,
    entry.unmatchedEnd ? "start match unresolved" : null].filter(Boolean)))];
  const time = formatTime(new Date(group.atMs).toISOString(), true);
  const className = pointClass(event) + " is-" + lane.key + (group.items.length > 1 ? " is-group" : "")
    + (group.clustered ? " is-cluster" : "")
    + (group.items.some(entry => isErrorEvent(entry.event)) ? " has-error" : "");
  const button = element("button", className);
  button.type = "button";
  button.style.left = group.xPx + "px";
  button.style.top = "12px";
  button.setAttribute("aria-pressed", String(group.items.some(entry => eventIdentity(entry.event) === selectedEventKey)));
  button.setAttribute("aria-label", type + ", " + lane.label + ", " + time
    + (flags.length ? ", " + flags.join(", ") : ""));
  button.title = type + " · " + lane.label + " · " + time + (flags.length ? " · " + flags.join(" · ") : "");
  button.append(element("span", "timeline-point-glyph"));
  button.addEventListener("click", () => selectTimelineEvent(event));
  track.append(button);

}

function renderTimelineLane(lanes, lane, spans, { collapseTurns, collapseCalls }) {
  const effectiveHeightPx = spans.length ? lane.heightPx : 28;
  const row = element("div", "timeline-lane-row timeline-lane-" + lane.key);
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", lane.label);
  row.style.setProperty("--lane-height", effectiveHeightPx + "px");
  row.style.height = effectiveHeightPx + "px";
  const label = element("div", "timeline-lane-label", lane.label);
  label.title = lane.label;
  row.append(label);
  const track = element("div", "timeline-track");
  row.append(track);
  track.style.width = currentTimelineModel.widthPx + "px";
  track.style.height = effectiveHeightPx + "px";
  for (const tick of currentTimelineModel.ticks) {
    const gridLine = element("span", "timeline-grid-line");
    gridLine.style.left = tick.xPx + "px";
    track.append(gridLine);
  }

  for (const span of spans) {
    const bar = element("button", "timeline-duration is-" + lane.key
      + (span.kind === "recorded" ? " is-explicit" : ""));
    const duration = formatTimelineDuration(span.durationMs);
    const start = formatTime(new Date(span.startMs).toISOString(), true);
    const end = formatTime(new Date(span.endMs).toISOString(), true);
    const kind = span.kind === "recorded" ? "recorded interval" : span.kind + " duration";
    bar.type = "button";
    bar.style.left = span.hitLeftPx + "px";
    bar.style.top = timelineDurationHitTopPx(span.barSlot) + "px";
    bar.style.height = timelineDurationHitHeightPx() + "px";
    bar.style.width = span.hitWidthPx + "px";
    bar.setAttribute("aria-pressed", String(eventIdentity(span.event) === selectedEventKey
      || span.endEvent && eventIdentity(span.endEvent) === selectedEventKey));
    bar.setAttribute("aria-label", kind + ", " + duration + ", " + start + " to " + end + "; open start event details");
    bar.title = kind + " · " + duration + " · " + start + " to " + end;
    const visual = element("span", "timeline-duration-visual");
    visual.style.left = (span.startXPx - span.hitLeftPx) + "px";
    visual.style.width = Math.max(1, span.widthPx) + "px";
    bar.append(visual);
    bar.addEventListener("click", event => {
      event.stopPropagation();
      selectTimelineEvent(span.event);
    });
    track.append(bar);
  }
  for (const group of compactTimelineGroups(lane, collapseTurns, collapseCalls)) appendTimelinePoint(track, group, lane);
  lanes.append(row);
}

function renderUntimedEvents(container, events) {
  container.replaceChildren();
  if (!events.length) return;
  const heading = element("div", "untimed-heading");
  heading.append(element("strong", "", "Time unavailable"));
  heading.append(element("span", "", "These saved events have no usable timestamp and are not placed on the axis."));
  container.append(heading);
  const list = element("div", "untimed-events");
  for (const item of events) {
    const type = String(item.event.type ?? "unknown").replaceAll("_", " ");
    const button = element("button", `untimed-event${isErrorEvent(item.event) ? " is-error" : ""}`);
    button.type = "button";
    button.setAttribute("aria-pressed", String(eventIdentity(item.event) === selectedEventKey));
    button.setAttribute("aria-label", `${type}, ${item.lane.label}, timestamp unavailable${item.endPending ? ", end pending" : ""}`);
    button.append(element("span", "event-title", type));
    button.append(element("span", "event-kind", item.lane.label));
    if (item.endPending) button.append(element("span", "event-kind", "End pending · duration unknown"));
    button.addEventListener("click", () => selectTimelineEvent(item.event));
    list.append(button);
  }
  container.append(list);
}

function renderTimeline(snapshot) {
  const view = sessionView();
  const allEvents = snapshot.events ?? [];
  const search = $("timeline-search").value.trim().toLocaleLowerCase();
  if (view) view.timelineSearch = $("timeline-search").value;
  const visible = allEvents.filter(event => eventMatches(event, search, snapshot));
  currentVisibleEvents = visible;
  currentEvent(snapshot, visible);
  const timeline = $("timeline");
  if (timelineFit && timeline.clientWidth > 0) {
    const labelWidth = typeof getComputedStyle === "function"
      ? (Number.parseFloat(getComputedStyle($("timeline-canvas")).getPropertyValue("--lane-label-width")) || 50)
      : 50;
    timelineFitWidth = Math.max(48, timeline.clientWidth - labelWidth - 2);
  }
  currentTimelineModel = buildTimelineModel(visible, {
    zoom: timelineZoom,
    fitWidth: timelineFit ? timelineFitWidth : null,
    includeSpanBounds: Boolean(view?.durationEnabled),
  });
  const savedScrollTop = view?.timelineInitialized ? view.timelineScrollTop : 0;
  const savedScrollLeft = view?.timelineInitialized ? view.timelineScrollLeft : 0;
  const durationToggle = $("duration-toggle");
  const turnsToggle = $("turns-toggle");
  const callsToggle = $("calls-toggle");
  const hasDuration = currentTimelineModel.spans.length > 0;
  const hasTurns = allEvents.some(event => explicitTurnId(event) !== null);
  const hasCalls = allEvents.some(event => toolCallId(event) !== null);
  durationToggle.disabled = !hasDuration;
  durationToggle.title = hasDuration ? "Show actual intervals from saved start and end times"
    : "Unavailable — no saved start/end intervals are recorded";
  turnsToggle.disabled = !hasTurns;
  turnsToggle.title = hasTurns ? "Collapse records that share an explicit saved turn ID"
    : "Unavailable — this run has no explicit turn IDs";
  callsToggle.disabled = !hasCalls;
  callsToggle.title = hasCalls ? "Collapse records that share an explicit saved tool call ID"
    : "Unavailable — this run has no explicit tool call IDs";
  if (view) {
    if (!hasDuration) view.durationEnabled = false;
    if (!hasTurns) view.collapseTurns = false;
    if (!hasCalls) view.collapseCalls = false;
  }
  durationToggle.checked = Boolean(view?.durationEnabled && hasDuration);
  turnsToggle.checked = Boolean(view?.collapseTurns && hasTurns);
  callsToggle.checked = Boolean(view?.collapseCalls && hasCalls);

  const axis = $("timeline-axis");
  const laneList = $("timeline-lanes");
  axis.replaceChildren();
  laneList.replaceChildren();
  $("timeline-canvas").style.setProperty("--track-width", currentTimelineModel.widthPx + "px");
  axis.style.width = currentTimelineModel.widthPx + "px";
  axis.setAttribute("aria-label", currentTimelineModel.minMs === null ? "No event timestamps recorded"
    : "Event time axis, UTC, from " + formatTime(new Date(currentTimelineModel.minMs).toISOString(), true)
      + " to " + formatTime(new Date(currentTimelineModel.maxMs).toISOString(), true));
  for (const tick of currentTimelineModel.ticks) appendAxisTick(axis, tick, currentTimelineModel);
  if (currentTimelineModel.minMs === null && visible.length) axis.append(element("span", "timeline-axis-empty", "No saved timestamps"));
  const spansByLane = new Map();
  if (durationToggle.checked) {
    for (const span of currentTimelineModel.spans) {
      if (!spansByLane.has(span.laneKey)) spansByLane.set(span.laneKey, []);
      spansByLane.get(span.laneKey).push(span);
    }
  }
  currentRenderedPointGroups = [];
  for (const lane of currentTimelineModel.lanes) {
    renderTimelineLane(laneList, lane, spansByLane.get(lane.key) ?? [], {
      collapseTurns: turnsToggle.checked, collapseCalls: callsToggle.checked,
    });
  }
  renderUntimedEvents($("timeline-untimed"), currentTimelineModel.untimedEvents);
  renderEventLedger(visible);

  $("event-count").textContent = visible.length + " / " + allEvents.length;
  $("zoom-level").textContent = timelineFit ? "Fit" : Math.round(timelineZoom * 100) + "%";
  $("empty-state").hidden = visible.length > 0;
  if (!visible.length) $("empty-state").textContent = allEvents.length
    ? "No saved events match this search."
    : snapshot.sources?.events === "missing" ? "No event log is saved for this run." : "No saved events were recorded for this session.";

  const omitted = snapshot.log?.combinedCount > allEvents.length
    || snapshot.sources?.eventsTruncated || snapshot.sources?.journalTruncated;
  const notice = $("message-notice");
  notice.hidden = !omitted;
  if (omitted) notice.textContent = "Saved history exceeds the display bound. The newest bounded records are shown; omitted history remains unknown.";
  renderSelectedEvent(snapshot, visible);
  timeline.scrollTop = savedScrollTop;
  timeline.scrollLeft = savedScrollLeft;
  if (view) {
    view.timelineInitialized = true;
    view.timelineScrollTop = timeline.scrollTop;
    view.timelineScrollLeft = timeline.scrollLeft;
  }
  updateJumpButton();
}

function renderFooter(snapshot) {
  $("refreshed-at").textContent = `Snapshot read ${formatTime(snapshot.loadedAt)}`;
}

function renderBranchesView(snapshot) {
  const container = $("branches-container");
  if (!container) return;
  const view = sessionView();
  const requestedTreeId = view?.selectedBranchTreeId || null;
  const model = typeof buildBranchComparisonModel === "function"
    ? buildBranchComparisonModel(snapshot, { treeId: requestedTreeId })
    : null;
  if (model && typeof renderBranchCards === "function") {
    container.innerHTML = renderBranchCards(model);
  } else if (typeof renderBranchCardsToElement === "function") {
    renderBranchCardsToElement(container, snapshot);
  }
  const taskText = cleanText(snapshot?.run?.task || "");
  const trees = Array.isArray(snapshot?.run?.trees) && snapshot.run.trees.length > 0
    ? snapshot.run.trees
    : (Array.isArray(snapshot?.branches) && snapshot.branches.length > 0 && snapshot.branches[0]?.treeId
        ? snapshot.branches
        : []);
  const selectedTreeId = cleanText(model?.selectedTreeId || "");
  const activeTree = (selectedTreeId ? trees.find((t) => cleanText(t?.treeId || t?.id) === selectedTreeId) : null)
    || trees.at(-1)
    || null;
  const activeTreeId = cleanText(activeTree?.treeId || activeTree?.id || selectedTreeId || model?.branches?.find((b) => b.treeId)?.treeId || "");
  const treeCount = trees.length;
  const planSummary = cleanText(activeTree?.plan?.summary || snapshot?.run?.trees?.[0]?.plan?.summary || "");
  const firstAssignment = activeTree?.plan?.assignments?.[0] || model?.branches?.find((b) => b && !b.isPlaceholder) || null;
  const sharedStrategy = cleanText(firstAssignment?.strategy || "");
  const sharedInstruction = cleanText(firstAssignment?.instruction || "");
  const sharedFocus = Array.isArray(firstAssignment?.focus) ? firstAssignment.focus.filter(Boolean).map((f) => cleanText(f)) : [];
  const treeSummaries = Array.isArray(model?.treeSummaries) ? model.treeSummaries : [];
  const memorySection = cleanText(activeTree?.memorySection || model?.selectedTreeMemorySection || "");
  const memoryReceipt = activeTree?.memoryReceipt || model?.selectedTreeMemoryReceipt || null;
  const inheritedMemory = activeTree?.inheritedMemory || model?.selectedTreeInheritedMemory || null;
  if (taskText || planSummary || sharedStrategy || sharedInstruction || memorySection || inheritedMemory) {
    const banner = document.createElement("div");
    banner.className = "task-plan-banner";
    const taskBox = taskText
      ? `<div class="task-plan-box"><div class="task-plan-label">Benchmark Task Prompt</div><pre class="task-plan-text">${escapeHtml(taskText)}</pre></div>`
      : "";
    const treeLabel = activeTreeId
      ? ` · Tree ${escapeHtml(activeTreeId)}${treeCount > 1 ? ` (${treeSummaries.map((ts) => ts.treeId).join(" → ") || `${treeCount} trees`})` : ""}`
      : "";
    const planParts = [];
    if (planSummary) {
      planParts.push(`<div><strong>Summary:</strong> ${escapeHtml(planSummary)}</div>`);
    }
    if (sharedStrategy && sharedStrategy !== planSummary) {
      planParts.push(`<div style="margin-top:6px"><strong>Shared Strategy:</strong> ${escapeHtml(sharedStrategy)}</div>`);
    }
    if (sharedInstruction && sharedInstruction !== sharedStrategy && sharedInstruction !== planSummary) {
      planParts.push(`<div style="margin-top:6px"><strong>Worker Instruction:</strong> ${escapeHtml(sharedInstruction)}</div>`);
    }
    if (sharedFocus.length > 0) {
      planParts.push(`<div class="branch-focus-strip" style="margin-top:6px"><strong>Focus:</strong> ${sharedFocus.map((f) => `<span class="branch-focus-chip">${escapeHtml(f)}</span>`).join(" ")}</div>`);
    }
    const planBox = planParts.length > 0
      ? `<div class="task-plan-box"><div class="task-plan-label">Planner Shared Strategy (4 Workers)${treeLabel}</div><div class="task-plan-text">${planParts.join("")}</div></div>`
      : "";
    let memoryBox = "";
    if (typeof renderTreeInheritedMemoryHtml === "function") {
      memoryBox = renderTreeInheritedMemoryHtml(activeTree || model);
    } else if (memorySection) {
      const diagIdsCount = Array.isArray(memoryReceipt?.suppliedDiagnosticMemoryIds) ? memoryReceipt.suppliedDiagnosticMemoryIds.length : 0;
      const isolatedCount = Number.isSafeInteger(memoryReceipt?.excludedPrivateMemoryCount) ? memoryReceipt.excludedPrivateMemoryCount : 0;
      const receiptNote = diagIdsCount > 0 || isolatedCount > 0
        ? ` · ${diagIdsCount} counterexample${diagIdsCount === 1 ? "" : "s"} supplied · ${isolatedCount} prior branch private memor${isolatedCount === 1 ? "y" : "ies"} isolated`
        : "";
      memoryBox = `<div class="task-plan-box task-memory-box"><div class="task-plan-label">Planner Cross-Tree Diagnostic Memory (Injected into Tree ${escapeHtml(activeTreeId || "T2")} Planner${escapeHtml(receiptNote)})</div><pre class="task-plan-text">${escapeHtml(memorySection)}</pre></div>`;
    }
    banner.innerHTML = `<div class="task-plan-grid">${taskBox}${planBox}</div>${memoryBox}`;
    container.prepend(banner);
  }
  if (treeSummaries.length > 1) {
    const switcher = document.createElement("div");
    switcher.className = "tree-switcher-bar";
    switcher.setAttribute("role", "group");
    switcher.setAttribute("aria-label", "Tree progression switcher");
    const progressionText = treeSummaries.map((ts) => ts.treeId).join(" → ");
    const label = element("span", "tree-switcher-label", `Tree Progression (${progressionText})`);
    const btnGroup = element("div", "tree-switcher-buttons");
    for (const ts of treeSummaries) {
      const champSuffix = ts.isChampionTree && model?.champion?.branch
        ? ` · ★ Champion ${String(model.champion.branch).replace(/^branch-/i, "").toUpperCase()}`
        : "";
      const vCount = ts.verifiedCount ?? ts.solvedCount ?? 0;
      const tsInherited = ts.inheritedMemory;
      const tsDiagCount = tsInherited?.diagnosticMemoryCount ?? (Array.isArray(ts.memoryReceipt?.suppliedDiagnosticMemoryIds) ? ts.memoryReceipt.suppliedDiagnosticMemoryIds.length : 0);
      const tsPriorCount = tsInherited?.priorOutcomeCount ?? (Array.isArray(tsInherited?.priorOutcomes) ? tsInherited.priorOutcomes.length : 0);
      const memSuffix = tsPriorCount > 0 || tsDiagCount > 0
        ? ` · ${tsPriorCount} prior finding${tsPriorCount === 1 ? "" : "s"}${tsDiagCount > 0 ? ` + ${tsDiagCount} diag` : ""}`
        : "";
      const btnText = `Tree ${ts.treeId} · ${vCount}/${ts.totalBranches} verified${memSuffix}${champSuffix}`;
      const btn = element("button", `tree-switcher-btn${ts.isSelected ? " is-active" : ""}`, btnText);
      btn.type = "button";
      btn.dataset.treeId = ts.treeId;
      btn.setAttribute("aria-pressed", String(Boolean(ts.isSelected)));
      btn.addEventListener("click", () => {
        if (view) view.selectedBranchTreeId = ts.treeId;
        renderBranchesView(snapshot);
      });
      btnGroup.append(btn);
    }
    switcher.append(label, btnGroup);
    container.prepend(switcher);
  }
  const summaryEl = $("branches-summary");
  if (summaryEl && snapshot) {
    const champ = snapshot.champion || snapshot.projectedChampion || null;
    const champBranch = champ?.branch || champ?.winner || model?.champion?.branch || null;
    const verifiedCount = model?.branches
      ? model.branches.filter((b) => {
          const st = String(b.status || "").toUpperCase();
          const acc = String(b.acceptanceStatus || "").toUpperCase();
          if (st === "FAILED" || st === "REJECTED") return false;
          return st === "SOLVED" || acc === "ACCEPTED" || b.verdictSummary?.status === "pass";
        }).length
      : 0;
    const totalCount = model?.branches ? model.branches.length : 4;
    const champLabel = champBranch
      ? `Champion: Branch ${String(champBranch).replace(/^branch-/i, "").toUpperCase()}`
      : "4 branches compared";
    const treePrefix = activeTreeId
      ? `Tree ${activeTreeId}${treeCount > 1 ? ` (${treeSummaries.map((ts) => ts.treeId).join(" → ")})` : ""} · `
      : "";
    summaryEl.textContent = verifiedCount > 0
      ? `${treePrefix}${champLabel} · ${verifiedCount}/${totalCount} verified`
      : `${treePrefix}${champLabel}`;
  }
}

function syncReplayControlsDom(state, isPlaying) {
  const total = state?.totalSteps ?? replaySteps.length;
  const maxIdx = Math.max(0, total - 1);
  const sc = $("replay-scrubber");
  if (sc) {
    sc.max = maxIdx;
    sc.value = state ? state.currentStep : maxIdx;
  }
  const lbl = $("replay-step-label");
  if (lbl) {
    if (!total) {
      lbl.textContent = "Live";
    } else if (!state || (state.isAtLiveTail && !isPlaying)) {
      lbl.textContent = `Live (${total}/${total})`;
    } else {
      lbl.textContent = `Step ${state.currentStep + 1}/${total}`;
    }
  }
  const liveBtn = $("replay-live-btn");
  if (liveBtn) {
    if (!state || (state.isAtLiveTail && !isPlaying)) liveBtn.classList.add("is-live");
    else liveBtn.classList.remove("is-live");
  }
  const playBtn = $("replay-play-pause");
  if (playBtn) {
    playBtn.textContent = isPlaying ? "⏸ Pause" : "▶ Play";
  }
}

function setupReplayController(snapshot) {
  replaySteps = indexTimelineSteps(snapshot);
  const maxIdx = Math.max(0, replaySteps.length - 1);
  if (replayController && typeof replayController.setSteps === "function") {
    replayController.setSteps(replaySteps);
    const isPlaying = replayController.isPlaying();
    const activeStep = replayController.getCurrentStep();
    const isHistorical = isPlaying || (currentReplayState !== null && !currentReplayState.isAtLiveTail);
    currentReplayState = reconstructStateAtStep(replaySteps, isHistorical ? activeStep : maxIdx);
    syncReplayControlsDom(currentReplayState, isPlaying);
    return;
  }
  if (replayController) {
    replayController.destroy();
  }
  currentReplayState = reconstructStateAtStep(replaySteps, maxIdx);
  replayController = createReplayController({
    steps: replaySteps,
    initialIndex: maxIdx,
    onStepChange: (state) => {
      currentReplayState = state;
      syncReplayControlsDom(state, Boolean(replayController?.isPlaying()));
      if (state.currentStepRecord?.rawEvent) {
        selectTimelineEvent(state.currentStepRecord.rawEvent, { scrollLedger: true });
      }
    },
    playbackSpeedMs: 700,
  });
  syncReplayControlsDom(currentReplayState, false);
}

function render(snapshot) {
  currentSnapshot = snapshot;
  renderTop(snapshot);
  renderArms(snapshot);
  renderRoles(snapshot);
  renderTrees(snapshot);
  renderAttempts(snapshot);
  renderBranchesView(snapshot);
  renderConversations(snapshot);
  renderTimeline(snapshot);
  setupReplayController(snapshot);
  updateViewVisibility();
  renderFooter(snapshot);
}

function updateViewVisibility() {
  const timelineSelected = currentView === "timeline";
  const branchesSelected = currentView === "branches";
  const conversationsSelected = currentView === "conversations";

  $("timeline-tab")?.setAttribute("aria-selected", String(timelineSelected));
  if ($("timeline-tab")) $("timeline-tab").tabIndex = timelineSelected ? 0 : -1;

  $("tab-branches")?.setAttribute("aria-selected", String(branchesSelected));
  if ($("tab-branches")) $("tab-branches").tabIndex = branchesSelected ? 0 : -1;

  $("conversations-tab")?.setAttribute("aria-selected", String(conversationsSelected));
  if ($("conversations-tab")) $("conversations-tab").tabIndex = conversationsSelected ? 0 : -1;

  if ($("timeline-view")) $("timeline-view").hidden = !timelineSelected;
  if ($("view-branches")) $("view-branches").hidden = !branchesSelected;
  if ($("conversations-view")) $("conversations-view").hidden = !conversationsSelected;
}

function syncRoute({ push = false } = {}) {
  const url = new URL(location.href);
  if (currentSessionKey) url.searchParams.set("sessionKey", currentSessionKey);
  else url.searchParams.delete("sessionKey");
  if (currentView === "timeline") url.searchParams.delete("view");
  else url.searchParams.set("view", currentView);
  if (selectedConversationKey) url.searchParams.set("conversation", selectedConversationKey);
  else url.searchParams.delete("conversation");
  if (selectedEventKey) url.searchParams.set("event", selectedEventKey);
  else url.searchParams.delete("event");
  const nextUrl = `${url.pathname}${url.search}${url.hash}`;
  if (nextUrl === `${location.pathname}${location.search}${location.hash}`) return;
  if (push) history.pushState(null, "", nextUrl);
  else history.replaceState(null, "", nextUrl);
}

function activateView(nextView, { push = true } = {}) {
  if (!new Set(["timeline", "branches", "conversations"]).has(nextView) || nextView === currentView) return;
  saveSessionView();
  currentView = nextView;
  const view = sessionView();
  if (view) view.view = nextView;
  updateViewVisibility();
  syncRoute({ push });
  if (currentSnapshot) {
    if (currentView === "branches") renderBranchesView(currentSnapshot);
    else if (currentView === "conversations") renderConversations(currentSnapshot);
  }
}

async function refreshSessions() {
  const requestId = ++sessionRequestId;
  try {
    const response = await fetch("/api/sessions", { cache: "no-store", headers: { accept: "application/json" } });
    if (!response.ok) throw new Error("Session index unavailable");
    const nextIndex = await response.json();
    if (requestId !== sessionRequestId) return false;
    sessionIndex = nextIndex;
    if (!currentSessionKey) {
      const route = new URL(location.href).searchParams;
      const requested = route.get("sessionKey");
      const matchedRequested = Boolean(requested && sessionIndex.sessions.some(session => session.sessionKey === requested));
      currentSessionKey = matchedRequested ? requested : sessionIndex.activeSessionKey;
      userPinnedSession = Boolean(matchedRequested && requested !== sessionIndex.activeSessionKey);
      const view = sessionView(currentSessionKey);
      const viewParam = route.get("view");
      view.view = viewParam === "conversations" ? "conversations" : viewParam === "branches" ? "branches" : "timeline";
      view.selectedEventKey = route.get("event") ?? null;
      view.conversationKey = route.get("conversation") ?? null;
      currentView = view.view;
      selectedEventKey = view.selectedEventKey;
      selectedConversationKey = view.conversationKey;
      $("timeline-search").value = view.timelineSearch ?? "";
      if (route.get("role") && $("filter-role")) $("filter-role").value = route.get("role");
      if (route.get("branch") && $("filter-branch")) {
        const rawB = route.get("branch");
        $("filter-branch").value = String((typeof normalizeBranchId === "function" ? normalizeBranchId(rawB) : null) ?? rawB);
      }
      if (route.get("q") && $("conversation-search")) $("conversation-search").value = route.get("q");
      $("duration-toggle").checked = Boolean(view.durationEnabled);
      $("turns-toggle").checked = Boolean(view.collapseTurns);
      $("calls-toggle").checked = Boolean(view.collapseCalls);
      updateViewVisibility();
      syncRoute();
    }
    renderSessions();
    return true;
  } catch {
    if (requestId !== sessionRequestId) return false;
    sessionIndex = { ...sessionIndex, state: "unavailable" };
    renderSessions();
    return false;
  }
}

function showLoadError(message) {
  let error = $("load-error");
  if (!error) {
    error = element("div", "error-panel");
    error.id = "load-error";
    document.querySelector("main").prepend(error);
  }
  error.textContent = message;
  if (!currentSnapshot) {
    $("event-count").textContent = "Unavailable";
    $("empty-state").textContent = message;
    $("empty-state").hidden = false;
    $("selected-event").replaceChildren(element("p", "empty-state", message));
    $("detail-position").textContent = "Unavailable";
    $("conversation-count").textContent = "Unavailable";
    $("conversation-tree").replaceChildren(element("p", "no-data", "Saved branch and agent records could not be read."));
    $("conversation-tree-empty").hidden = true;
    $("conversation-history").replaceChildren(element("p", "empty-state", message));
    $("conversation-position").textContent = "Unavailable";
    if ($("branches-summary")) $("branches-summary").textContent = "Unavailable";
    $("branches-container")?.replaceChildren(element("p", "empty-state", message));
  }
}

async function refreshSnapshot(sessionKey = currentSessionKey, showToast = false) {
  const requestId = ++snapshotRequestId;
  const endpoint = sessionKey ? `/api/snapshot?sessionKey=${encodeURIComponent(sessionKey)}` : "/api/snapshot";
  try {
    const response = await fetch(endpoint, { cache: "no-store", headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(response.status === 404 ? "The selected saved run is no longer available." : "The selected run could not be read.");
    const snapshot = await response.json();
    if (!isCurrentSnapshotResponse(requestId, snapshotRequestId, sessionKey, currentSessionKey)) return false;
    $("load-error")?.remove();
    render(snapshot);
    syncRoute();
    if (showToast) {
      const toast = $("toast");
      toast.textContent = "Saved sessions and snapshot refreshed";
      toast.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove("show"), 1600);
    }
    return true;
  } catch (error) {
    if (!isCurrentSnapshotResponse(requestId, snapshotRequestId, sessionKey, currentSessionKey)) return false;
    showLoadError(error instanceof Error ? error.message : "The selected local run could not be read.");
    return false;
  }
}

async function selectSession(sessionKey) {
  if (!sessionKey || sessionKey === currentSessionKey) return;
  saveSessionView();
  userPinnedSession = Boolean(sessionIndex?.activeSessionKey && sessionKey !== sessionIndex.activeSessionKey);
  currentSessionKey = sessionKey;
  const view = sessionView(sessionKey);
  currentView = view.view ?? "timeline";
  selectedEventKey = view.selectedEventKey ?? null;
  selectedConversationKey = view.conversationKey ?? null;
  $("timeline-search").value = view.timelineSearch ?? "";
  $("duration-toggle").checked = Boolean(view.durationEnabled);
  $("turns-toggle").checked = Boolean(view.collapseTurns);
  $("calls-toggle").checked = Boolean(view.collapseCalls);
  if (replayController) {
    replayController.destroy();
    replayController = null;
    currentReplayState = null;
  }
  currentSnapshot = null;
  syncRoute({ push: true });
  updateViewVisibility();
  renderSessions();
  renderLoadingSnapshot();
  await refreshSnapshot(sessionKey);
}

async function refreshBenchmarkStatus() {
  const pill = $("benchmark-state-pill");
  const text = $("benchmark-status-text");
  const resumeBtn = $("btn-resume-benchmark");
  const retryBtn = $("btn-retry-interrupted");
  const pauseBtn = $("btn-pause-benchmark");
  if (!pill || !text || !resumeBtn || !retryBtn) return;
  try {
    const response = await fetch(`/api/benchmark/status?sessionFolder=${encodeURIComponent(currentSessionFolder)}`, { cache: "no-store", headers: { accept: "application/json" } });
    if (!response.ok) return;
    const status = await response.json();
    if (!status || typeof status !== "object") return;
    if (Array.isArray(status.sessionFolders)) {
      for (const f of status.sessionFolders) {
        if (f) customSessionFolders.add(f);
      }
      renderSessions();
    }
    if (status.running) {
      pill.textContent = status.pauseRequested ? "PAUSING" : "RUNNING";
      pill.className = `status-badge ${status.pauseRequested ? "status-interrupted" : "status-running"}`;
      const taskLabel = status.activeTask ? ` · ${status.activeTask}` : "";
      text.textContent = `${status.completedTasks ?? 0}/${status.totalTasks ?? 80} done${taskLabel}${status.pauseRequested ? " (pauses after task)" : ""}`;
      resumeBtn.disabled = true;
      resumeBtn.textContent = "Running…";
      retryBtn.disabled = true;
      if (pauseBtn) {
        pauseBtn.disabled = false;
        pauseBtn.textContent = status.pauseRequested ? "▶ Cancel Pause" : "⏸ Pause After Task";
      }
    } else {
      const rem = status.remainingTasks ?? 0;
      const intr = status.interruptedCount ?? 0;
      pill.textContent = rem > 0 ? "IDLE" : "DONE";
      pill.className = `status-badge ${rem > 0 ? "status-unknown" : "status-completed"}`;
      text.textContent = `${status.completedTasks ?? 0}/${status.totalTasks ?? 80} done · ${rem} remaining${intr > 0 ? ` · ${intr} interrupted` : ""}`;
      resumeBtn.disabled = rem === 0;
      resumeBtn.textContent = rem > 0 ? `▶ Resume (${rem} left)` : "All Run";
      retryBtn.disabled = intr === 0;
      retryBtn.textContent = intr > 0 ? `↻ Retry Interrupted (${intr})` : "↻ Retry Interrupted";
      if (pauseBtn) {
        pauseBtn.disabled = true;
        pauseBtn.textContent = "⏸ Pause After Task";
      }
    }
  } catch {
    // Ignore when running against synthetic test servers without benchmark state
  }
}

async function triggerBenchmarkPauseToggle() {
  const pauseBtn = $("btn-pause-benchmark");
  if (pauseBtn) pauseBtn.disabled = true;
  try {
    const response = await fetch("/api/benchmark/pause", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sessionFolder: currentSessionFolder }),
    });
    if (response.ok) {
      const data = await response.json();
      const toast = $("toast");
      if (toast) {
        toast.textContent = data.pauseRequested
          ? "Will pause cleanly after the current task finishes"
          : "Cancelled pause-after-task request";
        toast.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove("show"), 2000);
      }
    }
  } catch {
    // Ignore network error
  }
  await refreshBenchmarkStatus();
}

async function triggerBenchmarkResume(retryInterrupted = false) {
  const resumeBtn = $("btn-resume-benchmark");
  const retryBtn = $("btn-retry-interrupted");
  const runMode = $("rsi-mode-select")?.value || "execute";
  const dynamicTree = $("rsi-dynamic-tree-toggle")?.checked !== false;
  if (resumeBtn) resumeBtn.disabled = true;
  if (retryBtn) retryBtn.disabled = true;
  try {
    const response = await fetch("/api/benchmark/resume", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        retryInterrupted: Boolean(retryInterrupted),
        sessionFolder: currentSessionFolder,
        runMode,
        dynamicTree,
      }),
    });
    if (response.ok) {
      const toast = $("toast");
      if (toast) {
        toast.textContent = retryInterrupted
          ? `Archived interrupted runs and resumed (${runMode})`
          : `Benchmark resumed in ${runMode} mode`;
        toast.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove("show"), 2000);
      }
    }
  } catch {
    // Ignore network error
  }
  await refreshBenchmarkStatus();
  await pollLiveUpdates(false);
}

async function triggerBenchmarkStop() {
  try {
    const response = await fetch("/api/benchmark/stop", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sessionFolder: currentSessionFolder }),
    });
    if (response.ok) {
      const toast = $("toast");
      if (toast) {
        toast.textContent = "Stopped active benchmark/task process";
        toast.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove("show"), 2000);
      }
    }
  } catch {}
  await refreshBenchmarkStatus();
}

async function triggerCustomTaskLaunch() {
  if (typeof prompt !== "function") return;
  const runMode = $("rsi-mode-select")?.value || "plan";
  const dynamicTree = $("rsi-dynamic-tree-toggle")?.checked !== false;
  const rawName = prompt(`Task slug for ${runMode.toUpperCase()} RSI run in folder '${currentSessionFolder}':`, `PLAN_${new Date().toISOString().slice(11, 19).replace(/:/g, "")}`);
  if (!rawName) return;
  const rawPrompt = prompt(`Enter task prompt for '${rawName}' (mode: ${runMode}, dynamicTree: ${dynamicTree}):`, "Design a winning PayPal AI Hackathon agentic commerce MVP using PayPal Orders v2 and Invoicing APIs.");
  if (!rawPrompt || !rawPrompt.trim()) return;
  try {
    const response = await fetch("/api/swarm/launch", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sessionFolder: currentSessionFolder,
        taskName: rawName.trim(),
        taskPrompt: rawPrompt.trim(),
        runMode,
        dynamicTree,
      }),
    });
    if (response.ok) {
      const toast = $("toast");
      if (toast) {
        toast.textContent = `Launched ${rawName.trim()} in ${runMode} mode`;
        toast.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove("show"), 2400);
      }
    }
  } catch {}
  await refreshBenchmarkStatus();
  await pollLiveUpdates(false);
}

async function pollLiveUpdates(showToast = false) {
  const prevActiveKey = sessionIndex?.activeSessionKey ?? null;
  const wasOnActive = !userPinnedSession || Boolean(prevActiveKey && currentSessionKey === prevActiveKey);
  await refreshSessions();
  void refreshBenchmarkStatus();
  const nextActiveKey = sessionIndex?.activeSessionKey ?? null;
  const followToggle = $("follow-live-toggle");
  const canFollow = !followToggle || followToggle.checked !== false;
  if (wasOnActive && canFollow && nextActiveKey && nextActiveKey !== currentSessionKey) {
    saveSessionView();
    userPinnedSession = false;
    currentSessionKey = nextActiveKey;
    renderSessions();
  }
  await refreshSnapshot(currentSessionKey, showToast);
}

async function refreshAll(showToast = false) {
  await pollLiveUpdates(showToast);
}

async function initialize() {
  await refreshSessions();
  void refreshBenchmarkStatus();
  renderSessions();
  renderLoadingSnapshot();
  await refreshSnapshot(currentSessionKey);
  // Start polling after the URL-selected session and its first snapshot are initialized.
  setInterval(() => void pollLiveUpdates(false), 2500);
}

$('timeline-tab')?.addEventListener("click", () => activateView("timeline"));
$('tab-branches')?.addEventListener("click", () => activateView("branches"));
$('conversations-tab')?.addEventListener("click", () => activateView("conversations"));
$("refresh").addEventListener("click", () => void refreshAll(true));
$("btn-resume-benchmark")?.addEventListener("click", () => void triggerBenchmarkResume(false));
$("btn-retry-interrupted")?.addEventListener("click", () => void triggerBenchmarkResume(true));
$("btn-pause-benchmark")?.addEventListener("click", () => void triggerBenchmarkPauseToggle());
$("btn-stop-benchmark")?.addEventListener("click", () => void triggerBenchmarkStop());
$("btn-launch-custom-task")?.addEventListener("click", () => void triggerCustomTaskLaunch());
$("session-folder-select")?.addEventListener("change", () => {
  const nextFolder = $("session-folder-select")?.value || "runs";
  userPinnedFolder = true;
  currentSessionFolder = nextFolder;
  const folderSessions = (sessionIndex.sessions ?? []).filter(s => (s.sessionFolder || "runs") === nextFolder);
  if (folderSessions.length > 0 && !folderSessions.some(s => s.sessionKey === currentSessionKey)) {
    void selectSession(folderSessions[0].sessionKey);
  } else {
    renderSessions();
  }
  void refreshBenchmarkStatus();
});
$("btn-new-session-folder")?.addEventListener("click", () => {
  const suggested = `runs-${new Date().toISOString().slice(0, 10)}`;
  const raw = typeof prompt === "function"
    ? prompt("Enter a new isolated benchmark session folder name (under benchmarks/livecodebench-hard/):", suggested)
    : null;
  const clean = String(raw ?? "").trim();
  if (!clean || !/^[A-Za-z0-9_.-]{1,64}$/.test(clean) || clean === "tasks" || clean === "library") return;
  customSessionFolders.add(clean);
  userPinnedFolder = true;
  currentSessionFolder = clean;
  renderSessions();
  void refreshBenchmarkStatus();
});
$("session-sort-select")?.addEventListener("change", () => {
  currentSessionSort = $("session-sort-select")?.value || "grouped";
  renderSessions();
});
$("btn-copy-run-id")?.addEventListener("click", async () => {
  const idToCopy = currentSnapshot?.run?.runId || currentSessionKey || "";
  if (!idToCopy) return;
  try {
    await navigator.clipboard?.writeText(idToCopy);
    const toast = $("toast");
    if (toast) {
      toast.textContent = `Copied run ID: ${idToCopy}`;
      toast.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove("show"), 1600);
    }
  } catch {}
});
$("session-filter-pills")?.addEventListener("click", (event) => {
  const pill = event.target?.closest?.("[data-session-filter]");
  if (!pill) return;
  const nextFilter = pill.getAttribute("data-session-filter") || "all";
  currentSessionQuickFilter = nextFilter;
  const container = $("session-filter-pills");
  if (container && typeof container.querySelectorAll === "function") {
    for (const btn of container.querySelectorAll("[data-session-filter]")) {
      const active = btn.getAttribute("data-session-filter") === nextFilter;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
  }
  renderSessions();
});
if (typeof document.addEventListener === "function") {
  document.addEventListener("keydown", (event) => {
    const tag = String(event.target?.tagName ?? "").toUpperCase();
    const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || event.target?.isContentEditable;
    if (!inInput && event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const targetSearch = currentView === "conversations" ? ($("conversation-search") ?? $("session-search")) : $("session-search");
      targetSearch?.focus?.();
    } else if (event.altKey && !event.ctrlKey && !event.metaKey) {
      if (event.key === "1") { event.preventDefault(); activateView("timeline"); }
      else if (event.key === "2") { event.preventDefault(); activateView("branches"); }
      else if (event.key === "3") { event.preventDefault(); activateView("conversations"); }
    }
  });
}
$("timeline-search").addEventListener("input", () => {
  const view = sessionView();
  if (view) view.timelineSearch = $("timeline-search").value;
  if (currentSnapshot) {
    renderTimeline(currentSnapshot);
    syncRoute();
  }
});
for (const [id, field] of [
  ["duration-toggle", "durationEnabled"], ["turns-toggle", "collapseTurns"], ["calls-toggle", "collapseCalls"],
]) {
  $(id).addEventListener("change", () => {
    const view = sessionView();
    if (view) view[field] = $(id).checked;
    if (currentSnapshot) renderTimeline(currentSnapshot);
  });
}
$("follow-live-toggle").addEventListener("change", () => {
  const view = sessionView();
  if (view) view.followLive = Boolean($("follow-live-toggle").checked);
  if (currentSnapshot) renderConversations(currentSnapshot);
});
$("ledger-earlier").addEventListener("click", () => {
  const view = sessionView();
  if (!view) return;
  view.ledgerPageStart = Math.max(0, view.ledgerPageStart - LEDGER_PAGE_SIZE);
  view.ledgerScrollTop = 0;
  renderEventLedger(currentVisibleEvents);
  $("event-ledger-list").scrollTop = 0;
});
$("ledger-later").addEventListener("click", () => {
  const view = sessionView();
  if (!view) return;
  view.ledgerPageStart += LEDGER_PAGE_SIZE;
  view.ledgerScrollTop = 0;
  renderEventLedger(currentVisibleEvents);
  $("event-ledger-list").scrollTop = 0;
});
$("event-ledger-list").addEventListener("scroll", () => {
  const view = sessionView();
  if (view) view.ledgerScrollTop = $("event-ledger-list").scrollTop;
});
$("selected-event").addEventListener("scroll", () => {
  const view = sessionView();
  if (view && currentInspectorScrollKey) {
    view.inspectorScrollPositions.set(currentInspectorScrollKey, $("selected-event").scrollTop);
  }
});
$("session-search").addEventListener("input", renderSessions);
$("jump-latest").addEventListener("click", () => {
  const latest = currentTimelineModel?.timedEvents.at(-1)?.event ?? null;
  if (!currentSnapshot || !latest) return;
  selectTimelineEvent(latest);
  const timeline = $("timeline");
  timeline.scrollLeft = Math.max(0, timeline.scrollWidth - timeline.clientWidth);
  const view = sessionView();
  if (view) {
    view.timelineInitialized = true;
    view.timelineScrollTop = timeline.scrollTop;
    view.timelineScrollLeft = timeline.scrollLeft;
  }
  updateJumpButton();
});
$("fit-run").addEventListener("click", () => {
  timelineZoom = 1;
  timelineFit = true;
  if (currentSnapshot) renderTimeline(currentSnapshot);
  $("timeline").scrollLeft = 0;
  const view = sessionView();
  if (view) view.timelineScrollLeft = 0;
  updateJumpButton();
});
$("zoom-out").addEventListener("click", () => changeTimelineZoom(0.8));
$("zoom-in").addEventListener("click", () => changeTimelineZoom(1.25));
new ResizeObserver(() => {
  if (timelineFit && currentSnapshot && $("timeline").clientWidth > 0) renderTimeline(currentSnapshot);
}).observe($("timeline"));
$("timeline").addEventListener("scroll", () => {
  const view = sessionView();
  rememberTimelineScroll(view, $("timeline"));
  updateJumpButton();
});

const WORKSPACE_TABS = [
  { tabId: "timeline-tab", view: "timeline" },
  { tabId: "tab-branches", view: "branches" },
  { tabId: "conversations-tab", view: "conversations" },
];

for (let i = 0; i < WORKSPACE_TABS.length; i++) {
  const { tabId } = WORKSPACE_TABS[i];
  $(tabId)?.addEventListener("keydown", event => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      let nextIndex = i;
      if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = WORKSPACE_TABS.length - 1;
      else if (event.key === "ArrowRight") nextIndex = (i + 1) % WORKSPACE_TABS.length;
      else if (event.key === "ArrowLeft") nextIndex = (i - 1 + WORKSPACE_TABS.length) % WORKSPACE_TABS.length;
      const target = WORKSPACE_TABS[nextIndex];
      activateView(target.view);
      $(target.tabId)?.focus();
    }
  });
}

$("conversation-history").addEventListener("scroll", () => {
  const view = sessionView();
  if (view) view.conversationScrollTop = $("conversation-history").scrollTop;
});
$("conversation-tree").addEventListener("scroll", () => {
  const view = sessionView();
  if (view) view.conversationTreeScrollTop = $("conversation-tree").scrollTop;
});
window.addEventListener("popstate", () => {
  const route = new URL(location.href).searchParams;
  const requested = route.get("sessionKey");
  const nextSessionKey = sessionIndex.sessions.some(session => session.sessionKey === requested)
    ? requested : sessionIndex.activeSessionKey;
  saveSessionView();
  const changedSession = nextSessionKey !== currentSessionKey;
  currentSessionKey = nextSessionKey;
  const view = sessionView(nextSessionKey);
  const popView = route.get("view");
  currentView = popView === "conversations" ? "conversations" : popView === "branches" ? "branches" : "timeline";
  selectedEventKey = route.get("event") ?? null;
  selectedConversationKey = route.get("conversation") ?? null;
  if (view) {
    view.view = currentView;
    view.selectedEventKey = selectedEventKey;
    view.conversationKey = selectedConversationKey;
  }
  updateViewVisibility();
  renderSessions();
  if (changedSession) {
    if (replayController) {
      replayController.destroy();
      replayController = null;
      currentReplayState = null;
    }
    currentSnapshot = null;
    renderLoadingSnapshot();
    void refreshSnapshot(currentSessionKey);
  } else if (currentSnapshot) render(currentSnapshot);
});

// --- Replay Controls Binding ---
$("replay-play-pause")?.addEventListener("click", () => {
  if (!replayController && currentSnapshot) setupReplayController(currentSnapshot);
  if (!replayController) return;
  if (replayController.isPlaying()) {
    replayController.pause();
    if ($("replay-play-pause")) $("replay-play-pause").textContent = "▶ Play";
  } else {
    replayController.play();
    if ($("replay-play-pause")) $("replay-play-pause").textContent = "⏸ Pause";
  }
});
$("replay-step-back")?.addEventListener("click", () => {
  if (!replayController && currentSnapshot) setupReplayController(currentSnapshot);
  replayController?.stepBackward();
  if ($("replay-play-pause")) $("replay-play-pause").textContent = "▶ Play";
});
$("replay-step-forward")?.addEventListener("click", () => {
  if (!replayController && currentSnapshot) setupReplayController(currentSnapshot);
  if (!replayController) return;
  if (currentReplayState?.isAtLiveTail || replayController.getCurrentStep() >= replayController.getTotalSteps() - 1) {
    replayController.jumpToStart();
  } else {
    replayController.stepForward();
  }
  if ($("replay-play-pause")) $("replay-play-pause").textContent = "▶ Play";
});
$("replay-scrubber")?.addEventListener("input", (e) => {
  if (!replayController && currentSnapshot) setupReplayController(currentSnapshot);
  replayController?.goToStep(Number(e.target.value));
  if ($("replay-play-pause")) $("replay-play-pause").textContent = "▶ Play";
});
$("replay-live-btn")?.addEventListener("click", () => {
  if (!replayController && currentSnapshot) setupReplayController(currentSnapshot);
  replayController?.jumpToLive();
  if ($("replay-play-pause")) $("replay-play-pause").textContent = "▶ Play";
});

// --- Conversation Filters Binding ---
$("conversation-search")?.addEventListener("input", () => {
  if (currentSnapshot) renderConversations(currentSnapshot);
});
$("filter-role")?.addEventListener("change", () => {
  if (currentSnapshot) renderConversations(currentSnapshot);
});
$("filter-branch")?.addEventListener("change", () => {
  if (currentSnapshot) renderConversations(currentSnapshot);
});

// --- Standalone & JSON Export Binding ---
$("btn-export-html")?.addEventListener("click", () => {
  if (!currentSnapshot) {
    displayToast("No active snapshot to export.");
    return;
  }
  const html = generateStaticHtmlBundle(currentSnapshot);
  const runId = currentSnapshot?.run?.id ?? currentSnapshot?.sessionId ?? "snapshot";
  triggerDownload(`pi-swarm-${runId}-export.html`, html, "text/html; charset=utf-8");
  displayToast("Standalone HTML export downloaded.");
});

$("btn-export-json")?.addEventListener("click", () => {
  if (!currentSnapshot) {
    displayToast("No active snapshot to export.");
    return;
  }
  const json = exportSessionJson(currentSnapshot);
  const runId = currentSnapshot?.run?.id ?? currentSnapshot?.sessionId ?? "snapshot";
  triggerDownload(`pi-swarm-${runId}-snapshot.json`, json, "application/json; charset=utf-8");
  displayToast("Session JSON snapshot downloaded.");
});

void initialize();

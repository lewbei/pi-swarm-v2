import { buildTimelineModel, formatTimelineDuration, formatTimelineTick, rememberTimelineScroll } from "./local-monitor-timeline.mjs";
import { attemptDisclosureIdentity, bindDisclosureState, mergeConversationRecords } from "./local-monitor-conversations.mjs";

const $ = (id) => document.getElementById(id);
let currentSnapshot = null;
let selectedEventKey = null;
let currentSessionKey = null;
let currentView = new URL(location.href).searchParams.get("view") === "conversations" ? "conversations" : "timeline";
let selectedConversationKey = new URL(location.href).searchParams.get("conversation");
let timelineZoom = 1;
let timelineFit = false;
let timelineFitWidth = 980;
let currentTimelineModel = null;
let currentConversationEntries = [];
let sessionIndex = { state: "loading", truncated: false, activeSessionKey: null, sessions: [] };
let sessionRequestId = 0;
let snapshotRequestId = 0;
const sessionViews = new Map();
let toastTimer = null;

function safeText(value, fallback = "Unknown") {
  if (value === null || value === undefined || value === "") return fallback;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try { return JSON.stringify(value); } catch { return fallback; }
}

function statusClass(status) {
  const value = String(status ?? "unknown").toLowerCase();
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
    ? { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" }
    : { timeStyle: "medium", timeZone: "UTC" }).format(date) + " UTC";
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
    disclosures: new Map(),
  });
  return sessionViews.get(sessionKey);
}

function saveSessionView() {
  const view = sessionView();
  if (!view) return;
  view.view = currentView;
  view.selectedEventKey = selectedEventKey;
  view.conversationKey = selectedConversationKey;
  if (currentView === "timeline") {
    view.timelineScrollTop = $("timeline").scrollTop;
    view.timelineScrollLeft = $("timeline").scrollLeft;
  }
  else {
    view.conversationScrollTop = $("conversation-history").scrollTop;
    view.conversationTreeScrollTop = $("conversation-tree").scrollTop;
  }
}

function renderSessions() {
  const list = $("sessions");
  const savedScrollTop = list.scrollTop;
  const status = $("sessions-status");
  const query = $("session-search").value.trim().toLocaleLowerCase();
  const sessions = sessionIndex.sessions ?? [];
  const visible = sessions.filter(session => [session.runId, session.status, session.provider, session.model, session.startedAt]
    .some(value => String(value ?? "").toLocaleLowerCase().includes(query)));
  list.replaceChildren();
  $("session-count").textContent = query ? `${visible.length} / ${sessions.length}` : `${sessions.length} saved`;

  status.className = "sessions-status";
  if (sessionIndex.state === "loading") status.textContent = "Loading persisted sessions…";
  else if (sessionIndex.state === "unavailable" || sessionIndex.state === "missing") {
    status.textContent = "The local session index could not be read.";
    status.classList.add("is-error");
  } else if (sessionIndex.state === "empty") status.textContent = "No persisted runs were found.";
  else if (sessionIndex.state === "partial") status.textContent = sessionIndex.truncated
    ? "Showing a bounded session index; some records may be omitted."
    : "Some saved run records could not be read.";
  else status.textContent = `${sessions.length} persisted run${sessions.length === 1 ? "" : "s"}`;

  if (!visible.length && sessionIndex.state !== "loading") {
    list.append(element("p", "no-data", sessions.length ? "No saved runs match this search." : "No sessions to display."));
    list.scrollTop = savedScrollTop;
    return;
  }
  for (const session of visible) {
    const item = element("div");
    item.setAttribute("role", "listitem");
    const button = element("button", "session-entry");
    button.type = "button";
    button.setAttribute("aria-pressed", String(session.sessionKey === currentSessionKey));
    const titleLine = element("span", "session-title-line");
    const title = session.runId ? `Run · ${session.runId.slice(0, 12)}` : "Run ID not recorded";
    titleLine.append(element("span", "session-title", title));
    titleLine.append(element("span", `session-status ${statusClass(session.status) || "unknown"}`, prettyStatus(session.status)));
    button.append(titleLine);
    button.append(element("span", "session-meta", session.startedAt ? formatTime(session.startedAt, true) : "Start time not recorded"));
    const provider = [session.provider, session.model].filter(Boolean).join(" · ");
    if (provider) button.append(element("span", "session-provider", provider));
    button.append(element("span", "session-provider", session.eventsAvailable ? "Saved event log" : "Run summary only"));
    button.addEventListener("click", () => void selectSession(session.sessionKey));
    item.append(button);
    list.append(item);
  }
  list.scrollTop = savedScrollTop;
}

function renderLoadingSnapshot() {
  const error = $("load-error");
  error?.remove();
  $("timeline-axis").replaceChildren();
  $("timeline-lanes").replaceChildren();
  $("timeline-untimed").replaceChildren();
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

function renderTop(snapshot) {
  const run = snapshot.run;
  const stream = snapshot.stream;
  $("source-label").textContent = stream?.sourceLabel ?? stream?.label ?? "Source unavailable";
  $("run-title").textContent = run?.id ? `Pi Swarm run · ${String(run.id).slice(0, 12)}` : "Pi Swarm run · ID unavailable";
  $("run-subtitle").textContent = run?.provider && run?.model
    ? `${run.provider} · ${run.model}` : "Provider and model not recorded";
  const status = run?.status ?? "unknown";
  const badge = $("run-status");
  badge.textContent = prettyStatus(status);
  badge.className = `status-badge status-${statusToken(status)}`;
  const times = [];
  if (run?.startedAt) times.push(`Started ${formatTime(run.startedAt, true)}`);
  if (run?.finishedAt) times.push(`Finished ${formatTime(run.finishedAt, true)}`);
  $("run-time").textContent = times.join(" · ") || "Run timestamps not recorded";

  const budget = snapshot.budget ?? {};
  $("metric-budget").textContent = Number.isSafeInteger(budget.charged) && Number.isSafeInteger(budget.total)
    ? `${budget.charged} / ${budget.total}` : "Unknown";
  const budgetNotes = [];
  if (Number.isSafeInteger(budget.dispatched)) budgetNotes.push(`${budget.dispatched} HTTP dispatch${budget.dispatched === 1 ? "" : "es"}`);
  if (Number.isSafeInteger(budget.remaining)) budgetNotes.push(`${budget.remaining} remaining`);
  $("metric-budget-note").textContent = budgetNotes.join(" · ") || "Charged attempts and dispatches not recorded";

  const usage = run?.usage;
  const tokens = usage?.tokens;
  const complete = tokens?.completeness === "complete" && Number.isSafeInteger(tokens.total);
  $("metric-usage").textContent = complete ? `${tokens.total.toLocaleString()} tokens` : "Unknown";
  const usageNotes = [];
  if (Number.isSafeInteger(tokens?.measuredSubtotal)) usageNotes.push(`${tokens.measuredSubtotal.toLocaleString()} measured subtotal`);
  const unknownAttempts = usage?.knownSdkSubtotals?.total?.unknownAttemptCount
    ?? usage?.knownSdkSubtotals?.input?.unknownAttemptCount;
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
  for (const tree of snapshot.run.trees) {
    const card = element("div", "tree-card");
    card.append(element("div", "tree-title", `${tree.treeId ?? "Tree"} · ${prettyStatus(tree.status)}`));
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

function appendRecordedConversation(parent, contextKey) {
  if (!contextKey) {
    parent.append(element("p", "no-data", "This saved attempt has no recorded context identifier."));
    return;
  }
  const sessionKey = currentSessionKey;
  const cacheKey = JSON.stringify([sessionKey, contextKey]);
  let state = recordedConversationViews.get(cacheKey);
  if (!state) {
    const panel = element("section", "recorded-conversation");
    panel.append(element("h4", "detail-title", "Recorded messages and tool activity"));
    panel.append(element("p", "no-data", "Pages include saved snapshot and event records for this exact tree, branch, revision, role, and named agent. Ordering uses saved message time or recording time; unavailable times stay unknown. Previews are bounded; open a record to page through its retained redacted value."));
    const status = element("p", "no-data", "Open Conversations to load saved history.");
    const list = element("div", "recorded-message-list");
    const more = element("button", "conversation-link", "Load recorded history");
    const refresh = element("button", "conversation-link", "Refresh recorded history");
    more.type = refresh.type = "button";
    panel.append(status, list, more, refresh);
    state = { panel, status, list, more, refresh, records: [], nodes: new Map(), cursor: null, started: false, busy: false, sources: [] };
    recordedConversationViews.set(cacheKey, state);
    if (recordedConversationViews.size > 20) recordedConversationViews.delete(recordedConversationViews.keys().next().value);
    const endpoint = (name, values) => {
      const query = new URLSearchParams(values);
      if (sessionKey) query.set("sessionKey", sessionKey);
      return `/api/${name}?${query}`;
    };
    const renderRecords = () => {
      const merged = mergeConversationRecords(state.records);
      state.list.replaceChildren();
      for (const record of merged) {
        let saved = state.nodes.get(record.id);
        if (!saved) {
          const node = element("details", "detail-section recorded-record");
          const recordKey = ["retained-record", contextKey, record.id];
          bindDetailsState(node, recordKey);
          node.dataset.kind = record.kind;
          const title = record.kind === "message" ? `${safeText(record.value?.role, "Message")} message`
            : `${record.toolName ?? "Tool"} · ${record.kind === "tool_input" ? "recorded input" : "recorded result"}`;
          node.append(element("summary", "", `${title}${record.excerpt ? " · excerpt" : ""}`));
          const body = element("div", "detail-section-body");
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
      state.status.textContent = `${merged.length} retained records loaded${state.cursor ? " · more saved source pages available" : " · reached the end of the configured sources"}.${unavailable.length ? ` Some source records are unavailable (${unavailable.map(source => `${source.stream}: ${source.state}`).join(", ")}).` : ""}${skipped ? ` ${skipped} invalid or oversized rows were skipped within the reader limits.` : ""}${!merged.length ? " No message or tool payload was found in the scanned records; missing bodies remain unavailable." : ""} Use Refresh recorded history to reread changed saved files.`;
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
    more.addEventListener("click", () => load());
    refresh.addEventListener("click", () => load(true));
  }
  parent.append(state.panel);
  if (!state.started && !state.busy && currentView === "conversations") state.load();
}

function renderConversations(snapshot) {
  const treePanel = $("conversation-tree");
  const history = $("conversation-history");
  const view = sessionView();
  const savedTreeScrollTop = view?.conversationTreeScrollTop ?? 0;
  const savedHistoryScrollTop = view?.conversationScrollTop ?? 0;
  const attempts = snapshot.attempts ?? [];
  const counts = new Map();
  const entries = attempts.map(attempt => {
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
    if (entries.some(entry => entry.attempt.contextKey === context.contextKey)) continue;
    entries.push({ key: `context:${context.contextKey}`, contextOnly: true, used: false,
      attempt: { ...context, label: "Saved event history", status: "RECORDED", attempt: null } });
  }
  currentConversationEntries = entries;

  treePanel.replaceChildren();
  $("conversation-count").textContent = `${entries.length} recorded contexts`;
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
      if (view) view.conversationKey = entry.key;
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
      const branchGroup = appendGroupTitle(treeGroup, "branch-group", `Branch · ${branchId ?? "ID not recorded"}`, branch.status);
      for (const revision of branch.revisions ?? []) {
        const revisionId = revision.revisionId ?? null;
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
  if (!selected && entries.length) selected = entries[0];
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
    const lineage = element("div", "lineage-note");
    lineage.append(element("strong", "", "Recorded lineage"));
    for (const [label, value] of lineageItems) {
      lineage.append(element("div", "", `${label} · ${value ?? "Not recorded"}`));
    }
    history.append(lineage);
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

function eventMatches(event, filter) {
  const type = String(event.type ?? "").toLowerCase();
  if (filter === "all") return true;
  if (filter === "errors") return isErrorEvent(event);
  if (filter === "tools") return type.includes("tool") || Boolean(event.toolName);
  if (filter === "messages") return event.messageState !== "none" || Boolean(event.promptSha256) || type.includes("message");
  if (filter === "transport") return type.includes("nim_http") || type.includes("transport");
  return true;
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

function appendEventMessages(parent, event, attempt) {
  const messages = event.messages?.length ? event.messages
    : attempt?.prompt?.state === "recorded" ? attempt.prompt.messages : [];
  if (messages.length) {
    const section = element("details", "detail-section");
    bindDetailsState(section, ["event-messages", eventIdentity(event)]);
    section.append(element("summary", "", `Saved messages and prompt · ${messages.length}`));
    const body = element("div", "detail-section-body");
    messages.forEach((message, index) => appendMessageDisclosure(body, message, index, ["event-messages", eventIdentity(event)]));
    section.append(body);
    parent.append(section);
    return;
  }
  const hasPromptEvidence = event.messageState === "not-recorded" || attempt?.prompt?.state === "not-recorded";
  if (hasPromptEvidence) {
    const prompt = attempt?.prompt ?? event;
    const evidence = [prompt.promptBytes != null ? `${prompt.promptBytes} bytes` : null,
      prompt.promptSha256 ? `SHA-256 ${prompt.promptSha256}` : null].filter(Boolean).join(" · ");
    const section = element("section", "detail-section");
    section.append(element("div", "detail-section-body", `Message body not retained${evidence ? ` · ${evidence}` : ""}.`));
    parent.append(section);
  } else if (event.messageState === "recorded") {
    parent.append(element("p", "no-data", "The saved message record contains no displayable message body."));
  } else if (String(event.type).includes("message") || String(event.type).includes("prompt")) {
    parent.append(element("p", "no-data", "No message body or prompt hash is saved for this event."));
  }
}

function appendEventTools(parent, event, attempt) {
  const details = event.details ?? {};
  const executions = Array.isArray(details.toolExecutions) ? details.toolExecutions : attempt?.toolExecutions ?? [];
  if (executions.length) appendDisclosure(parent, "Recorded tool calls, inputs, results", executions,
    { key: ["event-tools", eventIdentity(event), "executions"] });
  const input = details.toolInput ?? details.input ?? details.arguments ?? details.args;
  const result = details.result ?? details.output;
  if (input !== undefined) appendDisclosure(parent, `Recorded ${event.toolName ?? "tool"} input`, input,
    { key: ["event-tools", eventIdentity(event), "input"] });
  if (result !== undefined) appendDisclosure(parent, `Recorded ${event.toolName ?? "tool"} result`, result,
    { key: ["event-tools", eventIdentity(event), "result"] });
  if (!executions.length && input === undefined && result === undefined
    && (String(event.type).includes("tool") || event.toolName || Number.isSafeInteger(details.toolCalls))) {
    const note = details.toolTelemetryComplete === false || attempt?.toolTelemetryComplete === false
      ? "Tool telemetry is incomplete; the saved event does not show all tool activity."
      : "No tool input or result is saved on this event.";
    parent.append(element("p", "no-data", note));
  }
}

function renderSelectedEvent(snapshot, visible) {
  const panel = $("selected-event");
  panel.replaceChildren();
  const event = currentEvent(snapshot, visible);
  if (!event) {
    $("detail-position").textContent = "No selection";
    panel.append(element("p", "empty-state", "No saved event matches this filter."));
    return;
  }
  const all = snapshot.events ?? [];
  const index = all.findIndex(item => eventIdentity(item) === eventIdentity(event));
  $("detail-position").textContent = `${index >= 0 ? index + 1 : "?"} / ${all.length}`;
  panel.append(element("h4", "detail-title", String(event.type ?? "Unknown event").replaceAll("_", " ")));
  const meta = element("div", "detail-meta");
  const sourceName = event.stream === "attempt-journal" ? "Attempt journal" : event.stream === "run-events" ? "Run events" : "Saved source";
  const arrival = event.arrivalAt
    ? ["Arrival time", formatTime(event.arrivalAt, true)]
    : ["Arrival order", `${sourceName} #${event.arrivalSequence ?? "?"}`];
  for (const [label, value] of [
    ["Event time", event.at ? formatTime(event.at, true) : null],
    arrival,
    ["Source stream", sourceName], ["Agent", event.agent], ["Role", event.role],
    ["Tree", event.treeId], ["Branch", event.branchId], ["Revision", event.revisionId],
    ["Status", event.status ? prettyStatus(event.status) : null], ["Tool", event.toolName],
  ]) if (value) meta.append(element("span", "detail-chip", `${label} · ${value}`));
  panel.append(meta);
  const pointGroup = currentTimelineModel?.lanes.flatMap(lane => lane.pointGroups ?? [])
    .find(group => group.items.some(item => eventIdentity(item.event) === eventIdentity(event)));
  if (pointGroup?.items.length > 1) {
    const group = element("section", "detail-section co-timed-records");
    group.append(element("div", "detail-section-body", `${pointGroup.items.length} saved records share this lane and exact timestamp. Select a record to inspect its retained fields.`));
    const list = element("div", "co-timed-record-list");
    for (const item of pointGroup.items) {
      const record = item.event;
      const button = element("button", "conversation-link co-timed-record");
      button.type = "button";
      const label = String(record.type ?? "Unknown event").replaceAll("_", " ");
      const detail = [record.label, record.toolName, record.status ? prettyStatus(record.status) : null].filter(Boolean).join(" · ");
      button.textContent = detail ? `${label} · ${detail}` : label;
      button.setAttribute("aria-pressed", String(eventIdentity(record) === selectedEventKey));
      button.setAttribute("aria-label", `${label}${detail ? `, ${detail}` : ""}, ${formatTime(record.at, true)}`);
      button.addEventListener("click", () => selectTimelineEvent(record));
      list.append(button);
    }
    group.append(list);
    panel.append(group);
  }
  const summary = timelineSummary(event);
  if (summary) panel.append(element("p", `detail-summary${isErrorEvent(event) ? " detail-error" : ""}`, summary));

  const attempt = findMatchingAttempt(event, snapshot);
  if (attempt) {
    const context = element("section", "detail-section");
    context.append(element("div", "detail-section-body", `Matching saved attempt · ${attempt.role} · ${prettyStatus(attempt.status)}`));
    if (attempt.label) context.append(element("div", "detail-section-body", attempt.label));
    panel.append(context);
  }

  appendConversationLinks(panel, event);

  appendEventMessages(panel, event, attempt);
  appendEventTools(panel, event, attempt);
  const error = event.error ?? attempt?.error ?? null;
  const errorDetails = event.details?.errorDetails ?? attempt?.errorDetails ?? null;
  if (error) appendDisclosure(panel, "Recorded error", error, { key: ["event-error", eventIdentity(event)] });
  if (errorDetails) appendDisclosure(panel, "Recorded error details", errorDetails,
    { key: ["event-error-details", eventIdentity(event)] });

  if (event.providerSummary !== null && event.providerSummary !== undefined) {
    const section = element("section", "detail-section");
    const body = element("div", "detail-section-body");
    body.append(element("div", "summary-label", "Provider-supplied summary · saved field"));
    body.append(element("div", "provider-summary", contentText(event.providerSummary)));
    section.append(body);
    panel.append(section);
  } else if (event.messageState !== "none" || String(event.type).includes("message")) {
    const section = element("section", "detail-section");
    section.append(element("div", "detail-section-body no-data", "No provider summary field is saved for this event."));
    panel.append(section);
  }

  if (event.details && Object.keys(event.details).length) appendDisclosure(panel, "Sanitized recorded fields", event.details,
    { key: ["event-fields", eventIdentity(event)] });
}

function selectTimelineEvent(event) {
  selectedEventKey = eventIdentity(event);
  const view = sessionView();
  if (view) {
    view.selectedEventKey = selectedEventKey;
    rememberTimelineScroll(view, $("timeline"));
  }
  renderTimeline(currentSnapshot);
  syncRoute();
}

function pointClass(event) {
  const type = String(event.type ?? "").toLowerCase();
  return `timeline-point${isErrorEvent(event) ? " is-error" : ""}${type.includes("tool") || event.toolName ? " is-tool" : ""}${event.messageState === "recorded" || type.includes("message") ? " is-message" : ""}`;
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
  const key = eventIdentity(event);
  const type = group.items.length > 1 ? `${group.items.length} co-timed saved events` : String(event.type ?? "unknown").replaceAll("_", " ");
  const flags = [...new Set(group.items.flatMap(entry => [entry.endPending ? "end pending" : null,
    entry.unmatchedEnd ? "start match unresolved" : null].filter(Boolean)))];
  const time = formatTime(new Date(group.atMs).toISOString(), true);
  const button = element("button", `${pointClass(event)}${group.items.length > 1 ? " is-group" : ""}`);
  button.type = "button";
  button.style.left = `${group.xPx}px`;
  button.style.top = `${12 + group.slot * 15}px`;
  button.setAttribute("aria-pressed", String(group.items.some(entry => eventIdentity(entry.event) === selectedEventKey)));
  button.setAttribute("aria-label", `${type}, ${lane.label}, ${time}${flags.length ? `, ${flags.join(", ")}` : ""}`);
  button.title = `${type} · ${lane.label} · ${time}${flags.length ? ` · ${flags.join(" · ")}` : ""}`;
  button.append(element("span", "timeline-point-glyph", group.items.length > 1 ? String(group.items.length) : ""));
  button.addEventListener("click", () => selectTimelineEvent(event));
  track.append(button);
  if (flags.length) {
    const note = element("span", `timeline-point-note${item.endPending ? " is-pending" : " is-unmatched"}`, flags.join(" · "));
    note.style.left = `${group.xPx + 9}px`;
    note.style.top = `${5 + group.slot * 15}px`;
    track.append(note);
  }
}

function renderTimelineLane(lanes, lane, spans) {
  const row = element("div", "timeline-lane-row");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", lane.label);
  row.style.setProperty("--lane-height", `${lane.heightPx}px`);
  const label = element("div", "timeline-lane-label", lane.label);
  label.title = lane.label;
  row.append(label);
  const track = element("div", "timeline-track");
  row.append(track);
  track.style.width = `${currentTimelineModel.widthPx}px`;
  track.style.height = `${lane.heightPx}px`;
  for (const tick of currentTimelineModel.ticks) {
    const gridLine = element("span", "timeline-grid-line");
    gridLine.style.left = `${tick.xPx}px`;
    track.append(gridLine);
  }

  for (const span of spans) {
    const bar = element("button", `timeline-duration${span.kind === "recorded" ? " is-explicit" : ""}`);
    const duration = formatTimelineDuration(span.durationMs);
    const start = formatTime(new Date(span.startMs).toISOString(), true);
    const end = formatTime(new Date(span.endMs).toISOString(), true);
    const kind = span.kind === "recorded" ? "recorded interval" : `${span.kind} duration`;
    bar.type = "button";
    bar.style.left = `${span.hitLeftPx}px`;
    bar.style.top = `${12 + lane.maxSlots * 15 + (span.barSlot ?? 0) * 16}px`;
    bar.style.width = `${span.hitWidthPx}px`;
    bar.setAttribute("aria-pressed", String(eventIdentity(span.event) === selectedEventKey));
    bar.setAttribute("aria-label", `${kind}, ${duration}, ${start} to ${end}; open start event details`);
    bar.title = `${kind} · ${duration} · ${start} to ${end}`;
    const visual = element("span", "timeline-duration-visual");
    visual.style.left = `${span.startXPx - span.hitLeftPx}px`;
    visual.style.width = `${Math.max(1, span.widthPx)}px`;
    bar.append(visual);
    if (span.widthPx >= 58) {
      const label = element("span", "timeline-duration-label", duration);
      label.style.left = `${span.startXPx - span.hitLeftPx + 3}px`;
      bar.append(label);
    }
    bar.addEventListener("click", event => {
      event.stopPropagation();
      selectTimelineEvent(span.event);
    });
    track.append(bar);
  }
  for (const group of lane.pointGroups ?? []) appendTimelinePoint(track, group, lane);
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
  const filter = $("event-filter").value;
  const allEvents = snapshot.events ?? [];
  const visible = allEvents.filter(event => eventMatches(event, filter));
  currentEvent(snapshot, visible);
  const timeline = $("timeline");
  if (timelineFit && timeline.clientWidth > 0) {
    const labelWidth = Number.parseFloat(getComputedStyle($("timeline-canvas")).getPropertyValue("--lane-label-width")) || 190;
    timelineFitWidth = Math.max(48, timeline.clientWidth - labelWidth - 2);
  }
  currentTimelineModel = buildTimelineModel(visible, { zoom: timelineZoom, fitWidth: timelineFit ? timelineFitWidth : null });
  const view = sessionView();
  const savedScrollTop = view?.timelineInitialized ? view.timelineScrollTop : 0;
  const savedScrollLeft = view?.timelineInitialized ? view.timelineScrollLeft : 0;
  const axis = $("timeline-axis");
  const laneList = $("timeline-lanes");
  axis.replaceChildren();
  laneList.replaceChildren();
  $("timeline-canvas").style.setProperty("--track-width", `${currentTimelineModel.widthPx}px`);
  axis.style.width = `${currentTimelineModel.widthPx}px`;
  axis.setAttribute("aria-label", currentTimelineModel.minMs === null ? "No event timestamps recorded"
    : `Event time axis, UTC, from ${formatTime(new Date(currentTimelineModel.minMs).toISOString(), true)} to ${formatTime(new Date(currentTimelineModel.maxMs).toISOString(), true)}`);
  for (const tick of currentTimelineModel.ticks) appendAxisTick(axis, tick, currentTimelineModel);
  if (currentTimelineModel.minMs === null && visible.length) axis.append(element("span", "timeline-axis-empty", "No saved event timestamps"));
  const spansByLane = new Map();
  for (const span of currentTimelineModel.spans) {
    if (!spansByLane.has(span.laneKey)) spansByLane.set(span.laneKey, []);
    spansByLane.get(span.laneKey).push(span);
  }
  for (const lane of currentTimelineModel.lanes) renderTimelineLane(laneList, lane, spansByLane.get(lane.key) ?? []);
  renderUntimedEvents($("timeline-untimed"), currentTimelineModel.untimedEvents);

  $("event-count").textContent = `${visible.length} / ${allEvents.length}`;
  $("zoom-level").textContent = timelineFit ? "Fit" : `${Math.round(timelineZoom * 100)}%`;
  $("empty-state").hidden = visible.length > 0;
  if (!visible.length) $("empty-state").textContent = allEvents.length
    ? "No saved events match this filter."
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

function render(snapshot) {
  currentSnapshot = snapshot;
  renderTop(snapshot);
  renderArms(snapshot);
  renderRoles(snapshot);
  renderTrees(snapshot);
  renderAttempts(snapshot);
  renderConversations(snapshot);
  renderTimeline(snapshot);
  updateViewVisibility();
  renderFooter(snapshot);
}

function updateViewVisibility() {
  const timelineSelected = currentView === "timeline";
  $("timeline-tab").setAttribute("aria-selected", String(timelineSelected));
  $("timeline-tab").tabIndex = timelineSelected ? 0 : -1;
  $("conversations-tab").setAttribute("aria-selected", String(!timelineSelected));
  $("conversations-tab").tabIndex = timelineSelected ? -1 : 0;
  $("timeline-view").hidden = !timelineSelected;
  $("conversations-view").hidden = timelineSelected;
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
  if (!new Set(["timeline", "conversations"]).has(nextView) || nextView === currentView) return;
  saveSessionView();
  currentView = nextView;
  const view = sessionView();
  if (view) view.view = nextView;
  updateViewVisibility();
  syncRoute({ push });
  if (currentSnapshot) renderConversations(currentSnapshot);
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
      currentSessionKey = sessionIndex.sessions.some(session => session.sessionKey === requested)
        ? requested : sessionIndex.activeSessionKey;
      const view = sessionView(currentSessionKey);
      view.view = route.get("view") === "conversations" ? "conversations" : "timeline";
      view.selectedEventKey = route.get("event") ?? null;
      view.conversationKey = route.get("conversation") ?? null;
      currentView = view.view;
      selectedEventKey = view.selectedEventKey;
      selectedConversationKey = view.conversationKey;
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
  }
}

async function refreshSnapshot(sessionKey = currentSessionKey, showToast = false) {
  const requestId = ++snapshotRequestId;
  const endpoint = sessionKey ? `/api/snapshot?sessionKey=${encodeURIComponent(sessionKey)}` : "/api/snapshot";
  try {
    const response = await fetch(endpoint, { cache: "no-store", headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(response.status === 404 ? "The selected saved run is no longer available." : "The selected run could not be read.");
    const snapshot = await response.json();
    if (requestId !== snapshotRequestId || sessionKey !== currentSessionKey) return false;
    $("load-error")?.remove();
    render(snapshot);
    if (showToast) {
      const toast = $("toast");
      toast.textContent = "Saved sessions and snapshot refreshed";
      toast.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove("show"), 1600);
    }
    return true;
  } catch (error) {
    if (requestId !== snapshotRequestId || sessionKey !== currentSessionKey) return false;
    showLoadError(error instanceof Error ? error.message : "The selected local run could not be read.");
    return false;
  }
}

async function selectSession(sessionKey) {
  if (!sessionKey || sessionKey === currentSessionKey) return;
  saveSessionView();
  currentSessionKey = sessionKey;
  const view = sessionView(sessionKey);
  currentView = view.view ?? "timeline";
  selectedEventKey = view.selectedEventKey ?? null;
  selectedConversationKey = view.conversationKey ?? null;
  currentSnapshot = null;
  syncRoute({ push: true });
  updateViewVisibility();
  renderSessions();
  renderLoadingSnapshot();
  await refreshSnapshot(sessionKey);
}

async function refreshAll(showToast = false) {
  await refreshSessions();
  renderSessions();
  await refreshSnapshot(currentSessionKey, showToast);
}

async function initialize() {
  await refreshSessions();
  renderSessions();
  renderLoadingSnapshot();
  await refreshSnapshot(currentSessionKey);
  // Start polling after the URL-selected session and its first snapshot are initialized.
  setInterval(() => void refreshSnapshot(currentSessionKey), 2500);
}

$('timeline-tab').addEventListener("click", () => activateView("timeline"));
$('conversations-tab').addEventListener("click", () => activateView("conversations"));
$("refresh").addEventListener("click", () => void refreshAll(true));
$("event-filter").addEventListener("change", () => { if (currentSnapshot) renderTimeline(currentSnapshot); });
$("session-search").addEventListener("input", renderSessions);
$("jump-latest").addEventListener("click", () => {
  const latest = currentTimelineModel?.timedEvents.at(-1)?.event ?? null;
  if (!currentSnapshot || !latest) return;
  selectedEventKey = eventIdentity(latest);
  renderTimeline(currentSnapshot);
  syncRoute();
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
$("timeline-tab").addEventListener("keydown", event => {
  if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "Home" || event.key === "End") {
    event.preventDefault();
    const nextView = event.key === "Home" || event.key === "ArrowLeft" ? "timeline" : "conversations";
    activateView(nextView);
    $(nextView === "timeline" ? "timeline-tab" : "conversations-tab").focus();
  }
});
$("conversations-tab").addEventListener("keydown", event => {
  if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "Home" || event.key === "End") {
    event.preventDefault();
    const nextView = event.key === "Home" || event.key === "ArrowLeft" ? "timeline" : "conversations";
    activateView(nextView);
    $(nextView === "timeline" ? "timeline-tab" : "conversations-tab").focus();
  }
});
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
  currentView = route.get("view") === "conversations" ? "conversations" : "timeline";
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
    currentSnapshot = null;
    renderLoadingSnapshot();
    void refreshSnapshot(currentSessionKey);
  } else if (currentSnapshot) render(currentSnapshot);
});
void initialize();

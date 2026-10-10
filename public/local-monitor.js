const $ = (id) => document.getElementById(id);
let currentSnapshot = null;
let selectedEventKey = null;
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

function contentText(value) {
  if (typeof value === "string") return value;
  try { return JSON.stringify(value, null, 2); } catch { return safeText(value); }
}

function appendDisclosure(parent, title, value, { open = false } = {}) {
  const details = element("details", "detail-section");
  if (open) details.open = true;
  details.append(element("summary", "", title));
  const body = element("div", "detail-section-body");
  if (typeof value === "string") body.append(element("pre", "event-content", value));
  else body.append(element("pre", "event-content", contentText(value)));
  details.append(body);
  parent.append(details);
  return details;
}

function appendMessageDisclosure(parent, message, index) {
  const role = safeText(message?.role, `message ${index + 1}`);
  const content = message && Object.hasOwn(message, "content") ? message.content : message;
  appendDisclosure(parent, `Recorded ${role} message`, content);
}

function eventIdentity(event) {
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

function appendAttemptContent(parent, attempt) {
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
  if (attempt.prompt?.state === "recorded" && attempt.prompt.messages?.length) {
    for (const [index, message] of attempt.prompt.messages.entries()) appendDisclosure(parent, `Recorded ${safeText(message?.role, `message ${index + 1}`)} message`, message?.content ?? message);
  } else if (attempt.prompt?.state === "not-recorded") {
    const evidence = [attempt.prompt.promptBytes != null ? `${attempt.prompt.promptBytes} bytes` : null,
      attempt.prompt.promptSha256 ? `SHA-256 ${attempt.prompt.promptSha256}` : null].filter(Boolean).join(" · ");
    parent.append(element("div", "attempt-meta", `Prompt body not retained${evidence ? ` · ${evidence}` : ""}.`));
  }
  if (attempt.toolExecutions?.length) appendDisclosure(parent, "Recorded tool calls and results", attempt.toolExecutions);
  if (attempt.error) appendDisclosure(parent, "Recorded error", attempt.error);
  if (attempt.errorDetails) appendDisclosure(parent, "Recorded error details", attempt.errorDetails);
}

function renderAttempts(snapshot) {
  const list = $("attempts");
  list.replaceChildren();
  const attempts = snapshot.attempts ?? [];
  $("attempt-count").textContent = `${attempts.length} recorded`;
  if (!attempts.length) {
    list.append(element("div", "no-data", "No role attempts recorded."));
    return;
  }
  for (const attempt of attempts) {
    const details = element("details", "attempt-entry");
    const summary = element("summary", "attempt-summary");
    summary.append(element("span", "", `${attempt.role} · ${attempt.treeId ?? "tree unknown"}${attempt.branchId ? ` / ${attempt.branchId}` : ""}`));
    summary.append(element("span", `inline-state ${statusClass(attempt.status)}`, prettyStatus(attempt.status)));
    details.append(summary);
    appendAttemptContent(details, attempt);
    list.append(details);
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
  if (!selected) selected = [...visible].reverse().find(isErrorEvent) ?? visible.at(-1) ?? null;
  selectedEventKey = selected ? eventIdentity(selected) : null;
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

function appendEventMessages(parent, event, attempt) {
  const messages = event.messages?.length ? event.messages
    : attempt?.prompt?.state === "recorded" ? attempt.prompt.messages : [];
  if (messages.length) {
    const section = element("details", "detail-section");
    section.append(element("summary", "", `Saved messages and prompt · ${messages.length}`));
    const body = element("div", "detail-section-body");
    messages.forEach((message, index) => appendMessageDisclosure(body, message, index));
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
  if (executions.length) appendDisclosure(parent, "Recorded tool calls, inputs, results", executions);
  const input = details.toolInput ?? details.input ?? details.arguments;
  const result = details.result ?? details.output;
  if (input !== undefined) appendDisclosure(parent, `Recorded ${event.toolName ?? "tool"} input`, input);
  if (result !== undefined) appendDisclosure(parent, `Recorded ${event.toolName ?? "tool"} result`, result);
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
  for (const [label, value] of [
    ["Time", event.at ? formatTime(event.at, true) : null],
    ["Source stream", event.stream === "attempt-journal" ? "Attempt journal" : event.stream === "run-events" ? "Run events" : null],
    ["Role", event.role], ["Tree", event.treeId], ["Branch", event.branchId], ["Revision", event.revisionId],
    ["Status", event.status ? prettyStatus(event.status) : null], ["Tool", event.toolName],
  ]) if (value) meta.append(element("span", "detail-chip", `${label} · ${value}`));
  panel.append(meta);
  const summary = timelineSummary(event);
  if (summary) panel.append(element("p", `detail-summary${isErrorEvent(event) ? " detail-error" : ""}`, summary));

  const attempt = findMatchingAttempt(event, snapshot);
  if (attempt) {
    const context = element("section", "detail-section");
    context.append(element("div", "detail-section-body", `Matching saved attempt · ${attempt.role} · ${prettyStatus(attempt.status)}`));
    if (attempt.label) context.append(element("div", "detail-section-body", attempt.label));
    panel.append(context);
  }

  appendEventMessages(panel, event, attempt);
  appendEventTools(panel, event, attempt);
  const error = event.error ?? attempt?.error ?? null;
  const errorDetails = event.details?.errorDetails ?? attempt?.errorDetails ?? null;
  if (error) appendDisclosure(panel, "Recorded error", error);
  if (errorDetails) appendDisclosure(panel, "Recorded error details", errorDetails);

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

  if (event.details && Object.keys(event.details).length) appendDisclosure(panel, "Sanitized recorded fields", event.details);
}

function renderTimeline(snapshot) {
  const filter = $("event-filter").value;
  const allEvents = snapshot.events ?? [];
  const visible = allEvents.filter(event => eventMatches(event, filter));
  const selected = currentEvent(snapshot, visible);
  const timeline = $("timeline");
  timeline.replaceChildren();
  $("event-count").textContent = `${visible.length} / ${allEvents.length}`;
  $("empty-state").hidden = visible.length > 0;
  for (const event of [...visible].reverse()) {
    const key = eventIdentity(event);
    const isError = isErrorEvent(event);
    const type = String(event.type ?? "unknown");
    const button = element("button", `event-row${isError ? " is-error" : ""}${type.includes("tool") ? " is-tool" : ""}${event.messageState === "recorded" || type.includes("message") ? " is-message" : ""}`);
    button.type = "button";
    button.setAttribute("aria-pressed", String(key === selectedEventKey));
    button.setAttribute("aria-label", `${type.replaceAll("_", " ")}${event.role ? `, ${event.role}` : ""}${event.status ? `, ${prettyStatus(event.status)}` : ""}${event.at ? `, ${formatTime(event.at)}` : ""}`);
    button.append(element("time", "event-time", event.at ? formatTime(event.at) : "Time unknown"));
    button.append(element("span", "event-marker", ""));
    const content = element("span", "event-main");
    const line = element("span", "event-title-line");
    line.append(element("span", "event-title", type.replaceAll("_", " ")));
    line.append(element("span", "event-kind", event.stream === "attempt-journal" ? "journal" : "run"));
    if (event.role) line.append(element("span", "event-role", event.role));
    if (event.status) line.append(element("span", `inline-state ${statusClass(event.status)}`, prettyStatus(event.status)));
    content.append(line);
    const text = timelineSummary(event);
    if (text) content.append(element("span", `event-summary${isError ? " event-error" : ""}`, text));
    button.append(content);
    button.addEventListener("click", () => {
      selectedEventKey = key;
      renderTimeline(currentSnapshot);
    });
    const item = element("div");
    item.setAttribute("role", "listitem");
    item.append(button);
    timeline.append(item);
  }

  const omitted = snapshot.log?.combinedCount > allEvents.length
    || snapshot.sources?.eventsTruncated || snapshot.sources?.journalTruncated;
  const notice = $("message-notice");
  notice.hidden = !omitted;
  if (omitted) notice.textContent = "Saved history exceeds the display bound. The newest bounded records are shown; omitted history remains unknown.";
  renderSelectedEvent(snapshot, visible);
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
  renderTimeline(snapshot);
  renderFooter(snapshot);
}

async function refresh(showToast = false) {
  try {
    const response = await fetch("/api/snapshot", { cache: "no-store", headers: { accept: "application/json" } });
    if (!response.ok) throw new Error("Snapshot unavailable");
    render(await response.json());
    if (showToast) {
      const toast = $("toast");
      toast.textContent = "Local snapshot refreshed";
      toast.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove("show"), 1600);
    }
  } catch {
    if (!$("load-error")) {
      const error = element("div", "error-panel", "The local source could not be read. Confirm the configured run directory and try again.");
      error.id = "load-error";
      document.querySelector("main").prepend(error);
    }
  }
}

$("refresh").addEventListener("click", () => refresh(true));
$("event-filter").addEventListener("change", () => { if (currentSnapshot) renderTimeline(currentSnapshot); });
void refresh();
setInterval(() => void refresh(), 2500);

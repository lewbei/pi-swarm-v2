import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, open, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(HERE, "../public");
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const READ_ONLY_NONBLOCKING = fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK ?? 0) | (fsConstants.O_NOFOLLOW ?? 0);
const MAX_LOG_BYTES = 1024 * 1024;
const MAX_LOG_ROWS = 500;
const MAX_ROW_BYTES = 128 * 1024;
const MAX_SESSION_SCAN_DIRECTORIES = 40_000;
const MAX_SESSION_RECORDS = 2_000;
const MAX_SESSION_DEPTH = 20;
const MAX_STRING_CHARS = 4000;
const STALE_AFTER_MS = 15_000;
const SECRET_FIELD_PARTS = new Set([
  "authorization", "cookie", "setcookie", "password", "passwd", "secret", "credential",
  "privatekey", "apikey", "apitoken", "accesstoken", "refreshtoken", "authtoken", "bearer",
  "env", "environment",
]);
const HIDDEN_PATH_FIELDS = new Set([
  "cwd", "workspace", "outputdirectory", "taskworkspace", "receiptpath", "runreportpath",
  "responsefile", "sourcefiles", "path", "filepath", "filename",
]);

function normalizedKey(key) {
  return String(key).replace(/[^a-z0-9]/gi, "").toLowerCase();
}

function isSensitiveField(key) {
  const normalized = normalizedKey(key);
  return SECRET_FIELD_PARTS.has(normalized)
    || /(?:token|key|secret|password|credential|cookie|authorization)$/.test(normalized)
    || normalized.startsWith("env");
}

export function redactText(input) {
  let text = String(input);
  text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]");
  text = text.replace(/\bBasic\s+[A-Za-z0-9+/]+=*/gi, "Basic [REDACTED]");
  text = text.replace(/\b(?:nvapi-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{15,})\b/gi, "[REDACTED]");
  text = text.replace(/\b[A-Z][A-Z0-9_]*(?:API[_-]?KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTHORIZATION)\b(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;]+)/gi,
    (match, separator) => `${match.slice(0, match.indexOf(separator))}${separator}[REDACTED]`);
  text = text.replace(/\b((?:api|access|refresh|auth|client|private)[ _-]?(?:key|token|secret)|api[ _-]?key|key|token|secret|credential|password|passwd|authorization|cookie)\b(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;]+)/gi,
    (_match, name, separator) => `${name}${separator}[REDACTED]`);
  text = text.replace(/(https?:\/\/)[^/@\s:]+:[^/@\s]+@/gi, "$1[REDACTED]@");
  return text;
}

export function sanitizeForDisplay(value, key = "", depth = 0) {
  if (isSensitiveField(key)) return "[REDACTED]";
  if (HIDDEN_PATH_FIELDS.has(normalizedKey(key))) return undefined;
  if (depth > 10) return "[DEPTH LIMITED]";
  if (typeof value === "string") {
    const redacted = redactText(value);
    if (redacted.length <= MAX_STRING_CHARS) return redacted;
    return `${redacted.slice(0, MAX_STRING_CHARS)}… [truncated ${redacted.length - MAX_STRING_CHARS} chars]`;
  }
  if (Array.isArray(value)) {
    if (normalizedKey(key) === "headers") return value.slice(0, 100).map((entry) => {
      if (Array.isArray(entry) && entry.length >= 2 && typeof entry[0] === "string") {
        return [redactText(entry[0]), isSensitiveField(entry[0]) ? "[REDACTED]" : sanitizeForDisplay(entry[1], entry[0], depth + 1)];
      }
      if (entry && typeof entry === "object" && typeof (entry.name ?? entry.key) === "string") {
        const name = entry.name ?? entry.key;
        return { name: redactText(name), value: isSensitiveField(name) ? "[REDACTED]" : sanitizeForDisplay(entry.value, name, depth + 1) };
      }
      return sanitizeForDisplay(entry, "", depth + 1);
    });
    return value.slice(0, 100).map((entry) => sanitizeForDisplay(entry, "", depth + 1));
  }
  if (!value || typeof value !== "object") return value;
  const result = {};
  for (const [childKey, childValue] of Object.entries(value).slice(0, 100)) {
    const safeValue = sanitizeForDisplay(childValue, childKey, depth + 1);
    if (safeValue !== undefined) result[childKey] = safeValue;
  }
  if (Object.keys(value).length > 100) result._truncatedFields = Object.keys(value).length - 100;
  return result;
}

function withoutHiddenReasoning(value) {
  if (Array.isArray(value)) return value.map(withoutHiddenReasoning);
  if (!value || typeof value !== "object") return value;
  const result = {};
  for (const [key, child] of Object.entries(value)) {
    const normalized = normalizedKey(key);
    if (normalized.startsWith("reasoning") && normalized !== "reasoningsummary") continue;
    result[key] = withoutHiddenReasoning(child);
  }
  return result;
}

function safeProjection(value) {
  return withoutHiddenReasoning(sanitizeForDisplay(value));
}

export async function readBoundedJsonl(filePath, { maxBytes = MAX_LOG_BYTES, maxRows = MAX_LOG_ROWS,
  maxRowBytes = MAX_ROW_BYTES } = {}) {
  let handle;
  try {
    handle = await open(filePath, READ_ONLY_NONBLOCKING);
    const info = await handle.stat();
    if (!info.isFile()) {
      return { rows: [], truncated: false, bytesRead: 0, sourceBytes: null,
        invalidRows: 0, oversizedRows: 0, status: "unavailable" };
    }
    const bytesRead = Math.min(info.size, maxBytes);
    const offset = Math.max(0, info.size - bytesRead);
    const buffer = Buffer.alloc(bytesRead);
    if (bytesRead) await handle.read(buffer, 0, bytesRead, offset);
    let text = buffer.toString("utf8");
    let truncated = offset > 0;
    if (offset > 0) {
      const firstNewline = text.indexOf("\n");
      if (firstNewline < 0) return { rows: [], truncated: true, bytesRead, sourceBytes: info.size, invalidRows: 0, oversizedRows: 0 };
      text = text.slice(firstNewline + 1);
    }
    const lines = text.split(/\r?\n/);
    if (lines.at(-1) === "") lines.pop();
    const parsed = [];
    let invalidRows = 0;
    let oversizedRows = 0;
    for (const line of lines) {
      if (!line) continue;
      if (Buffer.byteLength(line) > maxRowBytes) { oversizedRows++; truncated = true; continue; }
      try { parsed.push(JSON.parse(line)); }
      catch { invalidRows++; }
    }
    if (parsed.length > maxRows) truncated = true;
    return { rows: parsed.slice(-maxRows), truncated, bytesRead, sourceBytes: info.size, invalidRows, oversizedRows };
  } catch (error) {
    return { rows: [], truncated: false, bytesRead: 0, sourceBytes: null, invalidRows: 0, oversizedRows: 0,
      status: error?.code === "ENOENT" ? "missing" : "unavailable" };
  } finally {
    await handle?.close().catch(() => {});
  }
}

export async function readOptionalJson(filePath, { maxBytes = MAX_JSON_BYTES, openFile = open } = {}) {
  if (!filePath) return { state: "not-configured", value: null };
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError("JSON byte limit must be a nonnegative safe integer");
  let handle;
  try {
    handle = await openFile(filePath, READ_ONLY_NONBLOCKING);
    const info = await handle.stat();
    if (!info.isFile()) return { state: "invalid-or-unavailable", value: null };
    if (info.size > maxBytes) return { state: "too-large", value: null };
    const buffer = Buffer.alloc(maxBytes + 1);
    let bytesRead = 0;
    while (bytesRead < buffer.length) {
      const requestBytes = Math.min(64 * 1024, buffer.length - bytesRead);
      const result = await handle.read(buffer, bytesRead, requestBytes, bytesRead);
      if (!result.bytesRead) break;
      bytesRead += result.bytesRead;
      if (bytesRead > maxBytes) return { state: "too-large", value: null };
    }
    const value = JSON.parse(buffer.subarray(0, bytesRead).toString("utf8"));
    return { state: "available", value };
  } catch (error) {
    if (error?.code === "ENOENT") return { state: "missing", value: null };
    return { state: "invalid-or-unavailable", value: null };
  } finally {
    await handle?.close().catch(() => {});
  }
}

function timestampOf(record) {
  const value = record?.at ?? record?.atUtc ?? record?.timestamp ?? record?.startedAt ?? null;
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
}

function arrivalTimestampOf(record) {
  const value = record?.arrivalAt ?? record?.arrivedAt ?? record?.receivedAt ?? record?.recordedAt ?? null;
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function eventKeyOf(record, stream, arrivalSequence) {
  const explicitId = record?.eventId ?? record?.event_id ?? null;
  const safeRecord = safeProjection(record);
  const identity = explicitId === null ? { record: safeRecord, stream, arrivalSequence } : {
    id: explicitId,
    at: timestampOf(record),
    type: record?.type ?? record?.event ?? "unknown",
  };
  return createHash("sha256").update(stableStringify(identity)).digest("hex");
}

export function deriveStreamState(mode, lastEventAt, nowMs = Date.now(), staleAfterMs = STALE_AFTER_MS) {
  if (mode === "replay") return { mode, label: "Historical replay", freshness: "historical", stale: false, ageMs: null };
  const at = lastEventAt ? Date.parse(lastEventAt) : NaN;
  if (!Number.isFinite(at)) return { mode: "live-tail", label: "Live file tail", freshness: "unknown", stale: null, ageMs: null };
  const ageMs = Math.max(0, nowMs - at);
  const stale = ageMs > staleAfterMs;
  return { mode: "live-tail", label: "Live file tail", freshness: stale ? "stale" : "recent", stale, ageMs };
}

function promptMessages(request, event) {
  const candidates = [request?.providerMessages, request?.messages, event?.messages, event?.message];
  const found = candidates.find(Array.isArray);
  if (found) return { state: "recorded", messages: safeProjection(found) };
  if (event?.message && typeof event.message === "object") {
    return { state: "recorded", messages: safeProjection([event.message]) };
  }
  const providerText = typeof request?.providerMessages === "string"
    && !/^(?:not captured|not recorded|unavailable)$/i.test(request.providerMessages.trim())
    ? request.providerMessages : null;
  const text = typeof event?.prompt === "string" ? event.prompt
    : providerText !== null ? providerText
    : typeof request?.promptText === "string" ? request.promptText
      : typeof request?.prompt === "string" ? request.prompt : null;
  if (text !== null) return { state: "recorded", messages: [{ role: "prompt", content: redactText(text) }] };
  return { state: "not-recorded", messages: [], promptSha256: request?.promptSha256 ?? event?.promptSha256 ?? null,
    promptBytes: request?.promptBytes ?? event?.promptBytes ?? null };
}

function roleFromLabel(label, fallback) {
  if (typeof label !== "string") return fallback;
  if (/planner guidance proposer/i.test(label)) return "policy_proposal";
  if (/\bverifier\b/i.test(label)) return "verifier";
  if (/\bworker\b/i.test(label)) return "worker";
  if (/\bplanner\b/i.test(label)) return "planner";
  return fallback;
}

function summarizeAttempt(attempt, role, treeId, branchId = null, revisionId = null, scope = null) {
  const request = attempt?.request && typeof attempt.request === "object" ? attempt.request : {};
  return {
    role: roleFromLabel(attempt?.label, role), treeId, branchId, revisionId, scope,
    label: sanitizeForDisplay(attempt?.label ?? null),
    attempt: Number.isSafeInteger(attempt?.number) ? attempt.number : null,
    status: sanitizeForDisplay(attempt?.status ?? "unknown"),
    startedAt: timestampOf({ startedAt: attempt?.startedAt }) ?? null,
    finishedAt: timestampOf({ startedAt: attempt?.finishedAt }) ?? null,
    elapsedMs: Number.isFinite(attempt?.elapsedMs) ? attempt.elapsedMs : null,
    provider: sanitizeForDisplay(attempt?.provider ?? request?.resolvedModel?.provider ?? null),
    model: sanitizeForDisplay(attempt?.model ?? request?.resolvedModel?.model ?? null),
    api: sanitizeForDisplay(attempt?.api ?? request?.resolvedModel?.api ?? null),
    promptSubmitted: typeof request.promptSubmitted === "boolean" ? request.promptSubmitted : null,
    prompt: promptMessages(request, attempt),
    usage: sanitizeForDisplay(attempt?.usage ?? null),
    toolCallsKnown: Number.isSafeInteger(attempt?.toolCalls) ? attempt.toolCalls : null,
    toolTelemetryComplete: typeof attempt?.toolTelemetryComplete === "boolean" ? attempt.toolTelemetryComplete : null,
    toolExecutions: safeProjection(Array.isArray(attempt?.toolExecutions) ? attempt.toolExecutions : []),
    error: safeProjection(attempt?.error ?? null),
    errorDetails: safeProjection(attempt?.errorDetails ?? null),
  };
}

function collectAttempts(run) {
  const attempts = [];
  for (const tree of Array.isArray(run?.trees) ? run.trees : []) {
    for (const attempt of Array.isArray(tree.plannerAttempts) ? tree.plannerAttempts : []) attempts.push(summarizeAttempt(attempt, "planner", tree.id));
    for (const attempt of Array.isArray(tree.plannerRepairAttempts) ? tree.plannerRepairAttempts : []) attempts.push(summarizeAttempt(attempt, "planner", tree.id));
    for (const branch of Array.isArray(tree.branches) ? tree.branches : []) {
      for (const revision of Array.isArray(branch.revisions) ? branch.revisions : []) {
        for (const attempt of Array.isArray(revision.workerAttempts) ? revision.workerAttempts : []) attempts.push(summarizeAttempt(attempt, "worker", tree.id, branch.id, revision.id));
        for (const attempt of Array.isArray(revision.verifierAttempts) ? revision.verifierAttempts : []) attempts.push(summarizeAttempt(attempt, "verifier", tree.id, branch.id, revision.id));
      }
    }
  }
  for (const proposal of Array.isArray(run?.policyProposals) ? run.policyProposals : []) {
    for (const attempt of Array.isArray(proposal.attempts) ? proposal.attempts : []) {
      attempts.push(summarizeAttempt(attempt, "policy_proposal", proposal.treeId ?? null, null, null, proposal.id ?? null));
    }
  }
  for (const evaluation of Array.isArray(run?.policyEvaluations) ? run.policyEvaluations : []) {
    for (const pair of Array.isArray(evaluation.pairs) ? evaluation.pairs : []) {
      for (const [armRole, arm] of Object.entries(pair.arms ?? {})) {
        for (const attempt of Array.isArray(arm?.attempts) ? arm.attempts : []) {
          const scope = [evaluation.id, pair.taskId, armRole].filter(Boolean).join(" / ");
          attempts.push(summarizeAttempt(attempt, "policy_evaluation", evaluation.fromTreeId ?? null, null, null, scope));
        }
      }
    }
  }
  return attempts;
}

function projectEvent(record, stream, arrivalSequence, eventKey) {
  const eventType = record?.type ?? record?.event ?? "unknown";
  const request = record?.request && typeof record.request === "object" ? record.request : null;
  const role = record?.role ?? null;
  const allowed = ["at", "atUtc", "timestamp", "type", "event", "label", "role", "armId", "treeId", "branchId",
    "revisionId", "revisionUid", "number", "attempt", "status", "outcome", "state", "error", "errorType", "errorCode",
    "errorDetails", "reason", "signal", "processExitCode", "toolName", "toolCallId", "parentToolCallId", "isError",
    "toolCalls", "toolExecutions", "toolTelemetryComplete", "usage", "candidateDecisions", "checkerChildren",
    "actualHttpDispatches", "chargedAttempts", "remainingBudget", "remainingAttemptBudget", "remainingBudgetBefore",
    "reservedAttempts", "wallDeadlineRemainingMs", "transportInflight", "activeReservations", "requestState", "promptSubmitted",
    "promptSha256", "promptBytes", "provider", "model", "api", "httpAttemptId", "retryOfHttpAttemptId", "queueWaitMs",
    "elapsedMs", "startedAt", "finishedAt", "arrivalAt", "arrivedAt", "receivedAt", "recordedAt",
    "message", "messages", "prompt", "reasoningSummary", "reasoning_summary",
    "toolInput", "input", "arguments", "result", "output",
    "details", "transportEvidence", "usageStatus", "eventCount"];
  const details = {};
  for (const key of allowed) if (Object.hasOwn(record ?? {}, key)) details[key] = record[key];
  if (request) {
    details.request = {
      scope: request.scope ?? null,
      promptSha256: request.promptSha256 ?? null,
      promptBytes: request.promptBytes ?? null,
      promptSubmitted: request.promptSubmitted ?? null,
      configuredProvider: request.configuredProvider ?? null,
      configuredModel: request.configuredModel ?? null,
      configuredThinking: request.configuredThinking ?? null,
      providerMessages: request.providerMessages ?? request.messages ?? null,
      resolvedModel: request.resolvedModel ?? null,
    };
  }
  const messages = promptMessages(request, record);
  const hasMessage = messages.state === "recorded";
  const hasPromptEvidence = Boolean(request || record?.promptSha256 || record?.promptBytes != null || record?.promptSubmitted != null
    || typeof record?.prompt === "string"
    || String(eventType).includes("message") || String(eventType).includes("prompt"));
  const savedMessages = [...(Array.isArray(record?.messages) ? record.messages : []),
    ...(Array.isArray(request?.providerMessages) ? request.providerMessages : []),
    ...(Array.isArray(request?.messages) ? request.messages : [])];
  const summaryCandidates = [record?.reasoning_summary, record?.reasoningSummary,
    record?.message?.reasoning_summary, record?.message?.reasoningSummary,
    ...savedMessages.flatMap(message => [message?.reasoning_summary, message?.reasoningSummary])];
  const providerSummary = summaryCandidates.find(item => typeof item === "string" || Array.isArray(item)) ?? null;
  return {
    stream,
    at: timestampOf(record),
    arrivalAt: arrivalTimestampOf(record),
    arrivalSequence,
    eventKey,
    type: sanitizeForDisplay(eventType),
    label: sanitizeForDisplay(record?.label ?? record?.armId ?? null),
    role: sanitizeForDisplay(roleFromLabel(record?.label ?? record?.armId, role)),
    agent: sanitizeForDisplay(record?.agent ?? null),
    treeId: sanitizeForDisplay(record?.treeId ?? null),
    branchId: sanitizeForDisplay(record?.branchId ?? null),
    revisionId: sanitizeForDisplay(record?.revisionId ?? null),
    status: sanitizeForDisplay(record?.status ?? record?.outcome ?? null),
    error: safeProjection(record?.error ?? record?.errorType ?? record?.errorCode ?? null),
    toolName: sanitizeForDisplay(record?.toolName ?? null),
    isError: typeof record?.isError === "boolean" ? record.isError : null,
    messages: hasMessage ? messages.messages : [],
    messageState: hasMessage ? "recorded" : hasPromptEvidence ? "not-recorded" : "none",
    promptSha256: messages.promptSha256 ?? request?.promptSha256 ?? record?.promptSha256 ?? null,
    promptBytes: messages.promptBytes ?? request?.promptBytes ?? record?.promptBytes ?? null,
    providerSummary: providerSummary === null ? null : safeProjection(providerSummary),
    details: safeProjection(details),
  };
}

function latestTimestamp(records) {
  const stamps = records.map(timestampOf).filter(Boolean).map(value => ({ value, ms: Date.parse(value) }));
  stamps.sort((a, b) => b.ms - a.ms);
  return stamps[0]?.value ?? null;
}

function projectBranches(run) {
  return (Array.isArray(run?.trees) ? run.trees : []).map(tree => ({
    treeId: sanitizeForDisplay(tree.id ?? null),
    status: sanitizeForDisplay(tree.status ?? "unknown"),
    startedAt: timestampOf({ startedAt: tree.startedAt }),
    finishedAt: timestampOf({ startedAt: tree.finishedAt }),
    plannerAttempts: Array.isArray(tree.plannerAttempts) ? tree.plannerAttempts.length : null,
    branches: (Array.isArray(tree.branches) ? tree.branches : []).map(branch => ({
      branchId: sanitizeForDisplay(branch.id ?? null),
      status: sanitizeForDisplay(branch.status ?? "unknown"),
      revisionCount: Array.isArray(branch.revisions) ? branch.revisions.length : null,
      revisions: (Array.isArray(branch.revisions) ? branch.revisions : []).map(revision => ({
        revisionId: sanitizeForDisplay(revision.id ?? null),
        revisionUid: sanitizeForDisplay(revision.uid ?? null),
        parentRevisionId: sanitizeForDisplay(revision.parentRevisionId ?? null),
        parentRevisionUid: sanitizeForDisplay(revision.parentRevisionUid ?? null),
        parentArtifactSha256: sanitizeForDisplay(revision.parentArtifactSha256 ?? null),
        status: sanitizeForDisplay(revision.status ?? "unknown"),
        workerStatus: sanitizeForDisplay(revision.workerStatus ?? "unknown"),
        verifierStatus: sanitizeForDisplay(revision.verifierStatus ?? "unknown"),
        acceptanceStatus: sanitizeForDisplay(revision.acceptanceStatus ?? "unknown"),
        artifactSha256: sanitizeForDisplay(revision.artifactSha256 ?? null),
        workerSummary: safeProjection(revision.workerSummary ?? null),
        verifierSummary: safeProjection(revision.verifier ?? null),
        checkStatus: sanitizeForDisplay(revision.checks?.status ?? revision.checks?.outcome ?? null),
      })),
    })),
  }));
}

export function buildSnapshot({ run, events = [], journal = [], manifest = null, accounting = null,
  mode = "replay", sourceLabel = null, nowMs = Date.now(), sourceStates = {} }) {
  const seenEventKeys = new Set();
  const combined = [];
  for (const [stream, rows] of [["run-events", events], ["attempt-journal", journal]]) {
    rows.forEach((row, index) => {
      const eventKey = eventKeyOf(row, stream, index + 1);
      if (seenEventKeys.has(eventKey)) return;
      seenEventKeys.add(eventKey);
      combined.push({ row, stream, arrivalSequence: index + 1, eventKey });
    });
  }
  const lastEventAt = latestTimestamp(combined.map(item => item.row));
  const attempts = collectAttempts(run);
  const totalBudget = manifest?.limits?.totalPhysicalAttempts
    ?? manifest?.budgetAllocation?.totalPhysicalAttempts
    ?? accounting?.baseline?.maxPhysicalAttempts + accounting?.piSwarm?.maxPhysicalAttempts
    ?? null;
  const lastBudgetRecord = [...journal].reverse().find(row => Number.isSafeInteger(row.remainingAttemptBudget)
    || Number.isSafeInteger(row.remainingBudget) || Number.isSafeInteger(row.chargedAttempts)) ?? null;
  const chargedAttempts = Number.isSafeInteger(lastBudgetRecord?.chargedAttempts) ? lastBudgetRecord.chargedAttempts
    : Number.isSafeInteger(accounting?.baseline?.chargedAttempts) && Number.isSafeInteger(accounting?.piSwarm?.chargedAttempts)
      ? accounting.baseline.chargedAttempts + accounting.piSwarm.chargedAttempts : null;
  const remaining = Number.isSafeInteger(lastBudgetRecord?.remainingAttemptBudget) ? lastBudgetRecord.remainingAttemptBudget
    : Number.isSafeInteger(lastBudgetRecord?.remainingBudget) ? lastBudgetRecord.remainingBudget
      : Number.isSafeInteger(accounting?.remainingAttemptBudget) ? accounting.remainingAttemptBudget : null;
  const dispatches = Number.isSafeInteger(lastBudgetRecord?.actualHttpDispatches) ? lastBudgetRecord.actualHttpDispatches
    : Number.isSafeInteger(accounting?.baseline?.actualHttpDispatches) && Number.isSafeInteger(accounting?.piSwarm?.actualHttpDispatches)
      ? accounting.baseline.actualHttpDispatches + accounting.piSwarm.actualHttpDispatches : null;
  const checker = [...journal].reverse().find(row => row.event === "offline_checker_completed") ?? null;
  const arms = ["baseline", "piSwarm"].map(key => {
    const source = accounting?.[key] ?? null;
    const armId = key === "piSwarm" ? "pi_swarm" : "baseline";
    const returned = [...journal].reverse().find(row => row.event === "submission_returned" && row.armId === armId) ?? null;
    return { armId, status: sanitizeForDisplay(source?.status ?? returned?.status ?? "unknown"),
      requestState: sanitizeForDisplay(source?.requestState ?? returned?.requestState ?? null),
      processExitCode: Number.isInteger(source?.processExitCode) ? source.processExitCode
        : Number.isInteger(returned?.processExitCode) ? returned.processExitCode : null,
      actualHttpDispatches: Number.isSafeInteger(source?.actualHttpDispatches) ? source.actualHttpDispatches
        : Number.isSafeInteger(returned?.actualHttpDispatches) ? returned.actualHttpDispatches : null,
      chargedAttempts: Number.isSafeInteger(source?.chargedAttempts) ? source.chargedAttempts
        : Number.isSafeInteger(returned?.chargedAttempts) ? returned.chargedAttempts : null,
      usageStatus: sanitizeForDisplay(source?.usageStatus ?? returned?.usageStatus ?? null),
      error: sanitizeForDisplay(source?.error ?? returned?.error ?? null) };
  });
  const eventsOut = combined.map(({ row, stream, arrivalSequence, eventKey }) =>
    projectEvent(row, stream, arrivalSequence, eventKey))
    .sort((a, b) => {
      const aTime = Date.parse(a.at ?? "");
      const bTime = Date.parse(b.at ?? "");
      const aHasTime = Number.isFinite(aTime);
      const bHasTime = Number.isFinite(bTime);
      if (aHasTime && bHasTime && aTime !== bTime) return aTime - bTime;
      if (aHasTime !== bHasTime) return aHasTime ? -1 : 1;
      if (a.stream !== b.stream) return a.stream === "run-events" ? -1 : 1;
      return a.arrivalSequence - b.arrivalSequence;
    });
  const roles = [...new Set([
    ...attempts.map(attempt => attempt.role),
    ...eventsOut.map(event => event.role).filter(Boolean),
  ])];
  const execution = run?.runExecution && typeof run.runExecution === "object" ? run.runExecution : {};
  const cancellationKeys = ["cancellationReason", "receivedSignal", "cancellationRequestedAt", "cancellationRequestedAtMonotonicMs"];
  const cancellationEvent = events.find(event => ["run_cancelled", "cancellation_requested", "run_interrupted", "run_deadline_exceeded"].includes(event.type)) ?? null;
  const cancellationRecorded = cancellationKeys.some(key => Object.hasOwn(execution, key)) || cancellationEvent !== null;
  const cancellationReason = execution.cancellationReason ?? cancellationEvent?.reason ?? null;
  const cancellationSignal = execution.receivedSignal ?? cancellationEvent?.signal ?? null;
  const cancellationRequestedAt = execution.cancellationRequestedAt ?? execution.cancellationRequestedAtMonotonicMs
    ?? cancellationEvent?.at ?? null;
  const streamState = deriveStreamState(mode, lastEventAt, nowMs);
  const resolvedSourceLabel = typeof sourceLabel === "string" && sourceLabel.trim()
    ? sanitizeForDisplay(sourceLabel.trim()) : streamState.label;
  return {
    loadedAt: new Date(nowMs).toISOString(),
    stream: { ...streamState, label: resolvedSourceLabel, sourceLabel: resolvedSourceLabel, lastEventAt,
      staleAfterMs: mode === "live-tail" ? STALE_AFTER_MS : null },
    sources: sanitizeForDisplay(sourceStates),
    run: run ? {
      id: sanitizeForDisplay(run.runId ?? null),
      status: sanitizeForDisplay(run.status ?? "unknown"),
      startedAt: timestampOf({ startedAt: run.startedAt }),
      finishedAt: timestampOf({ startedAt: run.finishedAt }),
      provider: sanitizeForDisplay(run.provider ?? manifest?.model?.provider ?? null),
      model: sanitizeForDisplay(run.model ?? manifest?.model?.id ?? null),
      error: sanitizeForDisplay(run.error ?? null),
      trees: projectBranches(run),
      roles,
      cancellation: {
        runStatus: sanitizeForDisplay(execution.status ?? null),
        reason: sanitizeForDisplay(cancellationReason),
        signal: sanitizeForDisplay(cancellationSignal),
        requestedAt: sanitizeForDisplay(cancellationRequestedAt),
        observed: cancellationRecorded ? cancellationReason != null || cancellationSignal != null || cancellationRequestedAt != null : null,
      },
      usage: sanitizeForDisplay(run.usage ?? null),
      champion: sanitizeForDisplay(run.champion ? { status: run.champion.status ?? "unknown",
        treeId: run.champion.treeId ?? null, branchId: run.champion.branchId ?? null,
        revisionId: run.champion.revisionId ?? null, artifactSha256: run.champion.artifactSha256 ?? null } : null),
      verifiedCandidateCount: Array.isArray(run.verifiedCandidates) ? run.verifiedCandidates.length : null,
    } : null,
    arms,
    budget: { total: Number.isSafeInteger(totalBudget) ? totalBudget : null,
      charged: Number.isSafeInteger(chargedAttempts) ? chargedAttempts : null,
      remaining: Number.isSafeInteger(remaining) ? remaining : null,
      dispatched: Number.isSafeInteger(dispatches) ? dispatches : null },
    checker: checker ? {
      status: sanitizeForDisplay(checker.status ?? checker.outcome ?? "completed"),
      reason: sanitizeForDisplay(checker.reason ?? null),
      candidates: sanitizeForDisplay(checker.candidateDecisions ?? null),
      children: sanitizeForDisplay(checker.checkerChildren ?? null),
      dockerNetwork: sanitizeForDisplay(checker.dockerNetwork ?? null),
    } : null,
    attempts,
    events: eventsOut.slice(-MAX_LOG_ROWS),
    log: {
      eventCount: events.length,
      journalCount: journal.length,
      combinedCount: eventsOut.length,
    },
  };
}

export async function loadSnapshot({ runDirectory, journalFile, manifestFile, accountingFile, mode = "replay", sourceLabel = null, nowMs = Date.now() }) {
  const [runState, eventLog, journalLog, manifestState, accountingState] = await Promise.all([
    readOptionalJson(path.join(runDirectory, "run.json")),
    readBoundedJsonl(path.join(runDirectory, "events.jsonl")),
    journalFile ? readBoundedJsonl(journalFile) : Promise.resolve({ rows: [], status: "not-configured", truncated: false, invalidRows: 0 }),
    readOptionalJson(manifestFile),
    readOptionalJson(accountingFile),
  ]);
  return buildSnapshot({ run: runState.value, events: eventLog.rows, journal: journalLog.rows,
    manifest: manifestState.value, accounting: accountingState.value, mode, sourceLabel, nowMs,
    sourceStates: { run: runState.state, events: eventLog.status ?? "available",
      eventsTruncated: eventLog.truncated, eventsInvalidRows: eventLog.invalidRows,
      journal: journalLog.status ?? (journalFile ? "available" : "not-configured"),
      journalTruncated: journalLog.truncated, journalInvalidRows: journalLog.invalidRows,
      manifest: manifestState.state, accounting: accountingState.state } });
}

function resolveSessionsRoot({ sessionsRoot, runDirectory }) {
  if (sessionsRoot) return path.resolve(sessionsRoot);
  let directory = path.resolve(runDirectory ?? HERE);
  while (true) {
    if (path.basename(directory) === "reports") return directory;
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return path.resolve(HERE, "../reports");
}

function sessionKeyFor(runId, directory, sessionsRoot) {
  const identity = runId ? `run:${runId}`
    : `path:${path.relative(sessionsRoot, directory).split(path.sep).join("/")}`;
  return `session-${createHash("sha256").update(identity).digest("hex").slice(0, 24)}`;
}

async function hasSavedEvents(directory) {
  try { return (await lstat(path.join(directory, "events.jsonl"))).isFile(); }
  catch { return false; }
}

async function discoverSessions(config = {}) {
  const sessionsRoot = resolveSessionsRoot(config);
  const runDirectory = config.runDirectory ? path.resolve(config.runDirectory) : null;
  const candidates = new Set();
  const activePaths = new Set(runDirectory ? [runDirectory] : []);
  let scanState = "available";
  let scanTruncated = false;
  let scanError = false;
  let scannedDirectories = 0;

  if (runDirectory) candidates.add(runDirectory);
  const visit = async (directory, depth) => {
    if (depth > MAX_SESSION_DEPTH || scannedDirectories >= MAX_SESSION_SCAN_DIRECTORIES) {
      scanTruncated = true;
      return;
    }
    scannedDirectories++;
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); }
    catch (error) {
      if (error?.code !== "ENOENT") scanError = true;
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    if (entries.some(entry => entry.name === "run.json" && entry.isFile())) candidates.add(directory);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (candidates.size >= MAX_SESSION_RECORDS) {
        scanTruncated = true;
        return;
      }
      await visit(path.join(directory, entry.name), depth + 1);
      if (scannedDirectories >= MAX_SESSION_SCAN_DIRECTORIES) {
        scanTruncated = true;
        return;
      }
    }
  };

  try {
    const rootInfo = await lstat(sessionsRoot);
    if (!rootInfo.isDirectory()) scanState = "unavailable";
    else await visit(sessionsRoot, 0);
  } catch (error) {
    scanState = error?.code === "ENOENT" ? "missing" : "unavailable";
  }

  const directories = [...candidates].sort((a, b) => a.localeCompare(b));
  const byKey = new Map();
  let unreadableRecords = 0;
  for (const directory of directories) {
    const runState = await readOptionalJson(path.join(directory, "run.json"));
    const run = runState.value;
    if (runState.state !== "available" || !run || typeof run !== "object" || Array.isArray(run)) {
      unreadableRecords++;
      continue;
    }
    const rawRunId = typeof run.runId === "string" && run.runId.trim() ? run.runId.trim()
      : typeof run.id === "string" && run.id.trim() ? run.id.trim() : null;
    const sessionKey = sessionKeyFor(rawRunId, directory, sessionsRoot);
    const active = activePaths.has(directory);
    const summary = {
      sessionKey,
      runId: sanitizeForDisplay(rawRunId),
      status: sanitizeForDisplay(run.status ?? "unknown"),
      startedAt: timestampOf({ startedAt: run.startedAt }),
      finishedAt: timestampOf({ startedAt: run.finishedAt }),
      provider: sanitizeForDisplay(run.provider ?? null),
      model: sanitizeForDisplay(run.model ?? null),
      verifiedCandidateCount: Array.isArray(run.verifiedCandidates) ? run.verifiedCandidates.length : null,
      eventsAvailable: await hasSavedEvents(directory),
    };
    const candidate = { ...summary, directory, active, orderPath: path.relative(sessionsRoot, directory) };
    const previous = byKey.get(sessionKey);
    if (!previous || (active && !previous.active)
      || (active === previous.active && candidate.orderPath.localeCompare(previous.orderPath) < 0)) {
      byKey.set(sessionKey, candidate);
    }
  }

  const sessions = [...byKey.values()].sort((a, b) => {
    const aTime = Date.parse(a.startedAt ?? "");
    const bTime = Date.parse(b.startedAt ?? "");
    const aHasTime = Number.isFinite(aTime);
    const bHasTime = Number.isFinite(bTime);
    if (aHasTime && bHasTime && aTime !== bTime) return bTime - aTime;
    if (aHasTime !== bHasTime) return aHasTime ? -1 : 1;
    return a.sessionKey.localeCompare(b.sessionKey);
  });
  const activeSessionKey = sessions.find(session => session.active)?.sessionKey ?? null;
  const state = scanState === "unavailable" || scanState === "missing"
    ? (sessions.length ? "partial" : scanState)
    : scanError || scanTruncated || unreadableRecords ? "partial"
      : sessions.length ? "available" : "empty";
  return { state, truncated: scanTruncated, activeSessionKey, entries: sessions };
}

function publicSessionIndex(index) {
  return {
    state: index.state,
    truncated: index.truncated,
    activeSessionKey: index.activeSessionKey,
    sessions: index.entries.map(({ directory, active, orderPath, ...session }) => session),
  };
}

export async function loadSessions(config = {}) {
  return publicSessionIndex(await discoverSessions(config));
}

function configForSession(config, session) {
  return {
    ...config,
    runDirectory: session.directory,
    journalFile: session.active ? config.journalFile : null,
    manifestFile: session.active ? config.manifestFile : null,
    accountingFile: session.active ? config.accountingFile : null,
    sourceLabel: session.active ? config.sourceLabel : null,
  };
}

function sendJson(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
  response.end(payload);
}

async function sendStatic(response, filename, contentType) {
  try {
    const body = await readFile(path.join(PUBLIC, filename));
    response.writeHead(200, { "content-type": contentType, "content-length": body.length,
      "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
    response.end(body);
  } catch {
    sendJson(response, 500, { error: "The local dashboard asset is unavailable." });
  }
}

export function createLocalMonitorServer(config) {
  let sessionIndex = null;
  const server = createServer(async (request, response) => {
    const address = server.address();
    const port = address && typeof address === "object" ? address.port : null;
    const hostHeader = request.headers.host;
    let parsedHost = null;
    try { parsedHost = typeof hostHeader === "string" ? new URL(`http://${hostHeader}`) : null; }
    catch { parsedHost = null; }
    const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);
    const hostPort = parsedHost?.port ? Number(parsedHost.port) : (parsedHost ? 80 : null);
    const hostIsLoopback = !!parsedHost && !parsedHost.username && !parsedHost.password
      && parsedHost.pathname === "/" && !parsedHost.search && !parsedHost.hash
      && loopbackHosts.has(parsedHost.hostname.toLowerCase()) && hostPort === port;
    if (!new Set(["127.0.0.1", "::ffff:127.0.0.1"]).has(request.socket.remoteAddress) || !hostIsLoopback) {
      sendJson(response, 403, { error: "Loopback access only." });
      return;
    }
    const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Read-only endpoint." });
      return;
    }
    if (pathname === "/" || pathname === "/index.html") return sendStatic(response, "local-monitor.html", "text/html; charset=utf-8");
    if (pathname === "/local-monitor.css") return sendStatic(response, "local-monitor.css", "text/css; charset=utf-8");
    if (pathname === "/local-monitor.js") return sendStatic(response, "local-monitor.js", "text/javascript; charset=utf-8");
    if (pathname === "/local-monitor-timeline.mjs") return sendStatic(response, "local-monitor-timeline.mjs", "text/javascript; charset=utf-8");
    if (pathname === "/api/sessions") {
      try {
        sessionIndex = await discoverSessions(config);
        return sendJson(response, 200, publicSessionIndex(sessionIndex));
      } catch {
        sessionIndex = null;
        return sendJson(response, 500, { error: "Could not read the local session index." });
      }
    }
    if (pathname === "/api/snapshot") {
      try {
        const sessionKey = new URL(request.url ?? "/", "http://127.0.0.1").searchParams.get("sessionKey");
        if (sessionKey === null) return sendJson(response, 200, await loadSnapshot(config));
        sessionIndex ??= await discoverSessions(config);
        const session = sessionIndex.entries.find(entry => entry.sessionKey === sessionKey);
        if (!session) return sendJson(response, 404, { error: "Saved session not found." });
        return sendJson(response, 200, await loadSnapshot(configForSession(config, session)));
      }
      catch { return sendJson(response, 500, { error: "Could not read the configured local run records." }); }
    }
    return sendJson(response, 404, { error: "Not found." });
  });
  return server;
}

export function parseArgs(argv) {
  const options = { mode: "replay", port: 4173, runDirectory: null, sessionsRoot: null,
    journalFile: null, manifestFile: null, accountingFile: null, sourceLabel: null };
  const flags = new Map([["--mode", "mode"], ["--port", "port"], ["--run", "runDirectory"],
    ["--sessions-root", "sessionsRoot"], ["--journal", "journalFile"], ["--manifest", "manifestFile"],
    ["--accounting", "accountingFile"], ["--source-label", "sourceLabel"]]);
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    const key = flags.get(flag);
    if (!key || !argv[index + 1] || argv[index + 1].startsWith("--")) throw new Error("Invalid local monitor arguments.");
    options[key] = argv[++index];
  }
  if (!options.runDirectory || !["replay", "live-tail"].includes(options.mode)) throw new Error("Invalid local monitor arguments.");
  options.port = Number(options.port);
  if (!Number.isSafeInteger(options.port) || options.port < 1 || options.port > 65535) throw new Error("Invalid local monitor arguments.");
  for (const key of ["runDirectory", "sessionsRoot", "journalFile", "manifestFile", "accountingFile"]) {
    if (options[key]) options[key] = path.resolve(options[key]);
  }
  return options;
}

async function main() {
  let config;
  try { config = parseArgs(process.argv.slice(2)); }
  catch { console.error("Usage: node scripts/local-monitor-server.mjs --run <run-dir> [--sessions-root <reports-dir>] [--journal <file>] [--manifest <file>] [--accounting <file>] [--source-label <label>] [--mode replay|live-tail] [--port 4173]"); process.exitCode = 2; return; }
  const server = createLocalMonitorServer(config);
  server.listen(config.port, "127.0.0.1", () => {
    console.log(`Pi Swarm local monitor listening at http://127.0.0.1:${config.port}/ (${config.mode})`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();

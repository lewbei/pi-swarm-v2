import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..");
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
const STALE_RUNNING_SESSION_MS = 15 * 60 * 1000;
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

export function sanitizeForDisplay(value, key = "", depth = 0, limits = {}) {
  const stringChars = limits.stringChars ?? MAX_STRING_CHARS;
  const entries = limits.entries ?? 100;
  const maxDepth = limits.depth ?? 10;
  if (isSensitiveField(key)) return "[REDACTED]";
  if (HIDDEN_PATH_FIELDS.has(normalizedKey(key))) return undefined;
  if (depth > maxDepth) return "[DEPTH LIMITED]";
  if (typeof value === "string") {
    const redacted = redactText(value);
    if (redacted.length <= stringChars) return redacted;
    return `${redacted.slice(0, stringChars)}… [truncated ${redacted.length - stringChars} chars]`;
  }
  if (Array.isArray(value)) {
    if (normalizedKey(key) === "headers") return value.slice(0, entries).map((entry) => {
      if (Array.isArray(entry) && entry.length >= 2 && typeof entry[0] === "string") {
        return [redactText(entry[0]), isSensitiveField(entry[0]) ? "[REDACTED]" : sanitizeForDisplay(entry[1], entry[0], depth + 1, limits)];
      }
      if (entry && typeof entry === "object" && typeof (entry.name ?? entry.key) === "string") {
        const name = entry.name ?? entry.key;
        return { name: redactText(name), value: isSensitiveField(name) ? "[REDACTED]" : sanitizeForDisplay(entry.value, name, depth + 1, limits) };
      }
      return sanitizeForDisplay(entry, "", depth + 1, limits);
    });
    return value.slice(0, entries).map((entry) => sanitizeForDisplay(entry, "", depth + 1, limits));
  }
  if (!value || typeof value !== "object") return value;
  const result = {};
  for (const [childKey, childValue] of Object.entries(value).slice(0, entries)) {
    const safeValue = sanitizeForDisplay(childValue, childKey, depth + 1, limits);
    if (safeValue !== undefined) result[childKey] = safeValue;
  }
  if (Object.keys(value).length > entries) result._truncatedFields = Object.keys(value).length - entries;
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

function safeProjection(value, limits = {}) {
  return withoutHiddenReasoning(sanitizeForDisplay(value, "", 0, limits));
}

function fileIdentity(info) {
  return createHash("sha256").update(`${info.dev}:${info.ino}:${info.birthtimeMs}`).digest("hex");
}

function logSourceState(info) {
  return { sourceId: fileIdentity(info), sourceBytes: info.size, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs };
}

export async function readBoundedJsonl(filePath, { maxBytes = MAX_LOG_BYTES, maxRows = MAX_LOG_ROWS,
  maxRowBytes = MAX_ROW_BYTES, direction = "tail", startOffset = 0, skipPartial = false } = {}) {
  let handle;
  try {
    handle = await open(filePath, READ_ONLY_NONBLOCKING);
    const info = await handle.stat();
    if (!info.isFile()) return { rows: [], references: [], truncated: false, bytesRead: 0, sourceBytes: null,
      invalidRows: 0, oversizedRows: 0, nextOffset: null, status: "unavailable" };
    const sourceState = logSourceState(info);
    const forward = direction === "forward";
    const offset = forward ? startOffset : Math.max(0, info.size - maxBytes);
    const count = Math.min(maxBytes, Math.max(0, info.size - offset));
    const buffer = Buffer.alloc(count);
    let bytesRead = 0;
    while (bytesRead < count) {
      const result = await handle.read(buffer, bytesRead, count - bytesRead, offset + bytesRead);
      if (!result.bytesRead) break;
      bytesRead += result.bytesRead;
    }
    const data = buffer.subarray(0, bytesRead);
    const rows = [], references = [];
    let position = 0, invalidRows = 0, oversizedRows = 0;
    let truncated = !forward && offset > 0, skipPartialNext = false;
    if ((!forward && offset > 0) || (forward && skipPartial)) {
      const newline = data.indexOf(10);
      position = newline < 0 ? bytesRead : newline + 1;
      skipPartialNext = newline < 0 && offset + bytesRead < info.size;
    }
    while (position < bytesRead && (!forward || rows.length < maxRows)) {
      const newline = data.indexOf(10, position);
      if (newline < 0 && offset + bytesRead < info.size) {
        if (bytesRead - position > maxRowBytes) { oversizedRows++; position = bytesRead; skipPartialNext = true; }
        break;
      }
      const end = newline < 0 ? bytesRead : newline;
      const next = newline < 0 ? bytesRead : newline + 1;
      const line = data.subarray(position, end);
      if (line.length > maxRowBytes) { oversizedRows++; truncated = true; }
      else if (line.length) {
        try {
          rows.push(JSON.parse(line.toString("utf8")));
          references.push({ sourceId: fileIdentity(info), byteOffset: offset + position, nextOffset: offset + next,
            rowSha256: createHash("sha256").update(line).digest("hex") });
        } catch { invalidRows++; }
      }
      position = next;
    }
    if (rows.length > maxRows) truncated = true;
    const nextOffset = forward && offset + position < info.size ? offset + position : null;
    if (stableStringify(logSourceState(await handle.stat())) !== stableStringify(sourceState)) {
      return { rows: [], references: [], truncated: true, bytesRead, sourceBytes: info.size, invalidRows: 0,
        oversizedRows: 0, nextOffset: null, status: "changed", sourceState };
    }
    return { sourceState, rows: forward ? rows : rows.slice(-maxRows), references: forward ? references : references.slice(-maxRows),
      truncated, bytesRead, sourceBytes: info.size, invalidRows, oversizedRows, nextOffset, skipPartialNext };
  } catch (error) {
    return { rows: [], references: [], truncated: false, bytesRead: 0, sourceBytes: null, invalidRows: 0, oversizedRows: 0,
      nextOffset: null, status: error?.code === "ENOENT" ? "missing" : "unavailable" };
  } finally { await handle?.close().catch(() => {}); }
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

function eventKeyOf(record, stream, arrivalSequence, reference = null) {
  const explicitId = record?.eventId ?? record?.event_id ?? null;
  const safeRecord = safeProjection(record);
  const identity = explicitId === null ? { record: safeRecord, stream, occurrence: reference ? { sourceId: reference.sourceId, byteOffset: reference.byteOffset, rowSha256: reference.rowSha256 } : arrivalSequence } : {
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
  if (text !== null) return { state: "recorded", messages: [{ role: "prompt", content: safeProjection(text) }] };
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
    contextKey: conversationContext({ ...attempt, role, treeId, branchId, revisionId, scope }).contextKey,
    label: sanitizeForDisplay(attempt?.label ?? null),
    agent: sanitizeForDisplay(attempt?.agent ?? null),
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

function collectAttempts(run, project = summarizeAttempt) {
  const attempts = [];
  for (const tree of Array.isArray(run?.trees) ? run.trees : []) {
    for (const attempt of Array.isArray(tree.plannerAttempts) ? tree.plannerAttempts : []) attempts.push(project(attempt, "planner", tree.id));
    for (const attempt of Array.isArray(tree.plannerRepairAttempts) ? tree.plannerRepairAttempts : []) attempts.push(project(attempt, "planner", tree.id));
    for (const branch of Array.isArray(tree.branches) ? tree.branches : []) {
      for (const revision of Array.isArray(branch.revisions) ? branch.revisions : []) {
        for (const attempt of Array.isArray(revision.workerAttempts) ? revision.workerAttempts : []) attempts.push(project(attempt, "worker", tree.id, branch.id, revision.id));
        for (const attempt of Array.isArray(revision.verifierAttempts) ? revision.verifierAttempts : []) attempts.push(project(attempt, "verifier", tree.id, branch.id, revision.id));
      }
    }
  }
  for (const proposal of Array.isArray(run?.policyProposals) ? run.policyProposals : []) {
    for (const attempt of Array.isArray(proposal.attempts) ? proposal.attempts : []) {
      attempts.push(project(attempt, "policy_proposal", proposal.treeId ?? null, null, null, proposal.id ?? null));
    }
  }
  for (const evaluation of Array.isArray(run?.policyEvaluations) ? run.policyEvaluations : []) {
    for (const pair of Array.isArray(evaluation.pairs) ? evaluation.pairs : []) {
      for (const [armRole, arm] of Object.entries(pair.arms ?? {})) {
        for (const attempt of Array.isArray(arm?.attempts) ? arm.attempts : []) {
          const scope = [evaluation.id, pair.taskId, armRole].filter(Boolean).join(" / ");
          attempts.push(project(attempt, "policy_evaluation", evaluation.fromTreeId ?? null, null, null, scope));
        }
      }
    }
  }
  return attempts;
}

function conversationContext(record) {
  const label = typeof record?.label === "string" ? record.label : "";
  const labelIds = /^([^\s/]+)\/([^\s/]+)\/([^\s/]+)\s+(worker|verifier)(?:\s|$)/.exec(label);
  const context = {
    treeId: record?.treeId ?? labelIds?.[1] ?? null,
    branchId: record?.branchId ?? labelIds?.[2] ?? null,
    revisionId: record?.revisionId ?? labelIds?.[3] ?? null,
    role: roleFromLabel(label, record?.role ?? null), scope: record?.scope ?? null, agent: record?.agent ?? null,
  };
  const contextKey = createHash("sha256").update(stableStringify(context)).digest("hex");
  return { contextKey, ...safeProjection(context) };
}

function rawAttempts(run) {
  return collectAttempts(run, (raw, role, treeId, branchId = null, revisionId = null, scope = null) => ({
    ...raw, role: roleFromLabel(raw?.label, role), treeId, branchId, revisionId, scope,
  }));
}

function conversationScopes(run, events) {
  const contexts = new Map();
  for (const record of [...rawAttempts(run), ...events]) {
    const context = conversationContext(record);
    if (context.treeId || context.branchId || context.revisionId || context.role || context.agent || context.scope) {
      contexts.set(context.contextKey, context);
    }
  }
  return [...contexts.values()];
}

function* recordEntries(record) {
  const request = record?.request ?? {};
  const arrays = [["request.providerMessages", request.providerMessages], ["request.messages", request.messages], ["messages", record?.messages]];
  let hasMessages = false;
  for (const [field, values] of arrays) if (Array.isArray(values)) {
    for (let index = 0; index < values.length; index++) {
      const value = values[index];
      if (value === null || !["object", "string"].includes(typeof value)) continue;
      hasMessages = true;
      yield { kind: "message", value, field: `${field}[${index}]`, channel: field,
        messageId: value?.messageId ?? value?.id ?? null, at: timestampOf(value) ?? timestampOf(record),
        timeBasis: timestampOf(value) ? "message" : timestampOf(record) ? "recording" : "not-recorded" };
    }
  }
  if (record?.message && typeof record.message === "object" && !Array.isArray(record.message)) {
    hasMessages = true;
    yield { kind: "message", value: record.message, field: "message", channel: "message",
      messageId: record.message.messageId ?? record.message.id ?? null, at: timestampOf(record.message) ?? timestampOf(record),
      timeBasis: timestampOf(record.message) ? "message" : timestampOf(record) ? "recording" : "not-recorded" };
  }
  if (!hasMessages) {
    const text = typeof record?.prompt === "string" ? record.prompt : typeof request.promptText === "string" ? request.promptText
      : typeof request.prompt === "string" ? request.prompt : typeof request.providerMessages === "string"
        && !/^(?:not captured|not recorded|unavailable)$/i.test(request.providerMessages.trim()) ? request.providerMessages : null;
    if (text !== null) yield { kind: "message", value: { role: "prompt", content: text }, field: "prompt", channel: "prompt",
      at: timestampOf(record), timeBasis: timestampOf(record) ? "recording" : "not-recorded" };
  }
  const tools = Array.isArray(record?.toolExecutions) ? record.toolExecutions : [];
  for (const [index, tool] of [...tools.map((tool, index) => [index, tool]), [null, record]]) {
    if (!tool || typeof tool !== "object") continue;
    if (index === null && !tool.toolName && !tool.toolCallId && !String(tool.type ?? tool.event ?? "").includes("tool")) continue;
    const toolName = tool.toolName ?? tool.startToolName ?? null;
    const toolCallId = tool.toolCallId ?? (index === null ? null : tool.id ?? null);
    for (const [kind, fields] of [["tool_input", ["toolInput", "input", "arguments", "args"]], ["tool_result", ["result", "output"]]]) {
      for (const field of fields.filter(key => Object.hasOwn(tool, key))) {
        yield { kind, value: tool[field], toolName, toolCallId,
          field: index === null ? field : `toolExecutions[${index}].${field}`, channel: index === null ? field : `toolExecutions.${field}`,
          at: timestampOf({ at: kind === "tool_result" ? tool.finishedAt : tool.startedAt }) ?? timestampOf(tool) ?? timestampOf(record),
          timeBasis: "recording" };
      }
    }
  }
}

function fullDisplayValue(value) {
  // Source reads remain bounded. The detail response pages the safely projected
  // value rather than raising the initial 4000-character/100-entry limits.
  return safeProjection(value, { stringChars: Infinity, entries: Infinity, depth: 32 });
}

function displayRecordIdentifier(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(value) || redactText(value) !== value) return null;
  return value;
}

function projectedConversationRecord(entry, descriptor, provenance, issueTicket) {
  const full = fullDisplayValue(entry.value);
  const preview = safeProjection(entry.value);
  const fingerprint = createHash("sha256").update(stableStringify({ kind: entry.kind, toolName: entry.toolName ?? null,
    toolCallId: entry.toolCallId ?? null, messageId: entry.messageId ?? null, value: full })).digest("hex");
  const id = createHash("sha256").update(stableStringify({ eventKey: provenance.eventKey, field: entry.field,
    context: descriptor.context, fingerprint })).digest("hex");
  return { id, contextKey: descriptor.context, kind: entry.kind, value: preview, fingerprint, messageId: displayRecordIdentifier(entry.messageId),
    toolName: displayRecordIdentifier(entry.toolName), toolCallId: displayRecordIdentifier(entry.toolCallId), at: entry.at ?? null, timeBasis: entry.timeBasis,
    excerpt: stableStringify(full) !== stableStringify(preview),
    detailLimit: stableStringify(full).includes("[DEPTH LIMITED]") ? "Nested structure deeper than 32 levels is not exposed." : null,
    provenance: { ...provenance, observedAt: entry.at ?? null, timeBasis: entry.timeBasis, field: entry.field, channel: `${provenance.stream}:${entry.channel}` },
    detailRef: issueTicket(descriptor) };
}

function ticketFunctions() {
  const secret = randomBytes(32);
  return {
    issue(value) {
      const body = Buffer.from(JSON.stringify(value)).toString("base64url");
      return body + "." + createHmac("sha256", secret).update(body).digest("hex");
    },
    read(text) {
      if (typeof text !== "string" || text.length > 4096) throw new Error("Invalid record reference.");
      const [body, signature, extra] = text.split(".");
      if (extra !== undefined || !/^[a-f0-9]{64}$/.test(signature ?? "")) throw new Error("Invalid record reference.");
      const expected = createHmac("sha256", secret).update(body).digest();
      if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) throw new Error("Invalid record reference.");
      return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    },
  };
}

function changedHistorySource() {
  return Object.assign(new Error("Saved source changed; refresh recorded history or restart the saved context scan."), { code: "HISTORY_STALE_SOURCE" });
}

function stateOfLogPage(page) {
  return { state: page.status ?? "available", ...page.sourceState };
}

async function validateCursorSourceStates(config, states) {
  for (const [phase, expected] of Object.entries(states)) {
    let current;
    if (phase === "0") {
      const snapshot = await readOptionalJson(path.join(config.runDirectory, "run.json"));
      current = createHash("sha256").update(stableStringify(snapshot.value)).digest("hex");
    } else {
      const file = phase === "1" ? path.join(config.runDirectory, "events.jsonl") : phase === "2" ? config.journalFile : null;
      if (!file) throw changedHistorySource();
      current = stateOfLogPage(await readBoundedJsonl(file, { maxBytes: 0, direction: "forward" }));
    }
    if (stableStringify(current) !== stableStringify(expected)) throw changedHistorySource();
  }
}

function configuredIdentity(config) {
  return createHash("sha256").update(stableStringify([config.runDirectory, config.journalFile ?? null])).digest("hex");
}

async function readConversationPage(config, context, cursor, issueTicket) {
  const configId = configuredIdentity(config);
  const position = cursor ?? { configId, context, phase: 0, index: 0, offset: 0 };
  if (position.configId !== configId || position.context !== context || ![0, 1, 2].includes(position.phase)
    || !Number.isSafeInteger(position.index) || position.index < 0 || !Number.isSafeInteger(position.offset) || position.offset < 0) {
    throw new Error("Invalid history cursor.");
  }
  const sourceStates = { ...position.sourceStates };
  await validateCursorSourceStates(config, sourceStates);
  const records = [], sources = [];
  let phase = position.phase, index = position.index, offset = position.offset, skipPartial = position.skipPartial ?? false;
  const wrap = value => issueTicket({ configId, context, sourceStates, ...value });
  if (phase === 0) {
    const runState = await readOptionalJson(path.join(config.runDirectory, "run.json"));
    sources.push({ stream: "snapshot", state: runState.state });
    const run = runState.value;
    const runSha256 = createHash("sha256").update(stableStringify(run)).digest("hex");
    if (position.runSha256 && position.runSha256 !== runSha256) throw changedHistorySource();
    sourceStates[0] = runSha256;
    let ordinal = 0;
    for (const [attemptIndex, attempt] of rawAttempts(run).entries()) {
      if (conversationContext(attempt).contextKey !== context) continue;
      let entryIndex = 0;
      for (const entry of recordEntries(attempt)) {
        const localIndex = entryIndex++;
        if (ordinal++ < index) continue;
        const eventKey = `snapshot:${runSha256}:${attemptIndex}`;
        records.push(projectedConversationRecord(entry, { configId, context, phase: 0, attemptIndex, entryIndex: localIndex, runSha256 },
          { stream: "snapshot", eventKey, attempt: Number.isSafeInteger(attempt.number) ? attempt.number : null, sourceOrder: ordinal }, issueTicket));
        if (records.length === 25) return { records, sources, nextCursor: wrap({ phase: 0, index: ordinal, offset: 0, runSha256 }) };
      }
    }
    phase = 1; index = 0; offset = 0; skipPartial = false;
  }
  for (; phase <= 2; phase++, index = 0, offset = 0, skipPartial = false) {
    const stream = phase === 1 ? "run-events" : "attempt-journal";
    const file = phase === 1 ? path.join(config.runDirectory, "events.jsonl") : config.journalFile;
    if (!file) { sources.push({ stream, state: "not-configured" }); continue; }
    const page = await readBoundedJsonl(file, { direction: "forward", startOffset: offset, skipPartial });
    if (page.status === "changed") throw changedHistorySource();
    const observed = stateOfLogPage(page);
    if (sourceStates[phase] && stableStringify(sourceStates[phase]) !== stableStringify(observed)) throw changedHistorySource();
    sourceStates[phase] = observed;
    sources.push({ stream, state: page.status ?? "available", invalidRows: page.invalidRows, oversizedRows: page.oversizedRows,
      bytesRead: page.bytesRead, sourceBytes: page.sourceBytes });
    for (const [rowIndex, row] of page.rows.entries()) {
      const reference = page.references[rowIndex];
      if (conversationContext(row).contextKey !== context) { index = 0; continue; }
      let entryIndex = 0;
      for (const entry of recordEntries(row)) {
        const localIndex = entryIndex++;
        if (reference.byteOffset === offset && localIndex < index) continue;
        const eventKey = eventKeyOf(row, stream, rowIndex + 1, reference);
        records.push(projectedConversationRecord(entry, { configId, context, phase, entryIndex: localIndex, ...reference },
          { stream, eventKey, byteOffset: reference.byteOffset, sourceOrder: reference.byteOffset }, issueTicket));
        if (records.length === 25) return { records, sources,
          nextCursor: wrap({ phase, index: localIndex + 1, offset: reference.byteOffset }) };
      }
      index = 0;
    }
    if (page.nextOffset !== null) return { records, sources,
      nextCursor: wrap({ phase, index: 0, offset: page.nextOffset, skipPartial: page.skipPartialNext }) };
  }
  return { records, sources, nextCursor: null };
}

async function readConversationScopes(config, cursor, issueTicket) {
  const configId = configuredIdentity(config);
  const position = cursor ?? { configId, context: "scopes", phase: 0, index: 0, offset: 0 };
  if (position.configId !== configId || position.context !== "scopes" || ![0, 1, 2].includes(position.phase)
    || !Number.isSafeInteger(position.index) || position.index < 0 || !Number.isSafeInteger(position.offset) || position.offset < 0) {
    throw new Error("Invalid context cursor.");
  }
  const sourceStates = { ...position.sourceStates };
  await validateCursorSourceStates(config, sourceStates);
  const contexts = new Map(), sources = [];
  const remember = record => {
    const context = conversationContext(record);
    if (context.treeId || context.branchId || context.revisionId || context.role || context.agent || context.scope
      || !recordEntries(record).next().done) contexts.set(context.contextKey, context);
  };
  const wrap = value => issueTicket({ configId, context: "scopes", sourceStates, ...value });
  let phase = position.phase, index = position.index, offset = position.offset, skipPartial = position.skipPartial ?? false;
  if (phase === 0) {
    const runState = await readOptionalJson(path.join(config.runDirectory, "run.json"));
    const runSha256 = createHash("sha256").update(stableStringify(runState.value)).digest("hex");
    if (position.runSha256 && position.runSha256 !== runSha256) throw changedHistorySource();
    sourceStates[0] = runSha256;
    sources.push({ stream: "snapshot", state: runState.state });
    const attempts = rawAttempts(runState.value);
    for (; index < attempts.length; index++) {
      remember(attempts[index]);
      if (contexts.size === 25) return { contexts: [...contexts.values()], sources,
        nextCursor: wrap({ phase: 0, index: index + 1, offset: 0, runSha256 }) };
    }
    phase = 1; index = 0; offset = 0; skipPartial = false;
  }
  for (; phase <= 2; phase++, offset = 0, skipPartial = false) {
    const stream = phase === 1 ? "run-events" : "attempt-journal";
    const file = phase === 1 ? path.join(config.runDirectory, "events.jsonl") : config.journalFile;
    if (!file) { sources.push({ stream, state: "not-configured" }); continue; }
    const page = await readBoundedJsonl(file, { direction: "forward", startOffset: offset, skipPartial });
    if (page.status === "changed") throw changedHistorySource();
    const observed = stateOfLogPage(page);
    if (sourceStates[phase] && stableStringify(sourceStates[phase]) !== stableStringify(observed)) throw changedHistorySource();
    sourceStates[phase] = observed;
    sources.push({ stream, state: page.status ?? "available", invalidRows: page.invalidRows, oversizedRows: page.oversizedRows });
    for (const [rowIndex, row] of page.rows.entries()) {
      remember(row);
      if (contexts.size === 25) return { contexts: [...contexts.values()], sources,
        nextCursor: wrap({ phase, index: 0, offset: page.references[rowIndex].nextOffset }) };
    }
    if (page.nextOffset !== null) return { contexts: [...contexts.values()], sources,
      nextCursor: wrap({ phase, index: 0, offset: page.nextOffset, skipPartial: page.skipPartialNext }) };
  }
  return { contexts: [...contexts.values()], sources, nextCursor: null };
}

async function readConversationDetail(config, descriptor, offset) {
  if (descriptor.configId !== configuredIdentity(config)) throw new Error("Invalid record reference.");
  let record;
  if (descriptor.phase === 0) {
    const runState = await readOptionalJson(path.join(config.runDirectory, "run.json"));
    if (runState.state !== "available" || createHash("sha256").update(stableStringify(runState.value)).digest("hex") !== descriptor.runSha256) {
      return { status: 409, body: { error: "Saved snapshot changed. Refresh recorded history to reopen this record." } };
    }
    record = rawAttempts(runState.value)[descriptor.attemptIndex];
  } else {
    const file = descriptor.phase === 1 ? path.join(config.runDirectory, "events.jsonl") : descriptor.phase === 2 ? config.journalFile : null;
    if (!file) throw new Error("Invalid record reference.");
    const page = await readBoundedJsonl(file, { direction: "forward", startOffset: descriptor.byteOffset,
      maxRows: 1, maxBytes: MAX_ROW_BYTES + 1 });
    const reference = page.references[0];
    if (!reference || reference.byteOffset !== descriptor.byteOffset || reference.sourceId !== descriptor.sourceId
      || reference.rowSha256 !== descriptor.rowSha256) {
      return { status: 409, body: { error: "Saved record changed or is no longer available. Refresh recorded history." } };
    }
    record = page.rows[0];
  }
  if (!record || conversationContext(record).contextKey !== descriptor.context) throw new Error("Invalid record reference.");
  let selected = null, index = 0;
  for (const entry of recordEntries(record)) { if (index++ === descriptor.entryIndex) { selected = entry; break; } }
  if (!selected) throw new Error("Invalid record reference.");
  const text = JSON.stringify(fullDisplayValue(selected.value), null, 2);
  if (offset > text.length) throw new Error("Invalid detail offset.");
  const end = Math.min(text.length, offset + 8192);
  return { status: 200, body: { text: text.slice(offset, end), offset, totalChars: text.length,
    nextOffset: end < text.length ? end : null, redacted: true } };
}

function projectEvent(record, stream, arrivalSequence, eventKey) {
  const eventType = record?.type ?? record?.event ?? "unknown";
  const request = record?.request && typeof record.request === "object" ? record.request : null;
  const role = record?.role ?? null;
  const allowed = ["at", "atUtc", "timestamp", "type", "event", "label", "role", "armId", "treeId", "branchId",
    "revisionId", "revisionUid", "number", "attempt", "status", "outcome", "state", "error", "errorType", "errorCode",
    "errorDetails", "reason", "signal", "processExitCode", "toolName", "toolCallId", "parentToolCallId", "isError",
    "toolCalls", "toolExecutions", "toolTelemetryComplete", "turnId", "turn", "toolSchema", "toolDefinition", "toolCall",
    "usage", "candidateDecisions", "checkerChildren",
    "actualHttpDispatches", "chargedAttempts", "remainingBudget", "remainingAttemptBudget", "remainingBudgetBefore",
    "reservedAttempts", "wallDeadlineRemainingMs", "transportInflight", "activeReservations", "requestState", "promptSubmitted",
    "promptSha256", "promptBytes", "provider", "model", "api", "httpAttemptId", "retryOfHttpAttemptId", "queueWaitMs",
    "elapsedMs", "startedAt", "finishedAt", "arrivalAt", "arrivedAt", "receivedAt", "recordedAt",
    "message", "messages", "prompt", "reasoningSummary", "reasoning_summary",
    "toolInput", "input", "arguments", "args", "result", "output",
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

function parseStdoutChecks(stdout) {
  if (typeof stdout !== "string" || !stdout.trim()) return { items: [], summary: null };
  const items = [];
  let summary = null;
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(/^CRITERION:\s*([A-Za-z0-9_.-]+)=([A-Za-z0-9_.-]+)(?:\s+(.+))?$/i);
    if (m) {
      const id = sanitizeForDisplay(m[1]);
      const status = sanitizeForDisplay(m[2]);
      const detail = m[3] ? sanitizeForDisplay(m[3].trim()) : null;
      items.push({
        id,
        name: detail ? `${id} ${detail}` : id,
        status,
      });
      continue;
    }
    if (/^(PASS|FAIL|BLOCKED):/i.test(line)) {
      summary = sanitizeForDisplay(line);
    }
  }
  return { items, summary };
}

function extractDiagnosticSummaryText(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed?.message === "string" && parsed.message.trim()) {
        return sanitizeForDisplay(parsed.message.trim());
      }
      if (typeof parsed?.summary === "string" && parsed.summary.trim()) {
        return sanitizeForDisplay(parsed.summary.trim());
      }
    } catch { /* fall through */ }
  }
  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const counterexample = lines.find(l => /^(?:FAIL\s+on\s+(?:PUBLIC|PRIVATE|HIDDEN)|COUNTEREXAMPLE|TimeLimitExceeded)/i.test(l));
  if (counterexample) return sanitizeForDisplay(counterexample);
  const failLine = lines.find(l => /^(?:FAIL|BLOCKED|SyntaxError|IndentationError|RuntimeError|TypeError|ValueError|ZeroDivisionError|IndexError|KeyError|RecursionError)\b/i.test(l));
  if (failLine) return sanitizeForDisplay(failLine);
  return sanitizeForDisplay(lines[0] ?? trimmed);
}

function extractCheckFindingSummary(revision) {
  if (!revision || typeof revision !== "object") return null;
  for (const stream of [revision.checks?.stdout, revision.checks?.stderr]) {
    if (typeof stream === "string" && stream.trim()) {
      const found = extractDiagnosticSummaryText(stream);
      if (found) return found;
    }
  }
  if (revision.checks?.exitCode === 137) {
    return "FAIL: Exit Code 137 (OOMKilled / SIGKILL — exceeded 256MB container memory or timeout)";
  }
  if (typeof revision.diagnosis === "string" && revision.diagnosis.trim()) {
    return extractDiagnosticSummaryText(revision.diagnosis);
  }
  if (revision.diagnosis && typeof revision.diagnosis === "object") {
    const parts = [
      revision.diagnosis.summary,
      ...(Array.isArray(revision.diagnosis.failures) ? revision.diagnosis.failures : []),
    ].filter(Boolean);
    if (parts.length > 0) return sanitizeForDisplay(parts.join(" · "));
  }
  return null;
}

function parseDiagnosticsFromMemorySection(memorySection) {
  if (typeof memorySection !== "string" || !memorySection.trim()) return [];
  const items = [];
  for (const rawLine of memorySection.split(/\r?\n/)) {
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
        id: sanitizeForDisplay(tagOrId),
        treeId: sanitizeForDisplay(tId),
        branchId: sanitizeForDisplay(bPrefix),
        revisionId: sanitizeForDisplay(revId),
        checkStatus: sanitizeForDisplay(chkSt.toUpperCase()),
        exitCode: exitStr !== undefined ? Number(exitStr) : null,
        summary: extractDiagnosticSummaryText(summaryRest) ?? sanitizeForDisplay(summaryRest.trim()),
      });
    } else {
      items.push({
        id: sanitizeForDisplay(tagOrId),
        treeId: null,
        branchId: null,
        revisionId: null,
        checkStatus: "FAIL",
        exitCode: null,
        summary: sanitizeForDisplay(body),
      });
    }
  }
  return items;
}

function projectInheritedTreeMemory(run, rawTrees, tree, treeIndex, treeId, memorySection, memoryReceipt) {
  const priorTrees = rawTrees.slice(0, treeIndex);
  const fromTrees = priorTrees
    .map((t, idx) => sanitizeForDisplay(t?.id ?? t?.treeId ?? `T${idx + 1}`))
    .filter(Boolean);
  const priorOutcomes = [];
  const priorTreePlans = [];
  for (const [pIdx, prevTree] of priorTrees.entries()) {
    const pTreeId = sanitizeForDisplay(prevTree?.id ?? prevTree?.treeId ?? `T${pIdx + 1}`);
    const distinctCheckFailures = [];
    const distinctVerifierBlockers = [];
    for (const prevBranch of Array.isArray(prevTree?.branches) ? prevTree.branches : []) {
      const pBranchId = sanitizeForDisplay(prevBranch?.id ?? prevBranch?.branchId ?? null);
      const revs = Array.isArray(prevBranch?.revisions) ? prevBranch.revisions : [];
      const terminal = revs.at(-1) ?? null;
      const blocker = Array.isArray(terminal?.verdict?.blockers) && terminal.verdict.blockers.length > 0
        ? sanitizeForDisplay(String(terminal.verdict.blockers[0]))
        : null;
      if (blocker && !distinctVerifierBlockers.includes(blocker)) {
        distinctVerifierBlockers.push(blocker);
      }
      const checkFinding = extractCheckFindingSummary(terminal);
      if (checkFinding && !distinctCheckFailures.includes(checkFinding)) {
        distinctCheckFailures.push(checkFinding);
      }
      priorOutcomes.push({
        treeId: pTreeId,
        branchId: pBranchId,
        status: sanitizeForDisplay(prevBranch?.status ?? "unknown"),
        terminalRevisionId: sanitizeForDisplay(terminal?.id ?? terminal?.revisionId ?? prevBranch?.terminalRevisionId ?? null),
        checkStatus: sanitizeForDisplay(terminal?.checks?.status ?? terminal?.checkStatus ?? null),
        verifierDecision: sanitizeForDisplay(terminal?.verdict?.decision ?? terminal?.verifierRecord?.decision ?? null),
        checkFinding,
        blocker,
      });
    }
    if (prevTree?.plan) {
      const firstAssign = Array.isArray(prevTree.plan.assignments) ? prevTree.plan.assignments[0] : null;
      priorTreePlans.push({
        treeId: pTreeId,
        status: sanitizeForDisplay(prevTree?.status ?? "unknown"),
        summary: sanitizeForDisplay(prevTree.plan.summary ?? null),
        strategy: sanitizeForDisplay(firstAssign?.strategy ?? null),
        instruction: sanitizeForDisplay(firstAssign?.instruction ?? null),
        focus: Array.isArray(firstAssign?.focus) ? firstAssign.focus.map(f => sanitizeForDisplay(f)) : [],
        distinctCheckFailures: distinctCheckFailures.slice(0, 6),
        ...(distinctVerifierBlockers.length ? { distinctVerifierBlockers: distinctVerifierBlockers.slice(0, 4) } : {}),
      });
    }
  }

  const allDiag = Array.isArray(run?.diagnosticMemory) ? run.diagnosticMemory : [];
  const suppliedDiagIds = Array.isArray(memoryReceipt?.suppliedDiagnosticMemoryIds)
    ? memoryReceipt.suppliedDiagnosticMemoryIds
    : [];
  let suppliedDiagnostics = [];
  if (allDiag.length > 0 && suppliedDiagIds.length > 0) {
    const byId = new Map(allDiag.map(d => [String(d?.id ?? ""), d]));
    for (const id of suppliedDiagIds) {
      const entry = byId.get(String(id));
      if (!entry) continue;
      suppliedDiagnostics.push({
        id: sanitizeForDisplay(entry.id ?? id),
        treeId: sanitizeForDisplay(entry.treeId ?? null),
        branchId: sanitizeForDisplay(entry.source?.branchId ?? null),
        revisionId: sanitizeForDisplay(entry.source?.revisionId ?? null),
        checkStatus: sanitizeForDisplay(entry.checkStatus ?? "FAIL"),
        exitCode: Number.isInteger(entry.exitCode) ? entry.exitCode : null,
        summary: extractDiagnosticSummaryText(entry.summary) ?? sanitizeForDisplay(entry.summary ?? ""),
      });
    }
  }
  if (suppliedDiagnostics.length === 0 && memorySection) {
    suppliedDiagnostics = parseDiagnosticsFromMemorySection(memorySection);
  }

  const allVerified = Array.isArray(run?.verifiedMemory) ? run.verifiedMemory : [];
  const suppliedVerifiedIds = Array.isArray(tree.memoryReceipt?.suppliedVerifiedIds)
    ? tree.memoryReceipt.suppliedVerifiedIds
    : [];
  const suppliedVerified = [];
  if (allVerified.length > 0 && suppliedVerifiedIds.length > 0) {
    const byId = new Map(allVerified.map(v => [String(v?.id ?? ""), v]));
    for (const id of suppliedVerifiedIds) {
      const entry = byId.get(String(id));
      if (!entry) continue;
      suppliedVerified.push({
        id: sanitizeForDisplay(entry.id ?? id),
        treeId: sanitizeForDisplay(entry.treeId ?? null),
        branchId: sanitizeForDisplay(entry.source?.branchId ?? null),
        revisionId: sanitizeForDisplay(entry.source?.revisionId ?? null),
        content: sanitizeForDisplay(entry.content ?? ""),
      });
    }
  }

  const priorOutcomeCount = memoryReceipt?.priorOutcomeCount ?? priorOutcomes.length;
  const diagnosticMemoryCount = memoryReceipt?.diagnosticMemoryCount ?? suppliedDiagnostics.length;
  const verifiedMemoryCount = memoryReceipt?.verifiedMemoryCount ?? suppliedVerified.length;
  const excludedPrivateMemoryCount = memoryReceipt?.excludedPrivateMemoryCount ?? 0;
  const omittedCount = Array.isArray(tree.memoryReceipt?.omitted) ? tree.memoryReceipt.omitted.length : 0;

  if (treeIndex === 0 && !memorySection && priorOutcomeCount === 0 && diagnosticMemoryCount === 0 && verifiedMemoryCount === 0) {
    return null;
  }

  return {
    treeId,
    fromTrees: fromTrees.length > 0 ? fromTrees : (treeIndex > 0 ? [`T${treeIndex}`] : ["T1"]),
    priorOutcomeCount,
    priorTreePlanCount: priorTreePlans.length,
    diagnosticMemoryCount,
    verifiedMemoryCount,
    excludedPrivateMemoryCount,
    omittedCount,
    priorTreePlans,
    priorOutcomes,
    suppliedDiagnostics,
    suppliedVerified,
  };
}

function projectBranches(run) {
  const repChampion = run?.champion ?? run?.verifiedCandidates?.[0] ?? null;
  const championTreeId = repChampion?.treeId ?? run?.championTreeId ?? null;
  const championBranchId = repChampion?.branchId ?? run?.championBranchId ?? null;
  const championRevisionId = repChampion?.revisionId ?? run?.championRevisionId ?? null;
  const championRevisionUid = repChampion?.revisionUid ?? null;

  const rawTrees = Array.isArray(run?.trees) && run.trees.length > 0
    ? run.trees
    : (Array.isArray(run?.branches) && run.branches.length > 0
        ? [{ id: "T1", status: run?.status ?? "unknown", startedAt: run?.startedAt, finishedAt: run?.finishedAt, branches: run.branches }]
        : []);

  return rawTrees.map((tree, treeIndex) => {
    const rawAssignments = Array.isArray(tree.plan?.assignments) ? tree.plan.assignments : [];
    const plan = tree.plan ? {
      summary: sanitizeForDisplay(tree.plan.summary ?? null),
      assignments: rawAssignments.map((a, idx) => ({
        branchId: sanitizeForDisplay(a.branchId ?? a.id ?? a.branch ?? ["A", "B", "C", "D"][idx] ?? null),
        title: sanitizeForDisplay(a.title ?? null),
        strategy: sanitizeForDisplay(a.strategy ?? null),
        instruction: sanitizeForDisplay(a.instruction ?? null),
        focus: Array.isArray(a.focus) ? a.focus.map(f => sanitizeForDisplay(f)) : [],
      })),
    } : null;

    const comparisonResponses = Array.isArray(tree.comparisonResponses)
      ? tree.comparisonResponses.map(r => safeProjection(r ?? null)).filter(Boolean)
      : [];
    const selection = tree.selection ? {
      method: sanitizeForDisplay(tree.selection.method ?? null),
      branchId: sanitizeForDisplay(tree.selection.branchId ?? null),
      revisionId: sanitizeForDisplay(tree.selection.revisionId ?? null),
      summary: safeProjection(tree.selection.summary ?? null),
    } : null;

    const treeId = sanitizeForDisplay(tree.id ?? tree.treeId ?? null);
    const isChampionTree = !championTreeId || !treeId || String(treeId) === String(championTreeId);
    const memorySection = typeof tree.memorySection === "string" && tree.memorySection.trim()
      ? sanitizeForDisplay(tree.memorySection)
      : null;
    const memoryReceipt = tree.memoryReceipt && typeof tree.memoryReceipt === "object"
      ? {
          scope: sanitizeForDisplay(tree.memoryReceipt.scope ?? null),
          treeId: sanitizeForDisplay(tree.memoryReceipt.treeId ?? treeId),
          priorOutcomeCount: Number.isSafeInteger(tree.memoryReceipt.priorOutcomeCount)
            ? tree.memoryReceipt.priorOutcomeCount
            : (Array.isArray(tree.memoryReceipt.suppliedOutcomeKeys) ? tree.memoryReceipt.suppliedOutcomeKeys.length : 0),
          diagnosticMemoryCount: Number.isSafeInteger(tree.memoryReceipt.diagnosticMemoryCount)
            ? tree.memoryReceipt.diagnosticMemoryCount
            : (Array.isArray(tree.memoryReceipt.suppliedDiagnosticIds)
                ? tree.memoryReceipt.suppliedDiagnosticIds.length
                : (Array.isArray(tree.memoryReceipt.suppliedDiagnosticMemoryIds) ? tree.memoryReceipt.suppliedDiagnosticMemoryIds.length : 0)),
          verifiedMemoryCount: Number.isSafeInteger(tree.memoryReceipt.verifiedMemoryCount)
            ? tree.memoryReceipt.verifiedMemoryCount
            : (Array.isArray(tree.memoryReceipt.suppliedVerifiedIds) ? tree.memoryReceipt.suppliedVerifiedIds.length : 0),
          suppliedDiagnosticMemoryIds: Array.isArray(tree.memoryReceipt.suppliedDiagnosticIds)
            ? tree.memoryReceipt.suppliedDiagnosticIds.map(id => sanitizeForDisplay(id))
            : (Array.isArray(tree.memoryReceipt.suppliedDiagnosticMemoryIds)
                ? tree.memoryReceipt.suppliedDiagnosticMemoryIds.map(id => sanitizeForDisplay(id))
                : []),
          suppliedOutcomeKeys: Array.isArray(tree.memoryReceipt.suppliedOutcomeKeys)
            ? tree.memoryReceipt.suppliedOutcomeKeys.map(k => sanitizeForDisplay(k))
            : [],
          excludedPrivateMemoryCount: Number.isSafeInteger(tree.memoryReceipt.excludedPrivateMemoryCount)
            ? tree.memoryReceipt.excludedPrivateMemoryCount
            : (Array.isArray(tree.memoryReceipt.privateMemoryOmitted) ? tree.memoryReceipt.privateMemoryOmitted.length : 0),
          omittedCount: Array.isArray(tree.memoryReceipt.omitted) ? tree.memoryReceipt.omitted.length : 0,
        }
      : null;
    const inheritedMemory = projectInheritedTreeMemory(run, rawTrees, tree, treeIndex, treeId, memorySection, memoryReceipt);
    const memoryPromotions = Array.isArray(tree.memoryPromotions)
      ? tree.memoryPromotions.map(p => {
          const decisionStr = String(p?.decision ?? p?.status ?? (p?.promoted === true ? "PROMOTED" : (p?.promoted === false ? "SKIPPED" : ""))).toUpperCase();
          return {
            treeId: sanitizeForDisplay(p?.treeId ?? treeId),
            branchId: sanitizeForDisplay(p?.branchId ?? null),
            revisionId: sanitizeForDisplay(p?.revisionId ?? p?.candidateRevisionId ?? null),
            candidateRevisionId: sanitizeForDisplay(p?.candidateRevisionId ?? p?.revisionId ?? null),
            promoted: decisionStr === "PROMOTED" || p?.promoted === true,
            status: sanitizeForDisplay(decisionStr || null),
            reason: sanitizeForDisplay(p?.reason ?? null),
            memoryId: sanitizeForDisplay(p?.memoryId ?? null),
            sourcePrivateMemoryIds: Array.isArray(p?.sourcePrivateMemoryIds)
              ? p.sourcePrivateMemoryIds.map(id => sanitizeForDisplay(id))
              : (p?.sourceMemoryId ? [sanitizeForDisplay(p.sourceMemoryId)] : []),
          };
        })
      : [];

    return {
      treeId,
      status: sanitizeForDisplay(tree.status ?? "unknown"),
      startedAt: timestampOf({ startedAt: tree.startedAt }),
      finishedAt: timestampOf({ startedAt: tree.finishedAt }),
      plannerAttempts: Array.isArray(tree.plannerAttempts) ? tree.plannerAttempts.length : null,
      plan,
      plannerResponse: safeProjection(tree.plannerResponse ?? null),
      memorySection,
      memoryReceipt,
      inheritedMemory,
      memoryPromotions,
      unifiedObjective: tree.unifiedObjective ? sanitizeForDisplay(tree.unifiedObjective) : null,
      replanDiagnostics: tree.replanDiagnostics ? sanitizeForDisplay(tree.replanDiagnostics) : null,
      adaptiveBranchReceipt: tree.adaptiveBranchReceipt ? sanitizeForDisplay(tree.adaptiveBranchReceipt) : null,
      comparisonResponses,
      selection,
      branches: (Array.isArray(tree.branches) ? tree.branches : []).map(branch => {
        const branchId = sanitizeForDisplay(branch.id ?? branch.branchId ?? null);
        const isChampionBranch = Boolean(isChampionTree && championBranchId && branchId === championBranchId);
        const matchedAssignment = rawAssignments.find((a, idx) =>
          String(a.branchId ?? a.id ?? a.branch ?? ["A", "B", "C", "D"][idx] ?? "") === String(branchId ?? "")
        ) ?? branch.assignment ?? null;
        const matchedPromotion = memoryPromotions.find(p => String(p.branchId ?? "") === String(branchId ?? "")) ?? null;
        return {
          branchId,
          status: sanitizeForDisplay(branch.status ?? "unknown"),
          reason: sanitizeForDisplay(branch.reason ?? null),
          error: sanitizeForDisplay(branch.error ?? null),
          isChampion: isChampionBranch,
          assignmentTitle: sanitizeForDisplay(matchedAssignment?.title ?? branch.title ?? null),
          strategy: sanitizeForDisplay(matchedAssignment?.strategy ?? branch.strategy ?? matchedAssignment?.instruction ?? null),
          instruction: sanitizeForDisplay(matchedAssignment?.instruction ?? branch.instruction ?? null),
          focus: Array.isArray(matchedAssignment?.focus)
            ? matchedAssignment.focus.map(f => sanitizeForDisplay(f))
            : (Array.isArray(branch.focus) ? branch.focus.map(f => sanitizeForDisplay(f)) : []),
          memoryPromotion: matchedPromotion,
          revisionCount: Array.isArray(branch.revisions) ? branch.revisions.length : null,
          revisions: (Array.isArray(branch.revisions) ? branch.revisions : []).map(revision => {
            const revisionId = sanitizeForDisplay(revision.id ?? revision.revisionId ?? null);
            const revisionUid = sanitizeForDisplay(revision.uid ?? revision.revisionUid ?? null);
            const isChampionRevision = Boolean(
              isChampionBranch && (
                (!championRevisionId && !championRevisionUid) ||
                (championRevisionId && revisionId === championRevisionId) ||
                (championRevisionUid && revisionUid === championRevisionUid)
              )
            );
            const startedAt = timestampOf({ startedAt: revision.startedAt });
            const finishedAt = timestampOf({ startedAt: revision.finishedAt });
            const elapsedMs = Number.isSafeInteger(revision.elapsedMs)
              ? revision.elapsedMs
              : (Number.isSafeInteger(revision.durationMs)
                  ? revision.durationMs
                  : (startedAt && finishedAt ? Math.max(0, new Date(finishedAt).getTime() - new Date(startedAt).getTime()) : null));

            const rawChecks = revision.checks;
            const parsedStdout = parseStdoutChecks(rawChecks?.stdout);
            const checkItems = Array.isArray(rawChecks?.items) && rawChecks.items.length > 0
              ? rawChecks.items.map(item => ({
                  id: sanitizeForDisplay(item.id ?? item.checkId ?? null),
                  name: sanitizeForDisplay(item.name ?? item.title ?? item.id ?? ""),
                  status: sanitizeForDisplay(item.status ?? item.result ?? "unknown"),
                }))
              : (Array.isArray(rawChecks?.criteria) && rawChecks.criteria.length > 0
                  ? rawChecks.criteria.map(c => ({
                      id: sanitizeForDisplay(c.id ?? null),
                      name: sanitizeForDisplay(c.name ?? c.description ?? c.id ?? ""),
                      status: sanitizeForDisplay(c.status ?? "unknown"),
                    }))
                  : parsedStdout.items);

            const rawVerdict = revision.verdict ?? revision.verifierRecord;
            const verdict = {
              decision: sanitizeForDisplay(rawVerdict?.decision ?? (revision.verifierStatus === "NOT_RUN" ? "NOT_RUN" : (revision.verifierStatus || "UNKNOWN"))),
              blockers: Array.isArray(rawVerdict?.blockers) ? rawVerdict.blockers.map(b => sanitizeForDisplay(String(b))) : [],
              evidence: sanitizeForDisplay(typeof rawVerdict?.evidence === "string" ? rawVerdict.evidence : (Array.isArray(rawVerdict?.evidence) ? rawVerdict.evidence.join("\n") : (revision.verifierSummary || ""))),
              protocolFailure: Boolean(rawVerdict?.protocolFailure),
            };

            const artifactFiles = Array.isArray(revision.artifactFiles)
              ? revision.artifactFiles.map(file => ({
                  name: sanitizeForDisplay(file.name ?? "file"),
                  content: sanitizeForDisplay(file.content ?? ""),
                  bytes: Number.isSafeInteger(file.bytes) ? file.bytes : 0,
                  lineCount: Number.isSafeInteger(file.lineCount) ? file.lineCount : 0,
                }))
              : [];

            const generatedArtifacts = artifactFiles.filter(f => f.name !== "task.md");
            const totalArtifactLines = generatedArtifacts.reduce((acc, f) => acc + (f.lineCount || 0), 0);

            const modifiedFilesCount = Number.isSafeInteger(revision.diff?.filesChanged)
              ? revision.diff.filesChanged
              : (Array.isArray(revision.modifiedFiles)
                  ? revision.modifiedFiles.length
                  : (Array.isArray(revision.diff?.files)
                      ? revision.diff.files.length
                      : (revision.diff?.changed ? 1 : generatedArtifacts.length)));

            const fileCount = Number.isSafeInteger(revision.reviewArtifactSnapshot?.fileCount)
              ? revision.reviewArtifactSnapshot.fileCount
              : (Number.isSafeInteger(revision.fileCount) ? revision.fileCount : (artifactFiles.length || null));

            const diffSummary = generatedArtifacts.length > 0
              ? `+${totalArtifactLines} lines · ${generatedArtifacts.map(f => f.name).join(", ")}`
              : null;

            const revMemoryReceipt = revision.memoryReceipt && typeof revision.memoryReceipt === "object"
              ? {
                  scope: sanitizeForDisplay(revision.memoryReceipt.scope ?? revision.memoryReceipt.promptRole ?? null),
                  suppliedPrivateMemoryIds: Array.isArray(revision.memoryReceipt.suppliedPrivateMemoryIds)
                    ? revision.memoryReceipt.suppliedPrivateMemoryIds.map(id => sanitizeForDisplay(id))
                    : [],
                  branchMemoryCount: Number.isSafeInteger(revision.memoryReceipt.branchMemoryCount)
                    ? revision.memoryReceipt.branchMemoryCount
                    : (Array.isArray(revision.memoryReceipt.suppliedPrivateMemoryIds)
                        ? revision.memoryReceipt.suppliedPrivateMemoryIds.length
                        : 0),
                  suppliedRevisionDiagnosis: sanitizeForDisplay(
                    revision.memoryReceipt.suppliedRevisionDiagnosis
                      ?? revision.memoryReceipt.diagnosisText
                      ?? null
                  ),
                  excludedOtherBranchPrivateCount: Number.isSafeInteger(revision.memoryReceipt.excludedOtherBranchPrivateCount)
                    ? revision.memoryReceipt.excludedOtherBranchPrivateCount
                    : (Number.isSafeInteger(revision.memoryReceipt.excludedCrossBranchMemoryCount)
                        ? revision.memoryReceipt.excludedCrossBranchMemoryCount
                        : (Array.isArray(revision.memoryReceipt.privateMemoryOmitted)
                            ? revision.memoryReceipt.privateMemoryOmitted.length
                            : 0)),
                }
              : null;

            const revDiagnosis = revision.diagnosis && typeof revision.diagnosis === "object"
              ? {
                  summary: sanitizeForDisplay(revision.diagnosis.summary ?? null),
                  failures: Array.isArray(revision.diagnosis.failures)
                    ? revision.diagnosis.failures.map(f => sanitizeForDisplay(f))
                    : [],
                }
              : sanitizeForDisplay(revision.diagnosis ?? null);

            const checkComb = `${rawChecks?.stdout ?? ""}\n${rawChecks?.stderr ?? ""}`;
            const passM = /\bPASS\s+(\d+)\s*\/\s*(\d+)/i.exec(checkComb);
            const privM = /\bFAIL\s+on\s+PRIVATE\s+case\s+#(\d+)/i.exec(checkComb);
            const pubM = /\bFAIL\s+on\s+PUBLIC\s+case\s+#(\d+)/i.exec(checkComb);
            const sFlag = String(rawChecks?.status ?? "").toUpperCase() === "PASS" ? 1 : 0;
            const pCount = revision.sprReward?.passedChecks
              ?? (passM ? Number.parseInt(passM[1], 10) : privM ? 3 + Number.parseInt(privM[1], 10) : pubM ? Number.parseInt(pubM[1], 10) : (sFlag ? 10 : 0));
            const dVal = revision.sprReward?.divisor ?? (passM ? Number.parseInt(passM[2], 10) : 10);
            const sprVal = revision.sprReward?.spr ?? Number((sFlag + (pCount / (pCount + Math.max(1, dVal)))).toFixed(4));
            const sprReward = {
              s: sFlag,
              passedChecks: pCount,
              divisor: dVal,
              fdr: revision.sprReward?.fdr ?? Number(Math.min(1, Math.max(pCount / Math.max(1, dVal), 0)).toFixed(4)),
              spr: sprVal,
              failureStage: sanitizeForDisplay(revision.sprReward?.failureStage ?? (sFlag ? "passed" : "unknown")),
              parentRevisionId: sanitizeForDisplay(revision.sprReward?.parentRevisionId ?? null),
              parentSpr: typeof revision.sprReward?.parentSpr === "number" ? revision.sprReward.parentSpr : null,
              deltaSpr: typeof revision.sprReward?.deltaSpr === "number" ? revision.sprReward.deltaSpr : null,
              trialOutcome: sanitizeForDisplay(revision.sprReward?.trialOutcome ?? null),
            };
            const sampleChecks = Array.isArray(revision.sampleChecks)
              ? revision.sampleChecks.map(sc => ({
                  callNumber: sc.callNumber ?? null,
                  status: sanitizeForDisplay(sc.status ?? null),
                  sampleSpr: typeof sc.sampleSpr === "number" ? sc.sampleSpr : null,
                  deltaSpr: typeof sc.deltaSpr === "number" ? sc.deltaSpr : null,
                  trialDirection: sanitizeForDisplay(sc.trialDirection ?? null),
                }))
              : [];

            return {
              revisionId,
              revisionUid,
              sprReward,
              sampleChecks,
              parentRevisionId: sanitizeForDisplay(revision.parentRevisionId ?? null),
              parentRevisionUid: sanitizeForDisplay(revision.parentRevisionUid ?? null),
              parentArtifactSha256: sanitizeForDisplay(revision.parentArtifactSha256 ?? null),
              status: sanitizeForDisplay(revision.status ?? "unknown"),
              workerStatus: sanitizeForDisplay(revision.workerStatus ?? "unknown"),
              verifierStatus: sanitizeForDisplay(revision.verifierStatus ?? "unknown"),
              acceptanceStatus: sanitizeForDisplay(revision.acceptanceStatus ?? "unknown"),
              error: sanitizeForDisplay(revision.error ?? null),
              diagnosis: revDiagnosis,
              memoryReceipt: revMemoryReceipt,
              artifactSha256: sanitizeForDisplay(revision.artifactSha256 ?? null),
              workerSummary: safeProjection(revision.workerSummary ?? null),
              verifierSummary: safeProjection(revision.verifier ?? null),
              checkStatus: sanitizeForDisplay(revision.checks?.status ?? revision.checks?.outcome ?? null),
              isChampion: isChampionRevision,
              startedAt,
              finishedAt,
              elapsedMs,
              durationMs: elapsedMs,
              verdict,
              checks: {
                status: sanitizeForDisplay(rawChecks?.status ?? rawChecks?.outcome ?? revision.checkStatus ?? "unknown"),
                summary: parsedStdout.summary,
                items: checkItems,
                stdout: sanitizeForDisplay(rawChecks?.stdout ?? null),
                stderr: sanitizeForDisplay(rawChecks?.stderr ?? null),
              },
              diff: {
                changed: Boolean(revision.diff?.changed || generatedArtifacts.length > 0),
                reviewable: Boolean(revision.diff?.reviewable || generatedArtifacts.length > 0),
                text: sanitizeForDisplay(revision.diff?.text ?? null),
                filesChanged: Number.isSafeInteger(revision.diff?.filesChanged) ? revision.diff.filesChanged : (generatedArtifacts.length || null),
                summary: diffSummary,
              },
              artifactFiles,
              modifiedFilesCount,
              fileCount,
              statusPills: {
                status: sanitizeForDisplay(revision.status ?? "unknown"),
                worker: sanitizeForDisplay(revision.workerStatus ?? "unknown"),
                verifier: sanitizeForDisplay(revision.verifierStatus ?? "unknown"),
                checks: sanitizeForDisplay(rawChecks?.status ?? rawChecks?.outcome ?? null),
                verdict: sanitizeForDisplay(rawVerdict?.decision ?? null),
              },
            };
          }),
        };
      }),
    };
  });
}

function countVerifiedCandidates(run) {
  if (!run || typeof run !== "object") return null;
  if (Array.isArray(run.verifiedCandidates) && run.verifiedCandidates.length > 0) {
    return run.verifiedCandidates.length;
  }
  if (Array.isArray(run.trees) && run.trees.length > 0) {
    let solved = 0;
    for (const tree of run.trees) {
      for (const branch of tree?.branches ?? []) {
        if (String(branch?.status ?? "").toUpperCase() === "SOLVED") solved++;
      }
    }
    if (solved > 0) return solved;
  }
  if (run.champion) return 1;
  return Array.isArray(run.verifiedCandidates) ? 0 : null;
}

export function buildSnapshot({ run, events = [], journal = [], manifest = null, accounting = null,
  mode = "replay", sourceLabel = null, nowMs = Date.now(), sourceStates = {}, eventReferences = [], journalReferences = [] }) {
  const seenEventKeys = new Set();
  const combined = [];
  for (const [stream, rows, references] of [["run-events", events, eventReferences], ["attempt-journal", journal, journalReferences]]) {
    let lastNimQueuedSig = null;
    rows.forEach((row, index) => {
      if ((row?.type ?? row?.event) === "nim_http_queued") {
        const sig = `${row?.sdkInvocationId ?? row?.label ?? ""}:${row?.reason ?? ""}`;
        if (sig === lastNimQueuedSig) return;
        lastNimQueuedSig = sig;
      } else {
        lastNimQueuedSig = null;
      }
      const eventKey = eventKeyOf(row, stream, index + 1, references[index]);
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
  const resolvedUsage = run?.usage ?? deriveLiveUsageFromAttempts(attempts);
  const apiRate = computeApiRateTelemetry(run, events, attempts, lastEventAt, nowMs);
  return {
    loadedAt: new Date(nowMs).toISOString(),
    stream: { ...streamState, label: resolvedSourceLabel, sourceLabel: resolvedSourceLabel, lastEventAt,
      staleAfterMs: mode === "live-tail" ? STALE_AFTER_MS : null },
    sources: sanitizeForDisplay(sourceStates),
    apiRate,
    run: run ? {
      id: sanitizeForDisplay(run.runId ?? null),
      status: sanitizeForDisplay(run.status ?? "unknown"),
      task: sanitizeForDisplay(run.task ?? null),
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
      usage: sanitizeForDisplay(resolvedUsage ?? null),
      champion: sanitizeForDisplay((run.champion ?? run.verifiedCandidates?.[0]) ? {
        status: (run.champion ?? run.verifiedCandidates?.[0]).status ?? (run.champion ? "unknown" : "VERIFIED_CANDIDATES"),
        treeId: (run.champion ?? run.verifiedCandidates?.[0]).treeId ?? null,
        branchId: (run.champion ?? run.verifiedCandidates?.[0]).branchId ?? null,
        revisionId: (run.champion ?? run.verifiedCandidates?.[0]).revisionId ?? null,
        artifactSha256: (run.champion ?? run.verifiedCandidates?.[0]).artifactSha256 ?? (run.champion ?? run.verifiedCandidates?.[0]).sha256 ?? null,
      } : null),
      verifiedCandidateCount: countVerifiedCandidates(run),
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
    conversationScopes: conversationScopes(run, [...events, ...journal]),
    projection: { stringChars: MAX_STRING_CHARS, arrayEntries: 100, detailRoute: "/api/conversation-detail", previews: true },
    events: eventsOut.slice(-MAX_LOG_ROWS),
    log: {
      eventCount: events.length,
      journalCount: journal.length,
      combinedCount: eventsOut.length,
    },
  };
}

async function attachRevisionArtifacts(runDirectory, run) {
  if (!runDirectory || !run || !Array.isArray(run.trees)) return;
  for (const tree of run.trees) {
    const treeId = String(tree?.id ?? "");
    if (!treeId || !Array.isArray(tree.branches)) continue;
    for (const branch of tree.branches) {
      const branchId = String(branch?.id ?? branch?.branchId ?? "");
      if (!branchId || !Array.isArray(branch.revisions)) continue;
      for (const revision of branch.revisions) {
        const revId = String(revision?.id ?? revision?.revisionId ?? "");
        if (!revId) continue;
        const wsDir = path.join(runDirectory, "trees", treeId, "branches", branchId, "revisions", revId, "workspace");
        try {
          const entries = await readdir(wsDir, { withFileTypes: true });
          const files = [];
          for (const entry of entries) {
            if (!entry.isFile() || entry.name.startsWith(".") || entry.name === "task.md") continue;
            const fullPath = path.join(wsDir, entry.name);
            const stat = await lstat(fullPath).catch(() => null);
            if (!stat || !stat.isFile() || stat.size > 16384) continue;
            const content = await readFile(fullPath, "utf8").catch(() => null);
            if (typeof content !== "string") continue;
            files.push({
              name: entry.name,
              content,
              bytes: stat.size,
              lineCount: content.split(/\r?\n/).filter(Boolean).length,
            });
          }
          files.sort((a, b) => {
            if (a.name.startsWith("solution")) return -1;
            if (b.name.startsWith("solution")) return 1;
            return a.name.localeCompare(b.name);
          });
          revision.artifactFiles = files;
        } catch {
          // Workspace directory may not exist for synthetic fixtures
        }
      }
    }
  }
}

function computeApiRateTelemetry(run, events = [], attempts = [], lastEventAt = null, nowMs = Date.now()) {
  const nimSnap = run?.nimHttpTransport?.snapshot ?? run?.nimTransport?.snapshot ?? null;
  const isNvidiaNim = /nvidia/i.test(String(run?.provider ?? ""))
    || (Array.isArray(run?.usage?.providerModels) && run.usage.providerModels.some(m => /nvidia/i.test(String(m?.provider ?? ""))))
    || (Array.isArray(events) && events.some(e => /nvidia/i.test(String(e?.provider ?? ""))));
  const maxRequestsPerMinute = isNvidiaNim
    ? 40
    : (Number.isSafeInteger(nimSnap?.maxRequestsPerMinute)
        ? nimSnap.maxRequestsPerMinute
        : (Number.isSafeInteger(run?.config?.nimMaxRequestsPerMinute) ? run.config.nimMaxRequestsPerMinute : null));

  const submittedEvents = Array.isArray(events)
    ? events.filter(e => e?.type === "nim_http_attempt_submitted" || e?.type === "nim_http_response")
    : [];
  const responseEvents = Array.isArray(events)
    ? events.filter(e => typeof e?.requestsInWindow === "number")
    : [];
  const retries429FromEvents = Array.isArray(events)
    ? events.filter(e => e?.type === "nim_http_429_retry" || (e?.type === "nim_http_response" && e?.status === 429)).length
    : 0;
  const retries429FromTransport = Array.isArray(run?.nimHttpTransport?.completedAttempts)
    ? run.nimHttpTransport.completedAttempts.filter(a => a?.status === 429).length
    : 0;
  const retries429 = Math.max(retries429FromEvents, retries429FromTransport);

  const totalCalls = Number.isSafeInteger(nimSnap?.httpAttempts)
    ? nimSnap.httpAttempts
    : Number.isSafeInteger(run?.usage?.physicalAttemptAccounting?.nativeHttpAttemptsObserved)
      ? run.usage.physicalAttemptAccounting.nativeHttpAttemptsObserved
      : submittedEvents.length > 0
        ? submittedEvents.filter(e => e?.type === "nim_http_attempt_submitted").length || submittedEvents.length
        : (Array.isArray(attempts) && attempts.length > 0 ? attempts.length : null);

  const startedMs = run?.startedAt ? Date.parse(run.startedAt) : NaN;
  const endRef = run?.finishedAt ?? run?.completedAt ?? lastEventAt;
  const endedMs = endRef ? Date.parse(endRef) : NaN;
  const wallElapsedMs = Number.isFinite(startedMs) && Number.isFinite(endedMs) && endedMs > startedMs
    ? endedMs - startedMs
    : null;
  const elapsedMs = (typeof nimSnap?.elapsedMs === "number" && nimSnap.elapsedMs > 0)
    ? nimSnap.elapsedMs
    : (typeof run?.runExecution?.elapsedMs === "number" && run.runExecution.elapsedMs > 0)
      ? run.runExecution.elapsedMs
      : wallElapsedMs;

  const avgPerMinute = (typeof totalCalls === "number" && totalCalls > 0 && typeof elapsedMs === "number" && elapsedMs > 0)
    ? Number(((totalCalls / (elapsedMs / 60_000))).toFixed(2))
    : null;

  let peakPerMinute = responseEvents.length > 0
    ? Math.max(...responseEvents.map(e => e.requestsInWindow))
    : (Number.isSafeInteger(nimSnap?.requestsInWindow) ? nimSnap.requestsInWindow : null);

  let requestsInWindow = null;
  const isRunning = String(run?.status ?? "").toUpperCase() === "RUNNING" && !run?.finishedAt && !run?.completedAt;
  if (isRunning) {
    const recent60s = Array.isArray(events)
      ? events.filter(e => e?.type === "nim_http_attempt_submitted" && e?.at && (nowMs - Date.parse(e.at)) <= 60_000 && (nowMs - Date.parse(e.at)) >= -5_000).length
      : 0;
    const latestWindowVal = responseEvents.at(-1)?.requestsInWindow ?? nimSnap?.requestsInWindow ?? null;
    requestsInWindow = recent60s > 0 ? recent60s : latestWindowVal;
  } else if (Number.isSafeInteger(nimSnap?.requestsInWindow)) {
    requestsInWindow = nimSnap.requestsInWindow;
  } else if (responseEvents.length > 0) {
    requestsInWindow = responseEvents.at(-1).requestsInWindow;
  }

  return {
    totalCalls,
    elapsedMs: typeof elapsedMs === "number" ? Math.round(elapsedMs) : null,
    avgPerMinute,
    requestsInWindow,
    peakPerMinute,
    maxRequestsPerMinute,
    retries429,
  };
}

function deriveLiveUsageFromAttempts(attempts) {
  if (!Array.isArray(attempts) || attempts.length === 0) return null;
  let measuredSubtotal = 0;
  let knownAttemptCount = 0;
  let unknownAttemptCount = 0;
  let inputKnown = 0;
  let outputKnown = 0;
  for (const attempt of attempts) {
    const t = attempt?.usage?.tokens;
    const sub = Number.isSafeInteger(t?.measuredSubtotal) ? t.measuredSubtotal
      : Number.isSafeInteger(t?.total) ? t.total : null;
    if (Number.isSafeInteger(sub) && sub > 0) {
      measuredSubtotal += sub;
      knownAttemptCount++;
    } else {
      unknownAttemptCount++;
    }
    if (Number.isSafeInteger(t?.input) && t.input >= 0) inputKnown += t.input;
    if (Number.isSafeInteger(t?.output) && t.output >= 0) outputKnown += t.output;
  }
  if (knownAttemptCount === 0) return null;
  return {
    measuredAttempts: knownAttemptCount,
    tokens: {
      input: unknownAttemptCount === 0 ? inputKnown : null,
      output: unknownAttemptCount === 0 ? outputKnown : null,
      total: null,
      measuredSubtotal,
      completeness: "partial or unavailable",
      reason: "live or interrupted session; showing measured attempt subtotal so far",
    },
    knownSdkSubtotals: {
      input: { knownTokens: inputKnown, knownAttemptCount, unknownAttemptCount },
      output: { knownTokens: outputKnown, knownAttemptCount, unknownAttemptCount },
    },
  };
}

async function latestDirectoryActivityMs(directory) {
  if (!directory) return null;
  let latest = null;
  for (const file of ["events.jsonl", "run.json"]) {
    try {
      const stat = await lstat(path.join(directory, file));
      if (Number.isFinite(stat?.mtimeMs) && (latest === null || stat.mtimeMs > latest)) {
        latest = stat.mtimeMs;
      }
    } catch {}
  }
  return latest;
}

export async function loadSnapshot({ runDirectory, journalFile, manifestFile, accountingFile, mode = "replay", sourceLabel = null, nowMs = Date.now(), sessionStatus = null, active = false }) {
  const [runState, eventLog, journalLog, manifestState, accountingState] = await Promise.all([
    readOptionalJson(path.join(runDirectory, "run.json")),
    readBoundedJsonl(path.join(runDirectory, "events.jsonl")),
    journalFile ? readBoundedJsonl(journalFile) : Promise.resolve({ rows: [], status: "not-configured", truncated: false, invalidRows: 0 }),
    readOptionalJson(manifestFile),
    readOptionalJson(accountingFile),
  ]);
  await attachRevisionArtifacts(runDirectory, runState.value);
  let effectiveRun = runState.value;
  if (effectiveRun && typeof effectiveRun === "object" && !Array.isArray(effectiveRun)
    && String(effectiveRun.status ?? "").toUpperCase() === "RUNNING"
    && !effectiveRun.finishedAt && !effectiveRun.completedAt) {
    if (sessionStatus === "INTERRUPTED") {
      effectiveRun = { ...effectiveRun, status: "INTERRUPTED" };
    } else if (!active) {
      const activityMs = await latestDirectoryActivityMs(runDirectory);
      if (activityMs !== null && Date.now() - activityMs > STALE_RUNNING_SESSION_MS) {
        effectiveRun = { ...effectiveRun, status: "INTERRUPTED" };
      }
    }
  }
  return buildSnapshot({ run: effectiveRun, events: eventLog.rows, journal: journalLog.rows,
    eventReferences: eventLog.references, journalReferences: journalLog.references,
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

const sessionSummaryCache = new Map();
const SKIP_RUN_SUBDIRS = new Set(["trees", "checks", "champion", "verified", "workspace", "node_modules", ".git", "tasks", "library", "harnesses", "__pycache__"]);

async function discoverSessions(config = {}) {
  const sessionsRoot = resolveSessionsRoot(config);
  const runDirectory = config.runDirectory && !config.dynamicActiveSession ? path.resolve(config.runDirectory) : null;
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
    const hasRunJson = entries.some(entry => entry.name === "run.json" && entry.isFile());
    if (hasRunJson) candidates.add(directory);
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith("archived-interrupted-")) continue;
      if (SKIP_RUN_SUBDIRS.has(entry.name)) continue;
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
    const runJsonPath = path.join(directory, "run.json");
    const stat = await lstat(runJsonPath).catch(() => null);
    const cacheSig = stat && stat.isFile() ? `${stat.ino}:${stat.size}:${stat.mtimeMs}` : null;
    const cached = cacheSig ? sessionSummaryCache.get(directory) : null;
    let parsedSummary = cached && cached.sig === cacheSig ? cached.data : null;
    if (!parsedSummary) {
      const runState = await readOptionalJson(runJsonPath);
      const run = runState.value;
      if (runState.state !== "available" || !run || typeof run !== "object" || Array.isArray(run)) {
        unreadableRecords++;
        continue;
      }
      const rawRunId = typeof run.runId === "string" && run.runId.trim() ? run.runId.trim()
        : typeof run.id === "string" && run.id.trim() ? run.id.trim() : null;
      const rawTaskTitle = typeof run.task === "string"
        ? (run.task.split(/\r?\n/).find(line => line.trim()) ?? "").replace(/^#+\s*/, "").replace(/`/g, "").trim()
        : "";
      const taskTitle = rawTaskTitle ? sanitizeForDisplay(rawTaskTitle.slice(0, 80)) : null;
      const verifiedCandidateCount = countVerifiedCandidates(run);
      const treeIds = Array.isArray(run.trees)
        ? run.trees.map(t => sanitizeForDisplay(t?.id ?? t?.treeId ?? null)).filter(Boolean)
        : [];
      const treeCount = treeIds.length;
      const latestTreeId = treeIds.at(-1) ?? null;
      const repChamp = run.champion ?? run.verifiedCandidates?.[0] ?? null;
      const championId = repChamp?.branchId
        ? sanitizeForDisplay(`${repChamp.treeId ? `${repChamp.treeId}/` : ""}${repChamp.revisionId ?? repChamp.branchId}`)
        : null;
      const runMode = sanitizeForDisplay(run.runMode ?? run.config?.runMode ?? "execute");
      parsedSummary = {
        rawRunId,
        taskTitle,
        runMode,
        rawStatus: String(run.status ?? "unknown"),
        hasFinishedAt: Boolean(run.finishedAt || run.completedAt),
        startedAt: timestampOf({ startedAt: run.startedAt }),
        finishedAt: timestampOf({ startedAt: run.finishedAt }),
        provider: sanitizeForDisplay(run.provider ?? null),
        model: sanitizeForDisplay(run.model ?? null),
        verifiedCandidateCount,
        treeCount,
        treeIds,
        latestTreeId,
        championId,
      };
      if (cacheSig) sessionSummaryCache.set(directory, { sig: cacheSig, data: parsedSummary });
    }
    const sessionKey = sessionKeyFor(parsedSummary.rawRunId, directory, sessionsRoot);
    const active = activePaths.has(directory);
    let rawStatus = parsedSummary.rawStatus;
    if (rawStatus.toUpperCase() === "RUNNING" && !parsedSummary.hasFinishedAt && !active) {
      const activityMs = await latestDirectoryActivityMs(directory);
      if (activityMs !== null && Date.now() - activityMs > STALE_RUNNING_SESSION_MS) {
        rawStatus = "INTERRUPTED";
      }
    }
    const orderPath = path.relative(sessionsRoot, directory);
    const relFromBenchmark = directory.startsWith(BENCHMARK_DIR + path.sep)
      ? path.relative(BENCHMARK_DIR, directory)
      : null;
    const orderSegs = orderPath.split(path.sep).filter(Boolean);
    const rawSessionFolder = relFromBenchmark
      ? (relFromBenchmark.split(path.sep)[0] || "runs")
      : (orderSegs.length >= 3 ? orderSegs[0] : "runs");
    const summary = {
      sessionKey,
      sessionFolder: sanitizeForDisplay(rawSessionFolder),
      runId: sanitizeForDisplay(parsedSummary.rawRunId),
      taskTitle: parsedSummary.taskTitle,
      runMode: parsedSummary.runMode ?? "execute",
      status: sanitizeForDisplay(rawStatus),
      startedAt: parsedSummary.startedAt,
      finishedAt: parsedSummary.finishedAt,
      provider: parsedSummary.provider,
      model: parsedSummary.model,
      verifiedCandidateCount: parsedSummary.verifiedCandidateCount,
      treeCount: parsedSummary.treeCount,
      treeIds: parsedSummary.treeIds,
      latestTreeId: parsedSummary.latestTreeId,
      championId: parsedSummary.championId,
      eventsAvailable: await hasSavedEvents(directory),
    };
    const candidate = { ...summary, directory, active, orderPath };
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
  for (let i = 1; i < sessions.length; i++) {
    if (String(sessions[i].status ?? "").toUpperCase() === "RUNNING" && !sessions[i].active) {
      sessions[i].status = "INTERRUPTED";
    }
  }
  if (config.dynamicActiveSession && sessions.length > 0 && !sessions.some(session => session.active)) {
    const running = sessions.find(session => String(session.status ?? "").toUpperCase() === "RUNNING") ?? sessions[0];
    if (running) running.active = true;
  }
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
    sessionStatus: session.status,
    active: Boolean(session.active),
    journalFile: session.active ? config.journalFile : null,
    manifestFile: session.active ? config.manifestFile : null,
    accountingFile: session.active ? config.accountingFile : null,
    sourceLabel: session.active ? config.sourceLabel : null,
  };
}

function sendJson(response, status, body, method = response.req?.method ?? "GET") {
  const payload = JSON.stringify(body);
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
  if (method === "HEAD") response.end();
  else response.end(payload);
}

async function sendStatic(response, filename, contentType, method = response.req?.method ?? "GET") {
  try {
    const body = await readFile(path.join(PUBLIC, filename));
    response.writeHead(200, { "content-type": contentType, "content-length": body.length,
      "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
    if (method === "HEAD") response.end();
    else response.end(body);
  } catch {
    sendJson(response, 500, { error: "The local dashboard asset is unavailable." }, method);
  }
}

const STATIC_FILES = new Map([
  ["/", { file: "local-monitor.html", type: "text/html; charset=utf-8" }],
  ["/index.html", { file: "local-monitor.html", type: "text/html; charset=utf-8" }],
  ["/local-monitor.css", { file: "local-monitor.css", type: "text/css; charset=utf-8" }],
  ["/local-monitor.js", { file: "local-monitor.js", type: "text/javascript; charset=utf-8" }],
  ["/local-monitor-timeline.mjs", { file: "local-monitor-timeline.mjs", type: "text/javascript; charset=utf-8" }],
  ["/local-monitor-conversations.mjs", { file: "local-monitor-conversations.mjs", type: "text/javascript; charset=utf-8" }],
  ["/local-monitor-state.mjs", { file: "local-monitor-state.mjs", type: "text/javascript; charset=utf-8" }],
  ["/local-monitor-branches.mjs", { file: "local-monitor-branches.mjs", type: "text/javascript; charset=utf-8" }],
  ["/local-monitor-replay.mjs", { file: "local-monitor-replay.mjs", type: "text/javascript; charset=utf-8" }],
  ["/local-monitor-export.mjs", { file: "local-monitor-export.mjs", type: "text/javascript; charset=utf-8" }],
]);

const BENCHMARK_DIR = path.join(REPO_ROOT, "benchmarks/livecodebench-hard");
const BENCHMARK_RUNNER = path.join(BENCHMARK_DIR, "run_benchmark.mjs");
const BENCHMARK_SCOREBOARD = path.join(BENCHMARK_DIR, "runs/scoreboard.json");
const BENCHMARK_PAUSE_FLAG = path.join(BENCHMARK_DIR, "runs/.pause-after-current");

function readRequestJsonBody(request, maxBytes = 4096) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    request.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Request body too large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (err) {
        reject(err);
      }
    });
    request.on("error", reject);
  });
}

export function createLocalMonitorServer(rawConfig) {
  const config = {
    ...rawConfig,
    runDirectory: rawConfig?.runDirectory ? path.resolve(rawConfig.runDirectory) : resolveSessionsRoot(rawConfig ?? {}),
  };
  let sessionIndex = null;
  let benchmarkChild = null;
  let activeBenchmarkFolder = "runs";
  const tickets = ticketFunctions();
  const baseSessionsRoot = resolveSessionsRoot(config);
  const isInsideBenchmarkDir = baseSessionsRoot === BENCHMARK_DIR || baseSessionsRoot.startsWith(BENCHMARK_DIR + path.sep);

  function resolvePauseFlagPath(folderName = activeBenchmarkFolder) {
    if (!isInsideBenchmarkDir) return path.join(baseSessionsRoot, ".pause-after-current");
    const safe = (typeof folderName === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(folderName) && !SKIP_RUN_SUBDIRS.has(folderName))
      ? folderName
      : "runs";
    return path.join(BENCHMARK_DIR, safe, ".pause-after-current");
  }

  function resolveScoreboardPath(folderName = activeBenchmarkFolder) {
    if (!isInsideBenchmarkDir) return BENCHMARK_SCOREBOARD;
    const safe = (typeof folderName === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(folderName) && !SKIP_RUN_SUBDIRS.has(folderName))
      ? folderName
      : "runs";
    return path.join(BENCHMARK_DIR, safe, "scoreboard.json");
  }

  async function discoverSessionFolders(entries = []) {
    const folders = new Set(["runs"]);
    for (const entry of entries) {
      if (entry?.sessionFolder) folders.add(entry.sessionFolder);
    }
    if (isInsideBenchmarkDir) {
      try {
        const dirItems = await readdir(BENCHMARK_DIR, { withFileTypes: true });
        for (const item of dirItems) {
          if (item.isDirectory() && !item.name.startsWith(".") && !SKIP_RUN_SUBDIRS.has(item.name)) {
            folders.add(item.name);
          }
        }
      } catch {}
    }
    return [...folders].sort((a, b) => (a === "runs" ? -1 : b === "runs" ? 1 : a.localeCompare(b)));
  }

  async function getBenchmarkStatus(requestedFolder = null) {
    sessionIndex = await discoverSessions(config);
    const sessionFolders = await discoverSessionFolders(sessionIndex.entries);
    const anyRunningSession = sessionIndex.entries.find(s => String(s.status ?? "").toUpperCase() === "RUNNING") ?? null;
    const targetFolder = (typeof requestedFolder === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(requestedFolder) && !SKIP_RUN_SUBDIRS.has(requestedFolder))
      ? requestedFolder
      : (anyRunningSession?.sessionFolder || activeBenchmarkFolder);
    let available = false;
    try {
      available = (await lstat(BENCHMARK_RUNNER)).isFile();
    } catch {
      available = false;
    }
    const folderEntries = sessionIndex.entries.filter(s => !s.sessionFolder || s.sessionFolder === targetFolder);
    const sbState = await readOptionalJson(resolveScoreboardPath(targetFolder));
    const sb = sbState.state === "available" && sbState.value && typeof sbState.value === "object" ? sbState.value : null;
    const childRunning = Boolean(benchmarkChild && benchmarkChild.exitCode === null && !benchmarkChild.killed && activeBenchmarkFolder === targetFolder);
    const runningSession = folderEntries.find(s => String(s.status ?? "").toUpperCase() === "RUNNING") ?? null;
    const running = childRunning || Boolean(runningSession);
    const interruptedSessions = folderEntries.filter(s => String(s.status ?? "").toUpperCase() === "INTERRUPTED").length;
    const sbInterrupted = Array.isArray(sb?.results)
      ? sb.results.filter(r => String(r?.status ?? "").toUpperCase() === "INTERRUPTED" || (r?.totalRevisions ?? 0) === 0).length
      : 0;
    const interruptedCount = Math.max(interruptedSessions, sbInterrupted, Number.isSafeInteger(sb?.infraOrInterruptedTasks) ? sb.infraOrInterruptedTasks : 0);
    const totalTasks = Number.isSafeInteger(sb?.totalTasks) ? sb.totalTasks : 80;
    const completedTasks = Number.isSafeInteger(sb?.completedTasks) ? sb.completedTasks : folderEntries.length;
    const solvedTasks = Number.isSafeInteger(sb?.solvedTasks)
      ? sb.solvedTasks
      : folderEntries.filter(s => (s.verifiedCandidateCount ?? 0) > 0).length;
    const remainingTasks = Math.max(0, totalTasks - completedTasks);
    const flagPath = resolvePauseFlagPath(targetFolder);
    let pauseRequested = false;
    try {
      pauseRequested = (await lstat(flagPath)).isFile();
    } catch {
      pauseRequested = false;
    }
    return {
      available,
      running,
      pauseRequested,
      sessionFolder: targetFolder,
      sessionFolders,
      pid: childRunning ? (benchmarkChild.pid ?? null) : null,
      activeTask: sanitizeForDisplay(runningSession?.taskTitle ?? sb?.activeTask ?? null),
      totalTasks,
      completedTasks,
      solvedTasks,
      remainingTasks,
      interruptedCount,
    };
  }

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
    if (!new Set(["127.0.0.1", "::ffff:127.0.0.1", "::1"]).has(request.socket.remoteAddress) || !hostIsLoopback) {
      sendJson(response, 403, { error: "Loopback access only." }, request.method);
      return;
    }
    const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    if (pathname === "/api/benchmark/pause" && request.method === "POST") {
      try {
        const body = await readRequestJsonBody(request);
        const reqFolder = typeof body?.sessionFolder === "string" ? body.sessionFolder : activeBenchmarkFolder;
        const curStatus = await getBenchmarkStatus(reqFolder);
        const flagPath = resolvePauseFlagPath(curStatus.sessionFolder);
        const shouldPause = typeof body?.pause === "boolean" ? body.pause : !curStatus.pauseRequested;
        if (shouldPause) {
          await mkdir(path.dirname(flagPath), { recursive: true });
          await writeFile(flagPath, new Date().toISOString() + "\n", "utf8");
        } else {
          await unlink(flagPath).catch(() => {});
        }
        const nextStatus = await getBenchmarkStatus(curStatus.sessionFolder);
        return sendJson(response, 200, { pauseRequested: shouldPause, status: nextStatus }, "POST");
      } catch {
        return sendJson(response, 400, { error: "Could not update benchmark pause state." }, "POST");
      }
    }
    if (pathname === "/api/benchmark/resume" && request.method === "POST") {
      try {
        const body = await readRequestJsonBody(request);
        const reqFolder = (typeof body?.sessionFolder === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(body.sessionFolder) && !SKIP_RUN_SUBDIRS.has(body.sessionFolder))
          ? body.sessionFolder
          : activeBenchmarkFolder;
        activeBenchmarkFolder = reqFolder;
        if (isInsideBenchmarkDir) {
          await mkdir(path.join(BENCHMARK_DIR, reqFolder), { recursive: true });
        }
        const status = await getBenchmarkStatus(reqFolder);
        if (!status.available) return sendJson(response, 404, { error: "Benchmark runner not found." }, "POST");
        if (status.running) return sendJson(response, 409, { error: "Benchmark is already running.", status }, "POST");
        await unlink(resolvePauseFlagPath(reqFolder)).catch(() => {});
        const retryInterrupted = Boolean(body?.retryInterrupted);
        const runMode = ["plan", "execute", "plan-then-execute"].includes(body?.runMode) ? body.runMode : "execute";
        const dynamicTree = body?.dynamicTree !== false;
        const startIdx = Number.isSafeInteger(body?.start) && body.start >= 0 && body.start <= 79 ? body.start : 0;
        const endIdx = Number.isSafeInteger(body?.end) && body.end >= startIdx && body.end <= 79 ? body.end : 79;
        const args = [BENCHMARK_RUNNER, "--session", reqFolder, "--start", String(startIdx), "--end", String(endIdx)];
        if (retryInterrupted) args.push("--retry-interrupted");
        benchmarkChild = spawn(process.execPath, args, {
          cwd: REPO_ROOT,
          stdio: "ignore",
          env: {
            ...process.env,
            PI_SWARM_MODE: runMode,
            PI_SWARM_DYNAMIC_TREE: dynamicTree ? "1" : "0",
          },
        });
        benchmarkChild.once("exit", () => {
          benchmarkChild = null;
          sessionIndex = null;
        });
        benchmarkChild.once("error", () => {
          benchmarkChild = null;
        });
        const nextStatus = await getBenchmarkStatus();
        return sendJson(response, 200, { started: true, retryInterrupted, runMode, dynamicTree, status: nextStatus }, "POST");
      } catch {
        return sendJson(response, 400, { error: "Could not start benchmark runner." }, "POST");
      }
    }
    if (pathname === "/api/benchmark/stop" && request.method === "POST") {
      try {
        if (benchmarkChild && benchmarkChild.exitCode === null && !benchmarkChild.killed) {
          benchmarkChild.kill("SIGTERM");
          benchmarkChild = null;
        }
        const nextStatus = await getBenchmarkStatus();
        return sendJson(response, 200, { stopped: true, status: nextStatus }, "POST");
      } catch {
        return sendJson(response, 400, { error: "Could not stop benchmark runner." }, "POST");
      }
    }
    if (pathname === "/api/swarm/launch" && request.method === "POST") {
      try {
        const body = await readRequestJsonBody(request, 16_384);
        const reqFolder = (typeof body?.sessionFolder === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(body.sessionFolder) && !SKIP_RUN_SUBDIRS.has(body.sessionFolder))
          ? body.sessionFolder
          : activeBenchmarkFolder;
        activeBenchmarkFolder = reqFolder;
        const runMode = ["plan", "execute", "plan-then-execute"].includes(body?.runMode) ? body.runMode : "plan";
        const dynamicTree = body?.dynamicTree !== false;
        const taskPrompt = String(body?.taskPrompt ?? "").trim();
        if (!taskPrompt) return sendJson(response, 400, { error: "Task prompt is required." }, "POST");
        const rawSlug = String(body?.taskName || `TASK_${Date.now()}`).trim().replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 48) || `TASK_${Date.now()}`;
        const targetRoot = isInsideBenchmarkDir ? path.join(BENCHMARK_DIR, reqFolder) : baseSessionsRoot;
        const taskContainerDir = path.join(targetRoot, rawSlug);
        const wsDir = path.join(taskContainerDir, "workspace");
        const outDir = path.join(taskContainerDir, "out");
        await mkdir(wsDir, { recursive: true });
        await writeFile(path.join(wsDir, "task.md"), `# ${rawSlug}\n\n${taskPrompt}\n`, "utf8");
        const swarmArgs = [
          path.join(REPO_ROOT, "pi_swarm.mjs"),
          "--mode", runMode,
          ...(dynamicTree ? ["--dynamic-tree"] : []),
          wsDir,
          outDir,
          `# ${rawSlug}\n\n${taskPrompt}`,
        ];
        benchmarkChild = spawn(process.execPath, swarmArgs, {
          cwd: REPO_ROOT,
          stdio: "ignore",
          env: {
            ...process.env,
            PI_SWARM_MODE: runMode,
            PI_SWARM_DYNAMIC_TREE: dynamicTree ? "1" : "0",
            PI_SWARM_NIM_REQUESTS_PER_MINUTE: process.env.PI_SWARM_NIM_REQUESTS_PER_MINUTE ?? "40",
            PI_SWARM_NIM_MIN_SPACING_MS: process.env.PI_SWARM_NIM_MIN_SPACING_MS ?? "1500",
            PI_SWARM_NIM_MAX_INFLIGHT: process.env.PI_SWARM_NIM_MAX_INFLIGHT ?? "2",
            PI_SWARM_NIM_MAX_429_RETRIES: process.env.PI_SWARM_NIM_MAX_429_RETRIES ?? "12",
            PI_SWARM_NIM_BACKOFF_BASE_MS: process.env.PI_SWARM_NIM_BACKOFF_BASE_MS ?? "3000",
            PI_SWARM_NIM_WINDOW_PATH: process.env.PI_SWARM_NIM_WINDOW_PATH ?? "/tmp/pi-swarm-nim-window-lcb.json",
            PI_SWARM_EXPERIENCE_LIBRARY: path.join(targetRoot, "library"),
          },
        });
        benchmarkChild.once("exit", () => {
          benchmarkChild = null;
          sessionIndex = null;
        });
        benchmarkChild.once("error", () => {
          benchmarkChild = null;
        });
        const nextStatus = await getBenchmarkStatus(reqFolder);
        return sendJson(response, 200, { started: true, slug: rawSlug, runMode, dynamicTree, status: nextStatus }, "POST");
      } catch {
        return sendJson(response, 400, { error: "Could not launch custom swarm task." }, "POST");
      }
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      sendJson(response, 405, { error: "Read-only endpoint." });
      return;
    }
    if (pathname === "/api/health") {
      return sendJson(response, 200, {
        status: "ok",
        mode: config.mode,
        uptimeSec: Math.round(process.uptime()),
      }, request.method);
    }
    if (pathname === "/api/benchmark/status") {
      try {
        const queryFolder = new URL(request.url ?? "/", "http://127.0.0.1").searchParams.get("sessionFolder");
        return sendJson(response, 200, await getBenchmarkStatus(queryFolder));
      } catch {
        return sendJson(response, 500, { error: "Could not read benchmark status." });
      }
    }
    const staticAsset = STATIC_FILES.get(pathname);
    if (staticAsset) {
      return sendStatic(response, staticAsset.file, staticAsset.type, request.method);
    }
    if (pathname === "/api/conversation" || pathname === "/api/conversation-detail" || pathname === "/api/conversation-scopes") {
      try {
        const query = new URL(request.url ?? "/", "http://127.0.0.1").searchParams;
        const sessionKey = query.get("sessionKey");
        let selectedConfig = config;
        if (sessionKey !== null) {
          sessionIndex ??= await discoverSessions(config);
          let session = sessionIndex.entries.find(entry => entry.sessionKey === sessionKey);
          if (!session) {
            sessionIndex = await discoverSessions(config);
            session = sessionIndex.entries.find(entry => entry.sessionKey === sessionKey);
          }
          if (!session) return sendJson(response, 404, { error: "Saved session not found." });
          selectedConfig = configForSession(config, session);
        }
        if (pathname === "/api/conversation-scopes") {
          const cursor = query.has("cursor") ? tickets.read(query.get("cursor")) : null;
          return sendJson(response, 200, await readConversationScopes(selectedConfig, cursor, tickets.issue));
        }
        if (pathname === "/api/conversation") {
          const context = query.get("context");
          if (!/^[a-f0-9]{64}$/.test(context ?? "")) throw new Error("Invalid history context.");
          const cursor = query.has("cursor") ? tickets.read(query.get("cursor")) : null;
          const page = await readConversationPage(selectedConfig, context, cursor, tickets.issue);
          return sendJson(response, 200, { ...page, previewLimits: { stringChars: MAX_STRING_CHARS, arrayEntries: 100 },
            sourceLimits: { snapshotBytes: MAX_JSON_BYTES, logBytesPerPage: MAX_LOG_BYTES, rowBytes: MAX_ROW_BYTES } });
        }
        const descriptor = tickets.read(query.get("record"));
        const rawOffset = query.get("offset") ?? "0";
        if (!/^\d{1,10}$/.test(rawOffset)) throw new Error("Invalid detail offset.");
        const detail = await readConversationDetail(selectedConfig, descriptor, Number(rawOffset));
        return sendJson(response, detail.status, detail.body);
      } catch (error) {
        if (error?.code === "HISTORY_STALE_SOURCE") return sendJson(response, 409, { error: "Saved source changed; refresh recorded history or restart the saved context scan." });
        return sendJson(response, 400, { error: "Recorded history reference is invalid or unavailable." });
      }
    }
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
        let session = sessionIndex.entries.find(entry => entry.sessionKey === sessionKey);
        if (!session) {
          sessionIndex = await discoverSessions(config);
          session = sessionIndex.entries.find(entry => entry.sessionKey === sessionKey);
        }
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
    if (index === 0 && !flag.startsWith("--") && !options.runDirectory) {
      options.runDirectory = flag;
      continue;
    }
    const key = flags.get(flag);
    if (!key || !argv[index + 1] || argv[index + 1].startsWith("--")) throw new Error("Invalid local monitor arguments.");
    options[key] = argv[++index];
  }
  if (!["replay", "live-tail"].includes(options.mode)) throw new Error("Invalid local monitor arguments.");
  options.port = Number(options.port);
  if (!Number.isSafeInteger(options.port) || options.port < 1 || options.port > 65535) throw new Error("Invalid local monitor arguments.");
  if (options.runDirectory && path.basename(options.runDirectory) === "run.json") {
    options.runDirectory = path.dirname(options.runDirectory);
  }
  for (const key of ["runDirectory", "sessionsRoot", "journalFile", "manifestFile", "accountingFile"]) {
    if (options[key]) options[key] = path.resolve(options[key]);
  }
  return options;
}

export async function resolveMonitorConfig(options) {
  if (options.runDirectory) return options;
  const discovered = await discoverSessions({ ...options, dynamicActiveSession: true });
  return {
    ...options,
    dynamicActiveSession: true,
    runDirectory: discovered.entries[0]?.directory ?? resolveSessionsRoot(options),
  };
}

export async function startLocalMonitorCli(argv = process.argv.slice(2)) {
  let config;
  try { config = await resolveMonitorConfig(parseArgs(argv)); }
  catch {
    console.error("Usage: node pi_swarm.mjs --monitor [--run <run-dir>] [--sessions-root <reports-dir>] [--journal <file>] [--manifest <file>] [--accounting <file>] [--source-label <label>] [--mode replay|live-tail] [--port 4173]");
    process.exitCode = 2;
    return null;
  }
  const server = createLocalMonitorServer(config);
  const gracefulClose = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.once("SIGINT", gracefulClose);
  process.once("SIGTERM", gracefulClose);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, "127.0.0.1", () => {
      console.log(`Pi Swarm local monitor listening at http://127.0.0.1:${config.port}/ (${config.mode})`);
      resolve();
    });
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await startLocalMonitorCli();


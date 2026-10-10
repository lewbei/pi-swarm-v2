import { AsyncLocalStorage } from "node:async_hooks";
import { constants } from "node:fs";
import { access, lstat, mkdir, open, opendir, readFile, readdir, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { Worker } from "node:worker_threads";

const BLOCKED_NAMES = new Set([
  ".git", ".svn", ".hg", ".pi", ".codex", ".testguard", "node_modules",
  ".ssh", ".aws", ".azure", ".docker", ".kube", ".gnupg", ".npmrc", ".netrc", ".git-credentials",
  "auth.json", "credentials", "credentials.json", "credential.json",
  "id_rsa", "id_ed25519", "id_ecdsa", "id_dsa", "token.json", "access_token", "refresh_token",
  "service-account.json", "service_account.json",
]);
const MAX_SEARCH_OUTPUT_BYTES = 200_000;
const MAX_SEARCH_PATTERN_CHARS = 1024;
const MAX_SEARCH_FILES = 1024;
const MAX_SEARCH_ENTRIES = 5000;
const MAX_SEARCH_FILE_BYTES = 2 * 1024 * 1024;
const MAX_SEARCH_TOTAL_BYTES = 16 * 1024 * 1024;
const MAX_IGNORE_FILE_BYTES = 64 * 1024;
const MAX_SEARCH_DURATION_MS = 5000;
const MAX_REGEX_TASK_MS = 1000;
const MAX_SEARCH_MATCHES = 1000;
const MAX_SEARCH_CONTEXT_LINES = 100;
const MAX_FIND_RESULTS = 1000;

const REGEX_MATCH_WORKER_SOURCE = String.raw`
const { parentPort } = require("node:worker_threads");
parentPort.on("message", ({ id, source, flags, text, maxMatches }) => {
  try {
    const expression = new RegExp(source, flags);
    const lines = text.split(/\r\n|\n|\r/);
    const indices = [];
    for (let index = 0; index < lines.length; index++) {
      expression.lastIndex = 0;
      if (expression.test(lines[index])) {
        indices.push(index);
        if (indices.length >= maxMatches) break;
      }
    }
    parentPort.postMessage({ id, indices });
  } catch (error) {
    parentPort.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
`;

function searchLimitError(reason) {
  const error = new Error(`Search stopped: ${reason}; no partial results returned.`);
  error.code = "PI_SWARM_SEARCH_LIMIT";
  return error;
}

function abortSearchError() {
  const error = new Error("Operation aborted");
  error.code = "ABORT_ERR";
  return error;
}

function createSearchBudget(signal) {
  const deadline = performance.now() + MAX_SEARCH_DURATION_MS;
  let entries = 0;
  let files = 0;
  let bytes = 0;
  return {
    check() {
      if (signal?.aborted) throw abortSearchError();
      if (performance.now() >= deadline) throw searchLimitError(`the ${MAX_SEARCH_DURATION_MS} ms time limit was reached`);
    },
    addEntry(isDirectory) {
      this.check();
      entries++;
      if (entries > MAX_SEARCH_ENTRIES) throw searchLimitError(`the ${MAX_SEARCH_ENTRIES} entry limit was reached`);
      if (!isDirectory) {
        files++;
        if (files > MAX_SEARCH_FILES) throw searchLimitError(`the ${MAX_SEARCH_FILES} file limit was reached`);
      }
    },
    addBytes(amount) {
      this.check();
      if (bytes + amount > MAX_SEARCH_TOTAL_BYTES) {
        throw searchLimitError(`the ${MAX_SEARCH_TOTAL_BYTES} byte total-read limit was reached`);
      }
      bytes += amount;
    },
    remainingBytes() {
      this.check();
      return MAX_SEARCH_TOTAL_BYTES - bytes;
    },
    remainingMs() {
      this.check();
      return Math.max(1, deadline - performance.now());
    },
  };
}

async function readBoundedFile(filePath, maxBytes, budget) {
  let handle;
  try {
    budget.check();
    const noFollow = constants.O_NOFOLLOW || 0;
    handle = await open(filePath, constants.O_RDONLY | noFollow);
    budget.check();
    const info = await handle.stat();
    if (!info.isFile()) throw new Error("Search input is no longer a regular file");
    if (info.size > maxBytes) throw searchLimitError(`a file exceeded the ${maxBytes} byte per-file limit`);
    const remainingBytes = budget.remainingBytes();
    if (info.size > remainingBytes) {
      throw searchLimitError(`the ${MAX_SEARCH_TOTAL_BYTES} byte total-read limit would be exceeded`);
    }
    const allowedBytes = Math.min(maxBytes, remainingBytes);
    const buffer = Buffer.alloc(allowedBytes + 1);
    let bytesRead = 0;
    while (bytesRead < buffer.length) {
      budget.check();
      const requestBytes = Math.min(64 * 1024, buffer.length - bytesRead);
      const result = await handle.read(buffer, bytesRead, requestBytes, bytesRead);
      budget.check();
      if (!result.bytesRead) break;
      bytesRead += result.bytesRead;
      if (bytesRead > maxBytes) throw searchLimitError(`a file exceeded the ${maxBytes} byte per-file limit`);
      if (bytesRead > allowedBytes) {
        throw searchLimitError(`the ${MAX_SEARCH_TOTAL_BYTES} byte total-read limit was reached`);
      }
    }
    budget.addBytes(bytesRead);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle?.close().catch(() => {});
  }
}

function createRegexMatcher(source, flags, budget, signal) {
  const worker = new Worker(REGEX_MATCH_WORKER_SOURCE, { eval: true });
  let closed = false;
  let termination = null;
  let requestId = 0;
  let pending = null;

  const settle = (error, indices) => {
    if (!pending) return;
    const current = pending;
    pending = null;
    clearTimeout(current.timer);
    signal?.removeEventListener("abort", current.onAbort);
    if (error) current.reject(error);
    else current.resolve(indices);
  };
  const onMessage = message => {
    if (!pending || message?.id !== pending.id) return;
    if (message.error) {
      settle(new Error("Invalid grep regular expression"));
      return;
    }
    try {
      budget.check();
      settle(null, message.indices);
    } catch (error) {
      settle(error);
    }
  };
  const onError = error => settle(error);
  const onExit = code => {
    if (!closed && pending) settle(new Error(`Search worker exited unexpectedly (${code})`));
  };
  worker.on("message", onMessage);
  worker.on("error", onError);
  worker.on("exit", onExit);

  const terminate = () => {
    if (!termination) {
      closed = true;
      termination = worker.terminate().catch(() => {});
    }
    return termination;
  };
  return {
    match(text, maxMatches) {
      budget.check();
      if (closed) throw new Error("Search worker is no longer available");
      return new Promise((resolve, reject) => {
        const id = ++requestId;
        const timeoutMs = Math.max(1, Math.min(MAX_REGEX_TASK_MS, budget.remainingMs()));
        const onAbort = () => {
          settle(abortSearchError());
          void terminate();
        };
        const timer = setTimeout(() => {
          settle(searchLimitError(`the ${MAX_REGEX_TASK_MS} ms regular-expression time limit was reached`));
          void terminate();
        }, timeoutMs);
        pending = { id, resolve, reject, timer, onAbort };
        signal?.addEventListener("abort", onAbort, { once: true });
        if (signal?.aborted) {
          onAbort();
          return;
        }
        try { worker.postMessage({ id, source, flags, text, maxMatches }); }
        catch (error) { settle(error); }
      });
    },
    async close() {
      if (pending) settle(abortSearchError());
      await terminate();
      worker.removeListener("message", onMessage);
      worker.removeListener("error", onError);
      worker.removeListener("exit", onExit);
    },
  };
}

function within(parent, child) {
  const relative = path.relative(parent, child);
  return relative === "" || (relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative));
}

function denied() {
  return new Error("File access denied by the assigned-workspace boundary");
}

function isWindowsAbsolute(input) {
  return /^[a-z]:[\\/]/i.test(input) || /^\\\\/.test(input);
}

function containsTraversal(input) {
  return input.split(/[\\/]+/).some(part => part === "..");
}

function isBlockedName(name) {
  const lower = name.toLowerCase();
  return BLOCKED_NAMES.has(lower)
    || /^\.env(?:\.|$)/i.test(name)
    || /^(?:auth|credential|credentials)(?:\.[^.]+)?$/i.test(name)
    || /^(?:id_rsa|id_ed25519|id_ecdsa|id_dsa)(?:\.pub)?$/i.test(name)
    || /\.(?:pem|key)$/i.test(name);
}

function hasBlockedComponent(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative.split(path.sep).some(isBlockedName);
}

function toGlobRegex(pattern) {
  let source = "^";
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i];
    if (char === "*" && pattern[i + 1] === "*") {
      i++;
      if (pattern[i + 1] === "/") {
        source += "(?:.*/)?";
        i++;
      } else {
        source += ".*";
      }
    } else if (char === "*") {
      source += "[^/]*";
    } else if (char === "?") {
      source += "[^/]";
    } else if (char === "[") {
      const end = pattern.indexOf("]", i + 1);
      if (end > i + 1) {
        let characterClass = pattern.slice(i + 1, end);
        if (characterClass.startsWith("!")) characterClass = "^" + characterClass.slice(1);
        source += "[" + characterClass.replaceAll("\\", "\\\\") + "]";
        i = end;
      } else {
        source += "\\[";
      }
    } else {
      source += char.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
    }
  }
  return new RegExp(source + "$");
}

function assertSearchPattern(pattern) {
  if (typeof pattern !== "string" || pattern.includes("\0") || pattern.startsWith("/")
      || isWindowsAbsolute(pattern) || containsTraversal(pattern)) throw denied();
}

function matchesGlob(relativePath, pattern) {
  const normalizedPattern = pattern.replaceAll("\\", "/");
  const candidate = normalizedPattern.includes("/")
    ? relativePath
    : path.posix.basename(relativePath);
  return toGlobRegex(normalizedPattern).test(candidate);
}

function parseIgnoreRules(contents, base) {
  const rules = [];
  for (const sourceLine of contents.split(/\r\n|\n|\r/)) {
    let line = sourceLine.trimEnd();
    if (!line || line.startsWith("#")) continue;
    let negated = false;
    if (line.startsWith("\\#") || line.startsWith("\\!")) line = line.slice(1);
    else if (line.startsWith("!")) {
      negated = true;
      line = line.slice(1);
    }
    if (!line || containsTraversal(line)) continue;
    const directoryOnly = line.endsWith("/");
    const anchored = line.startsWith("/");
    line = line.replace(/^\//, "").replace(/\/$/, "");
    if (!line) continue;
    if (line.length > MAX_SEARCH_PATTERN_CHARS) {
      throw searchLimitError(`a .gitignore pattern exceeded the ${MAX_SEARCH_PATTERN_CHARS} character limit`);
    }
    rules.push({ base, pattern: line.replaceAll("\\", "/"), directoryOnly, negated, anchored });
  }
  return rules;
}

function ignoreRuleMatches(rule, relativePath, isDirectory) {
  if (rule.base && relativePath !== rule.base && !relativePath.startsWith(rule.base + "/")) return false;
  const local = rule.base ? relativePath.slice(rule.base.length).replace(/^\//, "") : relativePath;
  if (!local) return false;
  if (rule.directoryOnly) {
    const parts = local.split("/");
    const directoryParts = isDirectory ? parts.length : parts.length - 1;
    for (let length = 1; length <= directoryParts; length++) {
      const candidate = parts.slice(0, length).join("/");
      if (rule.anchored ? toGlobRegex(rule.pattern).test(candidate) : matchesGlob(candidate, rule.pattern)) return true;
    }
    return false;
  }
  if (rule.anchored) return toGlobRegex(rule.pattern).test(local);
  if (rule.pattern.includes("/")) return matchesGlob(local, rule.pattern);
  return local.split("/").some(part => matchesGlob(part, rule.pattern));
}

function isIgnored(rules, relativePath, isDirectory) {
  let ignored = false;
  for (const rule of rules) {
    if (ignoreRuleMatches(rule, relativePath, isDirectory)) ignored = !rule.negated;
  }
  return ignored;
}

class FileAccessPolicy {
  constructor(workspaceRoot, readOnlyRoots, workerWritable) {
    this.workspaceRoot = workspaceRoot;
    this.readOnlyRoots = readOnlyRoots;
    this.workerWritable = workerWritable;
  }

  #lexicalRoot(candidate, write) {
    if (write) {
      if (!this.workerWritable) throw denied();
      if (this.readOnlyRoots.some(root => within(root, candidate))) throw denied();
      if (!within(this.workspaceRoot, candidate)) throw denied();
      return this.workspaceRoot;
    }
    const roots = [this.workspaceRoot, ...this.readOnlyRoots]
      .sort((a, b) => b.length - a.length);
    return roots.find(root => within(root, candidate)) || null;
  }

  #physicalRoot(candidate, write) {
    if (write) {
      if (!this.workerWritable || !within(this.workspaceRoot, candidate)
          || this.readOnlyRoots.some(root => within(root, candidate))) return null;
      return this.workspaceRoot;
    }
    const roots = [this.workspaceRoot, ...this.readOnlyRoots]
      .sort((a, b) => b.length - a.length);
    return roots.find(root => within(root, candidate)) || null;
  }

  scopeRoot(candidate) {
    return [this.workspaceRoot, ...this.readOnlyRoots]
      .filter(root => within(root, candidate))
      .sort((a, b) => b.length - a.length)[0] || null;
  }

  async authorize(input, { write = false, cwd = this.workspaceRoot } = {}) {
    if (typeof input !== "string" || input.length === 0 || input.includes("\0")
        || input.startsWith("~") || isWindowsAbsolute(input) || containsTraversal(input)) throw denied();
    const lexicalPath = path.resolve(cwd, input);
    const lexicalRoot = this.#lexicalRoot(lexicalPath, write);
    if (!lexicalRoot || hasBlockedComponent(lexicalRoot, lexicalPath)) throw denied();

    // Resolve the existing prefix so missing-file writes remain safe through symlink parents.
    let current = lexicalPath;
    const suffix = [];
    while (true) {
      let info;
      try {
        info = await lstat(current);
      } catch (error) {
        if (error?.code !== "ENOENT") throw denied();
        const parent = path.dirname(current);
        if (parent === current) throw denied();
        suffix.unshift(path.basename(current));
        current = parent;
        continue;
      }

      let resolved;
      try {
        resolved = await realpath(current);
      } catch {
        // Includes dangling symlinks: they cannot be treated as a safe new-file parent.
        throw denied();
      }
      if (suffix.length && !(await stat(resolved)).isDirectory()) throw denied();
      const physicalPath = path.resolve(resolved, ...suffix);
      const physicalRoot = this.#physicalRoot(physicalPath, write);
      if (!physicalRoot || hasBlockedComponent(physicalRoot, physicalPath)) throw denied();
      return physicalPath;
    }
  }
}

async function createPolicy({ workspaceRoot, readOnlyInputs, role }) {
  const workspace = await realpath(path.resolve(workspaceRoot));
  if (!(await stat(workspace)).isDirectory()) throw new Error("Assigned workspace must be a directory");
  const readOnlyRoots = [];
  for (const inputRoot of readOnlyInputs) {
    const resolved = await realpath(path.resolve(inputRoot));
    if (!(await stat(resolved)).isDirectory()) throw new Error("Read-only file inputs must be directories");
    if (resolved !== workspace && !readOnlyRoots.includes(resolved)) readOnlyRoots.push(resolved);
  }
  return new FileAccessPolicy(workspace, readOnlyRoots, role === "worker");
}

function wrapPathTool(definition, policy, { write = false } = {}) {
  const execute = definition.execute;
  definition.execute = async (toolCallId, params, signal, onUpdate, ctx) => {
    const input = params?.path ?? ".";
    await policy.authorize(input, { write });
    return execute(toolCallId, params, signal, onUpdate, ctx);
  };
  return definition;
}

function safeReadOperations(policy, sdk) {
  const checked = async (filePath, write = false) => policy.authorize(filePath, { write });
  return {
    access: async filePath => access(await checked(filePath), constants.R_OK),
    readFile: async filePath => readFile(await checked(filePath)),
    detectImageMimeType: typeof sdk.detectSupportedImageMimeTypeFromFile === "function"
      ? async filePath => sdk.detectSupportedImageMimeTypeFromFile(await checked(filePath))
      : undefined,
  };
}

function safeEditOperations(policy) {
  return {
    access: async filePath => access(await policy.authorize(filePath, { write: true }), constants.R_OK | constants.W_OK),
    readFile: async filePath => readFile(await policy.authorize(filePath, { write: true })),
    writeFile: async (filePath, content) => writeFile(await policy.authorize(filePath, { write: true }), content, "utf8"),
  };
}

function safeWriteOperations(policy) {
  return {
    mkdir: async directory => mkdir(await policy.authorize(directory, { write: true }), { recursive: true }),
    writeFile: async (filePath, content) => writeFile(await policy.authorize(filePath, { write: true }), content, "utf8"),
  };
}

function safeExists(policy) {
  return async absolutePath => {
    const safePath = await policy.authorize(absolutePath);
    try {
      await lstat(safePath);
      return true;
    } catch (error) {
      if (error?.code === "ENOENT") return false;
      throw error;
    }
  };
}

function safeFindOperations(policy) {
  const signalContext = new AsyncLocalStorage();
  return {
    withSignal: (signal, operation) => signalContext.run(signal, operation),
    exists: safeExists(policy),
    glob: async (pattern, searchRoot, options = {}) => {
      assertSearchPattern(pattern);
      if (pattern.length > MAX_SEARCH_PATTERN_CHARS) {
        throw searchLimitError(`a find pattern exceeded the ${MAX_SEARCH_PATTERN_CHARS} character limit`);
      }
      const signal = signalContext.getStore();
      const budget = createSearchBudget(signal);
      const safeRoot = await policy.authorize(searchRoot);
      const ignore = options.ignore ?? [];
      if (!Array.isArray(ignore)) throw new Error("Invalid find ignore patterns");
      for (const globPattern of ignore) {
        assertSearchPattern(globPattern);
        if (globPattern.length > MAX_SEARCH_PATTERN_CHARS) {
          throw searchLimitError(`a find ignore pattern exceeded the ${MAX_SEARCH_PATTERN_CHARS} character limit`);
        }
      }
      const requestedLimit = Number.isFinite(options.limit) ? Math.floor(options.limit) : MAX_FIND_RESULTS;
      const maxResults = Math.max(1, requestedLimit);
      if (maxResults > MAX_FIND_RESULTS) {
        throw searchLimitError(`the ${MAX_FIND_RESULTS} result limit was exceeded`);
      }
      const results = [];
      for await (const entry of walkEntries(policy, safeRoot, budget)) {
        budget.check();
        if (entry.isDirectory) continue;
        const relative = path.relative(safeRoot, entry.path).split(path.sep).join("/");
        if (ignore.some(globPattern => matchesGlob(relative, globPattern))) continue;
        if (!matchesGlob(relative, pattern)) continue;
        results.push(relative);
        if (results.length >= maxResults) break;
      }
      return results;
    },
  };
}

function safeLsOperations(policy) {
  return {
    exists: safeExists(policy),
    stat: async absolutePath => stat(await policy.authorize(absolutePath)),
    readdir: async absolutePath => readdir(await policy.authorize(absolutePath)),
  };
}

async function* walkEntries(policy, startPath, budget) {
  const root = await policy.authorize(startPath);
  const scopeRoot = policy.scopeRoot(root);
  if (!scopeRoot) throw denied();
  const rootInfo = await stat(root);
  budget.check();
  if (!rootInfo.isDirectory()) {
    budget.addEntry(false);
    yield { path: root, isDirectory: false };
    return;
  }
  const loadDirectoryRules = async (directory, inheritedRules) => {
    budget.check();
    const ignorePath = path.join(directory, ".gitignore");
    let safeIgnorePath;
    let ignoreInfo;
    try {
      safeIgnorePath = await policy.authorize(ignorePath);
      ignoreInfo = await lstat(safeIgnorePath);
    } catch {
      // A missing or inaccessible ignore file does not widen file access beyond this workspace.
      return inheritedRules;
    }
    if (!ignoreInfo.isFile()) return inheritedRules;
    let bytes;
    try { bytes = await readBoundedFile(safeIgnorePath, MAX_IGNORE_FILE_BYTES, budget); }
    catch (error) {
      if (error?.code === "ENOENT" || error?.code === "EACCES" || error?.code === "EPERM") return inheritedRules;
      throw error;
    }
    const base = path.relative(scopeRoot, directory).split(path.sep).join("/");
    return [...inheritedRules, ...parseIgnoreRules(bytes.toString("utf8"), base)];
  };
  const walk = async function* (directory, inheritedRules) {
    budget.check();
    const rules = await loadDirectoryRules(directory, inheritedRules);
    budget.check();
    const directoryHandle = await opendir(directory);
    try {
      budget.check();
      for await (const entry of directoryHandle) {
        budget.addEntry(entry.isDirectory());
        const candidate = path.join(directory, entry.name);
        if (isBlockedName(entry.name) || entry.isSymbolicLink()) continue;
        let safePath;
        try {
          safePath = await policy.authorize(candidate);
        } catch {
          continue;
        }
        const info = await lstat(safePath);
        budget.check();
        if (info.isSymbolicLink()) continue;
        const relative = path.relative(scopeRoot, safePath).split(path.sep).join("/");
        if (isIgnored(rules, relative, info.isDirectory())) continue;
        if (info.isDirectory()) {
          yield { path: safePath, isDirectory: true };
          yield* walk(safePath, rules);
        } else if (info.isFile()) {
          yield { path: safePath, isDirectory: false };
        }
      }
      budget.check();
    } finally {
      await directoryHandle.close().catch(() => {});
    }
  };
  const ancestors = [];
  for (let parent = path.dirname(root); within(scopeRoot, parent); parent = path.dirname(parent)) {
    budget.check();
    ancestors.unshift(parent);
    if (parent === scopeRoot) break;
  }
  let inheritedRules = [];
  for (const ancestor of ancestors) inheritedRules = await loadDirectoryRules(ancestor, inheritedRules);
  yield* walk(root, inheritedRules);
}

function escapeRegexLiteral(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function* singleFileEntry(filePath, budget) {
  budget.addEntry(false);
  yield { path: filePath, isDirectory: false };
}

function makeSafeGrepDefinition(definition, policy) {
  definition.execute = async (_toolCallId, params, signal) => {
    const { pattern, path: requestedPath = ".", glob, ignoreCase, literal, context, limit } = params;
    if (typeof pattern !== "string" || pattern.includes("\0")) throw new Error("Invalid grep pattern");
    if (pattern.length > MAX_SEARCH_PATTERN_CHARS) {
      throw searchLimitError(`a grep pattern exceeded the ${MAX_SEARCH_PATTERN_CHARS} character limit`);
    }
    if (glob !== undefined) {
      assertSearchPattern(glob);
      if (glob.length > MAX_SEARCH_PATTERN_CHARS) {
        throw searchLimitError(`a grep file glob exceeded the ${MAX_SEARCH_PATTERN_CHARS} character limit`);
      }
    }
    const budget = createSearchBudget(signal);
    budget.check();
    const searchPath = await policy.authorize(requestedPath);
    const searchInfo = await stat(searchPath);
    budget.check();
    if (!searchInfo.isDirectory() && !searchInfo.isFile()) throw denied();
    const source = literal ? escapeRegexLiteral(pattern) : pattern;
    const flags = ignoreCase ? "i" : "";
    let expression;
    try {
      expression = new RegExp(source, flags);
    } catch {
      throw new Error("Invalid grep regular expression");
    }
    const maxMatches = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 100;
    const contextLines = Number.isFinite(context) ? Math.max(0, Math.floor(context)) : 0;
    if (maxMatches > MAX_SEARCH_MATCHES) {
      throw searchLimitError(`the ${MAX_SEARCH_MATCHES} match limit was exceeded`);
    }
    if (contextLines > MAX_SEARCH_CONTEXT_LINES) {
      throw searchLimitError(`the ${MAX_SEARCH_CONTEXT_LINES} context-line limit was exceeded`);
    }
    let matches = 0;
    let outputBytes = 0;
    let outputLimitReached = false;
    const output = [];
    const matcher = createRegexMatcher(source, flags, budget, signal);
    const entries = searchInfo.isDirectory()
      ? walkEntries(policy, searchPath, budget)
      : singleFileEntry(searchPath, budget);
    try {
      for await (const file of entries) {
        budget.check();
        if (file.isDirectory) continue;
        const relative = searchInfo.isDirectory()
          ? path.relative(searchPath, file.path).split(path.sep).join("/")
          : path.basename(file.path);
        if (glob && !matchesGlob(relative, glob)) continue;
        const safeFile = await policy.authorize(file.path);
        const contents = await readBoundedFile(safeFile, MAX_SEARCH_FILE_BYTES, budget);
        const content = contents.toString("utf8");
        const lines = content.split(/\r\n|\n|\r/);
        const matched = await matcher.match(content, maxMatches - matches);
        matches += matched.length;
        const selected = new Set();
        for (const index of matched) {
          for (let current = Math.max(0, index - contextLines);
            current <= Math.min(lines.length - 1, index + contextLines); current++) selected.add(current);
        }
        for (const index of [...selected].sort((a, b) => a - b)) {
          budget.check();
          const isMatch = matched.includes(index);
          const row = `${relative}${isMatch ? ":" : "-"}${index + 1}${isMatch ? ": " : "- "}${lines[index]}`;
          const bytes = Buffer.byteLength(row) + 1;
          if (outputBytes + bytes > MAX_SEARCH_OUTPUT_BYTES) {
            outputLimitReached = true;
            break;
          }
          output.push(row);
          outputBytes += bytes;
        }
        if (outputLimitReached || matches >= maxMatches) break;
      }
    } finally { await matcher.close(); }
    const text = output.join("\n") || "No matches found";
    const details = outputLimitReached ? { outputLimitReached: true } : undefined;
    return { content: [{ type: "text", text }], details };
  };
  return wrapPathTool(definition, policy);
}

/**
 * Create SDK-native file tool definitions whose paths stay inside one assigned workspace
 * or an explicitly configured read-only input. This is application-level containment,
 * not an operating-system sandbox; another process can still race path checks.
 */
export async function createScopedFileToolDefinitions(sdk, {
  workspaceRoot,
  role,
  readOnlyInputs = [],
} = {}) {
  if (!sdk || !["planner", "worker"].includes(role) || typeof workspaceRoot !== "string") {
    throw new TypeError("A Pi SDK, assigned workspace, and planner/worker role are required");
  }
  const policy = await createPolicy({ workspaceRoot, readOnlyInputs, role });
  const cwd = policy.workspaceRoot;
  const definitions = [];
  const requireFactory = name => {
    const factory = sdk[name];
    if (typeof factory !== "function") throw new Error(`Installed Pi SDK is missing ${name}`);
    return factory;
  };

  definitions.push(wrapPathTool(requireFactory("createReadToolDefinition")(cwd, {
    operations: safeReadOperations(policy, sdk),
  }), policy));

  if (role === "planner") {
    definitions.push(makeSafeGrepDefinition(requireFactory("createGrepToolDefinition")(cwd), policy));
    const findOperations = safeFindOperations(policy);
    const findDefinition = requireFactory("createFindToolDefinition")(cwd, { operations: findOperations });
    const findExecute = findDefinition.execute;
    findDefinition.execute = (toolCallId, params, signal, onUpdate, ctx) =>
      findOperations.withSignal(signal, () => findExecute(toolCallId, params, signal, onUpdate, ctx));
    definitions.push(wrapPathTool(findDefinition, policy));
    definitions.push(wrapPathTool(requireFactory("createLsToolDefinition")(cwd, {
      operations: safeLsOperations(policy),
    }), policy));
  } else {
    definitions.push(wrapPathTool(requireFactory("createWriteToolDefinition")(cwd, {
      operations: safeWriteOperations(policy),
    }), policy, { write: true }));
    definitions.push(wrapPathTool(requireFactory("createEditToolDefinition")(cwd, {
      operations: safeEditOperations(policy),
    }), policy, { write: true }));
  }

  return definitions;
}

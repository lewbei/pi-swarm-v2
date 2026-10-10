import { constants } from "node:fs";
import { access, lstat, mkdir, readFile, readdir, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const BLOCKED_NAMES = new Set([
  ".git", ".svn", ".hg", ".pi", ".codex", ".testguard", "node_modules",
  ".ssh", ".aws", ".azure", ".docker", ".kube", ".gnupg", ".npmrc", ".netrc", ".git-credentials",
  "auth.json", "credentials", "credentials.json", "credential.json",
  "id_rsa", "id_ed25519", "id_ecdsa", "id_dsa", "token.json", "access_token", "refresh_token",
  "service-account.json", "service_account.json",
]);
const MAX_SEARCH_OUTPUT_BYTES = 200_000;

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
  return {
    exists: safeExists(policy),
    glob: async (pattern, searchRoot, options = {}) => {
      assertSearchPattern(pattern);
      const safeRoot = await policy.authorize(searchRoot);
      const entries = await listEntries(policy, safeRoot);
      const ignore = options.ignore || [];
      const maxResults = Math.max(1, Math.floor(options.limit ?? 1000));
      const results = [];
      for (const entry of entries) {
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

async function listEntries(policy, startPath, signal) {
  const root = await policy.authorize(startPath);
  const scopeRoot = policy.scopeRoot(root);
  if (!scopeRoot) throw denied();
  const rootInfo = await stat(root);
  if (!rootInfo.isDirectory()) return [{ path: root, isDirectory: false }];
  const entries = [];
  const loadDirectoryRules = async (directory, inheritedRules) => {
    const ignorePath = path.join(directory, ".gitignore");
    try {
      const safeIgnorePath = await policy.authorize(ignorePath);
      const ignoreInfo = await lstat(safeIgnorePath);
      if (ignoreInfo.isFile()) {
        const base = path.relative(scopeRoot, directory).split(path.sep).join("/");
        return [...inheritedRules, ...parseIgnoreRules(await readFile(safeIgnorePath, "utf8"), base)];
      }
    } catch {
      // A missing or inaccessible ignore file does not widen file access beyond this workspace.
    }
    return inheritedRules;
  };
  const walk = async (directory, inheritedRules) => {
    if (signal?.aborted) throw new Error("Operation aborted");
    const rules = await loadDirectoryRules(directory, inheritedRules);
    const names = await readdir(directory, { withFileTypes: true });
    for (const entry of names) {
      if (signal?.aborted) throw new Error("Operation aborted");
      const candidate = path.join(directory, entry.name);
      if (isBlockedName(entry.name) || entry.isSymbolicLink()) continue;
      let safePath;
      try {
        safePath = await policy.authorize(candidate);
      } catch {
        continue;
      }
      const info = await lstat(safePath);
      if (info.isSymbolicLink()) continue;
      const relative = path.relative(scopeRoot, safePath).split(path.sep).join("/");
      if (isIgnored(rules, relative, info.isDirectory())) continue;
      if (info.isDirectory()) {
        entries.push({ path: safePath, isDirectory: true });
        await walk(safePath, rules);
      } else if (info.isFile()) {
        entries.push({ path: safePath, isDirectory: false });
      }
    }
  };
  const ancestors = [];
  for (let parent = path.dirname(root); within(scopeRoot, parent); parent = path.dirname(parent)) {
    ancestors.unshift(parent);
    if (parent === scopeRoot) break;
  }
  let inheritedRules = [];
  for (const ancestor of ancestors) inheritedRules = await loadDirectoryRules(ancestor, inheritedRules);
  await walk(root, inheritedRules);
  return entries;
}

function makeSafeGrepDefinition(definition, policy) {
  definition.execute = async (_toolCallId, params, signal) => {
    const { pattern, path: requestedPath = ".", glob, ignoreCase, literal, context, limit } = params;
    if (typeof pattern !== "string" || pattern.includes("\0")) throw new Error("Invalid grep pattern");
    if (glob !== undefined) assertSearchPattern(glob);
    if (signal?.aborted) throw new Error("Operation aborted");
    const searchPath = await policy.authorize(requestedPath);
    const searchInfo = await stat(searchPath);
    if (!searchInfo.isDirectory() && !searchInfo.isFile()) throw denied();
    const allEntries = searchInfo.isDirectory()
      ? await listEntries(policy, searchPath, signal)
      : [{ path: searchPath, isDirectory: false }];
    const files = allEntries.filter(entry => !entry.isDirectory);
    let expression;
    try {
      const source = literal ? pattern.replace(/[|\\{}()[\]^$+?.]/g, "\\$&") : pattern;
      expression = new RegExp(source, ignoreCase ? "i" : "");
    } catch {
      throw new Error("Invalid grep regular expression");
    }
    const maxMatches = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 100;
    const contextLines = Number.isFinite(context) ? Math.max(0, Math.floor(context)) : 0;
    let matches = 0;
    let outputBytes = 0;
    let outputLimitReached = false;
    const output = [];

    for (const file of files) {
      if (signal?.aborted) throw new Error("Operation aborted");
      const relative = searchInfo.isDirectory()
        ? path.relative(searchPath, file.path).split(path.sep).join("/")
        : path.basename(file.path);
      if (glob && !matchesGlob(relative, glob)) continue;
      const content = await readFile(await policy.authorize(file.path), "utf8");
      const lines = content.split(/\r\n|\n|\r/);
      const matched = [];
      for (let index = 0; index < lines.length; index++) {
        expression.lastIndex = 0;
        if (expression.test(lines[index])) {
          matched.push(index);
          matches++;
          if (matches >= maxMatches) break;
        }
      }
      const selected = new Set();
      for (const index of matched) {
        for (let current = Math.max(0, index - contextLines);
          current <= Math.min(lines.length - 1, index + contextLines); current++) selected.add(current);
      }
      for (const index of [...selected].sort((a, b) => a - b)) {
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
    definitions.push(wrapPathTool(requireFactory("createFindToolDefinition")(cwd, {
      operations: safeFindOperations(policy),
    }), policy));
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

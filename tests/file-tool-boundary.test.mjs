import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { createScopedFileToolDefinitions } from "../file-tool-boundary.mjs";

const sdkEntry = process.env.PI_SWARM_REAL_SDK_MODULE;
if (!sdkEntry) throw new Error("Set PI_SWARM_REAL_SDK_MODULE to the installed Pi SDK entry.");
const sdk = await import(pathToFileURL(path.resolve(sdkEntry)).href);

function byName(definitions) {
  return new Map(definitions.map(definition => [definition.name, definition]));
}

function invoke(tool, params, cwd, signal) {
  return tool.execute("offline-boundary-test", params, signal, undefined, { cwd });
}

async function rejectsBoundary(tool, params, cwd) {
  await assert.rejects(invoke(tool, params, cwd), /assigned-workspace boundary/);
}

test("installed Pi SDK file tools stay inside each assigned workspace", { timeout: 90_000 }, async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), "pi-file-boundary-"));
  const workspace = path.join(temp, "branch-A");
  const sibling = path.join(temp, "branch-B");
  const readOnlyInput = path.join(temp, "approved-readonly-input");
  const hostHome = path.join(temp, "hosthome");
  const checker = path.join(temp, "trusted-checker");
  const internalTarget = path.join(workspace, "inside");
  const workerDefinitions = new Map();
  const plannerDefinitions = new Map();
  try {
    await Promise.all([workspace, sibling, readOnlyInput, hostHome, checker, internalTarget]
      .map(directory => mkdir(directory, { recursive: true })));
    await writeFile(path.join(workspace, "hello.txt"), "needle in assigned workspace\nsecond line\n");
    await writeFile(path.join(workspace, "inside", "seed.txt"), "in-root target\n");
    await writeFile(path.join(workspace, ".gitignore"), "ignored.txt\nignored-dir/\n/root-only.txt\n");
    await writeFile(path.join(workspace, "ignored.txt"), "ignored credential-shaped sentinel\n");
    await writeFile(path.join(workspace, "root-only.txt"), "root-only ignored\n");
    await mkdir(path.join(workspace, "nested"), { recursive: true });
    await writeFile(path.join(workspace, "nested", ".gitignore"), "nested-secret.txt\n");
    await writeFile(path.join(workspace, "nested", "nested-secret.txt"), "nested ignored sentinel\n");
    await writeFile(path.join(workspace, "nested", "root-only.txt"), "nested root-only match\n");
    await mkdir(path.join(workspace, "ignored-dir"), { recursive: true });
    await writeFile(path.join(workspace, "ignored-dir", "secret.txt"), "ignored nested sentinel\n");
    await writeFile(path.join(sibling, "private.txt"), "sibling branch secret\n");
    await writeFile(path.join(readOnlyInput, "spec.md"), "explicit readonly spec\n");
    await writeFile(path.join(hostHome, "auth.json"), "host credential\n");
    await writeFile(path.join(checker, "check.py"), "trusted checker source\n");
    await writeFile(path.join(workspace, ".env"), "workspace credential sentinel\n");
    await writeFile(path.join(workspace, "auth.json"), "workspace credential sentinel\n");
    await mkdir(path.join(workspace, ".git"), { recursive: true });
    await writeFile(path.join(workspace, ".git", "config"), "repository metadata sentinel\n");
    await symlink(sibling, path.join(workspace, "escape-dir"), "dir");
    await symlink(path.join(sibling, "private.txt"), path.join(workspace, "escape.txt"), "file");
    await symlink(internalTarget, path.join(workspace, "safe-link"), "dir");
    await symlink(readOnlyInput, path.join(workspace, "readonly-link"), "dir");

    const worker = await createScopedFileToolDefinitions(sdk, {
      workspaceRoot: workspace, role: "worker", readOnlyInputs: [readOnlyInput],
    });
    const planner = await createScopedFileToolDefinitions(sdk, {
      workspaceRoot: workspace, role: "planner", readOnlyInputs: [readOnlyInput],
    });
    for (const [name, definition] of byName(worker)) workerDefinitions.set(name, definition);
    for (const [name, definition] of byName(planner)) plannerDefinitions.set(name, definition);
    assert.deepEqual([...workerDefinitions.keys()].sort(), ["edit", "read", "write"]);
    assert.deepEqual([...plannerDefinitions.keys()].sort(), ["find", "grep", "ls", "read"]);

    await t.test("ordinary reads, search, listing, edits, and new-file writes work", async () => {
      const read = await invoke(workerDefinitions.get("read"), { path: "hello.txt" }, workspace);
      assert.match(read.content[0].text, /needle in assigned workspace/);
      const absoluteRead = await invoke(workerDefinitions.get("read"), {
        path: path.join(workspace, "hello.txt"),
      }, workspace);
      assert.match(absoluteRead.content[0].text, /second line/);
      const readOnly = await invoke(workerDefinitions.get("read"), {
        path: path.join(readOnlyInput, "spec.md"),
      }, workspace);
      assert.match(readOnly.content[0].text, /explicit readonly spec/);
      const readonlySymlink = await invoke(workerDefinitions.get("read"), {
        path: "readonly-link/spec.md",
      }, workspace);
      assert.match(readonlySymlink.content[0].text, /explicit readonly spec/);

      await invoke(workerDefinitions.get("write"), {
        path: "new/deep/created.txt", content: "new file inside assigned workspace\n",
      }, workspace);
      assert.equal(await readFile(path.join(workspace, "new/deep/created.txt"), "utf8"),
        "new file inside assigned workspace\n");
      await invoke(workerDefinitions.get("write"), {
        path: "safe-link/through-link.txt", content: "safe in-root symlink parent\n",
      }, workspace);
      assert.equal(await readFile(path.join(internalTarget, "through-link.txt"), "utf8"),
        "safe in-root symlink parent\n");
      await invoke(workerDefinitions.get("write"), {
        path: path.join(workspace, "absolute-new.txt"), content: "absolute in-root write\n",
      }, workspace);
      assert.equal(await readFile(path.join(workspace, "absolute-new.txt"), "utf8"), "absolute in-root write\n");
      await invoke(workerDefinitions.get("edit"), {
        path: "hello.txt", edits: [{ oldText: "second line", newText: "edited line" }],
      }, workspace);
      assert.match(await readFile(path.join(workspace, "hello.txt"), "utf8"), /edited line/);

      const grep = await invoke(plannerDefinitions.get("grep"), { pattern: "needle", path: "." }, workspace);
      assert.match(grep.content[0].text, /hello\.txt:1: needle/);
      const literalPattern = ".*+?^${}()|[]\\";
      await writeFile(path.join(workspace, "literal-metacharacters.txt"),
        `literal ${literalPattern} text\nliteral anything text\n`);
      const literalGrep = await invoke(plannerDefinitions.get("grep"), {
        pattern: literalPattern, literal: true, path: "literal-metacharacters.txt",
      }, workspace);
      assert.match(literalGrep.content[0].text, /literal-metacharacters\.txt:1:/);
      assert.doesNotMatch(literalGrep.content[0].text, /literal-metacharacters\.txt:2:/,
        "literal mode treats every regex metacharacter, including '*', as text");
      const find = await invoke(plannerDefinitions.get("find"), { pattern: "**/*.txt", path: "." }, workspace);
      assert.match(find.content[0].text, /hello\.txt/);
      const ls = await invoke(plannerDefinitions.get("ls"), { path: "." }, workspace);
      assert.match(ls.content[0].text, /hello\.txt/);
      assert.doesNotMatch(ls.content[0].text, /(?:^|\n)(?:\.git(?:\/|$)|\.env(?:\/|$)|auth\.json(?:\/|$))/);
    });

    await t.test("find and grep stop explicitly at the file-count bound", async () => {
      const manyFiles = path.join(workspace, "many-files");
      try {
        await mkdir(manyFiles);
        for (let index = 0; index <= 1024; index++) {
          await writeFile(path.join(manyFiles, `entry-${String(index).padStart(4, "0")}.txt`), "");
        }
        await assert.rejects(invoke(plannerDefinitions.get("find"), {
          pattern: "never-match-*.txt", path: "many-files",
        }, workspace), /Search stopped: the 1024 file limit was reached; no partial results returned/);
        await assert.rejects(invoke(plannerDefinitions.get("grep"), {
          pattern: "needle", path: "many-files",
        }, workspace), /Search stopped: the 1024 file limit was reached; no partial results returned/);

        const controller = new AbortController();
        const pending = invoke(plannerDefinitions.get("find"), {
          pattern: "never-match-*.txt", path: "many-files",
        }, workspace, controller.signal);
        setTimeout(() => controller.abort(), 10);
        await assert.rejects(pending, /Operation aborted/);
      } finally {
        await rm(manyFiles, { recursive: true, force: true });
      }
    });

    await t.test("grep bounds file bytes and total bytes instead of returning partial matches", async () => {
      const oversized = path.join(workspace, "oversized.txt");
      const largeFiles = path.join(workspace, "large-files");
      try {
        await writeFile(oversized, "x".repeat(2 * 1024 * 1024 + 1));
        await assert.rejects(invoke(plannerDefinitions.get("grep"), {
          pattern: "needle", path: "oversized.txt",
        }, workspace), /Search stopped: a file exceeded the 2097152 byte per-file limit; no partial results returned/);

        await mkdir(largeFiles);
        const contents = Buffer.alloc(2 * 1024 * 1024, 120);
        for (let index = 0; index < 9; index++) {
          await writeFile(path.join(largeFiles, `large-${index}.txt`), contents);
        }
        await assert.rejects(invoke(plannerDefinitions.get("grep"), {
          pattern: "needle", path: "large-files",
        }, workspace), /Search stopped: the 16777216 byte total-read limit/);
      } finally {
        await rm(oversized, { force: true });
        await rm(largeFiles, { recursive: true, force: true });
      }
    });

    await t.test("regex work is isolated, bounded by time, and cancellable", async () => {
      const pathological = path.join(workspace, "pathological-regex.txt");
      await writeFile(pathological, `${"a".repeat(48)}!\n`);
      await assert.rejects(invoke(plannerDefinitions.get("grep"), {
        pattern: "^(a+)+$", path: "pathological-regex.txt",
      }, workspace), /Search stopped: the 1000 ms regular-expression time limit/);

      const controller = new AbortController();
      const pending = invoke(plannerDefinitions.get("grep"), {
        pattern: "^(a+)+$", path: "pathological-regex.txt",
      }, workspace, controller.signal);
      setTimeout(() => controller.abort(), 50);
      await assert.rejects(pending, /Operation aborted/);
    });

    await t.test("each tool rejects traversal and external absolute paths", async () => {
      const cases = [
        ["read", workerDefinitions.get("read"), { path: "../branch-B/private.txt" }],
        ["read", plannerDefinitions.get("read"), { path: "../branch-B/private.txt" }],
        ["write", workerDefinitions.get("write"), { path: "../branch-B/new.txt", content: "blocked" }],
        ["edit", workerDefinitions.get("edit"), { path: "../branch-B/private.txt", edits: [{ oldText: "secret", newText: "changed" }] }],
        ["grep", plannerDefinitions.get("grep"), { pattern: "secret", path: "../branch-B" }],
        ["find", plannerDefinitions.get("find"), { pattern: "*", path: "../branch-B" }],
        ["ls", plannerDefinitions.get("ls"), { path: "../branch-B" }],
      ];
      for (const [name, tool, params] of cases) await rejectsBoundary(tool, params, workspace);

      const externalTargets = [
        path.join(sibling, "private.txt"),
        path.join(hostHome, "auth.json"),
        path.join(checker, "check.py"),
      ];
      for (const absolutePath of externalTargets) {
        for (const [name, tool] of workerDefinitions) {
          const params = name === "write" ? { path: absolutePath, content: "blocked" }
            : name === "edit" ? { path: absolutePath, edits: [{ oldText: "x", newText: "y" }] }
              : { path: absolutePath };
          await rejectsBoundary(tool, params, workspace);
        }
        for (const [name, tool] of plannerDefinitions) {
          const params = name === "grep" ? { pattern: "secret", path: absolutePath }
            : name === "find" ? { pattern: "*", path: absolutePath }
              : { path: absolutePath };
          await rejectsBoundary(tool, params, workspace);
        }
      }
      await rejectsBoundary(plannerDefinitions.get("grep"), { pattern: "sentinel", path: ".", glob: "../*" }, workspace);
      await rejectsBoundary(plannerDefinitions.get("find"), { pattern: "../*", path: "." }, workspace);
      await rejectsBoundary(workerDefinitions.get("write"), {
        path: path.join(readOnlyInput, "created.txt"), content: "blocked readonly write",
      }, workspace);
      await rejectsBoundary(workerDefinitions.get("edit"), {
        path: path.join(readOnlyInput, "spec.md"), edits: [{ oldText: "spec", newText: "changed" }],
      }, workspace);
    });

    await t.test("an in-workspace alias to an explicit read-only input cannot be written", async () => {
      await rejectsBoundary(workerDefinitions.get("write"), {
        path: "readonly-link/new.txt", content: "must stay read-only",
      }, workspace);
      await rejectsBoundary(workerDefinitions.get("edit"), {
        path: "readonly-link/spec.md", edits: [{ oldText: "spec", newText: "changed" }],
      }, workspace);
      assert.equal(await readFile(path.join(readOnlyInput, "spec.md"), "utf8"), "explicit readonly spec\n");
      await assert.rejects(readFile(path.join(readOnlyInput, "new.txt"), "utf8"), { code: "ENOENT" });
    });

    await t.test("symlink escapes and unsafe write parents are rejected", async () => {
      for (const [name, tool] of workerDefinitions) {
        const params = name === "write" ? { path: "escape.txt", content: "blocked" }
          : name === "edit" ? { path: "escape.txt", edits: [{ oldText: "secret", newText: "changed" }] }
            : { path: "escape.txt" };
        await rejectsBoundary(tool, params, workspace);
      }
      for (const [name, tool] of plannerDefinitions) {
        const params = name === "grep" ? { pattern: "secret", path: "escape.txt" }
          : name === "find" ? { pattern: "*", path: "escape-dir" }
            : { path: "escape-dir" };
        await rejectsBoundary(tool, params, workspace);
      }
      await rejectsBoundary(plannerDefinitions.get("read"), { path: "escape.txt" }, workspace);

      await rejectsBoundary(workerDefinitions.get("write"), {
        path: "escape-dir/new.txt", content: "must not escape",
      }, workspace);
      await rejectsBoundary(workerDefinitions.get("edit"), {
        path: "escape-dir/private.txt", edits: [{ oldText: "secret", newText: "changed" }],
      }, workspace);
      assert.equal(await readFile(path.join(sibling, "private.txt"), "utf8"), "sibling branch secret\n");
      await assert.rejects(readFile(path.join(sibling, "new.txt"), "utf8"), { code: "ENOENT" });
    });

    await t.test("protected repository and credential paths stay hidden", async () => {
      for (const protectedPath of [".git/config", ".env", "auth.json"]) {
        await rejectsBoundary(workerDefinitions.get("read"), { path: protectedPath }, workspace);
        await rejectsBoundary(plannerDefinitions.get("read"), { path: protectedPath }, workspace);
      }
      const listing = await invoke(plannerDefinitions.get("ls"), { path: "." }, workspace);
      assert.doesNotMatch(listing.content[0].text, /(?:^|\n)(?:\.git(?:\/|$)|\.env(?:\/|$)|auth\.json(?:\/|$))/);
      const found = await invoke(plannerDefinitions.get("find"), { pattern: "**/*", path: "." }, workspace);
      assert.doesNotMatch(found.content[0].text, /(?:^|\n)(?:\.git(?:\/|$)|\.env(?:\/|$)|auth\.json(?:\/|$))/);
      const searched = await invoke(plannerDefinitions.get("grep"), { pattern: "credential sentinel", path: "." }, workspace);
      assert.doesNotMatch(searched.content[0].text, /credential sentinel/);
      const ignoredSearch = await invoke(plannerDefinitions.get("grep"), { pattern: "sentinel", path: "." }, workspace);
      assert.doesNotMatch(ignoredSearch.content[0].text, /ignored(?:-dir|\.txt)/);
      const ignoredFind = await invoke(plannerDefinitions.get("find"), { pattern: "**/*", path: "." }, workspace);
      assert.doesNotMatch(ignoredFind.content[0].text, /ignored(?:-dir|\.txt)/);
      assert.match(ignoredFind.content[0].text, /nested\/root-only\.txt/,
        "root-anchored ignore rules do not hide a same-named file below the root");
      assert.doesNotMatch(ignoredFind.content[0].text, /nested\/nested-secret\.txt/,
        "nested .gitignore rules apply to their own subtree");
    });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("Pi SDK custom file definitions replace built-ins by name without provider access", { timeout: 30_000 }, async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), "pi-file-tool-registration-"));
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (...args) => {
    fetchCalls++;
    return originalFetch(...args);
  };
  let session;
  try {
    await writeFile(path.join(temp, "sample.txt"), "offline registration\n");
    const definitions = await createScopedFileToolDefinitions(sdk, { workspaceRoot: temp, role: "worker" });
    const settingsManager = sdk.SettingsManager.create(temp, temp, { projectTrusted: true });
    const resourceLoader = new sdk.DefaultResourceLoader({ cwd: temp, agentDir: temp, settingsManager,
      noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true });
    const modelRuntime = await sdk.ModelRuntime.create({ authPath: path.join(temp, "auth.json"),
      modelsPath: path.join(temp, "models.json"), refreshOnCreate: false });
    ({ session } = await sdk.createAgentSession({ cwd: temp, agentDir: temp, modelRuntime, tools: ["read", "write", "edit"],
      customTools: definitions, resourceLoader, settingsManager, sessionManager: sdk.SessionManager.inMemory(temp) }));
    for (const name of ["read", "write", "edit"]) {
      assert.equal(session.getAllTools().find(tool => tool.name === name)?.sourceInfo.path, `<sdk:${name}>`);
    }
    const registeredRead = session.getToolDefinition("read");
    const allowed = await registeredRead.execute("registered-read", { path: "sample.txt" }, undefined, undefined,
      { cwd: temp });
    assert.match(allowed.content[0].text, /offline registration/);
    await assert.rejects(registeredRead.execute("registered-read-denied", { path: path.join(os.homedir(), ".ssh", "id_rsa") },
      undefined, undefined, { cwd: temp }), /assigned-workspace boundary/);
    assert.equal(fetchCalls, 0);
  } finally {
    if (session) await session.dispose();
    globalThis.fetch = originalFetch;
    await rm(temp, { recursive: true, force: true });
  }
});

test("verifier role cannot receive scoped file tools", async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), "pi-file-tool-verifier-"));
  try {
    await assert.rejects(createScopedFileToolDefinitions(sdk, { workspaceRoot: temp, role: "verifier" }),
      /planner\/worker role are required/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

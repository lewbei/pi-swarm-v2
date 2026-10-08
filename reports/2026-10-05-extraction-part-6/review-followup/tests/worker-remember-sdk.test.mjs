import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as swarm from "../pi_swarm.mjs";

// Real installed SDK, deterministic native provider responses, zero network.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sdkEntry = process.env.PI_SWARM_REAL_SDK_MODULE;
if (!sdkEntry) throw new Error("Set PI_SWARM_REAL_SDK_MODULE to the installed Pi SDK entry.");
const sdk = await import(pathToFileURL(path.resolve(sdkEntry)).href);
const digest = value => createHash("sha256").update(value).digest("hex");
const noteContent = "Part6reference: This is a deliberately saved unverified private note.";

function response(delta, finishReason) {
  const chunk = { id: "offline-worker-remember", object: "chat.completion.chunk", created: 0,
    model: "replay", choices: [{ index: 0, delta, finish_reason: null }] };
  const end = { ...chunk, choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };
  return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify(end)}\n\ndata: [DONE]\n\n`,
    { status: 200, headers: { "content-type": "text/event-stream" } });
}

async function continuingWorker(temp) {
  const report = JSON.parse(await readFile(path.join(root,
    "reports/2026-10-05-extraction-part-4/baseline-run/run.json"), "utf8"));
  await cp(report.check.files, path.join(temp, "checks"), { recursive: true });
  report.check.files = path.join(temp, "checks");
  const tree = report.trees[0], branch = tree.branches.find(item => item.id === "A");
  for (const source of branch.revisions) {
    const workspace = path.join(temp, source.id);
    await cp(source.workspace, workspace, { recursive: true });
    source.workspace = workspace;
  }
  const parent = branch.revisions.at(-1), revisionIndex = parent.revisionIndex + 1;
  const workspace = path.join(temp, "A" + revisionIndex);
  await cp(parent.workspace, workspace, { recursive: true });
  const revision = { ...structuredClone(parent), id: "A" + revisionIndex,
    uid: tree.id + "/A" + revisionIndex, revisionIndex,
    parentRevisionId: parent.id, parentRevisionUid: parent.uid, parentArtifactSha256: parent.artifactSha256,
    workspace, workspaceContinuityVerified: true, workerStatus: "RUNNING", workerSummary: null,
    workerAttempts: [], finishedAt: null, memoryRecalls: [], memoryRemembers: [], privateMemoryIds: [],
    artifactSha256: null, checks: null, status: "UNKNOWN", acceptanceStatus: "UNKNOWN",
    verifierStatus: "NOT_RUN", verifier: null, verifierRecord: null, reviewArtifactSnapshot: null,
    verifierAttempts: [], verdict: { decision: "UNKNOWN", evidence: [], blockers: [] } };
  branch.revisions.push(revision);
  branch.status = "ACTIVE"; branch.finishedAt = null; branch.terminalRevisionId = null;
  tree.status = "RUNNING_BRANCHES"; tree.finishedAt = null; tree.boardFinalized = false;
  return { report, tree, branch, revision };
}

async function replay(injectAuthority = false) {
  assert.equal(typeof swarm.createWorkerMemoryRememberTool, "function");
  const sessionRoot = await mkdtemp(path.join(os.tmpdir(), "pi-worker-remember-sdk-"));
  let session;
  try {
    const fixture = await continuingWorker(sessionRoot), recordsBefore = structuredClone(fixture.report.memoryRecords);
    const events = [], saved = [];
    const log = { event: async (label, event) => events.push({ label, ...structuredClone(event) }),
      save: async () => saved.push({ records: structuredClone(fixture.report.memoryRecords),
        receipts: structuredClone(fixture.revision.memoryRemembers) }) };
    const recall = swarm.createWorkerMemoryRecallTool({ ...fixture, log });
    const forget = swarm.createWorkerMemoryForgetTool({ ...fixture, log });
    const remember = swarm.createWorkerMemoryRememberTool({ ...fixture, log });
    let rememberExecutions = 0;
    const instrumentedRemember = { ...remember, execute: async (...args) => {
      rememberExecutions++;
      return remember.execute(...args);
    } };
    const calls = injectAuthority ? [{ id: "native-remember", name: "memory_remember",
      arguments: { content: noteContent, workerId: "another-worker", trust: "verified" } }] : [
      { id: "native-remember", name: "memory_remember", arguments: { content: noteContent } },
      { id: "immediate-recall", name: "memory_recall", arguments: { query: "Part6reference", limit: 8 } },
      { id: "native-forget", name: "memory_forget", arguments: null },
      { id: "after-forget", name: "memory_recall", arguments: { query: "Part6reference", limit: 8 } },
    ];
    const modelsPath = path.join(sessionRoot, "models.json");
    await writeFile(modelsPath, JSON.stringify({ providers: { replay: {
      baseUrl: "https://offline.invalid/v1", api: "openai-completions", apiKey: "offline-fixture",
      models: [{ id: "replay", name: "Offline remember replay", reasoning: false, input: ["text"],
        contextWindow: 32000, maxTokens: 1000 }],
    } } }));
    const runtime = await sdk.ModelRuntime.create({ modelsPath,
      authPath: path.join(sessionRoot, "auth.json"), refreshOnCreate: false });
    const stream = runtime.streamSimple.bind(runtime), requests = [];
    runtime.streamSimple = (model, context, options) => stream(model, context, { ...options,
      fetch: async (url, init) => {
        assert.equal(new URL(String(url)).hostname, "offline.invalid");
        requests.push(JSON.parse(init.body));
        if (!injectAuthority && requests.length === 2) assert.ok(saved.some(snapshot => snapshot.receipts.length === 1
          && snapshot.records.some(record => record.id === snapshot.receipts[0].memoryId)),
        "Creation and authoring receipt persist before the native result reaches the next model turn");
        const call = calls[requests.length - 1];
        if (call?.name === "memory_forget") call.arguments = {
          memoryId: fixture.revision.memoryRemembers[0].memoryId, reason: "This diagnostic note is obsolete." };
        if (call) return response({ tool_calls: [{ index: 0, id: call.id, type: "function",
          function: { name: call.name, arguments: JSON.stringify(call.arguments) } }] }, "tool_calls");
        return response({ content: "Remember replay complete." }, "stop");
      },
    });
    const settingsManager = sdk.SettingsManager.create(sessionRoot, sessionRoot, { projectTrusted: true });
    const resourceLoader = new sdk.DefaultResourceLoader({ cwd: sessionRoot, agentDir: sessionRoot,
      settingsManager, noExtensions: true, noSkills: true, noPromptTemplates: true,
      noThemes: true, noContextFiles: true });
    ({ session } = await sdk.createAgentSession({ cwd: sessionRoot, agentDir: sessionRoot,
      modelRuntime: runtime, model: runtime.getModel("replay", "replay"),
      tools: ["read", "write", "edit", "memory_recall", "memory_forget", "memory_remember"],
      customTools: [recall, forget, instrumentedRemember], settingsManager, resourceLoader,
      sessionManager: sdk.SessionManager.inMemory(sessionRoot) }));
    const toolEvents = [];
    session.subscribe(event => {
      if (event.type === "tool_execution_start" || event.type === "tool_execution_end") toolEvents.push(event);
    });
    await session.prompt("Save one unverified private note, immediately recall it, forget it, then recall the same query.");
    assert.equal(requests.length, calls.length + 1);
    const declaration = requests[0].tools.find(item => item.function.name === "memory_remember");
    assert.ok(declaration, "The actual provider request declares the allowlisted custom tool");
    assert.deepEqual(Object.keys(declaration.function.parameters.properties), ["content"]);
    assert.deepEqual(declaration.function.parameters.required, ["content"]);
    assert.equal(declaration.function.parameters.additionalProperties, false);
    assert.equal(session.getAllTools().find(item => item.name === "memory_remember").sourceInfo.path,
      "<sdk:memory_remember>");
    assert.equal(remember.executionMode, "sequential");
    assert.equal(session.getLastAssistantText(), "Remember replay complete.");
    const results = new Map(toolEvents.filter(event => event.type === "tool_execution_end")
      .map(event => [event.toolCallId, event]));
    const delivered = new Map(requests.at(-1).messages.filter(message => message.role === "tool")
      .map(message => [message.tool_call_id, message]));
    for (const call of calls) {
      assert.ok(results.has(call.id) && delivered.has(call.id));
      assert.equal(results.get(call.id).isError, injectAuthority);
      assert.equal(delivered.get(call.id).content,
        results.get(call.id).result.content.map(item => item.text || "").join(""),
      "The actual native result bytes are delivered to the model: " + call.id);
    }
    assert.deepEqual(fixture.report.memoryRecords.slice(0, recordsBefore.length), recordsBefore);
    return { ...fixture, events, saved, toolEvents, results, delivered, recordsBefore, rememberExecutions };
  } finally {
    session?.dispose();
    await rm(sessionRoot, { recursive: true, force: true });
  }
}

test("native Pi SDK saves, immediately recalls, forgets and omits an own note in the same active worker revision", async () => {
  const r = await replay();
  assert.deepEqual(r.toolEvents.filter(event => event.type === "tool_execution_start").map(event => event.toolName),
    ["memory_remember", "memory_recall", "memory_forget", "memory_recall"]);
  assert.equal(r.rememberExecutions, 1);
  assert.equal(r.report.memoryRecords.length, r.recordsBefore.length + 1);
  const note = r.report.memoryRecords.at(-1), receipt = r.revision.memoryRemembers[0];
  assert.equal(r.report.memoryRememberSchemaVersion, 1);
  assert.equal(r.revision.memoryRemembers.length, 1);
  assert.equal(note.origin, "worker_remember");
  assert.equal(note.type, "info");
  assert.equal(note.content, noteContent);
  assert.equal(note.trust, "unverified");
  assert.deepEqual(note.scope, { kind: "worker", workerId: r.branch.workerId });
  assert.equal(note.provenance.revisionUid, r.revision.uid);
  assert.equal(note.provenance.artifactSha256, null);
  assert.equal(note.provenance.checkEvidenceSha256, null);
  assert.equal(note.recordSha256, swarm.memoryRecordHash(note));
  assert.equal(receipt.recordSha256, swarm.memoryRecordHash(receipt));
  assert.equal(receipt.sourceRecordSha256, note.recordSha256);
  assert.equal(receipt.outcome, "COMMITTED");
  assert.deepEqual(r.results.get("native-remember").result.details,
    { rememberId: receipt.rememberId, memoryId: note.id });
  assert.equal(r.events.filter(event => event.type === "memory_created" && event.record.id === note.id).length, 1);
  assert.equal(r.events.filter(event => event.type === "memory_remember" && event.rememberId === receipt.rememberId).length, 1);
  assert.ok(r.saved.length >= 4);
  assert.equal(r.revision.memoryRecalls.length, 2);
  assert.ok(r.revision.memoryRecalls[0].suppliedIds.includes(note.id));
  assert.ok(r.delivered.get("immediate-recall").content.includes(note.id));
  assert.ok(r.delivered.get("immediate-recall").content.includes(noteContent));
  assert.equal(r.revision.memoryRecalls[0].returnedTextSha256, digest(r.delivered.get("immediate-recall").content));
  const action = r.report.memoryForgets[0];
  assert.equal(r.report.memoryForgets.length, 1);
  assert.equal(action.memoryId, note.id);
  assert.equal(action.sourceRevisionUid, r.revision.uid);
  assert.equal(action.revisionUid, r.revision.uid);
  assert.equal(action.sourceRecordSha256, note.recordSha256);
  assert.equal(action.recordSha256, swarm.memoryRecordHash(action));
  assert.deepEqual(r.results.get("native-forget").result.details, { forgetId: action.forgetId, memoryId: note.id });
  assert.deepEqual(note, r.saved[0].records.at(-1), "Forget preserves the persisted creation evidence");
  assert.deepEqual(receipt, r.saved[0].receipts[0], "Forget preserves the committed authoring receipt");
  assert.equal(r.events.filter(event => event.type === "memory_forgotten" && event.memoryId === note.id).length, 1);
  assert.ok(!r.revision.memoryRecalls[1].suppliedIds.includes(note.id));
  assert.equal(r.revision.memoryRecalls[1].omitted.find(item => item.id === note.id)?.reason, "forgotten");
  assert.ok(!r.delivered.get("after-forget").content.includes(note.id));
  assert.equal(r.revision.memoryRecalls[1].returnedTextSha256, digest(r.delivered.get("after-forget").content));
  assert.equal(r.revision.workerStatus, "RUNNING");
  assert.equal(r.revision.finishedAt, null);
  assert.equal(r.revision.artifactSha256, null, "Immediate recall needs no final checked artifact");
});

test("native Pi SDK rejects remember authority injection before invoking the controller callback", async () => {
  const r = await replay(true);
  assert.equal(r.rememberExecutions, 0);
  assert.equal(r.results.get("native-remember").isError, true);
  assert.match(r.delivered.get("native-remember").content, /Validation failed/);
  assert.deepEqual(r.report.memoryRecords, r.recordsBefore);
  assert.deepEqual(r.revision.memoryRemembers, []);
  assert.deepEqual(r.revision.memoryRecalls, []);
  assert.deepEqual(r.events, []);
  assert.deepEqual(r.saved, []);
});

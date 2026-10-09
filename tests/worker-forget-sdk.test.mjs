import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { copyHistoricalArtifactForTest, relocateHistoricalReportForTest } from "./helpers/historical-paths.mjs";
import * as swarm from "../pi_swarm.mjs";

// Real installed Pi SDK, with provider fetch replaced by deterministic native
// tool calls. No network, source-fixture writes, or production prompt changes.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sdkEntry = process.env.PI_SWARM_REAL_SDK_MODULE;
if (!sdkEntry) throw new Error("Set PI_SWARM_REAL_SDK_MODULE to the installed Pi SDK entry.");
const sdk = await import(pathToFileURL(path.resolve(sdkEntry)).href);
const sha256 = value => createHash("sha256").update(value).digest("hex");

function response(delta, finishReason) {
  const chunk = { id: "offline-worker-forget", object: "chat.completion.chunk", created: 0,
    model: "replay", choices: [{ index: 0, delta, finish_reason: null }] };
  const end = { ...chunk, choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };
  return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify(end)}\n\ndata: [DONE]\n\n`,
    { status: 200, headers: { "content-type": "text/event-stream" } });
}

async function continuingWorker(temp) {
  const report = relocateHistoricalReportForTest(JSON.parse(await readFile(path.join(root,
    "reports/2026-10-05-extraction-part-4/baseline-run/run.json"), "utf8")));
  await copyHistoricalArtifactForTest(report.check.files, path.join(temp, "checks"));
  report.check.files = path.join(temp, "checks");
  const tree = report.trees[0], branch = tree.branches.find(item => item.id === "A");
  for (const source of branch.revisions) {
    const workspace = path.join(temp, source.id);
    await copyHistoricalArtifactForTest(source.workspace, workspace);
    source.workspace = workspace;
  }
  const parent = branch.revisions.at(-1), revisionIndex = parent.revisionIndex + 1;
  const workspace = path.join(temp, "A" + revisionIndex);
  await cp(parent.workspace, workspace, { recursive: true });
  const revision = { ...structuredClone(parent), id: "A" + revisionIndex,
    uid: tree.id + "/A" + revisionIndex, revisionIndex,
    parentRevisionId: parent.id, parentRevisionUid: parent.uid, parentArtifactSha256: parent.artifactSha256,
    workspace, workspaceContinuityVerified: true,
    workerStatus: "RUNNING", workerSummary: null, workerAttempts: [], finishedAt: null, memoryRecalls: [],
    artifactSha256: null, checks: null, status: "UNKNOWN", acceptanceStatus: "UNKNOWN",
    verifierStatus: "NOT_RUN", verifier: null, verifierRecord: null, reviewArtifactSnapshot: null,
    verifierAttempts: [], verdict: { decision: "UNKNOWN", evidence: [], blockers: [] } };
  branch.revisions.push(revision);
  branch.status = "ACTIVE";
  branch.finishedAt = null;
  branch.terminalRevisionId = null;
  tree.status = "RUNNING_BRANCHES";
  tree.finishedAt = null;
  tree.boardFinalized = false;
  const source = report.memoryRecords.find(record => record.scope.kind === "worker"
    && record.scope.workerId === branch.workerId && record.provenance.revisionId === "A1" && record.type === "info");
  assert.ok(source, "fixture has an own earlier worker-authored info record");
  assert.equal(branch.revisions[0].status, "REJECTED");
  assert.ok(!report.memoryRecords.some(record => record.scope.kind === "global"
    && record.provenance.sourceMemoryId === source.id), "forget target must not be a promoted fact source");
  return { report, tree, branch, revision, source };
}

async function replay(injectAuthority = false) {
  assert.equal(typeof swarm.createWorkerMemoryForgetTool, "function",
    "the single runtime exposes a native controller-bound forget tool factory");
  const sessionRoot = await mkdtemp(path.join(os.tmpdir(), "pi-worker-forget-sdk-"));
  let session;
  try {
    const fixture = await continuingWorker(sessionRoot);
    const recordsBefore = structuredClone(fixture.report.memoryRecords);
    const events = [];
    let saves = 0, forgetExecutions = 0;
    const log = { event: async (label, event) => { events.push({ label, ...structuredClone(event) }); },
      save: async () => { saves++; } };
    const recall = swarm.createWorkerMemoryRecallTool({ ...fixture, log });
    const forget = swarm.createWorkerMemoryForgetTool({ ...fixture, log });
    const instrumentedForget = { ...forget, execute: async (...args) => {
      forgetExecutions++;
      return forget.execute(...args);
    } };
    const calls = injectAuthority
      ? [{ id: "native-forget", name: "memory_forget", arguments: { memoryId: fixture.source.id, workerId: "another-worker" } }]
      : [{ id: "before-forget", name: "memory_recall", arguments: { query: "Implemented", limit: 8 } },
        { id: "native-forget", name: "memory_forget", arguments: { memoryId: fixture.source.id, reason: "Earlier summary is obsolete." } },
        { id: "after-forget", name: "memory_recall", arguments: { query: "Implemented", limit: 8 } }];
    const modelsPath = path.join(sessionRoot, "models.json");
    await writeFile(modelsPath, JSON.stringify({ providers: { replay: {
      baseUrl: "https://offline.invalid/v1", api: "openai-completions", apiKey: "offline-fixture",
      models: [{ id: "replay", name: "Offline forget replay", reasoning: false, input: ["text"],
        contextWindow: 32000, maxTokens: 1000 }],
    } } }));
    const runtime = await sdk.ModelRuntime.create({ modelsPath,
      authPath: path.join(sessionRoot, "auth.json"), refreshOnCreate: false });
    const stream = runtime.streamSimple.bind(runtime), requests = [];
    runtime.streamSimple = (model, context, options) => stream(model, context, { ...options,
      fetch: async (url, init) => {
        assert.equal(new URL(String(url)).hostname, "offline.invalid");
        requests.push(JSON.parse(init.body));
        const call = calls[requests.length - 1];
        if (call) return response({ tool_calls: [{ index: 0, id: call.id, type: "function",
          function: { name: call.name, arguments: JSON.stringify(call.arguments) } }] }, "tool_calls");
        return response({ content: "Forget replay complete." }, "stop");
      },
    });
    const settingsManager = sdk.SettingsManager.create(sessionRoot, sessionRoot, { projectTrusted: true });
    const resourceLoader = new sdk.DefaultResourceLoader({ cwd: sessionRoot, agentDir: sessionRoot,
      settingsManager, noExtensions: true, noSkills: true, noPromptTemplates: true,
      noThemes: true, noContextFiles: true });
    ({ session } = await sdk.createAgentSession({ cwd: sessionRoot, agentDir: sessionRoot,
      modelRuntime: runtime, model: runtime.getModel("replay", "replay"),
      tools: ["read", "write", "edit", "memory_recall", "memory_forget"], customTools: [recall, instrumentedForget],
      settingsManager, resourceLoader, sessionManager: sdk.SessionManager.inMemory(sessionRoot) }));
    const toolEvents = [];
    session.subscribe(event => {
      if (event.type === "tool_execution_start" || event.type === "tool_execution_end") toolEvents.push(event);
    });
    await session.prompt("Recall an own earlier summary, forget it, then recall again.");
    assert.equal(requests.length, calls.length + 1, "every native result must reach the following provider turn");
    const declaration = requests[0].tools.find(item => item.function.name === "memory_forget");
    assert.ok(declaration, "allowlisted custom forget tool is declared to the provider");
    assert.equal(declaration.function.parameters.additionalProperties, false);
    assert.ok(!Object.hasOwn(declaration.function.parameters.properties, "workerId"));
    assert.equal(session.getLastAssistantText(), "Forget replay complete.");
    const sourceTool = session.getAllTools().find(item => item.name === "memory_forget");
    assert.equal(sourceTool.sourceInfo.path, "<sdk:memory_forget>");
    assert.equal(forget.executionMode, "sequential", "native mutation serializes its tool batch");
    assert.deepEqual(fixture.report.memoryRecords, recordsBefore, "native forgetting cannot rewrite canonical creation evidence");
    const results = new Map(toolEvents.filter(event => event.type === "tool_execution_end")
      .map(event => [event.toolCallId, event]));
    const providerResults = new Map(requests.at(-1).messages.filter(message => message.role === "tool")
      .map(message => [message.tool_call_id, message]));
    for (const call of calls) {
      const result = results.get(call.id), delivered = providerResults.get(call.id);
      assert.ok(result && delivered, "completed native result is present in the provider message list: " + call.id);
      assert.equal(delivered.content, result.result.content.map(item => item.text || "").join(""),
        "actual native bytes return to the model");
    }
    return { ...fixture, events, saves, forgetExecutions, toolEvents, results, providerResults };
  } finally {
    session?.dispose();
    await rm(sessionRoot, { recursive: true, force: true });
  }
}

test("native Pi SDK recalls an own summary, forgets it, and returns omission on the next recall", async () => {
  const r = await replay();
  assert.equal(r.forgetExecutions, 1);
  assert.deepEqual(r.toolEvents.filter(event => event.type === "tool_execution_start").map(event => event.toolName),
    ["memory_recall", "memory_forget", "memory_recall"]);
  assert.ok([...r.results.values()].every(result => result.isError === false));
  assert.ok(r.providerResults.get("before-forget").content.includes(r.source.id));
  assert.ok(!r.providerResults.get("after-forget").content.includes(r.source.id));
  assert.equal(r.report.memoryForgetSchemaVersion, 1);
  assert.equal(r.report.memoryForgets.length, 1);
  const action = r.report.memoryForgets[0];
  assert.deepEqual(r.results.get("native-forget").result.details,
    { forgetId: action.forgetId, memoryId: r.source.id });
  assert.equal(action.sourceRecordSha256, r.source.recordSha256);
  assert.equal(action.revisionUid, r.revision.uid);
  assert.equal(r.events.filter(event => event.type === "memory_forgotten").length, 1);
  assert.ok(r.saves >= 3, "each accepted native action persists before its result returns");
  assert.equal(r.revision.memoryRecalls.length, 2);
  assert.ok(r.revision.memoryRecalls[0].suppliedIds.includes(r.source.id));
  assert.equal(r.revision.memoryRecalls[1].omitted.find(item => item.id === r.source.id)?.reason, "forgotten");
  for (const [index, id] of ["before-forget", "after-forget"].entries()) {
    assert.equal(r.revision.memoryRecalls[index].returnedTextSha256, sha256(r.providerResults.get(id).content));
  }
});

test("native Pi SDK rejects forget authority injection before invoking the controller callback", async () => {
  const r = await replay(true);
  assert.equal(r.forgetExecutions, 0);
  assert.equal(r.results.get("native-forget").isError, true);
  assert.match(r.providerResults.get("native-forget").content, /Validation failed/);
  assert.equal(r.report.memoryForgets?.length || 0, 0);
  assert.deepEqual(r.events, []);
  assert.deepEqual(r.revision.memoryRecalls, []);
  assert.equal(r.saves, 0);
});

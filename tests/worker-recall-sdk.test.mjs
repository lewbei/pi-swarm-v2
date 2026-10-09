import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { copyHistoricalArtifactForTest, relocateHistoricalReportForTest,
  resolveHistoricalArtifactPath } from "./helpers/historical-paths.mjs";
import * as swarm from "../pi_swarm.mjs";

// Native provider tool replay through the installed Pi SDK. fetch is replaced;
// this test never connects to a provider or changes the saved source artifacts.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sdkEntry = process.env.PI_SWARM_REAL_SDK_MODULE;
if (!sdkEntry) throw new Error("Set PI_SWARM_REAL_SDK_MODULE to the installed Pi SDK entry.");
const sdk = await import(pathToFileURL(path.resolve(sdkEntry)).href);
const sha256 = value => createHash("sha256").update(value).digest("hex");

function response(delta, finishReason) {
  const chunk = { id: "offline-worker-recall", object: "chat.completion.chunk", created: 0,
    model: "replay", choices: [{ index: 0, delta, finish_reason: null }] };
  const end = { ...chunk, choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };
  return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify(end)}\n\ndata: [DONE]\n\n`,
    { status: 200, headers: { "content-type": "text/event-stream" } });
}

async function continuingWorker() {
  const report = relocateHistoricalReportForTest(JSON.parse(await readFile(path.join(root,
    "reports/2026-10-04-extraction-part-3/live/run/run.json"), "utf8")));
  report.check.files = resolveHistoricalArtifactPath(report.check.files);
  const tree = report.trees.find(item => item.id === "T3");
  const branch = tree.branches.find(item => item.id === "A");
  const parent = branch.revisions.at(-1);
  const revision = {
    id: "A2", uid: "T3/A2", treeId: tree.id, branchId: branch.id, revisionIndex: 2,
    parentRevisionId: parent.id, parentRevisionUid: parent.uid,
    parentArtifactSha256: parent.artifactSha256,
    workspace: resolveHistoricalArtifactPath(parent.workspace), workspaceContinuityVerified: true,
    startedAt: "2026-10-05T00:00:00.000Z", finishedAt: null,
    workerStatus: "RUNNING", workerSummary: null, workerAttempts: [],
    artifactSha256: null, checks: null, status: "UNKNOWN", memoryRecalls: [],
  };
  branch.revisions.push(revision);
  branch.status = "ACTIVE";
  branch.finishedAt = null;
  branch.terminalRevisionId = null;
  tree.status = "RUNNING_BRANCHES";
  tree.finishedAt = null;
  tree.boardFinalized = false;
  const own = report.memoryRecords.filter(record => record.scope.kind === "worker"
    && record.scope.workerId === branch.workerId && record.provenance.revisionUid === parent.uid);
  assert.deepEqual(new Set(own.map(record => record.type)), new Set(["info", "episode"]));
  assert.ok(own.every(record => record.trust === "unverified"));
  return { report, tree, branch, revision, own };
}

async function replay(params) {
  assert.equal(typeof swarm.createWorkerMemoryRecallTool, "function",
    "the single runtime must expose its native controller-bound recall tool factory");
  const sessionRoot = await mkdtemp(path.join(os.tmpdir(), "pi-worker-recall-sdk-"));
  let session;
  try {
    const fixture = await continuingWorker();
    fixture.report.check.files = await copyHistoricalArtifactForTest(fixture.report.check.files,
      path.join(sessionRoot, "checks"));
    const sourceRevision = fixture.branch.revisions.at(-2);
    sourceRevision.workspace = await copyHistoricalArtifactForTest(sourceRevision.workspace,
      path.join(sessionRoot, "source-workspace"));
    fixture.revision.workspace = sourceRevision.workspace;
    const ledgerBefore = JSON.stringify(fixture.report.memoryRecords);
    const events = [];
    let saves = 0;
    const tool = swarm.createWorkerMemoryRecallTool({ ...fixture,
      log: { event: async (label, event) => { events.push({ label, ...event }); },
        save: async () => { saves++; } } });
    let executions = 0;
    const instrumentedTool = { ...tool, execute: async (...args) => {
      executions++;
      return tool.execute(...args);
    } };
    const modelsPath = path.join(sessionRoot, "models.json");
    await writeFile(modelsPath, JSON.stringify({ providers: { replay: {
      baseUrl: "https://offline.invalid/v1", api: "openai-completions", apiKey: "offline-fixture",
      models: [{ id: "replay", name: "Offline recall replay", reasoning: false, input: ["text"],
        contextWindow: 32000, maxTokens: 1000 }],
    } } }));
    const runtime = await sdk.ModelRuntime.create({ modelsPath,
      authPath: path.join(sessionRoot, "auth.json"), refreshOnCreate: false });
    const stream = runtime.streamSimple.bind(runtime);
    const requests = [];
    runtime.streamSimple = (model, context, options) => stream(model, context, { ...options,
      fetch: async (url, init) => {
        assert.equal(new URL(String(url)).hostname, "offline.invalid");
        requests.push(JSON.parse(init.body));
        if (requests.length === 1) return response({ tool_calls: [{ index: 0,
          id: "native-recall", type: "function", function: { name: "memory_recall",
            arguments: JSON.stringify(params) } }] }, "tool_calls");
        return response({ content: "Recall replay complete." }, "stop");
      },
    });
    const settingsManager = sdk.SettingsManager.create(sessionRoot, sessionRoot, { projectTrusted: true });
    const resourceLoader = new sdk.DefaultResourceLoader({ cwd: sessionRoot, agentDir: sessionRoot,
      settingsManager, noExtensions: true, noSkills: true, noPromptTemplates: true,
      noThemes: true, noContextFiles: true });
    ({ session } = await sdk.createAgentSession({ cwd: sessionRoot, agentDir: sessionRoot,
      modelRuntime: runtime, model: runtime.getModel("replay", "replay"),
      tools: ["read", "write", "edit", "memory_recall"], customTools: [instrumentedTool],
      settingsManager, resourceLoader, sessionManager: sdk.SessionManager.inMemory(sessionRoot) }));
    const toolEvents = [];
    session.subscribe(event => {
      if (event.type === "tool_execution_start" || event.type === "tool_execution_end") toolEvents.push(event);
    });
    await session.prompt("Call memory_recall for your earlier notes, then summarize.");
    assert.equal(requests.length, 2, "native tool result must return to the model");
    const declaration = requests[0].tools.find(item => item.function.name === "memory_recall");
    assert.ok(declaration, "allowlisted custom tool must be declared to the provider");
    assert.equal(declaration.function.parameters.additionalProperties, false);
    assert.ok(!Object.hasOwn(declaration.function.parameters.properties, "workerId"));
    assert.equal(session.getLastAssistantText(), "Recall replay complete.");
    const source = session.getAllTools().find(item => item.name === "memory_recall");
    assert.equal(source.sourceInfo.path, "<sdk:memory_recall>");
    assert.equal(JSON.stringify(fixture.report.memoryRecords), ledgerBefore,
      "recall must preserve canonical source records and their trust");
    const result = toolEvents.find(event => event.type === "tool_execution_end"
      && event.toolName === "memory_recall");
    assert.ok(result, "native execution must produce a completed tool event");
    const modelResult = requests[1].messages.find(message => message.role === "tool"
      && message.tool_call_id === "native-recall");
    assert.ok(modelResult, "subsequent provider request must contain native tool result");
    return { ...fixture, events, saves, executions, toolEvents, result,
      modelResult, returnedText: result.result.content.map(item => item.text || "").join("") };
  } finally {
    session?.dispose();
    await rm(sessionRoot, { recursive: true, force: true });
  }
}

test("native Pi SDK recall returns only authorized own info and episode with a controller receipt", async () => {
  const r = await replay({ query: "implementation CHECKS", limit: 8 });
  assert.equal(r.executions, 1);
  assert.equal(r.result.isError, false);
  assert.deepEqual(r.toolEvents.filter(event => event.type === "tool_execution_start").map(event => event.toolName),
    ["memory_recall"]);
  assert.equal(r.revision.memoryRecalls.length, 1);
  const receipt = r.revision.memoryRecalls[0];
  assert.deepEqual(new Set(receipt.suppliedIds), new Set(r.own.map(record => record.id)));
  assert.equal(receipt.returnedTextSha256, sha256(r.returnedText));
  assert.ok(receipt.contextUtf8Bytes > 0 && receipt.contextUtf8Bytes <= 4096);
  assert.match(r.returnedText, /unverified/i);
  for (const record of r.own) assert.ok(r.returnedText.includes(record.id));
  for (const record of r.report.memoryRecords.filter(record => !r.own.includes(record))) {
    assert.ok(!r.returnedText.includes(record.id), "foreign or global IDs cannot leak in the native tool result");
  }
  assert.equal(r.modelResult.content, r.returnedText, "actual returned bytes must reach the next model turn");
  assert.deepEqual(r.result.result.details, { recallId: "T3/A2/recall/1" },
    "model-facing tool details expose no controller-only omission receipt");
  assert.equal(receipt.recallId, r.result.result.details.recallId);
  assert.equal(r.events.filter(event => event.type === "memory_recall").length, 1);
  assert.ok(r.saves > 0);
});

test("native Pi SDK rejects model-supplied worker authority before the recall callback", async () => {
  const r = await replay({ query: "CHECKS", workerId: "another-worker" });
  assert.equal(r.executions, 0, "schema validation must reject foreign authority before tool execution");
  assert.equal(r.result.isError, true);
  assert.match(r.returnedText, /Validation failed/);
  assert.equal(r.modelResult.content, r.returnedText);
  assert.deepEqual(r.revision.memoryRecalls, []);
  assert.deepEqual(r.events, []);
  assert.equal(r.saves, 0);
});

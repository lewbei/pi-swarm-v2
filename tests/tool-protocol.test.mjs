import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { findPiSdkEntry } from "../pi_swarm.mjs";

// Replay at the HTTP boundary through the installed, real Pi SDK. No network calls.
const entry = process.env.PI_SWARM_REAL_SDK_MODULE || await findPiSdkEntry();
process.env.PI_SWARM_REAL_SDK_MODULE = entry;
const sdk = await import(pathToFileURL(path.resolve(entry)).href);
const leakedText = '<|channel>thought\n<channel|>call:read{path:<|"|>solution.py<|"|>}<tool_call|>';

function response(delta, finishReason) {
  const chunk = { id: "offline-replay", object: "chat.completion.chunk", created: 0,
    model: "replay", choices: [{ index: 0, delta, finish_reason: null }] };
  const end = { ...chunk, choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };
  return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify(end)}\n\ndata: [DONE]\n\n`,
    { status: 200, headers: { "content-type": "text/event-stream" } });
}

async function replay(nativeCall) {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-tool-replay-"));
  let session;
  try {
    const modelsPath = path.join(root, "models.json");
    await writeFile(modelsPath, JSON.stringify({ providers: { replay: {
      baseUrl: "https://offline.invalid/v1", api: "openai-completions", apiKey: "offline-fixture",
      models: [{ id: "replay", name: "Offline replay", reasoning: false, input: ["text"],
        contextWindow: 32000, maxTokens: 1000 }],
    } } }));
    const runtime = await sdk.ModelRuntime.create({ modelsPath,
      authPath: path.join(root, "auth.json"), refreshOnCreate: false });
    const stream = runtime.streamSimple.bind(runtime);
    const requests = [];
    runtime.streamSimple = (model, context, options) => stream(model, context, { ...options,
      fetch: async (url, init) => {
        assert.equal(new URL(String(url)).hostname, "offline.invalid");
        requests.push(JSON.parse(init.body));
        if (!nativeCall) return response({ content: leakedText }, "stop");
        if (requests.length === 1) return response({ tool_calls: [{ index: 0,
          id: "native-write", type: "function", function: { name: "write",
            arguments: JSON.stringify({ path: "probe.txt", content: "proof\n" }) } }] }, "tool_calls");
        return response({ content: "Wrote probe.txt." }, "stop");
      },
    });
    const settingsManager = sdk.SettingsManager.create(root, root, { projectTrusted: true });
    const resourceLoader = new sdk.DefaultResourceLoader({ cwd: root, agentDir: root, settingsManager,
      noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true });
    ({ session } = await sdk.createAgentSession({ cwd: root, agentDir: root, modelRuntime: runtime,
      model: runtime.getModel("replay", "replay"), tools: ["read", "write", "edit"],
      settingsManager, resourceLoader, sessionManager: sdk.SessionManager.inMemory(root) }));
    const toolCalls = [];
    session.subscribe(event => {
      if (event.type === "tool_execution_start") toolCalls.push(event.toolName);
    });
    await session.prompt("Use the write tool to write proof to probe.txt, then summarize.");
    assert.ok(requests[0].tools.some(tool => tool.function.name === "write"));
    return { root, text: session.getLastAssistantText(), toolCalls, requests: requests.length,
      file: await readFile(path.join(root, "probe.txt"), "utf8").catch(error => {
        if (error.code === "ENOENT") return null;
        throw error;
      }) };
  } finally {
    session?.dispose();
    await rm(root, { recursive: true, force: true });
  }
}

test("tool-looking text stays text and cannot execute a file operation", async () => {
  const result = await replay(false);
  assert.equal(result.text, leakedText);
  assert.deepEqual(result.toolCalls, []);
  assert.equal(result.file, null);
  assert.equal(result.requests, 1);
});

test("a native provider tool call executes through Pi SDK and returns to the model", async () => {
  const result = await replay(true);
  assert.deepEqual(result.toolCalls, ["write"]);
  assert.equal(result.file, "proof\n");
  assert.equal(result.text, "Wrote probe.txt.");
  assert.equal(result.requests, 2);
});

// Actual installed Pi SDK, with only provider transport replaced by offline fixtures.
import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const entry = process.env.PI_SWARM_REAL_SDK_MODULE;
const receiptFile = process.env.SWARM_USAGE_RECEIPTS;
const mode = process.env.SWARM_USAGE_MODE;
if (!entry || !receiptFile || !mode) throw new Error("Set the real SDK, usage mode and receipt path.");
const sdk = await import(pathToFileURL(path.resolve(entry)).href);
export const { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } = sdk;
export const { ModelRuntime, SessionManager, DefaultResourceLoader } = sdk;
export const SettingsManager = {
  create() {
    return sdk.SettingsManager.inMemory({ retry: { enabled: false, provider: { maxRetries: 0 } },
      compaction: { enabled: false } });
  },
};
let sessionSequence = 0;

function response(delta, finishReason, usage) {
  const chunks = [{ id: "offline-usage", choices: [{ index: 0, delta, finish_reason: finishReason }] }];
  if (usage !== undefined) chunks.push({ id: "offline-usage", choices: [], usage });
  return new Response(chunks.map(chunk => "data: " + JSON.stringify(chunk) + "\n\n").join("")
    + "data: [DONE]\n\n", { status: 200, headers: { "content-type": "text/event-stream" } });
}

const positiveUsage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15,
  completion_tokens_details: { reasoning_tokens: 3 } };
const zeroUsage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
const rateLimit = () => new Response(JSON.stringify({ status: 429, title: "Too Many Requests" }),
  { status: 429, headers: { "content-type": "application/json" } });

export async function createAgentSession(options) {
  const sessionId = ++sessionSequence;
  let requestCount = 0;
  let session;
  const record = value => appendFile(receiptFile, JSON.stringify({ sessionId, ...value }) + "\n");
  const originalStream = options.modelRuntime.streamSimple.bind(options.modelRuntime);
  options.modelRuntime.streamSimple = (model, context, requestOptions = {}) => originalStream(model, context, {
    ...requestOptions,
    maxRetries: 0,
    fetch: async (url, init) => {
      assert.equal(new URL(String(url)).hostname, "offline.invalid", "fixture must never call a provider");
      const number = ++requestCount;
      await record({ type: "fetch", number, hostname: new URL(String(url)).hostname,
        payload: JSON.parse(init.body) });
      if (mode === "rate-limit" || (mode === "mixed-read-rate-limit" && number > 1)) return rateLimit();
      if (mode === "mixed-read-rate-limit") return response({ tool_calls: [{ index: 0, id: "read-task", type: "function",
        function: { name: "read", arguments: JSON.stringify({ path: "task.md" }) } }] }, "tool_calls", positiveUsage);
      if (mode === "empty-no-usage") return response({ content: "" }, "stop");
      if (mode === "text-no-usage") return response({ content: "Deliberately invalid planner JSON." }, "stop");
      if (mode === "empty-positive") return response({ content: "" }, "stop", positiveUsage);
      if (mode === "error-positive") return response({ content: "" }, "content_filter", positiveUsage);
      if (mode === "aborted-positive") return response({ content: "" }, "stop", positiveUsage);
      if (mode === "measured-text") return response({ content: "Deliberately invalid planner JSON." }, "stop", positiveUsage);
      if (mode === "explicit-zero") return response({ content: "Deliberately invalid planner JSON." }, "stop", zeroUsage);
      throw new Error("Unknown offline usage mode: " + mode);
    },
    onProviderStreamEvent: async (chunk, target) => {
      await record({ type: "provider_chunk", chunk });
      await requestOptions.onProviderStreamEvent?.(chunk, target);
      if (mode === "aborted-positive" && chunk.usage) void session.abort().catch(() => {});
    },
  });
  const result = await sdk.createAgentSession(options);
  session = result.session;
  session.subscribe(event => {
    if (event.type === "message_end" && event.message?.role === "assistant") {
      void record({ type: "assistant_end", message: event.message });
    } else if (event.type === "tool_execution_end") {
      void record({ type: "tool_end", toolName: event.toolName, isError: event.isError });
    }
  });
  return result;
}

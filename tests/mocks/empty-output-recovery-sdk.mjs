export { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } from "./file-tool-factories.mjs";
import { appendFile, readFile, writeFile } from "node:fs/promises";

const model = Object.freeze({ provider: "offline-empty-recovery", id: "fixture", api: "openai-completions",
  baseUrl: "https://offline.invalid/v1", reasoning: false, input: ["text"], contextWindow: 8192, maxTokens: 256 });

export const ModelRuntime = {
  async create() {
    return {
      getModel(provider, modelId) { return provider === model.provider && modelId === model.id ? model : undefined; },
      getAllModels() { return [model]; },
    };
  },
};

export const SettingsManager = { create() { return {}; } };
export const SessionManager = { inMemory() { return {}; } };
export class DefaultResourceLoader { constructor() {} }

async function receipt(value) {
  if (!process.env.SWARM_EMPTY_RECOVERY_RECEIPTS) throw new Error("Missing offline recovery receipt path");
  await appendFile(process.env.SWARM_EMPTY_RECOVERY_RECEIPTS, JSON.stringify(value) + "\n");
}

export async function createAgentSession() {
  const listeners = new Set();
  let prompts = 0;
  let aborts = 0;
  let rejectPendingPrompt = null;
  const mode = process.env.SWARM_EMPTY_RECOVERY_MODE;
  if (!["completed-side-effect", "interrupted-side-effect", "pending-until-abort"].includes(mode)) {
    throw new Error("Unsupported offline empty-recovery fixture mode");
  }

  const session = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async prompt() {
      prompts++;
      await receipt({ type: "prompt", number: prompts });
      if (mode === "pending-until-abort") {
        for (const listener of listeners) listener({ type: "agent_start" });
        for (const listener of listeners) listener({ type: "turn_start" });
        return await new Promise((resolve, reject) => { rejectPendingPrompt = reject; });
      }
      const counterPath = process.env.SWARM_EMPTY_RECOVERY_COUNTER;
      if (!counterPath) throw new Error("Missing offline recovery counter path");
      const counter = JSON.parse(await readFile(counterPath, "utf8"));
      counter.value++;
      await writeFile(counterPath, JSON.stringify(counter));

      const toolCallId = "fixture-tool-call-" + prompts;
      for (const listener of listeners) listener({ type: "tool_execution_start", toolCallId,
        toolName: "counter_increment", args: { content: "raw-fixture-argument-must-not-be-recorded" } });
      if (mode === "completed-side-effect") {
        for (const listener of listeners) listener({ type: "tool_execution_end", toolCallId,
          toolName: "counter_increment", isError: false,
          result: { content: "raw-fixture-result-must-not-be-recorded" } });
      }
      if (mode === "completed-side-effect") {
        for (const listener of listeners) listener({ type: "message_end",
          message: { role: "assistant", content: [], stopReason: "stop" } });
        for (const listener of listeners) listener({ type: "agent_end", messages: [] });
      }
    },
    getLastAssistantText() { return ""; },
    getSessionStats() { return { tokens: { total: 0 } }; },
    async abort() {
      aborts++;
      await receipt({ type: "abort", number: aborts });
      rejectPendingPrompt?.(new Error("offline fixture session aborted"));
    },
    dispose() {},
  };
  return { session };
}

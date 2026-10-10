import { appendFile } from "node:fs/promises";
export { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } from "./file-tool-factories.mjs";

const receiptPath = process.env.SWARM_NIM_PREFLIGHT_RECEIPT;
if (!receiptPath) throw new Error("Set SWARM_NIM_PREFLIGHT_RECEIPT for the offline NIM preflight fixture.");

const model = {
  provider: "nvidia-diffusiongemma",
  id: "fixture",
  api: "openai-completions",
  baseUrl: "https://integrate.api.nvidia.com/v1",
  reasoning: false,
  input: ["text"],
};

globalThis.fetch = async input => {
  const host = new URL(input instanceof Request ? input.url : String(input)).hostname;
  await appendFile(receiptPath, JSON.stringify({ type: "offline_fetch", host }) + "\n");
  throw new Error("Offline preflight fixture intercepted provider transport");
};

export class ModelRuntime {
  static async create() { return new ModelRuntime(); }
  getModel(provider, id) { return provider === model.provider && id === model.id ? model : undefined; }
  getAllModels() { return [model]; }
}

export class SettingsManager {
  static create() {
    const retry = { enabled: true, maxRetries: 3 };
    const providerRetry = { maxRetries: 3, maxRetryDelayMs: 100 };
    return {
      getRetrySettings: () => retry,
      getProviderRetrySettings: () => providerRetry,
    };
  }
}

export class SessionManager {
  static inMemory() { return {}; }
}

export class DefaultResourceLoader {
  constructor(options) { this.options = options; }
}

export async function createAgentSession(options) {
  await appendFile(receiptPath, JSON.stringify({ type: "session_created", model: options.model?.id }) + "\n");
  const session = {
    model: options.model || model,
    subscribe() { return () => {}; },
    async prompt() {
      await globalThis.fetch("https://integrate.api.nvidia.com/v1/chat/completions", { method: "POST" });
    },
    async abort() {},
    dispose() {},
    getLastAssistantText() { return "Offline fixture response"; },
    getSessionStats() { return {}; },
  };
  return { session };
}

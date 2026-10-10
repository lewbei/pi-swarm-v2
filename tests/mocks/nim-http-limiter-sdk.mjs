// Actual Pi SDK with request transport held on the global fetch preloaded by
// the offline test. No provider request can escape the rejecting fake fetch.
import { appendFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const entry = process.env.PI_SWARM_REAL_SDK_MODULE;
const receiptPath = process.env.SWARM_NIM_RECEIPTS;
if (!entry || !receiptPath) throw new Error("Set the actual SDK entry and NIM receipt path.");
const sdk = await import(pathToFileURL(path.resolve(entry)).href);
export const { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } = sdk;
export const { ModelRuntime, SessionManager, DefaultResourceLoader } = sdk;
export const SettingsManager = {
  create() {
    return sdk.SettingsManager.inMemory({ retry: { enabled: true, maxRetries: 3, baseDelayMs: 25,
      maxAgentDelayMs: 50,
      provider: { maxRetries: 4, maxRetryDelayMs: 250 } }, compaction: { enabled: false } });
  },
};

const record = value => appendFile(receiptPath, JSON.stringify(value) + "\n");

export async function createAgentSession(options) {
  await record({ type: "sdk_retry_settings", agent: options.settingsManager.getRetrySettings(),
    provider: options.settingsManager.getProviderRetrySettings() });
  const originalStream = options.modelRuntime.streamSimple.bind(options.modelRuntime);
  options.modelRuntime.streamSimple = (model, context, requestOptions = {}) => {
    void record({ type: "sdk_stream_options", maxRetries: requestOptions.maxRetries ?? null });
    return originalStream(model, context, { ...requestOptions, fetch: globalThis.fetch });
  };
  return sdk.createAgentSession(options);
}

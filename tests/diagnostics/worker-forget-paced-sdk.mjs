// Diagnostic adapter: space provider request starts after the first live test
// encountered NVIDIA 429 errors. Four branch loops remain concurrent.
import * as bridge from "./worker-forget-sdk.mjs";
export const { ModelRuntime, SettingsManager, SessionManager, DefaultResourceLoader } = bridge;

let queue = Promise.resolve(), nextStart = 0;
export async function createAgentSession(options) {
  const stream = options.modelRuntime.streamSimple.bind(options.modelRuntime);
  options.modelRuntime.streamSimple = (model, context, requestOptions = {}) => stream(model, context, {
    ...requestOptions,
    onPayload: async (payload, target) => {
      const turn = queue.then(async () => {
        requestOptions.signal?.throwIfAborted();
        const delay = Math.max(0, nextStart - Date.now());
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        requestOptions.signal?.throwIfAborted();
        nextStart = Date.now() + 3000;
      });
      queue = turn.catch(() => {});
      await turn;
      return requestOptions.onPayload?.(payload, target);
    },
  });
  return bridge.createAgentSession(options);
}

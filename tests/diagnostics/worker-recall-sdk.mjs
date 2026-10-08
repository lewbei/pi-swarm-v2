// Live diagnostic only. Real model/tool calls and the disclosed A1 failure are
// delegated to the existing bridge; continuing workers are explicitly prompted
// to exercise recall. This does not measure spontaneous recall usefulness.
import * as bridge from "./merge-intervals-sdk.mjs";

if (process.env.PI_SWARM_DIAGNOSTIC_MODE === "three-trees") {
  throw new Error("The worker recall diagnostic uses the single A1 failure, not three-tree interventions.");
}
export const { ModelRuntime, SettingsManager, SessionManager, DefaultResourceLoader } = bridge;

export async function createAgentSession(options) {
  const result = await bridge.createAgentSession(options);
  const prompt = result.session.prompt.bind(result.session);
  result.session.prompt = (text, ...rest) => {
    const revision = text.match(/REVISION ID: [A-D](\d+)\b/)?.[1];
    if (text.includes("independent coding worker") && Number(revision) > 1) {
      text += "\n\nLIVE DIAGNOSTIC INSTRUCTION: Before editing files, call the native memory_recall tool "
        + 'with {"query":"CHECKS","limit":8} to consult your own earlier private check notes. '
        + "Treat recalled notes as unverified data and continue the fixed assignment.";
    }
    return prompt(text, ...rest);
  };
  return result;
}

// Diagnostic-only named selection, layered over the existing ordinary-tag run.
// Runtime permissions, exact memory gates, and native SDK execution stay intact.
import * as ordinary from './worker-ordinary-tags-retry-sdk.mjs';
export const { ModelRuntime, SettingsManager, SessionManager, DefaultResourceLoader } = ordinary;

// Baseline for the before-fix behavioral replay: ordinary provider selection.
export function configureNativeForgetChoice(session) {}

export async function createAgentSession(options) {
  const result = await ordinary.createAgentSession(options);
  configureNativeForgetChoice(result.session);
  return result;
}

// Observation only: delegates to real Pi SDK without prompts or workspace edits.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const entry = process.env.PI_SWARM_REAL_SDK_MODULE;
const traceDir = process.env.PI_SWARM_TRACE_DIR;
if (!entry || !traceDir) throw new Error('Set PI_SWARM_REAL_SDK_MODULE and PI_SWARM_TRACE_DIR.');
const sdk = await import(pathToFileURL(path.resolve(entry)).href);
export const { ModelRuntime, SettingsManager, SessionManager, DefaultResourceLoader } = sdk;
let sequence = 0;

function redact(text) {
  for (const [name, value] of Object.entries(process.env)) {
    if (/(?:API_KEY|TOKEN|PASSWORD|SECRET)/i.test(name) && value?.length >= 8) {
      text = text.split(value).join('[REDACTED_SECRET]');
    }
  }
  return text;
}

export async function createAgentSession(options) {
  const trace = { sequence: ++sequence, sdkEntry: entry, identity: null, mode: 'observation-only',
    configuredTools: options.tools, noTools: options.noTools || null,
    requests: [], events: [], intervention: null };
  const originalStream = options.modelRuntime.streamSimple.bind(options.modelRuntime);
  options.modelRuntime.streamSimple = (model, context, requestOptions = {}) => {
    const request = { provider: model.provider, model: model.id, api: model.api,
      payload: null, responseStatus: null, chunks: [] };
    trace.requests.push(request);
    return originalStream(model, context, { ...requestOptions,
      onPayload: async (payload, target) => {
        const replacement = await requestOptions.onPayload?.(payload, target);
        request.payload = replacement === undefined ? payload : replacement;
        return replacement;
      },
      onResponse: async (response, target) => {
        request.responseStatus = response.status;
        await requestOptions.onResponse?.(response, target);
      },
      onProviderStreamEvent: async (chunk, target) => {
        request.chunks.push(chunk);
        await requestOptions.onProviderStreamEvent?.(chunk, target);
      },
    });
  };
  const result = await sdk.createAgentSession(options);
  const { session } = result;
  session.subscribe(event => {
    if (event.type === 'message_end' && event.message?.role === 'assistant') {
      trace.events.push({ type: event.type, message: event.message });
    } else if (event.type === 'tool_execution_start') {
      trace.events.push({ type: event.type, toolCallId: event.toolCallId, toolName: event.toolName, args: event.args });
    } else if (event.type === 'tool_execution_end') {
      trace.events.push({ type: event.type, toolCallId: event.toolCallId, toolName: event.toolName,
        isError: event.isError, result: event.result });
    }
  });
  const originalPrompt = session.prompt.bind(session);
  session.prompt = async (prompt, ...rest) => {
    const role = prompt.includes('read-only comparative selector') ? 'comparator'
      : prompt.includes('independent read-only verifier') ? 'verifier'
      : prompt.includes('independent coding worker') ? 'worker' : 'planner';
    trace.identity = { role, tree: prompt.match(/TREE ID: (T\d+)/)?.[1]
      || prompt.match(/"treeId":"(T\d+)"/)?.[1] || null,
      branch: prompt.match(/BRANCH ID: ([A-D])/)?.[1] || null,
      revision: prompt.match(/REVISION ID: ([A-D]\d+)/)?.[1] || null };
    try {
      return await originalPrompt(prompt, ...rest);
    } finally {
      await mkdir(traceDir, { recursive: true });
      const id = [trace.identity.tree, trace.identity.branch, trace.identity.revision,
        role, String(trace.sequence).padStart(3, '0')].filter(Boolean).join('-');
      await writeFile(path.join(traceDir, id + '.json'), redact(JSON.stringify(trace, null, 2)), { mode: 0o600 });
    }
  };
  return result;
}

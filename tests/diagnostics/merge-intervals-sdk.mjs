// Test-only bridge: delegates every model call/tool to real Pi SDK, traces provider chunks,
// and imposes explicitly configured failures before coordinator hashing/checks/review.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const entry = process.env.PI_SWARM_REAL_SDK_MODULE;
const traceDir = process.env.PI_SWARM_TRACE_DIR;
if (!entry || !traceDir) throw new Error("Set PI_SWARM_REAL_SDK_MODULE and PI_SWARM_TRACE_DIR.");
const sdk = await import(pathToFileURL(path.resolve(entry)).href);
export const { ModelRuntime, SettingsManager, SessionManager, DefaultResourceLoader } = sdk;
let sequence = 0;
let injected = false;
const threeTrees = process.env.PI_SWARM_DIAGNOSTIC_MODE === "three-trees";

function redact(text) {
  for (const [name, value] of Object.entries(process.env)) {
    if (/(?:API_KEY|TOKEN|PASSWORD|SECRET)/i.test(name) && value?.length >= 8) {
      text = text.split(value).join("[REDACTED_SECRET]");
    }
  }
  return text;
}

export async function createAgentSession(options) {
  const trace = { sequence: ++sequence, sdkEntry: entry, identity: null,
    diagnosticMode: threeTrees ? "three-trees" : "first-revision-repair",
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
    if (event.type === "message_end" && event.message?.role === "assistant") {
      trace.events.push({ type: event.type, message: event.message });
    } else if (event.type === "tool_execution_start") {
      trace.events.push({ type: event.type, toolName: event.toolName, args: event.args });
    } else if (event.type === "tool_execution_end") {
      trace.events.push({ type: event.type, toolName: event.toolName,
        isError: event.isError, result: event.result });
    }
  });
  const originalPrompt = session.prompt.bind(session);
  session.prompt = async (prompt, ...rest) => {
    const role = prompt.includes("independent read-only verifier") ? "verifier"
      : prompt.includes("independent coding worker") ? "worker" : "planner";
    trace.identity = { role, tree: prompt.match(/TREE ID: (T\d+)/)?.[1]
        || prompt.match(/"treeId":"(T\d+)"/)?.[1] || null,
      branch: prompt.match(/BRANCH ID: ([A-D])/)?.[1] || null,
      revision: prompt.match(/REVISION ID: ([A-D]\d+)/)?.[1] || null };
    try {
      const answer = await originalPrompt(prompt, ...rest);
      const controlledTree = threeTrees && ["T1", "T2"].includes(trace.identity.tree);
      const controlledRevision = !threeTrees && !injected && trace.identity.tree === "T1"
        && trace.identity.revision === "A1";
      if (role === "worker" && (controlledTree || controlledRevision) && session.getLastAssistantText()?.trim()) {
        const file = path.join(options.cwd, "solution.py");
        const before = await readFile(file).catch(error => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        const bad = controlledTree && trace.identity.tree === "T2"
          ? "def merge_intervals(intervals):\n    raise SystemExit(2)  # Controlled T2 check failure\n"
          : "def merge_intervals(intervals):\n    return [tuple(interval) for interval in intervals]\n";
        await writeFile(file, bad);
        trace.intervention = { kind: controlledTree ? "controlled_tree_failure" : "controlled_first_revision_failure",
          timing: "after real worker completed, before coordinator fingerprint/check/review",
          target: [trace.identity.tree, trace.identity.branch, trace.identity.revision].join("/"),
          expectedCheckExitCode: controlledTree && trace.identity.tree === "T2" ? 2 : 1,
          beforeSolutionSha256: before === null ? null
            : createHash("sha256").update(before).digest("hex"),
          imposedSolutionSha256: createHash("sha256").update(bad).digest("hex"),
          imposedSource: bad };
        injected = true;
      }
      return answer;
    } finally {
      await mkdir(traceDir, { recursive: true });
      const id = [trace.identity.tree, trace.identity.branch, trace.identity.revision,
        role, String(trace.sequence).padStart(3, "0")].filter(Boolean).join("-");
      await writeFile(path.join(traceDir, id + ".json"), redact(JSON.stringify(trace, null, 2)), { mode: 0o600 });
    }
  };
  return result;
}

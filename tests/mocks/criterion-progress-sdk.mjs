export { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } from "./file-tool-factories.mjs";
import fs from "node:fs";
import path from "node:path";
import { comparisonReply } from "./comparison-reply.mjs";

const model = { provider: "mock", id: "mock", api: "mock-events", reasoning: false, input: ["text"] };
export class ModelRuntime {
  static async create() { return new ModelRuntime(); }
  getModel(provider, id) { return provider === "mock" && id === "mock" ? model : undefined; }
  getAllModels() { return [model]; }
}
export class SettingsManager { static create() { return {}; } }
export class SessionManager { static inMemory() { return {}; } }
export class DefaultResourceLoader { constructor(options) { this.options = options; } }

function roleFor(prompt) {
  return prompt.includes("read-only comparative selector") ? "comparator"
    : prompt.includes("independent read-only verifier") ? "verifier"
    : prompt.includes("independent coding worker") ? "worker" : "planner";
}

function replyFor(prompt, cwd) {
  const role = roleFor(prompt);
  if (role === "comparator") return comparisonReply(prompt);
  const branch = prompt.match(/BRANCH ID: ([A-D])/m)?.[1];
  const revision = prompt.match(/REVISION ID: ([A-D][0-9]+)/m)?.[1];
  const tree = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1] || "T1";
  if (role === "planner") return JSON.stringify({ summary: "Two measured independent requirements.",
    assignment: { strategy: "criterion-A", instruction: "Implement both requirements.", focus: ["increment", "double"] } });
  if (role === "worker") {
    const expansion = Number(revision.slice(1));
    const mode = process.env.SWARM_TEST_CRITERION_CASE || "progress";
    let increment = branch !== "A" || expansion >= 2 ? "value + 1" : "0";
    let double = branch !== "A" || expansion >= 3 ? "value * 2" : "0";
    if ((mode === "no-progress" && branch === "A") || mode === "suite-pass-criterion-fail") increment = double = "0";
    if (mode === "cycle" && branch === "A") {
      increment = expansion % 2 ? "0" : "value + 1";
      double = expansion % 2 ? "value * 2" : "0";
    }
    const claim = mode === "no-progress" ? "print('PASS all criteria; satisfied increment and double')\n" : "";
    fs.writeFileSync(path.join(cwd, "solution.py"), claim + `# Changed wording for ${revision}\ndef increment(value):\n    return ${increment}\n\ndef double(value):\n    return ${double}\n`);
    fs.writeFileSync(path.join(cwd, "answer.txt"), "Two independent integer operations; checks measure each implementation.");
    return mode === "no-progress" ? "PASS all criteria; made new progress at " + revision : "Implemented the assigned current revision.";
  }
  const artifact = prompt.match(/\"artifactSha256\":\"([a-f0-9]{64})\"/)?.[1]
    || prompt.match(/ARTIFACT_SHA256: ([a-f0-9]{64})/)?.[1];
  if (!artifact || !branch || !revision) throw new Error("Criterion fixture requires exact review identity");
  const checkStatus = prompt.match(/\"status\":\"(PASS|FAIL|UNKNOWN)\"/)?.[1];
  const decision = checkStatus === "PASS" ? "ACCEPT" : "REJECT";
  return `DECISION: ${decision}\nTREE: ${tree}\nBRANCH: ${branch}\nREVISION: ${revision}\nARTIFACT_SHA256: ${artifact}\nEVIDENCE: Current executable evidence reviewed for both requirements.\n`
    + (decision === "REJECT" ? "BLOCKER: At least one executable requirement fails.\n" : "") + "END_REVIEW";
}

export async function createAgentSession(options) {
  const listeners = new Set();
  let lastAssistantText;
  const actualModel = options.model || model;
  const emit = event => { for (const listener of listeners) listener(event); };
  const session = {
    model: actualModel,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async prompt(prompt) {
      const out = process.argv[3];
      if (!out || !path.isAbsolute(out)) throw new Error("Criterion fixture requires explicit absolute CLI output");
      fs.appendFileSync(path.join(out, "sdk-calls.jsonl"), JSON.stringify({ role: roleFor(prompt), prompt,
        provider: actualModel.provider, model: actualModel.id, tools: options.tools || [], cwd: options.cwd }) + "\n");
      emit({ type: "agent_start" });
      emit({ type: "turn_start" });
      lastAssistantText = replyFor(prompt, options.cwd);
      emit({ type: "agent_end", messages: [{ role: "assistant", provider: actualModel.provider,
        model: actualModel.id, api: "mock-events", usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15 } }], willRetry: false });
      emit({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: lastAssistantText }] } });
    },
    getLastAssistantText() { return lastAssistantText; },
    getSessionStats() { return { tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 }; },
    async abort() {},
    dispose() { listeners.clear(); },
  };
  return { session };
}

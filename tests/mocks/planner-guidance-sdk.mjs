import fs from "node:fs";
import path from "node:path";
export { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } from "./file-tool-factories.mjs";
import { comparisonReply } from "./comparison-reply.mjs";

// The condition crosses the real planner prompt and frozen assignment. Workers
// do not inspect guidance configuration or evaluation-arm environment values.
export const GUIDANCE = "For every approach, explicitly check strict boundaries, duplicates, and preservation of the input.";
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
  if (prompt.includes("read-only comparative selector")) return "comparator";
  if (prompt.includes("independent read-only verifier")) return "verifier";
  if (prompt.includes("independent coding worker")) return "worker";
  if (/You are a planner guidance proposer/i.test(prompt)
    || /guidance[- ](?:only )?proposal|propos(?:e|er|al).*guidance/i.test(prompt)
      && !prompt.includes("Create one shared solution plan for this tree.")) return "proposer";
  return "planner";
}

function replyFor(prompt, cwd) {
  const role = roleFor(prompt);
  if (role === "comparator") return comparisonReply(prompt);
  const scenario = process.env.SWARM_TEST_GUIDANCE_CASE || "positive";
  if (role === "proposer") {
    if (scenario === "proposal-empty-recovery" && !prompt.includes("The previous call returned no assistant text.")) return "";
    if (scenario === "no-op") return JSON.stringify({ schemaVersion: 1, guidance: [] });
    if (scenario === "normalized-unchanged") return JSON.stringify({ schemaVersion: 1, guidance: ["  " + GUIDANCE + "\t"] });
    if (scenario === "malformed") return "{";
    if (scenario === "duplicate") return JSON.stringify({ schemaVersion: 1, guidance: [GUIDANCE, " " + GUIDANCE + " "] });
    if (scenario === "oversize") return JSON.stringify({ schemaVersion: 1, guidance: ["x".repeat(100_000)] });
    if (scenario === "unauthorized") return JSON.stringify({ schemaVersion: 1, guidance: [GUIDANCE], decision: "ACCEPT" });
    if (scenario === "proposer-failure") throw new Error("Controlled guidance proposer transport failure");
    return JSON.stringify({ schemaVersion: 1, guidance: [GUIDANCE] });
  }
  if (role === "planner") {
    if (scenario === "child-failure" && process.env.PI_SWARM_POLICY_IMPROVEMENT === "0" && prompt.includes(GUIDANCE)) {
      throw new Error("Controlled candidate evaluation planner transport failure");
    }
    const guided = prompt.includes(GUIDANCE) && !["normalized-unchanged", "assignment-unchanged"].includes(scenario);
    if (scenario === "planner-repair" && guided && !prompt.includes("Repair the planner response format only")) return "{";
    return JSON.stringify({ summary: "Controlled guidance assignment fixture.", assignment: {
      strategy: guided ? "guided-A" : "baseline-A",
      instruction: "Implement the original task.",
      focus: ["strict boundaries", "duplicates", "input preservation"] } });
  }
  if (role === "worker") {
    const guided = /"strategy":"guided-[A-D]"/.test(prompt);
    fs.writeFileSync(path.join(cwd, "solution.py"), "def has_close_elements(numbers, threshold):\n    "
      + (guided ? "return any(abs(numbers[i]-numbers[j]) < threshold for i in range(len(numbers)) for j in range(i+1,len(numbers)))"
        : "return False") + "\n");
    fs.writeFileSync(path.join(cwd, "answer.txt"), "Controlled fixture uses literal distinct-position pair checks.");
    return "Implementation written; executable checks and the independent reviewer determine acceptance.";
  }
  const tree = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1];
  const branch = prompt.match(/BRANCH ID: ([A-D])/m)?.[1];
  const revision = prompt.match(/REVISION ID: ([A-Z][0-9]+)/m)?.[1];
  const artifact = prompt.match(/"artifactSha256":"([a-f0-9]{64})"/)?.[1]
    || prompt.match(/ARTIFACT_SHA256: ([a-f0-9]{64})/)?.[1];
  if (!tree || !branch || !revision || !artifact) throw new Error("Guidance fixture requires exact verifier identity");
  const checks = prompt.match(/"status":"(PASS|FAIL|UNKNOWN)"/)?.[1];
  const decision = checks === "PASS" ? "ACCEPT" : "REJECT";
  return `DECISION: ${decision}\nTREE: ${tree}\nBRANCH: ${branch}\nREVISION: ${revision}\nARTIFACT_SHA256: ${artifact}\n`
    + "EVIDENCE: Exact current artifact and executable checks reviewed.\n"
    + (decision === "REJECT" ? "BLOCKER: Executable task requirements fail.\n" : "") + "END_REVIEW";
}

export async function createAgentSession(options) {
  const listeners = new Set();
  const actualModel = options.model || model;
  let lastAssistantText;
  const emit = event => { for (const listener of listeners) listener(event); };
  return { session: {
    model: actualModel,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async prompt(prompt) {
      const output = process.argv[3];
      if (!output || !path.isAbsolute(output)) throw new Error("Guidance fixture requires an absolute CLI output");
      fs.appendFileSync(path.join(output, "sdk-calls.jsonl"), JSON.stringify({ role: roleFor(prompt), prompt,
        cwd: options.cwd, provider: actualModel.provider, model: actualModel.id,
        tools: options.tools || [], noTools: options.noTools || null, inMemory: options.sessionManager !== undefined,
        nestedImprovement: process.env.PI_SWARM_POLICY_IMPROVEMENT || null,
        proposalMode: process.env.PI_SWARM_POLICY_PROPOSAL || null,
        initialGuidancePath: process.env.PI_SWARM_PLANNER_GUIDANCE || null,
        maxTrees: process.env.PI_SWARM_MAX_TREES,
        maxExpansions: process.env.PI_SWARM_MAX_EXPANSIONS,
        stagnant: process.env.PI_SWARM_MAX_STAGNANT_EXPANSIONS }) + "\n");
      emit({ type: "agent_start" }); emit({ type: "turn_start" });
      lastAssistantText = replyFor(prompt, options.cwd);
      emit({ type: "agent_end", messages: [{ role: "assistant", provider: actualModel.provider,
        model: actualModel.id, api: "mock-events",
        usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15 } }], willRetry: false });
      emit({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: lastAssistantText }] } });
    },
    getLastAssistantText() { return lastAssistantText; },
    getSessionStats() { return { tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 }; },
    async abort() {},
    dispose() { listeners.clear(); },
  } };
}

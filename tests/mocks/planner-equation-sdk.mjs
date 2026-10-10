import fs from "node:fs";
import path from "node:path";
export { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } from "./file-tool-factories.mjs";
import { comparisonReply } from "./comparison-reply.mjs";

// Guidance still crosses the actual planner prompt and frozen assignment. The
// evaluation cases change only fixture replies, not usage or attempt receipts.
export const GUIDANCE = "For every approach, explicitly check strict boundaries, duplicates, and preservation of the input.";
const model = { provider: "mock", id: "mock", api: "mock-events", reasoning: false, input: ["text"] };
let guidedPlan = false;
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
  const scenario = process.env.SWARM_TEST_EQUATION_CASE || "positive";
  const evaluation = process.env.PI_SWARM_POLICY_IMPROVEMENT === "0";
  const emptyRetry = prompt.includes("The previous call returned no assistant text.");
  if (role === "proposer") return JSON.stringify({ schemaVersion: 1, guidance: [GUIDANCE] });
  if (role === "planner") {
    guidedPlan = prompt.includes(GUIDANCE);
    if (evaluation && !guidedPlan && ["tie", "worse"].includes(scenario) && !emptyRetry) return "";
    return JSON.stringify({ summary: "Controlled guidance assignment fixture.", assignment: {
      strategy: guidedPlan ? "guided-A" : "baseline-A",
      instruction: "Implement the original task.",
      focus: ["strict boundaries", "duplicates", "input preservation"] } });
  }
  if (role === "worker") {
    const guided = /"strategy":"guided-[A-D]"/.test(prompt);
    if (evaluation && scenario === "worse" && !guided && !emptyRetry) return "";
    const identity = prompt.match(/^REVISION ID: ([A-D][1-9][0-9]*)$/m)?.[1]
      || cwd.match(/[\\/]([A-D][1-9][0-9]*)(?:[\\/]workspace)?$/)?.[1];
    const revision = Number(identity?.slice(1));
    if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("Equation fixture requires the current worker revision");
    const branch = identity[0];
    let correct = guided;
    if (evaluation && scenario === "tie") correct = true;
    if (evaluation && scenario === "worse") correct = !guided || revision > 1;
    if (evaluation && scenario === "all-failure") correct = false;
    if (evaluation && scenario === "unknown-review") correct = guided || branch === "A";
    fs.writeFileSync(path.join(cwd, "solution.py"), "def has_close_elements(numbers, threshold):\n    "
      + (correct ? "return any(abs(numbers[i]-numbers[j]) < threshold for i in range(len(numbers)) for j in range(i+1,len(numbers)))"
        : "return False") + "\n");
    fs.writeFileSync(path.join(cwd, "answer.txt"), "Controlled fixture uses literal distinct-position pair checks.");
    return "Implementation written; executable checks and the independent reviewer determine acceptance.";
  }
  if (evaluation && !guidedPlan && ["tie", "worse"].includes(scenario) && !emptyRetry) return "";
  const tree = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1];
  const branch = prompt.match(/BRANCH ID: ([A-D])/m)?.[1];
  const revision = prompt.match(/REVISION ID: ([A-Z][0-9]+)/m)?.[1];
  const artifact = prompt.match(/"artifactSha256":"([a-f0-9]{64})"/)?.[1]
    || prompt.match(/ARTIFACT_SHA256: ([a-f0-9]{64})/)?.[1];
  if (!tree || !branch || !revision || !artifact) throw new Error("Guidance fixture requires exact verifier identity");
  const checks = prompt.match(/"status":"(PASS|FAIL|UNKNOWN)"/)?.[1];
  const decision = evaluation && scenario === "unknown-review" && !guidedPlan && branch === "A" ? "UNKNOWN"
    : checks === "PASS" ? "ACCEPT" : "REJECT";
  return `DECISION: ${decision}\nTREE: ${tree}\nBRANCH: ${branch}\nREVISION: ${revision}\nARTIFACT_SHA256: ${artifact}\n`
    + "EVIDENCE: Exact current artifact and executable checks reviewed.\n"
    + (decision === "REJECT" ? "BLOCKER: Executable task requirements fail.\n"
      : decision === "UNKNOWN" ? "BLOCKER: Cause undetermined; this valid review does not establish acceptance.\n" : "") + "END_REVIEW";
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

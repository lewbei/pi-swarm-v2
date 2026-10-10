import fs from "node:fs";
import path from "node:path";
export { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } from "./file-tool-factories.mjs";
import { comparisonReply } from "./comparison-reply.mjs";

// Dedicated deterministic SDK seam. Calls are always written to this process's
// CLI output argument, including policy evaluation children with fresh outputs.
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
  if (role === "comparator") return process.env.SWARM_TEST_POLICY_COMPARISON_UNDECIDED === "1" ? "{" : comparisonReply(prompt);
  const branch = prompt.match(/BRANCH ID: ([A-D])/m)?.[1];
  const revision = prompt.match(/REVISION ID: ([A-Z][0-9]+)/m)?.[1];
  const tree = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1] || "T1";
  const evaluation = prompt.includes("D5B EVALUATION TASK");
  const scenario = process.env.SWARM_TEST_POLICY_CASE || "win";
  const candidate = Number(process.env.PI_SWARM_MAX_STAGNANT_EXPANSIONS) === (scenario === "reset-before-repeat" ? 3 : 2);
  if (role === "planner") return JSON.stringify({ summary: "Frozen shared-plan policy acceptance fixture.",
    assignment: { strategy: "policy-A", instruction: "Implement the original task.",
      focus: ["strict comparison", "duplicates"] } });
  if (role === "worker") {
    const expansion = Number(revision.slice(1));
    let solves = false;
    if (evaluation) {
      if (scenario === "unexercised") solves = true;
      else if (scenario === "regression") solves = !candidate;
      else if (scenario === "reset-before-repeat") solves = candidate && (branch !== "A" || expansion >= 5);
      else solves = candidate && (branch !== "A" || expansion >= 3);
    } else if (tree === "T2") solves = branch !== "A" || expansion >= 3;
    fs.writeFileSync(path.join(cwd, "solution.py"), "def has_close_elements(numbers, threshold):\n    "
      + (solves ? "return any(abs(numbers[i]-numbers[j]) < threshold for i in range(len(numbers)) for j in range(i+1,len(numbers)))"
        : "return False") + "\n");
    fs.writeFileSync(path.join(cwd, "answer.txt"), "Deterministic policy fixture " + revision);
    return "Implemented " + revision + "; executable checks determine correctness.";
  }
  const artifact = prompt.match(/\"artifactSha256\":\"([a-f0-9]{64})\"/)?.[1]
    || prompt.match(/ARTIFACT_SHA256: ([a-f0-9]{64})/)?.[1];
  if (!artifact || !branch || !revision) throw new Error("Policy fixture requires exact review identity");
  const status = prompt.match(/\"status\":\"(PASS|FAIL|UNKNOWN)\"/)?.[1];
  let decision = status === "PASS" ? "ACCEPT" : "REJECT";
  if (scenario === "reset-before-repeat" && evaluation && candidate && branch === "A"
    && ["A3", "A4"].includes(revision)) decision = "UNKNOWN";
  return `DECISION: ${decision}\nTREE: ${tree}\nBRANCH: ${branch}\nREVISION: ${revision}\nARTIFACT_SHA256: ${artifact}\nEVIDENCE: Exact current artifact and executable checks reviewed.\n`
    + (decision === "REJECT" ? "BLOCKER: Executable task requirements fail.\n" : "") + "END_REVIEW";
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
      const role = roleFor(prompt);
      const output = process.argv[3];
      if (!output || !path.isAbsolute(output)) throw new Error("Policy fixture requires explicit absolute CLI output");
      const mutationMode = process.env.SWARM_TEST_POLICY_MUTATION_MODE;
      const mutation = mutationMode === "frozen-command" ? path.join(path.dirname(process.argv[2]), "check.json")
        : mutationMode === "earlier-child-check" ? path.join(path.dirname(output), "incumbent", "checks", "check.py")
          : process.env.SWARM_TEST_POLICY_MUTATION_PATH;
      const mutationTurn = mutationMode !== "earlier-child-check"
        || Number(process.env.PI_SWARM_MAX_STAGNANT_EXPANSIONS) === 2;
      if (mutation && mutationTurn && prompt.includes("D5B EVALUATION TASK") && role === "planner" && !fs.existsSync(mutation + ".changed")) {
        if (mutationMode === "frozen-command") {
          const config = JSON.parse(fs.readFileSync(mutation, "utf8"));
          config.command = ["python", "-c", "print('PASS')"];
          fs.writeFileSync(mutation, JSON.stringify(config));
        } else fs.appendFileSync(mutation, "\n# isolated policy acceptance mutation\n");
        fs.writeFileSync(mutation + ".changed", "changed only a temporary acceptance fixture");
      }
      fs.appendFileSync(path.join(output, "sdk-calls.jsonl"), JSON.stringify({ role, prompt,
        provider: actualModel.provider, model: actualModel.id, tools: options.tools || [],
        cwd: options.cwd, inMemory: options.sessionManager !== undefined,
        nestedImprovement: process.env.PI_SWARM_POLICY_IMPROVEMENT || null,
        maxTrees: process.env.PI_SWARM_MAX_TREES,
        stagnant: process.env.PI_SWARM_MAX_STAGNANT_EXPANSIONS }) + "\n");
      if (process.env.SWARM_TEST_POLICY_CASE === "child-crash-billed"
        && prompt.includes("D5B EVALUATION TASK") && role === "planner") process.exit(91);
      emit({ type: "agent_start" });
      emit({ type: "turn_start" });
      lastAssistantText = replyFor(prompt, options.cwd);
      const unknown = process.env.SWARM_TEST_POLICY_CASE === "unknown-usage" && prompt.includes("D5B EVALUATION TASK");
      const billed = ["billed-cost", "child-crash-billed"].includes(process.env.SWARM_TEST_POLICY_CASE);
      emit({ type: "agent_end", messages: unknown ? [] : [{ role: "assistant",
        provider: actualModel.provider, model: actualModel.id, api: "mock-events",
        usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15,
          ...(billed ? { cost: { total: 0.1 } } : {}) } }], willRetry: false });
      emit({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: lastAssistantText }] } });
    },
    getLastAssistantText() { return lastAssistantText; },
    getSessionStats() { return { tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 }; },
    async abort() {},
    dispose() { listeners.clear(); },
  };
  return { session };
}

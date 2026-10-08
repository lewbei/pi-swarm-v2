import fs from "node:fs";
import path from "node:path";
import { comparisonReply } from "./comparison-reply.mjs";

// Offline fixture only. Neither worker correctness nor review decisions depend
// on the controller's stagnation tolerance. These worlds test recorded behavior,
// not hosted-model quality or the benefit of an exploration policy.
const model = { provider: "mock", id: "mock", api: "mock-events", reasoning: false, input: ["text"] };
const scenarios = new Set(["helpful", "useless", "mixed", "unknown"]);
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
  const scenario = process.env.SWARM_TEST_CONTINUATION_CASE;
  if (!scenarios.has(scenario)) throw new Error("Unknown offline continuation fixture scenario");
  if (role === "comparator") return comparisonReply(prompt);
  if (role === "planner") return JSON.stringify({ summary: "One frozen shared plan for all four complete workers.",
    assignment: { strategy: "shared-iterative-pairs", instruction: "Implement the complete original task from task.md.",
      focus: ["strict pair distance", "distinct positions and duplicates", "preserve input"] } });
  const branch = prompt.match(/^BRANCH ID: ([A-D])$/m)?.[1];
  const revision = prompt.match(/^REVISION ID: ([A-D][1-9][0-9]*)$/m)?.[1];
  const tree = prompt.match(/^TREE ID: (T[1-9][0-9]*)$/m)?.[1];
  if (!branch || !revision || !tree) throw new Error("Continuation fixture requires exact revision identity");
  if (role === "worker") {
    const index = Number(revision.slice(1));
    const solves = scenario === "helpful" ? branch === "A" && index >= 3
      : scenario === "mixed" ? branch === "A" || branch === "D" || (branch === "B" && index >= 3)
        : scenario === "unknown" ? branch === "A" : false;
    const body = solves
      ? "return any(abs(numbers[i] - numbers[j]) < threshold for i in range(len(numbers)) for j in range(i + 1, len(numbers)))"
      : "return False";
    fs.writeFileSync(path.join(cwd, "solution.py"), "def has_close_elements(numbers, threshold):\n    " + body
      + "\n# Current revision: " + revision + "; comments are not problem-state progress.\n");
    fs.writeFileSync(path.join(cwd, "answer.txt"), "Private branch " + branch + " fixture explanation for " + revision
      + ". This changing wording is not controller-observed progress.\n");
    return "Implemented " + revision + "; private branch " + branch + " history remains scoped. Checks determine the task result.";
  }
  if (scenario === "mixed" && branch === "D") return "{ malformed verifier output from the offline fixture";
  const artifact = prompt.match(/"artifactSha256":"([a-f0-9]{64})"/)?.[1]
    || prompt.match(/ARTIFACT_SHA256: ([a-f0-9]{64})/)?.[1];
  const status = prompt.match(/"status":"(PASS|FAIL|UNKNOWN|NOT_RUN)"/)?.[1];
  if (!artifact || !status) throw new Error("Continuation fixture requires artifact-bound check evidence");
  const decision = scenario === "unknown" && branch === "A" && revision === "A1" ? "UNKNOWN"
    : status === "PASS" ? "ACCEPT" : status === "FAIL" ? "REJECT" : "UNKNOWN";
  return `DECISION: ${decision}\nTREE: ${tree}\nBRANCH: ${branch}\nREVISION: ${revision}\nARTIFACT_SHA256: ${artifact}\n`
    + "EVIDENCE: Only the supplied executable result and current artifact are recorded.\n"
    + (decision === "REJECT" ? "BLOCKER: The return False implementation misses positive strict-distance cases; repair solution.py.\n"
      : decision === "UNKNOWN" ? "BLOCKER: Cause undetermined; this valid review does not establish acceptance.\n" : "BLOCKER: None\n")
    + "END_REVIEW";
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
      const output = process.argv[3];
      if (!output || !path.isAbsolute(output)) throw new Error("Continuation fixture needs an absolute CLI output directory");
      const role = roleFor(prompt);
      fs.appendFileSync(path.join(output, "sdk-calls.jsonl"), JSON.stringify({ role, prompt,
        provider: actualModel.provider, model: actualModel.id, tools: options.tools || [],
        cwd: options.cwd, scenario: process.env.SWARM_TEST_CONTINUATION_CASE }) + "\n");
      emit({ type: "agent_start" });
      emit({ type: "turn_start" });
      lastAssistantText = replyFor(prompt, options.cwd);
      emit({ type: "agent_end", messages: [{ role: "assistant", provider: actualModel.provider,
        model: actualModel.id, api: "mock-events", usage: { input: 10, output: 5, cacheRead: 0,
          cacheWrite: 0, totalTokens: 15 } }], willRetry: false });
      emit({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: lastAssistantText }] } });
    },
    getLastAssistantText() { return lastAssistantText; },
    getSessionStats() { return { tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 }; },
    async abort() {},
    dispose() { listeners.clear(); },
  };
  return { session };
}

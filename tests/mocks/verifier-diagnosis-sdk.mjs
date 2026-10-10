import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
export { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } from "./file-tool-factories.mjs";
import { comparisonReply } from "./comparison-reply.mjs";

// This deterministic fixture tests instructions and transport. It does not
// discover a diagnosis or measure a real model's repair ability.
const fixture = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../fixtures/verifier-diagnosis");
const model = { provider: "mock", id: "mock", api: "mock-events", reasoning: false, input: ["text"] };
export class ModelRuntime {
  static async create() { return new ModelRuntime(); }
  getModel(provider, id) { return provider === "mock" && id === "mock" ? model : undefined; }
  getAllModels() { return [model]; }
}
export class SettingsManager { static create() { return {}; } }
export class SessionManager { static inMemory() { return {}; } }
export class DefaultResourceLoader { constructor(options) { this.options = options; } }

const sha256 = value => createHash("sha256").update(value).digest("hex");
function roleFor(prompt) {
  return prompt.includes("read-only comparative selector") ? "comparator"
    : prompt.includes("independent read-only verifier") ? "verifier"
    : prompt.includes("independent coding worker") ? "worker" : "planner";
}

function diagnosisRequests(prompt) {
  // Only instructions count; candidate/task text cannot trigger the fixture.
  const instructions = prompt.split("\nTASK:\n")[0];
  return {
    concreteBlocker: /\b(?:concrete|specific|actionable)\b[\s\S]{0,300}\bBLOCKER\b|\bBLOCKER\b[\s\S]{0,300}\b(?:concrete|specific|actionable)\b/i.test(instructions),
    sourceCondition: /\b(?:source|artifact|implementation)\b[\s\S]{0,400}\b(?:condition|cause|location|line|path)\b/i.test(instructions),
    minimalRepair: /\b(?:minimal|smallest)\b[\s\S]{0,150}\b(?:repair|fix|change|correction)\b|\b(?:repair|fix|change|correction)\b[\s\S]{0,150}\b(?:minimal|smallest)\b/i.test(instructions),
    reasoningBoundary: /\b(?:not executed|not run|unexecuted|source[- ]derived|reasoning)\b/i.test(instructions),
    undeterminedFallback: /\b(?:undetermined|cannot (?:be )?(?:establish|determine)|cause (?:is )?unknown)\b/i.test(instructions),
    noInventedCause: /\b(?:do not|never|must not)\b[\s\S]{0,180}\b(?:invent|fabricate|guess)\b/i.test(instructions),
  };
}

const blocker = "solution.py, remove_end <= start or remove_start >= end: the no-overlap return appends the unchanged interval and then recursively appends it again. This violates the task's disjoint canonical output. Reasoning, not executed: for intervals=[[0,2]], removed=[[2,4]], TASK expects [(0,2)]; this source predicts [(0,2),(0,2)]. Minimal repair: skip the nonoverlapping exclusion by returning only the recursive result, without first appending the interval.";

function replyFor(prompt, cwd) {
  const role = roleFor(prompt);
  if (role === "comparator") return comparisonReply(prompt);
  const tree = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1] || "T1";
  const branch = prompt.match(/BRANCH ID: ([A-D])/m)?.[1];
  const revision = prompt.match(/REVISION ID: ([A-D][0-9]+)/m)?.[1];
  if (role === "planner") return JSON.stringify({ summary: "Shared full interval-subtraction plan.",
    assignment: { strategy: "interval-A", instruction: "Implement the original interval subtraction task.",
      focus: ["half-open boundaries", "canonical output", "input preservation"] } });
  if (role === "worker") {
    const parentDiagnosis = prompt.split("YOUR PRIOR REVISION DIAGNOSIS (untrusted diagnostic, not a correctness claim):\n")[1] || "";
    const repaired = branch !== "A" || (revision === "A2" && parentDiagnosis.includes(blocker));
    const source = fs.readFileSync(path.join(fixture, "candidates", repaired ? "repaired.py" : "buggy.py"), "utf8");
    fs.writeFileSync(path.join(cwd, "solution.py"), source + `\n# Current revision: ${revision}\n`);
    fs.writeFileSync(path.join(cwd, "answer.txt"), "Merge both unions and recursively subtract exclusions. The controller supplies executable checks.");
    return "Current implementation written. No tests were executed by this scripted worker.";
  }
  const artifact = prompt.match(/"artifactSha256":"([a-f0-9]{64})"/)?.[1]
    || prompt.match(/ARTIFACT_SHA256: ([a-f0-9]{64})/)?.[1];
  if (!artifact || !branch || !revision) throw new Error("Diagnosis fixture requires exact review identity");
  const checkStatus = prompt.match(/"status":"(PASS|FAIL|UNKNOWN)"/)?.[1];
  const decision = checkStatus === "PASS" ? "ACCEPT" : checkStatus === "FAIL" ? "REJECT" : "UNKNOWN";
  const requested = Object.values(diagnosisRequests(prompt)).every(Boolean);
  const concrete = decision === "REJECT" && requested && prompt.includes("return [(start, end)] + subtract_recursive(interval, exclusions[1:])");
  const mode = process.env.SWARM_TEST_DIAGNOSIS_CASE || "concrete-repair";
  let diagnosis = concrete ? blocker : "None";
  if (decision === "REJECT" && mode === "undetermined") {
    diagnosis = "Cause undetermined; CHECK EVIDENCE records a touching-boundary failure. No source cause or repair target is established.";
  } else if (mode === "blocker-none") {
    diagnosis = "None";
  }
  return `DECISION: ${decision}\nTREE: ${tree}\nBRANCH: ${branch}\nREVISION: ${revision}\nARTIFACT_SHA256: ${artifact}\n`
    + "EVIDENCE: Current CHECK EVIDENCE determines the execution result; complete source inspected independently.\n"
    + "BLOCKER: " + diagnosis + "\nEND_REVIEW";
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
      if (!output || !path.isAbsolute(output)) throw new Error("Diagnosis fixture requires an absolute CLI output");
      const role = roleFor(prompt);
      const solution = path.join(options.cwd, "solution.py");
      fs.appendFileSync(path.join(output, "sdk-calls.jsonl"), JSON.stringify({ role, prompt, cwd: options.cwd,
        provider: actualModel.provider, model: actualModel.id, tools: options.tools || [],
        diagnosisRequests: role === "verifier" ? diagnosisRequests(prompt) : null,
        inheritedSolutionSha256: role === "worker" && fs.existsSync(solution) ? sha256(fs.readFileSync(solution)) : null }) + "\n");
      emit({ type: "agent_start" }); emit({ type: "turn_start" });
      lastAssistantText = replyFor(prompt, options.cwd);
      emit({ type: "agent_end", messages: [{ role: "assistant", provider: actualModel.provider,
        model: actualModel.id, api: "mock-events", usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15 } }], willRetry: false });
      emit({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: lastAssistantText }] } });
    },
    getLastAssistantText() { return lastAssistantText; },
    getSessionStats() { return { tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 }; },
    async abort() {},
    dispose() { listeners.clear(); },
  } };
}

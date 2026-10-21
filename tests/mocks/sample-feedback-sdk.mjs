import fs from "node:fs";
import path from "node:path";
export { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } from "./file-tool-factories.mjs";
import { comparisonReply } from "./comparison-reply.mjs";

// Deterministic transport fixture for worker sample feedback. It exercises the
// controller's tool, receipts and diagnosis ordering; it measures no model skill.
const model = { provider: "mock", id: "mock", api: "mock-events", reasoning: false, input: ["text"] };
export class ModelRuntime {
  static async create() { return new ModelRuntime(); }
  getModel(provider, id) { return provider === "mock" && id === "mock" ? model : undefined; }
  getAllModels() { return [model]; }
}
export class SettingsManager { static create() { return {}; } }
export class SessionManager { static inMemory() { return {}; } }
export class DefaultResourceLoader { constructor(options) { this.options = options; } }

const SOURCES = {
  buggy: "a, b = map(int, input().split())\nprint(a * b)\n",
  fixed: "a, b = map(int, input().split())\nprint(a + b)\n",
  overfit: "print(3)\n",
  syntax: "def broken(:\n    pass\n",
};
const SYNTAX_BLOCKER = "Syntax errors in solution.py: multiple unbalanced parentheses prevent the script from executing.";

function roleFor(prompt) {
  return prompt.includes("read-only comparative selector") ? "comparator"
    : prompt.includes("independent read-only verifier") ? "verifier"
    : prompt.includes("independent coding worker") ? "worker" : "planner";
}

async function runWorker(prompt, options, output) {
  const mode = process.env.SWARM_SAMPLE_CASE || "feedback";
  const tool = (options.customTools || []).find(item => item.name === "run_samples");
  const record = entry => fs.appendFileSync(path.join(output, "sample-results.jsonl"), JSON.stringify({
    revision: prompt.match(/REVISION ID: ([A-D][0-9]+)/m)?.[1], ...entry }) + "\n");
  const write = name => fs.writeFileSync(path.join(options.cwd, "solution.py"), SOURCES[name]);
  const call = async () => {
    try {
      const result = await tool.execute("sample-call", {}, undefined);
      const text = result.content.map(part => part.text).join("\n");
      record({ outcome: "RESULT", text });
      return text;
    } catch (error) {
      record({ outcome: "ERROR", error: error.message });
      return null;
    }
  };
  fs.writeFileSync(path.join(options.cwd, "answer.txt"), "Add the two integers.");
  if (mode === "feedback" || mode === "no-samples") {
    write("buggy");
    if (tool) {
      const first = await call();
      if (first && /STATUS: FAIL/.test(first)) { write("fixed"); await call(); }
    } else {
      write("fixed");
    }
  } else if (mode === "overfit") {
    write("overfit");
    if (tool) await call();
  } else if (mode === "cap") {
    write("fixed");
    for (let index = 0; index < 3; index++) await call();
  } else if (mode === "contradicted") {
    write("buggy");
  } else if (mode === "real-syntax") {
    write("syntax");
  } else if (mode === "plan-rsi") {
    fs.writeFileSync(path.join(options.cwd, "PLAN.md"), "# Draft Plan\n## 1. Objective\nTODO fill details\n");
    if (tool) {
      const first = await call();
      if (first && /STATUS: FAIL/.test(first)) {
        const fullMd = [
          "# Master Architecture Plan",
          "## 1. Objective & Scope",
          "Design a clean, fault-tolerant distributed key-value cache with deterministic eviction and bounded latency.",
          "## 2. Architecture & Component Contracts",
          "Split the system into a RequestRouter and a ShardedLRUCache with strict ownership and zero shared mutable globals.",
          "## 3. Clean Control Flow Design",
          "Use early-return guard clauses at entry points, frozen command dispatch tables instead of if/else ladders, and switch-case state transitions.",
          "## 4. Complexity, Edge Cases & Verification",
          "Time complexity O(1) amortized per get/put; space complexity O(C) bounded by capacity C. Verify empty key, capacity=1 eviction, and concurrent TTL expiry.",
        ].join("\n\n") + "\n";
        const fullJson = {
          summary: "Fault-tolerant sharded LRU cache with declarative command dispatch and O(1) operations.",
          strategy: "Partition keys across shards by hash and use doubly-linked list + hash map per shard with early-return guards.",
          components: [
            { name: "RequestRouter", responsibility: "Validate request keys and route to shard via declarative command table" },
            { name: "ShardedLRUCache", responsibility: "Maintain O(1) get/put/evict invariants per shard" },
          ],
          controlFlow: [
            "Early-return guard clauses on invalid/expired keys",
            "Declarative command lookup table instead of if/else chains",
          ],
          complexity: "Time: O(1) amortized per operation; Space: O(N) bounded by max capacity",
          edgeCases: [
            "Capacity = 1 immediate eviction on second insert",
            "Duplicate key update moves node to MRU head without growing size",
            "Expired TTL entry treated as cache miss and unlinked immediately",
          ],
          verificationSteps: [
            "Run unit tests covering get/put/evict boundary transitions",
            "Run property-based stress test verifying size <= capacity invariant",
          ],
        };
        fs.writeFileSync(path.join(options.cwd, "PLAN.md"), fullMd);
        fs.writeFileSync(path.join(options.cwd, "PLAN.json"), JSON.stringify(fullJson, null, 2) + "\n");
        await call();
      }
    }
  }
  return "Wrote deliverables.";
}

function verifierReply(prompt) {
  const tree = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1] || "T1";
  const branch = prompt.match(/BRANCH ID: ([A-D])/m)?.[1];
  const revision = prompt.match(/REVISION ID: ([A-D][0-9]+)/m)?.[1];
  const artifact = prompt.match(/"artifactSha256":"([a-f0-9]{64})"/)?.[1] || prompt.match(/ARTIFACT_SHA256: ([a-f0-9]{64})/)?.[1];
  if (!artifact || !branch || !revision) throw new Error("Sample fixture requires exact review identity");
  const checkStatus = prompt.match(/"status":"(PASS|FAIL|UNKNOWN)"/)?.[1];
  const decision = checkStatus === "PASS" ? "ACCEPT" : checkStatus === "FAIL" ? "REJECT" : "UNKNOWN";
  const mode = process.env.SWARM_SAMPLE_CASE || "feedback";
  const blocker = decision === "REJECT" && ["contradicted", "real-syntax"].includes(mode) ? SYNTAX_BLOCKER : "None";
  return `DECISION: ${decision}\nTREE: ${tree}\nBRANCH: ${branch}\nREVISION: ${revision}\nARTIFACT_SHA256: ${artifact}\n`
    + "EVIDENCE: Current CHECK EVIDENCE determines the execution result.\nBLOCKER: " + blocker + "\nEND_REVIEW";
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
      const output = process.argv[process.argv.length - 2];
      if (!output || !path.isAbsolute(output)) throw new Error("Sample fixture requires an absolute CLI output");
      const role = roleFor(prompt);
      fs.appendFileSync(path.join(output, "sdk-calls.jsonl"), JSON.stringify({ role, prompt, tools: options.tools || [],
        customTools: (options.customTools || []).map(item => item.name) }) + "\n");
      emit({ type: "agent_start" }); emit({ type: "turn_start" });
      lastAssistantText = role === "worker" ? await runWorker(prompt, options, output)
        : role === "verifier" ? verifierReply(prompt)
          : role === "comparator" ? comparisonReply(prompt)
            : JSON.stringify({ summary: "Shared plan: add two integers.", assignment: { strategy: "direct",
              instruction: "Read A B and print A + B.", focus: ["sample 1", "negative numbers"] } });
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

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
          "Design a clean, fault-tolerant distributed key-value cache with deterministic eviction and bounded latency (< 5ms p99).",
          "## 2. File Structure & Function Contracts",
          "- `src/router.mjs`: HTTP request routing and key validation — `routeRequest(req, res)`, `validateCacheKey(key)`",
          "- `src/lru-shard.mjs`: Doubly-linked list + hash map LRU shard — `getEntry(key, nowMs)`, `putEntry(key, value, ttlMs)`, `evictTail()`",
          "- `tests/cache.test.mjs`: Unit and property-based eviction tests — `testCapacityEviction()`, `testTtlExpiry()`",
          "## 3. System Data Flow & Clean Control-Flow Dispatch Table",
          "Data flow: Client -> `src/router.mjs` -> `src/lru-shard.mjs` -> StorageNode.",
          "| State / Trigger | Function Invoked | Fallback |",
          "|---|---|---|",
          "| Missing or empty key | `validateCacheKey(key)` | Early-return 400 guard |",
          "| Cache hit (TTL valid) | `getEntry(key, nowMs)` | Move node to MRU head |",
          "| Cache miss or TTL expired | `putEntry(key, value, ttlMs)` | Call `evictTail()` if full |",
          "## 4. Vertical Implementation Tasks, Edge Cases & Verification",
          "Time complexity O(1) amortized per get/put (< 2ms); space complexity O(C) bounded by capacity C (256MB).",
          "- Edge case 1: Capacity = 1 immediate eviction on second insert",
          "- Edge case 2: Duplicate key update moves node to MRU head without growing size",
          "- Edge case 3: Expired TTL entry treated as cache miss and unlinked immediately",
          "- Verification check: Run `node --test tests/cache.test.mjs` on get/put/evict invariants",
        ].join("\n\n") + "\n";
        fs.writeFileSync(path.join(options.cwd, "PLAN.md"), fullMd);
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

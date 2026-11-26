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
          "## 1. System Objective & Data Flow",
          "Design a fault-tolerant distributed key-value cache (< 5ms p99). Flow: Client -> `src/router.mjs` -> `src/lru-shard.mjs` -> StorageNode.",
          "## 2. Shared Data Models & State Schema",
          "- `CacheEntry = { entryId: string, key: string, value: Uint8Array, expiresAtMs: number, prev: string|null, next: string|null }`",
          "- `ShardState = { shardId: string, capacity: number, reservedBytes: number, size: number, headKey: string|null, tailKey: string|null }`",
          "## 3. File Structure & Exported Function Contracts",
          "- `src/router.mjs`: HTTP routing & key validation — `routeRequest(req, res): Promise<{ status: number }>`, `validateCacheKey(key: string): { ok: boolean, code: string }`",
          "- `src/lru-shard.mjs`: O(1) LRU shard — `getEntry(key: string, nowMs: number): CacheEntry|null`, `putEntry(key: string, val: Uint8Array, ttlMs: number): { evictedKey: string|null }`, `evictTail(): string|null`",
          "- `tests/cache.test.mjs`: Eviction & TTL unit tests — `testCapacityEviction()`, `testTtlExpiry()`",
          "## 4. Per-Function Internal Logic & Algorithms",
          "- `getEntry`: Check map; if expired (`nowMs >= expiresAtMs`), unlink node and return `null`; else splice node to `headKey` in O(1).",
          "- `putEntry`: Guard `validateCacheKey(key)`; if `size === capacity`, call `evictTail()`; insert at `headKey` preserving `size <= capacity`.",
          "## 5. 5-Column Control-Flow State Dispatch Table",
          "| State | Trigger / Guard | Action Fn | Next State | Fallback / Recovery |",
          "|---|---|---|---|---|",
          "| IDLE | `!validateCacheKey(key).ok` | `routeRequest(req, res)` | REJECTED_400 | Return `{ ok: false, code: 'INVALID_KEY' }` |",
          "| LOOKUP | `nowMs < expiresAtMs` | `getEntry(key, nowMs)` | CACHE_HIT | Splice node to `headKey` |",
          "| INSERT | `size === capacity` | `putEntry(key, val, ttlMs)` | STORED_MRU | Call `evictTail()` before insert |",
          "## 6. Phased Build Criteria, Acceptance Test Matrix & Qualified Bounds",
          "- Phase 1 (Foundation): Implement `src/lru-shard.mjs` O(1) doubly-linked list + Map (< 2ms local lookup, 256MB cap).",
          "- Phase 2 (Routing): Implement `src/router.mjs` dispatch table and key guards.",
          "- Phase 3 (Verification): Run `node --test tests/cache.test.mjs` covering capacity=1 eviction and TTL expiry edge cases.",
          "| Test Case | Concrete Input | Expected Output | Bound |",
          "|---|---|---|---|",
          "| T1 Happy Path | `putEntry('k1', val, 5000)` then `getEntry('k1', 100)` | Returns `CacheEntry`, moves `'k1'` to `headKey` | < 1ms |",
          "| T2 Invariant Cap | `capacity = 1`, insert `'k1'` then `'k2'` | `evictTail()` evicts `'k1'`, `size <= 1` holds | O(1) |",
          "| T3 Boundary TTL | `nowMs === expiresAtMs` (`1000 === 1000`) | Unlinks expired node, returns `null` | < 1ms |",
          "| T4 Invalid Key | `validateCacheKey('')` (empty string) | Rejects with `{ ok: false, code: 'INVALID_KEY' }` | < 1ms |",
          "| T5 Duplicate Race | Two `putEntry('k1', ...)` updates | Overwrites in-place at `headKey`, `size` unchanged | O(1) |",
          "| T6 Empty Evict | `evictTail()` on empty shard (`size === 0`) | Returns `null` without pointer error | O(1) |",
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
  const isPlanMode = /PLANNING RSI MODE/.test(prompt);
  const evidence = isPlanMode
    ? "Rubric [S1=9/10, S2=9/10, S3=9/10, S4=9/10, S5=9/10, S6=9/10] PLAN.md satisfies all six sections."
    : "Current CHECK EVIDENCE determines the execution result.";
  return `DECISION: ${decision}\nTREE: ${tree}\nBRANCH: ${branch}\nREVISION: ${revision}\nARTIFACT_SHA256: ${artifact}\n`
    + "EVIDENCE: " + evidence + "\nBLOCKER: " + blocker + "\nEND_REVIEW";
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

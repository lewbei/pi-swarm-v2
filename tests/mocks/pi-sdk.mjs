import fs from "node:fs";
import path from "node:path";
export { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } from "./file-tool-factories.mjs";

const mode = process.env.SWARM_TEST_MODE || "mixed";
const mockModel = { provider: "mock", id: "mock", api: "mock-events", reasoning: false, input: ["text"] };
let comparisonCalls = 0;
const emptyReplySuffix = "\n\nThe previous call returned no assistant text. Inspect the existing files, complete the original request, and return a nonempty final response in the requested format.";

export class ModelRuntime {
  static async create() { return new ModelRuntime(); }
  getModel(provider, id) { return provider === "mock" && id === "mock" ? mockModel : undefined; }
  getAllModels() { return [mockModel]; }
}

export class SettingsManager {
  static create() { return {}; }
}

export class SessionManager {
  static inMemory() { return {}; }
}

export class DefaultResourceLoader {
  constructor(options) { this.options = options; }
}

function roleFor(prompt) {
  if (prompt.includes("read-only comparative selector")) return "comparator";
  if (prompt.includes("independent read-only verifier")) return "verifier";
  if (prompt.includes("independent coding worker")) return "worker";
  return "planner";
}

function buildReply(prompt, cwd) {
  let text;
  const role = roleFor(prompt);
  if (role === "comparator") {
    // Test-only source comparison, never a measurement of model quality.
    // askPi's native empty-response retry has this exact documented suffix.
    // Every other trailing instruction remains invalid for this strict seam.
    const requestPrompt = prompt.endsWith(emptyReplySuffix) ? prompt.slice(0, -emptyReplySuffix.length) : prompt;
    const input = JSON.parse(requestPrompt.split("COMPARISON INPUT:\n").at(-1));
    const inputSha256 = prompt.match(/^INPUT_SHA256: ([a-f0-9]{64})$/m)?.[1];
    if (!inputSha256 || input.candidates.length < 2) throw new Error("Mock comparator requires a bound eligible pool");
    comparisonCalls++;
    if (mode === "comparison-crash") throw new Error("controlled comparator failure");
    if ((mode === "comparison-empty-recovered" && comparisonCalls === 1)
      || (mode === "comparison-format-empty-recovered" && comparisonCalls === 2)) return "";
    if (mode === "comparison-format-empty-recovered" && comparisonCalls === 1) return "{";
    if (mode === "comparison-malformed" || (mode === "comparison-recovered" && comparisonCalls === 1)) return "{";
    const preferred = input.candidates.find(candidate => candidate.snapshot.includes(
      mode === "comparison-b-wins" ? "# revision B2" : "# revision A")) || input.candidates[0];
    const assessments = input.candidates.map(candidate => {
      const sortedCopy = candidate.snapshot.includes("ordered = sorted(numbers)");
      const quote = sortedCopy ? "ordered = sorted(numbers)"
        : "return any(abs(numbers[i]-numbers[j]) < threshold for i in range(len(numbers)) for j in range(i+1,len(numbers)))";
      return { candidateId: candidate.candidateId,
        analysis: sortedCopy ? "Source reasoning, not measured: sorting a copy then comparing adjacent pairs preserves inputs and has O(n log n) time."
          : "Source reasoning, not measured: the nested pair enumeration preserves inputs and has O(n^2) worst-case time.",
        evidence: [input.schemaVersion === 2 ? { sourceRef: candidate.candidateId + ":L"
          + (candidate.snapshot.split("\n").findIndex(line => line.includes(quote)) + 1) } : { quote }] };
    });
    const response = { inputSha256,
      outcome: mode === "comparison-tie" ? "TIE" : mode === "comparison-unknown" ? "UNKNOWN" : "WINNER",
      topCandidateIds: mode === "comparison-tie" ? input.candidates.map(candidate => candidate.candidateId)
        : mode === "comparison-unknown" ? [] : [preferred.candidateId],
      reason: mode === "comparison-b-wins" ? "The sorted-copy candidate has a source-inferred efficiency advantage; no benchmark was executed."
        : mode === "comparison-tie" ? "The fixture candidates use equivalent pair-enumeration source; no unique advantage is established."
          : mode === "comparison-unknown" ? "The controlled fixture declines to establish a preferred candidate."
            : "Deterministic test-only selection; this mock does not demonstrate model quality.", assessments };
    if (mode === "comparison-stale") response.inputSha256 = "0".repeat(64);
    if (mode === "comparison-foreign") response.assessments[0].candidateId = "foreign-candidate";
    if (mode === "comparison-invented-quote") {
      response.assessments[0].evidence[0] = input.schemaVersion === 2
        ? { sourceRef: "candidate-1:L999999" } : { quote: "THIS SOURCE CONDITION DOES NOT EXIST" };
    }
    if (mode === "comparison-duplicate-assessments") response.assessments[1] = { ...response.assessments[0] };
    if (mode === "comparison-missing-assessment") response.assessments.pop();
    if (mode === "comparison-invalid-top") response.topCandidateIds = ["foreign-candidate"];
    if (mode === "comparison-tamper") fs.appendFileSync(path.join(process.env.SWARM_TEST_OUTPUT_DIR,
      "trees", "T1", "branches", "B", "revisions", "B2", "workspace", "solution.py"), "\n# controlled post-comparison artifact mutation\n");
    if (mode === "comparison-check-tamper") fs.appendFileSync(path.join(process.env.SWARM_TEST_OUTPUT_DIR,
      "checks", "check.py"), "\n# controlled post-comparison check mutation\n");
    text = JSON.stringify(response);
  } else if (role === "verifier") {
    const branch = prompt.match(/BRANCH ID: ([A-D])/m)?.[1] || "A";
    const revision = prompt.match(/REVISION ID: ([A-Z][0-9]+)/m)?.[1] || branch + "1";
    const artifactSha = prompt.match(/\"artifactSha256\":\"([a-f0-9]{64})\"/)?.[1]
      || prompt.match(/ARTIFACT_SHA256: ([a-f0-9]{64})/)?.[1] || "0".repeat(64);
    const tree = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1] || "T1";
    const checkStatus = prompt.match(/\"status\":\"(PASS|FAIL|UNKNOWN)\"/)?.[1] || "UNKNOWN";
    let decision = checkStatus === "PASS" ? "ACCEPT" : "REJECT";
    if (branch === "C") decision = "UNKNOWN";
    if (mode === "solve-fourth" && branch === "A" && checkStatus !== "PASS") {
      decision = Number(revision.slice(1)) % 2 === 0 ? "REJECT" : "UNKNOWN";
    }
    const reviewRevision = ["verifier-stale", "verifier-live-dialect-stale"].includes(mode) ? "A0" : revision;
    const reviewBranch = mode === "verifier-cross-branch" ? "A" : branch;
    if (["verifier-feedback", "verifier-feedback-long", "verifier-full-artifact-snapshot"].includes(mode)
      && branch === "A" && revision === "A1") decision = "REJECT";
    if (mode === "verifier-full-artifact-snapshot" && branch === "A" && revision === "A2"
      && (!prompt.includes("CURRENT ARTIFACT SNAPSHOT") || !prompt.includes("def has_close_elements")
        || !prompt.includes("return any(abs(numbers[i]-numbers[j]) < threshold"))) decision = "REJECT";
    if (mode.includes("verifier-crash")) throw new Error("controlled verifier failure");
    if (mode === "review-malformed-exhausted" || (mode === "review-malformed-recovered" && !prompt.includes("Your prior response had invalid format"))) {
      text = "This is not a verifier decision.";
    } else if (mode === "verifier-contradictory-retry" && branch === "A" && !prompt.includes("Your prior response had invalid format")) {
      text = `DECISION: FAIL\nTREE: ${tree}\nBRANCH: ${branch}\nREVISION: ${revision}\nARTIFACT_SHA256: ${artifactSha}\nEVIDENCE: Initial response rejects this revision.\nDECISION: ACCEPT\nEND_REVIEW`;
    } else if (mode === "verifier-fail-then-accept-retry" && branch === "A" && !prompt.includes("Your prior response had invalid format")) {
      text = `DECISION: FAIL\nTREE: ${tree}\nBRANCH: ${branch}\nREVISION: A0\nARTIFACT_SHA256: ${artifactSha}\nEVIDENCE: Initial response rejects a stale revision.\nBLOCKER: Verifier scope is stale.\nEND_REVIEW`;
    } else if (mode === "verifier-truncated-accept") {
      text = `DECISION: ACCEPT\nTREE: ${tree}\nBRANCH: ${branch}\nREVISION: ${revision}\nARTIFACT_SHA256: ${artifactSha}\nEVIDENCE: This response is deliberately missing a completion marker and no-blocker declaration.`;
    } else if (["verifier-live-dialect", "verifier-live-dialect-stale"].includes(mode)) {
      const decisionText = decision === "ACCEPT" ? "PASS" : decision === "REJECT" ? "FAIL" : "UNKNOWN";
      const prefix = reviewBranch === "A" ? "<|channel>thought\n<channel|>" : "";
      text = `${prefix}TREE: ${tree}, BRANCH: ${reviewBranch}, REVISION: ${reviewRevision}, ARTIFACT_SHA256: ${artifactSha}\nDECISION: ${decisionText}\nEVIDENCE: The implementation matches the task and the executable result.\nThe identity and evidence refer to this revision.\nBLOCKER: None`;
    } else {
      if (mode === "artifact-tamper-after-check") fs.appendFileSync(path.join(cwd, "solution.py"), "\n# controlled post-check mutation\n");
      text = `DECISION: ${decision}\nTREE: ${tree}\nBRANCH: ${reviewBranch}\nREVISION: ${reviewRevision}\nARTIFACT_SHA256: ${artifactSha}\nEVIDENCE: Mock reviewed ${reviewBranch}/${reviewRevision} and its recorded check.\n${decision === "REJECT" ? "BLOCKER: Mock verifier found a requirement not covered by executable checks.\n" : ""}END_REVIEW`;
    }
  } else if (role === "worker") {
    const branch = prompt.match(/BRANCH ID: ([A-D])/m)?.[1] || "A";
    const revision = prompt.match(/REVISION ID: ([A-Z][0-9]+)/m)?.[1] || branch + "1";
    const expansion = Number(revision.slice(1));
    const tree = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1] || "T1";
    if (mode === "verifier-incomplete-artifact-snapshot") fs.writeFileSync(path.join(cwd, "opaque.bin"), Buffer.from([0, 255]));
    if (mode === "tamper-check-snapshot" && branch === "A") {
      fs.appendFileSync(path.join(process.env.SWARM_TEST_OUTPUT_DIR, "checks", "check.py"), "\n# controlled check-snapshot mutation\n");
    }
    if (branch === "D") {
      fs.writeFileSync(path.join(cwd, "solution.py"), "def has_close_elements(numbers, threshold):\n    return any(abs(numbers[i]-numbers[j]) < threshold for i in range(len(numbers)) for j in range(i+1,len(numbers)))\n");
      fs.writeFileSync(path.join(cwd, "answer.txt"), "D intentionally exits with a worker error after writing a candidate.");
      throw new Error("controlled worker failure");
    }
    let comparison = "<";
    let body = "return any(abs(numbers[i]-numbers[j]) < threshold for i in range(len(numbers)) for j in range(i+1,len(numbers)))";
    if (branch === "B" && expansion === 1) comparison = "<=";
    if (branch === "C" || (mode === "replan" && tree === "T1")) body = "return False";
    if (mode === "checkfail-verifier-crash") body = "return False";
    if (mode === "partial-setup-failure-replan" && tree === "T1") body = "return False";
    if (mode === "solve-fourth" && branch === "A" && expansion < 4) body = "return False";
    if (mode === "comparison-b-wins" && branch === "B" && expansion === 2) {
      body = "ordered = sorted(numbers)\n    return any(ordered[index] - ordered[index - 1] < threshold for index in range(1, len(ordered)))";
    }
    if (!(mode === "verifier-full-artifact-snapshot" && branch === "A" && expansion === 2)) {
      fs.writeFileSync(path.join(cwd, "solution.py"), `def has_close_elements(numbers, threshold):\n    ${body.replaceAll("<", comparison)}\n# revision ${revision}\n`);
    }
    fs.writeFileSync(path.join(cwd, "answer.txt"), `Mock implementation for ${revision}.`);
    text = process.env.SWARM_TEST_WORKER_SUMMARY || `Implemented ${revision}; prior branch files were available.`;
  } else {
    if (mode === "planner-crash") throw new Error("controlled planner failure");
    const forceRepairTree = process.env.SWARM_TEST_PLANNER_REPAIR_TREE;
    const currentPlannerTree = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1]
      || prompt.match(/"treeId":"(T[0-9]+)"/)?.[1] || "T1";
    if (mode === "planner-legacy-four") {
      text = JSON.stringify({ summary: "Legacy distinct-approach plan must be rejected.",
        assignments: ["A", "B", "C", "D"].map((branch, index) => ({ branch: index + 1,
          strategy: `mock-${branch}`, instruction: `Implement branch ${branch}`,
          focus: ["strict comparison", "duplicates"] })) });
    } else if (forceRepairTree && currentPlannerTree === forceRepairTree && !prompt.includes("Repair the planner response format")) {
      text = "{ deliberately malformed initial response for frozen memory-context testing";
    } else if (mode.startsWith("planner-repair-")) {
      const invalid = fs.readFileSync(new URL("../fixtures/planner-invalid-focus-response.txt", import.meta.url), "utf8");
      if (!prompt.includes("Repair the planner response format") || mode === "planner-repair-exhausted") {
        text = invalid;
      } else {
        // Model the declared response contract, rather than returning a valid plan regardless of the prompt.
        const header = prompt.split("\nTASK:\n")[0];
        const schemaText = header.match(/\{"summary"[\s\S]*\}/)?.[0];
        let schema;
        try { schema = JSON.parse(schemaText); } catch { schema = null; }
        const arrayFocus = schema?.assignment
          && typeof schema.assignment.strategy === "string" && schema.assignment.strategy.trim()
          && typeof schema.assignment.instruction === "string" && schema.assignment.instruction.trim()
          && Array.isArray(schema.assignment.focus)
          && schema.assignment.focus.every(item => typeof item === "string" && item.trim());
        const assignment = {
          strategy: "mock-A", instruction: "Implement the original task.",
          focus: arrayFocus ? ["strict comparison", "duplicates"] : "strict comparison",
        };
        if (mode === "planner-repair-scalar-focus") assignment.focus = "strict comparison";
        if (mode === "planner-repair-missing-instruction") {
          delete assignment.instruction;
          assignment.focus = ["strict comparison"];
        }
        text = JSON.stringify({ summary: "Mock plan following the declared repair schema.", assignment });
      }
    } else if (mode === "planner-malformed" && !prompt.includes("Repair the planner response format")) {
      text = "{ this is not valid JSON";
    } else {
      const assignment = {
        strategy: "mock-A", instruction: "Implement the original task.",
        focus: ["strict comparison", "duplicates",
          ...(mode === "replan" && currentPlannerTree === "T2" ? ["input preservation"] : [])],
      };
      const plannerTree = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1] || "T1";
      if (mode === "partial-setup-failure" || (mode === "partial-setup-failure-replan" && plannerTree === "T1")) {
        const blocker = path.join(process.env.SWARM_TEST_OUTPUT_DIR, "trees", "T1", "branches", "D", "revisions", "D1");
        fs.mkdirSync(path.dirname(blocker), { recursive: true });
        fs.writeFileSync(blocker, "controlled revision directory setup failure");
      }
      text = JSON.stringify({ summary: "Mock plan for coordinator acceptance tests.", assignment });
    }
  }
  return text;
}

export async function createAgentSession(options) {
  const listeners = new Set();
  let lastAssistantText;
  let aborted = false;
  const model = options.model || options.modelRuntime.getAllModels()[0];
  const activeTools = options.tools || [];
  const session = {
    model,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    emit(event) { for (const listener of listeners) listener(event); },
    async prompt(prompt) {
      const role = roleFor(prompt);
      const callsPath = path.join(process.env.SWARM_TEST_OUTPUT_DIR, "sdk-calls.jsonl");
      fs.appendFileSync(callsPath, JSON.stringify({ role, provider: model.provider, model: model.id,
        tools: activeTools, noTools: options.noTools || null, cwd: options.cwd, inMemory: options.sessionManager !== undefined,
        extensionsDisabled: options.resourceLoader.options.noExtensions === true,
        ...((process.env.SWARM_TEST_MEMORY_RECALL === "1" || process.env.SWARM_TEST_MEMORY_FORGET === "1"
          || process.env.SWARM_TEST_MEMORY_REMEMBER === "1") ? {
          customTools: (options.customTools || []).filter(tool => tool.name.startsWith("memory_")).map(tool => tool.name),
          fileTools: (options.customTools || []).filter(tool => ["read", "write", "edit", "grep", "find", "ls"].includes(tool.name)).map(tool => tool.name),
        } : {}),
        ...(mode.startsWith("planner-repair-") || process.env.SWARM_TEST_RECORD_PROMPTS === "1" ? { prompt } : {}) }) + "\n");
      this.emit({ type: "agent_start" });
      this.emit({ type: "turn_start" });
      if (process.env.SWARM_TEST_MEMORY_RECALL === "1" && role === "worker") {
        const treeId = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1];
        const branchId = prompt.match(/BRANCH ID: ([A-D])/m)?.[1];
        const revisionId = prompt.match(/REVISION ID: ([A-Z][0-9]+)/m)?.[1];
        if (Number(revisionId?.slice(1)) > 1) {
          const tool = (options.customTools || []).find(candidate => candidate.name === "memory_recall");
          let result, error;
          if (!tool || !activeTools.includes(tool.name)) error = "Native memory_recall tool is unavailable";
          else {
            const toolCallId = "recall-" + treeId + "-" + revisionId;
            this.emit({ type: "tool_execution_start", toolName: tool.name, toolCallId, args: { query: "Implemented" } });
            result = await tool.execute(toolCallId, { query: "Implemented" }, new AbortController().signal);
            this.emit({ type: "tool_execution_end", toolName: tool.name, toolCallId, result, isError: false });
          }
          fs.appendFileSync(path.join(process.env.SWARM_TEST_OUTPUT_DIR, "memory-recall-results.jsonl"), JSON.stringify({
            role, treeId, branchId, revisionId, toolName: "memory_recall",
            text: result?.content?.filter(item => item.type === "text").map(item => item.text).join("\n") ?? null,
            details: result?.details ?? null, error: error ?? null,
          }) + "\n");
        }
      }
      if (process.env.SWARM_TEST_MEMORY_FORGET === "1" && role === "worker") {
        const treeId = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1];
        const branchId = prompt.match(/BRANCH ID: ([A-D])/m)?.[1];
        const revisionId = prompt.match(/REVISION ID: ([A-Z][0-9]+)/m)?.[1];
        if (branchId === "A" && revisionId === "A2") {
          const invoke = async (name, args, phase) => {
            const tool = (options.customTools || []).find(candidate => candidate.name === name);
            if (!tool || !activeTools.includes(name)) throw new Error("Native " + name + " tool is unavailable");
            const toolCallId = phase + "-" + treeId + "-" + revisionId;
            this.emit({ type: "tool_execution_start", toolName: name, toolCallId, args });
            const result = await tool.execute(toolCallId, args, new AbortController().signal);
            this.emit({ type: "tool_execution_end", toolName: name, toolCallId, result, isError: false });
            const text = result.content.filter(item => item.type === "text").map(item => item.text).join("\n");
            fs.appendFileSync(path.join(process.env.SWARM_TEST_OUTPUT_DIR, "memory-forget-results.jsonl"), JSON.stringify({
              treeId, branchId, revisionId, phase, toolName: name, toolCallId, args, text, details: result.details,
            }) + "\n");
            return { result, text };
          };
          const before = await invoke("memory_recall", { query: "Implemented" }, "before");
          const source = before.text.split(/\r?\n/).filter(line => line.startsWith("{")).map(JSON.parse)
            .find(record => record.type === "info");
          if (!source) throw new Error("The native recall did not return the own previous summary required by this fixture");
          await invoke("memory_forget", { memoryId: source.memory_id, reason: "Earlier summary is obsolete." }, "forget");
          await invoke("memory_recall", { query: "Implemented" }, "after");
        }
      }
      if (process.env.SWARM_TEST_MEMORY_REMEMBER === "1" && role === "worker") {
        const treeId = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1];
        const branchId = prompt.match(/BRANCH ID: ([A-D])/m)?.[1];
        const revisionId = prompt.match(/REVISION ID: ([A-Z][0-9]+)/m)?.[1];
        if (branchId === "A" && revisionId === "A2") {
          const invoke = async (name, args, phase) => {
            const tool = (options.customTools || []).find(candidate => candidate.name === name);
            if (!tool || !activeTools.includes(name)) throw new Error("Native " + name + " tool is unavailable");
            const toolCallId = phase + "-" + treeId + "-" + revisionId;
            this.emit({ type: "tool_execution_start", toolName: name, toolCallId, args });
            const result = await tool.execute(toolCallId, args, new AbortController().signal);
            this.emit({ type: "tool_execution_end", toolName: name, toolCallId, result, isError: false });
            const text = result.content.filter(item => item.type === "text").map(item => item.text).join("\n");
            fs.appendFileSync(path.join(process.env.SWARM_TEST_OUTPUT_DIR, "memory-remember-results.jsonl"), JSON.stringify({
              treeId, branchId, revisionId, phase, toolName: name, toolCallId, args, text, details: result.details,
            }) + "\n");
            return result;
          };
          const remembered = await invoke("memory_remember",
            { content: "Clirememberprobe: strict threshold excludes equality." }, "remember");
          await invoke("memory_recall", { query: "Clirememberprobe" }, "immediate");
          await invoke("memory_forget", { memoryId: remembered.details.memoryId, reason: "Draft reference is obsolete." }, "forget");
          await invoke("memory_recall", { query: "Clirememberprobe" }, "retired");
          await invoke("memory_remember", { content: "Cliretainedprobe: retained reference is unverified." }, "retained");
        }
      }
      const text = buildReply(prompt, options.cwd);
      lastAssistantText = text;
      if (mode.startsWith("comparison-")) {
        this.emit({ type: "agent_end", messages: [{ role: "assistant", provider: "mock", model: "mock",
          api: "mock-events", usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, reasoning: 0, totalTokens: 15 } }], willRetry: false });
      } else if (mode === "usage-incomplete") {
        const usage = { input: 10, output: 4, cacheRead: 2, cacheWrite: 1, totalTokens: 17, cost: { total: 0 } };
        if (role !== "verifier") usage.reasoning = 3;
        this.emit({ type: "agent_end", messages: [{ role: "assistant", provider: "mock", model: "mock",
          api: "mock-events", usage }], willRetry: false });
      } else this.emit({ type: "agent_end", messages: [], willRetry: false });
      this.emit({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text }] } });
    },
    getLastAssistantText() { return lastAssistantText; },
    getSessionStats() { return { tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 }; },
    async abort() { aborted = true; },
    dispose() { if (aborted) return; listeners.clear(); },
  };
  return { session };
}

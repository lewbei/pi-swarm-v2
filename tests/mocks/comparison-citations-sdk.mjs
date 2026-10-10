// Test-only public SDK seam. Workers and exact reviewers retain the established
// four-candidate controls; only the comparator's scripted protocol varies.
export { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } from "./file-tool-factories.mjs";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createAgentSession as createBaseSession } from "./champion-undecided-sdk.mjs";
export * from "./champion-undecided-sdk.mjs";

const archive = JSON.parse(fs.readFileSync(new URL("../fixtures/comparison-citations-responses.json", import.meta.url), "utf8"));
const sha256 = value => createHash("sha256").update(value).digest("hex");
for (const response of archive.responses) {
  if (sha256(response.raw) !== response.sha256) throw new Error("Archived citation response changed");
}
const emptySuffix = "\n\nThe previous call returned no assistant text. Inspect the existing files, complete the original request, and return a nonempty final response in the requested format.";
let calls = 0;

function sourceRefs(candidate) {
  return candidate.snapshot.split("\n").flatMap((text, index) => text.trim() && !/^--- FILE:/.test(text)
    ? [{ sourceRef: candidate.candidateId + ":L" + (index + 1), text }] : []);
}

export async function createAgentSession(options) {
  const result = await createBaseSession(options), session = result.session;
  const basePrompt = session.prompt.bind(session), baseText = session.getLastAssistantText.bind(session);
  let controlled = false, lastText;
  session.getLastAssistantText = () => controlled ? lastText : baseText();
  session.prompt = async prompt => {
    controlled = prompt.includes("read-only comparative selector");
    if (!controlled) return basePrompt(prompt);
    calls++;
    fs.appendFileSync(path.join(process.env.SWARM_TEST_OUTPUT_DIR, "sdk-calls.jsonl"), JSON.stringify({
      role: "comparator", prompt, provider: session.model.provider, model: session.model.id,
      tools: options.tools || [], noTools: options.noTools || null, cwd: options.cwd,
      syntheticControl: true }) + "\n");
    session.emit({ type: "agent_start" }); session.emit({ type: "turn_start" });
    const sourcePrompt = prompt.endsWith(emptySuffix) ? prompt.slice(0, -emptySuffix.length) : prompt;
    const input = JSON.parse(sourcePrompt.split("COMPARISON INPUT:\n").at(-1));
    const inputSha256 = prompt.match(/^INPUT_SHA256: ([a-f0-9]{64})$/m)?.[1];
    if (!inputSha256 || input.candidates.length !== 4) throw new Error("Citation fixture requires the complete bound pool");
    const response = { inputSha256, outcome: "TIE", topCandidateIds: input.candidates.map(item => item.candidateId),
      reason: "Controlled four-way protocol tie; this scripted fixture does not establish comparative model quality.",
      assessments: input.candidates.map(candidate => ({ candidateId: candidate.candidateId,
        analysis: "The referenced source declaration is present. This deterministic fixture makes no semantic superiority or execution claim.",
        evidence: [{ sourceRef: sourceRefs(candidate).find(line => line.text.startsWith("def ")).sourceRef }] })) };
    const mode = process.env.PI_SWARM_CITATIONS_CASE || "valid-tie";
    const first = input.candidates[0], second = input.candidates[1];
    if (mode === "b-wins") {
      const winner = input.candidates.find(candidate => candidate.snapshot.includes("sorted(numbers)"));
      if (!winner) throw new Error("Sorted-copy superiority fixture requires its actual source");
      response.outcome = "WINNER"; response.topCandidateIds = [winner.candidateId];
      response.reason = "Source reasoning only: this fixture prefers the sorted copy with adjacent comparisons, O(n log n), over quadratic pair enumeration; it is not a benchmark.";
      const assessment = response.assessments.find(item => item.candidateId === winner.candidateId);
      assessment.analysis = "Source reasoning: sorted(numbers) preserves the input and compares adjacent values with the strict threshold.";
      assessment.evidence.push({ sourceRef: sourceRefs(winner).find(line => line.text.includes("sorted(numbers)")).sourceRef });
    }
    if (["unknown", "unknown-empty-recovered"].includes(mode)) {
      response.outcome = "UNKNOWN"; response.topCandidateIds = [];
    }
    if (mode === "foreign-ref") response.assessments[0].evidence[0].sourceRef = response.assessments[1].evidence[0].sourceRef;
    if (mode === "missing-ref") response.assessments[0].evidence[0] = {};
    if (mode === "header-ref") response.assessments[0].evidence[0].sourceRef = first.candidateId + ":L"
      + (first.snapshot.split("\n").findIndex(line => /^--- FILE:/.test(line)) + 1);
    if (mode === "blank-ref") response.assessments[0].evidence[0].sourceRef = first.candidateId + ":L"
      + (first.snapshot.split("\n").findIndex(line => !line.trim()) + 1);
    if (mode === "out-of-range") response.assessments[0].evidence[0].sourceRef = first.candidateId + ":L999999";
    if (mode === "foreign-candidate") response.assessments[0].candidateId = "foreign-candidate";
    if (mode === "missing-assessment") response.assessments.pop();
    if (mode === "stale") response.inputSha256 = "0".repeat(64);
    if (mode === "legacy-quote") response.assessments[0].evidence[0] = { quote: "def has_close_elements(numbers, threshold):" };
    if (mode === "bad-ref-recovered" && calls === 1) response.assessments[1].evidence[0].sourceRef = second.candidateId + ":L999999";
    if (mode === "bad-ref-recovered" && calls > 1 && !prompt.includes("Comparison source reference for " + second.candidateId
      + " is absent from the target source: " + second.candidateId + ":L999999")) {
      throw new Error("Source-reference recovery requires the exact controller diagnosis");
    }
    if (["archived-first-recovered", "archived-second-recovered", "archived-invalid"].includes(mode)) {
      const archiveIndex = mode === "archived-second-recovered" ? 1 : Math.min(calls - 1, 1);
      const raw = archive.responses[archiveIndex].raw;
      if (raw.split(archive.provenance.originalInputSha256).length !== 2) throw new Error("Archive digest substitution is not unique");
      if (calls === 1 || mode === "archived-invalid") lastText = raw.replace(archive.provenance.originalInputSha256, inputSha256);
      else {
        if (!prompt.includes("Comparison citation for candidate-1 must use a sourceRef from that candidate")) {
          lastText = archive.responses[1].raw.replace(archive.provenance.originalInputSha256, inputSha256);
        } else lastText = JSON.stringify(response);
      }
    } else if (mode === "malformed" || mode === "format-native-empty-recovered" && calls === 1) lastText = "{";
    else if (["native-empty-recovered", "unknown-empty-recovered"].includes(mode) && calls === 1
      || mode === "format-native-empty-recovered" && calls === 2) lastText = "";
    else lastText = JSON.stringify(response);
    if (mode === "artifact-tamper") fs.appendFileSync(path.join(process.env.SWARM_TEST_OUTPUT_DIR,
      "trees", "T1", "branches", "C", "revisions", "C1", "workspace", "solution.py"), "\n# changed after source catalog\n");
    if (mode === "checks-tamper") fs.appendFileSync(path.join(process.env.SWARM_TEST_OUTPUT_DIR, "checks", "check.py"),
      "\n# changed after source catalog\n");
    session.emit({ type: "agent_end", messages: [{ role: "assistant", provider: "mock", model: "mock",
      api: "mock-events", usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, reasoning: 0, totalTokens: 15 } }], willRetry: false });
    session.emit({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: lastText }] } });
  };
  return result;
}

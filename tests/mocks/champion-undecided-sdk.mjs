// Deterministic controller fixture. Existing planner/A/B behavior is reused;
// C/D and comparison are explicit controls, not new hosted model calls.
export { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } from "./file-tool-factories.mjs";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { createAgentSession as createBaseSession } from "./pi-sdk.mjs";
export * from "./pi-sdk.mjs";

const fixture = JSON.parse(fs.readFileSync(new URL("../fixtures/champion-undecided-responses.json", import.meta.url), "utf8"));
const digest = value => createHash("sha256").update(value).digest("hex");
for (const response of fixture.responses) {
  if (digest(response.raw) !== response.sha256) throw new Error("Archived comparison response changed");
}
let comparisonCount = 0;
let saveFailureArmed = false;
const emptyReplySuffix = "\n\nThe previous call returned no assistant text. Inspect the existing files, complete the original request, and return a nonempty final response in the requested format.";

function armFinalSaveFailure() {
  if (saveFailureArmed || process.env.PI_SWARM_UNDECIDED_CASE !== "final-save-failure") return;
  saveFailureArmed = true;
  const original = fs.promises.writeFile;
  let triggered = false;
  fs.promises.writeFile = async (file, data, ...options) => {
    const output = process.env.SWARM_TEST_OUTPUT_DIR;
    if (!triggered && file === path.join(output, "run.json.tmp")) {
      const report = JSON.parse(Buffer.isBuffer(data) ? data.toString("utf8") : data);
      if (report.status === "VERIFIED_CANDIDATES" && report.verifiedCandidates?.length === 4) {
        const exportsPresent = report.verifiedCandidates.every(candidate => fs.existsSync(path.join(candidate.workspace, "solution.py")));
        if (!exportsPresent) throw new Error("Final-save fixture requires all actual exports before its injection");
        triggered = true;
        await original(path.join(path.dirname(output), "final-save-intervention.json"), JSON.stringify({
          injection: "final report write after all four verified candidate copies", status: report.status,
          exportsPresent, revisionUids: report.verifiedCandidates.map(candidate => candidate.revisionUid),
          failedPath: file }, null, 2) + "\n");
        throw new Error("Controlled final report save failure after all four verified candidate copies");
      }
    }
    return original(file, data, ...options);
  };
  syncBuiltinESMExports();
}

function roleFor(prompt) {
  return prompt.includes("read-only comparative selector") ? "comparator"
    : prompt.includes("independent read-only verifier") ? "verifier"
      : prompt.includes("independent coding worker") ? "worker" : "planner";
}

export async function createAgentSession(options) {
  armFinalSaveFailure();
  const result = await createBaseSession(options);
  const session = result.session;
  const basePrompt = session.prompt.bind(session);
  const baseText = session.getLastAssistantText.bind(session);
  let controlled = false, lastText;
  session.getLastAssistantText = () => controlled ? lastText : baseText();
  session.prompt = async prompt => {
    const role = roleFor(prompt);
    const branch = prompt.match(/^BRANCH ID: ([A-D])$/m)?.[1];
    const revision = prompt.match(/^REVISION ID: ([A-D][0-9]+)$/m)?.[1];
    controlled = role === "comparator" || (["C", "D"].includes(branch) && ["worker", "verifier"].includes(role));
    if (!controlled) return basePrompt(prompt);
    const output = process.env.SWARM_TEST_OUTPUT_DIR;
    fs.appendFileSync(path.join(output, "sdk-calls.jsonl"), JSON.stringify({ role, prompt,
      provider: session.model.provider, model: session.model.id, tools: options.tools || [],
      noTools: options.noTools || null, cwd: options.cwd, inMemory: options.sessionManager !== undefined,
      extensionsDisabled: options.resourceLoader.options.noExtensions === true, syntheticControl: true }) + "\n");
    session.emit({ type: "agent_start" }); session.emit({ type: "turn_start" });
    if (role === "worker") {
      fs.writeFileSync(path.join(options.cwd, "solution.py"), "def has_close_elements(numbers, threshold):\n"
        + "    return any(abs(numbers[i]-numbers[j]) < threshold for i in range(len(numbers)) for j in range(i+1,len(numbers)))\n"
        + "# controlled revision " + revision + "\n");
      fs.writeFileSync(path.join(options.cwd, "answer.txt"), "Controlled complete strict pair comparison for " + revision + ".");
      lastText = "Scripted complete candidate; controller checks and independent review determine acceptance.";
    } else if (role === "verifier") {
      const tree = prompt.match(/^TREE ID: (T[0-9]+)$/m)?.[1];
      const artifact = prompt.match(/"artifactSha256":"([a-f0-9]{64})"/)?.[1];
      const checks = prompt.match(/"status":"(PASS|FAIL|UNKNOWN)"/)?.[1];
      if (!tree || !artifact || !branch || !revision) throw new Error("Controlled review requires exact current identity");
      const decision = checks === "PASS" ? "ACCEPT" : checks === "FAIL" ? "REJECT" : "UNKNOWN";
      lastText = `DECISION: ${decision}\nTREE: ${tree}\nBRANCH: ${branch}\nREVISION: ${revision}\nARTIFACT_SHA256: ${artifact}\n`
        + "EVIDENCE: Scripted review of the exact current source and recorded executable check.\n"
        + (decision === "ACCEPT" ? "BLOCKER: None\n" : "BLOCKER: Executable evidence does not establish acceptance.\n") + "END_REVIEW";
    } else {
      comparisonCount++;
      const currentDigest = prompt.match(/^INPUT_SHA256: ([a-f0-9]{64})$/m)?.[1];
      if (!currentDigest) throw new Error("Archived comparison replay requires current input digest");
      const mode = process.env.PI_SWARM_UNDECIDED_CASE || "archived-invalid";
      if (mode === "provider-failure") throw new Error("Controlled comparison provider failure");
      if (mode === "unknown-empty-recovered" && comparisonCount === 1) lastText = "";
      else if (mode === "malformed") lastText = "{";
      else if (["unknown", "unknown-empty-recovered", "stale", "foreign", "unsupported-ranking"].includes(mode)) {
        const sourcePrompt = prompt.endsWith(emptyReplySuffix) ? prompt.slice(0, -emptyReplySuffix.length) : prompt;
        const input = JSON.parse(sourcePrompt.split("COMPARISON INPUT:\n").at(-1));
        const unknown = ["unknown", "unknown-empty-recovered"].includes(mode);
        const response = { inputSha256: currentDigest, outcome: unknown ? "UNKNOWN" : "WINNER",
          topCandidateIds: unknown ? [] : [input.candidates[0].candidateId],
          reason: "Controlled protocol fixture; no actual model quality claim is made.", assessments: input.candidates.map(candidate => ({
            candidateId: candidate.candidateId, analysis: "The quoted declaration is source text; no ranking is established.",
            evidence: [input.schemaVersion === 2 ? { sourceRef: candidate.candidateId + ":L"
              + (candidate.snapshot.split("\n").findIndex(line => line === "def has_close_elements(numbers, threshold):") + 1) }
              : { quote: "def has_close_elements(numbers, threshold):" }] })) };
        if (mode === "stale") response.inputSha256 = "0".repeat(64);
        if (mode === "foreign") response.assessments[0].candidateId = "foreign-candidate";
        if (mode === "unsupported-ranking") response.assessments[0].evidence[0] = input.schemaVersion === 2
          ? { sourceRef: "candidate-1:L999999" } : { quote: "THIS QUOTATION IS NOT IN THE SOURCE" };
        lastText = JSON.stringify(response);
      } else {
        const response = fixture.responses[Math.min(comparisonCount - 1, fixture.responses.length - 1)].raw;
        if (response.split(fixture.provenance.originalInputSha256).length !== 2) throw new Error("Archive digest substitution is not unique");
        lastText = response.replace(fixture.provenance.originalInputSha256, currentDigest);
      }
      if (mode === "artifact-tamper") fs.appendFileSync(path.join(output, "trees", "T1", "branches", "C", "revisions", "C1",
        "workspace", "solution.py"), "\n# controlled mutation after comparison input\n");
      if (mode === "checks-tamper") fs.appendFileSync(path.join(output, "checks", "check.py"), "\n# controlled mutation after comparison input\n");
      if (mode === "world-collision" && comparisonCount === 1) fs.writeFileSync(path.join(output, "trees", "T1", "world.json"),
        "existing unrelated world bytes\n", { flag: "wx" });
      if (mode === "export-copy-failure" && comparisonCount === 1) {
        const folder = path.join(output, "verified", "T1");
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, "B2"), "controlled incompatible export destination\n", { flag: "wx" });
      }
    }
    session.emit({ type: "agent_end", messages: [{ role: "assistant", provider: "mock", model: "mock",
      api: "mock-events", usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, reasoning: 0, totalTokens: 15 } }], willRetry: false });
    session.emit({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: lastText }] } });
  };
  return result;
}

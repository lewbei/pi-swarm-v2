#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const prompt = fs.readFileSync(0, "utf8") || process.argv.at(-1);
const mode = process.env.SWARM_TEST_MODE || "mixed";
if (process.env.SWARM_TEST_OUTPUT_DIR) {
  fs.writeFileSync(path.join(process.env.SWARM_TEST_OUTPUT_DIR, "unexpected-cli-invocation"), "Pi CLI was launched");
}
let text;

if (prompt.includes("independent read-only verifier")) {
  const branch = prompt.match(/BRANCH ID: ([A-D])/m)?.[1] || "A";
  const revision = prompt.match(/REVISION ID: ([A-Z][0-9]+)/m)?.[1] || branch + "1";
  const artifactSha = prompt.match(/\"artifactSha256\":\"([a-f0-9]{64})\"/)?.[1] || prompt.match(/ARTIFACT_SHA256: ([a-f0-9]{64})/)?.[1] || "0".repeat(64);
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
  if (mode.includes("verifier-crash")) process.exit(7);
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
    if (mode === "artifact-tamper-after-check") fs.appendFileSync("solution.py", "\n# controlled post-check mutation\n");
    text = `DECISION: ${decision}\nTREE: ${tree}\nBRANCH: ${reviewBranch}\nREVISION: ${reviewRevision}\nARTIFACT_SHA256: ${artifactSha}\nEVIDENCE: Mock reviewed ${reviewBranch}/${reviewRevision} and its recorded check.\n${decision === "REJECT" ? "BLOCKER: Mock verifier found a requirement not covered by executable checks.\n" : ""}END_REVIEW`;
  }
} else if (prompt.includes("independent coding worker")) {
  const branch = prompt.match(/BRANCH ID: ([A-D])/m)?.[1] || "A";
  const revision = prompt.match(/REVISION ID: ([A-Z][0-9]+)/m)?.[1] || branch + "1";
  const expansion = Number(revision.slice(1));
  const tree = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1] || "T1";
  if (mode === "verifier-incomplete-artifact-snapshot") {
    fs.writeFileSync("opaque.bin", Buffer.from([0, 255]));
  }
  if (mode === "tamper-check-snapshot" && branch === "A") {
    fs.appendFileSync(path.join(process.env.SWARM_TEST_OUTPUT_DIR, "checks", "check.py"), "\n# controlled check-snapshot mutation\n");
  }
  if (branch === "D") {
    fs.writeFileSync("solution.py", "def has_close_elements(numbers, threshold):\n    return any(abs(numbers[i]-numbers[j]) < threshold for i in range(len(numbers)) for j in range(i+1,len(numbers)))\n");
    fs.writeFileSync("answer.txt", "D intentionally exits with a worker error after writing a candidate.");
    process.stderr.write("controlled worker failure");
    process.exit(7);
  }
  let comparison = "<";
  let body = "return any(abs(numbers[i]-numbers[j]) < threshold for i in range(len(numbers)) for j in range(i+1,len(numbers)))";
  if (branch === "B" && expansion === 1) comparison = "<=";
  if (branch === "C" || (mode === "replan" && tree === "T1")) body = "return False";
  if (mode === "checkfail-verifier-crash") body = "return False";
  if (mode === "partial-setup-failure-replan" && tree === "T1") body = "return False";
  if (mode === "solve-fourth" && branch === "A" && expansion < 4) body = "return False";
  if (!(mode === "verifier-full-artifact-snapshot" && branch === "A" && expansion === 2)) {
    fs.writeFileSync("solution.py", `def has_close_elements(numbers, threshold):\n    ${body.replaceAll("<", comparison)}\n# revision ${revision}\n`);
  }
  fs.writeFileSync("answer.txt", `Mock implementation for ${revision}.`);
  text = `Implemented ${revision}; prior branch files were available.`;
} else {
  if (mode === "planner-crash") process.exit(7);
  if (mode === "planner-malformed" && !prompt.includes("Repair the planner response format")) {
    text = "{ this is not valid JSON";
    console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text }] } }));
    process.exit(0);
  }
  const assignment = {
    strategy: "mock-A", instruction: "Implement the original task.",
    focus: ["strict comparison", "duplicates"],
  };
  const plannerTree = prompt.match(/TREE ID: (T[0-9]+)/m)?.[1] || "T1";
  if (mode === "partial-setup-failure" || (mode === "partial-setup-failure-replan" && plannerTree === "T1")) {
    const blocker = path.join(process.env.SWARM_TEST_OUTPUT_DIR, "trees", "T1", "branches", "D", "revisions", "D1");
    fs.mkdirSync(path.dirname(blocker), { recursive: true });
    fs.writeFileSync(blocker, "controlled revision directory setup failure");
  }
  text = JSON.stringify({ summary: "Mock plan for coordinator acceptance tests.", assignment });
}
if (mode === "usage-incomplete") {
  const usage = { input: 10, output: 4, cacheRead: 2, cacheWrite: 1, totalTokens: 17, cost: { total: 0 } };
  if (!prompt.includes("independent read-only verifier")) usage.reasoning = 3;
  console.log(JSON.stringify({ type: "agent_end", messages: [{ role: "assistant", provider: "mock", model: "mock",
    api: "mock-events", usage }] }));
}
console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text }] } }));

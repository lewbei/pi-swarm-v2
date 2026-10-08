// Strict test-only protocol response. This preserves existing controller fixture
// outcomes; it does not model or demonstrate comparative algorithm quality.
const emptyReplySuffix = "\n\nThe previous call returned no assistant text. Inspect the existing files, complete the original request, and return a nonempty final response in the requested format.";

export function comparisonReply(prompt) {
  if (!prompt.includes("read-only comparative selector")) throw new Error("Comparison fixture requires the selector role");
  const sourcePrompt = prompt.endsWith(emptyReplySuffix) ? prompt.slice(0, -emptyReplySuffix.length) : prompt;
  const input = JSON.parse(sourcePrompt.split("COMPARISON INPUT:\n").at(-1));
  const inputSha256 = prompt.match(/^INPUT_SHA256: ([a-f0-9]{64})$/m)?.[1];
  if (!inputSha256 || !Array.isArray(input.candidates) || input.candidates.length < 2) {
    throw new Error("Comparison fixture requires the bound multiple-candidate input");
  }
  // Revision markers are artifact text, not hidden controller metadata. Their
  // sole purpose here is retaining the unrelated fixture's expected outcome.
  const marked = branch => input.candidates.find(candidate => new RegExp(
    "(?:# Changed wording for |# Current revision: |Deterministic policy fixture )" + branch + "[0-9]+").test(candidate.snapshot));
  const selected = ["A", "B", "C", "D"].map(marked).find(Boolean) || input.candidates[0];
  const assessments = input.candidates.map(candidate => {
    if (typeof candidate.snapshot !== "string") throw new Error("Comparison fixture requires the actual artifact text");
    const lines = candidate.snapshot.split(/\r?\n/);
    const quote = lines.find(line => /^def [A-Za-z_]/.test(line)) || lines.find(line => line.trim());
    if (!quote) throw new Error("Comparison fixture cannot quote empty source");
    return { candidateId: candidate.candidateId,
      analysis: "Deterministic controller fixture: the quoted declaration is present; no comparative quality or execution claim is made.",
      evidence: [input.schemaVersion === 2
        ? { sourceRef: candidate.candidateId + ":L" + (lines.indexOf(quote) + 1) } : { quote }] };
  });
  return JSON.stringify({ inputSha256, outcome: "WINNER", topCandidateIds: [selected.candidateId],
    reason: "Controlled fixture choice for existing feature tests; this response is not evidence of comparative model quality.", assessments });
}

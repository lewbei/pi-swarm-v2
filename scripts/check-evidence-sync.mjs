import { readFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const requiredFiles = [
  "reports/phase7-prompt/POST_RUN.md",
  "reports/2026-11-26-aaci-phase2/COMPATIBILITY.md",
  "reports/2026-11-26-aaci-phase2/evidence/regression-comparison.json",
  "reports/2026-11-26-corrected-v2/original/pi_swarm.mjs",
];

export function checkEvidenceSync({ handover, coverage, prompt, compatibility, regression, correctedRuntime }) {
  const failures = [];
  if (!handover.includes("The final G3 rerun executed both matched arms")) {
    failures.push("handover does not record the final matched G3 rerun");
  }
  if (handover.includes("G3 was blocked by provider rate limiting with zero successful calls in both arms")) {
    failures.push("handover still claims the final G3 had zero successful calls");
  }
  if (coverage.includes("no matched-budget live comparison executed")) {
    failures.push("coverage map still claims no matched-budget comparison");
  }
  if (!coverage.includes("both arms reached VERIFIED_CANDIDATE")) {
    failures.push("coverage map does not record both G3 arms as verified");
  }
  if (!prompt.includes("non-inferiority rule holds") || !prompt.includes("No superiority or capability claim is made")) {
    failures.push("prompt post-run receipt is missing its scoped decision");
  }
  if (!compatibility.includes("Reviewer 1: ACCEPT") || !compatibility.includes("Reviewer 2: ACCEPT")) {
    failures.push("Phase 2 compatibility report is missing both reviewer signatures");
  }
  if (regression?.gate !== "PASS" || !Array.isArray(regression?.addedFailureNames)
    || regression.addedFailureNames.length !== 0) {
    failures.push("regression comparison is missing or not PASS");
  }
  if (!correctedRuntime) failures.push("cited corrected-v2 original runtime is missing");
  return { ok: failures.length === 0, failures };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const missing = requiredFiles.filter(file => !existsSync(path.join(repo, file))
    || statSync(path.join(repo, file)).size === 0);
  if (missing.length) {
    for (const file of missing) process.stderr.write(`missing evidence: ${file}\n`);
    process.exitCode = 1;
  } else {
    const read = file => readFileSync(path.join(repo, file), "utf8");
    const result = checkEvidenceSync({
      handover: read("reports/phase8/HANDOVER.md"),
      coverage: read("reports/2026-11-26-aaci-phase2/coverage-map.json"),
      prompt: read("reports/phase7-prompt/POST_RUN.md"),
      compatibility: read("reports/2026-11-26-aaci-phase2/COMPATIBILITY.md"),
      regression: JSON.parse(read("reports/2026-11-26-aaci-phase2/evidence/regression-comparison.json")),
      correctedRuntime: true,
    });
    for (const failure of result.failures) process.stderr.write(`${failure}\n`);
    process.stdout.write(`evidence sync: ${result.ok ? "OK" : "FAILED"}\n`);
    process.exitCode = result.ok ? 0 : 1;
  }
}

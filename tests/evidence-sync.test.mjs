import test from "node:test";
import assert from "node:assert/strict";
import { checkEvidenceSync } from "../scripts/check-evidence-sync.mjs";

const good = {
  handover: "The final G3 rerun executed both matched arms; both reached `VERIFIED_CANDIDATE`.",
  coverage: "matched-budget live comparison executed; both arms reached VERIFIED_CANDIDATE and no superiority claim was established",
  prompt: "The registered non-inferiority rule holds. No superiority or capability claim is made.",
  compatibility: "Reviewer 1: ACCEPT — independent.\nReviewer 2: ACCEPT — independent.",
  regression: { gate: "PASS", addedFailureNames: [] },
  correctedRuntime: true,
};

test("current evidence claims pass", () => {
  assert.deepEqual(checkEvidenceSync(good), { ok: true, failures: [] });
});

test("stale G3 and missing evidence claims fail", () => {
  const cases = [
    { handover: "G3 was blocked by provider rate limiting with zero successful calls in both arms.",
      coverage: good.coverage, prompt: good.prompt, compatibility: good.compatibility,
      regression: good.regression, correctedRuntime: true },
    { handover: good.handover, coverage: "no matched-budget live comparison executed",
      prompt: good.prompt, compatibility: good.compatibility,
      regression: good.regression, correctedRuntime: true },
    { handover: good.handover, coverage: good.coverage, prompt: "no receipt",
      compatibility: good.compatibility, regression: good.regression, correctedRuntime: true },
    { handover: good.handover, coverage: good.coverage, prompt: good.prompt,
      compatibility: "Reviewer 1: ACCEPT", regression: good.regression, correctedRuntime: true },
    { handover: good.handover, coverage: good.coverage, prompt: good.prompt,
      compatibility: good.compatibility, regression: { gate: "FAIL", addedFailureNames: ["x"] },
      correctedRuntime: true },
    { handover: good.handover, coverage: good.coverage, prompt: good.prompt,
      compatibility: good.compatibility, regression: good.regression, correctedRuntime: false },
  ];
  for (const fixture of cases) assert.equal(checkEvidenceSync(fixture).ok, false);
});

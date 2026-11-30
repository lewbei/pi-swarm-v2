import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;

// One command settles done. Each gate must pass on the current tree, and each
// gate's proof test must show it failing on a real past mistake. Adding a new
// lesson means adding its command and its proof here, in the same commit.
const GATES = [
  { name: "plan-rsi sync lint", args: ["scripts/plan-rsi-sync-lint.mjs"] },
  { name: "plan-rsi lint proof", args: ["--test", "tests/plan-rsi-sync-lint.test.mjs"] },
  { name: "stagnation model", args: ["verification/stagnation-model.mjs"] },
  { name: "stagnation sync", args: ["verification/stagnation-gate/check-sync.mjs"] },
  { name: "stagnation model proof", args: ["--test", "tests/stagnation-model.test.mjs"] },
  { name: "stagnation runtime behavior", args: ["--test", "tests/stagnation-runtime-behavior.test.mjs"] },
  { name: "guard ordering proof", args: ["--test", "tests/offline-guard-ordering.test.mjs"] },
  { name: "checker conformance", args: ["--test", "tests/plan-rsi-checker-conformance.test.mjs"] },
  { name: "gate key coverage", args: ["verification/stagnation-gate/check-key-fields.mjs"] },
  { name: "gate key proof", args: ["--test", "tests/gate-key-fields.test.mjs"] },
  { name: "run arm preflight", args: ["scripts/check-run-arm.mjs"] },
  { name: "run arm proof", args: ["--test", "tests/run-arm-preflight.test.mjs"] },
  { name: "matched run validity", args: ["scripts/check-matched-run.mjs",
    "tests/fixtures/matched-run/valid/arm-old.json", "tests/fixtures/matched-run/valid/arm-new.json"] },
  { name: "matched run proof", args: ["--test", "tests/matched-run-validity.test.mjs"] },
  { name: "merge readiness proof", args: ["--test", "tests/merge-readiness.test.mjs"] },
  { name: "policy opportunity proof", args: ["--test", "tests/policy-opportunity.test.mjs"] },
  { name: "offline classifier proof", args: ["--test", "tests/offline-suite-classifier.test.mjs"] },
  { name: "nim model guard proof", args: ["--test", "tests/nim-model-guard.test.mjs"] },
  { name: "test callback guard proof", args: ["--test", "tests/test-callback-guard.test.mjs"] },
  { name: "evidence sync", args: ["scripts/check-evidence-sync.mjs"] },
  { name: "evidence sync proof", args: ["--test", "tests/evidence-sync.test.mjs"] },
];

let failed = 0;
for (const gate of GATES) {
  const result = spawnSync(node, gate.args, { cwd: repo, encoding: "utf8", timeout: 120_000 });
  const ok = !result.error && result.status === 0;
  if (!ok) failed++;
  process.stdout.write(`${ok ? "PASS" : "FAIL"} ${gate.name}\n`);
  if (!ok) {
    const detail = result.error?.message || result.stderr || result.stdout || `exit ${result.status}`;
    process.stderr.write(detail.split("\n").slice(-12).join("\n") + "\n");
  }
}
process.stdout.write(`lesson gates: ${GATES.length - failed}/${GATES.length} passed\n`);
process.exitCode = failed === 0 ? 0 : 1;

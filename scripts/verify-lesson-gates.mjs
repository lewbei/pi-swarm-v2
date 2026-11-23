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
  { name: "stagnation model proof", args: ["--test", "tests/stagnation-model.test.mjs"] },
  { name: "guard ordering proof", args: ["--test", "tests/offline-guard-ordering.test.mjs"] },
  { name: "checker conformance", args: ["--test", "tests/plan-rsi-checker-conformance.test.mjs"] },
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

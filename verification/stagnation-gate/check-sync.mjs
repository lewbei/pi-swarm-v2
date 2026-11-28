// Keep the TLA+ model in step with the runtime it models.
// By default this reads the repo's pi_swarm.mjs. Pass another path to check a
// scratch variant, which is how the verify skill proves the gate can fail.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifyModelSync } from "../stagnation-model.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const target = process.argv[2] || path.resolve(here, "../..", "pi_swarm.mjs");
const source = readFileSync(target, "utf8");
const result = verifyModelSync(source);

const lines = [
  `source: ${target}`,
  `sync: ${result.ok ? "OK" : "FAILED"}`,
  `repeatedProgress matches runtime algorithm: ${result.modelMatches}`,
];
if (result.missing.length) {
  lines.push("missing transcribed expressions:");
  for (const expression of result.missing) lines.push(`  ${expression}`);
}
if (result.forbiddenPresent.length) {
  lines.push("forbidden expressions in the gate key:");
  for (const expression of result.forbiddenPresent) lines.push(`  ${expression}`);
}
process.stdout.write(lines.join("\n") + "\n");
if (!result.ok) {
  process.stderr.write("sync FAILED: reread the covered code before trusting the TLA+ model\n");
}
process.exitCode = result.ok ? 0 : 1;

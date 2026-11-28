// S2: every field in the stagnation gate key must be declared in the formal
// verification's coverage list. A field added to stagnationState that the
// models do not describe is a blind spot, not a harmless detail. The live
// reviewedArtifact field was exactly such a blind spot.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");

export function gateKeyFields(source) {
  const start = source.indexOf("export function stagnationState");
  if (start < 0) return null;
  const open = source.indexOf("{", start);
  if (open < 0) return null;
  let depth = 0;
  let end = -1;
  for (let i = open; i < source.length; i++) {
    const char = source[i];
    if (char === "{") depth++;
    else if (char === "}") {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  if (end < 0) return null;
  let body = source.slice(open, end + 1);
  body = body.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const keys = new Set();
  for (const match of body.matchAll(/\b([A-Za-z_$][\w$]*)\s*:/g)) keys.add(match[1]);
  return [...keys].sort();
}

export function checkGateKeyFields(source, expected) {
  const actual = gateKeyFields(source);
  if (!actual) return { ok: false, reason: "stagnationState was not found", actual: [] };
  const declared = [...expected].sort();
  const unexpected = actual.filter(field => !declared.includes(field));
  const missing = declared.filter(field => !actual.includes(field));
  return { ok: unexpected.length === 0 && missing.length === 0, actual, unexpected, missing };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const target = process.argv[2] || path.join(repo, "pi_swarm.mjs");
  const source = readFileSync(target, "utf8");
  const expected = JSON.parse(readFileSync(path.join(here, "gate-key-fields.json"), "utf8")).fields;
  const result = checkGateKeyFields(source, expected);
  process.stdout.write(`source: ${target}\ngate key fields: ${result.actual.join(", ")}\n`);
  if (result.unexpected.length) process.stdout.write(`undeclared fields: ${result.unexpected.join(", ")}\n`);
  if (result.missing.length) process.stdout.write(`declared but absent: ${result.missing.join(", ")}\n`);
  if (!result.ok) process.stderr.write("gate key coverage FAILED: update the formal models before trusting them\n");
  process.exitCode = result.ok ? 0 : 1;
}

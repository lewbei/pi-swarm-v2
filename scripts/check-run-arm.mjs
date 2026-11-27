// S3: a comparison arm must carry the source-controlled runtime dependencies
// before a model call. A launcher that copied only pi_swarm.mjs failed with
// ERR_MODULE_NOT_FOUND for verification/phase3-durable-store.mjs on both arms.
// Installed dependencies (node_modules) are not part of this source preflight:
// requiring them makes the gate depend on the local environment and fail on a
// clean checkout where CI installs them separately.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const required = ["pi_swarm.mjs", "package.json", "verification/phase3-durable-store.mjs"];

export function checkRunArm(directory) {
  const missing = required.filter(item => !existsSync(path.join(directory, item)));
  return { ok: missing.length === 0, missing };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const target = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const result = checkRunArm(target);
  process.stdout.write(`arm: ${target}\nmissing: ${result.missing.length ? result.missing.join(", ") : "none"}\n`);
  if (!result.ok) process.stderr.write("arm preflight FAILED: copy the runtime dependencies before launching\n");
  process.exitCode = result.ok ? 0 : 1;
}

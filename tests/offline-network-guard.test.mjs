import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const guard = path.join(root, "scripts/offline-network-guard.mjs");

test("offline guard rejects a provider-host fetch before network dispatch", () => {
  const result = spawnSync(process.execPath, ["-e",
    "fetch('https://integrate.api.nvidia.com/v1/chat/completions').then(() => process.exitCode = 3).catch(error => { process.stdout.write(String(error.code)); process.exitCode = error.code === 'OFFLINE_NETWORK_DENIED' ? 0 : 4; });"],
  { cwd: root, env: { PATH: process.env.PATH, NODE_OPTIONS: `--import=${guard}` }, encoding: "utf8", timeout: 5_000 });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "OFFLINE_NETWORK_DENIED");
});

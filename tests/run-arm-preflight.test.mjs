import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkRunArm } from "../scripts/check-run-arm.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("a complete arm passes preflight", () => {
  assert.deepEqual(checkRunArm(repo), { ok: true, missing: [] });
});

test("the past launcher state missing verification/ is rejected", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pi-swarm-arm-"));
  try {
    writeFileSync(path.join(dir, "pi_swarm.mjs"), "");
    writeFileSync(path.join(dir, "package.json"), "{}");
    mkdirSync(path.join(dir, "node_modules"));
    const result = checkRunArm(dir);
    assert.equal(result.ok, false);
    assert.deepEqual(result.missing, ["verification/phase3-durable-store.mjs"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const evidence = path.join(project, "reports/2026-10-04-rerun-repair");
const inspector = process.env.PI_SWARM_INSPECTOR_MODULE || path.join(project, "tests/diagnostics/check-merge-run.mjs");
const inspect = root => {
  const result = spawnSync(process.execPath, [inspector, root], { encoding: "utf8" });
  assert.ifError(result.error);
  return result;
};

test("the real recorded SDK 429 recovery remains passing evidence with explicit failure accounting", () => {
  const result = inspect(evidence);
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(result.stdout);
  assert.equal(summary.acceptance, "PASS");
  assert.equal(summary.recoveredProviderFailures.length, 1);
  assert.match(summary.recoveredProviderFailures[0].error, /429/);
  assert.equal(summary.providerRequestsObserved, summary.providerRequestsCaptured + 1);
});

async function mutateRecovery(change) {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-trace-recovery-"));
  try {
    await cp(evidence, root, { recursive: true });
    for (const name of await readdir(path.join(root, "trace"))) {
      const file = path.join(root, "trace", name);
      const trace = JSON.parse(await readFile(file, "utf8"));
      if (!trace.events.some(event => event.message?.errorMessage?.includes("429"))) continue;
      change(trace);
      await writeFile(file, JSON.stringify(trace));
      return inspect(root);
    }
    throw new Error("The recorded 429 trace was not found");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("an uncaptured response without its SDK error evidence fails closed", async () => {
  const result = await mutateRecovery(trace => {
    trace.events.find(event => event.message?.errorMessage?.includes("429")).message.errorMessage = "";
  });
  assert.notEqual(result.status, 0);
});

test("a provider failure without a subsequent successful response fails closed", async () => {
  const result = await mutateRecovery(trace => {
    trace.requests = trace.requests.slice(0, 1);
    trace.events = trace.events.filter(event => event.message?.stopReason === "error");
  });
  assert.notEqual(result.status, 0);
});

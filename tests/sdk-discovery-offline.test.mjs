import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { findPiSdkEntry } from "../pi_swarm.mjs";

const expectedEntry = process.env.PI_SWARM_REAL_SDK_EXPECTED_ENTRY
  || "/home/lewbei/.nvm/versions/node/v22.23.1/lib/node_modules/@earendil-works/pi-coding-agent/dist/index.js";
const expectedPackageSha256 = "248decde30021109984def7ddc8f7bf4caf21ef04910a1303ab19604206c1bd5";
const expectedEntrySha256 = "5482298b995db935f7b96f5d6056fa1c36ac6fc80456be594ef65b83c62b0d30";
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

test("pinned Pi SDK discovery and model-runtime preflight stay offline", { timeout: 30_000 }, async () => {
  assert.equal(process.version, "v22.23.1");
  const configuredEntry = process.env.PI_SWARM_REAL_SDK_MODULE;
  assert.ok(configuredEntry, "the guarded SDK test runner must supply the actual SDK entry");
  assert.equal(await realpath(configuredEntry), await realpath(expectedEntry));

  const packagePath = path.resolve(path.dirname(expectedEntry), "..", "package.json");
  const packageBytes = await readFile(packagePath);
  const entryBytes = await readFile(expectedEntry);
  const manifest = JSON.parse(packageBytes.toString("utf8"));
  assert.equal(manifest.name, "@earendil-works/pi-coding-agent");
  assert.equal(manifest.version, "1.0.4");
  assert.equal(sha256(packageBytes), expectedPackageSha256);
  assert.equal(sha256(entryBytes), expectedEntrySha256);

  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-sdk-offline-preflight-"));
  const previousOverride = process.env.PI_SWARM_SDK_MODULE;
  let fetchCalls = 0;
  const guardedFetch = globalThis.fetch;
  globalThis.fetch = (...args) => {
    fetchCalls++;
    return guardedFetch(...args);
  };
  try {
    process.env.PI_SWARM_SDK_MODULE = expectedEntry;
    assert.equal(await findPiSdkEntry(), await realpath(expectedEntry));

    const sdk = await import(pathToFileURL(expectedEntry).href);
    assert.equal(typeof sdk.ModelRuntime?.create, "function");
    const modelsPath = path.join(directory, "models.json");
    await writeFile(modelsPath, JSON.stringify({ providers: {
      "offline-sdk-preflight": {
        baseUrl: "https://offline.invalid/v1", api: "openai-completions", apiKey: "offline-only-dummy-credential",
        models: [{ id: "fixture", name: "Offline SDK preflight", reasoning: false,
          input: ["text"], contextWindow: 8192, maxTokens: 256 }],
      },
    } }));
    const modelRuntime = await sdk.ModelRuntime.create({ authPath: path.join(directory, "auth.json"),
      modelsPath, refreshOnCreate: false });
    assert.equal(modelRuntime.getModel("offline-sdk-preflight", "fixture")?.provider, "offline-sdk-preflight");

    for (const invalidEntry of [path.join(directory, "missing.js"), directory]) {
      process.env.PI_SWARM_SDK_MODULE = invalidEntry;
      await assert.rejects(findPiSdkEntry(), error => /PI_SWARM_SDK_MODULE/i.test(error.message));
    }
    assert.equal(fetchCalls, 0, "SDK discovery and model-runtime creation must not submit an HTTP request");
  } finally {
    if (previousOverride === undefined) delete process.env.PI_SWARM_SDK_MODULE;
    else process.env.PI_SWARM_SDK_MODULE = previousOverride;
    globalThis.fetch = guardedFetch;
    await rm(directory, { recursive: true, force: true });
  }
});

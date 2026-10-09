// LOCAL ONLY: actual packaged SDK parser/serializer with supplied valid JSON.
// No provider requests, model generation, native execution or live acceptance.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { expectedAuthoredTags, expectedContent } from "./diagnostics/check-worker-tags-run.mjs";

const configuredSdkEntry = process.env.PI_SWARM_REAL_SDK_MODULE;
const expectedSdkEntry = process.env.PI_SWARM_REAL_SDK_EXPECTED_ENTRY
  || "/home/lewbei/.nvm/versions/node/v22.23.1/lib/node_modules/@earendil-works/pi-coding-agent/dist/index.js";
const expectedPackageSha256 = "248decde30021109984def7ddc8f7bf4caf21ef04910a1303ab19604206c1bd5";
const expectedEntrySha256 = "5482298b995db935f7b96f5d6056fa1c36ac6fc80456be594ef65b83c62b0d30";
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const exactTag = " boundary label ";
const codepoints = value => [...value].map(character => character.codePointAt(0));

function importedBundleChunks(source) {
  const chunks = new Set();
  const pattern = /(?:from|import)\s*["']\.\/chunks\/([^"']+\.js)["']/g;
  for (const match of source.matchAll(pattern)) chunks.add(match[1]);
  return [...chunks];
}

function localChunkPath(chunksDirectory, parentPath, specifier) {
  assert.ok(specifier.startsWith("./"), "SDK private module references must stay local to the bundle");
  const resolved = path.resolve(path.dirname(parentPath), specifier);
  assert.equal(path.dirname(resolved), chunksDirectory, "SDK private module reference escaped its chunks directory");
  return resolved;
}

async function loadActualSdkSeams() {
  assert.ok(configuredSdkEntry, "the guarded SDK test runner must supply the actual SDK entry");
  const sdkEntry = await realpath(path.resolve(configuredSdkEntry));
  assert.equal(sdkEntry, await realpath(expectedSdkEntry), "use the pinned installed SDK entry");

  const packageRoot = path.resolve(path.dirname(sdkEntry), "..");
  const packageBytes = await readFile(path.join(packageRoot, "package.json"));
  const entryBytes = await readFile(sdkEntry);
  const manifest = JSON.parse(packageBytes.toString("utf8"));
  assert.equal(manifest.name, "@earendil-works/pi-coding-agent");
  assert.equal(manifest.version, "1.0.4");
  assert.equal(sha256(packageBytes), expectedPackageSha256);
  assert.equal(sha256(entryBytes), expectedEntrySha256);

  const bundleDirectory = path.join(path.dirname(sdkEntry), "bundle");
  const chunksDirectory = path.join(bundleDirectory, "chunks");
  const bundleIndexPath = path.join(bundleDirectory, "index.js");
  const bundleIndex = await readFile(bundleIndexPath, "utf8");
  const registryCandidates = [];

  // Follow the installed SDK's bundle entry to its own provider registry. The
  // provider module's hashed filename is read from the registry's local import,
  // rather than copied from another Pi SDK build.
  for (const chunkName of importedBundleChunks(bundleIndex)) {
    const registryPath = path.join(chunksDirectory, chunkName);
    const source = await readFile(registryPath, "utf8");
    const match = /\bopenAICompletionsApi\s*=\s*\(\s*\)\s*=>\s*lazyApi\s*\(\s*\(\s*\)\s*=>\s*import\s*\(\s*["']([^"']+)["']\s*\)\s*\)/.exec(source);
    if (match) registryCandidates.push({ registryPath, providerModuleSpecifier: match[1] });
  }
  assert.equal(registryCandidates.length, 1,
    "the pinned bundle entry must identify one openai-completions provider registry");
  const { registryPath, providerModuleSpecifier } = registryCandidates[0];
  const registryChunkName = path.basename(registryPath);
  const serializerPath = localChunkPath(chunksDirectory, registryPath, providerModuleSpecifier);
  const serializerSource = await readFile(serializerPath, "utf8");

  // The serializer imports parseStreamingJson from the exact local parser
  // module used by this SDK build. Resolve that import instead of guessing its
  // content hash or relying on a private module name from an older release.
  const parserImports = [...serializerSource.matchAll(/\bimport\s*\{([^}]+)\}\s*from\s*["']([^"']+)["']/g)]
    .filter(match => match[1].split(",").some(binding => binding.trim().split(/\s+as\s+/)[0] === "parseStreamingJson"));
  assert.equal(parserImports.length, 1, "the selected serializer must import one local parseStreamingJson binding");
  const parserModuleSpecifier = parserImports[0][2];
  const parserPath = localChunkPath(chunksDirectory, serializerPath, parserModuleSpecifier);
  const parserSource = await readFile(parserPath, "utf8");
  assert.match(parserSource, /export\s*\{[^}]*\bparseStreamingJson\b[^}]*\}/,
    "the resolved parser module must export parseStreamingJson");
  assert.match(serializerSource, /export\s*\{[^}]*\bconvertMessages\b[^}]*\}/,
    "the resolved openai-completions module must export convertMessages");

  const [{ parseStreamingJson }, { convertMessages }] = await Promise.all([
    import(pathToFileURL(parserPath).href),
    import(pathToFileURL(serializerPath).href),
  ]);
  assert.equal(typeof parseStreamingJson, "function");
  assert.equal(typeof convertMessages, "function");
  return {
    parseStreamingJson, convertMessages,
    resolution: {
      sdkEntry, packageName: manifest.name, packageVersion: manifest.version,
      packageManifestSha256: sha256(packageBytes), sdkEntrySha256: sha256(entryBytes),
      bundleIndexPath, registryChunkName, registryPath, providerModuleSpecifier,
      serializerPath, parserModuleSpecifier, parserPath,
      reason: "SDK bundle entry imports the provider registry; its openAICompletionsApi dynamic import selects the serializer, whose named parseStreamingJson import selects the parser",
    },
  };
}

let seamsPromise;
function sdkSeams() {
  seamsPromise ||= loadActualSdkSeams();
  return seamsPromise;
}

for (const [name, tag, length, accepted] of [
  ["exact16", exactTag, 16, true],
  ["missing-leading15", exactTag.slice(1), 15, false],
  ["missing-trailing15", exactTag.slice(0, -1), 15, false],
  ["suffix18", exactTag + '"]', 18, false],
]) test("actual packaged SDK preserves " + name + " without conflating exact acceptance", async () => {
  const { parseStreamingJson, convertMessages, resolution } = await sdkSeams();
  assert.deepEqual(expectedAuthoredTags, ["Part8TagOnlyProbe", exactTag]);
  assert.deepEqual(codepoints(exactTag), [32, 98, 111, 117, 110, 100, 97, 114, 121, 32, 108, 97, 98, 101, 108, 32]);
  assert.equal(tag.length, length);
  assert.equal(Buffer.byteLength(tag, "utf8"), length);
  const argumentsObject = { content: expectedContent, tags: [expectedAuthoredTags[0], tag] };
  const rawIncomingArguments = JSON.stringify(argumentsObject);
  const parsed = parseStreamingJson(rawIncomingArguments);
  assert.deepEqual(parsed, argumentsObject);
  const message = { role: "assistant", content: [{ type: "toolCall", id: "local-seam-" + name,
    name: "memory_remember", arguments: parsed }], api: "openai-completions", provider: "replay", model: "offline",
    usage: { input: 0, output: 0, totalTokens: 0, cost: { total: 0 } }, stopReason: "toolUse", timestamp: 0 };
  const outbound = convertMessages({ id: "offline", api: "openai-completions", provider: "replay", input: ["text"] },
    { messages: [message], systemPrompt: "" }, { supportsMidConvoSystemMessages: false });
  const rawOutgoingArguments = outbound.find(item => item.role === "assistant").tool_calls[0].function.arguments;
  assert.equal(rawOutgoingArguments, rawIncomingArguments);
  assert.deepEqual(JSON.parse(rawOutgoingArguments), argumentsObject);
  if (accepted) assert.deepEqual(parsed.tags, expectedAuthoredTags);
  else assert.throws(() => assert.deepEqual(parsed.tags, expectedAuthoredTags), { code: "ERR_ASSERTION" });
  console.log(JSON.stringify({ scope: "Local supplied JSON only; no native execution or live acceptance", name,
    resolution, rawIncomingArguments, parsedArguments: parsed, rawOutgoingArguments,
    decodedTag: tag, codepoints: codepoints(tag), utf8Bytes: length, exactLiteralAccepted: accepted }));
});

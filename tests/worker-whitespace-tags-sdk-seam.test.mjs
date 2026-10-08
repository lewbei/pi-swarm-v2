// LOCAL ONLY: actual packaged SDK parser/serializer with supplied valid JSON.
// No provider requests, model generation, native execution or live acceptance.
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { expectedAuthoredTags, expectedContent } from "./diagnostics/check-worker-tags-run.mjs";

const sdkEntry = process.env.PI_SWARM_REAL_SDK_MODULE;
if (!sdkEntry) throw new Error("Set PI_SWARM_REAL_SDK_MODULE to the inspected installed Pi SDK entry.");
const chunks = path.join(path.dirname(path.resolve(sdkEntry)), "bundle/chunks");
const parserPath = path.join(chunks, "chunk-TRDNDS6A.js");
const serializerPath = path.join(chunks, "openai-completions-JXDDPZ23.js");
const { parseStreamingJson } = await import(pathToFileURL(parserPath).href);
const { convertMessages } = await import(pathToFileURL(serializerPath).href);
const exactTag = " boundary label ";
const codepoints = value => [...value].map(character => character.codePointAt(0));

for (const [name, tag, length, accepted] of [
  ["exact16", exactTag, 16, true],
  ["missing-leading15", exactTag.slice(1), 15, false],
  ["missing-trailing15", exactTag.slice(0, -1), 15, false],
  ["suffix18", exactTag + '"]', 18, false],
]) test("actual packaged SDK preserves " + name + " without conflating exact acceptance", () => {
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
    parserPath, serializerPath, rawIncomingArguments, parsedArguments: parsed, rawOutgoingArguments,
    decodedTag: tag, codepoints: codepoints(tag), utf8Bytes: length, exactLiteralAccepted: accepted }));
});

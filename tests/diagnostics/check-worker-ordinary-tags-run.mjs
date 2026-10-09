// Part 9 adds literal tag/query/schema expectations to the established live
// inspector; its native delivery, authoring, repair and acceptance gates apply.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectWorkerRememberRun } from "./check-worker-remember-run.mjs";

export const expectedAuthoredTags = ["Part9TagOnlyProbe", "BoundaryLabel"];
export const expectedContent = "This unverified private note exists only to exercise native save, recall and retirement.";
export const expectedQuery = "Part9TagOnlyProbe";
const digest = value => createHash("sha256").update(value).digest("hex");
const normalize = value => value.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();

export async function inspectWorkerOrdinaryTagsRun(evidenceDir, sourceDir = path.dirname(evidenceDir)) {
  const report = JSON.parse(await readFile(path.join(evidenceDir, "run/run.json"), "utf8"));
  const canaryMemoryId = report.runId + "/T1/A2/remember/1";
  const result = await inspectWorkerRememberRun(evidenceDir, sourceDir, expectedAuthoredTags, canaryMemoryId);
  const frozenRuntimeHash = (await readFile(path.join(sourceDir, "runtime.sha256"), "utf8")).trim().split(/\s+/)[0];
  assert.equal(result.sourceSha256, frozenRuntimeHash, "Part 9 remains bound to its archived runtime source");
  assert.equal(result.sourceCurrentlyMatches, false,
    "The current engineering runtime is a different source identity from the immutable Part 9 receipt");
  const traces = await Promise.all((await readdir(path.join(evidenceDir, "trace"))).filter(name => name.endsWith(".json"))
    .map(async name => JSON.parse(await readFile(path.join(evidenceDir, "trace", name), "utf8"))));
  assert.ok(!normalize(expectedContent).includes(normalize(expectedQuery)), "The tag-only token is absent from the normalized body");
  const transitions = result.transitions.filter(transition => transition.sourceMemoryId === canaryMemoryId);
  assert.equal(transitions.length, 1, "The exact A2 canary has one verified same-session lifecycle");
  for (const transition of transitions) {
    const source = report.memoryRecords.find(record => record.id === transition.sourceMemoryId);
    assert.equal(source.content, expectedContent, "The diagnostic body matches the frozen literal input");
    assert.deepEqual(source.tags, expectedAuthoredTags);
    const tree = report.trees.find(item => item.id === source.provenance.treeId);
    const branch = tree.branches.find(item => item.id === source.provenance.branchId);
    const revision = branch.revisions.find(item => item.uid === transition.revisionUid);
    const before = revision.memoryRecalls.find(item => item.recallId === transition.beforeRecallId);
    const after = revision.memoryRecalls.find(item => item.recallId === transition.afterRecallId);
    assert.equal(before.querySha256, digest(expectedQuery), "The actual first native query is the literal tag-only query");
    assert.equal(after.querySha256, digest(expectedQuery), "The actual second native query repeats the literal tag-only query");
    assert.deepEqual(before.suppliedIds, [source.id], "Tag-only lookup supplies exactly the newly authored linked note");
    assert.deepEqual(after.suppliedIds, [], "The repeated tag-only lookup omits the retired note");

    const receipt = revision.memoryRemembers.find(item => item.rememberId === transition.rememberId);
    const trace = traces.find(item => item.identity.role === "worker" && item.identity.tree === tree.id
      && item.identity.branch === branch.id && item.identity.revision === revision.id
      && item.requests.some(request => request.chunks.some(chunk => (chunk.choices || []).some(choice =>
        (choice.delta?.tool_calls || []).some(call => call.id === receipt.toolCallId)))));
    assert.ok(trace);
    const requests = trace.requests.filter(request => request.chunks.some(chunk => (chunk.choices || []).some(choice =>
      (choice.delta?.tool_calls || []).some(call => call.id === receipt.toolCallId))));
    for (const request of requests) {
      const declaration = request.payload.tools.find(tool => tool.function?.name === "memory_remember");
      assert.ok(declaration, "The actual tagged native request declares memory_remember");
      const schema = declaration.function.parameters;
      assert.deepEqual(Object.keys(schema.properties).sort(), ["content", "tags"]);
      assert.deepEqual(schema.required, ["content"]);
      assert.equal(schema.additionalProperties, false);
      assert.deepEqual(schema.properties.tags, { type: "array", maxItems: 16, uniqueItems: true,
        items: { type: "string", minLength: 1, maxLength: 64 } }, "The actual provider declaration bounds optional tags");
    }
  }
  return { ...result, liveScope: "Real Pi SDK/DiffusionGemma; disclosed ordinary-tag same-session lifecycle and imposed A1 failure",
    authoredTags: [...expectedAuthoredTags], tagOnlyQuery: expectedQuery, tagOnlyLookupVerified: true,
    nativeTaggedSchemaVerified: true };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const evidenceDir = path.resolve(process.argv[2] || ".");
  const sourceDir = process.argv[3] ? path.resolve(process.argv[3]) : path.dirname(evidenceDir);
  console.log(JSON.stringify(await inspectWorkerOrdinaryTagsRun(evidenceDir, sourceDir), null, 2));
}

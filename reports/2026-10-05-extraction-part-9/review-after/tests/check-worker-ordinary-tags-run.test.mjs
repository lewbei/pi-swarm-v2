import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { expectedAuthoredTags, expectedContent, expectedQuery,
  inspectWorkerOrdinaryTagsRun } from "./diagnostics/check-worker-ordinary-tags-run.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const normalize = value => value.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();

test("the separate ordinary-tag inspector retains exact frozen literals and a tag-only query", () => {
  assert.deepEqual(expectedAuthoredTags, ["Part9TagOnlyProbe", "BoundaryLabel"]);
  assert.equal(expectedQuery, "Part9TagOnlyProbe");
  assert.equal(expectedContent, "This unverified private note exists only to exercise native save, recall and retirement.");
  assert.ok(!normalize(expectedContent).includes(normalize(expectedQuery)));
});

// These are immutable ACTUAL failed traces, not synthetic positive fixtures.
// Rejection proves they cannot borrow the new ordinary-tag contract's acceptance.
for (const relative of ["reports/2026-10-05-extraction-part-8/live",
  "reports/2026-10-05-extraction-part-8-retry/live-1", "reports/2026-10-05-extraction-part-8-retry/live-2"]) {
  test("the ordinary-tag inspector rejects retained failed trace " + relative, async () => {
    const directory = path.join(root, relative);
    const report = JSON.parse(await readFile(path.join(directory, "run/run.json"), "utf8"));
    const source = report.memoryRecords.find(record => record.id === report.runId + "/T1/A2/remember/1");
    assert.ok(source);
    assert.equal(source.content, expectedContent);
    assert.throws(() => assert.deepEqual(source.tags, expectedAuthoredTags), { code: "ERR_ASSERTION" });
    await assert.rejects(inspectWorkerOrdinaryTagsRun(directory, path.dirname(directory)),
      error => error.code === "ERR_ASSERTION" && error.actual === "FAILED" && error.expected === "SOLVED",
    "The full inspector also rejects missing A2 repair/acceptance before its exact ordinary-tag gate");
  });
}

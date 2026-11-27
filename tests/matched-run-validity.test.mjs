import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkMatchedRuns } from "../scripts/check-matched-run.mjs";

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "fixtures/matched-run");

test("two complete arms pass the matched-run gate", () => {
  const result = checkMatchedRuns(path.join(fixtures, "valid/arm-old.json"), path.join(fixtures, "valid/arm-new.json"));
  assert.equal(result.ok, true);
  assert.deepEqual(result.reasons, []);
});

test("the real planner-failure state is rejected as a comparison", () => {
  const result = checkMatchedRuns(path.join(fixtures, "failed-old/arm-old.json"), path.join(fixtures, "failed-old/arm-new.json"));
  assert.equal(result.ok, false);
  assert.ok(result.reasons.some(reason => reason.includes("status FAILED")));
  assert.ok(result.reasons.some(reason => reason.includes("Bad escaped character")));
});

test("a missing run record is rejected", () => {
  const result = checkMatchedRuns(path.join(fixtures, "valid/arm-old.json"), path.join(fixtures, "valid/absent.json"));
  assert.equal(result.ok, false);
  assert.ok(result.reasons.some(reason => reason.includes("unreadable")));
});

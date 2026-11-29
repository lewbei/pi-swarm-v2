import test from "node:test";
import assert from "node:assert/strict";
import { findCallbackLessTests } from "../scripts/check-test-callbacks.mjs";

function names(source) {
  return findCallbackLessTests(source).map(item => item.name);
}

test("one-argument test and it calls are callback-less", () => {
  assert.deepEqual(names('import { test } from "node:test";\ntest("placeholder");\nit("another");\n'),
    ["placeholder", "another"]);
});

test("callbacks and option-only skipped tests remain valid", () => {
  assert.deepEqual(names(`
    test("runs", () => {});
    test("skipped", { skip: true });
    test("runs with options", { timeout: 10 }, async () => {});
    it("runs", function () {});
  `), []);
});

test("comments and string contents do not create findings", () => {
  assert.deepEqual(names(`
    // test("commented");
    const text = 'test("inside a string");';
    /* it("also commented"); */
    test("real", () => {});
  `), []);
});

test("property test calls are not node:test registrations", () => {
  assert.deepEqual(names('const pattern = /x/; pattern.test("x");\n'), []);
});

test("multiline one-argument calls are still caught", () => {
  assert.deepEqual(names('test(\n  "multiline placeholder"\n);\n'), ["multiline placeholder"]);
});

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const guard = path.join(repo, "scripts/test-callback-guard.cjs");

function run(source) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "test-callback-guard-"));
  try {
    const fixture = path.join(dir, "fixture.mjs");
    writeFileSync(fixture, source);
    return spawnSync(process.execPath, ["--require", guard, fixture], { encoding: "utf8", timeout: 10_000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("direct, aliased, namespaced and wrapped callback-less registrations fail", () => {
  for (const source of [
    'import { test } from "node:test"; test("placeholder");',
    'import { test } from "node:test"; test.test("placeholder");',
    'import { test } from "node:test"; test.it("placeholder");',
    'import { test } from "node:test"; test.it.it("placeholder");',
    'import { test } from "node:test"; test.it.test("placeholder");',
    'import { test, mock } from "node:test"; const wrapped = mock.fn(test.it.it); wrapped("placeholder");',
    'import { createRequire } from "node:module"; const require = createRequire(import.meta.url); require("node:test").it.it("placeholder");',
    'import { test, mock } from "node:test"; const wrapped = mock.fn(test); wrapped("placeholder");',
    'import { test } from "node:test"; test("placeholder", undefined);',
    'import { test } from "node:test"; test("placeholder", null);',
    'import { test } from "node:test"; test("placeholder", {});',
    'import { test } from "node:test"; test("placeholder", { skip: false });',
    'import { test } from "node:test"; test("placeholder", 0);',
    'import { test } from "node:test"; test("placeholder", false);',
    'import { test } from "node:test"; test("placeholder", "");',
    'import { test } from "node:test"; test("placeholder", []);',
    'import { test } from "node:test"; const args = ["placeholder", { skip: false }]; test(...args);',
    'import { test as registerTest } from "node:test"; registerTest("placeholder");',
    'import test from "node:test"; test("placeholder");',
    'import { test, only } from "node:test"; test.only("placeholder");',
    'import { only } from "node:test"; only("placeholder");',
    'import * as suite from "node:test"; suite.test("placeholder");',
    'import { test } from "node:test"; const register = (...args) => test(...args); register("placeholder");',
    'import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const { test: registerTest } = require("node:test"); registerTest("placeholder");',
  ]) {
    const result = run(source);
    assert.notEqual(result.status, 0, source);
    assert.match(result.stderr, /Callback-less (?:test|it|only) registration/);
  }
});

test("skip and todo accessors are normalized before Node reads them", () => {
  for (const source of [
    'import { test } from "node:test"; let reads = 0; test("placeholder", { get skip() { return ++reads === 1; } });',
    'import { test } from "node:test"; let reads = 0; test("placeholder", { get todo() { return ++reads === 1; } });',
  ]) {
    const result = run(source);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /(?:skipped|todo) 1/);
  }
});

test("valid callbacks, skipped options and spread arguments pass", () => {
  for (const source of [
    'import { test } from "node:test"; test("runs", () => {});',
    'import { test } from "node:test"; test(() => {});',
    'import { it } from "node:test"; it(() => {});',
    'import { only } from "node:test"; only(() => {});',
    'import { test } from "node:test"; test.only(() => {});',
    'import { test } from "node:test"; test.only("runs", () => {});',
    'import { test } from "node:test"; test("skipped", { skip: true });',
    'import { test } from "node:test"; test({ skip: true });',
    'import { test } from "node:test"; test("skipped", { skip: true }, undefined);',
    'import { test } from "node:test"; test("todo", { todo: true });',
    'import { test } from "node:test"; test("todo", { todo: true }, undefined);',
    'import { test } from "node:test"; const args = ["runs", () => {}]; test(...args);',
  ]) {
    const result = run(source);
    assert.equal(result.status, 0, result.stderr);
  }
});

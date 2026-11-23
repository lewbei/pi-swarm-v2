import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const guardPath = path.join(repo, "scripts/offline-network-guard.mjs");
const guardImport = `--import=${pathToFileURL(guardPath).href}`;

// Encodes the constraint that used to live only in a comment in
// scripts/offline-network-guard.mjs: keep this guard FIRST in NODE_OPTIONS so
// a local test stub can replace fetch while the patched socket/HTTP layers
// still reject any attempted external connection.
function injectedNodeOptions(callerOptions, importPath) {
  const probe = `
    const cp = require('node:child_process');
    const r = cp.spawnSync(process.execPath, ['-e', 'process.stdout.write(process.env.NODE_OPTIONS || "NULL")'],
      { env: { PATH: process.env.PATH, NODE_OPTIONS: ${JSON.stringify(callerOptions)} }, encoding: 'utf8' });
    process.stdout.write(r.error ? String(r.error) : r.stdout);
  `;
  const result = spawnSync(process.execPath, ["-e", probe],
    { cwd: repo, env: { PATH: process.env.PATH, NODE_OPTIONS: importPath }, encoding: "utf8", timeout: 10_000 });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.split(/\s+/).filter(Boolean);
}

test("offline guard is injected first even when the caller preloads another option", () => {
  const options = injectedNodeOptions("--max-old-space-size=128", guardImport);
  assert.equal(options[0], guardImport, "guard import must be first: " + JSON.stringify(options));
  assert.ok(options.includes("--max-old-space-size=128"), "caller option must survive after the guard");
});

test("a caller cannot duplicate the guard or push it off first position", () => {
  const options = injectedNodeOptions(`--max-old-space-size=128 ${guardImport}`, guardImport);
  assert.equal(options[0], guardImport, "guard import must be first: " + JSON.stringify(options));
  assert.equal(options.filter(token => token === guardImport).length, 1,
    "guard import must appear exactly once: " + JSON.stringify(options));
  assert.ok(options.includes("--max-old-space-size=128"));
});

test("a local stub can replace fetch while external sockets still fail closed", () => {
  const temp = mkdtempSync(path.join(os.tmpdir(), "pi-swarm-guard-stub-"));
  const stub = path.join(temp, "stub.cjs");
  writeFileSync(stub, "globalThis.fetch = async () => 'LOCAL_STUB';\n");
  const probe = `
    const https = require('node:https');
    (async () => {
      const local = await fetch('http://127.0.0.1:1/x');
      let denied = 'NO';
      try { https.get('https://integrate.api.nvidia.com/v1'); }
      catch (error) { denied = error.code; }
      process.stdout.write(local + '|' + denied);
    })();
  `;
  const result = spawnSync(process.execPath, ["-e", probe], {
    cwd: repo,
    env: { PATH: process.env.PATH, NODE_OPTIONS: `${guardImport} --require=${stub}` },
    encoding: "utf8", timeout: 10_000,
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "LOCAL_STUB|OFFLINE_NETWORK_DENIED",
    "stub must win for fetch; patched socket layer must still deny external hosts");
});

test("scratch break of the guard ordering is caught, then dropped", () => {
  // This file has no historical break commit (the guard arrived in one commit),
  // so prove the check is able to fail on a broken variant instead of claiming
  // a past-bug replay.
  const source = readFileSync(guardPath, "utf8");
  const broken = source.replace("[guardImport, ...rest].join(' ')", "[...rest, guardImport].join(' ')");
  assert.notEqual(broken, source, "scratch break must change the guard");
  const temp = mkdtempSync(path.join(os.tmpdir(), "pi-swarm-guard-break-"));
  const brokenPath = path.join(temp, "guard.mjs");
  writeFileSync(brokenPath, broken);
  const brokenImport = `--import=${pathToFileURL(brokenPath).href}`;
  const options = injectedNodeOptions("--max-old-space-size=128", brokenImport);
  assert.notEqual(options[0], brokenImport, "the broken guard must NOT put itself first");
  // The real, untouched guard still passes.
  assert.equal(injectedNodeOptions("--max-old-space-size=128", guardImport)[0], guardImport);
});

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { canReleaseOwnerLock, runProcess } from "../process-runner.mjs";

test("subprocess output limits and byte accounting use UTF-8 bytes", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-output-bytes-"));
  const productionReceipt = path.join(directory, "produced-bytes.txt");
  const payload = "é".repeat(20);
  const source = `const fs=require('node:fs'); const value=${JSON.stringify(payload)}; fs.writeFileSync(${JSON.stringify(productionReceipt)}, String(Buffer.byteLength(value))); process.stdout.write(value);`;
  try {
    const output = await runProcess(process.execPath, ["-e", source], process.cwd(), 7, { timeoutMs: 5_000 });
    const processProducedBytes = Number(await readFile(productionReceipt, "utf8"));
    assert.equal(processProducedBytes, 40);
    assert.equal(output.tooLarge, true);
    assert.equal(output.outputBytesObserved, processProducedBytes);
    assert.equal(output.stdoutBytesCaptured, 7);
    assert.equal(output.stdoutParserInputBytes, 6, "an incomplete UTF-8 code point is excluded from parser input");
    assert.equal(Buffer.byteLength(output.stdout), output.stdoutParserInputBytes);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("the production output ceiling counts aggregate stdout and stderr bytes", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-output-boundary-"));
  const receipt = path.join(directory, "produced-bytes.json");
  const source = (stdoutBytes, stderrBytes, keepAlive) => [
    "const fs = require('node:fs');",
    `process.stdout.write(Buffer.alloc(${stdoutBytes}, 111), () => {`,
    `  process.stderr.write(Buffer.alloc(${stderrBytes}, 101), () => {`,
    `    fs.writeFileSync(${JSON.stringify(receipt)}, JSON.stringify({ stdoutBytes: ${stdoutBytes}, stderrBytes: ${stderrBytes} }));`,
    `    ${keepAlive ? "setInterval(() => {}, 1000);" : "process.exit(0);"}`,
    "  });",
    "});",
  ].join("\n");
  try {
    const exact = await runProcess(process.execPath, ["-e", source(990_000, 10_000, false)], directory, 1_000_000,
      { timeoutMs: 5_000 });
    const produced = JSON.parse(await readFile(receipt, "utf8"));
    assert.deepEqual(produced, { stdoutBytes: 990_000, stderrBytes: 10_000 });
    assert.equal(exact.outputLimitBytes, 1_000_000);
    assert.equal(exact.outputBytesObserved, produced.stdoutBytes + produced.stderrBytes);
    assert.equal(exact.tooLarge, false);
    assert.equal(exact.stdoutBytesCaptured, produced.stdoutBytes);
    assert.equal(exact.stderrBytesCaptured, 8_000);
    assert.equal(exact.stderrBytesObserved, produced.stderrBytes);
    assert.equal(exact.stdoutParserInputBytes, produced.stdoutBytes);
    assert.equal(exact.stderrParserInputBytes, 8_000);

    await rm(receipt, { force: true });
    const over = await runProcess(process.execPath, ["-e", source(990_000, 10_001, true)], directory, 1_000_000,
      { timeoutMs: 5_000, cleanupTermGraceMs: 500, cleanupKillGraceMs: 500 });
    assert.equal(over.tooLarge, true);
    assert.equal(over.timedOut, false);
    assert.equal(over.code, null);
    assert.equal(over.signal, "SIGTERM");
    assert.equal(over.outputBytesObserved, 1_000_001);
    assert.equal(over.stdoutBytesObserved + over.stderrBytesObserved, over.outputBytesObserved);
    assert.equal(over.stdoutBytesObserved, 990_000);
    assert.equal(over.stderrBytesObserved, 10_001);
    assert.ok(over.stdoutBytesCaptured <= 1_000_000);
    assert.ok(over.stderrBytesCaptured <= 8_000);
    assert.equal(over.stdoutParserInputBytes, Buffer.byteLength(over.stdout));
    assert.equal(over.stderrParserInputBytes, Buffer.byteLength(over.stderr));
    assert.equal(over.descendantsTerminated, true);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("short stdout and stderr remain separate when a subprocess exits nonzero", async () => {
  const output = await runProcess(process.execPath, ["-e", "process.stdout.write('out'); process.stderr.write('err'); process.exit(23)"],
    process.cwd(), 100, { timeoutMs: 5_000 });
  assert.equal(output.code, 23);
  assert.equal(output.stdout, "out");
  assert.equal(output.stderr, "err");
  assert.equal(output.stdoutBytesObserved, 3);
  assert.equal(output.stderrBytesObserved, 3);
  assert.equal(output.outputBytesObserved, 6);
  assert.equal(output.tooLarge, false);
});

test("timed-out process groups terminate their descendant before cleanup is accepted", async () => {
  const childSource = "setInterval(() => {}, 1000)";
  const parentSource = [
    "const { spawn } = require('node:child_process');",
    `const child = spawn(process.execPath, ['-e', ${JSON.stringify(childSource)}], { stdio: 'ignore' });`,
    "process.stdout.write(String(child.pid));",
    "process.on('SIGTERM', () => child.kill('SIGTERM'));",
    "child.once('exit', () => process.exit(0));",
    "setInterval(() => {}, 1000);",
  ].join("\n");
  const output = await runProcess(process.execPath, ["-e", parentSource], process.cwd(), 100,
    { timeoutMs: 200, cleanupTermGraceMs: 500, cleanupKillGraceMs: 500 });
  assert.equal(output.timedOut, true);
  assert.equal(output.descendantsTerminated, true);
  assert.ok(Number.isInteger(Number(output.stdout)) && Number(output.stdout) > 0, "fixture reports its descendant PID");
});

test("run cancellation terminates the process group and is reported separately from timeout", async () => {
  const controller = new AbortController();
  const pending = runProcess(process.execPath, ["-e", "process.stdout.write('ready'); setInterval(() => {}, 1000)"],
    process.cwd(), 100, { timeoutMs: 5_000, signal: controller.signal });
  setTimeout(() => controller.abort("test cancellation"), 75);
  const output = await pending;
  assert.equal(output.cancelledByRun, true);
  assert.equal(output.timedOut, false);
  assert.equal(output.descendantsTerminated, true);
});

test("concurrent subprocess captures stay isolated", async () => {
  const outputs = await Promise.all(["left", "right"].map(value => runProcess(process.execPath,
    ["-e", `process.stdout.write(${JSON.stringify(value)}); process.stderr.write(${JSON.stringify(value.toUpperCase())})`],
    process.cwd(), 100, { timeoutMs: 5_000 })));
  assert.deepEqual(outputs.map(output => [output.stdout, output.stderr]), [["left", "LEFT"], ["right", "RIGHT"]]);
  assert.deepEqual(outputs.map(output => [output.outputBytesObserved, output.descendantsTerminated]), [[8, true], [10, true]]);
});

test("unproved descendant cleanup remains unresolved and retains the owner lease", async () => {
  const signals = [];
  let unresolvedChildProcesses = false;
  const output = await runProcess(process.execPath, ["-e", "process.exit(0)"], process.cwd(), 100,
    { timeoutMs: 5_000, cleanupTermGraceMs: 0, cleanupKillGraceMs: 0,
      processControl: { processGroupExists: () => true, signalTree: (_pid, signal) => signals.push(signal) },
      onUnresolvedChildProcesses: () => { unresolvedChildProcesses = true; } });
  assert.equal(output.descendantsTerminated, false);
  assert.equal(unresolvedChildProcesses, true);
  assert.deepEqual(signals, ["SIGTERM", "SIGKILL"]);
  assert.equal(canReleaseOwnerLock({ lockLease: {}, transportSettled: true, unresolvedSdkRequests: 0,
    unresolvedChildProcesses }), false);
  assert.equal(canReleaseOwnerLock({ lockLease: {}, transportSettled: true, unresolvedSdkRequests: 0,
    unresolvedChildProcesses: false }), true);
});

import { spawn } from "node:child_process";

const STDERR_TAIL_BYTES = 8_000;

function decodeCaptured(buffer) {
  let end = buffer.length;
  let prefixStart = 0;
  while (prefixStart < end && (buffer[prefixStart] & 0xc0) === 0x80) prefixStart++;
  if (end) {
    let suffixStart = end - 1;
    while (suffixStart > 0 && (buffer[suffixStart] & 0xc0) === 0x80) suffixStart--;
    const lead = buffer[suffixStart];
    const expectedBytes = lead >= 0xf0 && lead <= 0xf4 ? 4 : lead >= 0xe0 && lead <= 0xef ? 3
      : lead >= 0xc2 && lead <= 0xdf ? 2 : 1;
    if (expectedBytes > end - suffixStart) end = suffixStart;
  }
  const text = buffer.subarray(prefixStart, end).toString("utf8");
  return { text, parserBytes: Buffer.byteLength(text) };
}

export function canReleaseOwnerLock({ lockLease, transportSettled, unresolvedSdkRequests, unresolvedChildProcesses }) {
  return !lockLease || (!!transportSettled && unresolvedSdkRequests === 0 && unresolvedChildProcesses !== true);
}

export function runProcess(command, args, cwd, limitBytes, options = {}) {
  return new Promise((resolve, reject) => {
    try { if (!options.allowAfterDeadline) options.assertRunActive?.("subprocess " + command); }
    catch (error) { reject(error); return; }
    const ownsProcessGroup = process.platform !== "win32";
    const child = spawn(command, args, { cwd, env: options.env || process.env,
      stdio: ["ignore", "pipe", "pipe"], detached: ownsProcessGroup });
    let stdout = Buffer.alloc(0);
    let stderr = Buffer.alloc(0);
    let tooLarge = false;
    let timedOut = false;
    let cancelledByRun = false;
    let outputBytesObserved = 0;
    let stdoutBytesObserved = 0;
    let stderrBytesObserved = 0;
    let killTimer;
    const controls = options.processControl || {};
    const signalTree = (signal) => {
      if (controls.signalTree) return controls.signalTree(child.pid, signal, child);
      try {
        if (ownsProcessGroup && child.pid) process.kill(-child.pid, signal);
        else child.kill(signal);
      } catch { /* The child or its group may already have exited. */ }
    };
    const processGroupExists = () => {
      if (controls.processGroupExists) return controls.processGroupExists(child.pid, child);
      if (!ownsProcessGroup || !child.pid) return false;
      try { process.kill(-child.pid, 0); return true; }
      catch (error) { return error?.code === "EPERM"; }
    };
    const stop = () => {
      signalTree("SIGTERM");
      killTimer ||= setTimeout(() => signalTree("SIGKILL"), 2_000);
      killTimer.unref();
    };
    const finishGroupCleanup = async () => {
      if (!processGroupExists()) return true;
      signalTree("SIGTERM");
      const waitForExit = async (timeoutMs) => {
        const until = Date.now() + timeoutMs;
        while (processGroupExists() && Date.now() < until) {
          await new Promise(resolveWait => setTimeout(resolveWait, 50));
        }
      };
      await waitForExit(options.cleanupTermGraceMs ?? 2_000);
      if (processGroupExists()) {
        signalTree("SIGKILL");
        await waitForExit(options.cleanupKillGraceMs ?? 500);
      }
      return !processGroupExists();
    };
    const appendStdout = (chunk) => {
      stdoutBytesObserved += chunk.byteLength;
      if (stdout.byteLength + chunk.byteLength <= limitBytes || limitBytes <= 4_000) {
        if (stdout.byteLength < limitBytes) {
          const remaining = limitBytes - stdout.byteLength;
          stdout = Buffer.concat([stdout, chunk.subarray(0, remaining)]);
        }
      } else {
        const combined = Buffer.concat([stdout, chunk]);
        const marker = Buffer.from("\n...[truncated]...\n", "utf8");
        const tailLen = 1_980;
        const headLen = limitBytes - marker.byteLength - tailLen;
        stdout = Buffer.concat([
          combined.subarray(0, headLen),
          marker,
          combined.subarray(combined.byteLength - tailLen),
        ]);
      }
    };
    const appendStderr = (chunk) => {
      stderrBytesObserved += chunk.byteLength;
      stderr = Buffer.concat([stderr, chunk]);
      if (stderr.byteLength > STDERR_TAIL_BYTES) stderr = stderr.subarray(-STDERR_TAIL_BYTES);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, options.timeoutMs || 600_000);
    const runSignal = options.signal || null;
    const onRunAbort = () => {
      cancelledByRun = true;
      stop();
    };
    if (runSignal?.aborted) onRunAbort();
    else runSignal?.addEventListener("abort", onRunAbort, { once: true });

    child.stdout.on("data", (chunk) => {
      appendStdout(chunk);
      outputBytesObserved += chunk.byteLength;
      if (outputBytesObserved > limitBytes) {
        tooLarge = true;
        stop();
      }
    });
    child.stderr.on("data", (chunk) => {
      appendStderr(chunk);
      outputBytesObserved += chunk.byteLength;
      if (outputBytesObserved > limitBytes) {
        tooLarge = true;
        stop();
      }
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      runSignal?.removeEventListener("abort", onRunAbort);
      reject(new Error("Could not start " + command + ": " + error.message));
    });
    child.once("close", async (code, signal) => {
      clearTimeout(timer);
      runSignal?.removeEventListener("abort", onRunAbort);
      const descendantsTerminated = await finishGroupCleanup();
      clearTimeout(killTimer);
      if (!descendantsTerminated) options.onUnresolvedChildProcesses?.();
      const parsedStdout = decodeCaptured(stdout);
      const parsedStderr = decodeCaptured(stderr);
      resolve({ code, signal, stdout: parsedStdout.text, stderr: parsedStderr.text, tooLarge,
        timedOut, cancelledByRun, descendantsTerminated, outputLimitBytes: limitBytes, outputBytesObserved,
        stdoutBytesObserved, stderrBytesObserved, stdoutBytesCaptured: stdout.byteLength, stderrBytesCaptured: stderr.byteLength,
        stdoutParserInputBytes: parsedStdout.parserBytes, stderrParserInputBytes: parsedStderr.parserBytes,
        runCancellationAcknowledged: cancelledByRun && code !== null && descendantsTerminated });
    });
  });
}

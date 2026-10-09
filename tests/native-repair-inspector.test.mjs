import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { inspectWorkerOrdinaryTagsRun } from './diagnostics/check-worker-ordinary-tags-run.mjs';
import { copyHistoricalRunForTest } from './helpers/historical-paths.mjs';

// The actual failed edit followed by actual SDK recovery, never fabricated input.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'reports/2026-10-05-native-forget-followup');
const evidence = path.join(source, 'live');

async function loadTrace(directory) {
  const traces = await Promise.all((await readdir(path.join(directory, 'trace'))).filter(name => name.endsWith('.json'))
    .map(async name => ({ name, value: JSON.parse(await readFile(path.join(directory, 'trace', name), 'utf8')) })));
  return traces.find(item => item.value.identity.role === 'worker' && item.value.identity.tree === 'T1'
    && item.value.identity.branch === 'A' && item.value.identity.revision === 'A2');
}

test('actual rejected edit missing path cannot crash inspection of the later verified repair', async () => {
  const { value: trace } = await loadTrace(evidence);
  assert.ok(trace.events.some(event => event.type === 'tool_execution_start' && event.toolName === 'edit'
    && event.args.path === undefined));
  assert.ok(trace.events.some(event => event.type === 'tool_execution_end' && event.toolName === 'edit'
    && event.isError && event.result.content[0].text.includes('path: must have required properties path')));
  assert.ok(trace.events.some(event => event.type === 'tool_execution_start' && event.toolName === 'edit'
    && event.args.path === 'solution.py'));
  assert.ok(trace.events.some(event => event.type === 'tool_execution_end' && event.toolName === 'edit' && !event.isError));
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'native-repair-inspector-mode-copy-'));
  try {
    const copy = await copyHistoricalRunForTest(evidence, path.join(temporary, 'evidence'));
    const result = await inspectWorkerOrdinaryTagsRun(copy, source);
    assert.equal(result.acceptance, 'PASS');
    assert.equal(result.championReplayVerified, true);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test('rejected malformed edits alone cannot replace successful native repair evidence', async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'native-repair-inspector-'));
  try {
    const copy = path.join(temporary, 'evidence');
    await copyHistoricalRunForTest(evidence, copy);
    const { name, value: trace } = await loadTrace(copy);
    let removed = 0;
    for (const request of trace.requests) for (const chunk of request.chunks) for (const choice of chunk.choices || []) {
      for (const call of choice.delta?.tool_calls || []) {
        if (call.function?.name !== 'edit') continue;
        const args = JSON.parse(call.function.arguments);
        if (args.path === 'solution.py') {
          delete args.path;
          call.function.arguments = JSON.stringify(args);
          removed++;
        }
      }
    }
    assert.equal(removed, 1, 'tamper the sole actual valid repair on a copy only');
    await writeFile(path.join(copy, 'trace', name), JSON.stringify(trace));
    await assert.rejects(inspectWorkerOrdinaryTagsRun(copy, source),
      error => error.code === 'ERR_ASSERTION' && /Real native write\/edit must repair/.test(error.message));
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

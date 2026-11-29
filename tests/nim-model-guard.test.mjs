import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  approvedModelFromReceipt,
  configuredModelFromSource,
  checkNimModelGuard,
} from '../verification/nim-model-guard.mjs';

const runtimePath = new URL('../pi_swarm.mjs', import.meta.url);
const receiptPath = new URL('../verification/nim-model-receipt.json', import.meta.url);
const decisionLogPath = new URL('../.audit/integrate-verified-phase-3-6-modules-int.tsv', import.meta.url);

test('approved model is parsed from the receipt', () => {
  assert.equal(approvedModelFromReceipt({ approvedModel: 'x/y' }), 'x/y');
  assert.equal(configuredModelFromSource('const DIFFUSIONGEMMA_MODEL = "a/b";'), 'a/b');
});

test('runtime model matches the approved receipt and the substitution is recorded', async () => {
  const result = await checkNimModelGuard({
    runtimePath: runtimePath.pathname,
    receiptPath: receiptPath.pathname,
    decisionLogPath: decisionLogPath.pathname,
  });
  assert.equal(result.ok, true);
  assert.equal(result.configured, 'nvidia/nemotron-3.5-bolt-e4b');
  assert.equal(result.status, 'ACTIVE');
});

test('the old end-of-life model is still recorded as the substitution source', async () => {
  const receipt = JSON.parse(await (await import('node:fs/promises')).readFile(receiptPath, 'utf8'));
  assert.equal(receipt.substitution.from, 'google/diffusiongemma-26b-a4b-it');
  assert.equal(receipt.substitution.fromStatus, 'END_OF_LIFE');
});

test('a matching runtime and receipt without a substitution decision fails', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'nim-guard-test-'));
  try {
    const runtimePath = path.join(dir, 'runtime.mjs');
    const receiptPath = path.join(dir, 'receipt.json');
    const decisionLogPath = path.join(dir, 'decision.tsv');
    await writeFile(runtimePath, 'const DIFFUSIONGEMMA_MODEL = "nvidia/unapproved-model";\n');
    await writeFile(receiptPath, JSON.stringify({ approvedModel: 'nvidia/unapproved-model', status: 'ACTIVE' }));
    await writeFile(decisionLogPath, 'date\tdecision\n');
    const result = await checkNimModelGuard({ runtimePath, receiptPath, decisionLogPath });
    assert.equal(result.ok, false);
    assert.match(result.reason, /substitution decision/i);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a header, wrong-model decision, or rejection prose does not authorize substitution', async () => {
  for (const decisionText of [
    'date\tmodel substitution\n',
    'date\tdecision\n2026-11-29\tmodel substitution nvidia/other-model\n',
    'date\tdecision\n2026-11-29\trejected nvidia/unapproved-model\n',
  ]) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'nim-guard-test-'));
    try {
      const runtimePath = path.join(dir, 'runtime.mjs');
      const receiptPath = path.join(dir, 'receipt.json');
      const decisionLogPath = path.join(dir, 'decision.tsv');
      await writeFile(runtimePath, 'const DIFFUSIONGEMMA_MODEL = "nvidia/unapproved-model";\n');
      await writeFile(receiptPath, JSON.stringify({ approvedModel: 'nvidia/unapproved-model', status: 'ACTIVE' }));
      await writeFile(decisionLogPath, decisionText);
      const result = await checkNimModelGuard({ runtimePath, receiptPath, decisionLogPath });
      assert.equal(result.ok, false, decisionText);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
});

test('an inactive receipt fails even when the model matches', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'nim-guard-test-'));
  try {
    const runtimePath = path.join(dir, 'runtime.mjs');
    const receiptPath = path.join(dir, 'receipt.json');
    const decisionLogPath = path.join(dir, 'decision.tsv');
    await writeFile(runtimePath, 'const DIFFUSIONGEMMA_MODEL = "nvidia/unapproved-model";\n');
    await writeFile(receiptPath, JSON.stringify({ approvedModel: 'nvidia/unapproved-model', status: 'INACTIVE' }));
    await writeFile(decisionLogPath, 'date\tdecision\n2026-11-29\tmodel substitution nvidia/unapproved-model\n');
    const result = await checkNimModelGuard({ runtimePath, receiptPath, decisionLogPath });
    assert.equal(result.ok, false);
    assert.match(result.reason, /not ACTIVE/i);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a changed model string is detected as different from the approved one', async () => {
  const receipt = JSON.parse(await (await import('node:fs/promises')).readFile(receiptPath, 'utf8'));
  const silentlySwapped = configuredModelFromSource(
    'const DIFFUSIONGEMMA_MODEL = "some/other-model";'
  );
  assert.notEqual(silentlySwapped, approvedModelFromReceipt(receipt));
});

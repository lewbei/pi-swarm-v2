import { test } from 'node:test';
import assert from 'node:assert/strict';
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

test('a changed model string is detected as different from the approved one', async () => {
  const receipt = JSON.parse(await (await import('node:fs/promises')).readFile(receiptPath, 'utf8'));
  const silentlySwapped = configuredModelFromSource(
    'const DIFFUSIONGEMMA_MODEL = "some/other-model";'
  );
  assert.notEqual(silentlySwapped, approvedModelFromReceipt(receipt));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm, symlink } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  approvedModelFromReceipt,
  configuredModelFromSource,
  checkNimModelGuard,
} from '../verification/nim-model-guard.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const model = 'nvidia/nemotron-3.5-bolt-e4b';
const source = readFileSync(path.join(repo, "pi_swarm.mjs"), "utf8");
const runtimeSha256 = createHash('sha256').update(source).digest('hex');
const validAuthorization = {
  schemaVersion: 1,
  approvedModel: model,
  decision: 'AUTHORIZED',
  status: 'ACTIVE',
  authorizedAt: '2026-11-27T01:15:00Z',
  authorizedBy: 'user instruction',
  fromModel: 'google/diffusiongemma-26b-a4b-it',
  runtimeSha256,
};
const validReceipt = {
  approvedModel: model,
  status: 'ACTIVE',
  substitution: { from: 'google/diffusiongemma-26b-a4b-it', to: model, decidedAt: validAuthorization.authorizedAt,
    authorizedBy: validAuthorization.authorizedBy },
};

async function guard({ authorization = validAuthorization, receipt = validReceipt, runtime = source } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'nim-guard-test-'));
  try {
    const runtimePath = path.join(dir, 'runtime.mjs');
    const receiptPath = path.join(dir, 'receipt.json');
    const authorizationPath = path.join(dir, 'authorization.json');
    await writeFile(runtimePath, runtime);
    await symlink(path.join(repo, "verification"), path.join(dir, "verification"), "dir");
    await writeFile(receiptPath, JSON.stringify(receipt));
    await writeFile(authorizationPath, JSON.stringify(authorization));
    return await checkNimModelGuard({ runtimePath, receiptPath, authorizationPath });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('approved and configured models are parsed from their sources', () => {
  assert.equal(approvedModelFromReceipt({ approvedModel: 'x/y' }), 'x/y');
  assert.equal(configuredModelFromSource('const DIFFUSIONGEMMA_MODEL = "a/b";'), 'a/b');
});

test('a matching active authorization receipt bound to the runtime passes', async () => {
  const result = await guard();
  assert.equal(result.ok, true);
  assert.equal(result.configured, model);
  assert.equal(result.status, 'ACTIVE');
});

test('the committed authorization receipt matches the repository runtime', async () => {
  const result = await checkNimModelGuard({
    runtimePath: new URL('../pi_swarm.mjs', import.meta.url).pathname,
    receiptPath: new URL('../verification/nim-model-receipt.json', import.meta.url).pathname,
    authorizationPath: new URL('../verification/nim-model-authorization.json', import.meta.url).pathname,
  });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.configured, model);
});

test('the old end-of-life model remains recorded as the substitution source', async () => {
  const receipt = JSON.parse(await (await import('node:fs/promises')).readFile(
    new URL('../verification/nim-model-receipt.json', import.meta.url), 'utf8'));
  assert.equal(receipt.substitution.from, 'google/diffusiongemma-26b-a4b-it');
  assert.equal(receipt.substitution.fromStatus, 'END_OF_LIFE');
});

test('the runtime model parser ignores comments and string literals', () => {
  const spoofed = `// const DIFFUSIONGEMMA_MODEL = "nvidia/approved-model";\n`
    + 'const note = "const DIFFUSIONGEMMA_MODEL = \\"nvidia/approved-model\\";";\n'
    + 'const DIFFUSIONGEMMA_MODEL = "nvidia/real-model";\n';
  assert.equal(configuredModelFromSource(spoofed), 'nvidia/real-model');
});

test('authorization provenance must match the model receipt', async () => {
  const invalid = [
    { ...validAuthorization, authorizedAt: undefined },
    { ...validAuthorization, authorizedAt: 'not-a-date' },
    { ...validAuthorization, authorizedAt: '2999-01-01T00:00:00Z' },
    { ...validAuthorization, authorizedBy: '' },
    { ...validAuthorization, fromModel: 'nvidia/other-model' },
  ];
  for (const authorization of invalid) assert.equal((await guard({ authorization })).ok, false);
  const mismatched = { ...validReceipt, substitution: { ...validReceipt.substitution, to: 'nvidia/other-model' } };
  assert.equal((await guard({ receipt: mismatched })).ok, false);
});

test('a runtime model different from the approved receipt fails', async () => {
  const result = await guard({ runtime: source.replaceAll(model, "nvidia/other-model") });
  assert.equal(result.ok, false);
  assert.match(result.reason, /differs/i);
});

test('the guard observes the model written by the real configuration path', async () => {
  const mutated = source.replace("id: DIFFUSIONGEMMA_MODEL", 'id: "nvidia/unapproved-model"')
    .replace("process.env.PI_MODEL = DIFFUSIONGEMMA_MODEL", 'process.env.PI_MODEL = "nvidia/unapproved-model"');
  const authorization = { ...validAuthorization,
    runtimeSha256: createHash('sha256').update(mutated).digest('hex') };
  const result = await guard({ runtime: mutated, authorization });
  assert.equal(result.ok, false);
  assert.match(result.reason, /differs/i);
});

test('the guard validates the selected PI_MODEL, not only the first configured model', async () => {
  const mutated = source.replace("process.env.PI_MODEL = DIFFUSIONGEMMA_MODEL",
    'process.env.PI_MODEL = "nvidia/unapproved-model"');
  const authorization = { ...validAuthorization,
    runtimeSha256: createHash('sha256').update(mutated).digest('hex') };
  const result = await guard({ runtime: mutated, authorization });
  assert.equal(result.ok, false);
});

test('authorizer and source-model provenance must match the receipt', async () => {
  const wrongAuthorizer = { ...validReceipt,
    substitution: { ...validReceipt.substitution, authorizedBy: 'different actor' } };
  assert.equal((await guard({ receipt: wrongAuthorizer })).ok, false);
  const missingSource = { ...validReceipt,
    substitution: { ...validReceipt.substitution, from: undefined } };
  const authorization = { ...validAuthorization, fromModel: undefined };
  assert.equal((await guard({ receipt: missingSource, authorization })).ok, false);
});

test('a missing or non-authorized decision fails', async () => {
  for (const decision of [undefined, 'REJECTED', 'PENDING', 'authorized']) {
    const authorization = { ...validAuthorization, decision };
    const result = await guard({ authorization });
    assert.equal(result.ok, false, String(decision));
  }
});

test('an authorization for another model fails', async () => {
  const result = await guard({ authorization: { ...validAuthorization, approvedModel: 'nvidia/other-model' } });
  assert.equal(result.ok, false);
  assert.match(result.reason, /model/i);
});

test('an authorization bound to another runtime hash fails', async () => {
  const result = await guard({ authorization: { ...validAuthorization, runtimeSha256: '0'.repeat(64) } });
  assert.equal(result.ok, false);
  assert.match(result.reason, /runtime/i);
});

test('an inactive receipt or authorization fails', async () => {
  assert.equal((await guard({ receipt: { approvedModel: model, status: 'INACTIVE' } })).ok, false);
  assert.equal((await guard({ authorization: { ...validAuthorization, status: 'INACTIVE' } })).ok, false);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileManifest, manifestAllowsAcceptance, ManifestError } from '../verification/phase4-manifest.mjs';
import { groundedSupport, invalidate, acceptanceFenced } from '../verification/phase4-justification.mjs';

const contract = { originalRequestRef: 'request-1' };
const authority = {
  authorised: true,
  candidateManifestHash: 'c1',
  protocolVersion: 'p1',
  environmentVersion: 'e1',
  dependencyVersions: { d1: 'v1' },
  intent: 'verify',
  requiredCriteria: [
    { id: 'C1', observable: true, owner: 'authority' },
    { id: 'C2', observable: true, owner: 'authority' },
  ],
};

test('required criteria come from authority, not the producer', () => {
  const manifest = compileManifest({ contract, authority, producerCriteria: ['C3'] });
  assert.deepEqual([...manifest.required], ['C1', 'C2']);
  assert.deepEqual([...manifest.producerSuggestions], ['C3']);
  assert.ok(manifestAllowsAcceptance(manifest));
});

test('empty authoritative mapping, duplicate ids and unresolved criteria reject acceptance', () => {
  assert.throws(() => compileManifest({ contract, authority: { ...authority, requiredCriteria: [] } }), ManifestError);
  assert.throws(() => compileManifest({
    contract,
    authority: { ...authority, requiredCriteria: [authority.requiredCriteria[0], { ...authority.requiredCriteria[0] }] },
  }), /duplicate criterion id/);
  const unresolved = compileManifest({
    contract,
    authority: { ...authority, requiredCriteria: [{ id: 'C9', owner: null, observable: false }] },
  });
  assert.deepEqual([...unresolved.unresolved], ['C9']);
  assert.equal(manifestAllowsAcceptance(unresolved), false);
});

function snapshot() {
  const evidence = new Map([
    ['E1', { id: 'E1', current: true }],
    ['E2', { id: 'E2', current: true }],
  ]);
  const claims = new Map([
    ['C1', { id: 'C1', premises: ['E1'], inferenceRule: 'direct', current: true }],
    ['C2', { id: 'C2', premises: ['C1'], inferenceRule: 'transitive', current: true }],
    ['CYCLE', { id: 'CYCLE', premises: ['CYCLE2'], inferenceRule: 'circular', current: true }],
    ['CYCLE2', { id: 'CYCLE2', premises: ['CYCLE'], inferenceRule: 'circular', current: true }],
  ]);
  return { evidence, claims, approvedRoots: ['E1', 'E2'] };
}

test('least grounded fixed point rejects unsupported cycles', () => {
  const grounded = groundedSupport(snapshot());
  assert.ok(grounded.has('E1'));
  assert.ok(grounded.has('C1'));
  assert.ok(grounded.has('C2'));
  assert.equal(grounded.has('CYCLE'), false);
  assert.equal(grounded.has('CYCLE2'), false);
});

test('empty premises and stale seed labels cannot establish grounding', () => {
  const s = snapshot();
  s.claims.set('EMPTY', { id: 'EMPTY', premises: [], inferenceRule: 'assert', current: true });
  s.claims.set('STALE', { id: 'STALE', premises: ['E1'], inferenceRule: 'direct', current: false });
  s.approvedRoots.push('STALE');
  const grounded = groundedSupport(s);
  assert.equal(grounded.has('EMPTY'), false);
  assert.equal(grounded.has('STALE'), false);
});

test('invalidating the last root dirties its closure and fences acceptance', () => {
  const s = snapshot();
  s.approvedRoots = ['E1'];
  s.claims.delete('C2');
  const event = { id: 'evt-1', authoritative: true };
  const result = invalidate({ snapshot: s, ref: 'E1', reason: 'superseded', trustedEvent: event, epoch: 7 });
  assert.ok(result.dirty.includes('E1'));
  assert.ok(result.dirty.includes('C1'));
  assert.equal(acceptanceFenced(s), true);
  assert.equal(groundedSupport(s).has('C1'), false);
});

test('invalidation without a trusted event or with a stale root fails closed', () => {
  const s = snapshot();
  assert.throws(() => invalidate({ snapshot: s, ref: 'E1', reason: 'x', trustedEvent: null, epoch: 1 }), /trusted event/);
  assert.throws(() => invalidate({ snapshot: s, ref: 'missing', reason: 'x', trustedEvent: { authoritative: true, id: 'e' }, epoch: 1 }), /unknown evidence ref/);
});

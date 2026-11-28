import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ExposureRegistry,
  ExperienceStore,
  taskIdentity,
} from '../verification/phase4-learning-isolation.mjs';

test('sealed access is denied until exposure is committed first', () => {
  const registry = new ExposureRegistry();
  assert.throws(
    () => registry.sealTask({ cohort: 'CONFIRMATION', family: 'f1', taskId: 't1', taskText: 'solve x', policyVersion: 'p1', operationId: 'op-2' }),
    /no exposure/
  );
  registry.commitExposure({
    cohort: 'CONFIRMATION', family: 'f1', taskIds: ['solve x'],
    policyVersion: 'p1', memorySnapshotHash: 'mem-1', operationId: 'op-1',
  });
  const sealed = registry.sealTask({ cohort: 'CONFIRMATION', family: 'f1', taskId: 't1', taskText: 'solve x', policyVersion: 'p1', operationId: 'op-2' });
  assert.equal(sealed.cohort, 'CONFIRMATION');
});

test('sealed access rejects a policy version that differs from the exposure', () => {
  const registry = new ExposureRegistry();
  registry.commitExposure({
    cohort: 'SELECTION', family: 'f2', taskIds: ['t2'],
    policyVersion: 'p1', memorySnapshotHash: 'mem-1', operationId: 'op-1',
  });
  assert.throws(
    () => registry.sealTask({ cohort: 'SELECTION', family: 'f2', taskId: 't2', taskText: 'solve y', policyVersion: 'p2', operationId: 'op-2' }),
    /policy version differs/
  );
});

test('development and selection cohorts cannot be reused as fresh confirmation', () => {
  const registry = new ExposureRegistry();
  registry.commitExposure({ cohort: 'DEVELOPMENT', family: 'f3', taskIds: [], policyVersion: 'p1', memorySnapshotHash: 'm', operationId: 'op-1' });
  registry.commitExposure({ cohort: 'FINAL_AUDIT', family: 'f4', taskIds: [], policyVersion: 'p1', memorySnapshotHash: 'm', operationId: 'op-2' });
  assert.equal(registry.freshConfirmation({ cohort: 'DEVELOPMENT', family: 'f3', policyVersion: 'p1' }), false);
  assert.equal(registry.freshConfirmation({ cohort: 'FINAL_AUDIT', family: 'f4', policyVersion: 'p1' }), true);
});

test('each evaluation arm keeps a separate experience store', () => {
  const incumbent = new ExperienceStore('arm/incumbent');
  const candidate = new ExperienceStore('arm/candidate');
  incumbent.record({ cohort: 'DEVELOPMENT', family: 'f5', taskText: 'own task', lesson: 'incumbent lesson' });
  assert.deepEqual(candidate.retrieve({ cohort: 'DEVELOPMENT', family: 'f5', taskText: 'own task' }), []);
  assert.notEqual(incumbent.exportSnapshot().root, candidate.exportSnapshot().root);
});

test('same-task retrieval excludes whitespace and case variants of its own lesson', () => {
  const store = new ExperienceStore('arm/dev');
  const text = '# Merge overlapping intervals\nReturn merged intervals.';
  store.record({ cohort: 'DEVELOPMENT', family: 'f6', taskText: text, lesson: 'sort by start' });
  assert.deepEqual(store.retrieve({ cohort: 'DEVELOPMENT', family: 'f6', taskText: text }), []);
  assert.deepEqual(store.retrieve({ cohort: 'DEVELOPMENT', family: 'f6', taskText: `${text}\n` }), []);
  assert.deepEqual(store.retrieve({ cohort: 'DEVELOPMENT', family: 'f6', taskText: text.toUpperCase() }), []);
  assert.equal(taskIdentity(text), taskIdentity(`${text}   `));
});

test('a lesson from another family is not retrievable in a sealed family', () => {
  const store = new ExperienceStore('arm/dev');
  store.record({ cohort: 'DEVELOPMENT', family: 'dev-family', taskText: 't', lesson: 'dev lesson' });
  assert.deepEqual(store.retrieve({ cohort: 'FINAL_AUDIT', family: 'sealed-family', taskText: 't' }), []);
});

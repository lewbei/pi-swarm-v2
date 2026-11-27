// Phase 4 P08 prototype: policy evaluation isolation and exposure registry.
// Verification artifact, not production code. Exposure is committed before a
// sealed task or outcome can be accessed.

import { createHash } from 'node:crypto';

export const COHORTS = Object.freeze(['DEVELOPMENT', 'SELECTION', 'CONFIRMATION', 'FINAL_AUDIT']);

export function taskIdentity(text) {
  const normalised = String(text).trim().replace(/\s+/g, ' ').toLowerCase();
  return createHash('sha256').update(normalised).digest('hex');
}

export class ExposureRegistry {
  constructor(snapshot = null) {
    this.exposures = new Map(snapshot ? Object.entries(snapshot.exposures) : []);
    this.sealed = new Map(snapshot ? Object.entries(snapshot.sealed) : []);
  }

  commitExposure({ cohort, family, taskIds, policyVersion, memorySnapshotHash, operationId }) {
    if (!COHORTS.includes(cohort)) throw new Error(`unknown cohort ${cohort}`);
    const key = `${cohort}:${family}`;
    const record = {
      key, cohort, family,
      taskIds: [...taskIds].map(taskIdentity),
      policyVersion, memorySnapshotHash, operationId,
      committedAt: operationId,
    };
    this.exposures.set(key, record);
    return record;
  }

  // Sealed access is denied unless an exposure for this exact cohort, family
  // and policy version was committed earlier.
  sealTask({ cohort, family, taskId, taskText, policyVersion, operationId }) {
    const exposure = this.exposures.get(`${cohort}:${family}`);
    if (!exposure) throw new Error(`sealed access denied: no exposure for ${cohort}:${family}`);
    if (exposure.policyVersion !== policyVersion) throw new Error('sealed access denied: policy version differs from exposure');
    if (exposure.committedAt >= operationId) throw new Error('sealed access denied: exposure not committed first');
    if (!exposure.taskIds.includes(taskIdentity(taskText ?? taskId))) {
      throw new Error('sealed access denied: task not in exposed roster');
    }
    const key = `${cohort}:${family}:${taskIdentity(taskText ?? taskId)}`;
    this.sealed.set(key, { key, cohort, family, taskId, operationId });
    return this.sealed.get(key);
  }

  // One confirmation campaign per sealed family: a previously exposed cohort
  // cannot be reused as fresh confirmation evidence.
  freshConfirmation({ cohort, family, policyVersion }) {
    const exposure = this.exposures.get(`${cohort}:${family}`);
    if (!exposure) return false;
    if (['DEVELOPMENT', 'SELECTION'].includes(cohort)) return false;
    return exposure.policyVersion === policyVersion;
  }

  snapshot() {
    return {
      exposures: Object.fromEntries(this.exposures),
      sealed: Object.fromEntries(this.sealed),
    };
  }
}

export class ExperienceStore {
  constructor(root) {
    this.root = root;
    this.index = new Map();
  }

  record({ cohort, family, taskText, lesson }) {
    const key = `${cohort}:${family}`;
    if (!this.index.has(key)) this.index.set(key, []);
    this.index.get(key).push({ id: taskIdentity(taskText), lesson });
  }

  retrieve({ cohort, family, taskText }) {
    const rows = this.index.get(`${cohort}:${family}`) ?? [];
    const id = taskIdentity(taskText);
    return rows.filter((row) => row.id !== id);
  }

  exportSnapshot() {
    return { root: this.root, index: Object.fromEntries(this.index) };
  }
}

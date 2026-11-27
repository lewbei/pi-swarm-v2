// Phase 3 lease/fencing prototype. Verification artifact, not production code.
// A monotone generation is the only authority to mutate a resource or commit a
// task result; identity alone never grants authority.

export const TASK_STATES = Object.freeze({
  PROPOSED: 'PROPOSED',
  ACCEPTED: 'ACCEPTED',
  RUNNING: 'RUNNING',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
});

const TRANSITIONS = Object.freeze({
  PROPOSED: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['RUNNING', 'CANCELLED'],
  RUNNING: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
});

export class FenceError extends Error {
  constructor(reason) {
    super(reason);
    this.name = 'FenceError';
  }
}

export class LeaseTable {
  constructor(snapshot = null) {
    this.entries = new Map(snapshot ? Object.entries(snapshot.entries) : []);
    this.tasks = new Map(snapshot ? Object.entries(snapshot.tasks) : []);
  }

  current(resource) {
    return this.entries.get(resource) ?? null;
  }

  acquire(resource, owner) {
    const prior = this.current(resource);
    const generation = (prior?.generation ?? 0) + 1;
    const entry = { owner, generation, state: 'ACTIVE' };
    this.entries.set(resource, entry);
    return entry;
  }

  assertCurrent(resource, owner, generation, action) {
    const entry = this.current(resource);
    if (!entry) throw new FenceError(`${action}: no lease on ${resource}`);
    if (entry.state !== 'ACTIVE') throw new FenceError(`${action}: lease ${resource} is ${entry.state}`);
    if (entry.owner !== owner) throw new FenceError(`${action}: owner mismatch on ${resource}`);
    if (entry.generation !== generation) throw new FenceError(`${action}: stale generation on ${resource}`);
    return entry;
  }

  renew(resource, owner, generation) {
    return this.assertCurrent(resource, owner, generation, 'renew');
  }

  release(resource, owner, generation) {
    const entry = this.assertCurrent(resource, owner, generation, 'release');
    entry.state = 'RELEASED';
    return entry;
  }

  fence(resource, reason = 'superseded') {
    const entry = this.current(resource);
    if (!entry) return null;
    entry.state = 'FENCED';
    entry.reason = reason;
    return entry;
  }

  task(taskId, resource, owner, generation) {
    this.assertCurrent(resource, owner, generation, `task ${taskId}`);
    this.tasks.set(taskId, { resource, owner, generation, state: TASK_STATES.PROPOSED });
    return this.tasks.get(taskId);
  }

  transition(taskId, next, resource, owner, generation) {
    const record = this.tasks.get(taskId);
    if (!record) throw new FenceError(`transition: unknown task ${taskId}`);
    this.assertCurrent(resource, owner, generation, `transition ${taskId}`);
    if (!TRANSITIONS[record.state].includes(next)) {
      throw new FenceError(`transition: ${record.state} -> ${next} is not allowed`);
    }
    record.state = next;
    return record;
  }

  commit(taskId, resource, owner, generation) {
    const record = this.transition(taskId, TASK_STATES.COMPLETED, resource, owner, generation);
    return record;
  }

  snapshot() {
    return {
      entries: Object.fromEntries(this.entries),
      tasks: Object.fromEntries(this.tasks),
    };
  }
}

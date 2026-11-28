import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LeaseTable, FenceError, TASK_STATES } from '../verification/phase3-lease.mjs';

test('monotone generation survives identity regeneration and blocks stale writes', () => {
  const leases = new LeaseTable();
  const first = leases.acquire('branch-1', 'agent-A');
  assert.equal(first.generation, 1);

  leases.task('t1', 'branch-1', 'agent-A', first.generation);
  leases.transition('t1', TASK_STATES.ACCEPTED, 'branch-1', 'agent-A', 1);
  leases.transition('t1', TASK_STATES.RUNNING, 'branch-1', 'agent-A', 1);

  const second = leases.acquire('branch-1', 'agent-A');
  assert.equal(second.generation, 2);
  assert.throws(
    () => leases.commit('t1', 'branch-1', 'agent-A', 1),
    (e) => e instanceof FenceError && /stale generation/.test(e.message)
  );
  assert.equal(leases.tasks.get('t1').state, TASK_STATES.RUNNING);
});

test('fenced holder cannot commit and a late reply is rejected', () => {
  const leases = new LeaseTable();
  const lease = leases.acquire('branch-2', 'agent-B');
  leases.task('t2', 'branch-2', 'agent-B', lease.generation);
  leases.fence('branch-2', 'superseded');
  assert.throws(
    () => leases.commit('t2', 'branch-2', 'agent-B', lease.generation),
    (e) => e instanceof FenceError && /is FENCED/.test(e.message)
  );
});

test('current generation can commit after restart from a snapshot', () => {
  const leases = new LeaseTable();
  const lease = leases.acquire('branch-3', 'agent-C');
  leases.task('t3', 'branch-3', 'agent-C', lease.generation);
  leases.transition('t3', TASK_STATES.ACCEPTED, 'branch-3', 'agent-C', lease.generation);
  leases.transition('t3', TASK_STATES.RUNNING, 'branch-3', 'agent-C', lease.generation);

  const restarted = new LeaseTable(leases.snapshot());
  const committed = restarted.commit('t3', 'branch-3', 'agent-C', lease.generation);
  assert.equal(committed.state, TASK_STATES.COMPLETED);
  assert.throws(
    () => restarted.transition('t3', TASK_STATES.RUNNING, 'branch-3', 'agent-C', lease.generation),
    /not allowed/
  );
});

test('task transition table rejects an illegal skip', () => {
  const leases = new LeaseTable();
  const lease = leases.acquire('branch-4', 'agent-D');
  leases.task('t4', 'branch-4', 'agent-D', lease.generation);
  assert.throws(
    () => leases.transition('t4', TASK_STATES.COMPLETED, 'branch-4', 'agent-D', lease.generation),
    /PROPOSED -> COMPLETED is not allowed/
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openDurableStore,
  consumeEvent,
  CrashInjection,
  pendingOutbox,
  markDispatched,
  stateSnapshot,
  digest,
} from '../verification/phase3-durable-store.mjs';

const increment = (payload) => [{ key: payload, value: '1', version: 1 }];

function withDb(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'aaci-phase3-'));
  const path = join(dir, 'store.sqlite');
  const db = openDurableStore(path);
  try {
    return fn({ db, path, dir, reopen: () => openDurableStore(path) });
  } finally {
    try { db.close(); } catch { /* already closed by a crash test */ }
    rmSync(dir, { recursive: true, force: true });
  }
}

test('consumed event, state effect and outbox entry commit at one serialisation point', () => {
  withDb(({ db }) => {
    const result = consumeEvent(db, {
      eventId: 'e1',
      payload: 'counter',
      reducer: increment,
      outbox: [{ id: 'm1', payload: 'notify' }],
    });
    assert.deepEqual(result, { applied: true, reason: 'committed' });
    assert.equal(db.prepare('SELECT count(*) AS n FROM events').get().n, 1);
    assert.equal(stateSnapshot(db).counter.version, 1);
    assert.deepEqual(pendingOutbox(db).map((m) => m.id), ['m1']);
  });
});

test('crash before commit leaves no trace and replay applies exactly once', () => {
  withDb(({ db, reopen }) => {
    assert.throws(
      () => consumeEvent(db, {
        eventId: 'e2', payload: 'counter', reducer: increment,
        outbox: [{ id: 'm2', payload: 'notify' }], crashAt: 'before_commit',
      }),
      CrashInjection
    );
    db.close();
    const recovered = reopen();
    assert.equal(recovered.prepare('SELECT count(*) AS n FROM events').get().n, 0);
    assert.deepEqual(stateSnapshot(recovered), {});
    assert.deepEqual(pendingOutbox(recovered), []);

    const replay = consumeEvent(recovered, {
      eventId: 'e2', payload: 'counter', reducer: increment,
      outbox: [{ id: 'm2', payload: 'notify' }],
    });
    assert.equal(replay.applied, true);
    assert.equal(stateSnapshot(recovered).counter.version, 1);
    assert.deepEqual(pendingOutbox(recovered).map((m) => m.id), ['m2']);
    recovered.close();
  });
});

test('crash after commit before ack leaves no duplicate on replay', () => {
  withDb(({ db, reopen }) => {
    assert.throws(
      () => consumeEvent(db, {
        eventId: 'e3', payload: 'counter', reducer: increment,
        outbox: [{ id: 'm3', payload: 'notify' }], crashAt: 'after_commit_before_ack',
      }),
      CrashInjection
    );
    db.close();
    const recovered = reopen();
    assert.equal(recovered.prepare('SELECT count(*) AS n FROM events').get().n, 1);
    assert.equal(stateSnapshot(recovered).counter.version, 1);
    assert.deepEqual(pendingOutbox(recovered).map((m) => m.id), ['m3']);

    const replay = consumeEvent(recovered, {
      eventId: 'e3', payload: 'counter', reducer: increment,
      outbox: [{ id: 'm3', payload: 'notify' }],
    });
    assert.deepEqual(replay, { applied: false, reason: 'already_consumed' });
    assert.equal(stateSnapshot(recovered).counter.version, 1);
    assert.equal(recovered.prepare('SELECT count(*) AS n FROM outbox').get().n, 1);
    recovered.close();
  });
});

test('duplicate payload is a no-op and a conflicting payload is rejected', () => {
  withDb(({ db }) => {
    consumeEvent(db, { eventId: 'e4', payload: 'counter', reducer: increment });
    const dup = consumeEvent(db, { eventId: 'e4', payload: 'counter', reducer: increment });
    assert.equal(dup.applied, false);
    assert.equal(stateSnapshot(db).counter.version, 1);
    assert.throws(
      () => consumeEvent(db, { eventId: 'e4', payload: 'other', reducer: increment }),
      /digest mismatch/
    );
  });
});

test('reordered commutative events converge to the same state', () => {
  const reduce = (payload) => [{ key: `part-${payload}`, value: payload, version: 1 }];
  const sum = (db) => Object.values(stateSnapshot(db)).reduce((n, r) => n + Number(r.value), 0);

  withDb(({ db }) => {
    consumeEvent(db, { eventId: 'a', payload: '2', reducer: reduce });
    consumeEvent(db, { eventId: 'b', payload: '3', reducer: reduce });
    assert.equal(sum(db), 5);
  });
  withDb(({ db }) => {
    consumeEvent(db, { eventId: 'b', payload: '3', reducer: reduce });
    consumeEvent(db, { eventId: 'a', payload: '2', reducer: reduce });
    assert.equal(sum(db), 5);
  });
});

test('outbox dispatch is tracked once per message', () => {
  withDb(({ db }) => {
    consumeEvent(db, {
      eventId: 'e5', payload: 'counter', reducer: increment,
      outbox: [{ id: 'x', payload: 'first' }, { id: 'y', payload: 'second' }],
    });
    assert.deepEqual(pendingOutbox(db).map((m) => m.id), ['x', 'y']);
    markDispatched(db, 'x');
    assert.deepEqual(pendingOutbox(db).map((m) => m.id), ['y']);
    assert.equal(digest('counter'), digest('counter'));
  });
});

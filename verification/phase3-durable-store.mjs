// Phase 3 persistence prototype: one serialisation point for consumed event,
// state effects and outbox entries. Verification artifact, not production code.
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';

export const SCHEMA = `
  CREATE TABLE IF NOT EXISTS events (
    event_id TEXT PRIMARY KEY,
    payload_digest TEXT NOT NULL,
    consumed_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS outbox (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    payload TEXT NOT NULL,
    dispatched INTEGER NOT NULL DEFAULT 0
  );
`;

export class CrashInjection extends Error {
  constructor(point) {
    super(`crash injection: ${point}`);
    this.name = 'CrashInjection';
    this.point = point;
  }
}

export function openDurableStore(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

export function digest(payload) {
  return createHash('sha256').update(payload).digest('hex');
}

// A crash is simulated by throwing at a named point after BEGIN IMMEDIATE.
// SQLite rolls back an uncommitted transaction when the handle is reopened,
// which is the same durable state a process death would leave on disk.
export function consumeEvent(db, { eventId, payload, reducer, outbox = [], crashAt = null }) {
  const prior = db.prepare('SELECT payload_digest FROM events WHERE event_id = ?').get(eventId);
  if (prior) {
    if (prior.payload_digest !== digest(payload)) {
      throw new Error(`payload digest mismatch for consumed event ${eventId}`);
    }
    return { applied: false, reason: 'already_consumed' };
  }

  const effects = reducer(payload);
  if (!Array.isArray(effects)) throw new Error('reducer must return an array of state writes');

  db.exec('BEGIN IMMEDIATE');
  try {
    if (crashAt === 'before_commit') throw new CrashInjection(crashAt);

    const write = db.prepare(
      'INSERT INTO state(key, value, version) VALUES(?, ?, 1) ' +
      'ON CONFLICT(key) DO UPDATE SET value = excluded.value, version = state.version + 1'
    );
    for (const effect of effects) {
      write.run(effect.key, effect.value);
    }

    const enqueue = db.prepare(
      'INSERT OR IGNORE INTO outbox(id, event_id, payload, dispatched) VALUES(?, ?, ?, 0)'
    );
    for (const message of outbox) {
      enqueue.run(message.id, eventId, message.payload);
    }

    db.prepare(
      'INSERT INTO events(event_id, payload_digest, consumed_at) VALUES(?, ?, ?)'
    ).run(eventId, digest(payload), new Date().toISOString());

    db.exec('COMMIT');

    if (crashAt === 'after_commit_before_ack') throw new CrashInjection(crashAt);
    return { applied: true, reason: 'committed' };
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* no active transaction */ }
    throw error;
  }
}

export function pendingOutbox(db) {
  return db.prepare('SELECT id, event_id, payload FROM outbox WHERE dispatched = 0 ORDER BY id').all();
}

export function markDispatched(db, id) {
  db.prepare('UPDATE outbox SET dispatched = 1 WHERE id = ?').run(id);
}

export function stateSnapshot(db) {
  const rows = db.prepare('SELECT key, value, version FROM state ORDER BY key').all();
  return Object.fromEntries(rows.map((row) => [row.key, { value: row.value, version: row.version }]));
}

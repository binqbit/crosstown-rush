import { DatabaseSync } from 'node:sqlite';
import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';

// JSON records carry immutable maps and per-account action logs. Indexes follow
// Redis sorted-set ordering so pagination and tie handling are identical locally.
export function createLocalStore(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS members (
      collection TEXT NOT NULL, member TEXT NOT NULL, score REAL NOT NULL,
      PRIMARY KEY (collection, member)
    );
    CREATE INDEX IF NOT EXISTS members_by_score ON members(collection, score, member);
  `);
  const read = db.prepare('SELECT value FROM records WHERE id = ?');
  const save = db.prepare('INSERT INTO records VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value=excluded.value');
  const drop = db.prepare('DELETE FROM records WHERE id = ?');
  const add = db.prepare('INSERT INTO members VALUES (?, ?, ?) ON CONFLICT(collection,member) DO UPDATE SET score=excluded.score');
  const rem = db.prepare('DELETE FROM members WHERE collection = ? AND member = ?');
  const page = db.prepare('SELECT member,score FROM members WHERE collection = ? ORDER BY score,member LIMIT ? OFFSET ?');
  const lex = db.prepare('SELECT member FROM members WHERE collection = ? AND member > ? ORDER BY member LIMIT ?');
  const count = db.prepare('SELECT COUNT(*) AS n FROM members WHERE collection = ?');
  const bins = db.prepare('SELECT -score AS points, COUNT(*) AS count FROM members WHERE collection = ? GROUP BY score');
  function get(key) {
    const item = read.get(key);
    return item ? JSON.parse(item.value) : null;
  }
  return {
    get, many: (keys) => keys.map(get),
    page: (key, offset, size) => page.all(key, size, offset),
    after: (key, cursor, size) => lex.all(key, cursor ?? '', size).map(({member}) => member),
    count: (key) => count.get(key).n,
    distribution: (key) => bins.all(key),
    atomic(keys, decide) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const update = decide(keys.map(get));
        for (const [key, value] of update.set ?? []) save.run(key, JSON.stringify(value));
        for (const key of update.del ?? []) drop.run(key);
        for (const [key, member, score] of update.add ?? []) add.run(key, member, score);
        for (const [key, member] of update.rem ?? []) rem.run(key, member);
        db.exec('COMMIT');
        return update.result;
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* retain the original failure if SQLite already rolled back */ }
        throw error;
      }
    },
    close: () => db.close(),
  };
}

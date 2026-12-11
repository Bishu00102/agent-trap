// A minimal stand-in for Cloudflare's D1 binding, backed by node:sqlite, so
// D1Store is tested with real SQL. Returns null where node:sqlite is missing.
import { readFileSync } from 'node:fs';

export async function fakeD1(schemaPath) {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    return null;
  }
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(schemaPath, 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    async run() {
      db.prepare(sql).run(...args);
      return { success: true };
    },
    async first() {
      return db.prepare(sql).get(...args) ?? null;
    },
    async all() {
      return { results: db.prepare(sql).all(...args) };
    },
  });
  return { prepare: (sql) => stmt(sql) };
}

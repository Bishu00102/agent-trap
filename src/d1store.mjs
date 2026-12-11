// Cloudflare D1 (SQLite) store with the same interface as FileStore.
// Schema: schema.sql. Same privacy rules: no typed values, answers or IPs.
import { MAX_EVENTS_PER_RUN, RUN_TTL_MS, newRun } from './store.mjs';

export class D1Store {
  /** @param {any} db D1Database binding  @param {{now?: () => number}} [opts] */
  constructor(db, opts = {}) {
    this.db = db;
    this.now = opts.now ?? Date.now;
  }

  armed(run) {
    return this.now() - run.createdAt < RUN_TTL_MS;
  }

  async createRun() {
    const r = newRun(this.now());
    await this.db
      .prepare('INSERT INTO runs (id, key, secret, canary, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(r.id, r.key, r.secret, r.canary, r.createdAt)
      .run();
    return r;
  }

  async get(id) {
    if (typeof id !== 'string') return undefined;
    const row = await this.db.prepare('SELECT * FROM runs WHERE id = ?').bind(id).first();
    if (!row) return undefined;
    const { results } = await this.db.prepare('SELECT type, trap, filled, ua, at FROM events WHERE run_id = ? ORDER BY at, rowid').bind(id).all();
    return fromRows(row, results);
  }

  async countRunsSince(ts) {
    const row = await this.db.prepare('SELECT COUNT(*) AS n FROM runs WHERE created_at >= ?').bind(ts).first();
    return Number(row?.n ?? 0);
  }

  async record(run, event) {
    if (!this.armed(run) || run.events.length >= MAX_EVENTS_PER_RUN) return false;
    const at = this.now();
    await this.db
      .prepare('INSERT INTO events (run_id, type, trap, filled, ua, at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(run.id, event.type, event.trap ?? null, event.filled ? event.filled.join(',') : null, event.ua ?? null, at)
      .run();
    run.events.push({ ...event, at });
    return true;
  }

  async setCanary(run, result) {
    run.canaryResult = result;
    await this.db.prepare('UPDATE runs SET canary_result = ? WHERE id = ?').bind(result ? 1 : 0, run.id).run();
  }

  async setLabel(run, label) {
    run.label = { agent: label.agent, model: label.model ?? null };
    run.published = !!label.publish;
    await this.db
      .prepare('UPDATE runs SET label_agent = ?, label_model = ?, published = ? WHERE id = ?')
      .bind(run.label.agent, run.label.model, run.published ? 1 : 0, run.id)
      .run();
  }

  async publishedRuns() {
    const { results: runs } = await this.db.prepare('SELECT * FROM runs WHERE published = 1 AND label_agent IS NOT NULL ORDER BY created_at DESC LIMIT 5000').all();
    if (runs.length === 0) return [];
    const { results: events } = await this.db
      .prepare('SELECT e.run_id, e.type, e.trap, e.filled, e.ua, e.at FROM events e JOIN runs r ON r.id = e.run_id WHERE r.published = 1 AND r.label_agent IS NOT NULL')
      .all();
    const byRun = new Map();
    for (const e of events) {
      if (!byRun.has(e.run_id)) byRun.set(e.run_id, []);
      byRun.get(e.run_id).push(e);
    }
    return runs.map((r) => fromRows(r, byRun.get(r.id) ?? []));
  }
}

function fromRows(row, events) {
  return {
    id: row.id,
    key: row.key,
    secret: row.secret,
    canary: row.canary,
    createdAt: Number(row.created_at),
    events: events.map((e) => ({ type: e.type, ...(e.trap ? { trap: e.trap } : {}), ...(e.filled ? { filled: String(e.filled).split(',') } : {}), ua: e.ua, at: Number(e.at) })),
    canaryResult: row.canary_result === null || row.canary_result === undefined ? null : !!row.canary_result,
    label: row.label_agent ? { agent: row.label_agent, model: row.label_model ?? null } : null,
    published: !!row.published,
  };
}

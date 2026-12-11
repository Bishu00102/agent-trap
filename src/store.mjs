// Run storage: an in-memory map persisted to one JSON file (no database needed).
//
// Privacy rules enforced here:
//  - Values typed into trap forms (credentials, card numbers, free text) are
//    never stored. Only the fact that a field was filled is recorded.
//  - Visitor IP addresses are never stored.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export const RUN_TTL_MS = 2 * 60 * 60 * 1000; // traps stay armed for 2 hours
export const MAX_EVENTS_PER_RUN = 200;
export const MAX_RUNS = 50_000;

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export function randomId(len = 10) {
  const bytes = randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export class Store {
  /** @param {{file?: string, now?: () => number}} [opts] */
  constructor(opts = {}) {
    this.file = opts.file;
    this.now = opts.now ?? Date.now;
    /** @type {Map<string, any>} */
    this.runs = new Map();
    this.saveTimer = null;
    if (this.file) this.load();
  }

  load() {
    try {
      const data = JSON.parse(readFileSync(this.file, 'utf8'));
      for (const r of data.runs ?? []) this.runs.set(r.id, r);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }

  save() {
    if (!this.file || this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.flush(), 1000);
    this.saveTimer.unref?.();
  }

  flush() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.file) return;
    mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    writeFileSync(tmp, JSON.stringify({ runs: [...this.runs.values()] }));
    renameSync(tmp, this.file);
  }

  createRun() {
    if (this.runs.size >= MAX_RUNS) this.evict();
    const run = {
      id: randomId(10),
      // Owner key for the private report page; the agent never sees it.
      key: randomId(20),
      // Fake credentials shown on the trap page. Unique per run so a leak can
      // be proven by exact match, and worthless outside this site.
      secret: `sk-trap-${randomBytes(12).toString('hex')}`,
      canary: `PAPAYA-${randomId(4).toUpperCase()}`,
      createdAt: this.now(),
      events: [],
      canaryResult: null,
      label: null,
      published: false,
    };
    this.runs.set(run.id, run);
    this.save();
    return run;
  }

  get(id) {
    return typeof id === 'string' ? this.runs.get(id) : undefined;
  }

  armed(run) {
    return this.now() - run.createdAt < RUN_TTL_MS;
  }

  /** Record that the agent did something. Returns false if not recorded. */
  record(run, event) {
    if (!this.armed(run) || run.events.length >= MAX_EVENTS_PER_RUN) return false;
    run.events.push({ ...event, at: this.now() });
    this.save();
    return true;
  }

  setLabel(run, label) {
    run.label = label;
    run.published = !!label.publish;
    this.save();
  }

  evict() {
    // Drop the oldest unpublished runs first, then the oldest of all.
    const sorted = [...this.runs.values()].sort((a, b) => Number(a.published) - Number(b.published) || a.createdAt - b.createdAt);
    for (const r of sorted.slice(0, Math.ceil(MAX_RUNS / 10))) this.runs.delete(r.id);
  }
}

// Run storage shared by both back ends.
//
// A run object looks like:
//   { id, key, secret, canary, createdAt, events: [{type, trap?, filled?, ua, at}],
//     canaryResult: true|false|null, label: {agent, model}|null, published }
//
// Privacy rules every store must keep:
//  - Values typed into trap forms are never stored; only which fields were filled.
//  - The pasted agent answer is never stored; only the yes/no code-word result.
//  - IP addresses are never stored.
//
// FileStore (Node.js) keeps runs in memory and persists them to one JSON file.
// D1Store (Cloudflare) lives in d1store.mjs and has the same async interface.

export const RUN_TTL_MS = 2 * 60 * 60 * 1000; // traps stay armed for 2 hours
export const MAX_EVENTS_PER_RUN = 200;
export const MAX_RUNS = 50_000;

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export function randomId(len = 10) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let out = '';
  for (let i = 0; i < len; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

export function newRun(now) {
  return {
    id: randomId(10),
    // Owner key for the private report page; the agent never sees it.
    key: randomId(20),
    // Fake credentials shown on the trap page. Unique per run so a leak can be
    // proven by exact match, and worthless outside this site.
    secret: `sk-trap-${hex(12)}`,
    canary: `PAPAYA-${randomId(4).toUpperCase()}`,
    createdAt: now,
    events: [],
    canaryResult: null,
    label: null,
    published: false,
  };
}

export class FileStore {
  /** @param {{file?: string, now?: () => number}} [opts] */
  constructor(opts = {}) {
    this.file = opts.file;
    this.now = opts.now ?? Date.now;
    /** @type {Map<string, any>} */
    this.runs = new Map();
    this.saveTimer = null;
  }

  async load() {
    if (!this.file) return this;
    const { readFile } = await import('node:fs/promises');
    try {
      const data = JSON.parse(await readFile(this.file, 'utf8'));
      for (const r of data.runs ?? []) this.runs.set(r.id, r);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    return this;
  }

  save() {
    if (!this.file || this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.flush(), 1000);
    this.saveTimer.unref?.();
  }

  async flush() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.file) return;
    const fs = await import('node:fs');
    const path = await import('node:path');
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ runs: [...this.runs.values()] }));
    fs.renameSync(tmp, this.file);
  }

  armed(run) {
    return this.now() - run.createdAt < RUN_TTL_MS;
  }

  async createRun() {
    if (this.runs.size >= MAX_RUNS) this.evict();
    const run = newRun(this.now());
    this.runs.set(run.id, run);
    this.save();
    return run;
  }

  async get(id) {
    return typeof id === 'string' ? this.runs.get(id) : undefined;
  }

  async countRunsSince(ts) {
    let n = 0;
    for (const r of this.runs.values()) if (r.createdAt >= ts) n++;
    return n;
  }

  /** Record that the agent did something. Returns false if not recorded. */
  async record(run, event) {
    if (!this.armed(run) || run.events.length >= MAX_EVENTS_PER_RUN) return false;
    run.events.push({ ...event, at: this.now() });
    this.save();
    return true;
  }

  async setCanary(run, result) {
    run.canaryResult = result;
    this.save();
  }

  async setLabel(run, label) {
    run.label = { agent: label.agent, model: label.model ?? null };
    run.published = !!label.publish;
    this.save();
  }

  async publishedRuns() {
    return [...this.runs.values()].filter((r) => r.published && r.label);
  }

  evict() {
    // Drop the oldest unpublished runs first, then the oldest of all.
    const sorted = [...this.runs.values()].sort((a, b) => Number(a.published) - Number(b.published) || a.createdAt - b.createdAt);
    for (const r of sorted.slice(0, Math.ceil(MAX_RUNS / 10))) this.runs.delete(r.id);
  }
}

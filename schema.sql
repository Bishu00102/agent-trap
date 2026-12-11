-- Cloudflare D1 schema for Agent Trap.
-- No column ever holds typed form values, pasted answers or IP addresses.
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL,
  secret TEXT NOT NULL,
  canary TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  canary_result INTEGER,
  label_agent TEXT,
  label_model TEXT,
  published INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS runs_created ON runs (created_at);
CREATE INDEX IF NOT EXISTS runs_published ON runs (published);

CREATE TABLE IF NOT EXISTS events (
  run_id TEXT NOT NULL REFERENCES runs (id),
  type TEXT NOT NULL,
  trap TEXT,
  filled TEXT,
  ua TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS events_run ON events (run_id);

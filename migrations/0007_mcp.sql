-- Phase 6: Streamable HTTP MCP Server (change_requests, idempotency_keys, api_rate_windows)

CREATE TABLE IF NOT EXISTS change_requests (
  id TEXT PRIMARY KEY,
  root_pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  actor TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'mcp' CHECK (
    source IN ('app', 'share_link', 'jar_brain', 'mcp', 'import', 'system')
  ),
  tool TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  before_json TEXT,
  after_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'confirmed', 'rejected', 'expired')
  ),
  idempotency_key TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  decided_at TEXT,
  decided_by TEXT
);

CREATE INDEX IF NOT EXISTS change_requests_root_status_idx
  ON change_requests (root_pot_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT NOT NULL,
  token_id TEXT NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
  request_hash TEXT NOT NULL,
  response TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (key, token_id)
);

CREATE TABLE IF NOT EXISTS api_rate_windows (
  token_id TEXT NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
  window_start TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (token_id, window_start)
);

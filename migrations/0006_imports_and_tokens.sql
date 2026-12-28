-- Phase 5: API Tokens, Integration Imports (D1-safe brain_sources rebuild),
-- cross-upload deduplication fields on brain_facts, and merchant pot rules.

-- ---------------------------------------------------------------------------
-- 1. api_tokens (hashed bearer tokens scoped to one top jar)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  root_pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL DEFAULT '["pots:read"]',
  expires_at TEXT,
  revoked_at TEXT,
  last_used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS api_tokens_root_pot_idx
  ON api_tokens (root_pot_id);

-- ---------------------------------------------------------------------------
-- 2. D1-safe rebuild of brain_sources (without PRAGMA foreign_keys = OFF):
--    - Allow uploaded_by to be NULL for integration token pushes
--    - Add source_kind ('upload' | 'integration') and pushed_by_token_id
--    - Preserve UNIQUE (brain_id, sha256)
--    - Preserve brain_ingest_jobs (ON DELETE CASCADE) and brain_facts.source_id (ON DELETE SET NULL)
-- ---------------------------------------------------------------------------
CREATE TABLE _bak_brain_ingest_jobs AS
SELECT * FROM brain_ingest_jobs;

CREATE TABLE _bak_fact_sources (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL
);
INSERT INTO _bak_fact_sources (id, source_id)
SELECT id, source_id FROM brain_facts WHERE source_id IS NOT NULL;

CREATE TABLE brain_sources_new (
  id TEXT PRIMARY KEY,
  brain_id TEXT NOT NULL REFERENCES jar_brains(id) ON DELETE CASCADE,
  uploaded_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  source_kind TEXT NOT NULL DEFAULT 'upload' CHECK (source_kind IN ('upload', 'integration')),
  pushed_by_token_id TEXT REFERENCES api_tokens(id) ON DELETE SET NULL,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 20971520),
  sha256 TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  xai_file_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'extracting', 'ready', 'failed')),
  index_status TEXT NOT NULL DEFAULT 'pending' CHECK (index_status IN ('pending', 'ready', 'failed')),
  error TEXT,
  fact_count INTEGER NOT NULL DEFAULT 0,
  truncated INTEGER NOT NULL DEFAULT 0 CHECK (truncated IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (brain_id, sha256)
);

INSERT INTO brain_sources_new (
  id, brain_id, uploaded_by, source_kind, pushed_by_token_id,
  filename, mime, byte_size, sha256, storage_path, xai_file_id,
  status, index_status, error, fact_count, truncated, created_at
)
SELECT
  id, brain_id, uploaded_by, 'upload', NULL,
  filename, mime, byte_size, sha256, storage_path, xai_file_id,
  status, index_status, error, fact_count, truncated, created_at
FROM brain_sources;

DROP TABLE brain_sources;
ALTER TABLE brain_sources_new RENAME TO brain_sources;

CREATE INDEX IF NOT EXISTS brain_sources_brain_id_idx
  ON brain_sources (brain_id);

-- Restore child rows affected by ON DELETE CASCADE / ON DELETE SET NULL
INSERT OR IGNORE INTO brain_ingest_jobs
SELECT * FROM _bak_brain_ingest_jobs;

UPDATE brain_facts
SET source_id = (SELECT b.source_id FROM _bak_fact_sources b WHERE b.id = brain_facts.id)
WHERE id IN (SELECT id FROM _bak_fact_sources);

DROP TABLE _bak_brain_ingest_jobs;
DROP TABLE _bak_fact_sources;

-- ---------------------------------------------------------------------------
-- 3. Extend brain_facts with pending/posted state and cross-upload dedup columns
-- ---------------------------------------------------------------------------
ALTER TABLE brain_facts ADD COLUMN entry_state TEXT NOT NULL DEFAULT 'posted' CHECK (
  entry_state IN ('pending', 'posted')
);
ALTER TABLE brain_facts ADD COLUMN external_id TEXT;
ALTER TABLE brain_facts ADD COLUMN account_ref TEXT;
ALTER TABLE brain_facts ADD COLUMN duplicate_of TEXT;

CREATE INDEX IF NOT EXISTS brain_facts_external_id_idx
  ON brain_facts (brain_id, external_id)
  WHERE external_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Merchant-to-pot suggestion rules
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS merchant_pot_rules (
  id TEXT PRIMARY KEY,
  root_pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  merchant_pattern TEXT NOT NULL,
  target_pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (root_pot_id, merchant_pattern)
);

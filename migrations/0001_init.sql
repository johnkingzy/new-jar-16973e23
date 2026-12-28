-- Cloudflare D1 (SQLite) initial schema for Money Jar
-- Migrated from Supabase Postgres migrations (16 files) + Cloudflare Auth tables.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- Auth (replaces Supabase auth.users + OTP)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS auth_otp_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS auth_otp_codes_email_idx
  ON auth_otp_codes (email, created_at DESC);

-- ---------------------------------------------------------------------------
-- Core Money Jar tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pots (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  currency TEXT NOT NULL,
  currency_symbol TEXT NOT NULL,
  owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  parent_pot_id TEXT REFERENCES pots(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS pots_owner_user_id_idx
  ON pots (owner_user_id)
  WHERE owner_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS pots_parent_pot_id_idx
  ON pots (parent_pot_id);

CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  note TEXT,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (pot_id, name)
);

CREATE TABLE IF NOT EXISTS recurring_entries (
  id TEXT PRIMARY KEY,
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  note TEXT,
  frequency TEXT NOT NULL CHECK (
    frequency IN ('weekly', 'fortnightly', 'monthly', 'quarterly', 'yearly')
  ),
  next_date TEXT NOT NULL,
  end_date TEXT,
  paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS recurring_entries_pot_id_idx
  ON recurring_entries (pot_id);

CREATE INDEX IF NOT EXISTS recurring_entries_due_idx
  ON recurring_entries (next_date)
  WHERE paused = 0;

CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  amount INTEGER NOT NULL,
  person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  entry_date TEXT NOT NULL DEFAULT (date('now')),
  note TEXT,
  recurring_entry_id TEXT REFERENCES recurring_entries(id) ON DELETE SET NULL,
  transfer_pot_id TEXT REFERENCES pots(id) ON DELETE SET NULL,
  transfer_group TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS entries_pot_id_idx
  ON entries (pot_id);

CREATE INDEX IF NOT EXISTS entries_recurring_entry_id_idx
  ON entries (recurring_entry_id);

CREATE INDEX IF NOT EXISTS entries_transfer_group_idx
  ON entries (transfer_group);

CREATE TABLE IF NOT EXISTS share_links (
  id TEXT PRIMARY KEY,
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT,
  role TEXT NOT NULL CHECK (role IN ('viewer', 'editor', 'scoped_editor', 'owner')),
  allowed_person_ids TEXT NOT NULL DEFAULT '[]',
  revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS saved_jars (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  token TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('viewer', 'editor', 'scoped_editor', 'owner')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, pot_id)
);

CREATE INDEX IF NOT EXISTS saved_jars_pot_id_idx
  ON saved_jars (pot_id);

-- ---------------------------------------------------------------------------
-- Jar Brain tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS jar_brains (
  id TEXT PRIMARY KEY,
  pot_id TEXT NOT NULL UNIQUE REFERENCES pots(id) ON DELETE CASCADE,
  xai_collection_id TEXT,
  disabled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS brain_sources (
  id TEXT PRIMARY KEY,
  brain_id TEXT NOT NULL REFERENCES jar_brains(id) ON DELETE CASCADE,
  uploaded_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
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

CREATE INDEX IF NOT EXISTS brain_sources_brain_id_idx
  ON brain_sources (brain_id);

CREATE TABLE IF NOT EXISTS brain_facts (
  id TEXT PRIMARY KEY,
  brain_id TEXT NOT NULL REFERENCES jar_brains(id) ON DELETE CASCADE,
  source_id TEXT REFERENCES brain_sources(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'upload' CHECK (kind IN ('upload', 'chat')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'booking', 'booked', 'dismissed')),
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  entry_date TEXT NOT NULL,
  merchant TEXT,
  note TEXT,
  person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  target_pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  raw TEXT NOT NULL DEFAULT '{}',
  dedup_key TEXT NOT NULL,
  matched_entry_id TEXT REFERENCES entries(id) ON DELETE SET NULL,
  booked_entry_id TEXT UNIQUE REFERENCES entries(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (brain_id, dedup_key)
);

CREATE INDEX IF NOT EXISTS brain_facts_brain_status_idx
  ON brain_facts (brain_id, status, entry_date);
CREATE INDEX IF NOT EXISTS brain_facts_merchant_idx
  ON brain_facts (brain_id, merchant);
CREATE INDEX IF NOT EXISTS brain_facts_target_pot_idx
  ON brain_facts (target_pot_id);

CREATE TABLE IF NOT EXISTS brain_threads (
  id TEXT PRIMARY KEY,
  brain_id TEXT NOT NULL REFERENCES jar_brains(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT,
  title_stub INTEGER NOT NULL DEFAULT 0 CHECK (title_stub IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS brain_threads_brain_id_idx
  ON brain_threads (brain_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS brain_messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES brain_threads(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  client_message_id TEXT,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  parts TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (thread_id, client_message_id)
);

CREATE INDEX IF NOT EXISTS brain_messages_thread_id_idx
  ON brain_messages (thread_id, created_at);

CREATE TABLE IF NOT EXISTS brain_ingest_jobs (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES brain_sources(id) ON DELETE CASCADE,
  step TEXT NOT NULL CHECK (step IN ('extract', 'index')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (source_id, step)
);

CREATE INDEX IF NOT EXISTS brain_ingest_jobs_status_idx
  ON brain_ingest_jobs (status, updated_at);

CREATE TABLE IF NOT EXISTS brain_rate_windows (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  brain_id TEXT NOT NULL REFERENCES jar_brains(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('chat', 'upload', 'ingest', 'search')),
  window_start TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  CHECK (
    (kind = 'upload' AND user_id IS NULL)
    OR (kind <> 'upload' AND user_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS brain_rate_user_idx
  ON brain_rate_windows (user_id, brain_id, kind, window_start)
  WHERE kind IN ('chat', 'search', 'ingest');

CREATE UNIQUE INDEX IF NOT EXISTS brain_rate_upload_idx
  ON brain_rate_windows (brain_id, kind, window_start)
  WHERE kind = 'upload';

CREATE TABLE IF NOT EXISTS brain_usage_events (
  id TEXT PRIMARY KEY,
  brain_id TEXT NOT NULL REFERENCES jar_brains(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('chat', 'upload', 'ingest', 'search')),
  model TEXT,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  reasoning_tokens INTEGER,
  cached_tokens INTEGER,
  tool_steps INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS brain_usage_user_time_idx
  ON brain_usage_events (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS brain_usage_brain_time_idx
  ON brain_usage_events (brain_id, created_at DESC);

CREATE TABLE IF NOT EXISTS brain_message_feedback (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES brain_messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vote TEXT NOT NULL CHECK (vote IN ('helpful', 'not_helpful')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS brain_message_feedback_message_idx
  ON brain_message_feedback (message_id);

CREATE TABLE IF NOT EXISTS brain_proposal_resolutions (
  proposal_id TEXT PRIMARY KEY,
  brain_id TEXT NOT NULL REFERENCES jar_brains(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN (
    'entries',
    'allocate',
    'edit_entry',
    'delete_entry',
    'edit_repeat',
    'create_repeat',
    'cancel_repeat'
  )),
  outcome TEXT NOT NULL CHECK (outcome IN ('confirmed', 'skipped')),
  summary TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS brain_proposal_resolutions_brain_idx
  ON brain_proposal_resolutions (brain_id, created_at DESC);

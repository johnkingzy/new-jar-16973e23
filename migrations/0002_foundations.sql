-- Phase 1 Foundations: soft deletes, jar_settings, audit_log, and partial unique
-- index on active people names (D1-safe rebuild without PRAGMA foreign_keys = OFF).

-- ---------------------------------------------------------------------------
-- 1. Soft-delete columns on pots, entries, recurring_entries
-- ---------------------------------------------------------------------------
ALTER TABLE pots ADD COLUMN deleted_at TEXT;
ALTER TABLE pots ADD COLUMN deleted_by TEXT;
ALTER TABLE pots ADD COLUMN delete_group TEXT;

ALTER TABLE entries ADD COLUMN deleted_at TEXT;
ALTER TABLE entries ADD COLUMN deleted_by TEXT;
ALTER TABLE entries ADD COLUMN delete_group TEXT;

ALTER TABLE recurring_entries ADD COLUMN deleted_at TEXT;
ALTER TABLE recurring_entries ADD COLUMN deleted_by TEXT;
ALTER TABLE recurring_entries ADD COLUMN delete_group TEXT;

-- ---------------------------------------------------------------------------
-- 2. Rebuild people to replace table-level UNIQUE (pot_id, name) with a partial
--    unique index on active rows (WHERE deleted_at IS NULL).
--    Cloudflare D1 wraps migrations in a transaction where PRAGMA foreign_keys = OFF
--    is ignored, so dropping people fires ON DELETE SET NULL on entries,
--    recurring_entries, and brain_facts. Back up and restore those links safely.
-- ---------------------------------------------------------------------------
CREATE TABLE _bak_entry_people (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL
);
INSERT INTO _bak_entry_people (id, person_id)
SELECT id, person_id FROM entries WHERE person_id IS NOT NULL;

CREATE TABLE _bak_recurring_people (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL
);
INSERT INTO _bak_recurring_people (id, person_id)
SELECT id, person_id FROM recurring_entries WHERE person_id IS NOT NULL;

CREATE TABLE _bak_fact_people (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL
);
INSERT INTO _bak_fact_people (id, person_id)
SELECT id, person_id FROM brain_facts WHERE person_id IS NOT NULL;

CREATE TABLE people_new (
  id TEXT PRIMARY KEY,
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  note TEXT,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at TEXT,
  deleted_by TEXT,
  delete_group TEXT
);

INSERT INTO people_new (id, pot_id, name, note, archived, created_at)
SELECT id, pot_id, name, note, archived, created_at FROM people;

DROP TABLE people;
ALTER TABLE people_new RENAME TO people;

CREATE UNIQUE INDEX IF NOT EXISTS people_pot_name_active_idx
  ON people (pot_id, name)
  WHERE deleted_at IS NULL;

-- Restore child person_id references cleared by ON DELETE SET NULL
UPDATE entries
SET person_id = (SELECT b.person_id FROM _bak_entry_people b WHERE b.id = entries.id)
WHERE id IN (SELECT id FROM _bak_entry_people);

UPDATE recurring_entries
SET person_id = (SELECT b.person_id FROM _bak_recurring_people b WHERE b.id = recurring_entries.id)
WHERE id IN (SELECT id FROM _bak_recurring_people);

UPDATE brain_facts
SET person_id = (SELECT b.person_id FROM _bak_fact_people b WHERE b.id = brain_facts.id)
WHERE id IN (SELECT id FROM _bak_fact_people);

DROP TABLE _bak_entry_people;
DROP TABLE _bak_recurring_people;
DROP TABLE _bak_fact_people;

-- ---------------------------------------------------------------------------
-- 3. Partial indexes for fast active reads and group restores
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS pots_active_parent_idx
  ON pots (parent_pot_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS pots_delete_group_idx
  ON pots (delete_group)
  WHERE delete_group IS NOT NULL;

CREATE INDEX IF NOT EXISTS people_active_pot_idx
  ON people (pot_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS people_delete_group_idx
  ON people (delete_group)
  WHERE delete_group IS NOT NULL;

CREATE INDEX IF NOT EXISTS entries_active_pot_idx
  ON entries (pot_id, entry_date DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS entries_delete_group_idx
  ON entries (delete_group)
  WHERE delete_group IS NOT NULL;

CREATE INDEX IF NOT EXISTS recurring_active_pot_idx
  ON recurring_entries (pot_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS recurring_delete_group_idx
  ON recurring_entries (delete_group)
  WHERE delete_group IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. jar_settings (keyed by top jar; missing row = legacy defaults)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS jar_settings (
  root_pot_id TEXT PRIMARY KEY REFERENCES pots(id) ON DELETE CASCADE,
  planning_enabled INTEGER NOT NULL DEFAULT 0 CHECK (planning_enabled IN (0, 1)),
  person_required INTEGER NOT NULL DEFAULT 1 CHECK (person_required IN (0, 1)),
  timezone TEXT NOT NULL DEFAULT 'UTC',
  period_label TEXT NOT NULL DEFAULT 'Period',
  preset_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ---------------------------------------------------------------------------
-- 5. audit_log (every create, update, delete, restore, confirm, revoke)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  root_pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  actor TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('app', 'share_link', 'jar_brain', 'mcp', 'import', 'system')),
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  before TEXT,
  after TEXT,
  request_id TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS audit_log_root_time_idx
  ON audit_log (root_pot_id, at DESC);

CREATE INDEX IF NOT EXISTS audit_log_entity_idx
  ON audit_log (entity, entity_id);

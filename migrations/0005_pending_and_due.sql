-- Phase 4: Pending vs. Posted entry states & optional Due Items (statements, bills, invoices)

CREATE TABLE IF NOT EXISTS entry_states (
  entry_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'posted' CHECK (
    state IN ('pending', 'posted', 'void', 'matched')
  ),
  account_ref TEXT,
  external_id TEXT,
  posted_entry_id TEXT REFERENCES entries(id) ON DELETE SET NULL,
  matched_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (posted_entry_id IS NULL OR posted_entry_id <> entry_id)
);

CREATE INDEX IF NOT EXISTS entry_states_state_idx
  ON entry_states (state);

CREATE INDEX IF NOT EXISTS entry_states_external_id_idx
  ON entry_states (external_id)
  WHERE external_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS entry_states_posted_unique_idx
  ON entry_states (posted_entry_id)
  WHERE posted_entry_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS due_items (
  id TEXT PRIMARY KEY,
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'bill' CHECK (
    kind IN ('statement', 'bill', 'invoice', 'other')
  ),
  label TEXT NOT NULL,
  account_ref TEXT,
  close_date TEXT,
  due_date TEXT NOT NULL,
  due_cents INTEGER NOT NULL CHECK (due_cents >= 0),
  minimum_cents INTEGER CHECK (minimum_cents IS NULL OR minimum_cents >= 0),
  paid_cents INTEGER NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'paid', 'overdue')
  ),
  deleted_at TEXT,
  deleted_by TEXT,
  delete_group TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS due_items_pot_due_idx
  ON due_items (pot_id, due_date ASC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS due_items_delete_group_idx
  ON due_items (delete_group)
  WHERE delete_group IS NOT NULL;

-- Phase 3: Shortfalls & Pot Adjustments (cuts, sibling borrows, and restores)

CREATE TABLE IF NOT EXISTS pot_adjustments (
  id TEXT PRIMARY KEY,
  root_pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  period_id TEXT REFERENCES funding_periods(id) ON DELETE SET NULL,
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('cut', 'borrow', 'restore')),
  from_pot_id TEXT REFERENCES pots(id) ON DELETE SET NULL,
  to_pot_id TEXT REFERENCES pots(id) ON DELETE SET NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  original_cents INTEGER,
  restore_by TEXT,
  restored_adjustment_id TEXT REFERENCES pot_adjustments(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'restored', 'closed')),
  reason TEXT,
  transfer_group TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS pot_adjustments_root_idx
  ON pot_adjustments (root_pot_id, created_at DESC);

CREATE INDEX IF NOT EXISTS pot_adjustments_period_idx
  ON pot_adjustments (period_id)
  WHERE period_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS pot_adjustments_open_borrows_idx
  ON pot_adjustments (root_pot_id)
  WHERE kind = 'borrow' AND status = 'open';

CREATE UNIQUE INDEX IF NOT EXISTS pot_adjustments_restored_unique_idx
  ON pot_adjustments (restored_adjustment_id)
  WHERE restored_adjustment_id IS NOT NULL;

-- Phase 2: Optional Planning Layer (pot_plans, funding_periods, allocations)
-- Additive only; existing jars keep planning_enabled = 0 and are unaffected.

CREATE TABLE IF NOT EXISTS pot_plans (
  pot_id TEXT PRIMARY KEY REFERENCES pots(id) ON DELETE CASCADE,
  planned_cents INTEGER NOT NULL DEFAULT 0 CHECK (planned_cents >= 0),
  carry_rule TEXT NOT NULL DEFAULT 'add_on_top' CHECK (
    carry_rule IN ('add_on_top', 'carry_none', 'refill_up_to')
  ),
  carry_cap_cents INTEGER CHECK (carry_cap_cents IS NULL OR carry_cap_cents >= 0),
  fill_priority INTEGER NOT NULL DEFAULT 100,
  count_pending INTEGER NOT NULL DEFAULT 1 CHECK (count_pending IN (0, 1)),
  due_items_enabled INTEGER NOT NULL DEFAULT 0 CHECK (due_items_enabled IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS funding_periods (
  id TEXT PRIMARY KEY,
  root_pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  period_date TEXT NOT NULL,
  expected_cents INTEGER NOT NULL DEFAULT 0 CHECK (expected_cents >= 0),
  actual_cents INTEGER CHECK (actual_cents IS NULL OR actual_cents >= 0),
  cadence TEXT NOT NULL DEFAULT 'monthly' CHECK (
    cadence IN ('weekly', 'fortnightly', 'twice_monthly', 'monthly', 'custom', 'irregular')
  ),
  label TEXT,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (
    status IN ('planned', 'received', 'closed')
  ),
  deleted_at TEXT,
  deleted_by TEXT,
  delete_group TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS funding_periods_root_date_idx
  ON funding_periods (root_pot_id, period_date DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS allocations (
  id TEXT PRIMARY KEY,
  period_id TEXT NOT NULL REFERENCES funding_periods(id) ON DELETE CASCADE,
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  planned_cents INTEGER NOT NULL DEFAULT 0 CHECK (planned_cents >= 0),
  allocated_cents INTEGER NOT NULL DEFAULT 0 CHECK (allocated_cents >= 0),
  carried_in_cents INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  transfer_group TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (period_id, pot_id)
);

CREATE INDEX IF NOT EXISTS allocations_period_idx
  ON allocations (period_id);

CREATE INDEX IF NOT EXISTS allocations_pot_idx
  ON allocations (pot_id);

export type ShareRole = "viewer" | "editor" | "scoped_editor" | "owner";
export type EntryDirection = "in" | "out";
export type RecurrenceFrequency = "weekly" | "fortnightly" | "monthly" | "quarterly" | "yearly";
export type AuditSource = "app" | "share_link" | "jar_brain" | "mcp" | "import" | "system";
export type CarryRule = "add_on_top" | "carry_none" | "refill_up_to";
export type PlanningCadence =
  | "weekly"
  | "fortnightly"
  | "twice_monthly"
  | "monthly"
  | "custom"
  | "irregular";
export type FundingPeriodStatus = "planned" | "received" | "closed";
export type AdjustmentKind = "cut" | "borrow" | "restore";
export type AdjustmentStatus = "open" | "restored" | "closed";
export type EntryState = "pending" | "posted" | "void" | "matched";
export type DueItemKind = "statement" | "bill" | "invoice" | "other";
export type DueItemStatus = "open" | "paid" | "overdue";
export type ApiTokenScope =
  | "pots:read"
  | "pots:write"
  | "pots:import"
  | "pots:delete"
  | "pots:confirm";
export type ChangeRequestStatus = "pending" | "confirmed" | "rejected" | "expired";

export type BrainSourceStatus = "queued" | "extracting" | "ready" | "failed";
export type BrainIndexStatus = "pending" | "ready" | "failed";
export type BrainFactStatus = "pending" | "booking" | "booked" | "dismissed";
export type BrainFactKind = "upload" | "chat";
export type BrainJobStatus = "queued" | "running" | "done" | "failed";
export type BrainJobStep = "extract" | "index";

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export interface UserRow {
  id: string;
  email: string;
  created_at: string;
}

export interface PotRow {
  id: string;
  name: string;
  currency: string;
  currency_symbol: string;
  owner_user_id: string | null;
  parent_pot_id: string | null;
  created_at: string;
  deleted_at?: string | null;
  deleted_by?: string | null;
  delete_group?: string | null;
}

export interface PersonRow {
  id: string;
  pot_id: string;
  name: string;
  note: string | null;
  archived: boolean;
  created_at: string;
  deleted_at?: string | null;
  deleted_by?: string | null;
  delete_group?: string | null;
}

export interface EntryRow {
  id: string;
  pot_id: string;
  direction: EntryDirection;
  amount: number;
  person_id: string | null;
  entry_date: string;
  note: string | null;
  recurring_entry_id: string | null;
  transfer_pot_id: string | null;
  transfer_group: string | null;
  created_at: string;
  deleted_at?: string | null;
  deleted_by?: string | null;
  delete_group?: string | null;
}

export interface ShareLinkRow {
  id: string;
  pot_id: string;
  token_hash: string;
  label: string | null;
  role: ShareRole;
  allowed_person_ids: string[];
  revoked: boolean;
  created_at: string;
}

export interface SavedJarRow {
  user_id: string;
  pot_id: string;
  token: string;
  role: ShareRole;
  created_at: string;
}

export interface RecurringEntryRow {
  id: string;
  pot_id: string;
  direction: EntryDirection;
  amount: number;
  person_id: string | null;
  note: string | null;
  frequency: RecurrenceFrequency;
  next_date: string;
  end_date: string | null;
  paused: boolean;
  created_at: string;
  deleted_at?: string | null;
  deleted_by?: string | null;
  delete_group?: string | null;
}

export interface JarSettingsRow {
  root_pot_id: string;
  planning_enabled: boolean;
  person_required: boolean;
  timezone: string;
  period_label: string;
  preset_id: string | null;
  updated_at: string;
}

export interface AuditLogRow {
  id: string;
  root_pot_id: string;
  actor: string;
  source: AuditSource;
  action: string;
  entity: string;
  entity_id: string;
  before: Json | null;
  after: Json | null;
  request_id: string | null;
  at: string;
}

export interface PotPlanRow {
  pot_id: string;
  planned_cents: number;
  carry_rule: CarryRule;
  carry_cap_cents: number | null;
  fill_priority: number;
  count_pending: boolean;
  due_items_enabled: boolean;
  updated_at: string;
}

export interface FundingPeriodRow {
  id: string;
  root_pot_id: string;
  period_date: string;
  expected_cents: number;
  actual_cents: number | null;
  cadence: PlanningCadence;
  label: string | null;
  status: FundingPeriodStatus;
  deleted_at?: string | null;
  deleted_by?: string | null;
  delete_group?: string | null;
  created_at: string;
}

export interface AllocationRow {
  id: string;
  period_id: string;
  pot_id: string;
  planned_cents: number;
  allocated_cents: number;
  carried_in_cents: number;
  reason: string | null;
  transfer_group: string | null;
  created_at: string;
}

export interface PotAdjustmentRow {
  id: string;
  root_pot_id: string;
  period_id: string | null;
  pot_id: string;
  kind: AdjustmentKind;
  from_pot_id: string | null;
  to_pot_id: string | null;
  amount_cents: number;
  original_cents: number | null;
  restore_by: string | null;
  restored_adjustment_id: string | null;
  status: AdjustmentStatus;
  reason: string | null;
  transfer_group: string | null;
  created_at: string;
}

export interface EntryStateRow {
  entry_id: string;
  state: EntryState;
  account_ref: string | null;
  external_id: string | null;
  posted_entry_id: string | null;
  matched_at: string | null;
  updated_at: string;
}

export interface DueItemRow {
  id: string;
  pot_id: string;
  kind: DueItemKind;
  label: string;
  account_ref: string | null;
  close_date: string | null;
  due_date: string;
  due_cents: number;
  minimum_cents: number | null;
  paid_cents: number;
  status: DueItemStatus;
  deleted_at?: string | null;
  deleted_by?: string | null;
  delete_group?: string | null;
  created_at: string;
}

export interface ApiTokenRow {
  id: string;
  owner_user_id: string;
  root_pot_id: string;
  name: string;
  token_hash: string;
  scopes: ApiTokenScope[];
  expires_at: string | null;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

export interface MerchantPotRuleRow {
  id: string;
  root_pot_id: string;
  merchant_pattern: string;
  target_pot_id: string;
  created_at: string;
}

export interface ChangeRequestRow {
  id: string;
  root_pot_id: string;
  actor: string;
  source: AuditSource;
  tool: string;
  kind: string;
  payload: Json;
  before_json: Json | null;
  after_json: Json | null;
  status: ChangeRequestStatus;
  idempotency_key: string | null;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
}

export interface JarBrainRow {
  id: string;
  pot_id: string;
  xai_collection_id: string | null;
  disabled_at: string | null;
  created_at: string;
}

export interface BrainSourceRow {
  id: string;
  brain_id: string;
  uploaded_by: string | null;
  source_kind?: "upload" | "integration";
  pushed_by_token_id?: string | null;
  filename: string;
  mime: string;
  byte_size: number;
  sha256: string;
  storage_path: string;
  xai_file_id: string | null;
  status: BrainSourceStatus;
  index_status: BrainIndexStatus;
  error: string | null;
  fact_count: number;
  truncated: boolean;
  created_at: string;
}

export interface BrainFactRow {
  id: string;
  brain_id: string;
  source_id: string | null;
  kind: BrainFactKind;
  status: BrainFactStatus;
  direction: EntryDirection;
  amount: number;
  entry_date: string;
  merchant: string | null;
  note: string | null;
  person_id: string | null;
  target_pot_id: string;
  raw: Json;
  dedup_key: string;
  matched_entry_id: string | null;
  booked_entry_id: string | null;
  entry_state?: "pending" | "posted";
  external_id?: string | null;
  account_ref?: string | null;
  duplicate_of?: string | null;
  created_at: string;
  updated_at: string;
}

export interface BrainThreadRow {
  id: string;
  brain_id: string;
  created_by: string;
  title: string | null;
  title_stub: boolean;
  created_at: string;
  updated_at: string;
}

export interface BrainMessageRow {
  id: string;
  thread_id: string;
  user_id: string | null;
  client_message_id: string | null;
  role: "user" | "assistant" | "system";
  parts: Json;
  created_at: string;
}

export interface BrainIngestJobRow {
  id: string;
  source_id: string;
  step: BrainJobStep;
  status: BrainJobStatus;
  attempts: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface BrainRateWindowRow {
  id: string;
  user_id: string | null;
  brain_id: string;
  kind: "chat" | "upload" | "ingest" | "search";
  window_start: string;
  count: number;
}

export interface BrainUsageEventRow {
  id: string;
  brain_id: string;
  user_id: string;
  kind: "chat" | "upload" | "ingest" | "search";
  model: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  reasoning_tokens: number | null;
  cached_tokens: number | null;
  tool_steps: number | null;
  created_at: string;
}

export interface BrainMessageFeedbackRow {
  id: string;
  message_id: string;
  user_id: string;
  vote: "helpful" | "not_helpful";
  created_at: string;
}

export interface BrainProposalResolutionRow {
  proposal_id: string;
  brain_id: string;
  user_id: string | null;
  kind:
    | "entries"
    | "allocate"
    | "edit_entry"
    | "delete_entry"
    | "edit_repeat"
    | "create_repeat"
    | "cancel_repeat";
  outcome: "confirmed" | "skipped";
  summary: string;
  payload: Json;
  created_at: string;
}

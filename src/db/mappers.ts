import type {
  AllocationRow,
  ApiTokenRow,
  ApiTokenScope,
  AuditLogRow,
  BrainFactRow,
  BrainIngestJobRow,
  BrainMessageRow,
  BrainProposalResolutionRow,
  BrainSourceRow,
  BrainThreadRow,
  ChangeRequestRow,
  DueItemRow,
  EntryRow,
  EntryStateRow,
  FundingPeriodRow,
  JarSettingsRow,
  Json,
  PersonRow,
  PotAdjustmentRow,
  PotPlanRow,
  PotRow,
  RecurringEntryRow,
  ShareLinkRow,
} from "./types";

export type RawRow = Record<string, unknown>;

export function toBool(val: unknown): boolean {
  return val === true || val === 1 || val === "1";
}

export function fromBool(val: boolean): number {
  return val ? 1 : 0;
}

export function parseJson<T = Json>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val !== "string") return val as T;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

export function parseStringArray(val: unknown): string[] {
  const parsed = parseJson<unknown>(val, []);
  return Array.isArray(parsed) ? parsed.map(String) : [];
}

export function placeholders(count: number): string {
  return Array.from({ length: count }, () => "?").join(", ");
}

export function isUniqueViolation(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /UNIQUE constraint failed/i.test(msg);
}

export function mapPot(row: RawRow): PotRow {
  return row as unknown as PotRow;
}

export function mapPerson(row: RawRow): PersonRow {
  return {
    ...(row as unknown as PersonRow),
    archived: toBool(row["archived"]),
  };
}

export function mapEntry(row: RawRow): EntryRow {
  return row as unknown as EntryRow;
}

export function mapShareLink(row: RawRow): ShareLinkRow {
  return {
    ...(row as unknown as ShareLinkRow),
    allowed_person_ids: parseStringArray(row["allowed_person_ids"]),
    revoked: toBool(row["revoked"]),
  };
}

export function mapRecurring(row: RawRow): RecurringEntryRow {
  return {
    ...(row as unknown as RecurringEntryRow),
    paused: toBool(row["paused"]),
  };
}

export function mapBrainSource(row: RawRow): BrainSourceRow {
  return {
    ...(row as unknown as BrainSourceRow),
    truncated: toBool(row["truncated"]),
  };
}

export function mapBrainFact(row: RawRow): BrainFactRow {
  return {
    ...(row as unknown as BrainFactRow),
    raw: parseJson<Json>(row["raw"], {}),
  };
}

export function mapBrainThread(row: RawRow): BrainThreadRow {
  return {
    ...(row as unknown as BrainThreadRow),
    title_stub: toBool(row["title_stub"]),
  };
}

export function mapBrainMessage(row: RawRow): BrainMessageRow {
  return {
    ...(row as unknown as BrainMessageRow),
    parts: parseJson<Json>(row["parts"], []),
  };
}

export function mapBrainIngestJob(row: RawRow): BrainIngestJobRow {
  return row as unknown as BrainIngestJobRow;
}

export function mapBrainProposalResolution(row: RawRow): BrainProposalResolutionRow {
  return {
    ...(row as unknown as BrainProposalResolutionRow),
    payload: parseJson<Json>(row["payload"], {}),
  };
}

export function mapJarSettings(row: RawRow): JarSettingsRow {
  return {
    root_pot_id: String(row["root_pot_id"]),
    planning_enabled: toBool(row["planning_enabled"]),
    person_required: toBool(row["person_required"]),
    timezone: String(row["timezone"] || "UTC"),
    period_label: String(row["period_label"] || "Period"),
    preset_id: (row["preset_id"] as string | null) ?? null,
    updated_at: String(row["updated_at"]),
  };
}

export function mapAuditLog(row: RawRow): AuditLogRow {
  return {
    id: String(row["id"]),
    root_pot_id: String(row["root_pot_id"]),
    actor: String(row["actor"]),
    source: row["source"] as AuditLogRow["source"],
    action: String(row["action"]),
    entity: String(row["entity"]),
    entity_id: String(row["entity_id"]),
    before: row["before"] == null ? null : parseJson<Json>(row["before"], null),
    after: row["after"] == null ? null : parseJson<Json>(row["after"], null),
    request_id: (row["request_id"] as string | null) ?? null,
    at: String(row["at"]),
  };
}

export function mapPotPlan(row: RawRow): PotPlanRow {
  return {
    pot_id: String(row["pot_id"]),
    planned_cents: Number(row["planned_cents"]),
    carry_rule: row["carry_rule"] as PotPlanRow["carry_rule"],
    carry_cap_cents: row["carry_cap_cents"] == null ? null : Number(row["carry_cap_cents"]),
    fill_priority: Number(row["fill_priority"]),
    count_pending: toBool(row["count_pending"]),
    due_items_enabled: toBool(row["due_items_enabled"]),
    updated_at: String(row["updated_at"]),
  };
}

export function mapFundingPeriod(row: RawRow): FundingPeriodRow {
  return {
    id: String(row["id"]),
    root_pot_id: String(row["root_pot_id"]),
    period_date: String(row["period_date"]),
    expected_cents: Number(row["expected_cents"]),
    actual_cents: row["actual_cents"] == null ? null : Number(row["actual_cents"]),
    cadence: row["cadence"] as FundingPeriodRow["cadence"],
    label: (row["label"] as string | null) ?? null,
    status: row["status"] as FundingPeriodRow["status"],
    deleted_at: (row["deleted_at"] as string | null) ?? null,
    deleted_by: (row["deleted_by"] as string | null) ?? null,
    delete_group: (row["delete_group"] as string | null) ?? null,
    created_at: String(row["created_at"]),
  };
}

export function mapAllocation(row: RawRow): AllocationRow {
  return {
    id: String(row["id"]),
    period_id: String(row["period_id"]),
    pot_id: String(row["pot_id"]),
    planned_cents: Number(row["planned_cents"]),
    allocated_cents: Number(row["allocated_cents"]),
    carried_in_cents: Number(row["carried_in_cents"]),
    reason: (row["reason"] as string | null) ?? null,
    transfer_group: (row["transfer_group"] as string | null) ?? null,
    created_at: String(row["created_at"]),
  };
}

export function mapPotAdjustment(row: RawRow): PotAdjustmentRow {
  return {
    id: String(row["id"]),
    root_pot_id: String(row["root_pot_id"]),
    period_id: (row["period_id"] as string | null) ?? null,
    pot_id: String(row["pot_id"]),
    kind: row["kind"] as PotAdjustmentRow["kind"],
    from_pot_id: (row["from_pot_id"] as string | null) ?? null,
    to_pot_id: (row["to_pot_id"] as string | null) ?? null,
    amount_cents: Number(row["amount_cents"]),
    original_cents: row["original_cents"] == null ? null : Number(row["original_cents"]),
    restore_by: (row["restore_by"] as string | null) ?? null,
    restored_adjustment_id: (row["restored_adjustment_id"] as string | null) ?? null,
    status: row["status"] as PotAdjustmentRow["status"],
    reason: (row["reason"] as string | null) ?? null,
    transfer_group: (row["transfer_group"] as string | null) ?? null,
    created_at: String(row["created_at"]),
  };
}

export function mapEntryState(row: RawRow): EntryStateRow {
  return {
    entry_id: String(row["entry_id"]),
    state: row["state"] as EntryStateRow["state"],
    account_ref: (row["account_ref"] as string | null) ?? null,
    external_id: (row["external_id"] as string | null) ?? null,
    posted_entry_id: (row["posted_entry_id"] as string | null) ?? null,
    matched_at: (row["matched_at"] as string | null) ?? null,
    updated_at: String(row["updated_at"]),
  };
}

export function mapDueItem(row: RawRow): DueItemRow {
  return {
    id: String(row["id"]),
    pot_id: String(row["pot_id"]),
    kind: row["kind"] as DueItemRow["kind"],
    label: String(row["label"]),
    account_ref: (row["account_ref"] as string | null) ?? null,
    close_date: (row["close_date"] as string | null) ?? null,
    due_date: String(row["due_date"]),
    due_cents: Number(row["due_cents"]),
    minimum_cents: row["minimum_cents"] == null ? null : Number(row["minimum_cents"]),
    paid_cents: Number(row["paid_cents"]),
    status: row["status"] as DueItemRow["status"],
    deleted_at: (row["deleted_at"] as string | null) ?? null,
    deleted_by: (row["deleted_by"] as string | null) ?? null,
    delete_group: (row["delete_group"] as string | null) ?? null,
    created_at: String(row["created_at"]),
  };
}

export function mapApiToken(row: RawRow): ApiTokenRow {
  return {
    id: String(row["id"]),
    owner_user_id: String(row["owner_user_id"]),
    root_pot_id: String(row["root_pot_id"]),
    name: String(row["name"]),
    token_hash: String(row["token_hash"]),
    scopes: parseStringArray(row["scopes"]) as ApiTokenScope[],
    expires_at: (row["expires_at"] as string | null) ?? null,
    revoked_at: (row["revoked_at"] as string | null) ?? null,
    last_used_at: (row["last_used_at"] as string | null) ?? null,
    created_at: String(row["created_at"]),
  };
}

export function mapChangeRequest(row: RawRow): ChangeRequestRow {
  return {
    id: String(row["id"]),
    root_pot_id: String(row["root_pot_id"]),
    actor: String(row["actor"]),
    source: row["source"] as ChangeRequestRow["source"],
    tool: String(row["tool"]),
    kind: String(row["kind"]),
    payload: parseJson<Json>(row["payload"], {}),
    before_json: row["before_json"] == null ? null : parseJson<Json>(row["before_json"], null),
    after_json: row["after_json"] == null ? null : parseJson<Json>(row["after_json"], null),
    status: row["status"] as ChangeRequestRow["status"],
    idempotency_key: (row["idempotency_key"] as string | null) ?? null,
    created_at: String(row["created_at"]),
    decided_at: (row["decided_at"] as string | null) ?? null,
    decided_by: (row["decided_by"] as string | null) ?? null,
  };
}

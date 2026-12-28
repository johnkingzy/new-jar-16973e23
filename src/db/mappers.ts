import type {
  AuditLogRow,
  BrainFactRow,
  BrainIngestJobRow,
  BrainMessageRow,
  BrainProposalResolutionRow,
  BrainSourceRow,
  BrainThreadRow,
  EntryRow,
  JarSettingsRow,
  Json,
  PersonRow,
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

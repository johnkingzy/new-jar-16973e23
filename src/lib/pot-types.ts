/**
 * Jar shapes the UI and the server both speak. No database client in here.
 */
import type { Json, PotRow as DbPotRow, RecurringEntryRow } from "@/db/types";
import { isRecurrenceFrequency, type RecurrenceFrequency } from "./recurrence";
import type { ShareRole } from "./roles";

export type EntryDirection = "in" | "out";

export interface PotConfig {
  id: string;
  name: string;
  currency: string;
  currency_symbol: string;
  parent_pot_id: string | null;
}

export interface Person {
  id: string;
  pot_id: string;
  name: string;
  note: string | null;
  archived: boolean;
}

export function asPerson(row: unknown): Person | null {
  if (!row || typeof row !== "object") return null;
  const rec = row as Record<string, unknown>;
  if (typeof rec["id"] !== "string" || typeof rec["name"] !== "string") return null;
  return {
    id: rec["id"],
    pot_id: typeof rec["pot_id"] === "string" ? rec["pot_id"] : "",
    name: rec["name"],
    note: typeof rec["note"] === "string" ? rec["note"] : null,
    archived: Boolean(rec["archived"]),
  };
}

/** People on the tree, plus anyone named on an entry or repeat even if their jar is gone. */
export function mergePeople(base: Person[], extras: unknown[]): Person[] {
  const byId = new Map(base.map((person) => [person.id, person]));
  for (const extra of extras) {
    const person = Array.isArray(extra) ? asPerson(extra[0]) : asPerson(extra);
    if (person && !byId.has(person.id)) byId.set(person.id, person);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export interface Entry {
  id: string;
  pot_id: string;
  direction: EntryDirection;
  amount: number;
  person_id: string | null;
  entry_date: string;
  note: string | null;
  created_at: string;
  transfer_pot_id: string | null;
  transfer_group: string | null;
  recurring_entry_id: string | null;
}

/** A repeat: the rule that books an entry each time it falls due. */
export interface RecurringRule {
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
}

type RecurringRow = RecurringEntryRow;

/**
 * `frequency` is text with a CHECK constraint, so the row type is `string`.
 * Anything unrecognised is treated as monthly instead of thrown away: dropping
 * the rule silently would stop a jar booking money it is expecting.
 */
export function toRecurringRule(row: RecurringRow): RecurringRule {
  return {
    id: row.id,
    pot_id: row.pot_id,
    direction: row.direction,
    amount: row.amount,
    person_id: row.person_id,
    note: row.note,
    frequency: isRecurrenceFrequency(row.frequency) ? row.frequency : "monthly",
    next_date: row.next_date,
    end_date: row.end_date,
    paused: row.paused,
  };
}

export interface ShareLink {
  id: string;
  pot_id: string;
  token_hash: string;
  label: string | null;
  role: ShareRole;
  allowed_person_ids: string[];
  revoked: boolean;
}

export interface ResolvedLink {
  pot: PotConfig;
  link: ShareLink;
  ownerUserId: string | null;
}

export type PotNodeStat = {
  id: string;
  name: string;
  parent_pot_id: string | null;
  /** Settled balance of this jar alone, in minor units. */
  balance: number;
  /** Settled balance of this jar plus every jar nested inside it. */
  rollup: number;
  /** Total moved from this jar into its direct sub-jars. */
  allocated: number;
  childCount: number;
};

export type PotRow = DbPotRow;

export function toPotConfig(row: PotRow): PotConfig {
  return {
    id: row.id,
    name: row.name,
    currency: row.currency,
    currency_symbol: row.currency_symbol,
    parent_pot_id: row.parent_pot_id,
  };
}

export type SavedJar = {
  id: string;
  name: string;
  currency: string;
  currency_symbol: string;
  created_at: string;
  token: string;
  role: ShareRole;
};

export interface JarSettings {
  planning_enabled: boolean;
  person_required: boolean;
  timezone: string;
  period_label: string;
  preset_id: string | null;
}

export interface DeletedItemSummary {
  deleteGroup: string;
  kind: "entry" | "transfer" | "recurring" | "person" | "pot" | "due_item";
  label: string;
  detail: string | null;
  deletedAt: string;
  deletedBy: string | null;
  expiresAt: string;
}

export interface AuditLogEntry {
  id: string;
  rootPotId: string;
  actor: string;
  source: "app" | "share_link" | "jar_brain" | "mcp" | "import" | "system";
  action: string;
  entity: string;
  entityId: string;
  before: Json | null;
  after: Json | null;
  at: string;
}

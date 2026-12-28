import type { D1PreparedStatement } from "@cloudflare/workers-types";
import { getDb } from "./cf-env.server";
import { mapDueItem, mapEntry, mapPerson, mapPot, mapRecurring, placeholders, type RawRow } from "@/db/mappers";
import { formatCurrency } from "./jar-format";
import type { DeletedItemSummary, PotRow } from "./pot-types";
import { buildAuditStatement, resolveAuditActor } from "./audit.server";
import { resolveLink } from "./pot-scope.server";

export const SOFT_DELETE_RETENTION_DAYS = 30;
const RETENTION_MS = SOFT_DELETE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export function retentionCutoffISO(now: Date = new Date()): string {
  return new Date(now.getTime() - RETENTION_MS).toISOString();
}

export function expiresAtISO(deletedAt: string): string {
  const parsed = Date.parse(deletedAt);
  if (Number.isNaN(parsed)) return deletedAt;
  return new Date(parsed + RETENTION_MS).toISOString();
}

/** Loads the entire tree rooted at rootId INCLUDING soft-deleted pots. */
async function loadFullTreeIncludingDeleted(rootId: string): Promise<PotRow[]> {
  const db = await getDb();
  const rootRaw = await db
    .prepare(`SELECT * FROM pots WHERE id = ? LIMIT 1`)
    .bind(rootId)
    .first<RawRow>();
  if (!rootRaw) return [];

  const all: PotRow[] = [mapPot(rootRaw)];
  let frontier = [rootId];
  for (let depth = 0; depth < 12 && frontier.length > 0; depth += 1) {
    const res = await db
      .prepare(`SELECT * FROM pots WHERE parent_pot_id IN (${placeholders(frontier.length)})`)
      .bind(...frontier)
      .all<RawRow>();
    const children = (res.results ?? []).map(mapPot);
    const fresh = children.filter((c) => !all.some((p) => p.id === c.id));
    if (fresh.length === 0) break;
    all.push(...fresh);
    frontier = fresh.map((c) => c.id);
  }
  return all;
}

export async function listDeletedItems(token: string): Promise<DeletedItemSummary[]> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can view deleted items");

  const db = await getDb();
  // Opportunistically purge expired rows (> 30 days) and sweep their R2/xAI storage.
  try {
    await purgeExpiredSoftDeletes(resolved.pot.id);
  } catch (err) {
    console.error("[listDeletedItems] purgeExpiredSoftDeletes failed", err);
  }
  const tree = await loadFullTreeIncludingDeleted(resolved.pot.id);
  const treeIds = tree.map((p) => p.id);
  const ph = placeholders(treeIds.length);
  const cutoff = retentionCutoffISO();
  const symbol = resolved.pot.currency_symbol;

  const [deletedPotsRes, deletedEntriesRes, deletedPeopleRes, deletedRecurringRes, deletedDueRes] =
    await Promise.all([
      db
        .prepare(
          `SELECT * FROM pots
           WHERE id IN (${ph}) AND id <> ? AND deleted_at IS NOT NULL AND deleted_at >= ?`,
        )
        .bind(...treeIds, resolved.pot.id, cutoff)
        .all<RawRow>(),
      db
        .prepare(
          `SELECT * FROM entries
           WHERE pot_id IN (${ph}) AND deleted_at IS NOT NULL AND deleted_at >= ?`,
        )
        .bind(...treeIds, cutoff)
        .all<RawRow>(),
      db
        .prepare(
          `SELECT * FROM people
           WHERE pot_id IN (${ph}) AND deleted_at IS NOT NULL AND deleted_at >= ?`,
        )
        .bind(...treeIds, cutoff)
        .all<RawRow>(),
      db
        .prepare(
          `SELECT * FROM recurring_entries
           WHERE pot_id IN (${ph}) AND deleted_at IS NOT NULL AND deleted_at >= ?`,
        )
        .bind(...treeIds, cutoff)
        .all<RawRow>(),
      db
        .prepare(
          `SELECT * FROM due_items
           WHERE pot_id IN (${ph}) AND deleted_at IS NOT NULL AND deleted_at >= ?`,
        )
        .bind(...treeIds, cutoff)
        .all<RawRow>(),
    ]);

  const byGroup = new Map<string, DeletedItemSummary>();

  // 1. Sub-jars take precedence for a delete_group (a deleted sub-jar bundles its child entries/people).
  for (const raw of deletedPotsRes.results ?? []) {
    const pot = mapPot(raw);
    const group = pot.delete_group ?? pot.id;
    const deletedAt = pot.deleted_at ?? "";
    if (!byGroup.has(group)) {
      byGroup.set(group, {
        deleteGroup: group,
        kind: "pot",
        label: pot.name,
        detail: "Sub-jar",
        deletedAt,
        deletedBy: pot.deleted_by ?? null,
        expiresAt: expiresAtISO(deletedAt),
      });
    }
  }

  // 2. Entries & transfers
  for (const raw of deletedEntriesRes.results ?? []) {
    const entry = mapEntry(raw);
    const group = entry.delete_group ?? entry.id;
    if (byGroup.has(group)) continue;
    const deletedAt = entry.deleted_at ?? "";
    const isTransfer = Boolean(entry.transfer_group);
    byGroup.set(group, {
      deleteGroup: group,
      kind: isTransfer ? "transfer" : "entry",
      label: isTransfer
        ? `Move · ${formatCurrency(symbol, entry.amount)}`
        : `${entry.direction === "in" ? "+" : "−"}${formatCurrency(symbol, entry.amount)}`,
      detail: entry.note ?? entry.entry_date,
      deletedAt,
      deletedBy: entry.deleted_by ?? null,
      expiresAt: expiresAtISO(deletedAt),
    });
  }

  // 3. People
  for (const raw of deletedPeopleRes.results ?? []) {
    const person = mapPerson(raw);
    const group = person.delete_group ?? person.id;
    if (byGroup.has(group)) continue;
    const deletedAt = person.deleted_at ?? "";
    byGroup.set(group, {
      deleteGroup: group,
      kind: "person",
      label: person.name,
      detail: "Person",
      deletedAt,
      deletedBy: person.deleted_by ?? null,
      expiresAt: expiresAtISO(deletedAt),
    });
  }

  // 4. Repeats
  for (const raw of deletedRecurringRes.results ?? []) {
    const rule = mapRecurring(raw);
    const group = rule.delete_group ?? rule.id;
    if (byGroup.has(group)) continue;
    const deletedAt = rule.deleted_at ?? "";
    byGroup.set(group, {
      deleteGroup: group,
      kind: "recurring",
      label: `${rule.frequency} · ${formatCurrency(symbol, rule.amount)}`,
      detail: rule.note ?? `Next ${rule.next_date}`,
      deletedAt,
      deletedBy: rule.deleted_by ?? null,
      expiresAt: expiresAtISO(deletedAt),
    });
  }

  // 5. Due items
  for (const raw of deletedDueRes.results ?? []) {
    const item = mapDueItem(raw);
    const group = item.delete_group ?? item.id;
    if (byGroup.has(group)) continue;
    const deletedAt = item.deleted_at ?? "";
    byGroup.set(group, {
      deleteGroup: group,
      kind: "due_item",
      label: item.label,
      detail: `Due ${item.due_date} · ${formatCurrency(symbol, item.due_cents)}`,
      deletedAt,
      deletedBy: item.deleted_by ?? null,
      expiresAt: expiresAtISO(deletedAt),
    });
  }

  return [...byGroup.values()].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

export async function restoreDeleteGroup(
  token: string,
  deleteGroup: string,
): Promise<{ ok: true; restoredCount: number }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can restore deleted items");

  const db = await getDb();
  // Opportunistically purge expired rows (> 30 days) and sweep their R2/xAI storage.
  try {
    await purgeExpiredSoftDeletes(resolved.pot.id);
  } catch (err) {
    console.error("[listDeletedItems] purgeExpiredSoftDeletes failed", err);
  }
  const tree = await loadFullTreeIncludingDeleted(resolved.pot.id);
  const treeIds = tree.map((p) => p.id);
  const ph = placeholders(treeIds.length);
  const cutoff = retentionCutoffISO();

  const [potsRes, entriesRes, peopleRes, recurringRes, dueRes] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM pots WHERE id IN (${ph}) AND delete_group = ? AND deleted_at IS NOT NULL`,
      )
      .bind(...treeIds, deleteGroup)
      .all<RawRow>(),
    db
      .prepare(
        `SELECT * FROM entries WHERE pot_id IN (${ph}) AND delete_group = ? AND deleted_at IS NOT NULL`,
      )
      .bind(...treeIds, deleteGroup)
      .all<RawRow>(),
    db
      .prepare(
        `SELECT * FROM people WHERE pot_id IN (${ph}) AND delete_group = ? AND deleted_at IS NOT NULL`,
      )
      .bind(...treeIds, deleteGroup)
      .all<RawRow>(),
    db
      .prepare(
        `SELECT * FROM recurring_entries WHERE pot_id IN (${ph}) AND delete_group = ? AND deleted_at IS NOT NULL`,
      )
      .bind(...treeIds, deleteGroup)
      .all<RawRow>(),
    db
      .prepare(
        `SELECT * FROM due_items WHERE pot_id IN (${ph}) AND delete_group = ? AND deleted_at IS NOT NULL`,
      )
      .bind(...treeIds, deleteGroup)
      .all<RawRow>(),
  ]);

  const pots = (potsRes.results ?? []).map(mapPot);
  const entries = (entriesRes.results ?? []).map(mapEntry);
  const people = (peopleRes.results ?? []).map(mapPerson);
  const recurring = (recurringRes.results ?? []).map(mapRecurring);
  const dueItems = (dueRes.results ?? []).map(mapDueItem);

  const total = pots.length + entries.length + people.length + recurring.length + dueItems.length;
  if (total === 0) throw new Error("Nothing to restore for this item");

  const allDeletedAts = [
    ...pots.map((r) => r.deleted_at ?? ""),
    ...entries.map((r) => r.deleted_at ?? ""),
    ...people.map((r) => r.deleted_at ?? ""),
    ...recurring.map((r) => r.deleted_at ?? ""),
    ...dueItems.map((r) => r.deleted_at ?? ""),
  ].filter(Boolean);

  if (allDeletedAts.some((ts) => ts < cutoff)) {
    throw new Error("This deleted item is past the 30-day restore window");
  }

  // Ensure no restored row would be orphaned under a still-deleted parent or transfer counterparty pot.
  const restoringPotIds = new Set(pots.map((p) => p.id));
  const activePotIds = new Set(tree.filter((p) => !p.deleted_at).map((p) => p.id));
  const potWillBeActive = (potId: string) => activePotIds.has(potId) || restoringPotIds.has(potId);

  for (const pot of pots) {
    if (pot.parent_pot_id && !potWillBeActive(pot.parent_pot_id)) {
      throw new Error("Restore the parent jar first before restoring this sub-jar");
    }
  }
  for (const entry of entries) {
    if (!potWillBeActive(entry.pot_id)) {
      throw new Error("Restore the jar this entry belongs to first");
    }
    if (entry.transfer_pot_id && !potWillBeActive(entry.transfer_pot_id)) {
      throw new Error("Restore the linked sub-jar first before restoring this move");
    }
  }
  for (const person of people) {
    if (!potWillBeActive(person.pot_id)) {
      throw new Error("Restore the jar this person belongs to first");
    }
  }
  for (const rule of recurring) {
    if (!potWillBeActive(rule.pot_id)) {
      throw new Error("Restore the jar this repeat belongs to first");
    }
  }
  for (const item of dueItems) {
    if (!potWillBeActive(item.pot_id)) {
      throw new Error("Restore the jar this due item belongs to first");
    }
  }

  // Check for active person name collisions before restoring any people rows.
  for (const person of people) {
    const collision = await db
      .prepare(
        `SELECT id FROM people
         WHERE pot_id = ? AND name = ? AND deleted_at IS NULL
         LIMIT 1`,
      )
      .bind(person.pot_id, person.name)
      .first<{ id: string }>();
    if (collision) {
      throw new Error(
        `Can't restore "${person.name}" because an active person with that name already exists`,
      );
    }
  }

  const audit = await resolveAuditActor(resolved.link.id);
  const stmts: D1PreparedStatement[] = [];

  if (pots.length > 0) {
    stmts.push(
      db
        .prepare(
          `UPDATE pots SET deleted_at = NULL, deleted_by = NULL, delete_group = NULL
           WHERE id IN (${ph}) AND delete_group = ?`,
        )
        .bind(...treeIds, deleteGroup),
    );
  }
  if (people.length > 0) {
    stmts.push(
      db
        .prepare(
          `UPDATE people SET deleted_at = NULL, deleted_by = NULL, delete_group = NULL
           WHERE pot_id IN (${ph}) AND delete_group = ?`,
        )
        .bind(...treeIds, deleteGroup),
    );
  }
  if (recurring.length > 0) {
    stmts.push(
      db
        .prepare(
          `UPDATE recurring_entries SET deleted_at = NULL, deleted_by = NULL, delete_group = NULL
           WHERE pot_id IN (${ph}) AND delete_group = ?`,
        )
        .bind(...treeIds, deleteGroup),
    );
  }
  if (entries.length > 0) {
    stmts.push(
      db
        .prepare(
          `UPDATE entries SET deleted_at = NULL, deleted_by = NULL, delete_group = NULL
           WHERE pot_id IN (${ph}) AND delete_group = ?`,
        )
        .bind(...treeIds, deleteGroup),
    );
  }
  if (dueItems.length > 0) {
    stmts.push(
      db
        .prepare(
          `UPDATE due_items SET deleted_at = NULL, deleted_by = NULL, delete_group = NULL
           WHERE pot_id IN (${ph}) AND delete_group = ?`,
        )
        .bind(...treeIds, deleteGroup),
    );
  }

  stmts.push(
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "restore",
      entity:
        pots.length > 0
          ? "pot"
          : people.length > 0
            ? "person"
            : recurring.length > 0
              ? "recurring"
              : dueItems.length > 0
                ? "due_item"
                : "entry",
      entityId: deleteGroup,
      after: {
        pots: pots.map((p) => p.id),
        entries: entries.map((e) => e.id),
        people: people.map((p) => p.id),
        recurring: recurring.map((r) => r.id),
        due_items: dueItems.map((d) => d.id),
      },
    }),
  );

  await db.batch(stmts);
  return { ok: true, restoredCount: total };
}

/**
 * Permanently removes rows past the 30-day retention window for a jar tree.
 * Runs `onPotDeleted` (sweeping R2 uploads and xAI collections) ONLY here,
 * right before expired soft-deleted pots are hard-deleted.
 */
export async function purgeExpiredSoftDeletes(rootPotId: string): Promise<{ purgedPots: number }> {
  const db = await getDb();
  const tree = await loadFullTreeIncludingDeleted(rootPotId);
  const treeIds = tree.map((p) => p.id);
  if (treeIds.length === 0) return { purgedPots: 0 };

  const ph = placeholders(treeIds.length);
  const cutoff = retentionCutoffISO();

  const expiredPotsRes = await db
    .prepare(
      `SELECT id FROM pots
       WHERE id IN (${ph}) AND id <> ? AND deleted_at IS NOT NULL AND deleted_at < ?`,
    )
    .bind(...treeIds, rootPotId, cutoff)
    .all<{ id: string }>();

  const expiredPotIds = (expiredPotsRes.results ?? []).map((r) => r.id);
  if (expiredPotIds.length > 0) {
    const { onPotDeleted } = await import("@/brain/sources.server");
    for (const potId of expiredPotIds) {
      await onPotDeleted(potId);
    }
  }

  await db.batch([
    db
      .prepare(`DELETE FROM entries WHERE pot_id IN (${ph}) AND deleted_at IS NOT NULL AND deleted_at < ?`)
      .bind(...treeIds, cutoff),
    db
      .prepare(
        `DELETE FROM recurring_entries WHERE pot_id IN (${ph}) AND deleted_at IS NOT NULL AND deleted_at < ?`,
      )
      .bind(...treeIds, cutoff),
    db
      .prepare(`DELETE FROM people WHERE pot_id IN (${ph}) AND deleted_at IS NOT NULL AND deleted_at < ?`)
      .bind(...treeIds, cutoff),
    db
      .prepare(`DELETE FROM due_items WHERE pot_id IN (${ph}) AND deleted_at IS NOT NULL AND deleted_at < ?`)
      .bind(...treeIds, cutoff),
    ...(expiredPotIds.length > 0
      ? [
          db
            .prepare(`DELETE FROM pots WHERE id IN (${placeholders(expiredPotIds.length)})`)
            .bind(...expiredPotIds),
        ]
      : []),
  ]);

  return { purgedPots: expiredPotIds.length };
}

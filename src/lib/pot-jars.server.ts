import crypto from "crypto";
import { getDb } from "./cf-env.server";
import { mapPot, placeholders, type RawRow } from "@/db/mappers";
import type { AuditSource } from "@/db/types";
import { buildAuditStatement, resolveAuditActor } from "./audit.server";
import type { LinkableJar } from "./jar-types";
import { collectSubtreeIds } from "./jar-totals";
import { adoptOutsidePeople } from "./people-repair.server";
import { toPotConfig, type EntryDirection } from "./pot-types";
import { getOptionalUserId, requireUserId } from "./session.server";
import { loadSubtree, resolveScope } from "./pot-scope.server";

export async function createSubJar(
  token: string,
  input: {
    parentPotId?: string | undefined;
    name: string;
    currency?: string | undefined;
    currencySymbol?: string | undefined;
    auditSource?: AuditSource | undefined;
  },
) {
  const { resolved, scope } = await resolveScope(token, input.parentPotId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can add sub-jars");

  const db = await getDb();
  const id = crypto.randomUUID();
  const currency = input.currency ?? resolved.pot.currency;
  const currencySymbol = input.currencySymbol ?? resolved.pot.currency_symbol;
  const audit = await resolveAuditActor(resolved.link.id, input.auditSource);

  await db.batch([
    db
      .prepare(
        `INSERT INTO pots (id, name, currency, currency_symbol, owner_user_id, parent_pot_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, input.name, currency, currencySymbol, resolved.ownerUserId, scope.id),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "create",
      entity: "pot",
      entityId: id,
      after: { name: input.name, parent_pot_id: scope.id, currency },
    }),
  ]);

  const row = await db.prepare(`SELECT * FROM pots WHERE id = ? LIMIT 1`).bind(id).first<RawRow>();
  if (!row) throw new Error("Failed to create sub-jar");
  return toPotConfig(mapPot(row));
}

export async function listLinkableJars(
  token: string,
  potId?: string | undefined,
): Promise<LinkableJar[]> {
  const { resolved, tree } = await resolveScope(token, potId);
  if (resolved.link.role !== "owner") return [];

  const userId = await getOptionalUserId();
  if (!userId) return [];

  const db = await getDb();
  const res = await db
    .prepare(
      `SELECT p.id, p.name, p.currency, p.currency_symbol, p.parent_pot_id, p.owner_user_id
       FROM saved_jars sj
       JOIN pots p ON p.id = sj.pot_id
       WHERE sj.user_id = ? AND sj.role = 'owner' AND p.deleted_at IS NULL`,
    )
    .bind(userId)
    .all<RawRow>();

  const treeIds = new Set(tree.map((p) => p.id));

  return (res.results ?? []).flatMap((row) => {
    const pot = mapPot(row);
    if (pot.owner_user_id !== userId) return [];
    if (pot.parent_pot_id) return [];
    if (treeIds.has(pot.id)) return [];
    return [
      {
        id: pot.id,
        name: pot.name,
        currency: pot.currency,
        currency_symbol: pot.currency_symbol,
      },
    ];
  });
}

export async function linkSubJar(
  token: string,
  parentPotId: string | undefined,
  childPotId: string,
): Promise<{ ok: true; potId: string; name: string }> {
  const userId = await requireUserId();
  const { resolved, scope, tree } = await resolveScope(token, parentPotId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can link jars");

  const db = await getDb();
  const childRaw = await db
    .prepare(`SELECT * FROM pots WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
    .bind(childPotId)
    .first<RawRow>();
  const child = childRaw ? mapPot(childRaw) : null;

  if (!child) throw new Error("That jar doesn't exist anymore");
  if (child.owner_user_id !== userId) {
    throw new Error("You can only move a jar you own into another jar");
  }
  if (child.id === scope.id || child.id === resolved.pot.id) {
    throw new Error("That's this jar");
  }
  if (child.parent_pot_id) throw new Error("That jar is already inside another jar");

  const childTree = await loadSubtree(child.id);
  if (childTree.some((p) => p.id === scope.id || p.id === resolved.pot.id)) {
    throw new Error("Can't link a jar inside itself");
  }

  const joinedIds = [...new Set([...tree.map((pot) => pot.id), ...childTree.map((pot) => pot.id)])];
  await adoptOutsidePeople(resolved.pot.id, joinedIds);

  const audit = await resolveAuditActor(resolved.link.id);
  await db.batch([
    db.prepare(`UPDATE pots SET parent_pot_id = ? WHERE id = ?`).bind(scope.id, child.id),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "link",
      entity: "pot",
      entityId: child.id,
      before: { parent_pot_id: null },
      after: { parent_pot_id: scope.id },
    }),
  ]);
  return { ok: true, potId: child.id, name: child.name };
}

export async function unlinkSubJar(token: string, potId: string) {
  const { resolved, scope, tree } = await resolveScope(token, potId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can unlink jars");
  if (!scope.parent_pot_id) throw new Error("The top jar can't be unlinked");

  const leaving = collectSubtreeIds(tree, scope.id);
  const remainingTreeIds = tree.map((pot) => pot.id).filter((id) => !leaving.has(id));
  await adoptOutsidePeople(scope.parent_pot_id, remainingTreeIds);

  const db = await getDb();
  const audit = await resolveAuditActor(resolved.link.id);
  await db.batch([
    db.prepare(`UPDATE pots SET parent_pot_id = NULL WHERE id = ?`).bind(scope.id),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "unlink",
      entity: "pot",
      entityId: scope.id,
      before: { parent_pot_id: scope.parent_pot_id },
      after: { parent_pot_id: null },
    }),
  ]);
  return { ok: true };
}

export async function renameSubJar(token: string, potId: string, name: string) {
  const { resolved, scope } = await resolveScope(token, potId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can rename jars");
  const db = await getDb();
  const audit = await resolveAuditActor(resolved.link.id);
  await db.batch([
    db.prepare(`UPDATE pots SET name = ? WHERE id = ? AND deleted_at IS NULL`).bind(name, scope.id),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "update",
      entity: "pot",
      entityId: scope.id,
      before: { name: scope.name },
      after: { name },
    }),
  ]);
  return { ok: true };
}

/**
 * Soft-deletes a sub-jar and its entire subtree under one shared `delete_group`
 * so the sub-jar, its entries, repeats, people, and parent transfer entries can
 * be restored together within 30 days.
 *
 * Intentionally skips `onPotDeleted` (R2 + xAI sweep) so Jar Brain files stay
 * intact for restore; `purgeExpiredSoftDeletes` runs `onPotDeleted` when expired
 * rows are hard-deleted after 30 days.
 */
export async function deleteSubJar(
  token: string,
  potId: string,
  auditSource?: AuditSource,
) {
  const { resolved, scope, tree } = await resolveScope(token, potId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can delete jars");
  if (scope.id === resolved.pot.id) throw new Error("You can't delete the top jar from here");

  const db = await getDb();
  const subtreeIds = [...collectSubtreeIds(tree, scope.id)];
  const ph = placeholders(subtreeIds.length);
  const audit = await resolveAuditActor(resolved.link.id, auditSource);
  const nowIso = new Date().toISOString();
  const deleteGroup = crypto.randomUUID();

  await db.batch([
    // 1. Soft-delete parent transfer entries pointing into the deleted subtree
    //    (keeps today's rule that moved money returns to the parent).
    db
      .prepare(
        `UPDATE entries
         SET deleted_at = ?, deleted_by = ?, delete_group = ?
         WHERE transfer_pot_id IN (${ph}) AND deleted_at IS NULL`,
      )
      .bind(nowIso, audit.actor, deleteGroup, ...subtreeIds),
    // 2. Soft-delete all entries inside the subtree.
    db
      .prepare(
        `UPDATE entries
         SET deleted_at = ?, deleted_by = ?, delete_group = ?
         WHERE pot_id IN (${ph}) AND deleted_at IS NULL`,
      )
      .bind(nowIso, audit.actor, deleteGroup, ...subtreeIds),
    // 3. Soft-delete all repeats inside the subtree.
    db
      .prepare(
        `UPDATE recurring_entries
         SET deleted_at = ?, deleted_by = ?, delete_group = ?
         WHERE pot_id IN (${ph}) AND deleted_at IS NULL`,
      )
      .bind(nowIso, audit.actor, deleteGroup, ...subtreeIds),
    // 4. Soft-delete all people belonging to pots inside the subtree.
    db
      .prepare(
        `UPDATE people
         SET deleted_at = ?, deleted_by = ?, delete_group = ?
         WHERE pot_id IN (${ph}) AND deleted_at IS NULL`,
      )
      .bind(nowIso, audit.actor, deleteGroup, ...subtreeIds),
    // 5. Soft-delete all due items belonging to pots inside the subtree.
    db
      .prepare(
        `UPDATE due_items
         SET deleted_at = ?, deleted_by = ?, delete_group = ?
         WHERE pot_id IN (${ph}) AND deleted_at IS NULL`,
      )
      .bind(nowIso, audit.actor, deleteGroup, ...subtreeIds),
    // 6. Soft-delete the sub-jar and its descendant pots.
    db
      .prepare(
        `UPDATE pots
         SET deleted_at = ?, deleted_by = ?, delete_group = ?
         WHERE id IN (${ph}) AND deleted_at IS NULL`,
      )
      .bind(nowIso, audit.actor, deleteGroup, ...subtreeIds),
    // 6. Audit record.
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "delete",
      entity: "pot",
      entityId: scope.id,
      before: {
        name: scope.name,
        parent_pot_id: scope.parent_pot_id,
        subtree_ids: subtreeIds,
        delete_group: deleteGroup,
      },
      after: null,
    }),
  ]);

  return { ok: true };
}

export async function allocateToSubJar(
  token: string,
  input: {
    fromPotId?: string | undefined;
    toPotId?: string | undefined;
    newSubJarName?: string | undefined;
    direction?: EntryDirection | undefined;
    amount: number;
    entryDate: string;
    note?: string | undefined;
    auditSource?: AuditSource | undefined;
  },
) {
  const { resolved, scope, tree } = await resolveScope(token, input.fromPotId);
  const role = resolved.link.role;
  if (role !== "owner" && role !== "editor") {
    throw new Error("Not allowed to move money between jars");
  }

  const intoChild = (input.direction ?? "in") === "in";
  let child: { id: string; name: string } | undefined;
  let createdId: string | undefined;

  if (input.newSubJarName) {
    if (!intoChild) throw new Error("Start a jar by dropping in, not taking out");
    const created = await createSubJar(token, {
      parentPotId: scope.id,
      name: input.newSubJarName,
      auditSource: input.auditSource,
    });
    createdId = created.id;
    child = { id: created.id, name: created.name };
  } else {
    const match = input.toPotId ? tree.find((p) => p.id === input.toPotId) : undefined;
    if (!match || match.parent_pot_id !== scope.id) {
      throw new Error("That jar isn't inside this one");
    }
    child = { id: match.id, name: match.name };
  }

  const db = await getDb();
  const group = crypto.randomUUID();
  const parentEntryId = crypto.randomUUID();
  const childEntryId = crypto.randomUUID();
  const parentNote = input.note ?? (intoChild ? `To ${child.name}` : `From ${child.name}`);
  const childNote = input.note ?? (intoChild ? `From ${scope.name}` : `To ${scope.name}`);
  const audit = await resolveAuditActor(resolved.link.id, input.auditSource);

  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO entries (id, pot_id, direction, amount, entry_date, note, transfer_pot_id, transfer_group)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          parentEntryId,
          scope.id,
          intoChild ? "out" : "in",
          input.amount,
          input.entryDate,
          parentNote,
          child.id,
          group,
        ),
      db
        .prepare(
          `INSERT INTO entries (id, pot_id, direction, amount, entry_date, note, transfer_pot_id, transfer_group)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          childEntryId,
          child.id,
          intoChild ? "in" : "out",
          input.amount,
          input.entryDate,
          childNote,
          scope.id,
          group,
        ),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "create",
        entity: "transfer",
        entityId: group,
        after: {
          from_pot_id: intoChild ? scope.id : child.id,
          to_pot_id: intoChild ? child.id : scope.id,
          amount: input.amount,
          entry_date: input.entryDate,
          note: input.note ?? null,
        },
      }),
    ]);

    return {
      ok: true as const,
      transferGroup: group,
      outEntryId: intoChild ? parentEntryId : childEntryId,
      inEntryId: intoChild ? childEntryId : parentEntryId,
      jarName: child.name,
    };
  } catch (err) {
    if (createdId) {
      await db.prepare(`DELETE FROM pots WHERE id = ?`).bind(createdId).run();
    }
    throw err;
  }
}

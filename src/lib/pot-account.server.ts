import { getDb } from "./cf-env.server";
import { fromBool, mapPerson, mapPot, placeholders, type RawRow } from "@/db/mappers";
import { toPotConfig, type Person, type PotConfig, type SavedJar } from "./pot-types";
import { ROLE_RANK, type ShareRole } from "./roles";
import { getOptionalUserId, requireUserId } from "./session.server";
import {
  generateToken,
  hashToken,
  loadSubtree,
  resolveLink,
  resolveScope,
} from "./pot-scope.server";

export async function createPot(input: {
  name: string;
  currency: string;
  currencySymbol: string;
}): Promise<{ pot: PotConfig; token: string; linkedToAccount: boolean }> {
  const db = await getDb();
  const userId = await getOptionalUserId();
  const potId = crypto.randomUUID();

  const potRaw = await db
    .prepare(
      `INSERT INTO pots (id, name, currency, currency_symbol, owner_user_id)
       VALUES (?, ?, ?, ?, ?)
       RETURNING *`,
    )
    .bind(potId, input.name, input.currency, input.currencySymbol, userId)
    .first<RawRow>();

  if (!potRaw) throw new Error("Failed to create pot");
  const pot = mapPot(potRaw);

  const ownerToken = generateToken();
  await db
    .prepare(
      `INSERT INTO share_links (id, pot_id, token_hash, role, label)
       VALUES (?, ?, ?, 'owner', 'Owner')`,
    )
    .bind(crypto.randomUUID(), pot.id, hashToken(ownerToken))
    .run();

  if (userId) {
    await upsertSavedJar(userId, pot.id, ownerToken, "owner");
  }

  return {
    pot: toPotConfig(pot),
    token: ownerToken,
    linkedToAccount: Boolean(userId),
  };
}

export async function previewJar(token: string): Promise<{ name: string; role: ShareRole } | null> {
  const resolved = await resolveLink(token);
  if (!resolved) return null;
  return { name: resolved.pot.name, role: resolved.link.role };
}

async function upsertSavedJar(userId: string, potId: string, token: string, role: ShareRole) {
  const db = await getDb();
  await db
    .prepare(
      `INSERT INTO saved_jars (user_id, pot_id, token, role)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, pot_id) DO UPDATE SET token = excluded.token, role = excluded.role`,
    )
    .bind(userId, potId, token, role)
    .run();
}

export async function claimJar(
  token: string,
): Promise<{ ok: true; alreadyLinked: boolean; role: ShareRole; potName: string }> {
  const userId = await requireUserId();
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("This link doesn't work anymore.");

  const role = resolved.link.role;
  const db = await getDb();

  const existing = await db
    .prepare(`SELECT role FROM saved_jars WHERE user_id = ? AND pot_id = ? LIMIT 1`)
    .bind(userId, resolved.pot.id)
    .first<{ role: string }>();

  const existingRole = (existing?.role as ShareRole | undefined) ?? null;
  const alreadyLinked = existingRole !== null;

  if (role === "owner") {
    const pot = await db
      .prepare(`SELECT id, owner_user_id FROM pots WHERE id = ? LIMIT 1`)
      .bind(resolved.pot.id)
      .first<{ id: string; owner_user_id: string | null }>();

    if (!pot) throw new Error("Jar not found");

    if (pot.owner_user_id && pot.owner_user_id !== userId) {
      throw new Error("This jar is already saved to a different email.");
    }

    if (!pot.owner_user_id) {
      const updated = await db
        .prepare(
          `UPDATE pots SET owner_user_id = ?
           WHERE id = ? AND owner_user_id IS NULL
           RETURNING id`,
        )
        .bind(userId, pot.id)
        .first<{ id: string }>();

      if (!updated) {
        const again = await db
          .prepare(`SELECT owner_user_id FROM pots WHERE id = ? LIMIT 1`)
          .bind(pot.id)
          .first<{ owner_user_id: string | null }>();
        if (again?.owner_user_id !== userId) {
          throw new Error("This jar is already saved to a different email.");
        }
      }
    }
  }

  if (existingRole && ROLE_RANK[existingRole] > ROLE_RANK[role]) {
    return { ok: true, alreadyLinked, role: existingRole, potName: resolved.pot.name };
  }

  await upsertSavedJar(userId, resolved.pot.id, token, role);
  return { ok: true, alreadyLinked, role, potName: resolved.pot.name };
}

async function mintOwnerToken(potId: string): Promise<string> {
  const db = await getDb();
  const token = generateToken();
  await db
    .prepare(
      `INSERT INTO share_links (id, pot_id, token_hash, role, label)
       VALUES (?, ?, ?, 'owner', 'Saved jar')`,
    )
    .bind(crypto.randomUUID(), potId, hashToken(token))
    .run();
  return token;
}

export async function listMyJars(): Promise<SavedJar[]> {
  const userId = await requireUserId();
  const db = await getDb();

  const savedRes = await db
    .prepare(
      `SELECT
         sj.pot_id, sj.token, sj.role,
         p.id AS p_id, p.name AS p_name, p.currency AS p_currency,
         p.currency_symbol AS p_currency_symbol, p.created_at AS p_created_at,
         p.owner_user_id AS p_owner_user_id, p.parent_pot_id AS p_parent_pot_id
       FROM saved_jars sj
       JOIN pots p ON p.id = sj.pot_id
       WHERE sj.user_id = ?`,
    )
    .bind(userId)
    .all<RawRow>();

  const saved = savedRes.results ?? [];
  if (saved.length === 0) return [];

  const HASH_CHUNK = 50;
  const hashes = saved.map((row) => hashToken(String(row["token"])));
  const liveByHash = new Map<string, { token_hash: string; pot_id: string; role: string }>();

  for (let i = 0; i < hashes.length; i += HASH_CHUNK) {
    const chunk = hashes.slice(i, i + HASH_CHUNK);
    const linksRes = await db
      .prepare(
        `SELECT token_hash, pot_id, role
         FROM share_links
         WHERE token_hash IN (${placeholders(chunk.length)}) AND revoked = 0`,
      )
      .bind(...chunk)
      .all<{ token_hash: string; pot_id: string; role: string }>();

    for (const link of linksRes.results ?? []) {
      liveByHash.set(link.token_hash, link);
    }
  }

  const jars: SavedJar[] = [];
  const deadPotIds: string[] = [];
  const bookkeeping: Promise<unknown>[] = [];

  for (const [index, row] of saved.entries()) {
    if (row["p_parent_pot_id"]) continue;

    const potId = String(row["p_id"]);
    const storedRole = row["role"] as ShareRole;
    const isVerifiedOwner = row["p_owner_user_id"] === userId;
    const live = liveByHash.get(hashes[index]!);

    let token: string;
    let role: ShareRole;
    let changed = false;

    if (live && live.pot_id === potId) {
      token = String(row["token"]);
      role = live.role as ShareRole;
      changed = role !== storedRole;
    } else if (isVerifiedOwner && storedRole === "owner") {
      token = await mintOwnerToken(potId);
      role = "owner";
      changed = true;
    } else {
      deadPotIds.push(potId);
      continue;
    }

    if (changed) {
      bookkeeping.push(upsertSavedJar(userId, potId, token, role));
    }

    jars.push({
      id: potId,
      name: String(row["p_name"]),
      currency: String(row["p_currency"]),
      currency_symbol: String(row["p_currency_symbol"]),
      created_at: String(row["p_created_at"]),
      token,
      role,
    });
  }

  if (deadPotIds.length > 0) {
    bookkeeping.push(
      db
        .prepare(
          `DELETE FROM saved_jars WHERE user_id = ? AND pot_id IN (${placeholders(deadPotIds.length)})`,
        )
        .bind(userId, ...deadPotIds)
        .run(),
    );
  }

  const settled = await Promise.allSettled(bookkeeping);
  for (const result of settled) {
    if (result.status === "rejected") {
      console.error("[listMyJars] bookkeeping write failed", result.reason);
    }
  }

  return jars.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function upsertPerson(
  token: string,
  input: {
    id?: string | undefined;
    name: string;
    note?: string | undefined;
    archived?: boolean | undefined;
  },
) {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can manage people");

  const db = await getDb();
  const treeIds = (await loadSubtree(resolved.pot.id)).map((p) => p.id);
  const ph = placeholders(treeIds.length);

  if (input.id) {
    const existing = await db
      .prepare(`SELECT id, pot_id FROM people WHERE id = ? LIMIT 1`)
      .bind(input.id)
      .first<{ id: string; pot_id: string }>();
    if (!existing) throw new Error("Person not found");

    const inTree = treeIds.includes(existing.pot_id);
    if (!inTree) {
      const [entryCountRow, recurringCountRow] = await Promise.all([
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM entries WHERE pot_id IN (${ph}) AND person_id = ?`)
          .bind(...treeIds, input.id)
          .first<{ cnt: number }>(),
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM recurring_entries WHERE pot_id IN (${ph}) AND person_id = ?`)
          .bind(...treeIds, input.id)
          .first<{ cnt: number }>(),
      ]);
      const isTaggedInTree = (entryCountRow?.cnt ?? 0) > 0 || (recurringCountRow?.cnt ?? 0) > 0;
      if (!isTaggedInTree) throw new Error("Person not found");

      const [origEntriesRow, origRecurringRow] = await Promise.all([
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM entries WHERE pot_id = ? AND person_id = ?`)
          .bind(existing.pot_id, input.id)
          .first<{ cnt: number }>(),
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM recurring_entries WHERE pot_id = ? AND person_id = ?`)
          .bind(existing.pot_id, input.id)
          .first<{ cnt: number }>(),
      ]);

      const usedInOriginal = (origEntriesRow?.cnt ?? 0) > 0 || (origRecurringRow?.cnt ?? 0) > 0;
      if (usedInOriginal) {
        const clonedRaw = await db
          .prepare(
            `INSERT INTO people (id, pot_id, name, note, archived)
             VALUES (?, ?, ?, ?, ?)
             RETURNING *`,
          )
          .bind(
            crypto.randomUUID(),
            resolved.pot.id,
            input.name,
            input.note ?? null,
            fromBool(input.archived ?? false),
          )
          .first<RawRow>();
        if (!clonedRaw) throw new Error("Failed to update person");
        const cloned = mapPerson(clonedRaw);

        await Promise.all([
          db
            .prepare(`UPDATE entries SET person_id = ? WHERE pot_id IN (${ph}) AND person_id = ?`)
            .bind(cloned.id, ...treeIds, input.id)
            .run(),
          db
            .prepare(`UPDATE recurring_entries SET person_id = ? WHERE pot_id IN (${ph}) AND person_id = ?`)
            .bind(cloned.id, ...treeIds, input.id)
            .run(),
        ]);
        return cloned as Person;
      }
    }

    const updatedRaw = await db
      .prepare(
        `UPDATE people
         SET name = ?, note = ?, archived = ?, pot_id = ?
         WHERE id = ?
         RETURNING *`,
      )
      .bind(
        input.name,
        input.note ?? null,
        fromBool(input.archived ?? false),
        inTree ? existing.pot_id : resolved.pot.id,
        input.id,
      )
      .first<RawRow>();
    if (!updatedRaw) throw new Error("Failed to update person");
    return mapPerson(updatedRaw) as Person;
  }

  const insertedRaw = await db
    .prepare(
      `INSERT INTO people (id, pot_id, name, note)
       VALUES (?, ?, ?, ?)
       RETURNING *`,
    )
    .bind(crypto.randomUUID(), resolved.pot.id, input.name, input.note ?? null)
    .first<RawRow>();
  if (!insertedRaw) throw new Error("Failed to create person");
  return mapPerson(insertedRaw) as Person;
}

export async function deletePerson(token: string, personId: string) {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can manage people");

  const db = await getDb();
  const treeIds = (await loadSubtree(resolved.pot.id)).map((p) => p.id);
  const existing = await db
    .prepare(`SELECT id, pot_id FROM people WHERE id = ? LIMIT 1`)
    .bind(personId)
    .first<{ id: string; pot_id: string }>();
  if (!existing) throw new Error("Person not found");

  const inTree = treeIds.includes(existing.pot_id);
  if (!inTree) {
    const ph = placeholders(treeIds.length);
    const [entryCountRow, recurringCountRow] = await Promise.all([
      db
        .prepare(`SELECT COUNT(*) AS cnt FROM entries WHERE pot_id IN (${ph}) AND person_id = ?`)
        .bind(...treeIds, personId)
        .first<{ cnt: number }>(),
      db
        .prepare(`SELECT COUNT(*) AS cnt FROM recurring_entries WHERE pot_id IN (${ph}) AND person_id = ?`)
        .bind(...treeIds, personId)
        .first<{ cnt: number }>(),
    ]);
    const isTaggedInTree = (entryCountRow?.cnt ?? 0) > 0 || (recurringCountRow?.cnt ?? 0) > 0;
    if (!isTaggedInTree) throw new Error("Person not found");
  }

  await db.prepare(`DELETE FROM people WHERE id = ?`).bind(personId).run();
  return { ok: true };
}

export async function createShareLink(
  token: string,
  input: { label: string; role: ShareRole; allowedPersonIds?: string[] | undefined },
): Promise<{ token: string }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can create share links");

  const db = await getDb();
  const newToken = generateToken();

  await db
    .prepare(
      `INSERT INTO share_links (id, pot_id, token_hash, label, role, allowed_person_ids)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      resolved.pot.id,
      hashToken(newToken),
      input.label,
      input.role,
      JSON.stringify(input.allowedPersonIds ?? []),
    )
    .run();

  return { token: newToken };
}

export async function revokeShareLink(token: string, linkId: string) {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can revoke links");

  const db = await getDb();
  await db
    .prepare(`UPDATE share_links SET revoked = 1 WHERE id = ? AND pot_id = ?`)
    .bind(linkId, resolved.pot.id)
    .run();
}

export async function updatePotSettings(
  token: string,
  input: { potId?: string | undefined; name?: string | undefined },
) {
  const { resolved, scope } = await resolveScope(token, input.potId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can change settings");

  const db = await getDb();
  const updatedRaw = await db
    .prepare(`UPDATE pots SET name = ? WHERE id = ? RETURNING *`)
    .bind(input.name ?? scope.name, scope.id)
    .first<RawRow>();

  if (!updatedRaw) throw new Error("Failed to update pot settings");
  return toPotConfig(mapPot(updatedRaw));
}

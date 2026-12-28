import type { D1PreparedStatement } from "@cloudflare/workers-types";
import { getDb } from "./cf-env.server";
import { fromBool, mapPerson, mapPot, placeholders, type RawRow } from "@/db/mappers";
import { buildAuditStatement, resolveAuditActor } from "./audit.server";
import { isValidTimeZone } from "./jar-format";
import { getJarSettings } from "./jar-settings.server";
import { buildPresetSubJarStatements } from "./presets.server";
import { getPresetById } from "./presets";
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
  timezone?: string | undefined;
  personRequired?: boolean | undefined;
  presetId?: string | undefined;
}): Promise<{ pot: PotConfig; token: string; linkedToAccount: boolean }> {
  const preset = input.presetId ? getPresetById(input.presetId) : undefined;
  if (input.presetId && !preset) {
    throw new Error(`Unknown preset: ${input.presetId}`);
  }
  const db = await getDb();
  const userId = await getOptionalUserId();
  const potId = crypto.randomUUID();
  const hasValidTz = Boolean(input.timezone && isValidTimeZone(input.timezone));
  const tz = hasValidTz ? input.timezone! : (preset?.suggestedTimezone ?? "UTC");
  const personRequired = input.personRequired ?? preset?.personRequired ?? true;
  const planningEnabled = preset?.planningEnabled ?? false;
  const periodLabel = preset?.periodLabel ?? "Period";

  const ownerToken = generateToken();
  const linkId = crypto.randomUUID();
  const actor = userId ? `user:${userId}` : `link:${linkId}`;

  const presetSubJars = preset
    ? buildPresetSubJarStatements(db, {
        rootPotId: potId,
        currency: input.currency,
        currencySymbol: input.currencySymbol,
        ownerUserId: userId,
        preset,
      })
    : { stmts: [], createdSubJars: [] };

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO pots (id, name, currency, currency_symbol, owner_user_id)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(potId, input.name, input.currency, input.currencySymbol, userId),
    db
      .prepare(
        `INSERT INTO share_links (id, pot_id, token_hash, role, label)
         VALUES (?, ?, ?, 'owner', 'Owner')`,
      )
      .bind(linkId, potId, hashToken(ownerToken)),
    db
      .prepare(
        `INSERT INTO jar_settings (root_pot_id, planning_enabled, person_required, timezone, period_label, preset_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        potId,
        fromBool(planningEnabled),
        fromBool(personRequired),
        tz,
        periodLabel,
        preset?.id ?? null,
      ),
    ...presetSubJars.stmts,
    ...(userId
      ? [
          db
            .prepare(
              `INSERT INTO saved_jars (user_id, pot_id, token, role)
               VALUES (?, ?, ?, 'owner')
               ON CONFLICT(user_id, pot_id) DO UPDATE SET token = excluded.token, role = excluded.role`,
            )
            .bind(userId, potId, ownerToken),
        ]
      : []),
    buildAuditStatement(db, {
      rootPotId: potId,
      actor,
      source: userId ? "app" : "share_link",
      action: "create",
      entity: "pot",
      entityId: potId,
      after: {
        name: input.name,
        currency: input.currency,
        timezone: tz,
        person_required: personRequired,
        planning_enabled: planningEnabled,
        preset_id: preset?.id ?? null,
        created_sub_jars: presetSubJars.createdSubJars,
      },
    }),
  ];

  await db.batch(stmts);

  const potRaw = await db.prepare(`SELECT * FROM pots WHERE id = ? LIMIT 1`).bind(potId).first<RawRow>();
  if (!potRaw) throw new Error("Failed to create pot");
  const pot = mapPot(potRaw);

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
       WHERE sj.user_id = ? AND p.deleted_at IS NULL`,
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
  const audit = await resolveAuditActor(resolved.link.id);

  if (input.id) {
    const existing = await db
      .prepare(`SELECT * FROM people WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
      .bind(input.id)
      .first<RawRow>();
    if (!existing) throw new Error("Person not found");
    const existingPerson = mapPerson(existing);

    const inTree = treeIds.includes(existingPerson.pot_id);
    if (!inTree) {
      const [entryCountRow, recurringCountRow] = await Promise.all([
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM entries
             WHERE pot_id IN (${ph}) AND person_id = ? AND deleted_at IS NULL`,
          )
          .bind(...treeIds, input.id)
          .first<{ cnt: number }>(),
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM recurring_entries
             WHERE pot_id IN (${ph}) AND person_id = ? AND deleted_at IS NULL`,
          )
          .bind(...treeIds, input.id)
          .first<{ cnt: number }>(),
      ]);
      const isTaggedInTree = (entryCountRow?.cnt ?? 0) > 0 || (recurringCountRow?.cnt ?? 0) > 0;
      if (!isTaggedInTree) throw new Error("Person not found");

      const [origEntriesRow, origRecurringRow] = await Promise.all([
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM entries
             WHERE pot_id = ? AND person_id = ? AND deleted_at IS NULL`,
          )
          .bind(existingPerson.pot_id, input.id)
          .first<{ cnt: number }>(),
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM recurring_entries
             WHERE pot_id = ? AND person_id = ? AND deleted_at IS NULL`,
          )
          .bind(existingPerson.pot_id, input.id)
          .first<{ cnt: number }>(),
      ]);

      const usedInOriginal = (origEntriesRow?.cnt ?? 0) > 0 || (origRecurringRow?.cnt ?? 0) > 0;
      if (usedInOriginal) {
        const clonedId = crypto.randomUUID();
        await db.batch([
          db
            .prepare(
              `INSERT INTO people (id, pot_id, name, note, archived)
               VALUES (?, ?, ?, ?, ?)`,
            )
            .bind(
              clonedId,
              resolved.pot.id,
              input.name,
              input.note ?? null,
              fromBool(input.archived ?? false),
            ),
          db
            .prepare(`UPDATE entries SET person_id = ? WHERE pot_id IN (${ph}) AND person_id = ?`)
            .bind(clonedId, ...treeIds, input.id),
          db
            .prepare(
              `UPDATE recurring_entries SET person_id = ? WHERE pot_id IN (${ph}) AND person_id = ?`,
            )
            .bind(clonedId, ...treeIds, input.id),
          buildAuditStatement(db, {
            rootPotId: resolved.pot.id,
            actor: audit.actor,
            source: audit.source,
            action: "update",
            entity: "person",
            entityId: clonedId,
            before: { name: existingPerson.name, note: existingPerson.note, archived: existingPerson.archived },
            after: { name: input.name, note: input.note ?? null, archived: input.archived ?? false },
          }),
        ]);
        const clonedRaw = await db
          .prepare(`SELECT * FROM people WHERE id = ? LIMIT 1`)
          .bind(clonedId)
          .first<RawRow>();
        if (!clonedRaw) throw new Error("Failed to update person");
        return mapPerson(clonedRaw) as Person;
      }
    }

    await db.batch([
      db
        .prepare(
          `UPDATE people
           SET name = ?, note = ?, archived = ?, pot_id = ?
           WHERE id = ? AND deleted_at IS NULL`,
        )
        .bind(
          input.name,
          input.note ?? null,
          fromBool(input.archived ?? false),
          inTree ? existingPerson.pot_id : resolved.pot.id,
          input.id,
        ),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "update",
        entity: "person",
        entityId: input.id,
        before: { name: existingPerson.name, note: existingPerson.note, archived: existingPerson.archived },
        after: { name: input.name, note: input.note ?? null, archived: input.archived ?? false },
      }),
    ]);
    const updatedRaw = await db
      .prepare(`SELECT * FROM people WHERE id = ? LIMIT 1`)
      .bind(input.id)
      .first<RawRow>();
    if (!updatedRaw) throw new Error("Failed to update person");
    return mapPerson(updatedRaw) as Person;
  }

  const newId = crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        `INSERT INTO people (id, pot_id, name, note)
         VALUES (?, ?, ?, ?)`,
      )
      .bind(newId, resolved.pot.id, input.name, input.note ?? null),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "create",
      entity: "person",
      entityId: newId,
      after: { name: input.name, note: input.note ?? null },
    }),
  ]);
  const insertedRaw = await db
    .prepare(`SELECT * FROM people WHERE id = ? LIMIT 1`)
    .bind(newId)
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
  const existingRaw = await db
    .prepare(`SELECT * FROM people WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
    .bind(personId)
    .first<RawRow>();
  if (!existingRaw) throw new Error("Person not found");
  const existing = mapPerson(existingRaw);

  const inTree = treeIds.includes(existing.pot_id);
  if (!inTree) {
    throw new Error("That person belongs to another jar and can't be removed from here");
  }

  const audit = await resolveAuditActor(resolved.link.id);
  const nowIso = new Date().toISOString();
  const deleteGroup = crypto.randomUUID();

  await db.batch([
    db
      .prepare(
        `UPDATE people
         SET deleted_at = ?, deleted_by = ?, delete_group = ?
         WHERE id = ? AND deleted_at IS NULL`,
      )
      .bind(nowIso, audit.actor, deleteGroup, personId),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "delete",
      entity: "person",
      entityId: personId,
      before: { name: existing.name, note: existing.note, delete_group: deleteGroup },
      after: null,
    }),
  ]);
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
  const linkId = crypto.randomUUID();
  const audit = await resolveAuditActor(resolved.link.id);

  await db.batch([
    db
      .prepare(
        `INSERT INTO share_links (id, pot_id, token_hash, label, role, allowed_person_ids)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        linkId,
        resolved.pot.id,
        hashToken(newToken),
        input.label,
        input.role,
        JSON.stringify(input.allowedPersonIds ?? []),
      ),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "create",
      entity: "share_link",
      entityId: linkId,
      after: { label: input.label, role: input.role },
    }),
  ]);

  return { token: newToken };
}

export async function revokeShareLink(token: string, linkId: string) {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can revoke links");

  const db = await getDb();
  const audit = await resolveAuditActor(resolved.link.id);
  await db.batch([
    db
      .prepare(`UPDATE share_links SET revoked = 1 WHERE id = ? AND pot_id = ?`)
      .bind(linkId, resolved.pot.id),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "revoke",
      entity: "share_link",
      entityId: linkId,
      before: { revoked: false },
      after: { revoked: true },
    }),
  ]);
}

export async function updatePotSettings(
  token: string,
  input: {
    potId?: string | undefined;
    name?: string | undefined;
    timezone?: string | undefined;
    personRequired?: boolean | undefined;
    planningEnabled?: boolean | undefined;
    periodLabel?: string | undefined;
  },
) {
  const { resolved, scope } = await resolveScope(token, input.potId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can change settings");

  if (input.timezone !== undefined && !isValidTimeZone(input.timezone)) {
    throw new Error(`Invalid time zone: ${input.timezone}`);
  }

  const db = await getDb();
  const audit = await resolveAuditActor(resolved.link.id);
  const stmts: D1PreparedStatement[] = [];

  if (input.name !== undefined && input.name !== scope.name) {
    stmts.push(
      db
        .prepare(`UPDATE pots SET name = ? WHERE id = ? AND deleted_at IS NULL`)
        .bind(input.name, scope.id),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "update",
        entity: "pot",
        entityId: scope.id,
        before: { name: scope.name },
        after: { name: input.name },
      }),
    );
  }

  const hasJarSettingsPatch =
    input.timezone !== undefined ||
    input.personRequired !== undefined ||
    input.planningEnabled !== undefined ||
    input.periodLabel !== undefined;

  if (hasJarSettingsPatch) {
    const before = await getJarSettings(resolved.pot.id);
    const next = {
      planning_enabled: input.planningEnabled ?? before.planning_enabled,
      person_required: input.personRequired ?? before.person_required,
      timezone: input.timezone ?? before.timezone,
      period_label: input.periodLabel ?? before.period_label,
      preset_id: before.preset_id,
    };
    stmts.push(
      db
        .prepare(
          `INSERT INTO jar_settings (root_pot_id, planning_enabled, person_required, timezone, period_label, preset_id, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
           ON CONFLICT(root_pot_id) DO UPDATE SET
             planning_enabled = excluded.planning_enabled,
             person_required = excluded.person_required,
             timezone = excluded.timezone,
             period_label = excluded.period_label,
             preset_id = excluded.preset_id,
             updated_at = excluded.updated_at`,
        )
        .bind(
          resolved.pot.id,
          fromBool(next.planning_enabled),
          fromBool(next.person_required),
          next.timezone,
          next.period_label,
          next.preset_id,
        ),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "update",
        entity: "jar_settings",
        entityId: resolved.pot.id,
        before,
        after: next,
      }),
    );
  }

  if (stmts.length > 0) {
    await db.batch(stmts);
  }

  const updatedRaw = await db
    .prepare(`SELECT * FROM pots WHERE id = ? LIMIT 1`)
    .bind(scope.id)
    .first<RawRow>();

  if (!updatedRaw) throw new Error("Failed to update pot settings");
  return toPotConfig(mapPot(updatedRaw));
}

import type { D1PreparedStatement } from "@cloudflare/workers-types";
import { getDb } from "./cf-env.server";
import { fromBool, mapEntry, mapRecurring, placeholders, type RawRow } from "@/db/mappers";
import type { AuditSource } from "@/db/types";
import { buildAuditStatement, resolveAuditActor } from "./audit.server";
import { todayISO } from "./jar-format";
import { getJarSettings } from "./jar-settings.server";
import { toRecurringRule, type Entry, type EntryDirection, type RecurringRule } from "./pot-types";
import { advanceDate, nextOccurrenceFrom, type RecurrenceFrequency } from "./recurrence";
import type { ShareRole } from "./roles";
import { applyDueRecurring } from "./recurring.server";
import { resolveScope } from "./pot-scope.server";

async function assertActivePersonInTree(
  db: Awaited<ReturnType<typeof getDb>>,
  treeIds: string[],
  personId: string,
): Promise<void> {
  const person = await db
    .prepare(`SELECT id, pot_id FROM people WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
    .bind(personId)
    .first<{ id: string; pot_id: string }>();
  if (!person) throw new Error("Person not found");

  if (!treeIds.includes(person.pot_id)) {
    const ph = placeholders(treeIds.length);
    const [entryCountRow, recurringCountRow] = await Promise.all([
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM entries
           WHERE pot_id IN (${ph}) AND person_id = ? AND deleted_at IS NULL`,
        )
        .bind(...treeIds, personId)
        .first<{ cnt: number }>(),
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM recurring_entries
           WHERE pot_id IN (${ph}) AND person_id = ? AND deleted_at IS NULL`,
        )
        .bind(...treeIds, personId)
        .first<{ cnt: number }>(),
    ]);
    const isTaggedInTree = (entryCountRow?.cnt ?? 0) > 0 || (recurringCountRow?.cnt ?? 0) > 0;
    if (!isTaggedInTree) {
      throw new Error("Person not found");
    }
  }
}

export async function createEntry(
  token: string,
  input: {
    potId?: string | undefined;
    direction: EntryDirection;
    amount: number;
    personId?: string | null | undefined;
    entryDate: string;
    note?: string | undefined;
    recurrence?: { frequency: RecurrenceFrequency; endDate?: string | undefined } | undefined;
    auditSource?: AuditSource | undefined;
  },
): Promise<{ ok: true; recurring: boolean; entryId: string | null; jarName: string | null }> {
  const { resolved, scope, tree } = await resolveScope(token, input.potId);
  const settings = await getJarSettings(resolved.pot.id);

  const role = resolved.link.role;
  if (role === "viewer") throw new Error("Not allowed to add entries");

  const personId = input.personId ?? null;
  if (role === "scoped_editor") {
    if (!personId || !resolved.link.allowed_person_ids.includes(personId)) {
      throw new Error("Not allowed to add entries for this person");
    }
  } else if (settings.person_required && !personId) {
    throw new Error("Pick a person");
  }

  const db = await getDb();

  if (personId) {
    await assertActivePersonInTree(
      db,
      tree.map((p) => p.id),
      personId,
    );
  }

  const audit = await resolveAuditActor(resolved.link.id, input.auditSource);

  if (input.recurrence) {
    if (input.recurrence.endDate && input.recurrence.endDate < input.entryDate) {
      throw new Error("The end date is before the first payment");
    }

    const ruleId = crypto.randomUUID();
    await db.batch([
      db
        .prepare(
          `INSERT INTO recurring_entries (id, pot_id, direction, amount, person_id, note, frequency, next_date, end_date)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          ruleId,
          scope.id,
          input.direction,
          input.amount,
          personId,
          input.note ?? null,
          input.recurrence.frequency,
          input.entryDate,
          input.recurrence.endDate ?? null,
        ),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "create",
        entity: "recurring",
        entityId: ruleId,
        after: {
          pot_id: scope.id,
          direction: input.direction,
          amount: input.amount,
          person_id: personId,
          note: input.note ?? null,
          frequency: input.recurrence.frequency,
          next_date: input.entryDate,
          end_date: input.recurrence.endDate ?? null,
        },
      }),
    ]);

    await applyDueRecurring(resolved.pot.id, [scope.id], settings.timezone);
    return { ok: true, recurring: true, entryId: null, jarName: null };
  }

  const entryId = crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        `INSERT INTO entries (id, pot_id, direction, amount, person_id, entry_date, note)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        entryId,
        scope.id,
        input.direction,
        input.amount,
        personId,
        input.entryDate,
        input.note ?? null,
      ),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "create",
      entity: "entry",
      entityId: entryId,
      after: {
        pot_id: scope.id,
        direction: input.direction,
        amount: input.amount,
        person_id: personId,
        entry_date: input.entryDate,
        note: input.note ?? null,
      },
    }),
  ]);

  return { ok: true, recurring: false, entryId, jarName: null };
}

async function resolveRule(
  token: string,
  ruleId: string,
): Promise<{
  rule: RecurringRule;
  role: ShareRole;
  rootPotId: string;
  linkId: string;
  allowedPersonIds: string[];
  treeIds: string[];
}> {
  const { resolved, tree } = await resolveScope(token, undefined);
  const db = await getDb();

  const raw = await db
    .prepare(`SELECT * FROM recurring_entries WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
    .bind(ruleId)
    .first<RawRow>();

  if (!raw || !tree.some((p) => p.id === raw["pot_id"])) throw new Error("Repeat not found");
  return {
    rule: toRecurringRule(mapRecurring(raw)),
    role: resolved.link.role,
    rootPotId: resolved.pot.id,
    linkId: resolved.link.id,
    allowedPersonIds: resolved.link.allowed_person_ids,
    treeIds: tree.map((p) => p.id),
  };
}

export async function setRecurringPaused(
  token: string,
  ruleId: string,
  paused: boolean,
  auditSource?: AuditSource,
) {
  const { rule, role, rootPotId, linkId, allowedPersonIds } = await resolveRule(token, ruleId);
  if (role === "viewer") throw new Error("Not allowed to change repeats");
  if (role === "scoped_editor" && (!rule.person_id || !allowedPersonIds.includes(rule.person_id))) {
    throw new Error("Not allowed to change repeats for this person");
  }

  const db = await getDb();
  const settings = await getJarSettings(rootPotId);
  const today = todayISO(settings.timezone);
  const nextDate = paused
    ? rule.next_date
    : nextOccurrenceFrom(rule.next_date, rule.frequency, today);

  if (!paused && rule.end_date && nextDate > rule.end_date) {
    throw new Error("This repeat has already reached its end date");
  }

  const audit = await resolveAuditActor(linkId, auditSource);
  await db.batch([
    db
      .prepare(
        `UPDATE recurring_entries SET paused = ?, next_date = ?
         WHERE id = ? AND deleted_at IS NULL`,
      )
      .bind(fromBool(paused), nextDate, ruleId),
    buildAuditStatement(db, {
      rootPotId,
      actor: audit.actor,
      source: audit.source,
      action: "update",
      entity: "recurring",
      entityId: ruleId,
      before: { paused: rule.paused, next_date: rule.next_date },
      after: { paused, next_date: nextDate },
    }),
  ]);

  if (!paused) await applyDueRecurring(rootPotId, [rule.pot_id], settings.timezone);
  return { ok: true };
}

export async function updateRecurring(
  token: string,
  ruleId: string,
  input: {
    amount?: number | undefined;
    nextDate?: string | undefined;
    frequency?: RecurrenceFrequency | undefined;
    paused?: boolean | undefined;
    personId?: string | null | undefined;
    note?: string | null | undefined;
    endDate?: string | null | undefined;
    auditSource?: AuditSource | undefined;
  },
) {
  const { rule, role, rootPotId, linkId, allowedPersonIds, treeIds } = await resolveRule(
    token,
    ruleId,
  );
  if (role === "viewer") throw new Error("Not allowed to change repeats");
  if (role === "scoped_editor") {
    if (!rule.person_id || !allowedPersonIds.includes(rule.person_id)) {
      throw new Error("Not allowed to change repeats for this person");
    }
    if (input.personId !== undefined && (!input.personId || !allowedPersonIds.includes(input.personId))) {
      throw new Error("Not allowed to change repeats for this person");
    }
  }

  const db = await getDb();
  const settings = await getJarSettings(rootPotId);
  const today = todayISO(settings.timezone);
  const frequency = input.frequency ?? rule.frequency;
  const paused = input.paused ?? rule.paused;
  let nextDate = input.nextDate ?? rule.next_date;
  if (input.paused === false && input.nextDate === undefined) {
    nextDate = nextOccurrenceFrom(rule.next_date, frequency, today);
  }
  const endDate = input.endDate === undefined ? rule.end_date : input.endDate;
  if (endDate && nextDate > endDate) {
    throw new Error("This repeat has already reached its end date");
  }
  if (input.amount !== undefined && input.amount <= 0) {
    throw new Error("Amount must be greater than zero");
  }

  const nextAmount = input.amount ?? rule.amount;
  const nextPersonId = input.personId === undefined ? rule.person_id : input.personId;
  const nextNote = input.note === undefined ? rule.note : input.note;

  if (role === "scoped_editor" && (!nextPersonId || !allowedPersonIds.includes(nextPersonId))) {
    throw new Error("Not allowed to change repeats for this person");
  }
  if (settings.person_required && !nextPersonId) {
    throw new Error("Pick a person");
  }
  if (input.personId) {
    await assertActivePersonInTree(db, treeIds, input.personId);
  }

  const audit = await resolveAuditActor(linkId, input.auditSource);
  await db.batch([
    db
      .prepare(
        `UPDATE recurring_entries
         SET amount = ?, next_date = ?, frequency = ?, paused = ?, person_id = ?, note = ?, end_date = ?
         WHERE id = ? AND deleted_at IS NULL`,
      )
      .bind(
        nextAmount,
        nextDate,
        frequency,
        fromBool(paused),
        nextPersonId,
        nextNote,
        endDate,
        ruleId,
      ),
    buildAuditStatement(db, {
      rootPotId,
      actor: audit.actor,
      source: audit.source,
      action: "update",
      entity: "recurring",
      entityId: ruleId,
      before: {
        amount: rule.amount,
        next_date: rule.next_date,
        frequency: rule.frequency,
        paused: rule.paused,
        person_id: rule.person_id,
        note: rule.note,
        end_date: rule.end_date,
      },
      after: {
        amount: nextAmount,
        next_date: nextDate,
        frequency,
        paused,
        person_id: nextPersonId,
        note: nextNote,
        end_date: endDate,
      },
    }),
  ]);

  if (!paused) await applyDueRecurring(rootPotId, [rule.pot_id], settings.timezone);
  return { ok: true };
}

export async function cancelRecurring(
  token: string,
  ruleId: string,
  auditSource?: AuditSource,
) {
  const { rule, role, rootPotId, linkId, allowedPersonIds } = await resolveRule(token, ruleId);
  if (role === "viewer") throw new Error("Not allowed to change repeats");
  if (role === "scoped_editor" && (!rule.person_id || !allowedPersonIds.includes(rule.person_id))) {
    throw new Error("Not allowed to change repeats for this person");
  }

  const db = await getDb();
  const audit = await resolveAuditActor(linkId, auditSource);
  const nowIso = new Date().toISOString();
  const deleteGroup = crypto.randomUUID();

  await db.batch([
    db
      .prepare(
        `UPDATE recurring_entries
         SET deleted_at = ?, deleted_by = ?, delete_group = ?
         WHERE id = ? AND deleted_at IS NULL`,
      )
      .bind(nowIso, audit.actor, deleteGroup, rule.id),
    buildAuditStatement(db, {
      rootPotId,
      actor: audit.actor,
      source: audit.source,
      action: "delete",
      entity: "recurring",
      entityId: rule.id,
      before: { ...rule, delete_group: deleteGroup },
      after: null,
    }),
  ]);

  return { ok: true };
}

export async function updateEntry(
  token: string,
  entryId: string,
  input: {
    potId?: string | undefined;
    direction?: EntryDirection | undefined;
    amount?: number | undefined;
    personId?: string | null | undefined;
    entryDate?: string | undefined;
    note?: string | null | undefined;
    recurrence?: { frequency: RecurrenceFrequency; endDate?: string | undefined } | undefined;
    auditSource?: AuditSource | undefined;
  },
) {
  const { resolved, scope, tree } = await resolveScope(token, input.potId);
  if (resolved.link.role === "viewer") throw new Error("Not allowed to edit entries");

  const db = await getDb();
  const settings = await getJarSettings(resolved.pot.id);

  const existingRaw = await db
    .prepare(`SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
    .bind(entryId)
    .first<RawRow>();
  const existing = existingRaw ? mapEntry(existingRaw) : null;
  if (!existing || existing.pot_id !== scope.id) throw new Error("Entry not found");
  if (existing.transfer_group) {
    throw new Error("Money moved between jars can't be edited -- remove it and move it again");
  }

  const direction = input.direction ?? existing.direction;
  const amount = input.amount ?? existing.amount;
  const personId = input.personId === undefined ? existing.person_id : input.personId;
  const entryDate = input.entryDate ?? existing.entry_date;
  const note = input.note !== undefined ? input.note : existing.note;

  if (resolved.link.role === "scoped_editor") {
    if (!existing.person_id || !resolved.link.allowed_person_ids.includes(existing.person_id)) {
      throw new Error("Not allowed to edit this entry");
    }
    if (!personId || !resolved.link.allowed_person_ids.includes(personId)) {
      throw new Error("Not allowed to edit this entry");
    }
  }
  if (settings.person_required && !personId) {
    throw new Error("Pick a person");
  }
  if (input.personId) {
    await assertActivePersonInTree(
      db,
      tree.map((p) => p.id),
      input.personId,
    );
  }

  let recurringEntryId = existing.recurring_entry_id;
  const audit = await resolveAuditActor(resolved.link.id, input.auditSource);
  const stmts: D1PreparedStatement[] = [];

  if (input.recurrence) {
    if (existing.recurring_entry_id) {
      throw new Error("This entry already belongs to a repeat");
    }
    if (settings.person_required && !personId) throw new Error("A repeat needs a person");
    const nextDate = advanceDate(entryDate, input.recurrence.frequency);
    if (input.recurrence.endDate && input.recurrence.endDate < nextDate) {
      throw new Error("The end date is before the next payment");
    }
    const newRuleId = crypto.randomUUID();
    stmts.push(
      db
        .prepare(
          `INSERT INTO recurring_entries (id, pot_id, direction, amount, person_id, note, frequency, next_date, end_date)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          newRuleId,
          existing.pot_id,
          direction,
          amount,
          personId,
          note ?? null,
          input.recurrence.frequency,
          nextDate,
          input.recurrence.endDate ?? null,
        ),
    );
    recurringEntryId = newRuleId;
  }

  stmts.push(
    db
      .prepare(
        `UPDATE entries
         SET direction = ?, amount = ?, person_id = ?, entry_date = ?, note = ?, recurring_entry_id = ?
         WHERE id = ? AND deleted_at IS NULL`,
      )
      .bind(direction, amount, personId, entryDate, note, recurringEntryId, entryId),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "update",
      entity: "entry",
      entityId: entryId,
      before: {
        direction: existing.direction,
        amount: existing.amount,
        person_id: existing.person_id,
        entry_date: existing.entry_date,
        note: existing.note,
      },
      after: {
        direction,
        amount,
        person_id: personId,
        entry_date: entryDate,
        note,
        recurring_entry_id: recurringEntryId,
      },
    }),
  );

  await db.batch(stmts);
  if (input.recurrence) {
    await applyDueRecurring(resolved.pot.id, [existing.pot_id], settings.timezone);
  }

  const updatedRaw = await db
    .prepare(`SELECT * FROM entries WHERE id = ? LIMIT 1`)
    .bind(entryId)
    .first<RawRow>();
  if (!updatedRaw) throw new Error("Failed to update entry");
  return mapEntry(updatedRaw) as Entry;
}

export async function deleteEntry(
  token: string,
  entryId: string,
  potId?: string | undefined,
  auditSource?: AuditSource,
) {
  const { resolved, scope } = await resolveScope(token, potId);
  if (resolved.link.role === "viewer") throw new Error("Not allowed to delete entries");

  const db = await getDb();

  const existingRaw = await db
    .prepare(`SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
    .bind(entryId)
    .first<RawRow>();
  const existing = existingRaw ? mapEntry(existingRaw) : null;
  if (!existing) return { ok: true };
  if (existing.pot_id !== scope.id) throw new Error("Entry not found");

  if (
    resolved.link.role === "scoped_editor" &&
    !resolved.link.allowed_person_ids.includes(existing.person_id ?? "")
  ) {
    throw new Error("Not allowed to delete this entry");
  }

  const audit = await resolveAuditActor(resolved.link.id, auditSource);
  const nowIso = new Date().toISOString();
  const deleteGroup = crypto.randomUUID();

  if (existing.transfer_group) {
    await db.batch([
      db
        .prepare(
          `UPDATE entries
           SET deleted_at = ?, deleted_by = ?, delete_group = ?
           WHERE transfer_group = ? AND deleted_at IS NULL`,
        )
        .bind(nowIso, audit.actor, deleteGroup, existing.transfer_group),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "delete",
        entity: "transfer",
        entityId: existing.transfer_group,
        before: {
          entry_id: existing.id,
          amount: existing.amount,
          transfer_group: existing.transfer_group,
          delete_group: deleteGroup,
        },
        after: null,
      }),
    ]);
    return { ok: true };
  }

  await db.batch([
    db
      .prepare(
        `UPDATE entries
         SET deleted_at = ?, deleted_by = ?, delete_group = ?
         WHERE id = ? AND deleted_at IS NULL`,
      )
      .bind(nowIso, audit.actor, deleteGroup, entryId),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "delete",
      entity: "entry",
      entityId: entryId,
      before: {
        pot_id: existing.pot_id,
        direction: existing.direction,
        amount: existing.amount,
        person_id: existing.person_id,
        entry_date: existing.entry_date,
        note: existing.note,
        delete_group: deleteGroup,
      },
      after: null,
    }),
  ]);
  return { ok: true };
}

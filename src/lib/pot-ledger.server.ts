import { getDb } from "./cf-env.server";
import { fromBool, mapEntry, mapRecurring, placeholders, type RawRow } from "@/db/mappers";
import { todayISO } from "./jar-format";
import { toRecurringRule, type Entry, type EntryDirection, type RecurringRule } from "./pot-types";
import { advanceDate, nextOccurrenceFrom, type RecurrenceFrequency } from "./recurrence";
import type { ShareRole } from "./roles";
import { applyDueRecurring } from "./recurring.server";
import { resolveScope } from "./pot-scope.server";

export async function createEntry(
  token: string,
  input: {
    potId?: string | undefined;
    direction: EntryDirection;
    amount: number;
    personId: string;
    entryDate: string;
    note?: string | undefined;
    recurrence?: { frequency: RecurrenceFrequency; endDate?: string | undefined } | undefined;
  },
): Promise<{ ok: true; recurring: boolean; entryId: string | null; jarName: string | null }> {
  const { resolved, scope, tree } = await resolveScope(token, input.potId);

  const role = resolved.link.role;
  if (role === "viewer") throw new Error("Not allowed to add entries");
  if (role === "scoped_editor" && !resolved.link.allowed_person_ids.includes(input.personId)) {
    throw new Error("Not allowed to add entries for this person");
  }

  const db = await getDb();

  const person = await db
    .prepare(`SELECT id, pot_id FROM people WHERE id = ? LIMIT 1`)
    .bind(input.personId)
    .first<{ id: string; pot_id: string }>();
  if (!person) throw new Error("Person not found");

  const treeIds = tree.map((p) => p.id);
  if (!treeIds.includes(person.pot_id)) {
    const ph = placeholders(treeIds.length);
    const [entryCountRow, recurringCountRow] = await Promise.all([
      db
        .prepare(`SELECT COUNT(*) AS cnt FROM entries WHERE pot_id IN (${ph}) AND person_id = ?`)
        .bind(...treeIds, input.personId)
        .first<{ cnt: number }>(),
      db
        .prepare(`SELECT COUNT(*) AS cnt FROM recurring_entries WHERE pot_id IN (${ph}) AND person_id = ?`)
        .bind(...treeIds, input.personId)
        .first<{ cnt: number }>(),
    ]);
    const isTaggedInTree = (entryCountRow?.cnt ?? 0) > 0 || (recurringCountRow?.cnt ?? 0) > 0;
    if (!isTaggedInTree) {
      throw new Error("Person not found");
    }
  }

  if (input.recurrence) {
    if (input.recurrence.endDate && input.recurrence.endDate < input.entryDate) {
      throw new Error("The end date is before the first payment");
    }

    await db
      .prepare(
        `INSERT INTO recurring_entries (id, pot_id, direction, amount, person_id, note, frequency, next_date, end_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        scope.id,
        input.direction,
        input.amount,
        input.personId,
        input.note ?? null,
        input.recurrence.frequency,
        input.entryDate,
        input.recurrence.endDate ?? null,
      )
      .run();

    await applyDueRecurring([scope.id]);
    return { ok: true, recurring: true, entryId: null, jarName: null };
  }

  const entryId = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO entries (id, pot_id, direction, amount, person_id, entry_date, note)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      entryId,
      scope.id,
      input.direction,
      input.amount,
      input.personId,
      input.entryDate,
      input.note ?? null,
    )
    .run();

  return { ok: true, recurring: false, entryId, jarName: null };
}

async function resolveRule(
  token: string,
  ruleId: string,
): Promise<{ rule: RecurringRule; role: ShareRole }> {
  const { resolved, tree } = await resolveScope(token, undefined);
  const db = await getDb();

  const raw = await db
    .prepare(`SELECT * FROM recurring_entries WHERE id = ? LIMIT 1`)
    .bind(ruleId)
    .first<RawRow>();

  if (!raw || !tree.some((p) => p.id === raw["pot_id"])) throw new Error("Repeat not found");
  return { rule: toRecurringRule(mapRecurring(raw)), role: resolved.link.role };
}

export async function setRecurringPaused(token: string, ruleId: string, paused: boolean) {
  const { rule, role } = await resolveRule(token, ruleId);
  if (role === "viewer") throw new Error("Not allowed to change repeats");

  const db = await getDb();
  const today = todayISO();
  const nextDate = paused
    ? rule.next_date
    : nextOccurrenceFrom(rule.next_date, rule.frequency, today);

  if (!paused && rule.end_date && nextDate > rule.end_date) {
    throw new Error("This repeat has already reached its end date");
  }

  await db
    .prepare(`UPDATE recurring_entries SET paused = ?, next_date = ? WHERE id = ?`)
    .bind(fromBool(paused), nextDate, ruleId)
    .run();

  if (!paused) await applyDueRecurring([rule.pot_id]);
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
    personId?: string | undefined;
    note?: string | null | undefined;
    endDate?: string | null | undefined;
  },
) {
  const { rule, role } = await resolveRule(token, ruleId);
  if (role === "viewer") throw new Error("Not allowed to change repeats");

  const { resolved } = await resolveScope(token, undefined);
  if (
    resolved.link.role === "scoped_editor" &&
    input.personId &&
    !resolved.link.allowed_person_ids.includes(input.personId)
  ) {
    throw new Error("Not allowed to change repeats for this person");
  }

  const db = await getDb();
  const today = todayISO();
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

  await db
    .prepare(
      `UPDATE recurring_entries
       SET amount = ?, next_date = ?, frequency = ?, paused = ?, person_id = ?, note = ?, end_date = ?
       WHERE id = ?`,
    )
    .bind(
      input.amount ?? rule.amount,
      nextDate,
      frequency,
      fromBool(paused),
      input.personId ?? rule.person_id,
      input.note === undefined ? rule.note : input.note,
      endDate,
      ruleId,
    )
    .run();

  if (!paused) await applyDueRecurring([rule.pot_id]);
  return { ok: true };
}

export async function cancelRecurring(token: string, ruleId: string) {
  const { rule, role } = await resolveRule(token, ruleId);
  if (role === "viewer") throw new Error("Not allowed to change repeats");

  const db = await getDb();
  await db.prepare(`DELETE FROM recurring_entries WHERE id = ?`).bind(rule.id).run();
  return { ok: true };
}

export async function updateEntry(
  token: string,
  entryId: string,
  input: {
    potId?: string | undefined;
    direction?: EntryDirection | undefined;
    amount?: number | undefined;
    personId?: string | undefined;
    entryDate?: string | undefined;
    note?: string | null | undefined;
    recurrence?: { frequency: RecurrenceFrequency; endDate?: string | undefined } | undefined;
  },
) {
  const { resolved, scope } = await resolveScope(token, input.potId);
  if (resolved.link.role === "viewer") throw new Error("Not allowed to edit entries");

  const db = await getDb();

  const existingRaw = await db
    .prepare(`SELECT * FROM entries WHERE id = ? LIMIT 1`)
    .bind(entryId)
    .first<RawRow>();
  const existing = existingRaw ? mapEntry(existingRaw) : null;
  if (!existing || existing.pot_id !== scope.id) throw new Error("Entry not found");
  if (existing.transfer_group) {
    throw new Error("Money moved between jars can't be edited -- remove it and move it again");
  }

  if (
    resolved.link.role === "scoped_editor" &&
    (!input.personId || !resolved.link.allowed_person_ids.includes(input.personId)) &&
    !resolved.link.allowed_person_ids.includes(existing.person_id ?? "")
  ) {
    throw new Error("Not allowed to edit this entry");
  }

  const direction = input.direction ?? existing.direction;
  const amount = input.amount ?? existing.amount;
  const personId = input.personId ?? existing.person_id;
  const entryDate = input.entryDate ?? existing.entry_date;
  const note = input.note !== undefined ? input.note : existing.note;

  let recurringEntryId = existing.recurring_entry_id;

  if (input.recurrence) {
    if (existing.recurring_entry_id) {
      throw new Error("This entry already belongs to a repeat");
    }
    if (!personId) throw new Error("A repeat needs a person");
    const nextDate = advanceDate(entryDate, input.recurrence.frequency);
    if (input.recurrence.endDate && input.recurrence.endDate < nextDate) {
      throw new Error("The end date is before the next payment");
    }
    const newRuleId = crypto.randomUUID();
    await db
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
      )
      .run();
    recurringEntryId = newRuleId;
  }

  const updatedRaw = await db
    .prepare(
      `UPDATE entries
       SET direction = ?, amount = ?, person_id = ?, entry_date = ?, note = ?, recurring_entry_id = ?
       WHERE id = ?
       RETURNING *`,
    )
    .bind(direction, amount, personId, entryDate, note, recurringEntryId, entryId)
    .first<RawRow>();

  if (!updatedRaw) throw new Error("Failed to update entry");
  if (input.recurrence) await applyDueRecurring([existing.pot_id]);
  return mapEntry(updatedRaw) as Entry;
}

export async function deleteEntry(token: string, entryId: string, potId?: string | undefined) {
  const { resolved, scope } = await resolveScope(token, potId);
  if (resolved.link.role === "viewer") throw new Error("Not allowed to delete entries");

  const db = await getDb();

  const existingRaw = await db
    .prepare(`SELECT * FROM entries WHERE id = ? LIMIT 1`)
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

  if (existing.transfer_group) {
    await db.prepare(`DELETE FROM entries WHERE transfer_group = ?`).bind(existing.transfer_group).run();
    return { ok: true };
  }

  await db.prepare(`DELETE FROM entries WHERE id = ?`).bind(entryId).run();
  return { ok: true };
}

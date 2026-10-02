import { supabaseAdmin } from "@/integrations/supabase/client.server";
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

  const supabase = supabaseAdmin;

  const { data: person } = await supabase
    .from("people")
    .select("id, pot_id")
    .eq("id", input.personId)
    .maybeSingle();
  if (!person) throw new Error("Person not found");

  const treeIds = tree.map((p) => p.id);
  if (!treeIds.includes(person.pot_id)) {
    const [{ count: entryCount }, { count: recurringCount }] = await Promise.all([
      supabase
        .from("entries")
        .select("id", { count: "exact", head: true })
        .in("pot_id", treeIds)
        .eq("person_id", input.personId),
      supabase
        .from("recurring_entries")
        .select("id", { count: "exact", head: true })
        .in("pot_id", treeIds)
        .eq("person_id", input.personId),
    ]);
    const isTaggedInTree = (entryCount ?? 0) > 0 || (recurringCount ?? 0) > 0;
    if (!isTaggedInTree) {
      throw new Error("Person not found");
    }
  }

  if (input.recurrence) {
    if (input.recurrence.endDate && input.recurrence.endDate < input.entryDate) {
      throw new Error("The end date is before the first payment");
    }

    // Recorded as a rule only. Booking the whole series up front would mean
    // deleting rows to pause or cancel it, and the point of a repeat is that
    // stopping it leaves what already happened alone.
    const { error: ruleError } = await supabase.from("recurring_entries").insert({
      pot_id: scope.id,
      direction: input.direction,
      amount: input.amount,
      person_id: input.personId,
      note: input.note ?? null,
      frequency: input.recurrence.frequency,
      next_date: input.entryDate,
      end_date: input.recurrence.endDate ?? null,
    });

    if (ruleError) throw new Error("Failed to set up the repeat");

    // A repeat starting today (or backdated) books straight away instead of
    // waiting for the next read.
    await applyDueRecurring([scope.id]);
    return { ok: true, recurring: true, entryId: null, jarName: null };
  }

  const { data, error } = await supabase
    .from("entries")
    .insert({
      pot_id: scope.id,
      direction: input.direction,
      amount: input.amount,
      person_id: input.personId,
      entry_date: input.entryDate,
      note: input.note ?? null,
    })
    .select("id")
    .single();

  if (error || !data) throw new Error("Failed to create entry");
  return { ok: true, recurring: false, entryId: data.id, jarName: null };
}

/**
 * Finds a repeat inside the tree this link covers. Repeats live on a jar, so the
 * same tree check every other write does applies here too.
 */
async function resolveRule(
  token: string,
  ruleId: string,
): Promise<{ rule: RecurringRule; role: ShareRole }> {
  const { resolved, tree } = await resolveScope(token, undefined);
  const supabase = supabaseAdmin;

  const { data } = await supabase
    .from("recurring_entries")
    .select("*")
    .eq("id", ruleId)
    .maybeSingle();

  if (!data || !tree.some((p) => p.id === data.pot_id)) throw new Error("Repeat not found");
  return { rule: toRecurringRule(data), role: resolved.link.role };
}

/**
 * Pausing leaves the rule and its history in place; nothing is booked while it's
 * paused. Resuming skips the occurrences that went by rather than backfilling
 * them -- a paused repeat means "don't take this money", so charging for it
 * retrospectively would be the wrong reading.
 */
export async function setRecurringPaused(token: string, ruleId: string, paused: boolean) {
  const { rule, role } = await resolveRule(token, ruleId);
  if (role === "viewer") throw new Error("Not allowed to change repeats");

  const supabase = supabaseAdmin;
  const today = todayISO();
  const nextDate = paused
    ? rule.next_date
    : nextOccurrenceFrom(rule.next_date, rule.frequency, today);

  if (!paused && rule.end_date && nextDate > rule.end_date) {
    throw new Error("This repeat has already reached its end date");
  }

  const { error } = await supabase
    .from("recurring_entries")
    .update({ paused, next_date: nextDate })
    .eq("id", ruleId);
  if (error) throw new Error("Failed to update the repeat");

  if (!paused) await applyDueRecurring([rule.pot_id]);
  return { ok: true };
}

/**
 * Changes the live rule. Booked rows stay as they were; the next occurrence
 * uses whatever this writes. Pass `paused` without `nextDate` to skip missed
 * dates on resume, same as setRecurringPaused.
 */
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

  const supabase = supabaseAdmin;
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

  const { error } = await supabase
    .from("recurring_entries")
    .update({
      amount: input.amount ?? rule.amount,
      next_date: nextDate,
      frequency,
      paused,
      person_id: input.personId ?? rule.person_id,
      note: input.note === undefined ? rule.note : input.note,
      end_date: endDate,
    })
    .eq("id", ruleId);
  if (error) throw new Error("Failed to update the repeat");

  if (!paused) await applyDueRecurring([rule.pot_id]);
  return { ok: true };
}

/**
 * Stops a repeat for good. Entries it already booked stay: they are payments that
 * really happened, and deleting them would rewrite the jar's history.
 */
export async function cancelRecurring(token: string, ruleId: string) {
  const { rule, role } = await resolveRule(token, ruleId);
  if (role === "viewer") throw new Error("Not allowed to change repeats");

  const supabase = supabaseAdmin;
  const { error } = await supabase.from("recurring_entries").delete().eq("id", rule.id);
  if (error) throw new Error("Failed to stop the repeat");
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

  const supabase = supabaseAdmin;

  const { data: existing } = await supabase
    .from("entries")
    .select("*")
    .eq("id", entryId)
    .maybeSingle();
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
    const { data: rule, error: ruleError } = await supabase
      .from("recurring_entries")
      .insert({
        pot_id: existing.pot_id,
        direction,
        amount,
        person_id: personId,
        note: note ?? null,
        frequency: input.recurrence.frequency,
        next_date: nextDate,
        end_date: input.recurrence.endDate ?? null,
      })
      .select("id")
      .single();
    if (ruleError || !rule) throw new Error("Failed to set up the repeat");
    recurringEntryId = rule.id;
  }

  const { data, error } = await supabase
    .from("entries")
    .update({
      direction,
      amount,
      person_id: personId,
      entry_date: entryDate,
      note,
      recurring_entry_id: recurringEntryId,
    })
    .eq("id", entryId)
    .select()
    .single();

  if (error || !data) throw new Error("Failed to update entry");
  if (input.recurrence) await applyDueRecurring([existing.pot_id]);
  return data as Entry;
}

export async function deleteEntry(token: string, entryId: string, potId?: string | undefined) {
  const { resolved, scope } = await resolveScope(token, potId);
  if (resolved.link.role === "viewer") throw new Error("Not allowed to delete entries");

  const supabase = supabaseAdmin;

  const { data: existing } = await supabase
    .from("entries")
    .select("*")
    .eq("id", entryId)
    .maybeSingle();
  // Already gone (e.g. double-click or stale list): treat as success.
  if (!existing) return { ok: true };
  if (existing.pot_id !== scope.id) throw new Error("Entry not found");

  if (
    resolved.link.role === "scoped_editor" &&
    !resolved.link.allowed_person_ids.includes(existing.person_id ?? "")
  ) {
    throw new Error("Not allowed to delete this entry");
  }

  if (existing.transfer_group) {
    // Both halves of a move go together, otherwise one jar keeps money the other
    // no longer shows leaving.
    const { error: pairError } = await supabase
      .from("entries")
      .delete()
      .eq("transfer_group", existing.transfer_group);
    if (pairError) throw new Error("Failed to delete entry");
    return { ok: true };
  }

  const { error } = await supabase.from("entries").delete().eq("id", entryId);
  if (error) throw new Error("Failed to delete entry");
  return { ok: true };
}

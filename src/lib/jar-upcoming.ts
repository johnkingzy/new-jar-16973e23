/**
 * The Upcoming list. One builder so the glass and the pet list the same rows.
 */
import type { UpcomingItem } from "./jar-types";
import type { RecurrenceFrequency } from "./recurrence";

export type UpcomingEntry = {
  id: string;
  pot_id: string;
  direction: "in" | "out";
  amount: number;
  person_id: string | null;
  note: string | null;
  entry_date: string;
  transfer_pot_id: string | null;
  recurring_entry_id: string | null;
};

export type UpcomingRule = {
  id: string;
  pot_id: string;
  direction: "in" | "out";
  amount: number;
  person_id: string | null;
  note: string | null;
  frequency: RecurrenceFrequency;
  next_date: string;
  end_date: string | null;
  paused: boolean;
};

/** A repeat that has run past its end date is finished, not due. */
export function recurringFinished(endDate: string | null, nextDate: string): boolean {
  return Boolean(endDate && nextDate > endDate);
}

export function buildUpcoming(input: {
  entries: UpcomingEntry[];
  rules: UpcomingRule[];
  scopeId: string;
  subtreeIds: Set<string>;
  nameById: Map<string, string>;
  today: string;
}): UpcomingItem[] {
  const { entries, rules, scopeId, subtreeIds, nameById, today } = input;
  const upcoming: UpcomingItem[] = [];

  for (const entry of entries) {
    if (!subtreeIds.has(entry.pot_id)) continue;
    if (entry.entry_date <= today) continue;

    const internal = Boolean(entry.transfer_pot_id && subtreeIds.has(entry.transfer_pot_id));
    // An internal transfer doesn't change what the jar is worth, so it would
    // only be noise in a list of what's coming. The open jar's own half stays.
    if (internal && entry.pot_id !== scopeId) continue;
    upcoming.push({
      key: `entry:${entry.id}`,
      kind: "entry",
      entryId: entry.id,
      ruleId: entry.recurring_entry_id,
      potId: entry.pot_id,
      jarName: entry.pot_id === scopeId ? null : (nameById.get(entry.pot_id) ?? null),
      direction: entry.direction,
      amount: entry.amount,
      personId: entry.person_id,
      note: entry.note,
      date: entry.entry_date,
      frequency: null,
      paused: false,
      isTransfer: Boolean(entry.transfer_pot_id),
    });
  }

  for (const rule of rules) {
    if (!subtreeIds.has(rule.pot_id)) continue;
    if (recurringFinished(rule.end_date, rule.next_date)) continue;
    upcoming.push({
      key: `rule:${rule.id}`,
      kind: "recurring",
      entryId: null,
      ruleId: rule.id,
      potId: rule.pot_id,
      jarName: rule.pot_id === scopeId ? null : (nameById.get(rule.pot_id) ?? null),
      direction: rule.direction,
      amount: rule.amount,
      personId: rule.person_id,
      note: rule.note,
      // A paused repeat can be sitting on a date that has already passed.
      // Showing today keeps it at the top of the list where it can be resumed.
      date: rule.paused && rule.next_date < today ? today : rule.next_date,
      frequency: rule.frequency,
      paused: rule.paused,
      isTransfer: false,
    });
  }

  upcoming.sort((a, b) => a.date.localeCompare(b.date));
  return upcoming;
}

/**
 * Recurrence frequencies and the date maths behind them.
 *
 * No hooks, no server imports: the entry form, the upcoming tile and the server
 * all need the same rules, and "every month" has to mean the same thing in all
 * three.
 *
 * Dates are handled as plain `YYYY-MM-DD` strings throughout. Going via
 * `new Date(iso)` would parse as UTC midnight and then render a day early for
 * anyone west of Greenwich, so the arithmetic below never leaves string land
 * except through explicit UTC calls.
 */

export const RECURRENCE_FREQUENCIES = [
  "weekly",
  "fortnightly",
  "monthly",
  "quarterly",
  "yearly",
] as const;

export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

/** Reads as a choice in a dropdown. */
export const FREQUENCY_LABEL: Record<RecurrenceFrequency, string> = {
  weekly: "Every week",
  fortnightly: "Every 2 weeks",
  monthly: "Every month",
  quarterly: "Every 3 months",
  yearly: "Every year",
};

/** Reads as a badge next to an amount. */
export const FREQUENCY_BADGE: Record<RecurrenceFrequency, string> = {
  weekly: "Weekly",
  fortnightly: "Fortnightly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  yearly: "Yearly",
};

export function isRecurrenceFrequency(value: unknown): value is RecurrenceFrequency {
  return typeof value === "string" && RECURRENCE_FREQUENCIES.includes(value as RecurrenceFrequency);
}

function parseISO(iso: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

function formatISO(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function addDays(iso: string, days: number): string {
  const parts = parseISO(iso);
  if (!parts) return iso;
  const stamp = Date.UTC(parts.y, parts.m - 1, parts.d + days);
  const next = new Date(stamp);
  return formatISO(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}

function addMonths(iso: string, months: number): string {
  const parts = parseISO(iso);
  if (!parts) return iso;
  const zeroBased = parts.m - 1 + months;
  const year = parts.y + Math.floor(zeroBased / 12);
  const month = ((zeroBased % 12) + 12) % 12;
  // The 31st of a month that only has 30 days lands on the last day instead of
  // spilling into the next month, so a monthly repeat never drifts forward.
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return formatISO(year, month + 1, Math.min(parts.d, lastDay));
}

/** The occurrence immediately after `iso`. */
export function advanceDate(iso: string, frequency: RecurrenceFrequency): string {
  switch (frequency) {
    case "weekly":
      return addDays(iso, 7);
    case "fortnightly":
      return addDays(iso, 14);
    case "monthly":
      return addMonths(iso, 1);
    case "quarterly":
      return addMonths(iso, 3);
    case "yearly":
      return addMonths(iso, 12);
  }
}

/**
 * Walks a series forward until it reaches `from` or later. Bounded because the
 * caller's data decides the loop count, and a bad `from` shouldn't spin.
 */
export function nextOccurrenceFrom(
  iso: string,
  frequency: RecurrenceFrequency,
  from: string,
  maxSteps = 600,
): string {
  let cursor = iso;
  for (let step = 0; step < maxSteps && cursor < from; step += 1) {
    cursor = advanceDate(cursor, frequency);
  }
  return cursor;
}

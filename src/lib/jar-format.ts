/**
 * Pure display and projection helpers for a jar. No hooks, no server imports,
 * so these are safe to use from any component.
 */

export type EntryRecord = {
  id: string;
  direction: "in" | "out";
  amount: number;
  person_id: string | null;
  entry_date: string;
  note: string | null;
  transfer_pot_id?: string | null;
};

export type JarStatus = "funded" | "low" | "owe";

/** Amounts are stored as integer minor units. */
export function formatCurrency(symbol: string, value: number) {
  return `${symbol}${(Math.abs(value) / 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function todayISO() {
  return new Date().toISOString().split("T")[0] ?? "";
}

export function formatDay(dateStr: string) {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export type Projection = {
  nextPaymentDate: string | undefined;
  /** How much the jar is short of covering payments due so far. */
  owed: number;
};

/**
 * Works out what a repeating payment implies: when the next one lands, and how
 * short the jar is right now.
 *
 * Named `compute` rather than `use` deliberately -- it calls no hooks, and the
 * `use` prefix made the linter flag it as a conditionally-called hook because
 * the route invokes it after its early returns.
 */
export function computeProjection(
  balance: number,
  repeatAmount: number | null,
  repeatIntervalDays: number | null,
  repeatStartDate: string | null,
): Projection | null {
  if (!repeatAmount || !repeatIntervalDays || !repeatStartDate || repeatAmount <= 0) return null;

  const start = new Date(repeatStartDate);
  const today = new Date();
  if (start > today) {
    return { nextPaymentDate: start.toISOString().split("T")[0], owed: 0 };
  }

  const daysSinceStart = Math.max(
    0,
    Math.floor((today.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)),
  );
  const periodsElapsed = Math.floor(daysSinceStart / repeatIntervalDays);
  const totalOwed = (periodsElapsed + 1) * repeatAmount;
  const nextPayment = new Date(
    start.getTime() + (periodsElapsed + 1) * repeatIntervalDays * 24 * 60 * 60 * 1000,
  );

  return {
    nextPaymentDate: nextPayment.toISOString().split("T")[0],
    owed: Math.max(0, totalOwed - balance),
  };
}

export function computeStatus(balance: number, projection: Projection | null): JarStatus {
  if (balance < 0) return "owe";
  if (projection && projection.owed > 0) return "low";
  return "funded";
}

/** Everything the jar page derives from the raw entry list. */
export function summariseEntries(entries: EntryRecord[]) {
  const today = todayISO();
  const settled = entries.filter((e) => e.entry_date <= today);
  const upcoming = entries
    .filter((e) => e.entry_date > today)
    .sort((a, b) => a.entry_date.localeCompare(b.entry_date));

  const totalIn = settled.filter((e) => e.direction === "in").reduce((sum, e) => sum + e.amount, 0);
  const totalOut = settled
    .filter((e) => e.direction === "out")
    .reduce((sum, e) => sum + e.amount, 0);
  const balance = totalIn - totalOut;
  const upcomingNet = upcoming.reduce(
    (sum, e) => sum + (e.direction === "in" ? e.amount : -e.amount),
    0,
  );

  return {
    settled,
    upcoming,
    totalIn,
    totalOut,
    balance,
    upcomingNet,
    projectedBalance: balance + upcomingNet,
    nextUpcoming: upcoming[0],
  };
}

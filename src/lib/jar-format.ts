/**
 * Pure display helpers for a jar. No hooks, no server imports, so these are safe
 * to use from any component.
 *
 * The money maths that used to live here moved to the server: a parent jar's
 * balance depends on entries in jars the client never loads, so the client can no
 * longer add it up itself.
 */
import type { UpcomingItem } from "./jar-types";

export type EntryRecord = {
  id: string;
  direction: "in" | "out";
  amount: number;
  person_id: string | null;
  entry_date: string;
  note: string | null;
  transfer_pot_id?: string | null;
  recurring_entry_id?: string | null;
};

export type JarStatus = "funded" | "low" | "owe";

/** Amounts are stored as integer minor units. */
export function formatCurrency(symbol: string, value: number) {
  return `${symbol}${(Math.abs(value) / 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Same minor-unit formatting, with a sign when the direction is known. */
export function formatSignedCurrency(symbol: string, value: number, direction?: "in" | "out") {
  const sign = direction === "in" ? "+" : direction === "out" ? "−" : "";
  return `${sign}${formatCurrency(symbol, value)}`;
}

export function isValidTimeZone(tz: string): boolean {
  if (!tz || typeof tz !== "string") return false;
  try {
    Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function todayISO(timeZone = "UTC", now: Date = new Date()): string {
  const tz = isValidTimeZone(timeZone) ? timeZone : "UTC";
  // en-CA formats as YYYY-MM-DD natively across V8 / Cloudflare Workers / browsers.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function formatDay(dateStr: string) {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Day, month and year, for entry rows. */
export function formatFullDay(dateStr: string) {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Group headings on the phone activity list. */
export function formatHeadingDay(dateStr: string) {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Entries that already count, newest first as the server returned them. */
export function settledEntries(entries: EntryRecord[], today: string = todayISO()): EntryRecord[] {
  return entries.filter((e) => e.entry_date <= today);
}

export type Commitments = {
  /** Money due to leave, paused repeats excluded. */
  out: number;
  /** Money due to arrive. */
  in: number;
  net: number;
  /** What the balance becomes once everything listed has landed. */
  projectedBalance: number;
  next: UpcomingItem | undefined;
  /** What the jar needs topping up by to cover everything scheduled. */
  shortfall: number;
};

/**
 * What the upcoming list means for the balance. Paused repeats are listed so they
 * can be resumed, but they are explicitly not money the jar owes.
 */
export function summariseUpcoming(balance: number, upcoming: UpcomingItem[]): Commitments {
  const live = upcoming.filter((item) => !item.paused);
  const out = live
    .filter((item) => item.direction === "out")
    .reduce((sum, item) => sum + item.amount, 0);
  const incoming = live
    .filter((item) => item.direction === "in")
    .reduce((sum, item) => sum + item.amount, 0);
  const net = incoming - out;

  return {
    out,
    in: incoming,
    net,
    projectedBalance: balance + net,
    next: live[0],
    shortfall: Math.max(0, -(balance + net)),
  };
}

/**
 * `owe` means the jar is already overdrawn. `low` means it isn't, but what's
 * scheduled would take it under.
 */
export function computeStatus(balance: number, commitments: Commitments): JarStatus {
  if (balance < 0) return "owe";
  if (commitments.projectedBalance < 0) return "low";
  return "funded";
}

/** Share of money that came in and is still in the jar, from 0 to 100. Null when nothing has come in. */
export function heldShare(balance: number, inflow: number): number | null {
  if (inflow <= 0) return null;
  return Math.min(100, Math.max(0, (Math.max(0, balance) / inflow) * 100));
}

/**
 * Liquid height for the glass. A sliver stays visible when a little money remains.
 * An overdrawn jar sits near empty. Without a scale, the glass is only a picture.
 */
export function glassFill(balance: number, inflow: number, target?: number | null): number {
  if (balance <= 0) return 6;
  const scale = target && target > 0 ? target : inflow > 0 ? inflow : 0;
  if (scale <= 0) return 36;
  return Math.min(100, Math.max(8, (balance / scale) * 100));
}

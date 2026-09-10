import { todayISO } from "@/lib/jar-format";

export type RelativeDate =
  "today" | "yesterday" | "last_friday" | "this_friday" | "last_week_start";

function utcDay(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1));
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function resolveRelativeDate(relative: RelativeDate, today = todayISO()): string {
  const date = utcDay(today);
  switch (relative) {
    case "today":
      return today;
    case "yesterday":
      date.setUTCDate(date.getUTCDate() - 1);
      return toIso(date);
    case "this_friday": {
      const dow = date.getUTCDay();
      const delta = (5 - dow + 7) % 7;
      date.setUTCDate(date.getUTCDate() + delta);
      return toIso(date);
    }
    case "last_friday": {
      const dow = date.getUTCDay();
      const back = dow === 5 ? 7 : (dow - 5 + 7) % 7;
      date.setUTCDate(date.getUTCDate() - back);
      return toIso(date);
    }
    case "last_week_start": {
      const dow = date.getUTCDay();
      const mondayOffset = dow === 0 ? -6 : 1 - dow;
      date.setUTCDate(date.getUTCDate() + mondayOffset - 7);
      return toIso(date);
    }
  }
}

export function assertEntryDate(iso: string, today = todayISO()): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error("That date does not look right.");
  const year = Number(iso.slice(0, 4));
  const max = utcDay(today);
  max.setUTCDate(max.getUTCDate() + 366);
  if (year < 2000 || iso > toIso(max)) throw new Error("That date is out of range.");
  return iso;
}

export function isWeekendIso(iso: string): boolean {
  const dow = utcDay(iso).getUTCDay();
  return dow === 0 || dow === 6;
}

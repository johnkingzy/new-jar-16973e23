export type StagedFact = {
  id: string;
  person_id: string | null;
  target_pot_id: string;
  amount: number;
  entry_date: string;
  direction: "in" | "out";
  note: string | null;
  merchant: string | null;
};

export type FactOverlay = { personId?: string | undefined; targetPotId?: string | undefined };

export function everyFactHasPerson(
  facts: { id: string; person_id: string | null }[],
  overlays: Record<string, FactOverlay>,
): boolean {
  return facts.every((fact) => Boolean(overlays[fact.id]?.personId ?? fact.person_id));
}

function money(symbol: string, amountMinor: number, direction?: "in" | "out") {
  const sign = direction === "in" ? "+" : direction === "out" ? "−" : "";
  return `${sign}${symbol}${(Math.abs(amountMinor) / 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function personName(people: { id: string; name: string }[], id: string | null | undefined): string {
  if (!id) return "someone";
  return people.find((p) => p.id === id)?.name ?? "someone";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asDir(value: unknown): "in" | "out" | undefined {
  return value === "in" || value === "out" ? value : undefined;
}

export function formatChangeLines(
  kind: string,
  output: Record<string, unknown>,
  currencySymbol: string,
  people: { id: string; name: string }[],
): string[] {
  const before = asRecord(output["before"]);
  const after = asRecord(output["after"]);
  if (kind === "edit_entry" && before && after) {
    return [
      `${money(currencySymbol, Number(before["amount"]), asDir(before["direction"]))} on ${String(before["entry_date"])} becomes ${money(currencySymbol, Number(after["amount"]), asDir(after["direction"]))} on ${String(after["entry_date"])}.`,
      `Person: ${personName(people, str(before["person_id"]))} → ${personName(people, str(after["person_id"]))}.`,
      after["note"] ? `Note: ${String(after["note"])}` : "No note.",
    ];
  }
  if (kind === "delete_entry" && before) {
    return [
      `Remove ${money(currencySymbol, Number(before["amount"]), asDir(before["direction"]))} on ${String(before["entry_date"])} (${personName(people, str(before["person_id"]))}).`,
    ];
  }
  if (kind === "edit_repeat" && before && after) {
    return [
      `Repeat ${money(currencySymbol, Number(before["amount"]))} ${String(before["frequency"])} becomes ${money(currencySymbol, Number(after["amount"]))} ${String(after["frequency"])}.`,
      `Next: ${String(before["next_date"])} → ${String(after["next_date"])}.`,
      after["paused"] ? "Will pause." : "Will stay active.",
    ];
  }
  if (kind === "create_repeat") {
    return [
      `New ${String(output["frequency"])} ${asDir(output["direction"]) === "in" ? "in" : "out"} of ${currencySymbol}${Number(output["amount_major"]).toFixed(2)} starting ${String(output["entry_date"])}.`,
      `Person: ${personName(people, str(output["person_id"]))}.`,
    ];
  }
  if (kind === "cancel_repeat" && before) {
    return [
      `Stop the ${String(before["frequency"])} ${money(currencySymbol, Number(before["amount"]))} repeat. Booked rows stay.`,
    ];
  }
  return ["Proposed jar change."];
}

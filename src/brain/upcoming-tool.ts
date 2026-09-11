import type { UpcomingItem } from "@/lib/jar-types";

/** Tool JSON: drop nulls the UI needs but the model does not. */
export function toUpcomingToolItem(item: UpcomingItem) {
  if (item.kind === "recurring") {
    return {
      kind: "recurring" as const,
      ruleId: item.ruleId,
      potId: item.potId,
      ...(item.jarName ? { jarName: item.jarName } : {}),
      direction: item.direction,
      amount: item.amount,
      personId: item.personId,
      note: item.note,
      date: item.date,
      frequency: item.frequency,
      paused: item.paused,
    };
  }
  return {
    kind: "entry" as const,
    entryId: item.entryId,
    ...(item.ruleId ? { ruleId: item.ruleId } : {}),
    potId: item.potId,
    ...(item.jarName ? { jarName: item.jarName } : {}),
    direction: item.direction,
    amount: item.amount,
    personId: item.personId,
    note: item.note,
    date: item.date,
    isTransfer: item.isTransfer,
  };
}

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

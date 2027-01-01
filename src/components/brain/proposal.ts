import { formatSignedCurrency } from "@/lib/jar-format";
import type { ChangeProposal, FactOverlay, StagedFact } from "@/brain/proposal-schema";

export type { FactOverlay, StagedFact };

export function everyFactHasPerson(
  facts: { id: string; person_id: string | null }[],
  overlays: Record<string, FactOverlay>,
): boolean {
  return facts.every((fact) => Boolean(overlays[fact.id]?.personId ?? fact.person_id));
}

function personName(people: { id: string; name: string }[], id: string | null | undefined): string {
  if (!id) return "someone";
  return people.find((person) => person.id === id)?.name ?? "someone";
}

export function formatChangeLines(
  proposal: ChangeProposal,
  currencySymbol: string,
  people: { id: string; name: string }[],
): string[] {
  switch (proposal.kind) {
    case "edit_entry":
      return [
        `${formatSignedCurrency(currencySymbol, proposal.before.amount, proposal.before.direction)} on ${proposal.before.entry_date} becomes ${formatSignedCurrency(currencySymbol, proposal.after.amount, proposal.after.direction)} on ${proposal.after.entry_date}.`,
        `Person: ${personName(people, proposal.before.person_id)} → ${personName(people, proposal.after.person_id)}.`,
        proposal.after.note ? `Note: ${proposal.after.note}` : "No note.",
      ];
    case "delete_entry":
      return [
        `Remove ${formatSignedCurrency(currencySymbol, proposal.before.amount, proposal.before.direction)} on ${proposal.before.entry_date} (${personName(people, proposal.before.person_id)}).`,
        "Owners can restore it from Settings for 30 days.",
      ];
    case "edit_repeat":
      return [
        `Repeat ${formatSignedCurrency(currencySymbol, proposal.before.amount)} ${proposal.before.frequency} becomes ${formatSignedCurrency(currencySymbol, proposal.after.amount)} ${proposal.after.frequency}.`,
        `Next: ${proposal.before.next_date} → ${proposal.after.next_date}.`,
        proposal.after.paused ? "Will pause." : "Will stay active.",
      ];
    case "create_repeat":
      return [
        `New ${proposal.frequency} ${proposal.direction} of ${formatSignedCurrency(currencySymbol, proposal.amount_minor)} starting ${proposal.entry_date}.`,
        `Person: ${personName(people, proposal.person_id)}.`,
      ];
    case "cancel_repeat":
      return [
        `Stop the ${proposal.before.frequency} ${formatSignedCurrency(currencySymbol, proposal.before.amount)} repeat. Past payments stay. Owners can restore the repeat from Settings for 30 days.`,
      ];
  }
}

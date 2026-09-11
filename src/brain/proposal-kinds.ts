export const PROPOSAL_KINDS = [
  "entries",
  "allocate",
  "edit_entry",
  "delete_entry",
  "edit_repeat",
  "create_repeat",
  "cancel_repeat",
] as const;

export type ProposalKind = (typeof PROPOSAL_KINDS)[number];

export type ProposalOutcome = "confirmed" | "skipped";

export type BrainProposalResolution = {
  proposalId: string;
  kind: ProposalKind;
  outcome: ProposalOutcome;
  summary: string;
};

export function isProposalKind(value: unknown): value is ProposalKind {
  return typeof value === "string" && (PROPOSAL_KINDS as readonly string[]).includes(value);
}

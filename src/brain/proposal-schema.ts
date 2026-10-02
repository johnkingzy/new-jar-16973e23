/**
 * One shape for a jar change the pet stages. The tool returns it, the card
 * renders it, and confirm applies it. There is no second parser.
 */
import { z } from "zod";
import { RECURRENCE_FREQUENCIES } from "@/lib/recurrence";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const direction = z.enum(["in", "out"]);
const frequency = z.enum(RECURRENCE_FREQUENCIES);

export const stagedFactSchema = z.object({
  id: z.string().uuid(),
  person_id: z.string().uuid().nullable(),
  target_pot_id: z.string().uuid(),
  amount: z.number().int(),
  entry_date: isoDate,
  direction,
  note: z.string().nullable(),
  merchant: z.string().nullable(),
});

export const factOverlaySchema = z.object({
  personId: z.string().uuid().optional(),
  targetPotId: z.string().uuid().optional(),
});

export const entriesProposalSchema = z.object({
  proposalId: z.string().uuid(),
  kind: z.literal("entries"),
  facts: z.array(stagedFactSchema).max(100),
  overlays: z.record(z.string().uuid(), factOverlaySchema),
  needs_person: z.boolean(),
});

export const allocateProposalSchema = z.object({
  proposalId: z.string().uuid(),
  kind: z.literal("allocate"),
  to_pot_id: z.string().uuid(),
  to_pot_name: z.string(),
  amount_major: z.number().finite().positive(),
  amount_minor: z.number().int().positive(),
  entry_date: isoDate,
  note: z.string().nullable(),
});

const entrySnap = z.object({
  amount: z.number().int(),
  entry_date: isoDate,
  note: z.string().nullable(),
  person_id: z.string().uuid().nullable(),
  direction,
});

export const editEntryProposalSchema = z.object({
  proposalId: z.string().uuid(),
  kind: z.literal("edit_entry"),
  entry_id: z.string().uuid(),
  pot_id: z.string().uuid(),
  before: entrySnap,
  after: entrySnap.extend({ amount_major: z.number().finite() }),
  summary: z.string(),
});

export const deleteEntryProposalSchema = z.object({
  proposalId: z.string().uuid(),
  kind: z.literal("delete_entry"),
  entry_id: z.string().uuid(),
  pot_id: z.string().uuid(),
  before: entrySnap.extend({ is_transfer: z.boolean() }),
  summary: z.string(),
});

const repeatSnap = z.object({
  amount: z.number().int(),
  next_date: isoDate,
  frequency,
  paused: z.boolean(),
  person_id: z.string().uuid().nullable(),
  note: z.string().nullable(),
  direction,
});

export const editRepeatProposalSchema = z.object({
  proposalId: z.string().uuid(),
  kind: z.literal("edit_repeat"),
  rule_id: z.string().uuid(),
  pot_id: z.string().uuid(),
  before: repeatSnap,
  after: repeatSnap.extend({ amount_major: z.number().finite() }),
  summary: z.string(),
});

export const createRepeatProposalSchema = z.object({
  proposalId: z.string().uuid(),
  kind: z.literal("create_repeat"),
  pot_id: z.string().uuid(),
  direction,
  amount_major: z.number().finite().positive(),
  amount_minor: z.number().int().positive(),
  entry_date: isoDate,
  frequency,
  person_id: z.string().uuid().nullable(),
  note: z.string().nullable(),
  end_date: isoDate.nullable(),
  needs_person: z.boolean(),
  summary: z.string(),
});

const cancelRepeatSnap = z.object({
  amount: z.number().int(),
  next_date: isoDate,
  frequency,
  note: z.string().nullable(),
  direction,
});

export const cancelRepeatProposalSchema = z.object({
  proposalId: z.string().uuid(),
  kind: z.literal("cancel_repeat"),
  rule_id: z.string().uuid(),
  pot_id: z.string().uuid(),
  before: cancelRepeatSnap,
  summary: z.string(),
});

export const changeProposalSchema = z.discriminatedUnion("kind", [
  editEntryProposalSchema,
  deleteEntryProposalSchema,
  editRepeatProposalSchema,
  createRepeatProposalSchema,
  cancelRepeatProposalSchema,
]);

const accessFields = {
  token: z.string().min(1),
  potId: z.string().uuid().optional(),
};

export const confirmChangeBodySchema = z.discriminatedUnion("kind", [
  editEntryProposalSchema.extend(accessFields),
  deleteEntryProposalSchema.extend(accessFields),
  editRepeatProposalSchema.extend(accessFields),
  createRepeatProposalSchema.extend(accessFields),
  cancelRepeatProposalSchema.extend(accessFields),
]);

export type StagedFact = z.infer<typeof stagedFactSchema>;
export type FactOverlay = z.infer<typeof factOverlaySchema>;
export type EntriesProposal = z.infer<typeof entriesProposalSchema>;
export type AllocateProposal = z.infer<typeof allocateProposalSchema>;
export type ChangeProposal = z.infer<typeof changeProposalSchema>;

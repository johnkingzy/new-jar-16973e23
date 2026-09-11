import { z } from "zod";

export const optionalPotId = z.string().uuid().optional();

export const tokenPotInput = z.object({
  token: z.string().min(1),
  potId: optionalPotId,
});

export const brainStatusInput = tokenPotInput;

export const threadIdInput = tokenPotInput.extend({
  threadId: z.string().uuid(),
});

export const chatBodySchema = z.object({
  token: z.string().min(1),
  potId: optionalPotId,
  threadId: z.string().uuid(),
  text: z.string().min(1).max(8000),
  client_message_id: z.string().min(1).max(128),
});

export const confirmFactsInput = tokenPotInput.extend({
  proposalId: z.string().uuid().optional(),
  factIds: z.array(z.string().uuid()).min(1).max(100),
  overlays: z
    .record(
      z.string().uuid(),
      z.object({
        personId: z.string().uuid().optional(),
        targetPotId: z.string().uuid().optional(),
      }),
    )
    .optional(),
  treatMatchedAsSame: z.array(z.string().uuid()).optional(),
});

export const dismissFactsInput = tokenPotInput.extend({
  proposalId: z.string().uuid().optional(),
  factIds: z.array(z.string().uuid()).min(1).max(100),
});

export const patchFactInput = tokenPotInput.extend({
  factId: z.string().uuid(),
  personId: z.string().uuid().optional(),
  targetPotId: z.string().uuid().optional(),
  note: z.string().max(200).nullable().optional(),
  entryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  amountMajor: z.number().finite().positive().optional(),
});

export const deleteBrainSourceInput = tokenPotInput.extend({
  sourceId: z.string().uuid(),
});

export const confirmAllocationInput = tokenPotInput.extend({
  proposalId: z.string().uuid().optional(),
  toPotId: z.string().uuid(),
  amountMajor: z.number().finite().positive(),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().max(200).optional(),
});

export const skipProposalInput = tokenPotInput.extend({
  proposalId: z.string().uuid(),
  kind: z.enum([
    "entries",
    "allocate",
    "edit_entry",
    "delete_entry",
    "edit_repeat",
    "create_repeat",
    "cancel_repeat",
  ]),
  factIds: z.array(z.string().uuid()).max(100).optional(),
  summary: z.string().max(240).optional(),
});

const isoDateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const confirmChangeInput = tokenPotInput.extend({
  proposalId: z.string().uuid(),
  kind: z.enum(["edit_entry", "delete_entry", "edit_repeat", "create_repeat", "cancel_repeat"]),
  entryId: z.string().uuid().optional(),
  ruleId: z.string().uuid().optional(),
  potIdForWrite: z.string().uuid().optional(),
  direction: z.enum(["in", "out"]).optional(),
  amountMajor: z.number().finite().positive().optional(),
  entryDate: isoDateField.optional(),
  nextDate: isoDateField.optional(),
  note: z.string().max(200).nullable().optional(),
  personId: z.string().uuid().optional(),
  frequency: z.enum(["weekly", "fortnightly", "monthly", "quarterly", "yearly"]).optional(),
  paused: z.boolean().optional(),
  endDate: isoDateField.nullable().optional(),
  summary: z.string().max(240).optional(),
});

/** Live AI SDK ids, DB uuids, and hydrated assistant persist ids (`a:{id}` / `a:{id}:{suffix}`). */
export const brainMessageId = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[\w.:-]+$/);

export const setFeedbackInput = tokenPotInput.extend({
  threadId: z.string().uuid(),
  messageId: brainMessageId,
  vote: z.enum(["helpful", "not_helpful"]),
});

export const listFeedbackInput = threadIdInput;

export type BrainStatusInput = z.infer<typeof brainStatusInput>;

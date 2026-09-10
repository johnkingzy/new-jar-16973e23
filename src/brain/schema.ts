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
  toPotId: z.string().uuid(),
  amountMajor: z.number().finite().positive(),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().max(200).optional(),
});

export type BrainStatusInput = z.infer<typeof brainStatusInput>;

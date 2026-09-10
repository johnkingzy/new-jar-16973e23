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

export type BrainStatusInput = z.infer<typeof brainStatusInput>;

import { z } from "zod";

export const optionalPotId = z.string().uuid().optional();

export const brainStatusInput = z.object({
  token: z.string().min(1),
  potId: optionalPotId,
});

export type BrainStatusInput = z.infer<typeof brainStatusInput>;

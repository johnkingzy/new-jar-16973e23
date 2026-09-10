import { z } from "zod";

export const extractedFactSchema = z.object({
  direction: z.enum(["in", "out"]),
  amount_major: z.number().finite(),
  currency: z.string().min(1).max(3).optional(),
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  merchant: z.string().max(120).optional(),
  note: z.string().max(200).optional(),
  account_hint: z.string().max(8).optional(),
});

export const extractResultSchema = z.object({
  facts: z.array(extractedFactSchema).max(256),
  document_kind: z.enum(["statement", "receipt", "invoice", "csv", "other"]),
  truncated: z.boolean(),
});

export type ExtractedFact = z.infer<typeof extractedFactSchema>;
export type ExtractResult = z.infer<typeof extractResultSchema>;

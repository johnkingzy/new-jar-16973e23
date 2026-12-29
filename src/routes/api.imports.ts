import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ApiAuthError, authenticateApiToken } from "@/lib/api-tokens.server";
import { stageIntegrationImport } from "@/lib/imports.server";

const importRowSchema = z.object({
  external_id: z.string().max(160).nullable().optional(),
  account_ref: z.string().max(80).nullable().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount_cents: z.number().int().positive(),
  direction: z.enum(["in", "out"]),
  merchant: z.string().max(160).nullable().optional(),
  note: z.string().max(200).nullable().optional(),
  pending: z.boolean().optional(),
  target_pot_id: z.string().uuid().nullable().optional(),
});

const importBodySchema = z.object({
  batch_label: z.string().max(120).optional(),
  rows: z.array(importRowSchema).min(1).max(500),
});

export const Route = createFileRoute("/api/imports")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = await authenticateApiToken(request, "pots:import");
          const raw = await request.json().catch(() => null);
          const parsed = importBodySchema.safeParse(raw);
          if (!parsed.success) {
            return Response.json(
              { error: "Invalid import payload", details: parsed.error.flatten() },
              { status: 400 },
            );
          }

          const result = await stageIntegrationImport(auth, {
            batchLabel: parsed.data.batch_label,
            rows: parsed.data.rows,
            source: "import",
          });

          return Response.json({ ok: true, ...result }, { status: 201 });
        } catch (err) {
          if (err instanceof ApiAuthError) {
            return Response.json({ error: err.message }, { status: err.status });
          }
          const message = err instanceof Error ? err.message : "Import failed";
          return Response.json({ error: message }, { status: 400 });
        }
      },
    },
  },
});

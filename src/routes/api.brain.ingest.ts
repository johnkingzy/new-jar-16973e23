import { createFileRoute } from "@tanstack/react-router";
import { requireBrainContext } from "@/brain/access.server";
import { assertBrainOrigin, brainCorsHeaders, brainErrorResponse, brainJson } from "@/brain/http";
import { runIngestStep } from "@/brain/ingest.server";
import { assertRateLimit } from "@/brain/rate-limit.server";
import { logBrainFailure } from "@/brain/usage.server";

export const Route = createFileRoute("/api/brain/ingest")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => {
        try {
          const origin = assertBrainOrigin(request);
          return new Response(null, { status: 204, headers: brainCorsHeaders(origin) });
        } catch (err) {
          return brainErrorResponse("", err);
        }
      },
      POST: async ({ request }) => {
        let origin = "";
        let ctx: Awaited<ReturnType<typeof requireBrainContext>> | undefined;
        try {
          origin = assertBrainOrigin(request);
          const body = (await request.json()) as {
            token?: string;
            potId?: string;
            sourceId?: string;
          };
          if (!body.token) return brainJson(origin, 400, { error: "Missing jar token." });

          ctx = await requireBrainContext(body.token, body.potId, request);
          await assertRateLimit(ctx, "ingest");
          const result = await runIngestStep(ctx, body.sourceId);
          return brainJson(origin, 200, result);
        } catch (err) {
          logBrainFailure(err, ctx);
          return brainErrorResponse(origin, err);
        }
      },
    },
  },
});

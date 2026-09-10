import { createFileRoute } from "@tanstack/react-router";
import { requireBrainContext } from "@/brain/access.server";
import { assertBrainOrigin, brainCorsHeaders, brainErrorResponse, brainJson } from "@/brain/http";
import { storeUpload } from "@/brain/ingest.server";
import { assertRateLimit } from "@/brain/rate-limit.server";
import { logBrainFailure, recordUsage } from "@/brain/usage.server";

const MAX_BYTES = 20_971_520;

export const Route = createFileRoute("/api/brain/upload")({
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
          const length = Number(request.headers.get("content-length") ?? "0");
          if (length > MAX_BYTES) {
            return brainJson(origin, 413, { error: "File must be between 1 byte and 20MB." });
          }

          const form = await request.formData();
          const token = String(form.get("token") ?? "");
          const potRaw = form.get("potId");
          const potId = typeof potRaw === "string" && potRaw ? potRaw : undefined;
          const file = form.get("file");
          if (!token || !(file instanceof File)) {
            return brainJson(origin, 400, { error: "Missing file or jar token." });
          }

          ctx = await requireBrainContext(token, potId, request);
          await assertRateLimit(ctx, "upload");

          const bytes = new Uint8Array(await file.arrayBuffer());
          const result = await storeUpload(ctx, {
            name: file.name,
            type: file.type,
            bytes,
          });
          await recordUsage({
            brainId: ctx.brain.id,
            userId: ctx.userId,
            potId: ctx.scope.id,
            kind: "upload",
            evt: "brain.upload.finish",
          });
          return brainJson(origin, 200, result);
        } catch (err) {
          logBrainFailure(err, ctx);
          return brainErrorResponse(origin, err);
        }
      },
    },
  },
});

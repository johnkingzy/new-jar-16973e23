import { createFileRoute } from "@tanstack/react-router";
import { ApiAuthError, authenticateApiToken } from "@/lib/api-tokens.server";
import { handleMcpJsonRpc } from "@/lib/mcp.server";

export const Route = createFileRoute("/api/mcp")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = await authenticateApiToken(request);
          const body = (await request.json().catch(() => null)) as unknown;
          if (!body || typeof body !== "object" || Array.isArray(body)) {
            return Response.json(
              { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
              { status: 400 },
            );
          }
          const rec = body as Record<string, unknown>;
          if (rec["jsonrpc"] !== "2.0" || typeof rec["method"] !== "string") {
            return Response.json(
              { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } },
              { status: 400 },
            );
          }

          // JSON-RPC notifications (no `id`, e.g. `notifications/initialized`) return 202 Accepted with no body.
          if (!("id" in rec)) {
            return new Response(null, { status: 202 });
          }

          const reply = await handleMcpJsonRpc(auth, rec);
          return Response.json(reply, {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        } catch (err) {
          if (err instanceof ApiAuthError) {
            return Response.json(
              { jsonrpc: "2.0", id: null, error: { code: -32001, message: err.message } },
              { status: err.status },
            );
          }
          return Response.json(
            {
              jsonrpc: "2.0",
              id: null,
              error: { code: -32603, message: err instanceof Error ? err.message : "Internal error" },
            },
            { status: 500 },
          );
        }
      },
    },
  },
});

import { originAllowed } from "./origin";
import { BrainDisabledError } from "./access.server";
import { BrainRateLimitError } from "./rate-limit.server";

export function assertBrainOrigin(request: Request): string {
  const origin = request.headers.get("origin");
  if (!originAllowed(origin)) {
    throw Object.assign(new Error("That request is not allowed."), { status: 403 });
  }
  return origin!;
}

export function brainCorsHeaders(origin: string): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

export function brainJson(origin: string, status: number, body: unknown): Response {
  return Response.json(body, { status, headers: brainCorsHeaders(origin) });
}

export function brainErrorResponse(origin: string, err: unknown): Response {
  if (err instanceof BrainDisabledError) {
    return brainJson(origin, 404, { error: err.message });
  }
  if (err instanceof BrainRateLimitError) {
    return brainJson(origin, 429, { error: err.message });
  }
  const message = err instanceof Error ? err.message : "Something went wrong.";
  const status =
    err && typeof err === "object" && "status" in err && typeof err.status === "number"
      ? err.status
      : message === "Sign in with your email first."
        ? 401
        : message === "Save this jar to an account first."
          ? 403
          : 400;
  return brainJson(origin, status, { error: message });
}

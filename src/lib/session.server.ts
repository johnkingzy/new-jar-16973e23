import { getRequest } from "@tanstack/react-start/server";
import { verifyAuthToken } from "./auth-jwt.server";

export async function userIdFromAuthorization(authHeader: string | null): Promise<string | null> {
  if (!authHeader?.startsWith("Bearer ")) return null;
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) return null;
  const payload = await verifyAuthToken(token);
  return payload?.sub ?? null;
}

export async function getOptionalUserId(): Promise<string | null> {
  try {
    const request = getRequest();
    return userIdFromAuthorization(request.headers.get("authorization"));
  } catch {
    return null;
  }
}

/** Server routes pass the handler `Request`. Server functions can omit it. */
export async function getOptionalUserIdFromRequest(
  request?: Request | undefined,
): Promise<string | null> {
  if (request) return userIdFromAuthorization(request.headers.get("authorization"));
  return getOptionalUserId();
}

export async function requireUserId(): Promise<string> {
  const userId = await getOptionalUserId();
  if (!userId) {
    throw new Error("Sign in with your email first.");
  }
  return userId;
}

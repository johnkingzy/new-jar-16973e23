import { getRequest } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export async function userIdFromAuthorization(authHeader: string | null): Promise<string | null> {
  if (!authHeader?.startsWith("Bearer ")) return null;

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token || token.split(".").length !== 3) return null;

  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) return null;

  const supabase = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
  });

  const { data, error } = await supabase.auth.getClaims(token);
  if (error || !data?.claims?.sub) return null;
  return String(data.claims.sub);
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
    // Deliberately doesn't say "enter the code": the same email offers a link,
    // and either one gets you here.
    throw new Error("Sign in with your email first.");
  }
  return userId;
}

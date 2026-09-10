/**
 * Per-brain rate windows in Postgres. Isolates on Cloudflare do not share memory,
 * so an in-process map would not hold.
 *
 * Not called from requireBrainContext: listing threads must not burn the chat
 * quota. Chat, upload, ingest, and search call assertRateLimit themselves.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { BrainContext } from "./access.server";

export type RateKind = "chat" | "upload" | "ingest" | "search";

/** 30 chat turns / user / brain / UTC hour. 10 uploads / brain / UTC day. */
export const RATE_LIMITS: Record<RateKind, number> = {
  chat: 30,
  search: 30,
  ingest: 30,
  upload: 10,
};

const LIMITS = RATE_LIMITS;

export class BrainRateLimitError extends Error {
  constructor() {
    super("Slow down. Try again in a bit.");
    this.name = "BrainRateLimitError";
  }
}

export function rateWindowStart(kind: RateKind, now = new Date()): string {
  if (kind === "upload") {
    return new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    ).toISOString();
  }
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours()),
  ).toISOString();
}

export async function assertRateLimit(ctx: BrainContext, kind: RateKind): Promise<void> {
  const limit = LIMITS[kind];
  const windowStart = rateWindowStart(kind);
  const userId = kind === "upload" ? null : ctx.userId;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    let query = supabaseAdmin
      .from("brain_rate_windows")
      .select("id, count")
      .eq("brain_id", ctx.brain.id)
      .eq("kind", kind)
      .eq("window_start", windowStart);

    query = userId ? query.eq("user_id", userId) : query.is("user_id", null);

    const { data: existing, error: readError } = await query.maybeSingle();
    if (readError) throw new Error("Couldn't check the rate limit.");

    if (!existing) {
      const { error: insertError } = await supabaseAdmin.from("brain_rate_windows").insert({
        user_id: userId,
        brain_id: ctx.brain.id,
        kind,
        window_start: windowStart,
        count: 1,
      });
      if (insertError?.code === "23505") continue;
      if (insertError) throw new Error("Couldn't check the rate limit.");
      return;
    }

    if (existing.count >= limit) throw new BrainRateLimitError();

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("brain_rate_windows")
      .update({ count: existing.count + 1 })
      .eq("id", existing.id)
      .eq("count", existing.count)
      .select("id")
      .maybeSingle();

    if (updateError) throw new Error("Couldn't check the rate limit.");
    if (updated) return;
  }

  throw new BrainRateLimitError();
}

import { getDb } from "@/lib/cf-env.server";
import { isUniqueViolation } from "@/db/mappers";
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
  const db = await getDb();
  const limit = LIMITS[kind];
  const windowStart = rateWindowStart(kind);
  const userId = kind === "upload" ? null : ctx.userId;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const existing = userId
      ? await db
          .prepare(
            `SELECT id, count FROM brain_rate_windows
             WHERE brain_id = ? AND kind = ? AND window_start = ? AND user_id = ?
             LIMIT 1`,
          )
          .bind(ctx.brain.id, kind, windowStart, userId)
          .first<{ id: string; count: number }>()
      : await db
          .prepare(
            `SELECT id, count FROM brain_rate_windows
             WHERE brain_id = ? AND kind = ? AND window_start = ? AND user_id IS NULL
             LIMIT 1`,
          )
          .bind(ctx.brain.id, kind, windowStart)
          .first<{ id: string; count: number }>();

    if (!existing) {
      try {
        await db
          .prepare(
            `INSERT INTO brain_rate_windows (id, user_id, brain_id, kind, window_start, count)
             VALUES (?, ?, ?, ?, ?, 1)`,
          )
          .bind(crypto.randomUUID(), userId, ctx.brain.id, kind, windowStart)
          .run();
        return;
      } catch (err) {
        if (isUniqueViolation(err)) continue;
        throw new Error("Couldn't check the rate limit.");
      }
    }

    if (existing.count >= limit) throw new BrainRateLimitError();

    const updated = await db
      .prepare(
        `UPDATE brain_rate_windows SET count = ?
         WHERE id = ? AND count = ?
         RETURNING id`,
      )
      .bind(existing.count + 1, existing.id, existing.count)
      .first<{ id: string }>();

    if (updated) return;
  }

  throw new BrainRateLimitError();
}

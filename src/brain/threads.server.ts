import { getDb } from "@/lib/cf-env.server";
import { parseJson, type RawRow } from "@/db/mappers";
import type { Json } from "@/db/types";
import type { BrainContext } from "./access.server";
import type { BrainMessageRow, BrainThreadSummary } from "./types";

export async function listBrainThreads(ctx: BrainContext): Promise<BrainThreadSummary[]> {
  const db = await getDb();
  const res = await db
    .prepare(
      `SELECT id, title, created_at, updated_at
       FROM brain_threads
       WHERE brain_id = ?
       ORDER BY updated_at DESC`,
    )
    .bind(ctx.brain.id)
    .all<{ id: string; title: string | null; created_at: string; updated_at: string }>();

  return (res.results ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export async function createBrainThread(ctx: BrainContext): Promise<BrainThreadSummary> {
  const db = await getDb();
  const row = await db
    .prepare(
      `INSERT INTO brain_threads (id, brain_id, created_by)
       VALUES (?, ?, ?)
       RETURNING id, title, created_at, updated_at`,
    )
    .bind(crypto.randomUUID(), ctx.brain.id, ctx.userId)
    .first<{ id: string; title: string | null; created_at: string; updated_at: string }>();

  if (!row) throw new Error("Couldn't start a conversation.");
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function assertThread(
  ctx: BrainContext,
  threadId: string,
): Promise<{ id: string; brain_id: string }> {
  const db = await getDb();
  const data = await db
    .prepare(`SELECT id, brain_id FROM brain_threads WHERE id = ? AND brain_id = ? LIMIT 1`)
    .bind(threadId, ctx.brain.id)
    .first<{ id: string; brain_id: string }>();

  if (!data) throw new Error("That conversation isn't on this jar.");
  return data;
}

export async function listBrainMessages(
  ctx: BrainContext,
  threadId: string,
): Promise<BrainMessageRow[]> {
  await assertThread(ctx, threadId);
  const db = await getDb();

  const res = await db
    .prepare(
      `SELECT id, thread_id, user_id, client_message_id, role, parts, created_at
       FROM brain_messages
       WHERE thread_id = ?
       ORDER BY created_at ASC, id ASC`,
    )
    .bind(threadId)
    .all<RawRow>();

  return (res.results ?? []).map((row) => {
    const role = row["role"];
    if (role !== "user" && role !== "assistant" && role !== "system") {
      throw new Error("Couldn't load messages.");
    }
    return {
      id: String(row["id"]),
      threadId: String(row["thread_id"]),
      userId: (row["user_id"] as string | null) ?? null,
      clientMessageId: (row["client_message_id"] as string | null) ?? null,
      role,
      parts: parseJson<Json>(row["parts"], []),
      createdAt: String(row["created_at"]),
    };
  });
}

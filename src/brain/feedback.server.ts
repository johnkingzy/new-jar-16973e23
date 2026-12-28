import { getDb } from "@/lib/cf-env.server";
import { placeholders } from "@/db/mappers";
import type { BrainContext } from "./access.server";
import type { BrainFeedbackVote, BrainMessageFeedback } from "./types";
import { assistantClientMessageId } from "./hydrate";
import { assertThread } from "./threads.server";

export async function listMessageFeedback(
  ctx: BrainContext,
  threadId: string,
): Promise<BrainMessageFeedback[]> {
  await assertThread(ctx, threadId);
  const db = await getDb();
  const msgRes = await db
    .prepare(
      `SELECT id, client_message_id FROM brain_messages
       WHERE thread_id = ? AND role = 'assistant'`,
    )
    .bind(threadId)
    .all<{ id: string; client_message_id: string | null }>();

  const messages = msgRes.results ?? [];
  const ids = messages.map((row) => row.id);
  if (ids.length === 0) return [];

  const fbRes = await db
    .prepare(
      `SELECT message_id, vote FROM brain_message_feedback
       WHERE user_id = ? AND message_id IN (${placeholders(ids.length)})`,
    )
    .bind(ctx.userId, ...ids)
    .all<{ message_id: string; vote: string }>();

  const clientIdById = new Map(messages.map((row) => [row.id, row.client_message_id]));
  return (fbRes.results ?? []).flatMap((row) => {
    if (row.vote !== "helpful" && row.vote !== "not_helpful") return [];
    return [
      {
        messageId: row.message_id,
        clientMessageId: clientIdById.get(row.message_id) ?? null,
        vote: row.vote,
      },
    ];
  });
}

export async function setMessageFeedback(
  ctx: BrainContext,
  input: { threadId: string; messageId: string; vote: BrainFeedbackVote },
): Promise<{ vote: BrainFeedbackVote }> {
  await assertThread(ctx, input.threadId);
  const prefix = assistantClientMessageId(input.messageId);
  const db = await getDb();

  const msgRes = await db
    .prepare(
      `SELECT id, client_message_id FROM brain_messages
       WHERE thread_id = ? AND role = 'assistant'
       ORDER BY created_at DESC`,
    )
    .bind(input.threadId)
    .all<{ id: string; client_message_id: string | null }>();

  const message = (msgRes.results ?? []).find((row) => {
    const stored = row.client_message_id;
    return (
      row.id === input.messageId ||
      stored === input.messageId ||
      stored === prefix ||
      (stored != null && stored.startsWith(`${prefix}:`))
    );
  });
  if (!message) throw new Error("That reply isn't on this chat.");

  await db
    .prepare(
      `INSERT INTO brain_message_feedback (id, message_id, user_id, vote)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(message_id, user_id) DO UPDATE SET vote = excluded.vote`,
    )
    .bind(crypto.randomUUID(), message.id, ctx.userId, input.vote)
    .run();

  return { vote: input.vote };
}

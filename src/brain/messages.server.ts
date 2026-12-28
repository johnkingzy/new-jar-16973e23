import type { UIMessage } from "ai";
import { getDb } from "@/lib/cf-env.server";
import { isUniqueViolation, parseJson, type RawRow } from "@/db/mappers";
import type { Json } from "@/db/types";
import type { BrainMessageRow } from "./types";
import { planAssistantPersist } from "./hydrate";
import { stubThreadTitle } from "./titles.server";

function asUiMessage(row: {
  id: string;
  role: string;
  parts: Json;
  client_message_id: string | null;
}): UIMessage {
  const role = row.role === "assistant" || row.role === "system" ? row.role : "user";
  const parts = Array.isArray(row.parts) ? row.parts : [{ type: "text", text: "" }];
  return {
    id: row.client_message_id ?? row.id,
    role,
    parts: parts as UIMessage["parts"],
  };
}

export async function persistUserMessage(input: {
  threadId: string;
  userId: string;
  clientMessageId: string;
  text: string;
}): Promise<void> {
  const db = await getDb();
  const partsJson = JSON.stringify([{ type: "text", text: input.text }]);
  try {
    await db
      .prepare(
        `INSERT INTO brain_messages (id, thread_id, user_id, client_message_id, role, parts)
         VALUES (?, ?, ?, ?, 'user', ?)`,
      )
      .bind(crypto.randomUUID(), input.threadId, input.userId, input.clientMessageId, partsJson)
      .run();
  } catch (err) {
    if (!isUniqueViolation(err)) throw new Error("Couldn't save that message.");
  }

  await db
    .prepare(`UPDATE brain_threads SET updated_at = ? WHERE id = ?`)
    .bind(new Date().toISOString(), input.threadId)
    .run();
  await stubThreadTitle(input.threadId, input.text);
}

async function lastThreadMessage(threadId: string) {
  const db = await getDb();
  const data = await db
    .prepare(
      `SELECT role, client_message_id
       FROM brain_messages
       WHERE thread_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
    )
    .bind(threadId)
    .first<{ role: string; client_message_id: string | null }>();
  if (!data) return null;
  return { role: data.role, clientMessageId: data.client_message_id };
}

async function insertAssistant(threadId: string, clientMessageId: string, parts: Json) {
  const db = await getDb();
  await db
    .prepare(
      `INSERT INTO brain_messages (id, thread_id, user_id, client_message_id, role, parts)
       VALUES (?, ?, NULL, ?, 'assistant', ?)`,
    )
    .bind(crypto.randomUUID(), threadId, clientMessageId, JSON.stringify(parts))
    .run();
}

export async function persistAssistantTurn(threadId: string, message: UIMessage): Promise<void> {
  const parts = message.parts as Json;
  const last = await lastThreadMessage(threadId);
  const first = planAssistantPersist({
    messageId: message.id,
    conflict: false,
    last,
    uniqueSuffix: crypto.randomUUID(),
  });

  try {
    await insertAssistant(threadId, first.clientMessageId, parts);
  } catch (err) {
    if (!isUniqueViolation(err)) throw new Error("Couldn't save the reply.");
    const plan = planAssistantPersist({
      messageId: message.id,
      conflict: true,
      last: await lastThreadMessage(threadId),
      uniqueSuffix: crypto.randomUUID(),
    });
    if (plan.action === "update") {
      const db = await getDb();
      await db
        .prepare(
          `UPDATE brain_messages SET parts = ? WHERE thread_id = ? AND client_message_id = ?`,
        )
        .bind(JSON.stringify(parts), threadId, plan.clientMessageId)
        .run();
    } else {
      await insertAssistant(threadId, plan.clientMessageId, parts);
    }
  }

  const db = await getDb();
  await db
    .prepare(`UPDATE brain_threads SET updated_at = ? WHERE id = ?`)
    .bind(new Date().toISOString(), threadId)
    .run();
}

export async function loadThreadUiMessages(threadId: string, limit = 40): Promise<UIMessage[]> {
  const rows = await loadRawThreadMessages(threadId);
  const sliced = rows.length > limit ? rows.slice(rows.length - limit) : rows;
  return sliced.map(asUiMessage);
}

export function assistantFollowing(
  messages: Array<Pick<BrainMessageRow, "role" | "clientMessageId" | "createdAt"> & { id: string }>,
  clientMessageId: string,
): boolean {
  const idx = messages.findIndex((m) => m.role === "user" && m.clientMessageId === clientMessageId);
  if (idx < 0) return false;
  return messages.slice(idx + 1).some((m) => m.role === "assistant");
}

export async function loadRawThreadMessages(threadId: string) {
  const db = await getDb();
  const res = await db
    .prepare(
      `SELECT id, role, parts, client_message_id, created_at
       FROM brain_messages
       WHERE thread_id = ?
       ORDER BY created_at ASC, id ASC`,
    )
    .bind(threadId)
    .all<RawRow>();

  return (res.results ?? []).map((row) => ({
    id: String(row["id"]),
    role: String(row["role"]),
    parts: parseJson<Json>(row["parts"], []),
    client_message_id: (row["client_message_id"] as string | null) ?? null,
    created_at: String(row["created_at"]),
  }));
}

export function isInterruptedTurn(message: UIMessage): boolean {
  if (message.role !== "assistant") return false;
  const textParts = message.parts.filter((p) => p.type === "text");
  return textParts.length === 1 && textParts[0]?.text === "Interrupted.";
}

export function findAssistantAfter(
  rows: Array<{
    id: string;
    role: string;
    parts: Json;
    client_message_id: string | null;
    created_at: string;
  }>,
  clientMessageId: string,
): UIMessage | null {
  const idx = rows.findIndex((m) => m.role === "user" && m.client_message_id === clientMessageId);
  if (idx < 0) return null;
  const next = rows.slice(idx + 1).find((m) => m.role === "assistant");
  return next ? asUiMessage(next) : null;
}

export async function deleteInterruptedAssistantTurn(
  threadId: string,
  clientMessageId: string,
): Promise<void> {
  const raw = await loadRawThreadMessages(threadId);
  const idx = raw.findIndex((m) => m.role === "user" && m.client_message_id === clientMessageId);
  if (idx < 0) return;
  const next = raw.slice(idx + 1).find((m) => m.role === "assistant");
  if (!next) return;
  const ui = asUiMessage(next);
  if (isInterruptedTurn(ui)) {
    const db = await getDb();
    await db.prepare(`DELETE FROM brain_messages WHERE id = ?`).bind(next.id).run();
  }
}

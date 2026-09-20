import type { UIMessage } from "ai";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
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
  const { error } = await supabaseAdmin.from("brain_messages").insert({
    thread_id: input.threadId,
    user_id: input.userId,
    client_message_id: input.clientMessageId,
    role: "user",
    parts: [{ type: "text", text: input.text }] as Json,
  });
  if (error && error.code !== "23505") throw new Error("Couldn't save that message.");
  await supabaseAdmin
    .from("brain_threads")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", input.threadId);
  await stubThreadTitle(input.threadId, input.text);
}

async function lastThreadMessage(threadId: string) {
  const { data } = await supabaseAdmin
    .from("brain_messages")
    .select("role, client_message_id")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return { role: data.role, clientMessageId: data.client_message_id };
}

async function insertAssistant(threadId: string, clientMessageId: string, parts: Json) {
  return supabaseAdmin.from("brain_messages").insert({
    thread_id: threadId,
    user_id: null,
    client_message_id: clientMessageId,
    role: "assistant",
    parts,
  });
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
  const { error } = await insertAssistant(threadId, first.clientMessageId, parts);
  if (error?.code === "23505") {
    const plan = planAssistantPersist({
      messageId: message.id,
      conflict: true,
      last: await lastThreadMessage(threadId),
      uniqueSuffix: crypto.randomUUID(),
    });
    if (plan.action === "update") {
      const { error: updateError } = await supabaseAdmin
        .from("brain_messages")
        .update({ parts })
        .eq("thread_id", threadId)
        .eq("client_message_id", plan.clientMessageId);
      if (updateError) throw new Error("Couldn't save the reply.");
    } else {
      const retry = await insertAssistant(threadId, plan.clientMessageId, parts);
      if (retry.error) throw new Error("Couldn't save the reply.");
    }
  } else if (error) {
    throw new Error("Couldn't save the reply.");
  }
  await supabaseAdmin
    .from("brain_threads")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", threadId);
}

export async function loadThreadUiMessages(threadId: string, limit = 40): Promise<UIMessage[]> {
  const { data, error } = await supabaseAdmin
    .from("brain_messages")
    .select("id, role, parts, client_message_id, created_at")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) throw new Error("Couldn't load messages.");
  const rows = data ?? [];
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
  const { data, error } = await supabaseAdmin
    .from("brain_messages")
    .select("id, role, parts, client_message_id, created_at")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) throw new Error("Couldn't load messages.");
  return data ?? [];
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
    await supabaseAdmin.from("brain_messages").delete().eq("id", next.id);
  }
}

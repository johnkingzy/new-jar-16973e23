import type { UIMessage } from "ai";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import type { BrainMessageRow } from "./types";
import { assistantClientMessageId } from "./hydrate";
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

export async function persistAssistantTurn(threadId: string, message: UIMessage): Promise<void> {
  const clientMessageId = assistantClientMessageId(message.id);
  const parts = message.parts as Json;
  const { error } = await supabaseAdmin.from("brain_messages").insert({
    thread_id: threadId,
    user_id: null,
    client_message_id: clientMessageId,
    role: "assistant",
    parts,
  });
  if (error?.code === "23505") {
    const { error: updateError } = await supabaseAdmin
      .from("brain_messages")
      .update({ parts })
      .eq("thread_id", threadId)
      .eq("client_message_id", clientMessageId);
    if (updateError) throw new Error("Couldn't save the reply.");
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
    .order("created_at", { ascending: true });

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
    .order("created_at", { ascending: true });
  if (error) throw new Error("Couldn't load messages.");
  return data ?? [];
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

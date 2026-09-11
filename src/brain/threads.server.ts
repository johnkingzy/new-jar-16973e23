import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import type { BrainContext } from "./access.server";
import type { BrainMessageRow, BrainThreadSummary } from "./types";

export async function listBrainThreads(ctx: BrainContext): Promise<BrainThreadSummary[]> {
  const { data, error } = await supabaseAdmin
    .from("brain_threads")
    .select("id, title, created_at, updated_at")
    .eq("brain_id", ctx.brain.id)
    .order("updated_at", { ascending: false });

  if (error) throw new Error("Couldn't load conversations.");
  return (data ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export async function createBrainThread(ctx: BrainContext): Promise<BrainThreadSummary> {
  const { data, error } = await supabaseAdmin
    .from("brain_threads")
    .insert({
      brain_id: ctx.brain.id,
      created_by: ctx.userId,
    })
    .select("id, title, created_at, updated_at")
    .single();

  if (error || !data) throw new Error("Couldn't start a conversation.");
  return {
    id: data.id,
    title: data.title,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function assertThread(
  ctx: BrainContext,
  threadId: string,
): Promise<{ id: string; brain_id: string }> {
  const { data, error } = await supabaseAdmin
    .from("brain_threads")
    .select("id, brain_id")
    .eq("id", threadId)
    .eq("brain_id", ctx.brain.id)
    .maybeSingle();

  if (error) throw new Error("Couldn't load that conversation.");
  if (!data) throw new Error("That conversation isn't on this jar.");
  return data;
}

export async function listBrainMessages(
  ctx: BrainContext,
  threadId: string,
): Promise<BrainMessageRow[]> {
  await assertThread(ctx, threadId);

  const { data, error } = await supabaseAdmin
    .from("brain_messages")
    .select("id, thread_id, user_id, client_message_id, role, parts, created_at")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) throw new Error("Couldn't load messages.");

  return (data ?? []).map((row) => {
    const role = row.role;
    if (role !== "user" && role !== "assistant" && role !== "system") {
      throw new Error("Couldn't load messages.");
    }
    return {
      id: row.id,
      threadId: row.thread_id,
      userId: row.user_id,
      clientMessageId: row.client_message_id,
      role,
      parts: row.parts as Json,
      createdAt: row.created_at,
    };
  });
}

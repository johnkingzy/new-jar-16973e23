import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { BrainContext } from "./access.server";
import type { BrainFeedbackVote, BrainMessageFeedback } from "./types";
import { assistantClientMessageId } from "./hydrate";
import { assertThread } from "./threads.server";

export async function listMessageFeedback(
  ctx: BrainContext,
  threadId: string,
): Promise<BrainMessageFeedback[]> {
  await assertThread(ctx, threadId);
  const { data: messages, error: messageError } = await supabaseAdmin
    .from("brain_messages")
    .select("id, client_message_id")
    .eq("thread_id", threadId)
    .eq("role", "assistant");
  if (messageError) throw new Error("Couldn't load feedback.");
  const ids = (messages ?? []).map((row) => row.id);
  if (ids.length === 0) return [];

  const { data, error } = await supabaseAdmin
    .from("brain_message_feedback")
    .select("message_id, vote")
    .eq("user_id", ctx.userId)
    .in("message_id", ids);
  if (error) throw new Error("Couldn't load feedback.");

  const clientIdById = new Map((messages ?? []).map((row) => [row.id, row.client_message_id]));
  return (data ?? []).flatMap((row) => {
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
  const aliases = [input.messageId, assistantClientMessageId(input.messageId)];
  const { data: byClient, error: clientError } = await supabaseAdmin
    .from("brain_messages")
    .select("id")
    .eq("thread_id", input.threadId)
    .eq("role", "assistant")
    .in("client_message_id", aliases)
    .maybeSingle();
  if (clientError) throw new Error("Couldn't save that feedback.");
  let message = byClient;
  if (!message) {
    const { data: byId, error: idError } = await supabaseAdmin
      .from("brain_messages")
      .select("id")
      .eq("thread_id", input.threadId)
      .eq("role", "assistant")
      .eq("id", input.messageId)
      .maybeSingle();
    if (idError) throw new Error("Couldn't save that feedback.");
    message = byId;
  }
  if (!message) throw new Error("That reply isn't on this chat.");

  const { error } = await supabaseAdmin.from("brain_message_feedback").upsert(
    {
      message_id: message.id,
      user_id: ctx.userId,
      vote: input.vote,
    },
    { onConflict: "message_id,user_id" },
  );
  if (error) throw new Error("Couldn't save that feedback.");
  return { vote: input.vote };
}

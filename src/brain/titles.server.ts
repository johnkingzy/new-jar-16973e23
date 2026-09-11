import { generateText } from "ai";
import { xai } from "@ai-sdk/xai";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { fallbackThreadTitle, sanitizeThreadTitle } from "./titles";

const MODEL = process.env["XAI_MODEL"] ?? "grok-4.6";

export async function stubThreadTitle(threadId: string, userText: string): Promise<void> {
  const title = fallbackThreadTitle(userText);
  await supabaseAdmin
    .from("brain_threads")
    .update({
      title,
      title_stub: true,
      updated_at: new Date().toISOString(),
    })
    .eq("id", threadId)
    .is("title", null);
}

export async function maybeTitleThread(
  threadId: string,
  userText: string,
  assistantText: string,
): Promise<void> {
  const { data: thread, error } = await supabaseAdmin
    .from("brain_threads")
    .select("id, title, title_stub")
    .eq("id", threadId)
    .maybeSingle();
  if (error || !thread) return;
  if (thread.title && !thread.title_stub) return;

  let titled = sanitizeThreadTitle(thread.title ?? "") ?? fallbackThreadTitle(userText);
  try {
    const { text } = await generateText({
      model: xai.responses(MODEL),
      providerOptions: { xai: { reasoningEffort: "low" } },
      maxOutputTokens: 24,
      prompt: [
        "Title this Money Jar chat in 4 to 6 words.",
        "No quotes. No period. Name the money, person, or jar if you can.",
        `User: ${userText.slice(0, 240)}`,
        `Assistant: ${assistantText.slice(0, 240)}`,
      ].join("\n"),
    });
    titled = sanitizeThreadTitle(text) ?? titled;
  } catch {
    // Keep the stub. Naming the thread is not worth failing the turn.
  }

  await supabaseAdmin
    .from("brain_threads")
    .update({
      title: titled,
      title_stub: false,
      updated_at: new Date().toISOString(),
    })
    .eq("id", threadId);
}

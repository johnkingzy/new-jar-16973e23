import { generateText } from "ai";
import { xai } from "@ai-sdk/xai";
import { getDb, getEnvVar } from "@/lib/cf-env.server";
import { toBool } from "@/db/mappers";
import { fallbackThreadTitle, sanitizeThreadTitle } from "./titles";

export async function stubThreadTitle(threadId: string, userText: string): Promise<void> {
  const db = await getDb();
  const title = fallbackThreadTitle(userText);
  await db
    .prepare(
      `UPDATE brain_threads
       SET title = ?, title_stub = 1, updated_at = ?
       WHERE id = ? AND title IS NULL`,
    )
    .bind(title, new Date().toISOString(), threadId)
    .run();
}

export async function maybeTitleThread(
  threadId: string,
  userText: string,
  assistantText: string,
): Promise<void> {
  const db = await getDb();
  const thread = await db
    .prepare(`SELECT id, title, title_stub FROM brain_threads WHERE id = ? LIMIT 1`)
    .bind(threadId)
    .first<{ id: string; title: string | null; title_stub: number | boolean }>();
  if (!thread) return;
  if (thread.title && !toBool(thread.title_stub)) return;

  const model = (await getEnvVar("XAI_MODEL")) ?? "grok-4.6";
  let titled = sanitizeThreadTitle(thread.title ?? "") ?? fallbackThreadTitle(userText);
  try {
    const { text } = await generateText({
      model: xai.responses(model),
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

  await db
    .prepare(
      `UPDATE brain_threads
       SET title = ?, title_stub = 0, updated_at = ?
       WHERE id = ?`,
    )
    .bind(titled, new Date().toISOString(), threadId)
    .run();
}

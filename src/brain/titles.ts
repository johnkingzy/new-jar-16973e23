/** First-pass title from the user's opening line, used until the model names the thread. */
export function fallbackThreadTitle(userText: string): string {
  const one = userText.trim().replace(/\s+/g, " ");
  if (one.length <= 48) return one || "New chat";
  return one.slice(0, 48).trimEnd();
}

export function sanitizeThreadTitle(raw: string): string | null {
  const title = raw
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\s+/g, " ")
    .replace(/[.]+$/g, "")
    .slice(0, 80)
    .trim();
  if (title.length < 2) return null;
  return title;
}

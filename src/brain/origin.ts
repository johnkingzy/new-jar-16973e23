/**
 * Fail-closed Origin check for /api/brain/* (CSRF middleware does not wrap
 * server routes). Browser POSTs must send Origin.
 */
export function originAllowed(origin: string | null): boolean {
  if (!origin) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }

  const extra = (process.env["JAR_BRAIN_ORIGINS"] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (extra.includes(origin)) return true;

  if (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) {
    return url.port === "3000" || url.port === "";
  }
  if (url.protocol !== "https:") return false;
  if (url.hostname === "new-jar.lovable.app") return true;
  if (url.hostname === "lovable.app" || url.hostname.endsWith(".lovable.app")) return true;
  if (url.hostname === "lovable.dev" || url.hostname.endsWith(".lovable.dev")) return true;
  return false;
}

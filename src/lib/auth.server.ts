import { getDb, getEnvVar } from "./cf-env.server";
import {
  generateOtpCode,
  generateRandomToken,
  sha256Hex,
  signAuthToken,
  verifyAuthToken,
} from "./auth-jwt.server";

export interface AuthUser {
  id: string;
  email: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_TTL_MS = 15 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;

export async function sendOtpEmail(emailRaw: string, origin?: string): Promise<{ email: string }> {
  const email = emailRaw.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) {
    throw new Error("That email address doesn't look valid.");
  }

  const db = await getDb();

  // Enforce 60s resend cooldown per email.
  const latest = await db
    .prepare(
      `SELECT created_at FROM auth_otp_codes
       WHERE email = ?
       ORDER BY created_at DESC
       LIMIT 1`,
    )
    .bind(email)
    .first<{ created_at: string }>();

  if (latest) {
    const ageMs = Date.now() - Date.parse(latest.created_at);
    if (Number.isFinite(ageMs) && ageMs < RESEND_COOLDOWN_MS) {
      throw new Error("We just sent one. Give it a minute before asking for another.");
    }
  }

  const code = generateOtpCode();
  const linkToken = generateRandomToken();
  const [codeHash, tokenHash] = await Promise.all([sha256Hex(code), sha256Hex(linkToken)]);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();

  await db
    .prepare(
      `INSERT INTO auth_otp_codes (id, email, code_hash, token_hash, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(crypto.randomUUID(), email, codeHash, tokenHash, expiresAt)
    .run();

  const callbackUrl = origin
    ? `${origin.replace(/\/+$/, "")}/auth/callback?token_hash=${encodeURIComponent(linkToken)}&type=email`
    : undefined;

  const resendKey = await getEnvVar("RESEND_API_KEY");
  const fromEmail = (await getEnvVar("AUTH_EMAIL_FROM")) ?? "Money Jar <noreply@moneyjar.app>";

  if (resendKey) {
    const html = [
      `<p>Your Money Jar sign-in code is:</p>`,
      `<p style="font-size:28px;font-weight:700;letter-spacing:4px;">${code}</p>`,
      callbackUrl ? `<p>Or tap to sign in directly: <a href="${callbackUrl}">Sign in to Money Jar</a></p>` : "",
      `<p>This code expires in 15 minutes.</p>`,
    ].join("\n");

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [email],
        subject: `${code} is your Money Jar code`,
        html,
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error("[auth] Resend error:", res.status, body);
      throw new Error("Couldn't send a sign-in link to that email.");
    }
  } else {
    console.info(`[auth] Dev OTP for ${email}: ${code}${callbackUrl ? ` | ${callbackUrl}` : ""}`);
  }

  return { email };
}

export async function verifyOtp(input: {
  email?: string;
  code?: string;
  tokenHash?: string;
}): Promise<{ token: string; user: AuthUser }> {
  const db = await getDb();
  const nowIso = new Date().toISOString();

  let row: { id: string; email: string; expires_at: string; consumed_at: string | null } | null = null;

  if (input.tokenHash) {
    const hash = await sha256Hex(input.tokenHash.trim());
    row = await db
      .prepare(
        `SELECT id, email, expires_at, consumed_at
         FROM auth_otp_codes
         WHERE token_hash = ?
         LIMIT 1`,
      )
      .bind(hash)
      .first();
  } else if (input.email && input.code) {
    const email = input.email.trim().toLowerCase();
    const codeHash = await sha256Hex(input.code.trim());
    row = await db
      .prepare(
        `SELECT id, email, expires_at, consumed_at
         FROM auth_otp_codes
         WHERE email = ? AND code_hash = ?
         ORDER BY created_at DESC
         LIMIT 1`,
      )
      .bind(email, codeHash)
      .first();
  }

  if (!row || row.consumed_at) {
    throw new Error("That code didn't match. Check the latest email and try again.");
  }
  if (row.expires_at < nowIso) {
    throw new Error("That code has expired. Ask for a new one.");
  }

  await db
    .prepare(`UPDATE auth_otp_codes SET consumed_at = ? WHERE id = ?`)
    .bind(nowIso, row.id)
    .run();

  // Upsert user
  const newUserId = crypto.randomUUID();
  await db
    .prepare(`INSERT INTO users (id, email) VALUES (?, ?) ON CONFLICT(email) DO NOTHING`)
    .bind(newUserId, row.email)
    .run();

  const user = await db
    .prepare(`SELECT id, email FROM users WHERE email = ? LIMIT 1`)
    .bind(row.email)
    .first<AuthUser>();

  if (!user) {
    throw new Error("Failed to create user session.");
  }

  const token = await signAuthToken(user);
  return { token, user };
}

export async function getUserFromToken(token: string): Promise<AuthUser | null> {
  const payload = await verifyAuthToken(token);
  if (!payload) return null;
  return { id: payload.sub, email: payload.email };
}

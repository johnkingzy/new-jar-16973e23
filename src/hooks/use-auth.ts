import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

const PENDING_CLAIM_KEY = "money-jar-pending-claim";
const LAST_SENT_KEY = "money-jar-code-sent-at";
const DECLINED_CLAIMS_KEY = "money-jar-declined-claims";
export const JUST_CREATED_KEY = "money-jar-just-created";

/** Supabase allows one OTP email per address every 60 seconds. */
const RESEND_COOLDOWN_SECONDS = 60;

export function stashPendingClaim(token: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(PENDING_CLAIM_KEY, token);
}

/**
 * Read the pending claim without consuming it. The old `take` semantics deleted
 * the token before the claim request succeeded, so any failure orphaned the jar
 * permanently. Callers must call `clearPendingClaim(token)` only after success.
 */
export function peekPendingClaim(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(PENDING_CLAIM_KEY);
}

/**
 * Only forget the stashed jar if it's the one that was actually saved. The stash
 * is a single slot, so clearing blindly would discard a claim for a different jar.
 */
export function clearPendingClaim(token: string) {
  if (typeof window === "undefined") return;
  if (window.localStorage.getItem(PENDING_CLAIM_KEY) !== token) return;
  window.localStorage.removeItem(PENDING_CLAIM_KEY);
}

/**
 * Jars the user was explicitly offered and turned down. Opening a jar link while
 * signed in asks before filing it away, and "Not now" has to stick: a viewer who
 * deliberately keeps a shared jar out of their list should not be re-asked on
 * every visit.
 *
 * Stored per token rather than as a single flag so declining one jar never
 * suppresses the prompt for a different one.
 */
function readDeclinedClaims(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(DECLINED_CLAIMS_KEY) ?? "[]");
    // Anything could be in localStorage, including values an older build wrote.
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

export function hasDeclinedClaim(token: string): boolean {
  return readDeclinedClaims().includes(token);
}

export function declineClaim(token: string) {
  if (typeof window === "undefined") return;
  const declined = readDeclinedClaims();
  if (declined.includes(token)) return;
  declined.push(token);
  window.localStorage.setItem(DECLINED_CLAIMS_KEY, JSON.stringify(declined));
}

/**
 * Turning down a jar that was stashed for later has to drop the stash too,
 * otherwise the request outlives the refusal and /jars re-asks on every visit.
 *
 * Recoverable: opening the jar link again offers to save it from the top bar.
 */
export function declinePendingClaim(token: string) {
  declineClaim(token);
  clearPendingClaim(token);
}

export function useAuthUser() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setUser(data.session?.user ?? null);
      setLoading(false);
    });

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
    };
  }, []);

  return { user, loading, email: user?.email ?? null };
}

export async function forgetThisBrowser() {
  // Deliberately keeps any pending claim: a jar the user was mid-way through
  // saving should survive a sign-out and still be claimable next time.
  //
  // Declines are dropped though. They record "no thanks, not on this account",
  // so the next person to sign in on this browser deserves to be asked properly.
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(DECLINED_CLAIMS_KEY);
  }
  await supabase.auth.signOut();
}

/** Seconds still to wait before another code can be requested for this browser. */
export function resendCooldownRemaining(): number {
  if (typeof window === "undefined") return 0;
  const raw = window.localStorage.getItem(LAST_SENT_KEY);
  if (!raw) return 0;
  const sentAt = Number(raw);
  if (!Number.isFinite(sentAt)) return 0;
  const elapsed = (Date.now() - sentAt) / 1000;
  return Math.max(0, Math.ceil(RESEND_COOLDOWN_SECONDS - elapsed));
}

function markCodeSent() {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(LAST_SENT_KEY, String(Date.now()));
}

export async function sendEmailCode(email: string) {
  const trimmed = email.trim().toLowerCase();

  const redirectTo =
    typeof window !== "undefined" ? `${window.location.origin}/auth/callback` : undefined;

  const { error } = await supabase.auth.signInWithOtp({
    email: trimmed,
    options: {
      shouldCreateUser: true,
      // The email carries both a 6-digit code and a tappable link. The link
      // lands here, where we finish the session and flush any pending claim.
      ...(redirectTo ? { emailRedirectTo: redirectTo } : {}),
    },
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes("rate") || msg.includes("too many") || msg.includes("seconds")) {
      throw new Error("We just sent one. Give it a minute before asking for another.");
    }
    if (msg.includes("invalid") && msg.includes("email")) {
      throw new Error("That email address doesn't look valid.");
    }
    throw new Error("Couldn't send a code to that email.");
  }

  markCodeSent();
  return trimmed;
}

function clearCodeCooldown() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(LAST_SENT_KEY);
}

/**
 * `type: "email"` is the documented verifier for email OTP and covers both the
 * signup-confirmation token (first time an address is used) and the magic-link
 * token (every time after). Resist the urge to retry other types on failure:
 * each attempt is a real request that counts against the failed-attempt limit,
 * so guessing would burn a user's budget three times faster on a simple typo.
 */
export async function verifyEmailCode(email: string, code: string) {
  const { data, error } = await supabase.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: code.trim(),
    type: "email",
  });

  if (!error && data.session) {
    clearCodeCooldown();
    return;
  }

  const message = error?.message?.toLowerCase() ?? "";

  if (message.includes("expired")) {
    throw new Error("That code has expired. Ask for a new one.");
  }
  if (message.includes("rate") || message.includes("too many")) {
    throw new Error("Too many attempts. Wait a minute and try again.");
  }

  throw new Error("That code didn't match. Check the latest email and try again.");
}

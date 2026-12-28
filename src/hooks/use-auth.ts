import { useEffect, useState } from "react";
import {
  clearStoredSession,
  getStoredToken,
  getStoredUser,
  setStoredSession,
  subscribeAuthChange,
  type AuthUser,
} from "@/lib/auth-client";
import { getSessionFn, sendOtpFn, verifyOtpFn } from "@/lib/auth.functions";

const PENDING_CLAIM_KEY = "money-jar-pending-claim";
const LAST_SENT_KEY = "money-jar-code-sent-at";
const DECLINED_CLAIMS_KEY = "money-jar-declined-claims";
export const JUST_CREATED_KEY = "money-jar-just-created";

/** One OTP email per address every 60 seconds. */
const RESEND_COOLDOWN_SECONDS = 60;

export function stashPendingClaim(token: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(PENDING_CLAIM_KEY, token);
}

export function peekPendingClaim(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(PENDING_CLAIM_KEY);
}

export function clearPendingClaim(token: string) {
  if (typeof window === "undefined") return;
  if (window.localStorage.getItem(PENDING_CLAIM_KEY) !== token) return;
  window.localStorage.removeItem(PENDING_CLAIM_KEY);
}

function readDeclinedClaims(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(DECLINED_CLAIMS_KEY) ?? "[]");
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

export function declinePendingClaim(token: string) {
  declineClaim(token);
  clearPendingClaim(token);
}

export function useAuthUser() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const stored = getStoredUser();
    const token = getStoredToken();

    if (!token || !stored) {
      setUser(null);
      setLoading(false);
    } else {
      setUser(stored);
      void getSessionFn()
        .then((res) => {
          if (cancelled) return;
          if (res.user) {
            setUser(res.user);
          } else {
            clearStoredSession();
            setUser(null);
          }
          setLoading(false);
        })
        .catch(() => {
          if (cancelled) return;
          setLoading(false);
        });
    }

    const unsub = subscribeAuthChange((nextUser) => {
      if (cancelled) return;
      setUser(nextUser);
      setLoading(false);
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  return { user, loading, email: user?.email ?? null };
}

export function watchForSession(email: string, onSession: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const wanted = email.trim().toLowerCase();
  let stopped = false;

  const accept = (sessionEmail: string | null | undefined) => {
    if (stopped) return;
    if ((sessionEmail ?? "").toLowerCase() !== wanted) return;
    stopped = true;
    onSession();
  };

  const unsub = subscribeAuthChange((nextUser) => {
    accept(nextUser?.email);
  });

  const recheck = () => {
    if (stopped || document.visibilityState === "hidden") return;
    accept(getStoredUser()?.email);
  };

  window.addEventListener("focus", recheck);
  document.addEventListener("visibilitychange", recheck);

  return () => {
    stopped = true;
    unsub();
    window.removeEventListener("focus", recheck);
    document.removeEventListener("visibilitychange", recheck);
  };
}

export async function forgetThisBrowser() {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(DECLINED_CLAIMS_KEY);
  }
  clearStoredSession();
}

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
  const origin = typeof window !== "undefined" ? window.location.origin : undefined;

  await sendOtpFn({
    data: {
      email: trimmed,
      ...(origin ? { origin } : {}),
    },
  });

  markCodeSent();
  return trimmed;
}

function clearCodeCooldown() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(LAST_SENT_KEY);
}

export async function verifyEmailCode(email: string, code: string) {
  const res = await verifyOtpFn({
    data: {
      email: email.trim().toLowerCase(),
      code: code.trim(),
    },
  });
  setStoredSession(res.token, res.user);
  clearCodeCooldown();
}

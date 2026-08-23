import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

const PENDING_CLAIM_KEY = "money-jar-pending-claim";
export const JUST_CREATED_KEY = "money-jar-just-created";

export function stashPendingClaim(token: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(PENDING_CLAIM_KEY, token);
}

export function takePendingClaim(): string | null {
  if (typeof window === "undefined") return null;
  const token = window.localStorage.getItem(PENDING_CLAIM_KEY);
  if (token) window.localStorage.removeItem(PENDING_CLAIM_KEY);
  return token;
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
  await supabase.auth.signOut();
}

export async function sendEmailCode(email: string) {
  const trimmed = email.trim().toLowerCase();
  const { error } = await supabase.auth.signInWithOtp({
    email: trimmed,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: `${window.location.origin}/jars`,
    },
  });
  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes("rate") || msg.includes("too many")) {
      throw new Error("Too many tries. Wait a minute and try again.");
    }
    throw new Error("Couldn't send a code to that email.");
  }
  return trimmed;
}

export async function verifyEmailCode(email: string, code: string) {
  const { error } = await supabase.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: code.trim(),
    type: "email",
  });
  if (error) {
    throw new Error("That code didn't match. Try again.");
  }
}

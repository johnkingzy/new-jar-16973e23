import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import type { EmailOtpType } from "@supabase/supabase-js";
import { motion } from "framer-motion";
import { AlertCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { clearPendingClaim, peekPendingClaim } from "@/hooks/use-auth";
import { claimJar } from "@/lib/pots.functions";
import { toast } from "sonner";

export const Route = createFileRoute("/auth/callback")({
  head: () => ({
    meta: [{ title: "Signing you in — Money Jar" }, { name: "robots", content: "noindex" }],
  }),
  component: AuthCallbackPage,
});

/**
 * Landing spot for the tappable link in the auth email. Supabase can deliver the
 * session two ways depending on flow:
 *   - implicit: `#access_token=...&refresh_token=...`
 *   - PKCE / token hash: `?token_hash=...&type=...`
 * Handle both, then flush any jar the user was mid-way through saving.
 */
function AuthCallbackPage() {
  const navigate = useNavigate();
  const claimJarFn = useServerFn(claimJar);
  const [error, setError] = useState<string | null>(null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    const run = async () => {
      const url = new URL(window.location.href);
      const hash = new URLSearchParams(url.hash.replace(/^#/, ""));

      const hashError = hash.get("error_description") ?? url.searchParams.get("error_description");
      if (hashError) {
        setError(decodeURIComponent(hashError).replace(/\+/g, " "));
        return;
      }

      const accessToken = hash.get("access_token");
      const refreshToken = hash.get("refresh_token");
      const tokenHash = url.searchParams.get("token_hash");
      const type = (url.searchParams.get("type") ?? "email") as EmailOtpType;

      try {
        if (accessToken && refreshToken) {
          const { error: sessionError } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (sessionError) throw sessionError;
        } else if (tokenHash) {
          const { error: verifyError } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type,
          });
          if (verifyError) throw verifyError;
        } else {
          // Nothing to exchange. Maybe the client already picked up the session.
          const { data } = await supabase.auth.getSession();
          if (!data.session) {
            setError("That link is missing its sign-in details. Try entering the code instead.");
            return;
          }
        }
      } catch {
        setError("That link didn't work. It may have expired or already been used.");
        return;
      }

      // Strip the credentials out of the address bar before moving on.
      window.history.replaceState({}, "", "/auth/callback");

      const pending = peekPendingClaim();
      if (pending) {
        try {
          const result = await claimJarFn({ data: { token: pending } });
          clearPendingClaim(pending);
          toast.success(
            result.alreadyLinked ? "That jar is already yours." : `Saved "${result.potName}"`,
          );
        } catch {
          // Keep the token: /jars retries on mount and reports the failure there,
          // so staying quiet here avoids a duplicate error toast.
        }
      }

      void navigate({ to: "/jars", replace: true });
    };

    void run();
  }, [claimJarFn, navigate]);

  if (error) {
    return (
      <div className="surface-playful flex min-h-screen items-center justify-center p-6">
        <motion.div
          initial={{ y: 12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="glass-strong max-w-md space-y-4 rounded-[2rem] p-8 text-center"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-destructive/15">
            <AlertCircle className="h-6 w-6 text-destructive" />
          </div>
          <h1 className="font-display text-2xl font-bold">This link didn't work</h1>
          <p className="text-sm text-muted-foreground">{error}</p>
          <Link to="/jars" className="btn-jar flex h-12 w-full items-center justify-center">
            Enter my code instead
          </Link>
          <Link
            to="/"
            className="block text-xs font-bold text-muted-foreground hover:text-foreground"
          >
            Back home
          </Link>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="surface-playful flex min-h-screen items-center justify-center p-6">
      <div className="glass rounded-3xl p-8 text-center">
        <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        <p className="text-lg font-semibold text-muted-foreground">Signing you in...</p>
      </div>
    </div>
  );
}

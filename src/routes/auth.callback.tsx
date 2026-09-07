import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { EmailOtpType } from "@supabase/supabase-js";
import { Button, Result, Spin, Typography } from "antd";
import { supabase } from "@/integrations/supabase/client";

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
 *
 * This route only establishes the session. Any stashed jar is deliberately left
 * alone for /jars to ask about, so there is exactly one place that claims a jar
 * and exactly one place that asks permission first.
 */
function AuthCallbackPage() {
  const navigate = useNavigate();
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

      window.history.replaceState({}, "", "/auth/callback");
      void navigate({ to: "/jars", replace: true });
    };

    void run();
  }, [navigate]);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <Result
          status="warning"
          title="This link didn't work"
          subTitle={error}
          extra={<SpaceButtons />}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="text-center">
        <Spin size="large" />
        <Typography.Paragraph type="secondary" className="mt-4">
          Signing you in...
        </Typography.Paragraph>
      </div>
    </div>
  );
}

function SpaceButtons() {
  return (
    <div className="flex flex-col items-center gap-2">
      <Link to="/jars">
        <Button type="primary" size="large">
          Enter my code instead
        </Button>
      </Link>
      <Link to="/">
        <Button type="link">Back home</Button>
      </Link>
    </div>
  );
}

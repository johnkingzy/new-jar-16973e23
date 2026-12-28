import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Button, Result, Spin, Typography } from "antd";
import { getStoredToken, setStoredSession } from "@/lib/auth-client";
import { verifyLinkFn } from "@/lib/auth.functions";

export const Route = createFileRoute("/auth/callback")({
  head: () => ({
    meta: [{ title: "Signing you in" }, { name: "robots", content: "noindex" }],
  }),
  component: AuthCallbackPage,
});

function AuthCallbackPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    const run = async () => {
      const url = new URL(window.location.href);
      const tokenHash = url.searchParams.get("token_hash");

      try {
        if (tokenHash) {
          const res = await verifyLinkFn({ data: { tokenHash } });
          setStoredSession(res.token, res.user);
        } else if (!getStoredToken()) {
          setError("That link is missing its sign-in details. Try entering the code instead.");
          return;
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

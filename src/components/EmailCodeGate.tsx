import { useEffect, useId, useRef, useState } from "react";
import { Button, Input, Typography } from "antd";
import { MailCheck } from "lucide-react";
import { resendCooldownRemaining, sendEmailCode, watchForSession } from "@/hooks/use-auth";

type EmailLinkGateProps = {
  onVerified: (email: string) => void | Promise<void>;
  initialEmail?: string;
  sendLabel?: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Link-only sign-in. The email carries a tappable link (no code to type), and
 * this component watches for the session that link creates — often in another
 * tab — so the waiting screen carries on by itself.
 */
export function EmailCodeGate({
  onVerified,
  initialEmail = "",
  sendLabel = "Email me a sign-in link",
}: EmailLinkGateProps) {
  const [email, setEmail] = useState(initialEmail);
  const [step, setStep] = useState<"email" | "sent">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const inFlight = useRef(false);
  const emailFieldId = useId();

  useEffect(() => {
    if (step !== "sent") return;
    setCooldown(resendCooldownRemaining());
    const id = window.setInterval(() => {
      setCooldown(resendCooldownRemaining());
    }, 1000);
    return () => window.clearInterval(id);
  }, [step]);

  // Tapping the emailed link signs in on /auth/callback, often in a different
  // tab. When that happens, carry on here rather than leaving this screen
  // waiting forever.
  useEffect(() => {
    if (step !== "sent") return;
    return watchForSession(email, () => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setError(null);
      void Promise.resolve(onVerified(email))
        .catch((err: unknown) => {
          setError(err instanceof Error ? err.message : "Something went wrong.");
        })
        .finally(() => {
          inFlight.current = false;
          setBusy(false);
        });
    });
  }, [step, email, onVerified]);

  const send = async (target = email) => {
    const trimmed = target.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmed)) {
      setError("That doesn't look like an email.");
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const sentTo = await sendEmailCode(trimmed);
      setEmail(sentTo);
      setStep("sent");
      setCooldown(resendCooldownRemaining());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the email.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  if (step === "sent") {
    return (
      <div className="space-y-4">
        <div
          className="flex items-start gap-3 rounded-2xl px-3 py-2.5"
          style={{ background: "var(--color-secondary)" }}
        >
          <MailCheck size={16} className="mt-0.5 shrink-0" />
          <div className="min-w-0 space-y-1">
            <Typography.Paragraph type="secondary" className="mb-0 text-sm">
              Check <Typography.Text strong>{email}</Typography.Text> and tap the sign-in link in
              that email. This screen will carry on by itself once you do.
            </Typography.Paragraph>
            <Button
              type="link"
              size="small"
              className="h-auto p-0"
              onClick={() => {
                setStep("email");
                setError(null);
              }}
            >
              Wrong email
            </Button>
          </div>
        </div>

        {busy && (
          <Typography.Text type="secondary" className="block text-center text-sm">
            Signing you in…
          </Typography.Text>
        )}

        {error && (
          <Typography.Text type="danger" className="block text-center text-sm">
            {error}
          </Typography.Text>
        )}

        <Button type="link" block disabled={busy || cooldown > 0} onClick={() => void send(email)}>
          {cooldown > 0 ? `Send a new link in ${cooldown}s` : "Send a new link"}
        </Button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="space-y-3"
    >
      <div>
        <label htmlFor={emailFieldId} className="mb-2 block font-semibold">
          Email
        </label>
        <Input
          id={emailFieldId}
          type="email"
          inputMode="email"
          autoComplete="email"
          size="large"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </div>
      {error && (
        <Typography.Text type="danger" className="block text-sm">
          {error}
        </Typography.Text>
      )}
      <Button
        type="primary"
        htmlType="submit"
        size="large"
        block
        loading={busy}
        disabled={!email.trim()}
      >
        {sendLabel}
      </Button>
      <Typography.Paragraph type="secondary" className="mb-0 text-center text-xs">
        No password, no code. We email you a link — tap it and you're in.
      </Typography.Paragraph>
    </form>
  );
}
